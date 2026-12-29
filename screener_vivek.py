"""
Vivek Singhal Value Investing & Record Quarterly Profit Strategy Engine
=====================================================================
Powered by Screener.in Value Investing screen:
https://www.screener.in/screens/4183821/value-investing-style/

Implements:
1. Fetches all companies from Screener.in (4183821), always skipping alcohol stocks.
2. Classifies every company accurately into PSU vs Non-PSU using live NSE PSU indices
   (NIFTY PSE, NIFTY PSU Bank, NIFTY CPSE) + verified Central/State PSU registry.
3. Fetches split-adjusted All-Time Top (High.All) and 32-quarter Net Profit history via
   TradingView India Scanner + Screener.in 13-quarter verification + 5Y daily OHLCV.
4. Sorts strictly by % Down from Top (deepest discounts first) and marks companies that
   posted their Highest Quarterly Profit in the Last 12 Quarters (as well as All-Time/8Y peak).
5. Analyzes technical chart patterns (Cup & Handle, Double Bottom Reversal, Flat Base, Bull Flag,
   50 EMA Reclaim & Accumulation Box) with Entry, SL & Target levels.
"""

import os
import re
import csv
import json
import time
import html
import threading
import urllib.request
from io import StringIO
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
PSU_CACHE_FILE = os.path.join(CACHE_DIR, "psu_universe.json")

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

V40_NEXT_ALCOHOL_EXCLUDED = ["UNITDSPR", "RADICO", "UBL"]

# Exact V40 Companies from Attached Sheet (after red strikethrough replacements:
# NIFTYBEES -> LT, BANKBEES -> SBIN, WHIRLPOOL -> VOLTAS, AKZOINDIA -> MARUTI)
V40_UNIVERSE = [
    ("LT", "Larsen & Toubro", "Conglomerate"),
    ("RELIANCE", "Reliance Industries", "Conglomerate"),
    ("SBIN", "State Bank of India", "Banks"),
    ("HDFCBANK", "HDFC Bank", "Banks"),
    ("ICICIBANK", "ICICI Bank", "Banks"),
    ("AXISBANK", "Axis Bank", "Banks"),
    ("KOTAKBANK", "Kotak Mahindra Bank", "Banks"),
    ("HCLTECH", "HCL Technologies", "IT"),
    ("INFY", "Infosys", "IT"),
    ("TCS", "Tata Consultancy Services", "IT"),
    ("HDFCAMC", "HDFC AMC", "Non-Banking"),
    ("NAM-INDIA", "Nippon Life India AMC", "Non-Banking"),
    ("HDFCLIFE", "HDFC Life Insurance", "Non-Banking"),
    ("ICICILIFE", "ICICI Pru Life (ICICIPRULI)", "Non-Banking"),
    ("ICICIGI", "ICICI Lombard GIC", "Non-Banking"),
    ("BAJAJFINSV", "Bajaj Finserv", "Non-Banking"),
    ("BAJAJHLDNG", "Bajaj Holdings & Inv.", "Non-Banking"),
    ("BAJFINANCE", "Bajaj Finance", "Non-Banking"),
    ("HINDUNILVR", "Hindustan Unilever", "FMCG"),
    ("NESTLEIND", "Nestle India", "FMCG"),
    ("PGHH", "P&G Hygiene & Health Care", "FMCG"),
    ("PIDILITIND", "Pidilite Industries", "FMCG"),
    ("COLPAL", "Colgate-Palmolive", "FMCG"),
    ("DABUR", "Dabur India", "FMCG"),
    ("GILLETTE", "Gillette India", "FMCG"),
    ("MARICO", "Marico", "FMCG"),
    ("ITC", "ITC Ltd", "FMCG"),
    ("TITAN", "Titan Company", "Consumer Products"),
    ("PAGEIND", "Page Industries", "Consumer Products"),
    ("BATAINDIA", "Bata India", "Consumer Products"),
    ("HAVELLS", "Havells India", "Consumer Products"),
    ("VOLTAS", "Voltas Ltd", "Consumer Products"),
    ("GLAXO", "GlaxoSmithKline Pharma", "Pharma"),
    ("ABBOTINDIA", "Abbott India (ABBOTIND)", "Pharma"),
    ("PFIZER", "Pfizer Ltd", "Pharma"),
    ("SANOFI", "Sanofi India", "Pharma"),
    ("MARUTI", "Maruti Suzuki India", "Auto / Paint Repl."),
    ("ASIANPAINT", "Asian Paints", "Paint"),
    ("BERGEPAINT", "Berger Paints (BERGERPAINT)", "Paint"),
    ("BAJAJ-AUTO", "Bajaj Auto", "Auto"),
]

# Exact V40 Next Companies from Attached Sheet (Alcohol companies skipped per policy)
V40_NEXT_UNIVERSE = [
    ("CDSL", "CDSL", "Financial Services"),
    ("BSE", "BSE Ltd", "Financial Services"),
    ("JIOFIN", "Jio Financial Services", "Financial Services"),
    ("ANGELONE", "Angel One", "Financial Services"),
    ("CAMS", "CAMS", "Financial Services"),
    ("BAJAJHFL", "Bajaj Housing Finance", "Financial Services"),
    ("MCX", "Multi Commodity Exchange", "Financial Services"),
    ("ULTRACEMCO", "UltraTech Cement", "Cement"),
    ("ACC", "ACC Ltd", "Cement"),
    ("TEAMLEASE", "TeamLease Services", "Manpower"),
    ("QUESS", "Quess Corp", "Manpower"),
    ("ASTRAZEN", "AstraZeneca Pharma", "Pharma"),
    ("CIPLA", "Cipla", "Pharma"),
    ("ERIS", "Eris Lifesciences", "Pharma"),
    ("LALPATHLAB", "Dr Lal PathLabs", "Pharma"),
    ("APOLLOHOSP", "Apollo Hospitals", "Healthcare"),
    ("MEDANTA", "Global Health (Medanta)", "Healthcare"),
    ("FORTIS", "Fortis Healthcare", "Healthcare"),
    ("ADANIPORTS", "Adani Ports & SEZ", "Infra"),
    ("JSWINFRA", "JSW Infrastructure", "Infra"),
    ("AWL", "AWL Agri Business", "Consumer Product"),
    ("GODREJCP", "Godrej Consumer Products", "Consumer Product"),
    ("DIXON", "Dixon Technologies", "Consumer Product"),
    ("KAJARIACER", "Kajaria Ceramics", "Consumer Product"),
    ("HONAUT", "Honeywell Automation", "Consumer Product"),
    ("DMART", "Avenue Supermarts (DMart)", "Consumer Product"),
    ("RELAXO", "Relaxo Footwears", "Consumer Product"),
    ("BLUESTARCO", "Blue Star", "Consumer Product"),
    ("BOSCHLTD", "Bosch Ltd", "Auto"),
    ("EICHERMOT", "Eicher Motors", "Auto"),
    ("MRF", "MRF Ltd", "Auto"),
    ("M&M", "Mahindra & Mahindra", "Auto"),
    ("TMPV", "Tata Motors PV (TATAMOTORS)", "Auto"),
    ("HYUNDAI", "Hyundai Motor India", "Auto"),
    ("INDHOTEL", "Indian Hotels Co.", "Hotel"),
    ("ITCHOTELS", "ITC Hotels", "Hotel"),
    ("UNITDSPR", "United Spirits", "Beverages"),
    ("RADICO", "Radico Khaitan", "Beverages"),
    ("UBL", "United Breweries", "Beverages"),
    ("VBL", "Varun Beverages", "Beverages"),
]

