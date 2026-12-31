"""
Top 2,500 NSE Stocks (Market Cap > ₹500 Cr) Relative Strength (1–99 Percentile) Engine
======================================================================================
1. Fetches all active NSE listed equities from official NSE EQUITY_L.csv (EQ + BE).
2. Fetches live Market Capitalization in fast 100-symbol batches and strictly filters
   for Market Cap > ₹500 Cr (5e9 INR), sorted largest-to-smallest up to top 2,500 stocks.
3. Computes multi-horizon RS Composite (30% 1M + 35% 3M + 20% 6M + 15% 1Y) and
   pure 3-Month RS (60-bar ROC) across that exact NSE > ₹500 Cr universe.
4. Ranks every stock on an IBD/O'Neil 1–99 Percentile RS Rating scale + NSE Rank.
"""

import os
import io
import csv
import json
import time
import threading
import urllib.parse
from bisect import bisect_right
from datetime import datetime
from concurrent.futures import ThreadPoolExecutor
import requests

CACHE_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "cache")
os.makedirs(CACHE_DIR, exist_ok=True)
UNIVERSE_RS_CACHE = os.path.join(CACHE_DIR, "nse_2500_rs_universe.json")
NSE_EQUITY_CSV_URL = "https://archives.nseindia.com/content/equities/EQUITY_L.csv"

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
)

CACHE_TTL_SECONDS = 6 * 3600  # 6 hours disk cache so repeated lookups take < 50ms
MIN_MCAP_CR = 500.0
MIN_MCAP_INR = MIN_MCAP_CR * 1e7  # ₹500 Cr = 5,000,000,000 INR
TARGET_UNIVERSE_LIMIT = 2500

_MEMORY_CACHE = {"loaded_at": 0.0, "data": None}
_BUILD_LOCK = threading.Lock()


def _fetch_all_nse_symbols(extra_symbols: list[str] | None = None) -> list[str]:
    """Fetches all active NSE equity symbols (EQ prioritized, then BE)."""
    eq_syms = []
    be_syms = []
    seen = set()
    try:
        resp = requests.get(
            NSE_EQUITY_CSV_URL,
            headers={"User-Agent": USER_AGENT},
            timeout=(5, 10),
        )
        if resp.status_code == 200 and resp.text:
            reader = csv.DictReader(io.StringIO(resp.text))
            for row in reader:
                sym = (row.get("SYMBOL") or "").strip().upper()
                series = (row.get(" SERIES") or row.get("SERIES") or "").strip().upper()
                if not sym or sym in seen:
                    continue
                if series == "EQ":
                    eq_syms.append(sym)
                    seen.add(sym)
                elif series == "BE":
                    be_syms.append(sym)
                    seen.add(sym)
    except Exception as e:
        print(f"[NSE-2500 RS] Warning fetching EQUITY_L.csv: {e}")

    if extra_symbols:
        for raw_s in extra_symbols:
            s = (raw_s or "").strip().upper().replace(".NS", "").replace(".BO", "")
            if s and s not in seen:
                eq_syms.append(s)
                seen.add(s)

    if not eq_syms:
        try:
            from dynamic_universe import MASTER_NSE_UNIVERSE
            for item in MASTER_NSE_UNIVERSE:
                s = (item.get("symbol") or "").strip().upper()
                if s and s not in seen:
                    eq_syms.append(s)
                    seen.add(s)
        except Exception:
            pass

    return eq_syms + be_syms


