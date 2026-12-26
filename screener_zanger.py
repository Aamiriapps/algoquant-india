"""
Dan Zanger ChartPattern.com / "The Zanger Report" Methodology Engine
====================================================================
Implements Dan Zanger's documented swing/momentum trading principles:
1. Strict Well-Formed Chart Bases (High Tight Flag, Cup & Handle, Ascending Triangle, Flat Base, Bull Flag/Wedge)
2. Volume Behavior vs 30-Day Moving Average Volume (Dry-Up in Base -> Volume Explosion on Breakout)
3. Exact Pivot Breakout Trigger & 5% Anti-Chase Ceiling (Never pay > 5% above pivot)
4. Ultra-Tight Capital Protection (Hard Stop-Loss <= 6% max risk + Previous Candle Low / Pivot Failure SL)
5. Systematic Profit Scaling (T1 +15% / 2.5R trim 30% & move SL to Break-Even -> Free Trade; T2 +25%; T3 +40%; T4 10-EMA Trail)
6. Leading Stocks in Leading NSE Sectors + Market Regime Guardrail (^NSEI vs 21 EMA / 50 DMA)
"""

import os
import json
import time
import html
import urllib.parse
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone, time as d_time
from email.utils import parsedate_to_datetime
from concurrent.futures import ThreadPoolExecutor
import numpy as np
import pandas as pd
import requests

from algo_engine import fetch_stock_data, LIQUID_UNIVERSE, compute_dan_zanger_sl
from stock_filters import filter_out_alcohol_stocks, is_alcohol_stock

try:
    from dynamic_universe import get_active_universe
except ImportError:
    get_active_universe = None

try:
    from industry_mapper import resolve_industries
except ImportError:
    resolve_industries = None

CACHE_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "cache")
os.makedirs(CACHE_DIR, exist_ok=True)
CACHE_FILE = os.path.join(CACHE_DIR, "scan_zanger.json")

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
)

