"""
Verified Industry & Sector Mapper for NSE/BSE Stocks
====================================================
Resolves consistent, canonical Indian market industry names using:
1. Official NSE Nifty Total Market CSV (ind_niftytotalmarket_list.csv)
2. Persistent disk cache (cache/symbol_industries.json)
3. Yahoo Finance quote search sector/industry metadata
4. Polite Screener.in company page fallback (for BSE-only numeric tickers)
"""

import os
import re
import csv
import io
import json
import html
import time
import threading
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
import requests

CACHE_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "cache")
os.makedirs(CACHE_DIR, exist_ok=True)
INDUSTRY_CACHE_FILE = os.path.join(CACHE_DIR, "symbol_industries.json")
NSE_CSV_CACHE_FILE = os.path.join(CACHE_DIR, "nse_totalmarket_industries.json")

_IND_LOCK = threading.Lock()
_NSE_INDUSTRY_MAP = None
_MEM_CACHE = None

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
)


def _load_disk_cache() -> dict:
    global _MEM_CACHE
    if _MEM_CACHE is not None:
        return _MEM_CACHE
    if os.path.exists(INDUSTRY_CACHE_FILE):
        try:
            with open(INDUSTRY_CACHE_FILE, "r", encoding="utf-8") as f:
                data = json.load(f)
                if isinstance(data, dict):
                    _MEM_CACHE = data
                    return _MEM_CACHE
        except Exception:
            pass
    _MEM_CACHE = {}
    return _MEM_CACHE


def _save_disk_cache(data: dict):
    with _IND_LOCK:
        try:
            with open(INDUSTRY_CACHE_FILE, "w", encoding="utf-8") as f:
                json.dump(data, f, indent=2)
        except Exception:
            pass


def _get_nse_totalmarket_map() -> dict:
    """Fetches & caches official NSE Nifty Total Market symbol->industry map (refreshed weekly)."""
    global _NSE_INDUSTRY_MAP
    if _NSE_INDUSTRY_MAP is not None:
        return _NSE_INDUSTRY_MAP

    if os.path.exists(NSE_CSV_CACHE_FILE):
        try:
            if (time.time() - os.path.getmtime(NSE_CSV_CACHE_FILE)) < 7 * 86400:
                with open(NSE_CSV_CACHE_FILE, "r", encoding="utf-8") as f:
                    _NSE_INDUSTRY_MAP = json.load(f)
                    return _NSE_INDUSTRY_MAP
        except Exception:
            pass

    mapping = {}
    try:
        r = requests.get(
            "https://nsearchives.nseindia.com/content/indices/ind_niftytotalmarket_list.csv",
            headers={"User-Agent": USER_AGENT},
            timeout=10,
        )
        if r.status_code == 200 and "Symbol" in r.text:
            for row in csv.DictReader(io.StringIO(r.text)):
                sym = (row.get("Symbol") or "").strip().upper()
                ind = (row.get("Industry") or "").strip()
                if sym and ind:
                    mapping[sym] = {"industry": ind, "sub_industry": ind, "source": "NSE Official"}
            if mapping:
                try:
                    with open(NSE_CSV_CACHE_FILE, "w", encoding="utf-8") as f:
                        json.dump(mapping, f, indent=2)
                except Exception:
                    pass
    except Exception:
        pass

    _NSE_INDUSTRY_MAP = mapping
    return _NSE_INDUSTRY_MAP


def canonicalize_industry(raw_sector: str, raw_industry: str = "") -> str:
    """
    Maps Yahoo Finance / Screener.in sector & industry strings cleanly onto
    NSE's canonical Industry taxonomy so identical industries never split across labels.
    """
    s = (raw_sector or "").lower()
    i = (raw_industry or "").lower()
    combined = f"{s} {i}"

    if any(k in combined for k in ("auto", "vehicle", "passenger car", "motor", "tyre", "bearing")):
        return "Automobile and Auto Components"
    if any(k in combined for k in ("pharma", "health", "biotech", "drug", "hospital", "medical", "diagnostic")):
        return "Healthcare"
    if any(k in combined for k in ("chemical", "agrochemical", "fertilizer", "petrochemical")):
        return "Chemicals"
    if any(k in combined for k in ("bank", "financial", "insurance", "capital market", "asset management", "credit", "nbfc", "broking", "wealth")):
        return "Financial Services"
    if any(k in combined for k in ("steel", "metal", "mining", "aluminium", "aluminum", "copper", "zinc", "iron")):
        return "Metals & Mining"
    if any(k in combined for k in ("software", "information technology", "it services", "semiconductor", "computer")):
        return "Information Technology"
    if any(k in combined for k in ("oil", "gas", "petroleum", "refining", "energy", "coal")):
        return "Oil Gas & Consumable Fuels"
    if any(k in combined for k in ("power", "utilities", "electric utilities", "renewable")):
        return "Power"
    if any(k in combined for k in ("textile", "apparel", "garment", "fabric", "spinning", "footwear")):
        return "Textiles"
    if any(k in combined for k in ("real estate", "realty", "reit", "property")):
        return "Realty"
    if any(k in combined for k in ("construction", "cement", "infrastructure", "building materials", "engineering & construction")):
        return "Construction"
    if any(k in combined for k in ("capital goods", "electrical equipment", "electronic component", "industrial", "machinery", "aerospace", "defense", "defence", "shipbuilding", "cables", "wires", "insulator", "pipes", "plastic", "packaging")):
        return "Capital Goods"
    if any(k in combined for k in ("jewel", "watches", "luxury", "consumer electronics", "appliances", "furnishing", "consumer durables")):
        return "Consumer Durables"
    if any(k in combined for k in ("fmcg", "food", "beverage", "household", "personal care", "consumer packaged", "dairy", "packaged foods", "tobacco", "sugar", "agricultur", "farm product", "meat")):
        return "Fast Moving Consumer Goods"
    if any(k in combined for k in ("hospitality", "hotel", "restaurant", "retail", "internet", "e-commerce", "consumer services", "travel", "leisure")):
        return "Consumer Services"
    if any(k in combined for k in ("logistics", "trucking", "freight", "shipping", "aviation", "airline", "courier", "ports", "services")):
        return "Services"
    if any(k in combined for k in ("telecom", "wireless", "communication services")):
        return "Telecommunication"
    if any(k in combined for k in ("media", "entertainment", "publishing", "broadcasting")):
        return "Media Entertainment & Publication"

    return (raw_industry or raw_sector or "Other Equities").strip()


