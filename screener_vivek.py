"""
Vivek Singhal Value Investing & Record Quarterly Profit Strategy Engine
=====================================================================
Powered by Screener.in Value Investing screen:
https://www.screener.in/screens/4183821/value-investing-style/

Implements:
1. Fetches all companies from Screener.in (4183821), always skipping alcohol stocks.
2. Enriches 5-year daily OHLCV to compute Highest Price (5Y Peak & 52W Peak), % Down from Highest Price,
   Upside % back to peak, and sorts by % Down from Highest Price (deepest value discounts first).
3. Identifies companies that declared their Highest-Ever Quarterly Net Profit using Yahoo Finance
   quarterly + multi-year annual income timeseries AND polite persistent Screener.in 13-quarter verification.
4. Analyzes technical chart patterns (Cup & Handle, Double Bottom Reversal, Flat Base, Bull Flag,
   50 EMA Reclaim & Consolidation Coil) to rank the best high-return picks with Entry, SL & Targets.
"""

import os
import re
import json
import time
import html
import threading
import urllib.request
from datetime import datetime
from concurrent.futures import ThreadPoolExecutor
import numpy as np
import pandas as pd

from algo_engine import fetch_stock_data
from screener_zanger import detect_zanger_pattern
from stock_filters import filter_out_alcohol_stocks, is_alcohol_stock

try:
    from industry_mapper import resolve_industries
except ImportError:
    resolve_industries = None

CACHE_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "cache")
os.makedirs(CACHE_DIR, exist_ok=True)
CACHE_FILE = os.path.join(CACHE_DIR, "scan_vivek.json")
RAW_VIVEK_CACHE = os.path.join(CACHE_DIR, "screener_4183821_raw.json")
QUARTERS_CACHE_FILE = os.path.join(CACHE_DIR, "screener_quarters.json")

VIVEK_SCREEN_URL = "https://www.screener.in/screens/4183821/value-investing-style/"
USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
)

_QTR_LOCK = threading.Lock()
_HYDRATING_QTRS = False

BSE_TO_NSE_ALIAS = {
    "512399": "SERA",
    "515008": "MODINSU",
    "544224": "AFCOM",
}


def safe_num(val, default=0.0, ndigits=2):
    if val is None:
        return default
    try:
        if pd.isna(val) or np.isnan(val) or np.isinf(val):
            return default
        f = float(val)
        if np.isnan(f) or np.isinf(f):
            return default
        return round(f, ndigits) if ndigits is not None else f
    except Exception:
        return default


def sanitize_payload(obj):
    if isinstance(obj, (np.floating, float)):
        val = float(obj)
        return 0.0 if (np.isnan(val) or np.isinf(val)) else val
    elif isinstance(obj, np.integer):
        return int(obj)
    elif isinstance(obj, np.bool_):
        return bool(obj)
    elif isinstance(obj, dict):
        return {k: sanitize_payload(v) for k, v in obj.items()}
    elif isinstance(obj, list):
        return [sanitize_payload(v) for v in obj]
    return obj


def _to_float(val):
    if not val:
        return None
    try:
        clean = str(val).replace(",", "").replace("%", "").strip()
        if clean in ("", "-", "--"):
            return None
        return float(clean)
    except Exception:
        return None


def fetch_vivek_screener_list(screen_id: str = "4183821", max_pages: int = 20) -> list:
    """Fetches all companies across paginated Screener.in 4183821 results."""
    headers = {"User-Agent": USER_AGENT}
    stocks = []
    seen = set()

    for page in range(1, max_pages + 1):
        url = f"https://www.screener.in/screens/{screen_id}/value-investing-style/?page={page}"
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=14) as resp:
                content = resp.read().decode("utf-8", errors="replace")
        except Exception as e:
            print(f"[VIVEK] Screener page {page} error: {e}")
            break

        rows = re.findall(r"<tr[^>]*>(.*?)</tr>", content, re.DOTALL)
        page_added = 0
        for r in rows:
            cols = [
                re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", c))).strip()
                for c in re.findall(r"<td[^>]*>(.*?)</td>", r, re.DOTALL)
            ]
            if len(cols) < 12:
                continue
            links = re.findall(r"/company/([A-Za-z0-9_-]+)/", r)
            raw_sym = (links[0] if links else cols[1]).upper().strip()
            sym = BSE_TO_NSE_ALIAS.get(raw_sym, raw_sym)
            if sym in seen:
                continue
            seen.add(sym)
            page_added += 1
            name = html.unescape(cols[1]).strip()
            if is_alcohol_stock(sym, name=name):
                continue

            stocks.append({
                "sno": cols[0].rstrip("."),
                "symbol": sym,
                "screener_slug": raw_sym,
                "name": name,
                "cmp": _to_float(cols[2]) or 0.0,
                "pe": _to_float(cols[3]),
                "mcap": _to_float(cols[4]) or 0.0,
                "div_yield": _to_float(cols[5]) or 0.0,
                "np_qtr": _to_float(cols[6]) or 0.0,
                "profit_var_pct": _to_float(cols[7]),
                "sales_qtr": _to_float(cols[8]) or 0.0,
                "sales_var_pct": _to_float(cols[9]),
                "roce": _to_float(cols[10]) or 0.0,
                "np_12m": _to_float(cols[11]) or 0.0,
            })

        if page_added == 0:
            break

    if stocks:
        try:
            with open(RAW_VIVEK_CACHE, "w", encoding="utf-8") as f:
                json.dump(stocks, f, indent=2)
        except Exception:
            pass
        return filter_out_alcohol_stocks(stocks)

    if os.path.exists(RAW_VIVEK_CACHE):
        try:
            with open(RAW_VIVEK_CACHE, "r", encoding="utf-8") as f:
                cached = json.load(f)
            if cached:
                return filter_out_alcohol_stocks(cached)
        except Exception:
            pass
    return []