# Verified Central/State PSUs, PSU Banks, PSU Insurance, Defence/Rail/Power/Energy PSUs
KNOWN_PSU_SYMBOLS = {
    # Maharatna / Navratna / Miniratna Energy, Oil, Gas, Coal, Power & Mining PSUs
    "COALINDIA", "MAHACOAL", "ONGC", "OIL", "IOC", "BPCL", "HINDPETRO", "GAIL", "PETRONET",
    "CHENNPETRO", "MRPL", "IGL", "MGL", "GUJGASLTD", "GSPL", "GUJENERGY", "GMDCLTD",
    "NTPC", "NTPCGREEN", "POWERGRID", "NHPC", "SJVN", "NLCINDIA", "PTC", "IREDA",
    "PFC", "RECLTD", "HUDCO", "IRFC",
    "NMDC", "NMDCS", "SAIL", "NATIONALUM", "HINDCOPPER", "MOIL", "KIOCL", "GMDC",
    # Defence, Heavy Engineering, Rail, Logistics & Space/Tech PSUs
    "HAL", "BEL", "MAZDOCK", "COCHINSHIP", "GRSE", "BDL", "BEML", "MIDHANI", "BHEL",
    "IRCTC", "RVNL", "RAILTEL", "RITES", "IRCON", "CONCOR", "SCI", "ENGINERSIN", "NBCC",
    "MSTC", "MMTC", "STCINDIA", "ITI", "BALMLAWRIE", "ITDC", "NHIT",
    # PSU Fertilizers & Chemicals
    "GNFC", "GSFC", "RCF", "NFL", "FACT",
    # PSU Insurance & Banking
    "LICI", "GICRE", "NIACL",
    "SBIN", "BANKBARODA", "PNB", "CANBK", "UNIONBANK", "INDIANB", "BANKINDIA",
    "MAHABANK", "IOB", "CENTRALBK", "UCOBANK", "PSB", "IDBI", "J&KBANK",
}

PSU_SUB_LABELS = {
    "SBIN": "PSU Bank", "BANKBARODA": "PSU Bank", "PNB": "PSU Bank", "CANBK": "PSU Bank",
    "UNIONBANK": "PSU Bank", "INDIANB": "PSU Bank", "BANKINDIA": "PSU Bank", "MAHABANK": "PSU Bank",
    "IOB": "PSU Bank", "CENTRALBK": "PSU Bank", "UCOBANK": "PSU Bank", "PSB": "PSU Bank",
    "IDBI": "PSU Bank", "J&KBANK": "PSU Bank (State)",
    "LICI": "PSU Insurance", "GICRE": "PSU Insurance", "NIACL": "PSU Insurance",
    "HAL": "PSU Defence", "BEL": "PSU Defence", "MAZDOCK": "PSU Defence", "COCHINSHIP": "PSU Defence",
    "GRSE": "PSU Defence", "BDL": "PSU Defence", "BEML": "PSU Defence", "MIDHANI": "PSU Defence",
    "IRCTC": "PSU Railway", "IRFC": "PSU Railway Fin", "RVNL": "PSU Railway", "RAILTEL": "PSU Railway",
    "RITES": "PSU Railway", "IRCON": "PSU Railway", "CONCOR": "PSU Logistics",
    "PFC": "PSU Finance", "RECLTD": "PSU Finance", "IREDA": "PSU Finance", "HUDCO": "PSU Finance",
    "NTPC": "PSU Power", "NTPCGREEN": "PSU Power", "POWERGRID": "PSU Power", "NHPC": "PSU Power",
    "SJVN": "PSU Power", "NLCINDIA": "PSU Power", "GUJENERGY": "State PSU Energy",
    "COALINDIA": "PSU Mining", "MAHACOAL": "PSU Coal (CIL)", "NMDC": "PSU Mining",
    "SAIL": "PSU Metals", "NATIONALUM": "PSU Metals", "HINDCOPPER": "PSU Metals",
    "ONGC": "PSU Oil & Gas", "OIL": "PSU Oil & Gas", "IOC": "PSU Oil & Gas", "BPCL": "PSU Oil & Gas",
    "HINDPETRO": "PSU Oil & Gas", "GAIL": "PSU Oil & Gas", "PETRONET": "PSU Gas JV",
    "CHENNPETRO": "PSU Refinery", "MRPL": "PSU Refinery", "GNFC": "State PSU Chem",
    "BHEL": "PSU Cap Goods", "SCI": "PSU Shipping", "NHIT": "PSU Infra Trust",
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


def fetch_psu_symbols() -> set:
    """Loads official NSE PSE / PSU Bank / CPSE index constituents merged with verified PSU list."""
    if os.path.exists(PSU_CACHE_FILE):
        try:
            if (time.time() - os.path.getmtime(PSU_CACHE_FILE)) < 86400:
                with open(PSU_CACHE_FILE, "r", encoding="utf-8") as f:
                    cached = json.load(f)
                if isinstance(cached, list) and cached:
                    return set(cached) | KNOWN_PSU_SYMBOLS
        except Exception:
            pass

    psu_syms = set(KNOWN_PSU_SYMBOLS)
    urls = [
        "https://nsearchives.nseindia.com/content/indices/ind_niftypselist.csv",
        "https://nsearchives.nseindia.com/content/indices/ind_niftypsubanklist.csv",
        "https://www.niftyindices.com/IndexConstituent/ind_niftycpselist.csv",
    ]
    headers = {"User-Agent": USER_AGENT, "Referer": "https://www.nseindia.com/"}
    for url in urls:
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=8) as resp:
                txt = resp.read().decode("utf-8", errors="replace")
            if "Symbol" not in txt:
                continue
            reader = csv.DictReader(StringIO(txt))
            for row in reader:
                sym = (row.get("Symbol") or "").strip().upper()
                if sym:
                    psu_syms.add(sym)
        except Exception:
            continue

    try:
        with open(PSU_CACHE_FILE, "w", encoding="utf-8") as f:
            json.dump(sorted(psu_syms), f, indent=2)
    except Exception:
        pass
    return psu_syms


