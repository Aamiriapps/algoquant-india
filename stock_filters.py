"""
Shared Ethical / Alcohol Exclusion Filter for All AlgoQuant Screeners
===================================================================
Excludes alcohol, brewery, distillery, liquor, winery, and AlcoBev stocks
across every universe and screener (Daily, Intraday, Momentum, Relative
Strength / Blooming Industries / Sector Rotation, and Dan Zanger Lab).
"""

import os
import re
import json

CACHE_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "cache")
SYMBOL_INDUSTRIES_FILE = os.path.join(CACHE_DIR, "symbol_industries.json")

# Verified NSE symbols & BSE numeric codes for Alcohol / Brewery / Distillery / Winery / AlcoBev producers
ALCOHOL_EXCLUDED_SYMBOLS = {
    "ABDL",         # Allied Blenders and Distillers Ltd.
    "UBL",          # United Breweries Ltd.
    "UNITDSPR",     # United Spirits Ltd.
    "MCDOWELL-N",   # Legacy United Spirits ticker
    "RADICO",       # Radico Khaitan Ltd.
    "TI",           # Tilaknagar Industries Ltd.
    "TILAKNAGAR",   # Tilaknagar Industries alias
    "GLOBUSSPR",    # Globus Spirits Ltd.
    "SULA",         # Sula Vineyards Ltd.
    "GMBREW",       # G M Breweries Ltd.
    "SDBL",         # Som Distilleries & Breweries Ltd.
    "ASALCBR",      # Associated Alcohols & Breweries Ltd.
    "PICCADIL",     # Piccadily Agro Industries Ltd. (Indri / Camikara)
    "PICCADILY",    # Piccadily alias
    "JAGATJIT",     # Jagatjit Industries Ltd.
    "JAGAJITIND",   # Jagatjit alias
    "IFBAGRO",      # IFB Agro Industries Ltd. (IMFL / ENA spirits)
    "BCLIND",       # BCL Industries Ltd. (Distillery / ENA)
    "RKDL",         # Ravi Kumar Distilleries Ltd.
    "AURDIS",       # Aurangabad Distillery Ltd.
    "WINSOMBR",     # Winsome Breweries Ltd.
    "KHODAY",       # Khoday India Ltd.
    "PIONDIST",     # Pioneer Distilleries Ltd.
    "MSHIBREW",     # Mount Shivalik Breweries Ltd.
    "SILVEROAK",    # Silver Oak (India) Ltd.
    "532432",       # United Spirits (BSE)
    "532478",       # United Breweries (BSE)
    "532497",       # Radico Khaitan (BSE)
    "544203",       # Allied Blenders & Distillers (BSE)
    "507205",       # Tilaknagar Industries (BSE)
    "533104",       # Globus Spirits (BSE)
    "543711",       # Sula Vineyards (BSE)
    "507488",       # G M Breweries (BSE)
    "507450",       # Som Distilleries (BSE)
    "523164",       # Som Distilleries alias (BSE)
    "507526",       # Associated Alcohols & Breweries (BSE)
    "530305",       # Piccadily Agro (BSE)
    "507155",       # Jagatjit Industries (BSE)
    "507442",       # Pioneer Distilleries (BSE)
    "526471",       # Winsome Breweries (BSE)
    "507522",       # Mount Shivalik (BSE)
    "531635",       # Silver Oak India (BSE)
}

_ALCOHOL_TEXT_RE = re.compile(
    r"\b("
    r"brewer(?:y|ies)?|"
    r"distiller(?:y|ies)?|"
    r"liquor|"
    r"alcohol(?:ic)?|"
    r"alcobev|"
    r"vineyard(?:s)?|"
    r"winer(?:y|ies)|"
    r"wines?|"
    r"spirits|"
    r"united\s+spirits|"
    r"radico\s+khaitan|"
    r"allied\s+blenders|"
    r"tilaknagar|"
    r"globus\s+spirits|"
    r"sula\s+vineyards|"
    r"gm\s+breweries|"
    r"som\s+distilleries|"
    r"associated\s+alcohols|"
    r"piccadily\s+agro|"
    r"jagatjit\s+industries|"
    r"pioneer\s+distilleries|"
    r"ravi\s+kumar\s+distilleries|"
    r"aurangabad\s+distillery|"
    r"winsome\s+breweries|"
    r"khoday|"
    r"mcdowell"
    r")\b",
    re.IGNORECASE,
)

_CACHED_INDUSTRIES = None


def _get_cached_industries() -> dict:
    global _CACHED_INDUSTRIES
    if _CACHED_INDUSTRIES is not None:
        return _CACHED_INDUSTRIES
    if os.path.exists(SYMBOL_INDUSTRIES_FILE):
        try:
            with open(SYMBOL_INDUSTRIES_FILE, "r", encoding="utf-8") as f:
                data = json.load(f)
                if isinstance(data, dict):
                    _CACHED_INDUSTRIES = data
                    return _CACHED_INDUSTRIES
        except Exception:
            pass
    _CACHED_INDUSTRIES = {}
    return _CACHED_INDUSTRIES


def is_alcohol_stock(item_or_symbol, name: str = "", sector: str = "", sub_industry: str = "") -> bool:
    """
    Returns True if a stock is alcohol/liquor/brewery/distillery/winery-related,
    checking both symbol blacklists and word-boundary company/industry text.
    """
    if isinstance(item_or_symbol, dict):
        sym = str(item_or_symbol.get("symbol") or "").upper().replace(".NS", "").replace(".BO", "").strip()
        name = str(item_or_symbol.get("name") or name or "")
        sector = str(item_or_symbol.get("sector") or item_or_symbol.get("industry") or sector or "")
        sub_industry = str(item_or_symbol.get("sub_industry") or sub_industry or "")
    else:
        sym = str(item_or_symbol or "").upper().replace(".NS", "").replace(".BO", "").strip()

    if not sym:
        return False

    if sym in ALCOHOL_EXCLUDED_SYMBOLS:
        return True

    cached = _get_cached_industries().get(sym)
    cached_txt = f"{cached.get('industry', '')} {cached.get('sub_industry', '')}" if isinstance(cached, dict) else ""

    combined = f"{name} {sector} {sub_industry} {cached_txt}".strip()
    if combined and _ALCOHOL_TEXT_RE.search(combined):
        return True

    return False


def filter_out_alcohol_stocks(items: list) -> list:
    """Filters any list of stock dicts or symbol strings to exclude alcohol-related stocks."""
    if not items:
        return []
    return [x for x in items if not is_alcohol_stock(x)]