def _load_quarters_cache() -> dict:
    if os.path.exists(QUARTERS_CACHE_FILE):
        try:
            with open(QUARTERS_CACHE_FILE, "r", encoding="utf-8") as f:
                d = json.load(f)
                if isinstance(d, dict):
                    return d
        except Exception:
            pass
    return {}


def _save_quarters_cache(qcache: dict):
    with _QTR_LOCK:
        try:
            with open(QUARTERS_CACHE_FILE, "w", encoding="utf-8") as f:
                json.dump(qcache, f, indent=2)
        except Exception:
            pass


def _fetch_screener_13q(slug: str) -> dict | None:
    """Politely scrapes Screener.in #quarters Net Profit history for one company."""
    headers = {"User-Agent": USER_AGENT}
    for suffix in ("/consolidated/", "/"):
        url = f"https://www.screener.in/company/{slug}{suffix}"
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=10) as r:
                txt = r.read().decode("utf-8", errors="replace")
            sec = re.search(r'<section id="quarters".*?</section>', txt, re.DOTALL)
            if not sec:
                continue
            blk = sec.group(0)
            q_headers = [
                re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", th))).strip()
                for th in re.findall(r"<th[^>]*>(.*?)</th>", blk, re.DOTALL)
            ][1:]
            for tr in re.findall(r"<tr[^>]*>(.*?)</tr>", blk, re.DOTALL):
                tds = [
                    re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", td))).strip()
                    for td in re.findall(r"<td[^>]*>(.*?)</td>", tr, re.DOTALL)
                ]
                if tds and "net profit" in tds[0].lower():
                    vals = [_to_float(v) for v in tds[1:]]
                    pairs = [(lbl, v) for lbl, v in zip(q_headers, vals) if v is not None]
                    if len(pairs) >= 4:
                        return {
                            "periods": [p[0] for p in pairs],
                            "profits": [p[1] for p in pairs],
                            "fetched_ts": time.time(),
                        }
        except Exception as e:
            if "429" in str(e):
                return {"rate_limited": True}
            continue
    return None


def _hydrate_screener_quarters_async(slugs: list):
    """Politely fills cache/screener_quarters.json in the background (1 req / 1.6s) without hitting 429s."""
    global _HYDRATING_QTRS
    with _QTR_LOCK:
        if _HYDRATING_QTRS:
            return
        _HYDRATING_QTRS = True
    try:
        qcache = _load_quarters_cache()
        now_ts = time.time()
        ttl = 14 * 86400  # 14 days
        todo = [
            slug for slug in slugs
            if slug not in qcache or (now_ts - float(qcache[slug].get("fetched_ts", 0))) > ttl
        ]
        for idx, slug in enumerate(todo):
            res = _fetch_screener_13q(slug)
            if res and res.get("rate_limited"):
                time.sleep(8.0)
                continue
            if res:
                qcache[slug] = res
                if (idx + 1) % 10 == 0:
                    _save_quarters_cache(qcache)
            time.sleep(1.6)
        _save_quarters_cache(qcache)
    finally:
        _HYDRATING_QTRS = False