def classify_psu(symbol: str, name: str, psu_set: set) -> tuple[bool, str]:
    sym_u = (symbol or "").upper().strip()
    if sym_u in psu_set:
        return True, PSU_SUB_LABELS.get(sym_u, "Central / State PSU")
    return False, "Private / Non-PSU"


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
            links = re.findall(r'/company/([^/"\']+)/', r)
            raw_sym = html.unescape(links[0]).upper().strip() if links else cols[1].upper().strip()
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


def _fetch_tv_batch(stocks: list) -> dict:
    """
    Fetches split-adjusted All-Time High (High.All), 52W High, CMP, P/E, MCap,
    and up to 32 quarters of Net Income & Revenue in INR from TradingView India Scanner.
    """
    tv_map = {}
    tickers = []
    seen_t = set()
    sym_lookup = {}

    def _add_t(tv_t, orig_sym):
        if tv_t not in seen_t:
            seen_t.add(tv_t)
            tickers.append(tv_t)
            sym_lookup[tv_t] = orig_sym

    for s in stocks:
        sym = (s.get("symbol") or "").strip().upper()
        slug = (s.get("screener_slug") or sym).strip().upper()
        if not sym or " " in sym:
            continue
        if sym.isdigit():
            _add_t(f"BSE:{sym}", sym)
        else:
            _add_t(f"NSE:{sym}", sym)
            if "-" in sym:
                _add_t(f"NSE:{sym.replace('-', '_')}", sym)
            if slug != sym and " " not in slug:
                _add_t(f"BSE:{slug}" if slug.isdigit() else f"NSE:{slug}", sym)

    cols = [
        "name", "close", "High.All", "price_52_week_high", "net_income_fq_h",
        "sector", "industry", "price_earnings_ttm", "market_cap_basic", "total_revenue_fq_h",
        "price_52_week_low"
    ]
    for i in range(0, len(tickers), 160):
        chunk = tickers[i:i + 160]
        body = json.dumps({"symbols": {"tickers": chunk}, "columns": cols}).encode("utf-8")
        req = urllib.request.Request(
            "https://scanner.tradingview.com/india/scan",
            data=body,
            headers={"Content-Type": "application/json", "User-Agent": USER_AGENT},
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=14) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            for row in data.get("data", []):
                tv_ticker = row.get("s", "")
                mapped_sym = sym_lookup.get(tv_ticker, tv_ticker.split(":")[-1])
                d = row.get("d") or []
                if len(d) < 5:
                    continue
                if mapped_sym in tv_map and tv_ticker.startswith("BSE:"):
                    continue
                raw_qh = d[4] if isinstance(d[4], list) else []
                raw_rh = d[9] if (len(d) > 9 and isinstance(d[9], list)) else []
                q_hist_cr = [round(float(v) / 1e7, 2) for v in raw_qh if v is not None]
                r_hist_cr = [round(float(v) / 1e7, 2) for v in raw_rh if v is not None]
                tv_map[mapped_sym] = {
                    "close": safe_num(d[1], 0.0, 2),
                    "ath": safe_num(d[2], 0.0, 2),
                    "high_52w": safe_num(d[3], 0.0, 2),
                    "low_52w": safe_num(d[10], 0.0, 2) if len(d) > 10 and d[10] is not None else 0.0,
                    "q_hist_cr": q_hist_cr,      # Newest-first! [0] = latest quarter
                    "rev_hist_cr": r_hist_cr,    # Newest-first!
                    "tv_sector": d[5] or "",
                    "tv_industry": d[6] or "",
                    "pe_ttm": safe_num(d[7], None, 1) if len(d) > 7 and d[7] is not None else None,
                    "mcap_cr": safe_num(float(d[8]) / 1e7, 0.0, 0) if len(d) > 8 and d[8] is not None else 0.0,
                }
        except Exception as e:
            print(f"[VIVEK] TradingView batch warning: {e}")
    return tv_map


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
    encoded_slug = urllib.request.quote(slug, safe="&")
    for suffix in ("/consolidated/", "/"):
        url = f"https://www.screener.in/company/{encoded_slug}{suffix}"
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
    """Politely fills cache/screener_quarters.json in the background without hitting 429 bursts."""
    global _HYDRATING_QTRS
    with _QTR_LOCK:
        if _HYDRATING_QTRS:
            return
        _HYDRATING_QTRS = True
    try:
        qcache = _load_quarters_cache()
        now_ts = time.time()
        ttl = 14 * 86400
        todo = [
            slug for slug in slugs
            if slug and " " not in slug and (slug not in qcache or (now_ts - float(qcache[slug].get("fetched_ts", 0))) > ttl)
        ]
        for idx, slug in enumerate(todo):
            res = _fetch_screener_13q(slug)
            if res and res.get("rate_limited"):
                time.sleep(10.0)
                continue
            if res:
                qcache[slug] = res
                if (idx + 1) % 8 == 0:
                    _save_quarters_cache(qcache)
            time.sleep(2.2)
        _save_quarters_cache(qcache)
    finally:
        _HYDRATING_QTRS = False


def _fetch_yahoo_quarterly_profit(sym: str, raw_slug: str) -> dict:
    """Fallback Yahoo quarterly + annual Net Income timeseries."""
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
            q_vals, a_vals = [], []
            for entry in res:
                if "quarterlyNetIncome" in entry:
                    for it in entry["quarterlyNetIncome"]:
                        rv = (it.get("reportedValue") or {}).get("raw")
                        if rv is not None:
                            q_vals.append(round(float(rv) / 1e7, 2))
                if "annualNetIncome" in entry:
                    for it in entry["annualNetIncome"]:
                        rv = (it.get("reportedValue") or {}).get("raw")
                        if rv is not None:
                            a_vals.append(round(float(rv) / 1e7, 2))
            if q_vals or a_vals:
                return {"q_vals": q_vals, "a_vals": a_vals}
        except Exception:
            continue
    return {"q_vals": [], "a_vals": []}