def _filter_nse_mcap_above_500cr(sess: requests.Session, symbols: list[str]) -> tuple[list[tuple[str, float]], bool]:
    """
    Uses batched Yahoo v7/finance/quote calls (100 symbols/call) to keep ONLY
    NSE stocks with Market Cap > ₹500 Cr, ordered by Market Cap descending (top 2,500).
    Returns ([(symbol, mcap_cr), ...], mcap_filter_applied).
    """
    try:
        sess.get("https://fc.yahoo.com", timeout=5)
        crumb_resp = sess.get("https://query1.finance.yahoo.com/v1/test/getcrumb", timeout=5)
        if crumb_resp.status_code != 200 or not crumb_resp.text:
            return [(s, 0.0) for s in symbols[:TARGET_UNIVERSE_LIMIT]], False
        enc_crumb = urllib.parse.quote(crumb_resp.text.strip(), safe="")
    except Exception:
        return [(s, 0.0) for s in symbols[:TARGET_UNIVERSE_LIMIT]], False

    qualified = []
    chunks = [symbols[i:i + 100] for i in range(0, len(symbols), 100)]

    def _fetch_chunk(ch):
        out = []
        try:
            qsyms = ",".join(urllib.parse.quote(f"{x}.NS", safe="") for x in ch)
            url = f"https://query1.finance.yahoo.com/v7/finance/quote?symbols={qsyms}&crumb={enc_crumb}"
            r = sess.get(url, timeout=(5, 8))
            if r.status_code == 200:
                for row in ((r.json().get("quoteResponse") or {}).get("result") or []):
                    mc = row.get("marketCap") or 0
                    if mc > MIN_MCAP_INR:
                        sym = (row.get("symbol") or "").replace(".NS", "").strip().upper()
                        if sym:
                            out.append((sym, round(float(mc) / 1e7, 1)))
        except Exception:
            pass
        return out

    with ThreadPoolExecutor(max_workers=10) as ex:
        for chunk_res in ex.map(_fetch_chunk, chunks):
            qualified.extend(chunk_res)

    if not qualified:
        return [(s, 0.0) for s in symbols[:TARGET_UNIVERSE_LIMIT]], False

    # Deduplicate keeping highest mcap if repeated, then sort largest Market Cap first (top 2,500)
    dedup = {}
    for sym, mc_cr in qualified:
        if sym not in dedup or mc_cr > dedup[sym]:
            dedup[sym] = mc_cr

    ordered = sorted(dedup.items(), key=lambda x: x[1], reverse=True)[:TARGET_UNIVERSE_LIMIT]
    return ordered, True


def _fetch_single_stock_rs(sess: requests.Session, sym: str, mcap_cr: float) -> dict | None:
    """Fetches 1y daily closes for {sym}.NS and computes 1M/3M/6M/1Y returns & RS composite."""
    try:
        enc_sym = urllib.parse.quote(f"{sym}.NS", safe="")
        url = f"https://query1.finance.yahoo.com/v8/finance/chart/{enc_sym}?range=1y&interval=1d"
        r = sess.get(url, timeout=(3, 4))
        if r.status_code != 200:
            return None
        res_list = (r.json().get("chart") or {}).get("result") or []
        if not res_list:
            return None
        quote = (res_list[0].get("indicators") or {}).get("quote") or [{}]
        raw_closes = quote[0].get("close", [])
        raw_vols = quote[0].get("volume", [])
        closes = [float(c) for c in raw_closes if c is not None and float(c) > 0]
        if len(closes) < 61:
            return None

        curr = closes[-1]
        roc20 = ((curr / closes[-21]) - 1.0) * 100.0 if len(closes) >= 21 else ((curr / closes[0]) - 1.0) * 100.0
        roc60 = ((curr / closes[-61]) - 1.0) * 100.0
        roc126 = ((curr / closes[-126]) - 1.0) * 100.0 if len(closes) >= 126 else roc60 * 1.4
        roc250 = ((curr / closes[0]) - 1.0) * 100.0 if len(closes) >= 200 else roc126 * 1.5
        rs_comp = round(0.30 * roc20 + 0.35 * roc60 + 0.20 * roc126 + 0.15 * roc250, 2)

        vols = [float(v) for v in raw_vols[-20:] if v is not None]
        avg_vol_20d = int(round(sum(vols) / len(vols))) if vols else 0

        return {
            "symbol": sym,
            "mcap_cr": mcap_cr,
            "cmp": round(curr, 2),
            "roc20": round(roc20, 2),
            "roc60": round(roc60, 2),
            "roc126": round(roc126, 2),
            "roc250": round(roc250, 2),
            "rs_composite": rs_comp,
            "avg_vol_20d": avg_vol_20d,
        }
    except Exception:
        return None


def _load_disk_cache(allow_expired: bool = False) -> dict | None:
    if not os.path.exists(UNIVERSE_RS_CACHE):
        return None
    try:
        mtime = os.path.getmtime(UNIVERSE_RS_CACHE)
        if not allow_expired and (time.time() - mtime) > CACHE_TTL_SECONDS:
            return None
        with open(UNIVERSE_RS_CACHE, "r", encoding="utf-8") as f:
            data = json.load(f)
        if (
            data
            and data.get("universe_size", 0) >= 500
            and data.get("mcap_filter_cr") == MIN_MCAP_CR
            and data.get("sorted_composites")
            and data.get("stocks")
        ):
            return data
    except Exception:
        pass
    return None