def _fetch_yahoo_quarterly_profit(sym: str, raw_slug: str) -> dict:
    """Fetches Yahoo quarterly + multi-year annual Net Income timeseries (crumb-free)."""
    headers = {"User-Agent": USER_AGENT}
    now_ts = int(time.time())
    variants = [f"{sym}.BO"] if sym.isdigit() else [f"{sym}.NS", f"{sym}.BO"]
    if raw_slug.isdigit() and f"{raw_slug}.BO" not in variants:
        variants.append(f"{raw_slug}.BO")

    for ysym in variants:
        url = (
            f"https://query1.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/{ysym}"
            f"?type=quarterlyNetIncome,annualNetIncome&period1=1450000000&period2={now_ts}"
        )
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=8) as r:
                d = json.loads(r.read().decode("utf-8"))
            res = (d.get("timeseries") or {}).get("result") or []
            q_vals, q_dates, a_vals = [], [], []
            for entry in res:
                if "quarterlyNetIncome" in entry:
                    for it in entry["quarterlyNetIncome"]:
                        rv = (it.get("reportedValue") or {}).get("raw")
                        if rv is not None:
                            q_vals.append(round(float(rv) / 1e7, 2))
                            q_dates.append(it.get("asOfDate", ""))
                if "annualNetIncome" in entry:
                    for it in entry["annualNetIncome"]:
                        rv = (it.get("reportedValue") or {}).get("raw")
                        if rv is not None:
                            a_vals.append(round(float(rv) / 1e7, 2))
            if q_vals or a_vals:
                return {"q_vals": q_vals, "q_dates": q_dates, "a_vals": a_vals}
        except Exception:
            continue
    return {"q_vals": [], "q_dates": [], "a_vals": []}