def detect_value_chart_pattern(df: pd.DataFrame) -> dict:
    """
    Analyzes technical chart patterns tailored for Value + Record-Profit stocks:
    - Uses strict Dan Zanger patterns in Stage-2 uptrends (>50 EMA and near 200 DMA)
    - Detects Double Bottom Reversal, Tight Accumulation Box, Stage-2 Recovery, and Base Coils.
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

    z_pat = detect_zanger_pattern(df) if (len(df) >= 120 and curr_close > ema50 and curr_close > dma200 * 0.95) else None
    if z_pat:
        pivot = float(z_pat["pivot_price"])
        pct_piv = ((curr_close - pivot) / pivot) * 100.0 if pivot > 0 else 0.0
        setup_quality = 35 if (-4.5 <= pct_piv <= 5.0) else 24
        signal_state = "BREAKOUT / COILED BASE" if (-4.5 <= pct_piv <= 5.0) else "EXTENDED FROM BASE"
        return {
            "pattern": z_pat["pattern"],
            "pattern_desc": z_pat["pattern_desc"],
            "pivot_price": round(pivot, 2),
            "base_low": round(float(z_pat["base_low"]), 2),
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

    recent_90 = df.tail(min(90, len(df))).reset_index(drop=True)
    recent_25 = df.tail(min(25, len(df)))
    box_high = safe_num(recent_25["high"].max(), curr_close * 1.05, 2)
    box_low = safe_num(recent_25["low"].min(), curr_close * 0.93, 2)
    box_range_pct = ((box_high - box_low) / box_high) * 100.0 if box_high > 0 else 20.0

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


def _evaluate_quarterly_records(stock: dict, qcache: dict, tv_info: dict) -> dict:
    """
    Evaluates:
    1) is_highest_12q: Is Latest Quarter Profit the highest in the Last 12 Quarters (3 Years)?
    2) is_highest_ever_qtr: Is Latest Quarter Profit the highest across full available history (up to 32Q/8Y)?
    Prefers Screener #quarters when cached (exact Indian GAAP/Ind-AS published numbers),
    then TradingView 32Q history (fast, internally consistent INR), then Yahoo fallback.
    """
    sym = stock["symbol"]
    raw_slug = stock.get("screener_slug", sym)
    np_qtr = float(stock.get("np_qtr") or 0.0)
    np_12m = float(stock.get("np_12m") or 0.0)
    q_var = stock.get("profit_var_pct")

    is_highest_12q = False
    is_highest_ever = False
    qtr_12_peak = None
    qtr_12_beat_pct = 0.0
    qtr_12_count = 0
    qtr_beat_pct = 0.0
    prev_peak_qtr = None
    qtr_source = "Screener Table"
    qtr_summary = f"Latest Qtr NP: ₹{np_qtr:,.1f} Cr"

    q_entry = qcache.get(raw_slug) or qcache.get(sym)
    tv_q = list(tv_info.get("q_hist_cr") or []) if tv_info else []

    if q_entry and isinstance(q_entry.get("profits"), list) and len(q_entry["profits"]) >= 4:
        # Screener table is chronological oldest -> newest
        profits = [float(x) for x in q_entry["profits"]]
        periods = q_entry.get("periods") or []
        latest_val = profits[-1]
        latest_lbl = periods[-1] if periods else "Latest Qtr"
        last12 = profits[-12:]  # Up to last 12 quarters including latest
        qtr_12_count = len(last12)
        prior_11 = last12[:-1]
        prior_11_max = max(prior_11) if prior_11 else 0.0
        prior_all_max = max(profits[:-1])

        if latest_val > 0 and prior_11 and latest_val > prior_11_max:
            is_highest_12q = True
            qtr_12_peak = round(prior_11_max, 2)
            qtr_12_beat_pct = round(((latest_val - prior_11_max) / abs(prior_11_max)) * 100.0, 1) if prior_11_max != 0 else 100.0

        # Check all-time / full TV history as well before marking all-time highest
        if latest_val > 0 and latest_val > prior_all_max:
            if tv_q and len(tv_q) > len(profits):
                tv_latest = float(tv_q[0])
                tv_all_prior = max(float(x) for x in tv_q[1:])
                is_highest_ever = bool(tv_latest > 0 and tv_latest > tv_all_prior)
            else:
                is_highest_ever = True

        prev_peak_qtr = round(prior_all_max, 2)
        qtr_beat_pct = round(((latest_val - prior_all_max) / abs(prior_all_max)) * 100.0, 1) if (latest_val > prior_all_max and prior_all_max != 0) else qtr_12_beat_pct
        qtr_source = f"Screener {len(profits)}Q"
        if is_highest_12q:
            qtr_summary = f"{latest_lbl}: ₹{latest_val:,.1f} Cr > prior {len(prior_11)}Q peak ₹{prior_11_max:,.1f} Cr (+{qtr_12_beat_pct}%)"
        else:
            qtr_summary = f"{latest_lbl}: ₹{latest_val:,.1f} Cr vs {len(last12)}Q peak ₹{max(last12):,.1f} Cr"

    elif len(tv_q) >= 4:
        # TradingView net_income_fq_h is newest-first: [0] = latest
        latest_val = float(tv_q[0])
        last12 = tv_q[:12]
        qtr_12_count = len(last12)
        prior_11 = last12[1:]
        prior_11_max = max(prior_11) if prior_11 else 0.0
        prior_all_max = max(tv_q[1:])

        if latest_val > 0 and prior_11 and latest_val > prior_11_max:
            is_highest_12q = True
            qtr_12_peak = round(prior_11_max, 2)
            qtr_12_beat_pct = round(((latest_val - prior_11_max) / abs(prior_11_max)) * 100.0, 1) if prior_11_max != 0 else 100.0

        if latest_val > 0 and latest_val > prior_all_max:
            is_highest_ever = True

        prev_peak_qtr = round(prior_all_max, 2)
        qtr_beat_pct = round(((latest_val - prior_all_max) / abs(prior_all_max)) * 100.0, 1) if (is_highest_ever and prior_all_max != 0) else qtr_12_beat_pct
        qtr_source = f"TradingView {len(tv_q)}Q"
        disp_np = np_qtr if np_qtr > 0 else latest_val
        if is_highest_12q:
            qtr_summary = f"Latest Qtr ₹{disp_np:,.1f} Cr (TV ₹{latest_val:,.1f} Cr > {len(last12)}Q peak ₹{prior_11_max:,.1f} Cr, +{qtr_12_beat_pct}%)"
        else:
            qtr_summary = f"Latest Qtr ₹{disp_np:,.1f} Cr vs {len(last12)}Q peak ₹{max(last12):,.1f} Cr"

    elif np_qtr > 0 and (q_var is None or q_var > 0):
        yf_q = _fetch_yahoo_quarterly_profit(sym, raw_slug)
        q_vals = yf_q.get("q_vals", [])
        a_vals = yf_q.get("a_vals", [])
        if len(q_vals) >= 4:
            latest_yf = float(q_vals[-1])
            prior_q_max = max(float(x) for x in q_vals[:-1])
            qtr_12_count = len(q_vals)
            prior_a_avg = (max(float(x) for x in a_vals[:-1]) / 4.0) if len(a_vals) > 1 else 0.0
            np_12m_avg = (np_12m / 4.0) if np_12m > 0 else 0.0
            if latest_yf > prior_q_max and latest_yf > 0:
                is_highest_12q = True
                qtr_12_peak = round(prior_q_max, 2)
                qtr_12_beat_pct = round(((latest_yf - prior_q_max) / abs(prior_q_max)) * 100.0, 1) if prior_q_max != 0 else 100.0
                if latest_yf >= prior_a_avg * 0.95 and np_qtr >= np_12m_avg * 0.98:
                    is_highest_ever = True
                prev_peak_qtr = qtr_12_peak
                qtr_beat_pct = qtr_12_beat_pct
                qtr_source = f"Yahoo {len(q_vals)}Q + {len(a_vals)}Y"
                qtr_summary = f"Latest Qtr: ₹{np_qtr:,.1f} Cr > {len(q_vals)}Q peak ₹{prior_q_max:,.1f} Cr (+{qtr_12_beat_pct}%)"

    return {
        "is_highest_12q": bool(is_highest_12q),
        "is_highest_ever_qtr": bool(is_highest_ever),
        "qtr_12_peak": qtr_12_peak,
        "qtr_12_beat_pct": round(qtr_12_beat_pct, 1),
        "qtr_12_count": qtr_12_count,
        "prev_peak_qtr": prev_peak_qtr,
        "qtr_beat_pct": round(qtr_beat_pct, 1),
        "qtr_source": qtr_source,
        "qtr_summary": qtr_summary,
    }


def _enrich_vivek_stock(stock: dict, qcache: dict, tv_map: dict, psu_set: set) -> dict | None:
    sym = stock["symbol"]
    raw_slug = stock.get("screener_slug", sym)
    if is_alcohol_stock(sym, name=stock.get("name", "")):
        return None

    tv_info = tv_map.get(sym) or tv_map.get(raw_slug) or {}
    screener_cmp = float(stock.get("cmp", 0.0) or 0.0)
    tv_close = float(tv_info.get("close", 0.0) or 0.0)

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
        if tv_close > 0:
            curr_close = tv_close
        elif is_stale and screener_cmp > 0:
            curr_close = screener_cmp
        else:
            curr_close = latest_close if latest_close > 0 else screener_cmp

        prev_close = safe_num(df["close"].iloc[-1] if is_stale else df["close"].iloc[-2], curr_close, 2)
        day_chg_pct = round(((curr_close / prev_close) - 1.0) * 100.0, 2) if prev_close > 0 else 0.0

        high_5y = max(safe_num(df["high"].max(), curr_close, 2), curr_close)
        high_52w = max(safe_num(tv_info.get("high_52w", 0.0), 0.0, 2), safe_num(df["high"].tail(252).max(), curr_close, 2), curr_close)
        tv_low_52 = safe_num(tv_info.get("low_52w", 0.0), 0.0, 2)
        df_low_52 = safe_num(df["low"].tail(252).min(), curr_close, 2)
        low_52w = min(tv_low_52, df_low_52, curr_close) if tv_low_52 > 0 else min(df_low_52, curr_close)
        roc20 = safe_num(df["roc20"].iloc[-1] if "roc20" in df.columns else 0.0, 0.0, 2)
        roc60 = safe_num(df["roc60"].iloc[-1] if "roc60" in df.columns else 0.0, 0.0, 2)
        tech = detect_value_chart_pattern(df)
        has_ohlcv = True
    else:
        curr_close = tv_close if tv_close > 0 else screener_cmp
        if curr_close <= 0:
            return None
        day_chg_pct = 0.0
        high_5y = curr_close
        high_52w = max(safe_num(tv_info.get("high_52w", 0.0), 0.0, 2), curr_close)
        tv_low_52 = safe_num(tv_info.get("low_52w", 0.0), 0.0, 2)
        low_52w = min(tv_low_52, curr_close) if tv_low_52 > 0 else curr_close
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

    # Use split-adjusted TradingView All-Time Top (High.All) when available, else 5Y High
    tv_ath = safe_num(tv_info.get("ath", 0.0), 0.0, 2)
    highest_top = max(tv_ath, curr_close) if tv_ath > 0 else high_5y
    top_label = "All-Time Top" if tv_ath > 0 else "5Y Top"

    pct_down_top = round(((highest_top - curr_close) / highest_top) * 100.0, 2) if highest_top > 0 else 0.0
    pct_down_52w = round(((high_52w - curr_close) / high_52w) * 100.0, 2) if high_52w > 0 else 0.0
    pct_above_52w_low = round(((curr_close - low_52w) / low_52w) * 100.0, 2) if low_52w > 0 else 0.0
    range_52w_span = high_52w - low_52w
    range_52w_pos_pct = round(((curr_close - low_52w) / range_52w_span) * 100.0, 1) if range_52w_span > 0 else 50.0
    range_52w_pos_pct = max(0.0, min(100.0, range_52w_pos_pct))

    is_near_52w_low = bool(low_52w > 0 and high_52w > low_52w and (pct_above_52w_low <= 10.0 or range_52w_pos_pct <= 15.0))
    is_near_52w_high = bool(high_52w > 0 and high_52w > low_52w and (pct_down_52w <= 10.0 or range_52w_pos_pct >= 85.0))
    if low_52w <= 0 or high_52w <= low_52w:
        w52_zone = "N/A"
        w52_badge = "badge-neutral"
    elif pct_above_52w_low <= 5.0:
        w52_zone = f"AT 52W LOW (+{pct_above_52w_low}%)"
        w52_badge = "badge-success"
    elif is_near_52w_low:
        w52_zone = f"NEAR 52W LOW (+{pct_above_52w_low}%)"
        w52_badge = "badge-cyan"
    elif pct_down_52w <= 5.0:
        w52_zone = f"AT 52W HIGH (-{pct_down_52w}%)"
        w52_badge = "badge-gold"
    elif is_near_52w_high:
        w52_zone = f"NEAR 52W HIGH (-{pct_down_52w}%)"
        w52_badge = "badge-warning"
    else:
        w52_zone = f"52W RANGE ({range_52w_pos_pct:.0f}%)"
        w52_badge = "badge-neutral"
    upside_to_top = round(((highest_top - curr_close) / curr_close) * 100.0, 1) if curr_close > 0 else 0.0

    # Evaluate 12-Quarter & All-Time Quarterly Net Profit records
    q_res = _evaluate_quarterly_records(stock, qcache, tv_info)
    is_highest_12q = q_res["is_highest_12q"]
    is_highest_ever = q_res["is_highest_ever_qtr"]
    tv_q_hist = tv_info.get("q_hist_cr") or []
    tv_r_hist = tv_info.get("rev_hist_cr") or []
    np_qtr = float(stock.get("np_qtr") or (tv_q_hist[0] if tv_q_hist else 0.0) or 0.0)
    np_12m = float(stock.get("np_12m") or (round(sum(tv_q_hist[:4]), 1) if len(tv_q_hist) >= 4 else 0.0) or 0.0)
    q_var = stock.get("profit_var_pct")
    if q_var is None and len(tv_q_hist) >= 5 and tv_q_hist[4] != 0:
        q_var = round(((tv_q_hist[0] - tv_q_hist[4]) / abs(tv_q_hist[4])) * 100.0, 1)
    sales_qtr = float(stock.get("sales_qtr") or (tv_r_hist[0] if tv_r_hist else 0.0) or 0.0)
    sales_var = stock.get("sales_var_pct")
    if sales_var is None and len(tv_r_hist) >= 5 and tv_r_hist[4] != 0:
        sales_var = round(((tv_r_hist[0] - tv_r_hist[4]) / abs(tv_r_hist[4])) * 100.0, 1)
    mcap_val = float(stock.get("mcap") or tv_info.get("mcap_cr") or 0.0)

    # Classify PSU vs Non-PSU
    is_psu, psu_type = classify_psu(sym, stock.get("name", ""), psu_set)

    # Risk, Stop-Loss & Target Ladder
    struct_sl = tech["supertrend"] if (tech["st_dir"] == 1 and tech["supertrend"] < curr_close) else tech["base_low"]
    hard_sl_cap = round(curr_close * 0.92, 2)
    noise_cap = round(curr_close * 0.975, 2)
    stop_loss = round(min(noise_cap, max(hard_sl_cap, float(struct_sl))), 2)
    risk_pct = round(((curr_close - stop_loss) / curr_close) * 100.0, 2)

    target1 = round(curr_close * 1.15, 2)
    target2 = round(max(curr_close * 1.30, min(highest_top, curr_close * 1.40)), 2)
    target_peak = round(highest_top if highest_top > curr_close * 1.05 else curr_close * 1.25, 2)

    # Vivek Score (0-100)
    if is_highest_ever:
        earn_pts = 32
    elif is_highest_12q:
        earn_pts = 28
    elif (q_var or 0) > 10 and np_qtr > 0:
        earn_pts = 14
    else:
        earn_pts = 4

    roce_val = float(stock.get("roce") or 0.0)
    pe_val = stock.get("pe") if stock.get("pe") is not None else tv_info.get("pe_ttm")
    qual_pts = min(14, int(roce_val / 3.0)) + (6 if (pe_val is not None and 5 <= pe_val <= 30) else 2)
    if 12.0 <= pct_down_top <= 55.0:
        disc_pts = 18
    elif 5.0 <= pct_down_top < 12.0:
        disc_pts = 12
    elif pct_down_top > 55.0:
        disc_pts = 10
    else:
        disc_pts = 8
    vivek_score = min(100, round(earn_pts + qual_pts + disc_pts + tech["tech_score"], 1))

    is_bullish_tech = tech["st_dir"] == 1 or curr_close >= tech["ema50"] or tech["tech_score"] >= 24
    is_top_pick = bool(is_highest_12q and is_bullish_tech and upside_to_top >= 10.0 and vivek_score >= 66)

    if is_top_pick:
        verdict = "TOP HIGH-RETURN PICK (12Q RECORD + BULLISH CHART)"
        verdict_badge = "badge-success"
        action_plan = (
            f"Highest Qtr Profit in last 12Q + {tech['pattern']}: Entry near ₹{curr_close:.2f} (50 EMA ₹{tech['ema50']:.2f}) | "
            f"SL ₹{stop_loss:.2f} (-{risk_pct}%) | T1 ₹{target1:.2f} | T2 ₹{target2:.2f} | Top ₹{target_peak:.2f} (+{upside_to_top}%)."
        )
    elif is_highest_12q:
        verdict = "HIGHEST PROFIT IN LAST 12Q — WATCH PIVOT"
        verdict_badge = "badge-cyan"
        action_plan = (
            f"{q_res['qtr_summary']}. Watch breakout above ₹{tech['pivot_price']:.2f} "
            f"with SL ₹{stop_loss:.2f} (-{risk_pct}%) targeting Top ₹{target_peak:.2f}."
        )
    elif is_bullish_tech and pct_down_top >= 15.0:
        verdict = "VALUE CHART REVERSAL"
        verdict_badge = "badge-warning"
        action_plan = (
            f"{tech['pattern']} {pct_down_top}% below top. SL ₹{stop_loss:.2f} (-{risk_pct}%), T1 ₹{target1:.2f}, Top ₹{target_peak:.2f}."
        )
    else:
        verdict = "DEEP DISCOUNT — WAIT FOR TREND RECLAIM"
        verdict_badge = "badge-neutral"
        action_plan = (
            f"Down {pct_down_top}% from top (₹{highest_top:.2f}). Wait for price to reclaim 50 EMA ₹{tech['ema50']:.2f}."
        )

    sector_disp = (tv_info.get("tv_industry") or tv_info.get("tv_sector") or "Equities")
    reasons = [
        f"Discount from {top_label}: -{pct_down_top}% (Top ₹{highest_top:,.1f} | 52W High ₹{high_52w:,.1f} | Upside: +{upside_to_top}%)",
        f"12Q Profit Check: {q_res['qtr_summary']} | YoY Var: {q_var if q_var is not None else '--'}% | ROCE: {roce_val}% | P/E: {pe_val or '--'}",
        f"Chart Pattern ({psu_type}): {tech['pattern']} — {tech['pattern_desc']}",
    ]

    return {
        "symbol": sym,
        "screener_slug": raw_slug,
        "name": stock["name"],
        "is_psu": is_psu,
        "psu_category": "PSU" if is_psu else "Non-PSU",
        "psu_type": psu_type,
        "sector": sector_disp,
        "signal_type": "BUY",
        "timeframe": "Daily (Value)",
        "trigger_date": datetime.now().strftime("%Y-%m-%d"),
        "days_ago": 0,
        "current_price": round(curr_close, 2),
        "day_chg_pct": day_chg_pct,
        "highest_price": round(highest_top, 2),
        "top_label": top_label,
        "high_5y": round(high_5y, 2),
        "high_52w": round(high_52w, 2),
        "low_52w": round(low_52w, 2),
        "pct_down_from_high": pct_down_top,
        "pct_down_from_52w": pct_down_52w,
        "pct_above_52w_low": pct_above_52w_low,
        "range_52w_pos_pct": range_52w_pos_pct,
        "is_near_52w_low": is_near_52w_low,
        "is_near_52w_high": is_near_52w_high,
        "w52_zone": w52_zone,
        "w52_badge": w52_badge,
        "upside_to_high_pct": upside_to_top,
        "trigger_price": tech["pivot_price"],
        "pivot_price": tech["pivot_price"],
        "pct_from_trigger": round(-pct_down_top, 2),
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
        "is_highest_12q": is_highest_12q,
        "is_highest_ever_qtr": is_highest_ever,
        "is_record_profit_price_down": bool(is_highest_ever and pct_down_top >= 5.0),
        "is_12q_profit_price_down": bool(is_highest_12q and pct_down_top >= 5.0),
        "qtr_12_peak": q_res["qtr_12_peak"],
        "qtr_12_beat_pct": q_res["qtr_12_beat_pct"],
        "qtr_12_count": q_res["qtr_12_count"],
        "np_qtr": round(np_qtr, 2),
        "sales_qtr": round(sales_qtr, 2),
        "prev_peak_qtr": q_res["prev_peak_qtr"],
        "qtr_beat_pct": q_res["qtr_beat_pct"],
        "qtr_source": q_res["qtr_source"],
        "qtr_summary": q_res["qtr_summary"],
        "is_top_pick": is_top_pick,
        "is_actionable": is_top_pick or (is_highest_12q and is_bullish_tech),
        "vivek_score": vivek_score,
        "confidence_score": int(round(vivek_score / 14.3)),
        "confidence_label": "TOP VALUE+12Q" if is_top_pick else ("12Q HIGHEST QTR" if is_highest_12q else "VALUE WATCH"),
        "suitability": verdict,
        "verdict_badge": verdict_badge,
        "reasons": reasons,
        "action_plan": action_plan,
        "has_ohlcv": has_ohlcv,
        "fundamentals": {
            "mcap": round(mcap_val, 0),
            "np": round(np_qtr, 2),
            "np_12m": round(np_12m, 2),
            "np_growth_pct": q_var if q_var is not None else 0.0,
            "sales": round(sales_qtr, 2),
            "sales_growth_pct": sales_var if sales_var is not None else 0.0,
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
    Runs the Vivek Singhal PSU vs Non-PSU Value Investing screener:
    - Fetches all Screener 4183821 companies (excluding alcohol stocks)
    - Separates into PSU & Non-PSU segments
    - Sorts strictly descending by % Down from Top (High.All / 5Y High)
    - Marks companies declaring Highest Quarterly Net Profit in Last 12 Quarters + All-Time Peak
    """
    t_start = time.time()

    if not force_refresh and os.path.exists(CACHE_FILE):
        try:
            if (time.time() - os.path.getmtime(CACHE_FILE)) < 600:
                with open(CACHE_FILE, "r", encoding="utf-8") as f:
                    cached = json.load(f)
                if (
                    cached.get("status") == "success"
                    and cached.get("signals")
                    and cached.get("v40_signals")
                    and "low_52w" in cached["signals"][0]
                    and "psu_count" in (cached.get("summary") or {})
                ):
                    cached["signals"] = filter_out_alcohol_stocks(cached["signals"])
                    cached["v40_signals"] = filter_out_alcohol_stocks(cached["v40_signals"])
                    return cached
        except Exception:
            pass

    raw_stocks = fetch_vivek_screener_list("4183821")
    raw_by_sym = {s["symbol"].upper(): s for s in raw_stocks}
    psu_set = fetch_psu_symbols()
    qcache = _load_quarters_cache()

    # Combine Screener 4183821 + V40 + V40 Next symbols (filtering alcohol stocks) for one fast TV batch
    v40_defs = []
    for sym, nm, cat in V40_UNIVERSE:
        if not is_alcohol_stock(sym, name=nm):
            v40_defs.append((sym.upper(), nm, cat, "V40"))
    for sym, nm, cat in V40_NEXT_UNIVERSE:
        if not is_alcohol_stock(sym, name=nm):
            v40_defs.append((sym.upper(), nm, cat, "V40Next"))

    extra_v40_raw = []
    for sym_u, nm, cat, grp in v40_defs:
        if sym_u not in raw_by_sym:
            extra_v40_raw.append({
                "sno": "",
                "symbol": sym_u,
                "screener_slug": sym_u,
                "name": nm,
                "cmp": 0.0,
                "pe": None,
                "mcap": 0.0,
                "div_yield": 0.0,
                "np_qtr": 0.0,
                "profit_var_pct": None,
                "sales_qtr": 0.0,
                "sales_var_pct": None,
                "roce": 0.0,
                "np_12m": 0.0,
            })

    tv_map = _fetch_tv_batch(raw_stocks + extra_v40_raw) if (raw_stocks or extra_v40_raw) else {}

    enriched = []
    if raw_stocks:
        with ThreadPoolExecutor(max_workers=max_workers) as ex:
            for item in ex.map(lambda s: _enrich_vivek_stock(s, qcache, tv_map, psu_set), raw_stocks):
                if item:
                    enriched.append(item)

    enriched_by_sym = {s["symbol"].upper(): s for s in enriched}
    v40_extra_enriched = {}
    if extra_v40_raw:
        with ThreadPoolExecutor(max_workers=max_workers) as ex:
            for item in ex.map(lambda s: _enrich_vivek_stock(s, qcache, tv_map, psu_set), extra_v40_raw):
                if item:
                    v40_extra_enriched[item["symbol"].upper()] = item

    # Resolve verified NSE industries across both Screener and V40/V40Next sets
    combined_for_ind = enriched + list(v40_extra_enriched.values())
    if combined_for_ind and resolve_industries is not None:
        try:
            ind_map = resolve_industries([
                {"symbol": s["symbol"], "screener_slug": s.get("screener_slug", s["symbol"])}
                for s in combined_for_ind
            ])
            for s in combined_for_ind:
                info = ind_map.get(s["symbol"].upper())
                if info and info.get("industry"):
                    s["sector"] = info["industry"]
                    s["sub_industry"] = info.get("sub_industry", info["industry"])
        except Exception:
            pass

    enriched = filter_out_alcohol_stocks(enriched)
    enriched_by_sym = {s["symbol"].upper(): s for s in enriched}

    # Build V40 & V40Next standalone payload sorted strictly by % Down from Top
    v40_signals = []
    for sym_u, nm, cat, grp in v40_defs:
        base = enriched_by_sym.get(sym_u) or v40_extra_enriched.get(sym_u)
        if not base:
            continue
        item = dict(base)
        item["v40_group"] = grp
        item["v40_category"] = cat
        v40_signals.append(item)
    v40_signals = filter_out_alcohol_stocks(v40_signals)
    v40_signals.sort(
        key=lambda x: (float(x.get("pct_down_from_high", 0.0)), float(x.get("qtr_12_beat_pct", 0.0))),
        reverse=True,
    )

    # Strict default sort: % Down from Top (deepest drop first)
    enriched.sort(
        key=lambda x: (float(x.get("pct_down_from_high", 0.0)), float(x.get("qtr_12_beat_pct", 0.0))),
        reverse=True,
    )

    # Launch polite Screener 13Q background verification
    hydrate_slugs = list(dict.fromkeys(
        [s.get("screener_slug", s["symbol"]) for s in enriched if s.get("np_qtr", 0) > 0]
        + [s.get("screener_slug", s["symbol"]) for s in v40_signals]
    ))
    if hydrate_slugs:
        threading.Thread(target=_hydrate_screener_quarters_async, args=(hydrate_slugs,), daemon=True).start()

    psu_list = [s for s in enriched if s.get("is_psu")]
    non_psu_list = [s for s in enriched if not s.get("is_psu")]
    highest_12q_list = [s for s in enriched if s.get("is_highest_12q")]
    highest_ever_list = [s for s in enriched if s.get("is_highest_ever_qtr")]
    best_picks = sorted(
        [s for s in enriched if s.get("is_top_pick")],
        key=lambda x: (float(x.get("pct_down_from_high", 0.0)), float(x.get("vivek_score", 0.0))),
        reverse=True,
    )

    v40_only = [s for s in v40_signals if s.get("v40_group") == "V40"]
    v40_next_only = [s for s in v40_signals if s.get("v40_group") == "V40Next"]

    t_elapsed = round(time.time() - t_start, 2)
    payload = {
        "status": "success",
        "mode": "vivek",
        "strategy": "Vivek Singhal Value Investing — PSU vs Non-PSU, V40 & V40 Next",
        "source_url": VIVEK_SCREEN_URL,
        "timestamp": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        "scan_duration_sec": t_elapsed,
        "total_scanned_stocks": len(raw_stocks),
        "total_triggers_found": len(enriched),
        "signals": enriched,
        "v40_signals": v40_signals,
        "summary": {
            "total_screen_stocks": len(enriched),
            "psu_count": len(psu_list),
            "non_psu_count": len(non_psu_list),
            "psu_highest_12q_count": sum(1 for s in psu_list if s.get("is_highest_12q")),
            "non_psu_highest_12q_count": sum(1 for s in non_psu_list if s.get("is_highest_12q")),
            "highest_12q_count": len(highest_12q_list),
            "highest_qtr_profit_count": len(highest_ever_list),
            "top_high_return_picks_count": len(best_picks),
            "v40_count": len(v40_only),
            "v40_next_count": len(v40_next_only),
            "v40_record_down_count": sum(1 for s in v40_only if s.get("is_record_profit_price_down")),
            "v40_next_record_down_count": sum(1 for s in v40_next_only if s.get("is_record_profit_price_down")),
            "v40_12q_down_count": sum(1 for s in v40_signals if s.get("is_12q_profit_price_down")),
            "v40_alcohol_skipped": V40_NEXT_ALCOHOL_EXCLUDED,
            "actionable_buys": len(best_picks),
            "actionable_sells": 0,
            "not_suitable": max(0, len(enriched) - len(highest_12q_list)),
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
    sm = out["summary"]
    print(f"Done in {time.time()-t0:.2f}s | Summary: {sm}")
    psu = [s for s in sigs if s["is_psu"]]
    non_psu = [s for s in sigs if not s["is_psu"]]
    print("\nTop 8 PSU (Sorted by % Down from Top):")
    for s in psu[:8]:
        mark = f"12Q-HIGH (+{s['qtr_12_beat_pct']}%)" if s["is_highest_12q"] else "No"
        print(f"  {s['symbol']:12} | {s['psu_type']:16} | CMP={s['current_price']:8.2f} | Top={s['highest_price']:8.2f} | Down=-{s['pct_down_from_high']:6.2f}% | 12Q={mark:18} | {s['pattern']}")
    print("\nTop 8 Non-PSU (Sorted by % Down from Top):")
    for s in non_psu[:8]:
        mark = f"12Q-HIGH (+{s['qtr_12_beat_pct']}%)" if s["is_highest_12q"] else "No"
        print(f"  {s['symbol']:12} | {s['psu_type']:16} | CMP={s['current_price']:8.2f} | Top={s['highest_price']:8.2f} | Down=-{s['pct_down_from_high']:6.2f}% | 12Q={mark:18} | {s['pattern']}")