def _lookup_yahoo_industry(symbol: str) -> dict | None:
    clean = symbol.upper().replace(".NS", "").replace(".BO", "").strip()
    variants = [f"{clean}.BO"] if clean.isdigit() else [f"{clean}.NS", f"{clean}.BO"]
    for qsym in variants:
        try:
            url = f"https://query1.finance.yahoo.com/v1/finance/search?q={urllib.parse.quote(qsym)}&quotesCount=1&newsCount=0"
            r = requests.get(url, headers={"User-Agent": USER_AGENT}, timeout=6)
            if r.status_code == 200:
                quotes = r.json().get("quotes", [])
                if quotes:
                    q = quotes[0]
                    sec = q.get("sectorDisp") or q.get("sector") or ""
                    ind = q.get("industryDisp") or q.get("industry") or ""
                    if sec or ind:
                        canon = canonicalize_industry(sec, ind)
                        return {
                            "industry": canon,
                            "sub_industry": ind or sec,
                            "source": "Yahoo Finance",
                        }
        except Exception:
            continue
    return None


def _lookup_screener_industry(slug: str) -> dict | None:
    try:
        url = f"https://www.screener.in/company/{urllib.parse.quote(slug)}/"
        r = requests.get(url, headers={"User-Agent": USER_AGENT}, timeout=8)
        if r.status_code == 200:
            peers = [
                html.unescape(re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", p))).strip()
                for p in re.findall(r'href="/market/[^"]+"[^>]*>(.*?)</a>', r.text, re.DOTALL)
            ]
            if peers:
                broad = peers[0]
                sub = peers[-1]
                return {
                    "industry": canonicalize_industry(broad, sub),
                    "sub_industry": sub,
                    "source": "Screener.in",
                }
    except Exception:
        pass
    return None


def resolve_industries(symbol_entries: list) -> dict:
    """
    Resolves {symbol: {'industry': ..., 'sub_industry': ...}} for a list of dicts
    having {'symbol': ..., 'screener_slug': optional}.
    Uses NSE CSV -> disk cache -> Yahoo search -> polite Screener.in fallback.
    """
    nse_map = _get_nse_totalmarket_map()
    cache = _load_disk_cache()
    result = {}
    to_fetch = []

    for entry in symbol_entries:
        sym = (entry.get("symbol") or "").upper().replace(".NS", "").replace(".BO", "").strip()
        if not sym:
            continue
        if sym in nse_map:
            result[sym] = nse_map[sym]
        elif sym in cache and cache[sym].get("industry"):
            cached_entry = dict(cache[sym])
            cached_entry["industry"] = canonicalize_industry(cached_entry["industry"], cached_entry.get("sub_industry", ""))
            result[sym] = cached_entry
        else:
            to_fetch.append((sym, entry.get("screener_slug") or sym))

    if to_fetch:
        def _worker(pair):
            sym, slug = pair
            res = _lookup_yahoo_industry(sym)
            if not res and slug != sym:
                res = _lookup_yahoo_industry(slug)
            return sym, slug, res

        need_screener = []
        with ThreadPoolExecutor(max_workers=8) as ex:
            for sym, slug, res in ex.map(_worker, to_fetch):
                if res:
                    result[sym] = res
                    cache[sym] = res
                else:
                    need_screener.append((sym, slug))

        # Polite sequential Screener.in lookup only for BSE-only numeric codes
        for sym, slug in need_screener:
            res = _lookup_screener_industry(slug)
            if res:
                result[sym] = res
                cache[sym] = res
            else:
                result[sym] = {"industry": "Other Equities", "sub_industry": "Equities", "source": "Fallback"}
            time.sleep(0.35)

        _save_disk_cache(cache)

    return result