def detect_value_chart_pattern(df: pd.DataFrame, highest_5y: float) -> dict:
    """
    Analyzes technical chart patterns tailored for Value + Record-Profit stocks:
    - Reuses strict Dan Zanger patterns when near highs (Cup & Handle, Asc Triangle, Flat Base, HTF, Bull Flag)
    - Detects Double Bottom Reversal, 50 EMA Reclaim / Accumulation Box, and Stage-1 Base Coil for
      deeply discounted value turnarounds.
    """
    curr_close = safe_num(df["close"].iloc[-1], 0.0, 2)
    prev_close = safe_num(df["close"].iloc[-2] if len(df) >= 2 else curr_close, curr_close, 2)
    curr_vol = safe_num(df["volume"].iloc[-1], 0.0, 0)
    vol_20d = safe_num(df["volume"].tail(21).iloc[:-1].mean() if len(df) >= 21 else df["volume"].mean(), 1.0, 0)
    vol_ratio = round((curr_vol / vol_20d) if vol_20d > 0 else 1.0, 2)

    ema20 = safe_num(df["close"].ewm(span=20, adjust=False).mean().iloc[-1], curr_close, 2)
    ema50 = safe_num(df["ema50"].iloc[-1] if "ema50" in df.columns else df["close"].tail(50).mean(), curr_close, 2)
    dma200 = safe_num(df["close"].tail(200).mean() if len(df) >= 200 else df["close"].mean(), curr_close, 2)
    curr_st = safe_num(df["supertrend"].iloc[-1] if "supertrend" in df.columns else curr_close * 0.93, curr_close * 0.93, 2)
    curr_st_dir = int(df["st_dir"].iloc[-1]) if ("st_dir" in df.columns and not pd.isna(df["st_dir"].iloc[-1])) else (1 if curr_close > ema50 else -1)
    curr_rsi = safe_num(df["rsi14"].iloc[-1] if "rsi14" in df.columns else 50.0, 50.0, 1)
    curr_atr = safe_num(df["atr"].iloc[-1] if "atr" in df.columns else curr_close * 0.025, curr_close * 0.025, 2)

    # 1. Try strict Zanger breakout bases ONLY when stock is in a healthy Stage-2 uptrend above 50 EMA / 200 DMA
    z_pat = detect_zanger_pattern(df) if (len(df) >= 120 and curr_close > ema50 and curr_close > dma200 * 0.95) else None
    if z_pat:
        pivot = float(z_pat["pivot_price"])
        pct_piv = ((curr_close - pivot) / pivot) * 100.0 if pivot > 0 else 0.0
        pattern_name = z_pat["pattern"]
        pattern_desc = z_pat["pattern_desc"]
        base_low = float(z_pat["base_low"])
        setup_quality = 35 if (-4.5 <= pct_piv <= 5.0) else 24
        signal_state = "BREAKOUT / COILED BASE" if (-4.5 <= pct_piv <= 5.0) else "EXTENDED FROM BASE"
        return {
            "pattern": pattern_name,
            "pattern_desc": pattern_desc,
            "pivot_price": round(pivot, 2),
            "base_low": round(base_low, 2),
            "signal_state": signal_state,
            "tech_score": setup_quality,
            "ema20": ema20,
            "ema50": ema50,
            "dma200": dma200,
            "supertrend": curr_st,
            "st_dir": curr_st_dir,
            "rsi14": curr_rsi,
            "atr": curr_atr,
            "vol_ratio": vol_ratio,
        }

    # 2. Value Turnaround Patterns (for stocks down 15%-60% from 5Y highs)
    recent_90 = df.tail(min(90, len(df))).reset_index(drop=True)
    recent_25 = df.tail(min(25, len(df)))
    box_high = safe_num(recent_25["high"].max(), curr_close * 1.05, 2)
    box_low = safe_num(recent_25["low"].min(), curr_close * 0.93, 2)
    box_range_pct = ((box_high - box_low) / box_high) * 100.0 if box_high > 0 else 20.0

    # Check Double Bottom W-Reversal in 90-day window
    pattern_name = "Downtrend / Wait for Base"
    pattern_desc = "Below 50 EMA and Supertrend Red. Wait for price to reclaim 20/50 EMA before buying."
    pivot_price = box_high
    signal_state = "WAIT FOR REVERSAL"
    tech_score = 8

    if len(recent_90) >= 60:
        first_low = float(recent_90.iloc[:30]["low"].min())
        mid_peak = float(recent_90.iloc[20:60]["high"].max())
        second_low = float(recent_90.iloc[45:]["low"].min())
        rebound_from_low = ((curr_close / max(second_low, 1.0)) - 1.0) * 100.0
        bottom_diff_pct = abs(first_low - second_low) / max(first_low, 1.0) * 100.0
        if bottom_diff_pct <= 5.5 and mid_peak >= first_low * 1.08 and curr_close >= ema20 * 0.98 and rebound_from_low >= 4.0:
            pattern_name = "Double Bottom Reversal"
            pattern_desc = f"Dual bottom support near ₹{min(first_low, second_low):.1f} with recovery toward ₹{mid_peak:.1f} neckline."
            pivot_price = round(mid_peak, 2)
            signal_state = "REVERSAL BREAKOUT" if curr_close >= ema50 else "EARLY REVERSAL"
            tech_score = 32 if curr_close >= ema50 else 24

    if tech_score < 24:
        if curr_close > ema50 and curr_st_dir == 1 and box_range_pct <= 14.0:
            pattern_name = "Tight Accumulation Box (>50 EMA)"
            pattern_desc = f"Coiling in a {box_range_pct:.1f}% range above 50 EMA (₹{ema50:.1f}) & Bullish Supertrend."
            pivot_price = box_high
            signal_state = "READY TO BREAKOUT" if curr_close >= box_high * 0.96 else "ACCUMULATION ZONE"
            tech_score = 30
        elif curr_close > ema50 and curr_st_dir == 1:
            pattern_name = "Stage-2 Recovery Uptrend"
            pattern_desc = f"Trading above 50 EMA (₹{ema50:.1f}) & Bullish Supertrend (₹{curr_st:.1f}) recovering from highs."
            pivot_price = box_high
            signal_state = "ACTIVE UPTREND"
            tech_score = 26
        elif curr_close >= ema20 and prev_close < ema20:
            pattern_name = "Fresh 20 EMA Reclaim"
            pattern_desc = f"Reclaimed 20 EMA (₹{ema20:.1f}) on {vol_ratio}x volume; watch ₹{ema50:.1f} (50 EMA) test."
            pivot_price = round(max(ema50, box_high), 2)
            signal_state = "EARLY RECLAIM"
            tech_score = 20
        elif box_range_pct <= 10.5 and curr_close >= box_low * 1.02:
            pattern_name = "Stage-1 Bottoming Base"
            pattern_desc = f"Forming tight {box_range_pct:.1f}% floor near ₹{box_low:.1f}; wait for close > ₹{ema50:.1f} (50 EMA)."
            pivot_price = round(max(ema50, box_high), 2)
            signal_state = "WATCH FOR 50 EMA BREAK"
            tech_score = 16

    return {
        "pattern": pattern_name,
        "pattern_desc": pattern_desc,
        "pivot_price": round(pivot_price, 2),
        "base_low": round(box_low, 2),
        "signal_state": signal_state,
        "tech_score": tech_score,
        "ema20": ema20,
        "ema50": ema50,
        "dma200": dma200,
        "supertrend": curr_st,
        "st_dir": curr_st_dir,
        "rsi14": curr_rsi,
        "atr": curr_atr,
        "vol_ratio": vol_ratio,
    }