def build_nse_2500_rs_universe(
    extra_symbols: list[str] | None = None,
    max_workers: int = 38,
) -> dict:
    """Downloads Market Cap > ₹500 Cr NSE stocks (top 2,500) and computes 1–99 percentile RS ratings."""
    t0 = time.time()
    all_symbols = _fetch_all_nse_symbols(extra_symbols=extra_symbols)

    sess = requests.Session()
    sess.headers.update({"User-Agent": USER_AGENT})
    adapter = requests.adapters.HTTPAdapter(pool_connections=max_workers + 10, pool_maxsize=max_workers + 10)
    sess.mount("https://", adapter)

    filtered_pairs, mcap_applied = _filter_nse_mcap_above_500cr(sess, all_symbols)
    print(
        f"[NSE-2500 RS] Checked {len(all_symbols)} NSE equities -> "
        f"{len(filtered_pairs)} stocks (MCap > ₹{MIN_MCAP_CR:.0f} Cr filter={'ON' if mcap_applied else 'FALLBACK'})"
    )

    rows = []
    with ThreadPoolExecutor(max_workers=max_workers) as executor:
        for item in executor.map(lambda pair: _fetch_single_stock_rs(sess, pair[0], pair[1]), filtered_pairs):
            if item:
                rows.append(item)

    n = len(rows)
    if n == 0:
        stale = _load_disk_cache(allow_expired=True)
        return stale or {
            "universe_checked": len(all_symbols),
            "universe_target": len(filtered_pairs),
            "universe_size": 0,
            "mcap_filter_cr": MIN_MCAP_CR,
            "mcap_filter_applied": mcap_applied,
            "timestamp": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
            "duration_sec": 0.0,
            "sorted_composites": [],
            "sorted_roc60": [],
            "stocks": {},
        }

    # Rank by Composite RS (ascending -> 1..99 percentile, #1 = strongest)
    rows.sort(key=lambda x: x["rs_composite"])
    sorted_composites = []
    for idx, r in enumerate(rows):
        sorted_composites.append(r["rs_composite"])
        pct = idx / max(1, n - 1) if n > 1 else 1.0
        r["rs_rating"] = int(round(1 + 98 * pct))
        r["nse_rank"] = n - idx

    # Rank by Pure 3-Month RS (roc60)
    rows.sort(key=lambda x: x["roc60"])
    sorted_roc60 = []
    for idx, r in enumerate(rows):
        sorted_roc60.append(r["roc60"])
        pct3m = idx / max(1, n - 1) if n > 1 else 1.0
        r["rs_3m_rating"] = int(round(1 + 98 * pct3m))
        r["nse_rank_3m"] = n - idx

    stocks_map = {r["symbol"]: r for r in rows}
    elapsed = round(time.time() - t0, 2)
    payload = {
        "universe_checked": len(all_symbols),
        "universe_target": len(filtered_pairs),
        "universe_size": n,
        "mcap_filter_cr": MIN_MCAP_CR,
        "mcap_filter_applied": mcap_applied,
        "timestamp": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        "generated_epoch": time.time(),
        "duration_sec": elapsed,
        "formula": f"30% 1M + 35% 3M + 20% 6M + 15% 12M across Top 2,500 NSE Stocks (MCap > ₹{MIN_MCAP_CR:.0f} Cr)",
        "sorted_composites": sorted_composites,
        "sorted_roc60": sorted_roc60,
        "stocks": stocks_map,
    }

    try:
        with open(UNIVERSE_RS_CACHE, "w", encoding="utf-8") as f:
            json.dump(payload, f)
    except Exception as e:
        print(f"[NSE-2500 RS] Error saving cache: {e}")

    _MEMORY_CACHE["loaded_at"] = time.time()
    _MEMORY_CACHE["data"] = payload
    print(f"[NSE-2500 RS] Ranked {n} NSE stocks (MCap > ₹{MIN_MCAP_CR:.0f} Cr) in {elapsed}s!")
    return payload