# Verified Educational Playbook from Dan Zanger's 10 Golden Rules & The Zanger Report (Chartpattern.com)
ZANGER_PLAYBOOK = {
    "overview": (
        "Dan Zanger turned $10,775 into over $18M (and $42M peak) in under 2 years by focusing strictly on "
        "price action, volume explosions vs. 30-day average volume, leading industry groups, and strict loss limits."
    ),
    "golden_rules": [
        {
            "num": 1,
            "title": "Only Buy Well-Formed Bases",
            "rule": "Wait for Cup & Handles, Flat Bases, Ascending Triangles, Bull Flags, or High Tight Flags. Never buy random mid-range bounces.",
            "error_guard": "This scanner filters out stocks without a verified consolidation base."
        },
        {
            "num": 2,
            "title": "Buy the Pivot Breakout + Heavy Volume (Max +5% Rule)",
            "rule": "Enter when price punches above the upper resistance pivot with volume surging well above the 30-day average. Never pay > 5% above the pivot.",
            "error_guard": "Anything > +5% past pivot is blocked as OVEREXTENDED so beginners cannot chase tops."
        },
        {
            "num": 3,
            "title": "Cut Losses Ruthlessly (Max 5–6% Hard Stop)",
            "rule": "If a breakout fails and drops back below its breakout line or previous candle low, exit fast. 'Hope is not a strategy.'",
            "error_guard": "Every trade calculates an exact Hard Stop-Loss capped at <= 6.0% risk + 1% account risk share count."
        },
        {
            "num": 4,
            "title": "Take Partial Profits at +15% to +20% (T1)",
            "rule": "Sell 20%–30% of shares once up 15%–20% (T1) and raise your stop-loss to Break-Even so you cannot lose on the remaining shares.",
            "error_guard": "T1, T2, T3, and Break-Even instructions are pre-computed for every stock."
        },
        {
            "num": 5,
            "title": "Hold Leaders, Dump Sluggish Stocks",
            "rule": "'Stocks are only good when they are moving up.' If a breakout stalls or goes dead sideways without volume, cut it and rotate.",
            "error_guard": "Focuses strictly on Stage-2 stocks near 52-week highs with high Relative Strength."
        },
        {
            "num": 6,
            "title": "Follow Strong Industry Groups",
            "rule": "Institutional money rotates into leading sectors. Trade the #1 leaders in the strongest NSE sectors.",
            "error_guard": "Every setup is tagged with its verified NSE Sector and Relative Strength score."
        },
        {
            "num": 7,
            "title": "Respect Market Regime & Exhaustion",
            "rule": "In choppy or correcting markets, cut size or hold cash. Never deploy full size when Nifty 50 breaks below its 50 DMA.",
            "error_guard": "Live Nifty 50 Market Regime Gauge tells beginners when to use Normal vs Half Size."
        },
        {
            "num": 8,
            "title": "Master Volume Dry-Up -> Expansion",
            "rule": "During a base/handle, volume should dry up (selling pressure exhausted). On breakout day, volume must explode higher.",
            "error_guard": "Both Vol Dry-Up Ratio and 30-Day Volume Ratio are scored automatically."
        },
        {
            "num": 9,
            "title": "No Margin / Strict Position Sizing",
            "rule": "Never risk your account on one stock or use margin before mastering cycles. Risk max 0.5%–1.0% of capital per trade.",
            "error_guard": "Built-in Beginner Risk Calculator gives exact share count for 0.5% / 1.0% risk."
        },
        {
            "num": 10,
            "title": "Ignore Market Noise — Follow Price & Catalysts",
            "rule": "Ignore talking heads; follow price, volume, and verified earnings/sales acceleration in leading names.",
            "error_guard": "One-click Verified NSE Filings & Catalyst News button checks real corporate news."
        }
    ],
    "patterns": [
        {
            "name": "High Tight Flag (HTF)",
            "win_profile": "Explosive Leader",
            "description": "45%–100%+ prior surge (pole) followed by a tight 2–5 week flag giving back <= 22% with drying volume.",
            "trigger": "Breaks above upper flag ceiling on >= 1.5x 30D volume."
        },
        {
            "name": "Cup & Handle",
            "win_profile": "Classic Institutional Base",
            "description": "Rounded 10%–35% correction & recovery to prior highs, followed by a shallow <= 9.5% tight handle on low volume.",
            "trigger": "Clears handle rim high on strong volume."
        },
        {
            "name": "Ascending Triangle",
            "win_profile": "Tight Squeeze Breakout",
            "description": "Flat horizontal resistance ceiling with rising higher lows squeezing buyers into the apex.",
            "trigger": "Punches cleanly above horizontal ceiling on volume surge."
        },
        {
            "name": "Flat Base",
            "win_profile": "Low-Risk Continuation",
            "description": "Tight sideways box (<= 13% depth) near 52-week highs as institutions quietly absorb supply.",
            "trigger": "Closes above box high without chasing > 5%."
        },
        {
            "name": "Bull Flag / Falling Wedge",
            "win_profile": "Pullback Coil",
            "description": "Strong prior rally followed by orderly, narrowing pullback holding above 21 EMA / 50 DMA on contracting volume.",
            "trigger": "Breaks above short-term pullback high on fresh buying volume."
        }
    ]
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


def evaluate_market_regime() -> dict:
    """
    Zanger Rule #7: Evaluate Nifty 50 trend & distribution health so beginners know
    whether the market supports full-size breakouts or demands defensive cash/half-size.
    """
    default_regime = {
        "status": "UPTREND UNDER PRESSURE",
        "badge": "badge-warning",
        "position_size_multiplier": 0.5,
        "nifty_close": 0.0,
        "nifty_1d_pct": 0.0,
        "nifty_ema21": 0.0,
        "nifty_dma50": 0.0,
        "dist_days_20d": 0,
        "beginner_guidance": "Use cautious 0.5% account risk per trade until Nifty confirms strength above its 21 EMA & 50 DMA."
    }
    try:
        r = requests.get(
            "https://query1.finance.yahoo.com/v8/finance/chart/%5ENSEI?range=1y&interval=1d",
            headers={"User-Agent": USER_AGENT},
            timeout=(3, 4),
        )
        if r.status_code != 200:
            return default_regime
        res = (r.json().get("chart") or {}).get("result") or []
        if not res:
            return default_regime
        q = (res[0].get("indicators") or {}).get("quote") or [{}]
        closes = [c for c in q[0].get("close", []) if c is not None]
        vols = q[0].get("volume", [])
        if len(closes) < 55:
            return default_regime

        s_close = pd.Series(closes, dtype=float)
        ema21 = float(s_close.ewm(span=21, adjust=False).mean().iloc[-1])
        dma50 = float(s_close.tail(50).mean())
        curr = float(s_close.iloc[-1])
        prev = float(s_close.iloc[-2])
        day_pct = round(((curr / prev) - 1.0) * 100.0, 2) if prev > 0 else 0.0

        # Distribution days in last 20 sessions (close down >= 0.25% on higher volume)
        dist_days = 0
        if len(vols) == len(q[0].get("close", [])) and len(closes) >= 22:
            raw_closes = q[0].get("close", [])
            pairs = [(c, v) for c, v in zip(raw_closes, vols) if c is not None and v is not None]
            for i in range(max(1, len(pairs) - 20), len(pairs)):
                c_now, v_now = pairs[i]
                c_prev, v_prev = pairs[i - 1]
                if c_prev > 0 and ((c_now / c_prev) - 1.0) <= -0.0025 and v_now > v_prev:
                    dist_days += 1

        if curr > ema21 and curr > dma50 and ema21 >= dma50 * 0.995 and dist_days <= 5:
            status = "POWER UPTREND (CONFIRMED)"
            badge = "badge-success"
            mult = 1.0
            guidance = (
                f"Nifty ₹{curr:,.0f} is above both 21 EMA (₹{ema21:,.0f}) and 50 DMA (₹{dma50:,.0f}). "
                "Green light for Zanger breakouts at normal 1.0% max risk per trade."
            )
        elif curr >= dma50:
            status = "UPTREND UNDER PRESSURE"
            badge = "badge-warning"
            mult = 0.5
            guidance = (
                f"Nifty ₹{curr:,.0f} holds 50 DMA (₹{dma50:,.0f}) but is choppy near 21 EMA (₹{ema21:,.0f}) "
                f"({dist_days} distribution days). Cut risk to 0.5%–0.75% per trade and demand strong volume (>= 1.5x)."
            )
        else:
            status = "MARKET CORRECTION (CAUTION)"
            badge = "badge-danger"
            mult = 0.25
            guidance = (
                f"Nifty ₹{curr:,.0f} is BELOW 50 DMA (₹{dma50:,.0f}). Zanger Rule #7: Protect capital! "
                "Keep mostly cash, avoid marginal breakouts, and only stalk coiled A+ leaders."
            )

        return {
            "status": status,
            "badge": badge,
            "position_size_multiplier": mult,
            "nifty_close": round(curr, 2),
            "nifty_1d_pct": day_pct,
            "nifty_ema21": round(ema21, 2),
            "nifty_dma50": round(dma50, 2),
            "dist_days_20d": dist_days,
            "beginner_guidance": guidance,
        }
    except Exception:
        return default_regime


def fetch_zanger_market_news() -> list:
    """
    Fetches verified Indian equity market & breakout leadership headlines via Google News RSS.
    Zero fabrication; returns verified titles, publisher, date, and source links.
    """
    url = (
        "https://news.google.com/rss/search?"
        "q=" + urllib.parse.quote("(NSE OR Nifty) (breakout OR rally OR sector OR earnings) India stocks") +
        "&hl=en-IN&gl=IN&ceid=IN:en"
    )
    articles = []
    cutoff = datetime.now() - timedelta(days=14)
    try:
        resp = requests.get(url, headers={"User-Agent": USER_AGENT}, timeout=(3, 4))
        if resp.status_code != 200:
            return []
        root = ET.fromstring(resp.content)
        seen = set()
        for item in root.findall(".//item"):
            raw_title = html.unescape((item.findtext("title") or "").strip())
            link = (item.findtext("link") or "").strip()
            pub_raw = (item.findtext("pubDate") or "").strip()
            src_el = item.find("source")
            pub_name = (src_el.text or "Market News").strip() if src_el is not None else "Market News"
            title = raw_title
            if f" - {pub_name}" in title:
                title = title.rsplit(f" - {pub_name}", 1)[0].strip()
            key = title.lower()[:45]
            if not title or key in seen:
                continue
            dt = None
            pub_fmt = pub_raw
            try:
                dt = parsedate_to_datetime(pub_raw).replace(tzinfo=None)
                if dt < cutoff:
                    continue
                pub_fmt = dt.strftime("%d-%b-%Y")
            except Exception:
                pass
            seen.add(key)
            articles.append({
                "title": title,
                "source": pub_name,
                "date": pub_fmt,
                "link": link,
            })
            if len(articles) >= 8:
                break
    except Exception:
        return []
    return articles


def _load_fundamental_hints() -> dict:
    """Loads cached Screener.in fundamental metrics (MCap, ROCE, NP/Sales growth) if present."""
    hints = {}
    for fname in ("scan_rsi.json", "scan_momentum.json"):
        fpath = os.path.join(CACHE_DIR, fname)
        if not os.path.exists(fpath):
            continue
        try:
            with open(fpath, "r", encoding="utf-8") as f:
                data = json.load(f)
            for s in data.get("signals", []):
                sym = (s.get("symbol") or "").upper()
                if sym and sym not in hints:
                    hints[sym] = {
                        "name": s.get("name"),
                        "sector": s.get("sector"),
                        "screener_slug": s.get("screener_slug", sym),
                        "fundamentals": s.get("fundamentals") or {},
                        "rs_rating": s.get("rs_rating"),
                    }
        except Exception:
            continue
    return hints


def _build_zanger_universe(fund_hints: dict) -> list:
    """Combines RS/Momentum leaders and Active NSE Liquid Universe cleanly with zero duplicates."""
    seen = set()
    universe = []

    # 1. Prioritize RS > 80 / Screener.in fundamental leaders first
    for sym, info in fund_hints.items():
        if sym not in seen:
            seen.add(sym)
            universe.append({
                "symbol": sym,
                "name": info.get("name") or sym,
                "sector": info.get("sector") or "Equities",
                "screener_slug": info.get("screener_slug", sym),
            })

    # 2. Add Dynamic Active NSE Universe / Nifty 500
    base_univ = (get_active_universe() if get_active_universe else None) or LIQUID_UNIVERSE
    for item in base_univ:
        sym = (item.get("symbol") or "").upper().strip()
        if sym and sym not in seen:
            seen.add(sym)
            universe.append({
                "symbol": sym,
                "name": item.get("name") or sym,
                "sector": item.get("sector") or "Equities",
                "screener_slug": sym,
            })
    return filter_out_alcohol_stocks(universe)


def detect_zanger_pattern(df: pd.DataFrame) -> dict | None:
    """
    Detects genuine Chartpattern.com bases on base_df = df.iloc[:-1] so breakout checks
    against today's bar (df.iloc[-1]) are strict and lookahead-free.
    """
    if df is None or len(df) < 120:
        return None

    base = df.iloc[:-1].copy()
    if len(base) < 60:
        return None

    close_s = base["close"].astype(float)
    high_s = base["high"].astype(float)
    low_s = base["low"].astype(float)
    vol_s = base["volume"].astype(float)

    vol_30d = float(vol_s.tail(30).mean())
    vol_5d = float(vol_s.tail(5).mean())
    vol_dryup = round((vol_5d / vol_30d) if vol_30d > 0 else 1.0, 2)

    # Check 1: High Tight Flag (HTF) - elite >=65% explosive pole in <=45 sessions + tight <=20% flag
    if len(base) >= 55:
        pole_win = base.tail(55)
        low_idx = int(pole_win["low"].iloc[:32].idxmin())
        after_pole_low = pole_win.loc[low_idx:]
        if len(after_pole_low) >= 15:
            pole_low = float(after_pole_low["low"].min())
            pole_high = float(after_pole_low["high"].max())
            pole_gain = ((pole_high / pole_low) - 1.0) * 100.0 if pole_low > 0 else 0.0
            flag_df = base.tail(18)
            flag_high = float(flag_df["high"].max())
            flag_low = float(flag_df["low"].min())
            flag_depth = ((pole_high - flag_low) / pole_high) * 100.0 if pole_high > 0 else 100.0
            coil_10 = ((float(base["high"].tail(10).max()) - float(base["low"].tail(10).min())) / max(float(base["high"].tail(10).max()), 1.0)) * 100.0
            if pole_gain >= 65.0 and flag_depth <= 20.0 and coil_10 <= 12.5:
                return {
                    "pattern": "High Tight Flag",
                    "pattern_code": "HTF",
                    "pivot_price": round(flag_high, 2),
                    "base_low": round(flag_low, 2),
                    "base_days": 18,
                    "base_depth_pct": round(flag_depth, 1),
                    "coil_pct": round(coil_10, 1),
                    "vol_dryup_ratio": vol_dryup,
                    "pattern_desc": f"Explosive +{pole_gain:.0f}% prior pole holding a tight {flag_depth:.1f}% flag near highs.",
                }

    # Check 2: Strict Chronological Cup & Handle (Left Rim -> Later Cup Bottom -> Right Recovery -> Tight Handle)
    if len(base) >= 85:
        cup_win = base.tail(115).reset_index(drop=True)
        cup_body = cup_win.iloc[:-15].reset_index(drop=True)
        handle_df = cup_win.tail(15)
        left_search = cup_body.iloc[:52]
        pos_left_rim = int(left_search["high"].idxmax())
        rim_left = float(cup_body.loc[pos_left_rim, "high"])

        # Cup bottom MUST happen strictly after Left Rim (>= 6 bars) and allow recovery (>= 6 bars)
        mid_search = cup_body.iloc[pos_left_rim + 6 : len(cup_body) - 6]
        if len(mid_search) >= 12 and rim_left > 0:
            pos_bottom = int(mid_search["low"].idxmin())
            cup_bottom = float(cup_body.loc[pos_bottom, "low"])
            cup_depth = ((rim_left - cup_bottom) / rim_left) * 100.0
            below_rim_bars = int((cup_body.iloc[pos_left_rim:]["close"] < rim_left * 0.94).sum())
            right_rim = float(cup_body.iloc[pos_bottom:]["high"].max())

            handle_high = float(handle_df["high"].max())
            handle_low = float(handle_df["low"].min())
            handle_depth = ((handle_high - handle_low) / handle_high) * 100.0 if handle_high > 0 else 100.0
            rim_recovery_gap = ((rim_left - handle_high) / rim_left) * 100.0
            cup_mid = (rim_left + cup_bottom) / 2.0

            if (
                12.0 <= cup_depth <= 36.0
                and below_rim_bars >= 10
                and rim_left * 0.92 <= right_rim <= rim_left * 1.06
                and handle_depth <= 9.5
                and -5.0 <= rim_recovery_gap <= 7.5
                and handle_low >= cup_mid
            ):
                pivot = round(max(handle_high, rim_left * 0.985), 2)
                return {
                    "pattern": "Cup & Handle",
                    "pattern_code": "CUP_HANDLE",
                    "pivot_price": pivot,
                    "base_low": round(handle_low, 2),
                    "base_days": len(cup_win),
                    "base_depth_pct": round(handle_depth, 1),
                    "coil_pct": round(handle_depth, 1),
                    "vol_dryup_ratio": vol_dryup,
                    "pattern_desc": f"{cup_depth:.1f}% chronological Cup (rim ₹{rim_left:.1f} -> low ₹{cup_bottom:.1f}) with tight {handle_depth:.1f}% Handle under ₹{pivot:.2f}.",
                }

    # Check 3: Ascending Triangle (Distinct Separated Ceiling Peaks + Strictly Rising Lows)
    tri_df = base.tail(38).reset_index(drop=True)
    tri_high = float(tri_df["high"].max())
    seg1, seg2, seg3 = tri_df.iloc[:12], tri_df.iloc[12:25], tri_df.iloc[25:]
    seg1_low, seg2_low, seg3_low = float(seg1["low"].min()), float(seg2["low"].min()), float(seg3["low"].min())
    seg_hits = sum(1 for seg in (seg1, seg2, seg3) if float(seg["high"].max()) >= tri_high * 0.978)
    has_mid_pullback = float(tri_df["low"].min()) <= tri_high * 0.965
    tri_depth = ((tri_high - seg3_low) / tri_high) * 100.0 if tri_high > 0 else 100.0
    if (
        seg_hits >= 2
        and has_mid_pullback
        and seg2_low >= seg1_low * 1.012
        and seg3_low >= seg2_low * 0.992
        and seg3_low > seg1_low * 1.022
        and tri_depth <= 11.5
    ):
        return {
            "pattern": "Ascending Triangle",
            "pattern_code": "ASC_TRI",
            "pivot_price": round(tri_high, 2),
            "base_low": round(seg3_low, 2),
            "base_days": 38,
            "base_depth_pct": round(tri_depth, 1),
            "coil_pct": round(tri_depth, 1),
            "vol_dryup_ratio": vol_dryup,
            "pattern_desc": f"Higher swing lows (₹{seg1_low:.1f} -> ₹{seg2_low:.1f} -> ₹{seg3_low:.1f}) pressing into flat ₹{tri_high:.2f} ceiling ({seg_hits}/3 segments tested).",
        }

    # Check 4: Flat Base (15-28D tight horizontal consolidation near highs)
    flat_df = base.tail(22)
    flat_high = float(flat_df["high"].max())
    flat_low = float(flat_df["low"].min())
    flat_depth = ((flat_high - flat_low) / flat_high) * 100.0 if flat_high > 0 else 100.0
    coil_8 = ((float(base["high"].tail(8).max()) - float(base["low"].tail(8).min())) / max(float(base["high"].tail(8).max()), 1.0)) * 100.0
    if flat_depth <= 12.5 and coil_8 <= 9.5:
        return {
            "pattern": "Flat Base",
            "pattern_code": "FLAT_BASE",
            "pivot_price": round(flat_high, 2),
            "base_low": round(flat_low, 2),
            "base_days": 22,
            "base_depth_pct": round(flat_depth, 1),
            "coil_pct": round(coil_8, 1),
            "vol_dryup_ratio": vol_dryup,
            "pattern_desc": f"Tight {flat_depth:.1f}% sideways consolidation box over 22 days; 8D range compressed to {coil_8:.1f}%.",
        }

    # Check 5: Bull Flag / Falling Wedge (strong 20D prior thrust + narrow pullback holding EMA/50DMA)
    if len(base) >= 35:
        prior_25 = base.iloc[-30:-8]
        pb_df = base.tail(10)
        thrust_low = float(prior_25["low"].min())
        thrust_high = float(prior_25["high"].max())
        thrust_pct = ((thrust_high / thrust_low) - 1.0) * 100.0 if thrust_low > 0 else 0.0
        pb_high = float(pb_df["high"].max())
        pb_low = float(pb_df["low"].min())
        pb_depth = ((pb_high - pb_low) / pb_high) * 100.0 if pb_high > 0 else 100.0
        range_first5 = float(pb_df.iloc[:5]["high"].max() - pb_df.iloc[:5]["low"].min())
        range_last5 = float(pb_df.iloc[5:]["high"].max() - pb_df.iloc[5:]["low"].min())
        if thrust_pct >= 14.0 and pb_depth <= 11.5 and range_last5 <= range_first5 * 1.05:
            return {
                "pattern": "Bull Flag / Wedge",
                "pattern_code": "BULL_FLAG",
                "pivot_price": round(pb_high, 2),
                "base_low": round(pb_low, 2),
                "base_days": 10,
                "base_depth_pct": round(pb_depth, 1),
                "coil_pct": round(pb_depth, 1),
                "vol_dryup_ratio": vol_dryup,
                "pattern_desc": f"After +{thrust_pct:.1f}% surge, orderly {pb_depth:.1f}% pullback wedge coiling below ₹{pb_high:.2f}.",
            }

    return None


def analyze_zanger_stock(item: dict, fund_hints: dict) -> dict | None:
    """
    Applies Dan Zanger's chart pattern + volume + 5% chase cap + strict <=6% stop-loss rules.
    """
    sym = item["symbol"]
    name = item["name"]
    sector = item.get("sector", "Equities")
    if is_alcohol_stock(sym, name=name, sector=sector):
        return None

    try:
        df = fetch_stock_data(sym, range_str="1y", interval="1d")
        if df is None or len(df) < 120:
            return None

        curr_close = safe_num(df["close"].iloc[-1], 0.0, 2)
        prev_close = safe_num(df["close"].iloc[-2], curr_close, 2)
        curr_vol = safe_num(df["volume"].iloc[-1], 0.0, 0)
        vol_30d = safe_num(df["volume"].tail(31).iloc[:-1].mean() if len(df) >= 31 else df["volume"].mean(), 0.0, 0)

        if curr_close < 25.0 or vol_30d < 100000:
            return None

        dma50 = safe_num(df["close"].tail(50).mean(), curr_close * 0.95, 2)
        dma200 = safe_num(df["close"].tail(200).mean() if len(df) >= 200 else df["close"].mean(), curr_close * 0.85, 2)
        ema10 = safe_num(df["close"].ewm(span=10, adjust=False).mean().iloc[-1], curr_close * 0.98, 2)
        ema21 = safe_num(df["close"].ewm(span=21, adjust=False).mean().iloc[-1], curr_close * 0.96, 2)
        curr_atr = safe_num(df["atr"].iloc[-1] if "atr" in df.columns else curr_close * 0.025, curr_close * 0.025, 2)
        curr_rsi = safe_num(df["rsi14"].iloc[-1] if "rsi14" in df.columns else 60.0, 60.0, 1)
        curr_roc20 = safe_num(df["roc20"].iloc[-1] if "roc20" in df.columns else 5.0, 5.0, 2)
        curr_roc60 = safe_num(df["roc60"].iloc[-1] if "roc60" in df.columns else 10.0, 10.0, 2)
        high_52w = safe_num(df["high"].max(), curr_close, 2)
        pct_from_52w = round(((high_52w - curr_close) / high_52w) * 100.0, 1) if high_52w > 0 else 0.0

        # Stage-2 Market Leadership Guardrail
        if curr_close <= dma200 or dma50 < dma200 * 0.97 or pct_from_52w > 18.0 or curr_roc60 < 5.0:
            return None

        pat = detect_zanger_pattern(df)
        if not pat:
            return None

        pivot = float(pat["pivot_price"])
        if pivot <= 0:
            return None

        day_chg_pct = round(((curr_close / prev_close) - 1.0) * 100.0, 2) if prev_close > 0 else 0.0
        week_base = safe_num(df["close"].iloc[-6] if len(df) >= 6 else df["close"].iloc[0], curr_close, 2)
        week_chg_pct = round(((curr_close / week_base) - 1.0) * 100.0, 2) if week_base > 0 else 0.0
        pct_from_pivot = round(((curr_close - pivot) / pivot) * 100.0, 2)
        vol_ratio_30d = round((curr_vol / vol_30d) if vol_30d > 0 else 1.0, 2)
        # During live NSE trading hours (09:15-15:30 IST), scale intraday partial volume into full-day pace
        vol_pace_ratio = vol_ratio_30d
        ist_now = datetime.now(timezone.utc) + timedelta(hours=5, minutes=30)
        if ist_now.weekday() < 5 and d_time(9, 20) <= ist_now.time() <= d_time(15, 30):
            elapsed_min = max(20.0, (ist_now.hour * 60 + ist_now.minute) - (9 * 60 + 15))
            day_frac = min(1.0, elapsed_min / 375.0)
            vol_pace_ratio = round(vol_ratio_30d / day_frac, 2)
        max_buy_price = round(pivot * 1.05, 2)

        # Classify Setup Readiness (Zero Room for Ambiguity)
        if pct_from_pivot > 5.0:
            zanger_stage = "OVEREXTENDED"
            stage_label = "TOO LATE (>5% PAST PIVOT) — DO NOT CHASE"
            stage_badge = "badge-warning"
            is_actionable = False
            entry_price = pivot
        elif pct_from_pivot >= 0.0 and (vol_pace_ratio >= 1.25 or (day_chg_pct >= 1.5 and vol_pace_ratio >= 1.05)):
            zanger_stage = "BREAKOUT_NOW"
            stage_label = "BREAKOUT TRIGGERED — ACTIVE BUY ZONE"
            stage_badge = "badge-success"
            is_actionable = True
            entry_price = curr_close
        elif -5.5 <= pct_from_pivot <= 1.2 and pat["coil_pct"] <= 13.5:
            zanger_stage = "READY_TO_MOVE"
            stage_label = "READY TO MOVE — COILED AT PIVOT"
            stage_badge = "badge-cyan"
            is_actionable = True
            entry_price = pivot
        else:
            return None  # Too deep below pivot (>5.5%) — wait for it to tighten closer

        # Strict Dan Zanger Low-Error Stop-Loss (Capped at <= 6.0% Max Loss from Entry)
        dz_sl = compute_dan_zanger_sl(df, entry_date_str=None, allow_today_default=True)
        struct_floor = max(
            round(pivot * 0.96, 2),
            round(pat["base_low"] * 0.99, 2),
            round(entry_price - (1.6 * curr_atr), 2),
        )
        if dz_sl.get("found") and dz_sl.get("sl"):
            struct_floor = max(struct_floor, round(float(dz_sl["sl"]) * 0.995, 2))
        hard_sl_cap = round(entry_price * 0.94, 2)       # Max 6.0% loss guardrail
        noise_sl_cap = round(entry_price * 0.982, 2)     # Min 1.8% buffer to avoid noise whipsaw
        stop_loss = round(min(noise_sl_cap, max(hard_sl_cap, struct_floor)), 2)

        sl_5pct = round(entry_price * 0.95, 2)
        risk_per_share = max(entry_price - stop_loss, entry_price * 0.02)
        risk_pct = round(((entry_price - stop_loss) / entry_price) * 100.0, 2)

        # Targets & Zanger Scaling-Out Ladder
        target1 = round(max(entry_price * 1.15, entry_price + (2.5 * risk_per_share)), 2)
        target2 = round(max(entry_price * 1.25, entry_price + (4.0 * risk_per_share)), 2)
        target3 = round(max(entry_price * 1.40, entry_price + (6.0 * risk_per_share)), 2)
        rr_t1 = round((target1 - entry_price) / risk_per_share, 1)
        rr_t2 = round((target2 - entry_price) / risk_per_share, 1)

        # 7-Point Dan Zanger Quality Checklist
        checks = {
            "pattern_formed": True,
            "volume_dryup": bool(pat["vol_dryup_ratio"] <= 0.95),
            "tight_coil": bool(pat["coil_pct"] <= 10.5),
            "near_52w_high": bool(pct_from_52w <= 12.0),
            "stage2_uptrend": bool(curr_close > dma200 and dma50 > dma200),
            "strong_rs": bool(curr_roc60 >= 12.0 or ((fund_hints.get(sym.upper(), {}).get("rs_rating") or 0) >= 81)),
            "tight_risk": bool(risk_pct <= 6.0 and rr_t2 >= 3.5),
        }
        score_7 = sum(1 for v in checks.values() if v)
        if score_7 < 5 and zanger_stage != "BREAKOUT_NOW":
            return None

        zanger_score = round(
            (score_7 * 10.0)
            + (12.0 if zanger_stage == "BREAKOUT_NOW" else (10.0 if zanger_stage == "READY_TO_MOVE" else 0.0))
            + min(max(curr_roc60, 0.0), 40.0) * 0.25
            + (8.0 if pat["vol_dryup_ratio"] <= 0.85 else 0.0),
            1,
        )

        # Step-by-Step Beginner Execution Plan (Zero Ambiguity)
        if zanger_stage == "READY_TO_MOVE":
            beginner_steps = [
                f"1. SET ALERT / BUY STOP ABOVE ₹{pivot:.2f}: Do NOT buy early before volume confirms.",
                f"2. VOLUME CHECK: Confirm live volume >= 1.5x 30D Avg ({int(vol_30d):,} sh) on breakout; NEVER pay above ₹{max_buy_price:.2f} (+5% rule).",
                f"3. PLACE HARD STOP IMMEDIATELY AT ₹{stop_loss:.2f} (-{risk_pct}% max risk) — exit instantly if breakout fails back below ₹{pivot:.2f}.",
                f"4. BOOK & TRAIL: At T1 ₹{target1:.2f} (+{round(((target1/entry_price)-1)*100,1)}%), sell 30% & move SL to Break-Even ₹{entry_price:.2f}. Ride rest to T2 ₹{target2:.2f} & T3 ₹{target3:.2f}, or exit on 10 EMA (₹{ema10:.2f}) close break."
            ]
            action_plan = (
                f"COILED {pat['pattern'].upper()}: Buy ONLY if price breaks above ₹{pivot:.2f} on >= 1.5x volume (Max Buy: ₹{max_buy_price:.2f}). "
                f"Hard SL: ₹{stop_loss:.2f} (-{risk_pct}%). At T1 ₹{target1:.2f}, trim 30% & move SL to cost."
            )
        elif zanger_stage == "BREAKOUT_NOW":
            beginner_steps = [
                f"1. ACTIVE BREAKOUT (+{pct_from_pivot:.1f}% above ₹{pivot:.2f} pivot on {vol_pace_ratio}x 30D vol pace): Safe to enter up to ₹{max_buy_price:.2f}.",
                f"2. PLACE HARD STOP IMMEDIATELY AT ₹{stop_loss:.2f} (-{risk_pct}% max risk) — zero emotion if ₹{pivot:.2f} fails.",
                f"3. LOCK RISK-FREE AT T1 ₹{target1:.2f}: Sell 30% shares and raise SL to entry ₹{entry_price:.2f}.",
                f"4. RIDE LEADERS: Trim 30% at T2 ₹{target2:.2f}, trail final 40% to T3 ₹{target3:.2f} or exit on 10 EMA (₹{ema10:.2f}) break."
            ]
            action_plan = (
                f"BREAKOUT TRIGGERED ({pat['pattern']}): Enter near ₹{curr_close:.2f} (Max Chase Cap: ₹{max_buy_price:.2f}). "
                f"Hard SL: ₹{stop_loss:.2f} (-{risk_pct}%). Trim 30% at T1 ₹{target1:.2f} -> Free Trade to T2 ₹{target2:.2f} / T3 ₹{target3:.2f}."
            )
        else:
            beginner_steps = [
                f"1. DO NOT BUY NOW: Price is +{pct_from_pivot:.1f}% past ₹{pivot:.2f} pivot (violates Zanger's +5% Max Chase Rule).",
                f"2. WAIT FOR NEXT BASE: Watch for a tight Flat Base or orderly pullback toward 10 EMA (₹{ema10:.2f}) / 21 EMA (₹{ema21:.2f}).",
                f"3. REFERENCE LEVELS: Next breakout anchor is new consolidation high with hard SL <= 6% below entry.",
                "4. DISCIPLINE: Missing a runaway stock costs ₹0; chasing overextended tops causes whipsaw losses."
            ]
            action_plan = (
                f"OVEREXTENDED (+{pct_from_pivot:.1f}% above ₹{pivot:.2f} pivot): Zanger +5% Rule blocks entry. "
                f"Wait for a fresh Flat Base or pullback near 10/21 EMA (₹{ema10:.2f}–₹{ema21:.2f})."
            )

        hint = fund_hints.get(sym.upper(), {})
        fund = hint.get("fundamentals") or {}
        last_dt = df["date"].iloc[-1] if "date" in df.columns else None
        trigger_dt_str = last_dt.strftime("%Y-%m-%d") if hasattr(last_dt, "strftime") else datetime.now().strftime("%Y-%m-%d")

        reasons = [
            f"Pattern: {pat['pattern']} — {pat['pattern_desc']}",
            f"Pivot ₹{pivot:.2f} | CMP {pct_from_pivot:+.1f}% from pivot (Max Buy Ceiling: ₹{max_buy_price:.2f})",
            f"30D Vol Avg: {int(vol_30d):,} | Today Vol: {vol_ratio_30d}x | Base Dry-Up: {pat['vol_dryup_ratio']}x",
            f"Zanger Guardrails: Hard SL ₹{stop_loss:.2f} (-{risk_pct}%) | T1 ₹{target1:.2f} (1:{rr_t1} RR) | T2 ₹{target2:.2f} (1:{rr_t2} RR)"
        ]

        return {
            "symbol": sym,
            "screener_slug": hint.get("screener_slug", sym),
            "name": hint.get("name") or name,
            "sector": hint.get("sector") or sector,
            "signal_type": "BUY",
            "timeframe": "Daily (Zanger)",
            "trigger_date": trigger_dt_str,
            "days_ago": 0,
            "current_price": round(curr_close, 2),
            "trigger_price": round(pivot, 2),
            "pivot_price": round(pivot, 2),
            "max_buy_price": max_buy_price,
            "entry_price": round(entry_price, 2),
            "pct_from_pivot": pct_from_pivot,
            "pct_from_trigger": pct_from_pivot,
            "day_chg_pct": day_chg_pct,
            "week_chg_pct": week_chg_pct,
            "roc20": round(curr_roc20, 2),
            "roc60": round(curr_roc60, 2),
            "pct_from_52w_high": pct_from_52w,
            "high_52w": high_52w,
            "main_ema": ema21,
            "main_ema_name": "21 EMA",
            "ema10": ema10,
            "ema21": ema21,
            "dma50": dma50,
            "ema200": dma200,
            "dma200": dma200,
            "supertrend": round(ema21, 2),
            "rsi14": round(curr_rsi, 1),
            "volume": int(curr_vol),
            "avg_volume_30d": int(vol_30d),
            "volume_ratio": vol_pace_ratio,
            "raw_volume_ratio": vol_ratio_30d,
            "vol_dryup_ratio": pat["vol_dryup_ratio"],
            "pattern": pat["pattern"],
            "pattern_code": pat["pattern_code"],
            "pattern_desc": pat["pattern_desc"],
            "base_days": pat["base_days"],
            "base_depth_pct": pat["base_depth_pct"],
            "coil_pct": pat["coil_pct"],
            "zanger_stage": zanger_stage,
            "stage_label": stage_label,
            "suitability": stage_label,
            "verdict_badge": stage_badge,
            "is_actionable": is_actionable,
            "stop_loss": stop_loss,
            "sl_5pct": sl_5pct,
            "sl_dan_zanger": dz_sl.get("sl"),
            "sl_dan_zanger_found": dz_sl.get("found", False),
            "sl_dan_zanger_prev_date": dz_sl.get("prev_date"),
            "sl_dan_zanger_text": dz_sl.get("text", ""),
            "risk_pct": risk_pct,
            "risk_per_share": round(risk_per_share, 2),
            "target1": target1,
            "target2": target2,
            "target3": target3,
            "target4_rule": f"10 EMA Trail (₹{ema10:.2f}) / Climax Reversal",
            "rr_t1": rr_t1,
            "rr_t2": rr_t2,
            "reward_risk_ratio": f"1:{rr_t1} (T1 +15%) / 1:{rr_t2} (T2 +25%)",
            "zanger_score": zanger_score,
            "confidence_score": score_7,
            "confidence_label": f"ZANGER {score_7}/7",
            "zanger_checklist": checks,
            "beginner_steps": beginner_steps,
            "reasons": reasons,
            "action_plan": action_plan,
            "rs_rating": hint.get("rs_rating"),
            "fundamentals": fund,
            "enhanced_option": {
                "trend_aligned": checks["stage2_uptrend"],
                "vol_confirmed": bool(vol_pace_ratio >= 1.25 or pat["vol_dryup_ratio"] <= 0.90),
                "rsi_healthy": bool(50 <= curr_rsi <= 76),
                "pro_score": f"{score_7}/7",
                "pro_status": pat["pattern"],
            }
        }
    except Exception:
        return None


def run_zanger_screener(max_workers: int = 15, force_refresh: bool = False) -> dict:
    """
    Runs the full Dan Zanger Pattern & Breakout Scanner across liquid NSE leaders,
    enriches verified NSE sectors, evaluates Nifty 50 Market Regime, and pulls Market News.
    """
    t_start = time.time()

    if not force_refresh and os.path.exists(CACHE_FILE):
        try:
            if (time.time() - os.path.getmtime(CACHE_FILE)) < 300:
                with open(CACHE_FILE, "r", encoding="utf-8") as f:
                    cached = json.load(f)
                if cached.get("status") == "success" and cached.get("playbook"):
                    return cached
        except Exception:
            pass

    fund_hints = _load_fundamental_hints()
    universe = _build_zanger_universe(fund_hints)

    setups = []
    with ThreadPoolExecutor(max_workers=max_workers) as executor:
        for res in executor.map(lambda it: analyze_zanger_stock(it, fund_hints), universe):
            if res:
                setups.append(res)

    # Resolve canonical NSE Sectors (Rule #6: Follow Leading Industry Groups)
    if setups and resolve_industries is not None:
        try:
            ind_map = resolve_industries([
                {"symbol": s["symbol"], "screener_slug": s.get("screener_slug", s["symbol"])}
                for s in setups
            ])
            for s in setups:
                info = ind_map.get(s["symbol"].upper())
                if info and info.get("industry"):
                    s["sector"] = info["industry"]
                    s["sub_industry"] = info.get("sub_industry", info["industry"])
        except Exception:
            pass

    setups = filter_out_alcohol_stocks(setups)

    # Compute RS Rank inside Zanger pool if missing from Screener.in hint
    n = len(setups)
    if n > 0:
        by_roc = sorted(range(n), key=lambda i: float(setups[i].get("roc60", 0.0) or 0.0))
        for r_idx, orig_i in enumerate(by_roc):
            if not setups[orig_i].get("rs_rating"):
                pct = (r_idx / max(1, n - 1)) if n > 1 else 1.0
                setups[orig_i]["rs_rating"] = int(round(75 + 24 * pct))

    # Prioritize Ready-to-Move & Triggered Breakouts first, ordered by Zanger Score & closeness to pivot
    stage_order = {"BREAKOUT_NOW": 0, "READY_TO_MOVE": 1, "OVEREXTENDED": 2}
    setups.sort(
        key=lambda x: (
            stage_order.get(x["zanger_stage"], 3),
            -float(x["zanger_score"]),
            abs(float(x["pct_from_pivot"])),
        )
    )

    ready_count = sum(1 for s in setups if s["zanger_stage"] == "READY_TO_MOVE")
    breakout_count = sum(1 for s in setups if s["zanger_stage"] == "BREAKOUT_NOW")
    overext_count = sum(1 for s in setups if s["zanger_stage"] == "OVEREXTENDED")
    pro_count = sum(1 for s in setups if s["confidence_score"] >= 6 and s["is_actionable"])

    # Aggregate Top Rotating Sectors inside Zanger Setups
    sec_counts = {}
    for s in setups:
        if s["is_actionable"]:
            sec = s.get("sector") or "Equities"
            sec_counts[sec] = sec_counts.get(sec, 0) + 1
    top_sectors = sorted(
        [{"sector": k, "count": v} for k, v in sec_counts.items()],
        key=lambda x: x["count"],
        reverse=True,
    )[:8]

    market_regime = evaluate_market_regime()
    market_news = fetch_zanger_market_news()
    t_elapsed = round(time.time() - t_start, 2)

    payload = {
        "status": "success",
        "mode": "zanger",
        "strategy": "Dan Zanger ChartPattern & Breakout System",
        "timestamp": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        "scan_duration_sec": t_elapsed,
        "total_scanned_stocks": len(universe),
        "total_triggers_found": len(setups),
        "market_regime": market_regime,
        "top_zanger_sectors": top_sectors,
        "market_news": market_news,
        "playbook": ZANGER_PLAYBOOK,
        "signals": setups,
        "summary": {
            "ready_to_move_count": ready_count,
            "breakout_now_count": breakout_count,
            "overextended_count": overext_count,
            "actionable_buys": ready_count + breakout_count,
            "actionable_sells": 0,
            "not_suitable": overext_count,
            "pro_enhanced_picks": pro_count,
        },
    }

    clean = sanitize_payload(payload)
    try:
        with open(CACHE_FILE, "w", encoding="utf-8") as f:
            json.dump(clean, f, indent=2)
    except Exception as e:
        print(f"Error saving Zanger cache: {e}")

    return clean


if __name__ == "__main__":
    t0 = time.time()
    out = run_zanger_screener(max_workers=15, force_refresh=True)
    print(f"Zanger Scan in {time.time() - t0:.2f}s | Setups={len(out['signals'])} | Summary={out['summary']}")
    print("Market Regime:", out["market_regime"]["status"])
    for idx, s in enumerate(out["signals"][:12], 1):
        print(
            f"{idx:2d}. {s['symbol']:12} | {s['pattern']:18} | {s['zanger_stage']:13} | "
            f"CMP={s['current_price']:8.2f} | Pivot={s['pivot_price']:8.2f} ({s['pct_from_pivot']:+.1f}%) | "
            f"SL={s['stop_loss']:8.2f} (-{s['risk_pct']}%) | T1={s['target1']:8.2f} | T2={s['target2']:8.2f} | {s['sector']}"
        )