def _enrich_vivek_stock(stock: dict, qcache: dict) -> dict | None:
    sym = stock["symbol"]
    raw_slug = stock.get("screener_slug", sym)
    if is_alcohol_stock(sym, name=stock.get("name", "")):
        return None

    screener_cmp = float(stock.get("cmp", 0.0) or 0.0)
    df = None
    try:
        df = fetch_stock_data(sym, range_str="5y", interval="1d")
        if (df is None or df.empty) and raw_slug != sym:
            df = fetch_stock_data(raw_slug, range_str="5y", interval="1d")
    except Exception:
        df = None

    if df is not None and len(df) >= 20:
        latest_close = safe_num(df["close"].iloc[-1], screener_cmp, 2)
        last_dt = df["date"].iloc[-1] if "date" in df.columns else None
        is_stale = hasattr(last_dt, "date") and (last_dt.date() < datetime.now().date()) and (datetime.now().weekday() < 5) and (datetime.now().hour >= 9)
        curr_close = screener_cmp if (is_stale and screener_cmp > 0) else (latest_close if latest_close > 0 else screener_cmp)
        prev_close = safe_num(df["close"].iloc[-1] if is_stale else df["close"].iloc[-2], curr_close, 2)
        day_chg_pct = round(((curr_close / prev_close) - 1.0) * 100.0, 2) if prev_close > 0 else 0.0

        highest_5y = max(safe_num(df["high"].max(), curr_close, 2), curr_close)
        high_52w = max(safe_num(df["high"].tail(252).max(), curr_close, 2), curr_close)
        roc20 = safe_num(df["roc20"].iloc[-1] if "roc20" in df.columns else 0.0, 0.0, 2)
        roc60 = safe_num(df["roc60"].iloc[-1] if "roc60" in df.columns else 0.0, 0.0, 2)
        tech = detect_value_chart_pattern(df, highest_5y)
        has_ohlcv = True
    else:
        if screener_cmp <= 0:
            return None
        curr_close = screener_cmp
        day_chg_pct = 0.0
        highest_5y = curr_close
        high_52w = curr_close
        roc20, roc60 = 0.0, 0.0
        tech = {
            "pattern": "No Daily OHLCV",
            "pattern_desc": "Chart history unavailable on Yahoo Finance; verify manually on Screener/TradingView.",
            "pivot_price": curr_close,
            "base_low": round(curr_close * 0.93, 2),
            "signal_state": "FUNDAMENTAL ONLY",
            "tech_score": 5,
            "ema20": curr_close,
            "ema50": curr_close,
            "dma200": curr_close,
            "supertrend": round(curr_close * 0.93, 2),
            "st_dir": 0,
            "rsi14": 50.0,
            "atr": round(curr_close * 0.025, 2),
            "vol_ratio": 1.0,
        }
        has_ohlcv = False

    if curr_close <= 0:
        return None

    pct_down_high = round(((highest_5y - curr_close) / highest_5y) * 100.0, 2) if highest_5y > 0 else 0.0
    pct_down_52w = round(((high_52w - curr_close) / high_52w) * 100.0, 2) if high_52w > 0 else 0.0
    upside_to_high = round(((highest_5y - curr_close) / curr_close) * 100.0, 1) if curr_close > 0 else 0.0

    # Check Highest-Ever Quarterly Net Profit
    np_qtr = float(stock.get("np_qtr") or 0.0)
    np_12m = float(stock.get("np_12m") or 0.0)
    q_var = stock.get("profit_var_pct")

    is_highest_qtr = False
    prev_peak_qtr = None
    qtr_beat_pct = 0.0
    qtr_source = "Screener Table"
    qtr_summary = f"Latest Qtr NP: ₹{np_qtr:,.1f} Cr"

    q_entry = qcache.get(raw_slug) or qcache.get(sym)
    if np_qtr > 0 and (q_var is None or q_var > 0):
        if q_entry and isinstance(q_entry.get("profits"), list) and len(q_entry["profits"]) >= 4:
            profits = q_entry["profits"]
            periods = q_entry.get("periods") or []
            latest_scr = float(profits[-1])
            prior_max = max(float(x) for x in profits[:-1])
            if latest_scr > prior_max and latest_scr > 0:
                is_highest_qtr = True
                prev_peak_qtr = round(prior_max, 2)
                qtr_beat_pct = round(((latest_scr - prior_max) / abs(prior_max)) * 100.0, 1) if prior_max != 0 else 100.0
                latest_lbl = periods[-1] if periods else "Latest Qtr"
                qtr_source = f"Screener {len(profits)}Q Verified"
                qtr_summary = f"{latest_lbl}: ₹{latest_scr:,.1f} Cr vs {len(profits)-1}Q peak ₹{prior_max:,.1f} Cr (+{qtr_beat_pct}%)"
        else:
            yf_q = _fetch_yahoo_quarterly_profit(sym, raw_slug)
            q_vals = yf_q.get("q_vals", [])
            a_vals = yf_q.get("a_vals", [])
            if len(q_vals) >= 2:
                latest_yf = float(q_vals[-1])
                prior_q_max = max(float(x) for x in q_vals[:-1])
                prior_a_avg = (max(float(x) for x in a_vals[:-1]) / 4.0) if len(a_vals) > 1 else 0.0
                np_12m_avg = (np_12m / 4.0) if np_12m > 0 else 0.0
                if (
                    latest_yf > prior_q_max
                    and latest_yf > 0
                    and latest_yf >= prior_a_avg * 0.95
                    and np_qtr >= np_12m_avg * 0.98
                ):
                    is_highest_qtr = True
                    prev_peak_qtr = round(prior_q_max, 2)
                    qtr_beat_pct = round(((latest_yf - prior_q_max) / abs(prior_q_max)) * 100.0, 1) if prior_q_max != 0 else 100.0
                    qtr_source = f"Yahoo {len(q_vals)}Q + {len(a_vals)}Y Annual"
                    qtr_summary = f"Latest Qtr: ₹{np_qtr:,.1f} Cr vs prior peak ₹{prior_q_max:,.1f} Cr (+{qtr_beat_pct}%)"

    # Risk, Stop-Loss & High-Return Target Ladder
    struct_sl = tech["supertrend"] if (tech["st_dir"] == 1 and tech["supertrend"] < curr_close) else tech["base_low"]
    hard_sl_cap = round(curr_close * 0.92, 2)   # Max 8% risk ceiling for value swing entries
    noise_cap = round(curr_close * 0.975, 2)
    stop_loss = round(min(noise_cap, max(hard_sl_cap, float(struct_sl))), 2)
    risk_pct = round(((curr_close - stop_loss) / curr_close) * 100.0, 2)

    target1 = round(curr_close * 1.15, 2)
    target2 = round(max(curr_close * 1.30, min(highest_5y, curr_close * 1.40)), 2)
    target_peak = round(highest_5y if highest_5y > curr_close * 1.05 else curr_close * 1.25, 2)

    # Vivek High-Return Score (0-100): Record Earnings + Discount Runway + Technical Chart Reclaim
    earn_pts = (32 if is_highest_qtr else (14 if (q_var or 0) > 10 and np_qtr > 0 else 4))
    roce_val = float(stock.get("roce") or 0.0)
    pe_val = stock.get("pe")
    qual_pts = min(14, int(roce_val / 3.0)) + (6 if (pe_val is not None and 5 <= pe_val <= 30) else 2)
    # Sweet spot discount: 12% to 55% down from 5Y high gives huge upside without terminal collapse
    if 12.0 <= pct_down_high <= 55.0:
        disc_pts = 18
    elif 5.0 <= pct_down_high < 12.0:
        disc_pts = 12
    elif pct_down_high > 55.0:
        disc_pts = 10
    else:
        disc_pts = 8
    vivek_score = min(100, round(earn_pts + qual_pts + disc_pts + tech["tech_score"], 1))

    is_bullish_tech = tech["st_dir"] == 1 or curr_close >= tech["ema50"] or tech["tech_score"] >= 24
    is_top_pick = bool(is_highest_qtr and is_bullish_tech and upside_to_high >= 10.0 and vivek_score >= 68)

    if is_top_pick:
        verdict = "TOP HIGH-RETURN PICK (RECORD QTR + BULLISH CHART)"
        verdict_badge = "badge-success"
        action_plan = (
            f"Strongest Vivek Value+Growth Match ({tech['pattern']}): Entry near ₹{curr_close:.2f} (above 50 EMA ₹{tech['ema50']:.2f}) | "
            f"Hard SL ₹{stop_loss:.2f} (-{risk_pct}%) | T1 (+15%) ₹{target1:.2f} | T2 ₹{target2:.2f} | 5Y Peak Target ₹{target_peak:.2f} (+{upside_to_high}% upside)."
        )
    elif is_highest_qtr:
        verdict = "RECORD QTR PROFIT — WATCH CHART PIVOT"
        verdict_badge = "badge-cyan"
        action_plan = (
            f"Highest-Ever Qtr Profit confirmed ({qtr_summary}). Wait for breakout/close above ₹{tech['pivot_price']:.2f} "
            f"with SL ₹{stop_loss:.2f} (-{risk_pct}%) targeting 5Y Peak ₹{target_peak:.2f}."
        )
    elif is_bullish_tech and pct_down_high >= 15.0:
        verdict = "VALUE CHART REVERSAL (CHECK PROFIT)"
        verdict_badge = "badge-warning"
        action_plan = (
            f"{tech['pattern']} forming {pct_down_high}% below 5Y peak. SL ₹{stop_loss:.2f} (-{risk_pct}%), T1 ₹{target1:.2f}, Peak ₹{target_peak:.2f}."
        )
    else:
        verdict = "DEEP DISCOUNT — WAIT FOR TREND RECLAIM"
        verdict_badge = "badge-neutral"
        action_plan = (
            f"Trading {pct_down_high}% below 5Y peak (₹{highest_5y:.2f}). Keep on radar until price reclaims 50 EMA ₹{tech['ema50']:.2f}."
        )

    reasons = [
        f"Discount from 5Y Peak: -{pct_down_high}% (5Y High ₹{highest_5y:,.1f} | 52W High ₹{high_52w:,.1f} | Upside to Peak: +{upside_to_high}%)",
        f"Quarterly Profit: {qtr_summary} | YoY Var: {q_var if q_var is not None else '--'}% | ROCE: {roce_val}% | P/E: {pe_val or '--'}",
        f"Chart Pattern: {tech['pattern']} — {tech['pattern_desc']}",
    ]

    return {
        "symbol": sym,
        "screener_slug": raw_slug,
        "name": stock["name"],
        "sector": "Equities",
        "signal_type": "BUY",
        "timeframe": "Daily (Value)",
        "trigger_date": datetime.now().strftime("%Y-%m-%d"),
        "days_ago": 0,
        "current_price": round(curr_close, 2),
        "day_chg_pct": day_chg_pct,
        "highest_price": round(highest_5y, 2),
        "high_52w": round(high_52w, 2),
        "pct_down_from_high": pct_down_high,
        "pct_down_from_52w": pct_down_52w,
        "upside_to_high_pct": upside_to_high,
        "trigger_price": tech["pivot_price"],
        "pivot_price": tech["pivot_price"],
        "pct_from_trigger": round(-pct_down_high, 2),
        "main_ema": tech["ema50"],
        "main_ema_name": "50 EMA",
        "ema20": tech["ema20"],
        "ema50": tech["ema50"],
        "ema200": tech["dma200"],
        "supertrend": tech["supertrend"],
        "supertrend_direction": "Bullish (Green)" if tech["st_dir"] == 1 else "Bearish (Red)",
        "rsi14": tech["rsi14"],
        "roc20": roc20,
        "roc60": roc60,
        "volume_ratio": tech["vol_ratio"],
        "stop_loss": stop_loss,
        "risk_pct": risk_pct,
        "target1": target1,
        "target2": target2,
        "target3": target_peak,
        "reward_risk_ratio": f"1:{round(((target1 - curr_close) / max(curr_close - stop_loss, 0.01)), 1)} (T1)",
        "pattern": tech["pattern"],
        "pattern_desc": tech["pattern_desc"],
        "signal_state": tech["signal_state"],
        "is_highest_ever_qtr": is_highest_qtr,
        "np_qtr": np_qtr,
        "prev_peak_qtr": prev_peak_qtr,
        "qtr_beat_pct": qtr_beat_pct,
        "qtr_source": qtr_source,
        "qtr_summary": qtr_summary,
        "is_top_pick": is_top_pick,
        "is_actionable": is_top_pick or (is_highest_qtr and is_bullish_tech),
        "vivek_score": vivek_score,
        "confidence_score": int(round(vivek_score / 14.3)),
        "confidence_label": "TOP VALUE+PROFIT" if is_top_pick else ("RECORD QTR" if is_highest_qtr else "VALUE WATCH"),
        "suitability": verdict,
        "verdict_badge": verdict_badge,
        "reasons": reasons,
        "action_plan": action_plan,
        "has_ohlcv": has_ohlcv,
        "fundamentals": {
            "mcap": stock.get("mcap", 0.0),
            "np": np_qtr,
            "np_12m": np_12m,
            "np_growth_pct": q_var if q_var is not None else 0.0,
            "sales": stock.get("sales_qtr", 0.0),
            "sales_growth_pct": stock.get("sales_var_pct") if stock.get("sales_var_pct") is not None else 0.0,
            "roce": roce_val,
            "pe": pe_val,
            "div_yield": stock.get("div_yield", 0.0),
        },
        "enhanced_option": {
            "trend_aligned": is_bullish_tech,
            "vol_confirmed": bool(tech["vol_ratio"] >= 1.1),
            "rsi_healthy": bool(40 <= tech["rsi14"] <= 72),
            "pro_score": f"{vivek_score}/100",
            "pro_status": tech["pattern"],
        },
    }