def get_nse_2500_universe(
    force_refresh: bool = False,
    extra_symbols: list[str] | None = None,
    allow_build: bool = True,
) -> dict | None:
    """Returns cached Top 2,500 NSE (MCap > ₹500 Cr) RS universe, building cleanly on first run."""
    if not force_refresh:
        mem_d = _MEMORY_CACHE.get("data")
        if (
            mem_d
            and mem_d.get("mcap_filter_cr") == MIN_MCAP_CR
            and (time.time() - _MEMORY_CACHE.get("loaded_at", 0.0)) < 300
        ):
            return mem_d
        disk_d = _load_disk_cache(allow_expired=False)
        if disk_d:
            _MEMORY_CACHE["loaded_at"] = time.time()
            _MEMORY_CACHE["data"] = disk_d
            return disk_d

    if not allow_build:
        stale = _load_disk_cache(allow_expired=True)
        if stale:
            _MEMORY_CACHE["loaded_at"] = time.time()
            _MEMORY_CACHE["data"] = stale
        return stale

    with _BUILD_LOCK:
        if not force_refresh:
            disk_d = _load_disk_cache(allow_expired=False)
            if disk_d:
                _MEMORY_CACHE["loaded_at"] = time.time()
                _MEMORY_CACHE["data"] = disk_d
                return disk_d
        return build_nse_2500_rs_universe(extra_symbols=extra_symbols)


def lookup_nse_rs(
    symbol: str,
    rs_composite: float | None = None,
    roc60: float | None = None,
    auto_build: bool = False,
) -> dict | None:
    """
    Computes exact 1–99 RS Rating & 3M RS Rating against the Top 2,500 NSE (MCap > ₹500 Cr) distribution.
    Uses live `rs_composite` / `roc60` via binary search when supplied, or cached stock lookup otherwise.
    """
    uni = get_nse_2500_universe(force_refresh=False, allow_build=auto_build)
    if not uni or not uni.get("universe_size"):
        return None

    n = int(uni["universe_size"])
    sym_u = (symbol or "").strip().upper().replace(".NS", "").replace(".BO", "")
    st_row = (uni.get("stocks") or {}).get(sym_u)
    sorted_comp = uni.get("sorted_composites") or []
    sorted_r60 = uni.get("sorted_roc60") or []

    if rs_composite is not None and sorted_comp:
        pos = bisect_right(sorted_comp, float(rs_composite))
        pos_clamped = max(0, min(n - 1, pos - 1 if pos > 0 else 0))
        rs_rating = int(round(1 + 98 * (pos_clamped / max(1, n - 1))))
        nse_rank = max(1, n - pos_clamped)
    elif st_row:
        rs_rating = int(st_row.get("rs_rating", 50))
        nse_rank = int(st_row.get("nse_rank", n // 2))
    else:
        return None

    if roc60 is not None and sorted_r60:
        pos3 = bisect_right(sorted_r60, float(roc60))
        pos3_clamped = max(0, min(n - 1, pos3 - 1 if pos3 > 0 else 0))
        rs_3m_rating = int(round(1 + 98 * (pos3_clamped / max(1, n - 1))))
        nse_rank_3m = max(1, n - pos3_clamped)
    elif st_row:
        rs_3m_rating = int(st_row.get("rs_3m_rating", 50))
        nse_rank_3m = int(st_row.get("nse_rank_3m", n // 2))
    else:
        rs_3m_rating = rs_rating
        nse_rank_3m = nse_rank

    return {
        "symbol": sym_u,
        "rs_rating": rs_rating,
        "rs_3m_rating": rs_3m_rating,
        "nse_rank": nse_rank,
        "nse_rank_3m": nse_rank_3m,
        "nse_universe_size": n,
        "mcap_filter_cr": uni.get("mcap_filter_cr", MIN_MCAP_CR),
        "mcap_cr": (st_row or {}).get("mcap_cr"),
        "roc60": float(roc60) if roc60 is not None else (st_row or {}).get("roc60"),
        "rs_composite": float(rs_composite) if rs_composite is not None else (st_row or {}).get("rs_composite"),
        "universe_timestamp": uni.get("timestamp", ""),
    }


def get_rs_universe_meta(uni: dict | None = None) -> dict:
    """Returns compact metadata describing the active NSE RS universe."""
    u = uni or get_nse_2500_universe(force_refresh=False, allow_build=False)
    if not u:
        return {}
    return {
        "universe_checked": u.get("universe_checked", 0),
        "universe_target": u.get("universe_target", 0),
        "universe_size": u.get("universe_size", 0),
        "mcap_filter_cr": u.get("mcap_filter_cr", MIN_MCAP_CR),
        "mcap_filter_applied": u.get("mcap_filter_applied", True),
        "timestamp": u.get("timestamp", ""),
        "duration_sec": u.get("duration_sec", 0.0),
        "formula": u.get("formula", ""),
    }