def run_vivek_screener(max_workers: int = 18, force_refresh: bool = False) -> dict:
    """
    Runs the complete Vivek Singhal Value Investing strategy:
    1. All Screener 4183821 companies sorted descending by % down from highest price.
    2. Highest-Ever Quarterly Profit verification + background Screener 13Q hydration.
    3. Chart Pattern & Best High-Return ranked picks.
    """
    t_start = time.time()

    if not force_refresh and os.path.exists(CACHE_FILE):
        try:
            if (time.time() - os.path.getmtime(CACHE_FILE)) < 600:
                with open(CACHE_FILE, "r", encoding="utf-8") as f:
                    cached = json.load(f)
                if cached.get("status") == "success" and cached.get("signals"):
                    cached["signals"] = filter_out_alcohol_stocks(cached["signals"])
                    return cached
        except Exception:
            pass

    raw_stocks = fetch_vivek_screener_list("4183821")
    qcache = _load_quarters_cache()

    enriched = []
    if raw_stocks:
        with ThreadPoolExecutor(max_workers=max_workers) as ex:
            for item in ex.map(lambda s: _enrich_vivek_stock(s, qcache), raw_stocks):
                if item:
                    enriched.append(item)

    # Resolve verified NSE industries and strip any alcohol-industry tickers
    if enriched and resolve_industries is not None:
        try:
            ind_map = resolve_industries([
                {"symbol": s["symbol"], "screener_slug": s.get("screener_slug", s["symbol"])}
                for s in enriched
            ])
            for s in enriched:
                info = ind_map.get(s["symbol"].upper())
                if info and info.get("industry"):
                    s["sector"] = info["industry"]
                    s["sub_industry"] = info.get("sub_industry", info["industry"])
        except Exception:
            pass
    enriched = filter_out_alcohol_stocks(enriched)

    # Requirement 1: Default sort strictly by % Down from Highest Price (highest discount first)
    enriched.sort(key=lambda x: (float(x.get("pct_down_from_high", 0.0)), float(x.get("vivek_score", 0.0))), reverse=True)

    # Launch polite background Screener 13-quarter hydration for positive-growth candidates
    hydrate_slugs = [
        s.get("screener_slug", s["symbol"])
        for s in enriched
        if s.get("np_qtr", 0) > 0 and (s["fundamentals"].get("np_growth_pct", 0) or 0) >= 0
    ]
    if hydrate_slugs:
        threading.Thread(target=_hydrate_screener_quarters_async, args=(hydrate_slugs,), daemon=True).start()

    highest_qtr_list = [s for s in enriched if s.get("is_highest_ever_qtr")]
    best_picks = sorted(
        [s for s in enriched if s.get("is_top_pick")],
        key=lambda x: (float(x.get("vivek_score", 0.0)), float(x.get("upside_to_high_pct", 0.0))),
        reverse=True,
    )

    t_elapsed = round(time.time() - t_start, 2)
    payload = {
        "status": "success",
        "mode": "vivek",
        "strategy": "Vivek Singhal Value Investing & Record Qtr Profits",
        "source_url": VIVEK_SCREEN_URL,
        "timestamp": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        "scan_duration_sec": t_elapsed,
        "total_scanned_stocks": len(raw_stocks),
        "total_triggers_found": len(enriched),
        "signals": enriched,
        "summary": {
            "total_screen_stocks": len(enriched),
            "highest_qtr_profit_count": len(highest_qtr_list),
            "top_high_return_picks_count": len(best_picks),
            "actionable_buys": len(best_picks),
            "actionable_sells": 0,
            "not_suitable": max(0, len(enriched) - len(highest_qtr_list)),
            "pro_enhanced_picks": len(best_picks),
        },
    }

    clean = sanitize_payload(payload)
    try:
        with open(CACHE_FILE, "w", encoding="utf-8") as f:
            json.dump(clean, f, indent=2)
    except Exception as e:
        print(f"Error saving Vivek cache: {e}")

    return clean


if __name__ == "__main__":
    t0 = time.time()
    out = run_vivek_screener(force_refresh=True)
    sigs = out["signals"]
    hi = [s for s in sigs if s["is_highest_ever_qtr"]]
    top = sorted([s for s in sigs if s["is_top_pick"]], key=lambda x: x["vivek_score"], reverse=True)
    print(f"Done in {time.time()-t0:.2f}s | All={len(sigs)} | HighestQtr={len(hi)} | BestPicks={len(top)}")
    print("\nTop 5 Deepest % Down from 5Y Peak:")
    for s in sigs[:5]:
        print(f"  {s['symbol']:12} | CMP={s['current_price']:8.2f} | 5YHigh={s['highest_price']:8.2f} | Down=-{s['pct_down_from_high']}% | HighQ={s['is_highest_ever_qtr']} | Pat={s['pattern']}")
    print("\nTop 8 Best High-Return Picks (Record Qtr + Bullish Chart):")
    for s in top[:8]:
        print(f"  {s['symbol']:12} | Score={s['vivek_score']:4.1f} | Down=-{s['pct_down_from_high']}% (+{s['upside_to_high_pct']}%) | {s['pattern']} | {s['qtr_summary']}")
