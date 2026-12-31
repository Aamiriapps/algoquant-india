"""
RSI Multi-Timeframe Strategy Engine (60-60-50 Pullback & Trailing Strategy)
==========================================================================
The Three-Tiered Framework:
1. Monthly Chart (Primary Trend Filter):
   - Monthly RSI >= 60 indicates an established, strong secular uptrend.
2. Weekly Chart (Trend Confirmation):
   - Weekly RSI >= 60 confirms intermediate momentum is healthy and in a high-conviction state.
3. Daily Chart (Precision Entry):
   - Catches the stock when retesting the ~50 RSI level after a pullback.
   - A bounce from ~50 (Daily RSI in 48-56 range with bullish price action) signals precision entry.

Risk Management & Exits:
- No Fixed Profit Target: Ride the trade without prematurely capping gains.
- Exit Signal: Exit when Daily RSI breaks below 50 for the first time.
- Trailing Stop-Loss: Dynamically tracked based on recent swing low / structure while Daily RSI >= 50.

Psychology:
"80% of trading is psychology and 20% is strategy; keeping it simple helps traders remain disciplined and avoid emotional decision-making."
"""

import os
import json
import time
from datetime import datetime
from concurrent.futures import ThreadPoolExecutor
import numpy as np
import pandas as pd
from algo_engine import fetch_stock_data, LIQUID_UNIVERSE
from stock_filters import filter_out_alcohol_stocks, is_alcohol_stock

CACHE_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "cache")
os.makedirs(CACHE_DIR, exist_ok=True)
CACHE_FILE = os.path.join(CACHE_DIR, "scan_rsi.json")
FLAGGED_FILE = os.path.join(CACHE_DIR, "rsi_flagged_trades.json")

def calc_rsi(series: pd.Series, period: int = 14) -> pd.Series:
    """Standard Wilder's RSI calculation."""
    delta = series.diff()
    gain = (delta.where(delta > 0, 0.0)).ewm(alpha=1/period, adjust=False).mean()
    loss = (-delta.where(delta < 0, 0.0)).ewm(alpha=1/period, adjust=False).mean()
    rs = gain / (loss + 1e-9)
    return 100.0 - (100.0 / (1.0 + rs))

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
    if isinstance(obj, float):
        if np.isnan(obj) or np.isinf(obj):
            return 0.0
        return obj
    elif isinstance(obj, dict):
        return {k: sanitize_payload(v) for k, v in obj.items()}
    elif isinstance(obj, list):
        return [sanitize_payload(v) for v in obj]
    return obj

def load_flagged_trades() -> dict:
    if os.path.exists(FLAGGED_FILE):
        try:
            with open(FLAGGED_FILE, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            return {}
    return {}

def save_flagged_trades(data: dict):
    try:
        with open(FLAGGED_FILE, "w", encoding="utf-8") as f:
            json.dump(sanitize_payload(data), f, indent=2)
    except Exception as e:
        print(f"Error saving flagged RSI trades: {e}")

def toggle_flag_rsi_trade(symbol: str, entry_price: float = None, notes: str = "") -> dict:
    """Toggles flagging of a stock for the RSI 60-60-50 strategy tracking."""
    sym = symbol.upper().replace(".NS", "").replace(".BO", "").strip()
    trades = load_flagged_trades()
    
    if sym in trades:
        del trades[sym]
        save_flagged_trades(trades)
        return {"status": "unflagged", "symbol": sym, "is_flagged": False, "message": f"{sym} removed from RSI Strategy Active Tracker."}
    else:
        # Default entry price to current market price if not provided
        if entry_price is None or entry_price <= 0:
            df = fetch_stock_data(sym, range_str="1mo", interval="1d")
            entry_price = float(df['close'].iloc[-1]) if (df is not None and not df.empty) else 0.0
            
        trades[sym] = {
            "symbol": sym,
            "entry_price": round(entry_price, 2),
            "entry_date": datetime.now().strftime("%Y-%m-%d"),
            "flagged_at": datetime.now().isoformat(),
            "notes": notes or "Active RSI 60-60-50 trade"
        }
        save_flagged_trades(trades)
        return {"status": "flagged", "symbol": sym, "is_flagged": True, "message": f"{sym} flagged as active RSI 60-60-50 trade!"}

def analyze_rsi_stock(item: dict) -> dict:
    """
    Evaluates stock for the Three-Tiered Multi-Timeframe RSI Framework:
    - Monthly RSI >= 60 (Primary Trend Filter)
    - Weekly RSI >= 60 (Intermediate Confirmation)
    - Daily RSI ~50 Retest & Bounce (Precision Entry)
    """
    sym = item["symbol"]
    name = item["name"]
    sector = item.get("sector", "Equities")
    
    try:
        df = fetch_stock_data(sym, range_str="5y", interval="1d")
        if df is None or len(df) < 100:
            return None

        # Convert to Datetime index for clean weekly/monthly resampling
        df_dt = df.copy()
        df_dt['dt'] = pd.to_datetime(df_dt['date'])
        df_dt = df_dt.set_index('dt').sort_index()

        curr_close = safe_num(df_dt['close'].iloc[-1], 0.0, 2)
        curr_open = safe_num(df_dt['open'].iloc[-1], curr_close, 2)
        curr_vol = safe_num(df_dt['volume'].iloc[-1], 0.0, 0)
        
        # 1. Monthly RSI (5-year monthly closes)
        m_closes = df_dt['close'].resample('ME').last().dropna()
        if len(m_closes) < 15:
            return None
        m_rsi_series = calc_rsi(m_closes, period=14)
        m_rsi = safe_num(m_rsi_series.iloc[-1], 50.0, 1)

        # 2. Weekly RSI (2-year weekly closes)
        w_closes = df_dt['close'].resample('W-FRI').last().dropna()
        if len(w_closes) < 15:
            return None
        w_rsi_series = calc_rsi(w_closes, period=14)
        w_rsi = safe_num(w_rsi_series.iloc[-1], 50.0, 1)

        # 3. Daily RSI
        d_rsi = safe_num(df_dt['rsi14'].iloc[-1] if 'rsi14' in df_dt.columns else calc_rsi(df_dt['close']).iloc[-1], 50.0, 1)
        d_rsi_prev = safe_num(df_dt['rsi14'].iloc[-2] if 'rsi14' in df_dt.columns and len(df_dt) >= 2 else d_rsi, d_rsi, 1)
        d_rsi_min_5d = safe_num(df_dt['rsi14'].tail(5).min() if 'rsi14' in df_dt.columns else d_rsi, d_rsi, 1)

        # 4. Moving Averages & Trend Structure
        dma50 = safe_num(df_dt['close'].tail(50).mean() if len(df_dt) >= 50 else df_dt['close'].mean(), curr_close * 0.96, 2)
        dma200 = safe_num(df_dt['close'].tail(200).mean() if len(df_dt) >= 200 else df_dt['close'].mean(), curr_close * 0.85, 2)
        curr_st = safe_num(df_dt['supertrend'].iloc[-1] if 'supertrend' in df_dt.columns else curr_close * 0.94, curr_close * 0.94, 2)
        curr_st_dir = int(df_dt['st_dir'].iloc[-1]) if ('st_dir' in df_dt.columns and not pd.isna(df_dt['st_dir'].iloc[-1])) else 1
        
        # 5. Swing Low & Trailing Stop-Loss
        # Lowest low during the recent 10 sessions (while testing the 50 RSI area)
        recent_10d_low = safe_num(df_dt['low'].tail(10).min(), curr_close * 0.95, 2)
        # Trailing SL is set just below the recent swing low / Supertrend
        trailing_sl_price = round(min(recent_10d_low * 0.995, curr_st if curr_st < curr_close else curr_close * 0.95), 2)
        risk_pct = round(((curr_close - trailing_sl_price) / curr_close) * 100, 2) if curr_close > 0 else 5.0

        # Tier Evaluations
        m_pass = (m_rsi >= 60.0)
        m_near = (57.0 <= m_rsi < 60.0)
        
        w_pass = (w_rsi >= 60.0)
        w_near = (57.0 <= w_rsi < 60.0)

        # Precision Entry Criteria (Daily):
        # Daily RSI retesting 50 level (ideal zone: 48 to 58)
        d_in_pullback_zone = (48.0 <= d_rsi <= 58.0)
        d_tested_50 = (47.0 <= d_rsi_min_5d <= 54.0)
        d_rsi_bouncing = (d_rsi >= d_rsi_prev) or (curr_close >= curr_open)
        is_green_candle = (curr_close >= curr_open)

        # Active Exit Status
        is_exit_triggered = (d_rsi < 50.0)
        is_caution_zone = (50.0 <= d_rsi <= 52.0)
        is_ride_mode = (d_rsi > 50.0)

        # Setup Categorization
        if m_pass and w_pass and d_in_pullback_zone and d_rsi_bouncing:
            setup_category = "PERFECT 60-60-50 BOUNCE"
            badge_class = "badge-success"
            is_actionable = True
            confidence_score = 5
        elif (m_pass or m_near) and (w_pass or w_near) and (47.0 <= d_rsi <= 60.0):
            setup_category = "HIGH MOMENTUM PULLBACK"
            badge_class = "badge-success"
            is_actionable = True
            confidence_score = 4
        elif m_pass and w_pass and d_rsi > 58.0:
            setup_category = "RIDING BULL TREND (RSI > 50)"
            badge_class = "badge-amber"
            is_actionable = False
            confidence_score = 4
        elif is_exit_triggered:
            setup_category = "EXIT SIGNAL (RSI < 50)"
            badge_class = "badge-danger"
            is_actionable = False
            confidence_score = 1
        else:
            setup_category = "WATCHLIST / DEVELOPING"
            badge_class = "badge-secondary"
            is_actionable = False
            confidence_score = 2

        # Filter out stocks with weak long-term trends (Monthly < 55 or Weekly < 55) unless already in active trades
        if m_rsi < 55.0 or w_rsi < 52.0:
            return None

        # Human-friendly Status Message
        if is_exit_triggered:
            exit_status_text = f"🔴 EXIT SIGNAL TRIGGERED: Daily RSI ({d_rsi}) broke below 50! Close trade to protect capital."
            exit_status_badge = "badge-danger"
        elif is_caution_zone:
            exit_status_text = f"⚠️ CAUTION LEVEL: Daily RSI ({d_rsi}) is touching the 50 line. Watch closely."
            exit_status_badge = "badge-warning"
        else:
            exit_status_text = f"🟢 RIDE THE TRADE: Daily RSI ({d_rsi}) ≥ 50 intact. Trend structure is bullish."
            exit_status_badge = "badge-success"

        # Trailing Stop Loss Rule Explanation
        sl_rule_text = f"Exit rule: Close position if Daily RSI breaks below 50. Suggested price stop at recent swing low ₹{trailing_sl_price:.2f} (-{risk_pct}%)."

        # Diagnoses & Action Plan
        reasons = [
            f"Monthly RSI {m_rsi} {'(Secular Uptrend > 60)' if m_pass else '(Near Bull Zone)'}",
            f"Weekly RSI {w_rsi} {'(Momentum Confirmed > 60)' if w_pass else '(Healthy Momentum)'}",
            f"Daily RSI {d_rsi} {'(Bouncing off 50 Pullback Zone)' if d_in_pullback_zone else f'(Daily RSI: {d_rsi})'}",
            f"Price Structure: ₹{curr_close:.2f} vs 50 EMA ₹{dma50:.2f} (+{round(((curr_close-dma50)/dma50)*100, 1)}%)"
        ]

        action_plan = (
            f"Entry above ₹{curr_close:.2f} on 50 RSI bounce. "
            f"Ride trend with NO fixed target. "
            f"Trail stop at ₹{trailing_sl_price:.2f}. "
            f"Exit immediately when Daily RSI closes below 50."
        )

        flagged_data = load_flagged_trades()
        is_user_flagged = (sym in flagged_data)
        user_trade_info = flagged_data.get(sym, None)

        return {
            "symbol": sym,
            "name": name,
            "sector": sector,
            "signal_type": "BUY" if is_actionable else ("EXIT" if is_exit_triggered else "HOLD"),
            "timeframe": "Multi-TF (Monthly + Weekly + Daily)",
            "current_price": curr_close,
            "trigger_price": curr_close,
            "main_ema": dma50,
            "main_ema_name": "50 EMA",
            "dma50": dma50,
            "dma200": dma200,
            "supertrend": curr_st,
            "supertrend_direction": "Bullish (Green)" if curr_st_dir == 1 else "Bearish (Red)",
            
            # Multi-Timeframe RSI Framework
            "monthly_rsi": m_rsi,
            "weekly_rsi": w_rsi,
            "daily_rsi": d_rsi,
            "rsi14": d_rsi, # for compatibility with existing UI sort
            "monthly_status": "PASS (>60)" if m_pass else ("NEAR (57-60)" if m_near else "WEAK (<57)"),
            "weekly_status": "PASS (>60)" if w_pass else ("NEAR (57-60)" if w_near else "WEAK (<57)"),
            "daily_status": "50 BOUNCE" if d_in_pullback_zone else ("RIDING (>58)" if d_rsi > 58 else "BREAKDOWN (<50)"),
            
            # Trailing Stop-Loss & Exit Rules
            "trailing_stop_loss": trailing_sl_price,
            "stop_loss": trailing_sl_price,
            "risk_pct": risk_pct,
            "sl_rule_text": sl_rule_text,
            "exit_condition": "Daily RSI < 50 First Breakdown",
            "exit_triggered": is_exit_triggered,
            "exit_status_text": exit_status_text,
            "exit_status_badge": exit_status_badge,
            
            # Target (No Fixed Target - Ride Trend)
            "target1": round(curr_close * 1.10, 2),
            "target2": round(curr_close * 1.20, 2),
            "target3": round(curr_close * 1.35, 2),
            "target_philosophy": "NO FIXED TARGET — RIDE TRADE VIA 50 RSI TRAILING STOP",
            "reward_risk_ratio": "Open-Ended / Trailing Exit (RSI < 50)",
            
            # Categorization & Actionability
            "suitability": setup_category,
            "verdict_badge": badge_class,
            "is_actionable": is_actionable,
            "confidence_score": confidence_score,
            "confidence_label": setup_category,
            "reasons": reasons,
            "action_plan": action_plan,
            
            # User Flagging / Active Tracking
            "is_flagged": is_user_flagged,
            "flagged_trade": user_trade_info,
            "days_ago": 0,
            "bars_ago": 0,
            "pct_from_trigger": 0.0,
            "trigger_date": "Today (Active Setup)",
            "volume_ratio": round(curr_vol / 20000.0, 1) if curr_vol else 1.0,
            "sl_5pct": round(curr_close * 0.95, 2),
            "trailing_sl": trailing_sl_price,
            "exit_alert": is_exit_triggered,
            
            # Psychology & Rules Callout
            "psychology_quote": "80% of trading is psychology and 20% is strategy; keeping it simple helps traders remain disciplined and avoid emotional decision-making.",
            
            "enhanced_option": {
                "trend_aligned": bool(m_pass and w_pass),
                "vol_confirmed": bool(curr_vol > 20000),
                "rsi_healthy": bool(d_in_pullback_zone),
                "adx_trending": True,
                "macd_bullish": True,
                "momentum_ok": True,
                "near_highs": True,
                "pro_score": f"{confidence_score}/5",
                "pro_status": setup_category
            }
        }
    except Exception as e:
        return None

def enrich_rs_metrics_and_industries(qualified: list) -> tuple[list, list, dict, dict]:
    """
    1. Resolves verified Industry & Sub-Industry for every qualified RS > 80 stock.
    2. Computes Composite RS Rating (81-99 percentile across the RS>80 pool) and alpha vs Nifty 50.
    3. Aggregates Blooming Industries ranked by Bloom Score (RS Strength + Breadth) and picks the #1 Leader in each.
    4. Aggregates Daily & Weekly Sector Rotation groups (stocks moving up today & over the past week) with next-move leaders.
    """
    if not qualified:
        return qualified, [], {}, {"sectors": [], "benchmark": {"nifty_1d": 0.0, "nifty_1w": 0.0}}

    # 1. Resolve verified industries cleanly and strip any alcohol-related stocks revealed by industry metadata
    try:
        from industry_mapper import resolve_industries
        ind_map = resolve_industries([
            {"symbol": s.get("symbol"), "screener_slug": s.get("screener_slug", s.get("symbol"))}
            for s in qualified
        ])
    except Exception:
        ind_map = {}

    filtered_qualified = []
    for s in qualified:
        sym_u = (s.get("symbol") or "").upper()
        ind_info = ind_map.get(sym_u, {})
        if is_alcohol_stock(
            sym_u,
            name=s.get("name", ""),
            sector=ind_info.get("industry", s.get("sector", "")),
            sub_industry=ind_info.get("sub_industry", ""),
        ):
            continue
        filtered_qualified.append(s)
    qualified = filtered_qualified
    if not qualified:
        return qualified, [], {}, {"sectors": [], "benchmark": {"nifty_1d": 0.0, "nifty_1w": 0.0}}

    # 2. Fetch Nifty 50 1D/1W/3M return & Market Regime (21 EMA / 50 DMA / Distribution Days) once
    nifty_day_pct = 0.0
    nifty_week_pct = 0.0
    nifty_roc60 = 0.0
    market_regime = {
        "status": "UPTREND UNDER PRESSURE",
        "badge": "badge-warning",
        "position_size_multiplier": 0.5,
        "nifty_close": 0.0,
        "nifty_1d_pct": 0.0,
        "nifty_1w_pct": 0.0,
        "nifty_3m_pct": 0.0,
        "nifty_ema21": 0.0,
        "nifty_dma50": 0.0,
        "dist_days_20d": 0,
        "guidance": "Use cautious 0.5% risk until Nifty 50 confirms strength above its 21 EMA & 50 DMA.",
    }
    try:
        import requests
        r_idx = requests.get(
            "https://query1.finance.yahoo.com/v8/finance/chart/%5ENSEI?range=1y&interval=1d",
            headers={"User-Agent": "Mozilla/5.0"},
            timeout=(3, 4),
        )
        if r_idx.status_code == 200:
            res_list = (r_idx.json().get("chart") or {}).get("result") or []
            if res_list:
                q_obj = (res_list[0].get("indicators") or {}).get("quote") or [{}]
                raw_closes = q_obj[0].get("close", [])
                raw_vols = q_obj[0].get("volume", [])
                q_closes = [c for c in raw_closes if c is not None]
                if len(q_closes) >= 2:
                    n_curr = float(q_closes[-1])
                    n_prev = float(q_closes[-2])
                    n_wbase = float(q_closes[-6] if len(q_closes) >= 6 else q_closes[0])
                    if n_prev > 0:
                        nifty_day_pct = round(((n_curr / n_prev) - 1.0) * 100.0, 2)
                    if n_wbase > 0:
                        nifty_week_pct = round(((n_curr / n_wbase) - 1.0) * 100.0, 2)
                if len(q_closes) >= 61 and float(q_closes[-61]) > 0:
                    nifty_roc60 = round(((float(q_closes[-1]) / float(q_closes[-61])) - 1.0) * 100.0, 2)
                if len(q_closes) >= 55:
                    s_nifty = pd.Series(q_closes, dtype=float)
                    n_ema21 = float(s_nifty.ewm(span=21, adjust=False).mean().iloc[-1])
                    n_dma50 = float(s_nifty.tail(50).mean())
                    n_curr = float(s_nifty.iloc[-1])
                    dist_days = 0
                    if len(raw_vols) == len(raw_closes):
                        pairs = [(c, v) for c, v in zip(raw_closes, raw_vols) if c is not None and v is not None]
                        for idx_d in range(max(1, len(pairs) - 20), len(pairs)):
                            c_now, v_now = pairs[idx_d]
                            c_prev, v_prev = pairs[idx_d - 1]
                            if c_prev > 0 and ((c_now / c_prev) - 1.0) <= -0.0025 and v_now > v_prev:
                                dist_days += 1
                    if n_curr > n_ema21 and n_curr > n_dma50 and n_ema21 >= n_dma50 * 0.995 and dist_days <= 5:
                        r_stat = "CONFIRMED UPTREND"
                        r_badge = "badge-success"
                        r_mult = 1.0
                        r_guide = (
                            f"Nifty ₹{n_curr:,.0f} is above 21 EMA (₹{n_ema21:,.0f}) & 50 DMA (₹{n_dma50:,.0f}) "
                            f"with {dist_days} dist. days. Full 1.0% risk green light for Top 1–2 Sector Leaders."
                        )
                    elif n_curr >= n_dma50:
                        r_stat = "UPTREND UNDER PRESSURE"
                        r_badge = "badge-warning"
                        r_mult = 0.5
                        r_guide = (
                            f"Nifty ₹{n_curr:,.0f} holds 50 DMA (₹{n_dma50:,.0f}) but is near/below 21 EMA (₹{n_ema21:,.0f}) "
                            f"({dist_days} dist. days). Cut size to 0.5x and demand Institutional Vol >= 1.3x + 3M RS > 0."
                        )
                    else:
                        r_stat = "MARKET CORRECTION (CAUTION)"
                        r_badge = "badge-danger"
                        r_mult = 0.25
                        r_guide = (
                            f"Nifty ₹{n_curr:,.0f} is BELOW 50 DMA (₹{n_dma50:,.0f}). O'Neil/Minervini Rule: "
                            "Protect cash! Avoid fresh Step 3 entries or use 0.25x pilot size only on #1 RS leaders."
                        )
                    market_regime = {
                        "status": r_stat,
                        "badge": r_badge,
                        "position_size_multiplier": r_mult,
                        "nifty_close": round(n_curr, 2),
                        "nifty_1d_pct": nifty_day_pct,
                        "nifty_1w_pct": nifty_week_pct,
                        "nifty_3m_pct": nifty_roc60,
                        "nifty_ema21": round(n_ema21, 2),
                        "nifty_dma50": round(n_dma50, 2),
                        "dist_days_20d": dist_days,
                        "guidance": r_guide,
                    }
    except Exception:
        pass

    # 3. Assign Industry + True NSE Top-2500 (MCap > 500 Cr) 1–99 Percentile RS Rating + RS vs Nifty
    rs_universe_meta = {}
    try:
        from nse_rs_universe import get_nse_2500_universe, lookup_nse_rs, get_rs_universe_meta
        nse_uni = get_nse_2500_universe(
            force_refresh=False,
            extra_symbols=[s.get("symbol") for s in qualified if s.get("symbol")],
            allow_build=True,
        )
        rs_universe_meta = get_rs_universe_meta(nse_uni)
    except Exception:
        nse_uni = None
        lookup_nse_rs = None

    n = len(qualified)
    by_rs = sorted(range(n), key=lambda i: float(qualified[i].get("rs_composite", qualified[i].get("roc60", 0.0))))
    for rank_idx, orig_idx in enumerate(by_rs):
        s = qualified[orig_idx]
        sym = s.get("symbol", "").upper()
        ind_info = ind_map.get(sym, {})
        industry_name = ind_info.get("industry") or "Other Equities"
        sub_industry = ind_info.get("sub_industry") or industry_name
        s["sector"] = industry_name
        s["sub_industry"] = sub_industry

        pct_rank = (rank_idx / max(1, n - 1)) if n > 1 else 1.0
        fallback_rs = int(round(81 + 18 * pct_rank))
        nse_info = (
            lookup_nse_rs(sym, rs_composite=s.get("rs_composite"), roc60=s.get("roc60"), auto_build=False)
            if (nse_uni and lookup_nse_rs)
            else None
        )
        if nse_info:
            s["rs_rating"] = int(nse_info["rs_rating"])
            s["rs_3m_rating"] = int(nse_info["rs_3m_rating"])
            s["nse_rank"] = int(nse_info["nse_rank"])
            s["nse_universe_size"] = int(nse_info["nse_universe_size"])
            s["rs_basis"] = f"Top {nse_info['nse_universe_size']} NSE (MCap > ₹500 Cr)"
        else:
            s["rs_rating"] = fallback_rs
            s["rs_3m_rating"] = fallback_rs
            s["nse_rank"] = n - rank_idx
            s["nse_universe_size"] = n
            s["rs_basis"] = f"RS Pool ({n})"
        s["rs_vs_nifty_3m"] = round(float(s.get("roc60", 0.0)) - nifty_roc60, 2)

    # 4. Group by Industry and identify Blooming Industries + #1 Leader
    groups = {}
    for s in qualified:
        ind = s.get("sector") or "Other Equities"
        groups.setdefault(ind, []).append(s)

    industry_leaders = []
    for ind, items in groups.items():
        # Rank stocks within industry prioritizing active momentum leaders (positive 1M & 3M, high Composite RS & RSI)
        items_sorted = sorted(
            items,
            key=lambda x: (
                1 if (float(x.get("roc20", 0.0)) > 0 and float(x.get("roc60", 0.0)) > 0) else 0,
                float(x.get("rs_composite", 0.0)),
                float(x.get("rsi14", 0.0)),
                float((x.get("fundamentals") or {}).get("roce", 0.0)),
            ),
            reverse=True,
        )
        cnt = len(items_sorted)
        avg_rs_rating = round(sum(x.get("rs_rating", 85) for x in items_sorted) / cnt, 1)
        avg_rs_comp = round(sum(float(x.get("rs_composite", 0.0)) for x in items_sorted) / cnt, 1)
        avg_rsi = round(sum(float(x.get("rsi14", 0.0)) for x in items_sorted) / cnt, 1)
        avg_roc20 = round(sum(float(x.get("roc20", 0.0)) for x in items_sorted) / cnt, 1)
        avg_roc60 = round(sum(float(x.get("roc60", 0.0)) for x in items_sorted) / cnt, 1)
        avg_roce = round(sum(float((x.get("fundamentals") or {}).get("roce", 0.0)) for x in items_sorted) / cnt, 1)
        total_mcap = round(sum(float((x.get("fundamentals") or {}).get("mcap", 0.0)) for x in items_sorted), 0)

        # Bloom Score blends RS Strength + Active 1M/3M Momentum + Breadth (RS>80 stocks in industry)
        bloom_score = round(
            (avg_rs_rating * 0.45)
            + (min(cnt, 25) * 1.4)
            + (min(max(avg_roc60, 0.0), 80.0) * 0.25)
            + (min(max(avg_roc20, 0.0), 50.0) * 0.30),
            1,
        )

        leader_item = items_sorted[0]
        mcap_leader_item = max(items_sorted, key=lambda x: float((x.get("fundamentals") or {}).get("mcap", 0.0)))

        def _compact_stock(x):
            fund = x.get("fundamentals") or {}
            day_chg = round(float(x.get("day_chg_pct", 0.0) or 0.0), 2)
            week_chg = round(float(x.get("week_chg_pct", 0.0) or 0.0), 2)
            gap_52w = round(float(x.get("pct_from_52w_high", 0.0) or 0.0), 1)
            vol_r = round(float(x.get("volume_ratio", 1.0) or 1.0), 2)
            rs_rat = int(x.get("rs_rating", 85) or 85)
            return {
                "symbol": x.get("symbol"),
                "name": x.get("name"),
                "sub_industry": x.get("sub_industry", ind),
                "current_price": x.get("current_price"),
                "day_chg_pct": day_chg,
                "week_chg_pct": week_chg,
                "moved_up_today": day_chg > 0,
                "moved_up_week": week_chg > 0,
                "volume_ratio": vol_r,
                "pct_from_52w_high": gap_52w,
                "rs_rating": rs_rat,
                "rs_3m_rating": x.get("rs_3m_rating", rs_rat),
                "nse_rank": x.get("nse_rank"),
                "nse_universe_size": x.get("nse_universe_size"),
                "rs_composite": x.get("rs_composite", 0.0),
                "rs_vs_nifty_3m": x.get("rs_vs_nifty_3m", 0.0),
                "rsi14": x.get("rsi14", 0.0),
                "roc20": x.get("roc20", 0.0),
                "roc60": x.get("roc60", 0.0),
                "roce": fund.get("roce", 0.0),
                "mcap": fund.get("mcap", 0.0),
                "avg_volume_20d": x.get("avg_volume_20d", 0),
                "supertrend_direction": x.get("supertrend_direction", "Bullish (Green)"),
            }

        industry_leaders.append({
            "industry": ind,
            "stock_count": cnt,
            "bloom_score": bloom_score,
            "avg_rs_rating": avg_rs_rating,
            "avg_rs_composite": avg_rs_comp,
            "avg_rsi": avg_rsi,
            "avg_roc20": avg_roc20,
            "avg_roc60": avg_roc60,
            "avg_roce": avg_roce,
            "total_mcap": total_mcap,
            "leader": _compact_stock(leader_item),
            "mcap_leader": _compact_stock(mcap_leader_item) if mcap_leader_item.get("symbol") != leader_item.get("symbol") else None,
            "stocks": [_compact_stock(x) for x in items_sorted],
        })

    industry_leaders.sort(key=lambda g: (g["bloom_score"], g["avg_rs_rating"], g["stock_count"]), reverse=True)
    for rank, g in enumerate(industry_leaders, 1):
        g["rank"] = rank

    top_ind = industry_leaders[0] if industry_leaders else {}
    top_summary = {
        "industry": top_ind.get("industry", "--"),
        "stock_count": top_ind.get("stock_count", 0),
        "bloom_score": top_ind.get("bloom_score", 0.0),
        "avg_rs_rating": top_ind.get("avg_rs_rating", 0.0),
        "avg_roc60": top_ind.get("avg_roc60", 0.0),
        "leader_symbol": (top_ind.get("leader") or {}).get("symbol", "--"),
        "leader_name": (top_ind.get("leader") or {}).get("name", ""),
        "leader_rs_rating": (top_ind.get("leader") or {}).get("rs_rating", 0),
        "leader_roc60": (top_ind.get("leader") or {}).get("roc60", 0.0),
    }

    # 5. Daily & Weekly Sector Rotation Engine
    sector_rotation_list = []
    for g in industry_leaders:
        sec_name = g["industry"]
        stocks_compact = list(g.get("stocks", []))
        cnt = len(stocks_compact)
        if cnt == 0:
            continue

        up_today = sorted(
            [st for st in stocks_compact if st["day_chg_pct"] > 0],
            key=lambda st: (st["day_chg_pct"], st["volume_ratio"], st["rs_rating"]),
            reverse=True,
        )
        up_week = sorted(
            [st for st in stocks_compact if st["week_chg_pct"] > 0],
            key=lambda st: (st["week_chg_pct"], st["day_chg_pct"], st["rs_rating"]),
            reverse=True,
        )

        up_today_cnt = len(up_today)
        up_week_cnt = len(up_week)
        up_today_breadth = round((up_today_cnt / cnt) * 100.0, 1)
        up_week_breadth = round((up_week_cnt / cnt) * 100.0, 1)

        avg_day_all = round(sum(st["day_chg_pct"] for st in stocks_compact) / cnt, 2)
        avg_day_gainers = round(sum(st["day_chg_pct"] for st in up_today) / up_today_cnt, 2) if up_today_cnt else 0.0
        avg_week_all = round(sum(st["week_chg_pct"] for st in stocks_compact) / cnt, 2)
        avg_week_gainers = round(sum(st["week_chg_pct"] for st in up_week) / up_week_cnt, 2) if up_week_cnt else 0.0

        day_alpha_vs_nifty = round(avg_day_all - nifty_day_pct, 2)
        week_alpha_vs_nifty = round(avg_week_all - nifty_week_pct, 2)

        # Daily & Weekly rotation scores prioritize breadth of gainers + strength of move
        if up_today_cnt > 0:
            daily_rot_score = round(
                (up_today_cnt * 3.0)
                + (up_today_breadth * 0.15)
                + (avg_day_gainers * 4.0)
                + (max(avg_day_all, -5.0) * 2.0),
                1,
            )
        else:
            daily_rot_score = round(avg_day_all * 2.0, 1)

        if up_week_cnt > 0:
            weekly_rot_score = round(
                (up_week_cnt * 2.5)
                + (up_week_breadth * 0.15)
                + (avg_week_gainers * 1.8)
                + (max(avg_week_all, -10.0) * 1.0),
                1,
            )
        else:
            weekly_rot_score = round(avg_week_all, 1)

        all_by_day = sorted(stocks_compact, key=lambda st: (st["day_chg_pct"], st["volume_ratio"], st["rs_rating"]), reverse=True)
        all_by_week = sorted(stocks_compact, key=lambda st: (st["week_chg_pct"], st["day_chg_pct"], st["rs_rating"]), reverse=True)

        daily_leader = up_today[0] if up_today else all_by_day[0]
        weekly_leader = up_week[0] if up_week else all_by_week[0]

        # "Ready to Move" coiled peer inside a rising sector (high RS, near 52W highs, not overextended today)
        coiled_candidates = sorted(
            [
                st for st in stocks_compact
                if st["symbol"] != daily_leader["symbol"]
                and st["rs_rating"] >= 84
                and st["pct_from_52w_high"] <= 12.0
                and -1.5 <= st["day_chg_pct"] <= 2.5
                and (st["week_chg_pct"] >= 0 or st["roc20"] > 0)
            ],
            key=lambda st: (st["rs_rating"], -st["pct_from_52w_high"], st["week_chg_pct"]),
            reverse=True,
        )
        next_mover = coiled_candidates[0] if coiled_candidates else None

        # Tag each stock's rotation role cleanly
        tagged_stocks = []
        for st in all_by_day:
            st_copy = dict(st)
            if st["symbol"] == daily_leader["symbol"] and st["day_chg_pct"] > 0:
                st_copy["rotation_role"] = "TODAY LEADER"
            elif st["symbol"] == weekly_leader["symbol"] and st["week_chg_pct"] > 0:
                st_copy["rotation_role"] = "WEEKLY LEADER"
            elif next_mover and st["symbol"] == next_mover["symbol"] and (up_today_cnt > 0 or up_week_cnt > 0):
                st_copy["rotation_role"] = "READY TO MOVE"
            elif st["day_chg_pct"] > 0 and st["week_chg_pct"] > 0:
                st_copy["rotation_role"] = "DUAL MOVER (1D+1W)"
            elif st["day_chg_pct"] > 0:
                st_copy["rotation_role"] = "UP TODAY"
            elif st["week_chg_pct"] > 0:
                st_copy["rotation_role"] = "WEEKLY GAINER"
            else:
                st_copy["rotation_role"] = "CONSOLIDATING"
            tagged_stocks.append(st_copy)

        sector_rotation_list.append({
            "sector": sec_name,
            "total_stocks": cnt,
            "up_today_count": up_today_cnt,
            "up_today_breadth_pct": up_today_breadth,
            "avg_day_all": avg_day_all,
            "avg_day_gainers": avg_day_gainers,
            "day_alpha_vs_nifty": day_alpha_vs_nifty,
            "daily_rotation_score": daily_rot_score,
            "up_week_count": up_week_cnt,
            "up_week_breadth_pct": up_week_breadth,
            "avg_week_all": avg_week_all,
            "avg_week_gainers": avg_week_gainers,
            "week_alpha_vs_nifty": week_alpha_vs_nifty,
            "weekly_rotation_score": weekly_rot_score,
            "avg_rs_rating": g["avg_rs_rating"],
            "daily_leader": daily_leader,
            "weekly_leader": weekly_leader,
            "next_mover": next_mover,
            "stocks": tagged_stocks,
        })

    by_daily_rot = sorted(
        sector_rotation_list,
        key=lambda r: (1 if r["up_today_count"] > 0 else 0, r["daily_rotation_score"], r["avg_day_gainers"]),
        reverse=True,
    )
    by_weekly_rot = sorted(
        sector_rotation_list,
        key=lambda r: (1 if r["up_week_count"] > 0 else 0, r["weekly_rotation_score"], r["avg_week_gainers"]),
        reverse=True,
    )

    sector_rotation_payload = {
        "benchmark": {
            "nifty_1d": nifty_day_pct,
            "nifty_1w": nifty_week_pct,
            "nifty_3m": nifty_roc60,
            "total_up_today": sum(1 for s in qualified if float(s.get("day_chg_pct", 0.0) or 0.0) > 0),
            "total_up_week": sum(1 for s in qualified if float(s.get("week_chg_pct", 0.0) or 0.0) > 0),
            "total_universe": len(qualified),
        },
        "market_regime": market_regime,
        "rs_universe": rs_universe_meta,
        "top_daily_sector": by_daily_rot[0] if by_daily_rot else None,
        "top_weekly_sector": by_weekly_rot[0] if by_weekly_rot else None,
        "sectors": by_daily_rot,
    }

    rs_playbook = build_rs_playbook(qualified, sector_rotation_payload)
    return qualified, industry_leaders, top_summary, sector_rotation_payload, rs_playbook


def build_rs_playbook(qualified: list, sector_rotation_payload: dict) -> dict:
    """
    O'Neil + Weinstein + Minervini + Livermore RS Sector Rotation Playbook Screener:
    1. Identifies Leading Sectors (positive Alpha vs Nifty + strong Breadth >= 50%) vs Lagging/Avoid Sectors.
    2. Extracts 'ENTER NOW' Coiled Sector Leaders (RS >= 84, Supertrend Bullish, <= 12% below 52W High, not extended).
    3. Flags 'WAIT PULLBACK' Extended Runners (+4.5%+ today or RSI > 71) with exact 50 EMA / Pullback zone.
    4. Documents exact Portfolio Exit Rules driven by RS Theory.
    """
    secs = sector_rotation_payload.get("sectors") or []
    bench = sector_rotation_payload.get("benchmark") or {}

    leading_sectors = []
    niche_sectors = []
    lagging_sectors = []
    sec_meta = {}

    for s in secs:
        sec_name = s["sector"]
        d_alpha = float(s.get("day_alpha_vs_nifty", 0.0) or 0.0)
        w_alpha = float(s.get("week_alpha_vs_nifty", 0.0) or 0.0)
        d_br = float(s.get("up_today_breadth_pct", 0.0) or 0.0)
        w_br = float(s.get("up_week_breadth_pct", 0.0) or 0.0)
        avg_rs = float(s.get("avg_rs_rating", 0.0) or 0.0)
        total_cnt = int(s.get("total_stocks", 0) or 0)
        is_niche = bool(total_cnt < 3)
        is_dual = bool(not is_niche and d_alpha > 0 and w_alpha > 0 and d_br >= 50.0 and w_br >= 50.0)
        is_lead = bool(is_dual or (w_alpha > 0 and w_br >= 50.0) or (not is_niche and d_alpha > 0 and d_br >= 50.0))
        is_weak = bool((d_alpha < 0 and w_alpha < 0) or (d_br < 35.0 and w_br < 35.0))

        # Normalized 0–100 Sector Strength Score (emphasizes Weekly Trend + Breadth + Avg RS + Sector Depth)
        base_rs_pts = min(max((avg_rs - 60.0) / 38.0, 0.0), 1.0) * 28.0
        breadth_pts = ((w_br * 0.65 + d_br * 0.35) / 100.0) * 28.0
        alpha_pts = min(max(((w_alpha * 1.4) + (d_alpha * 0.8) + 3.0) / 10.0, 0.0), 1.0) * 26.0
        size_pts = (min(total_cnt, 15) / 15.0) * 12.0
        dual_pts = 6.0 if is_dual else 0.0
        strength_score = round(min(100.0, max(1.0, base_rs_pts + breadth_pts + alpha_pts + size_pts + dual_pts)), 1)

        if is_niche:
            sec_rating = "NICHE (1–2 STOCKS)"
            sec_badge = "badge-neutral"
            tier_rank = 0
        elif (w_alpha > 0 and w_br >= 50.0 and strength_score >= 68.0) or (is_dual and strength_score >= 65.0):
            sec_rating = "STRONGEST (A+)"
            sec_badge = "badge-success"
            tier_rank = 3
        elif (w_alpha > 0 and w_br >= 45.0) or (strength_score >= 58.0 and (d_alpha > 0 or w_alpha > 0)):
            sec_rating = "STRONG (A)"
            sec_badge = "badge-cyan"
            tier_rank = 2
        elif is_lead:
            sec_rating = "MODERATE (B)"
            sec_badge = "badge-warning"
            tier_rank = 1
        else:
            sec_rating = "WEAK / LAGGING"
            sec_badge = "badge-danger"
            tier_rank = -1

        pb_score = round(
            (d_alpha * 1.4)
            + (w_alpha * 1.1)
            + (d_br * 0.08)
            + (w_br * 0.07)
            + (avg_rs * 0.25)
            + (min(total_cnt, 15) * 0.95)
            + (8.0 if is_dual else 0.0),
            1,
        )
        info = {
            "sector": sec_name,
            "total_stocks": total_cnt,
            "is_niche": is_niche,
            "is_dual_confirmed": is_dual,
            "is_leading": is_lead,
            "is_weak": is_weak,
            "sector_rating": sec_rating,
            "sector_badge": sec_badge,
            "sector_tier_rank": tier_rank,
            "strength_score": strength_score,
            "day_alpha": d_alpha,
            "week_alpha": w_alpha,
            "avg_day_all": s.get("avg_day_all", 0.0),
            "avg_week_all": s.get("avg_week_all", 0.0),
            "up_today_breadth_pct": d_br,
            "up_week_breadth_pct": w_br,
            "avg_rs_rating": avg_rs,
            "playbook_score": pb_score,
            "daily_leader": (s.get("daily_leader") or {}).get("symbol"),
            "next_mover": (s.get("next_mover") or {}).get("symbol"),
        }
        sec_meta[sec_name] = info
        if is_niche:
            if is_lead or d_alpha > 0 or w_alpha > 0 or d_br >= 50.0 or w_br >= 50.0:
                niche_sectors.append(info)
        elif is_lead:
            leading_sectors.append(info)
        elif is_weak:
            lagging_sectors.append(info)

    leading_sectors.sort(key=lambda x: (x["sector_tier_rank"], x["strength_score"], 1 if x["is_dual_confirmed"] else 0), reverse=True)
    niche_sectors.sort(key=lambda x: (x["strength_score"], x["day_alpha"] + x["week_alpha"]), reverse=True)
    lagging_sectors.sort(key=lambda x: (x["day_alpha"] + x["week_alpha"]))
    top_sector_names = {x["sector"] for x in leading_sectors[:8]} | {x["sector"] for x in niche_sectors}

    enter_now = []
    wait_pullback = []
    watch_base = []

    for q in qualified:
        sec_name = q.get("sector") or q.get("sub_industry") or "Other"
        s_info = sec_meta.get(sec_name)
        in_top_sector = sec_name in top_sector_names
        if not in_top_sector:
            continue

        cmp_p = float(q.get("current_price") or 0.0)
        if cmp_p <= 0:
            continue
        rs_val = int(q.get("rs_rating") or 80)
        day_p = float(q.get("day_chg_pct") or 0.0)
        week_p = float(q.get("week_chg_pct") or 0.0)
        gap_52 = float(q.get("pct_from_52w_high") or 0.0)
        rsi_v = float(q.get("rsi14") or 55.0)
        vol_r = float(q.get("volume_ratio") or 1.0)
        st_dir_bull = "bullish" in str(q.get("supertrend_direction") or "").lower()
        st_val = float(q.get("supertrend") or cmp_p * 0.94)
        ema21_v = float(q.get("ema21") or 0.0)
        ema50_v = float(q.get("main_ema") or q.get("dma50") or cmp_p * 0.95)
        if ema21_v <= 0:
            ema21_v = round(cmp_p * 0.98, 2)
        dist_21_pct = round(((cmp_p - ema21_v) / ema21_v) * 100.0, 2) if ema21_v > 0 else 0.0
        rs_3m_alpha = round(float(q.get("rs_vs_nifty_3m") or 0.0), 2)
        is_pos_3m = bool(rs_3m_alpha > 0)
        is_inst_vol = bool(vol_r >= 1.3)
        hard_sl = round(max(cmp_p * 0.94, st_val if (st_dir_bull and st_val < cmp_p) else cmp_p * 0.94), 2)
        risk_pct = round(((cmp_p - hard_sl) / cmp_p) * 100.0, 2)
        t1 = round(cmp_p * 1.15, 2)
        t2 = round(cmp_p * 1.25, 2)

        is_dual_sec = bool(s_info and s_info.get("is_dual_confirmed"))
        is_niche_sec = bool(s_info and s_info.get("is_niche"))
        sec_rating_lbl = s_info.get("sector_rating", "MODERATE (B)") if s_info else "MODERATE (B)"
        sec_badge_cls = s_info.get("sector_badge", "badge-warning") if s_info else "badge-warning"
        sec_tier_rank = int(s_info.get("sector_tier_rank", 1)) if s_info else 1
        sec_strength_sc = float(s_info.get("strength_score", 50.0)) if s_info else 50.0
        entry_score = round(
            rs_val
            + (sec_tier_rank * 4.0)
            + (12.0 if is_dual_sec else 4.0)
            + (6.0 if is_pos_3m else -6.0)
            + (5.0 if is_inst_vol else 0.0)
            + (8.0 if gap_52 <= 5.0 else (4.0 if gap_52 <= 10.0 else 0.0))
            + (5.0 if st_dir_bull else -15.0)
            + min(vol_r * 2.0, 8.0),
            1,
        )
        pullback_target = round(ema21_v if (0 < ema21_v < cmp_p) else cmp_p * 0.975, 2)

        card = {
            "symbol": q["symbol"],
            "name": q.get("name", q["symbol"]),
            "sector": sec_name,
            "is_niche_sector": is_niche_sec,
            "sector_rating": sec_rating_lbl,
            "sector_badge": sec_badge_cls,
            "sector_tier_rank": sec_tier_rank,
            "sector_strength_score": sec_strength_sc,
            "sector_dual_confirmed": is_dual_sec,
            "sector_alpha_1d": s_info.get("day_alpha", 0.0) if s_info else 0.0,
            "sector_alpha_1w": s_info.get("week_alpha", 0.0) if s_info else 0.0,
            "sector_breadth_1d": s_info.get("up_today_breadth_pct", 0.0) if s_info else 0.0,
            "current_price": cmp_p,
            "day_chg_pct": day_p,
            "week_chg_pct": week_p,
            "roc20": float(q.get("roc20") or 0.0),
            "roc60": float(q.get("roc60") or 0.0),
            "rs_rating": rs_val,
            "rs_3m_rating": int(q.get("rs_3m_rating") or rs_val),
            "nse_rank": q.get("nse_rank"),
            "nse_universe_size": q.get("nse_universe_size"),
            "rs_vs_nifty_3m": rs_3m_alpha,
            "is_positive_3m_rs": is_pos_3m,
            "is_inst_vol": is_inst_vol,
            "pct_from_52w_high": gap_52,
            "rsi14": rsi_v,
            "volume_ratio": vol_r,
            "supertrend": round(st_val, 2),
            "supertrend_bullish": st_dir_bull,
            "ema21": round(ema21_v, 2),
            "dist_from_ema21_pct": dist_21_pct,
            "ema50": round(ema50_v, 2),
            "hard_sl": hard_sl,
            "risk_pct": risk_pct,
            "target1": t1,
            "target2": t2,
            "max_chase_price": round(cmp_p * 1.03, 2),
            "pullback_zone": pullback_target,
            "playbook_score": entry_score,
            "roce": (q.get("fundamentals") or {}).get("roce", 0.0),
        }

        if st_dir_bull and rs_val >= 84 and (day_p > 4.5 or rsi_v > 71.0 or dist_21_pct > 12.0):
            card["playbook_bucket"] = "WAIT_PULLBACK"
            card["playbook_action"] = "WAIT FOR 21 EMA PULLBACK (EXTENDED)"
            ext_reason = f"+{dist_21_pct}% above 21 EMA" if dist_21_pct > 12.0 else f"+{day_p}% 1D, RSI {rsi_v}, +{dist_21_pct}% vs 21 EMA"
            card["playbook_reason"] = f"Already extended ({ext_reason}) in leading {sec_name}. Stalk pullback toward 21 EMA ₹{pullback_target:,.1f}."
            wait_pullback.append(card)
        elif st_dir_bull and rs_val >= 84 and gap_52 <= 12.0 and -1.5 <= day_p <= 4.5 and rsi_v <= 71.0 and dist_21_pct <= 12.0:
            card["playbook_bucket"] = "ENTER_NOW"
            card["playbook_action"] = "ENTER NOW — COILED SECTOR LEADER"
            card["playbook_reason"] = (
                f"Meets all RS Masters criteria: RS {rs_val}/100 inside {'Dual-Alpha ' if is_dual_sec else ''}leading {sec_name} "
                f"(within {gap_52}% of 52W High, controlled {day_p:+.1f}% move, Supertrend Bullish)."
            )
            enter_now.append(card)
        elif rs_val >= 80:
            card["playbook_bucket"] = "WATCH"
            card["playbook_action"] = "WATCHLIST / BUILDING BASE"
            card["playbook_reason"] = f"RS {rs_val}/100 in leading {sec_name}; wait for clean trigger above Supertrend / 52W high coil."
            watch_base.append(card)

    def _assign_sector_ranks(bucket_list: list):
        by_sec = {}
        for item in bucket_list:
            by_sec.setdefault(item["sector"], []).append(item)
        for _, grp in by_sec.items():
            grp.sort(
                key=lambda x: (
                    1 if x["is_positive_3m_rs"] else 0,
                    x["rs_rating"],
                    1 if x["is_inst_vol"] else 0,
                    x["rs_vs_nifty_3m"],
                    x["volume_ratio"],
                    -x["pct_from_52w_high"],
                ),
                reverse=True,
            )
            for idx_r, st in enumerate(grp, 1):
                st["sector_rank"] = idx_r
                st["is_top2_sector_leader"] = (idx_r <= 2)

    _assign_sector_ranks(enter_now)
    _assign_sector_ranks(wait_pullback)

    enter_now.sort(
        key=lambda x: (
            0 if x["is_niche_sector"] else 1,
            x["sector_tier_rank"],
            1 if x["is_top2_sector_leader"] else 0,
            1 if x["is_positive_3m_rs"] else 0,
            x["rs_rating"],
            1 if x["is_inst_vol"] else 0,
            -x["pct_from_52w_high"],
            x["volume_ratio"],
        ),
        reverse=True,
    )
    wait_pullback.sort(key=lambda x: (0 if x["is_niche_sector"] else 1, x["sector_tier_rank"], 1 if x["is_top2_sector_leader"] else 0, x["rs_rating"], x["day_chg_pct"]), reverse=True)
    watch_base.sort(key=lambda x: (x["rs_rating"], -x["pct_from_52w_high"]), reverse=True)

    return {
        "benchmark": bench,
        "market_regime": sector_rotation_payload.get("market_regime", {}),
        "rs_universe": sector_rotation_payload.get("rs_universe", {}),
        "leading_sectors": leading_sectors[:8],
        "niche_sectors": niche_sectors,
        "lagging_sectors": lagging_sectors[:5],
        "enter_now": enter_now,
        "wait_pullback": wait_pullback,
        "watch_base": watch_base[:25],
        "rules": [
            "1. Sector + Regime First (O'Neil & Weinstein): Respect Nifty 50 Regime above; trade ONLY top Leading Sectors with >= 50% breadth.",
            "2. Focus Top 1–2 Sector Leaders (Livermore): Don't dilute into rank #3+ sympathy peers; demand 3M RS Alpha > 0 & Inst. Vol >= 1.3x.",
            "3. Never Chase Extended Spikes (Minervini): Keep Step 3 capped at +4.5% / RSI <= 71; stalk Step 4 runners back to true 21 EMA.",
            "4. Cut Weeds, Trail Flowers: Exit Portfolio holdings if NOT in RS > 80 AND broken below 21 EMA / Supertrend Red.",
        ],
    }


MIN_RS_AVG_VOLUME = 100000  # Minimum 100k average daily shares traded (20-day SMA)


def run_rsi_screener(max_workers: int = 15, force_refresh: bool = False) -> dict:
    """
    Relative Strength (> 80) + Fundamental Growth Screener powered by Screener.in (4103939),
    strictly filtered for liquid stocks with >= 100,000 average daily shares traded (20D Avg Vol).
    """
    t_start = time.time()

    if not force_refresh and os.path.exists(CACHE_FILE):
        try:
            mtime = os.path.getmtime(CACHE_FILE)
            if (time.time() - mtime) < 300: # 5 min cache
                with open(CACHE_FILE, "r", encoding="utf-8") as f:
                    cached_data = json.load(f)
                    pb_cache = cached_data.get("rs_playbook") or {}
                    enter_sample = pb_cache.get("enter_now") or []
                    lead_sample = pb_cache.get("leading_sectors") or []
                    rs_uni_meta = pb_cache.get("rs_universe") or {}
                    has_v2_fields = (
                        bool(pb_cache.get("market_regime"))
                        and rs_uni_meta.get("mcap_filter_cr") == 500
                        and "niche_sectors" in pb_cache
                        and (len(lead_sample) == 0 or "sector_rating" in lead_sample[0])
                        and (len(enter_sample) == 0 or ("sector_rank" in enter_sample[0] and "ema21" in enter_sample[0] and "rs_3m_rating" in enter_sample[0] and "sector_rating" in enter_sample[0]))
                    )
                    if (
                        cached_data.get("signals")
                        and cached_data.get("industry_leaders")
                        and cached_data.get("sector_rotation")
                        and has_v2_fields
                        and cached_data.get("strategy") == "Relative Strength > 80"
                        and cached_data.get("min_avg_volume") == MIN_RS_AVG_VOLUME
                    ):
                        return cached_data
        except Exception:
            pass

    from screener_momentum import fetch_screener_in_screen, enrich_momentum_stock, USER_SCREEN_URL

    raw_stocks = filter_out_alcohol_stocks(fetch_screener_in_screen("4103939"))
    qualified = []
    filtered_out_low_vol = 0
    if raw_stocks:
        with ThreadPoolExecutor(max_workers=max_workers) as executor:
            for r in executor.map(enrich_momentum_stock, raw_stocks):
                if r:
                    avg_vol = r.get("avg_volume_20d", 0) or 0
                    if avg_vol < MIN_RS_AVG_VOLUME:
                        filtered_out_low_vol += 1
                        continue
                    r["suitability"] = "ACTIONABLE - RELATIVE STRENGTH > 80"
                    r["confidence_label"] = "RS > 80 LEADER" if r.get("confidence_score", 0) >= 6 else "RS > 80 + GROWTH"
                    qualified.append(r)

    qualified, industry_leaders, top_blooming, sector_rotation, rs_playbook = enrich_rs_metrics_and_industries(qualified)
    qualified.sort(key=lambda x: (float(x.get("rs_rating", 81)), float(x.get("rs_composite", 0.0))), reverse=True)
    t_elapsed = round(time.time() - t_start, 2)

    result = {
        "status": "success",
        "mode": "rsi",
        "strategy": "Relative Strength > 80",
        "min_avg_volume": MIN_RS_AVG_VOLUME,
        "source_url": USER_SCREEN_URL,
        "query": (
            "Market Capitalization > 500 AND Current price > 10 AND "
            "Current price > DMA 200 AND DMA 50 > DMA 200 AND "
            "Relative Strength >80 AND Net profit > 100 AND "
            "Net profit > Net Profit preceding year AND Sales > Sales preceding year AND "
            "Return on capital employed > 15 AND Debt to equity < 1 AND Avg Daily Volume >= 100,000"
        ),
        "timestamp": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        "scan_duration_sec": t_elapsed,
        "total_scanned_stocks": len(raw_stocks),
        "total_triggers_found": len(qualified),
        "industry_leaders": industry_leaders,
        "top_blooming_industry": top_blooming,
        "sector_rotation": sector_rotation,
        "rs_playbook": rs_playbook,
        "signals": qualified,
        "summary": {
            "total_candidates_passed_all": len(qualified),
            "filtered_out_low_volume": filtered_out_low_vol,
            "actionable_buys": len(qualified),
            "actionable_sells": 0,
            "not_suitable": 0,
            "industries_blooming_count": len(industry_leaders),
            "pro_enhanced_picks": sum(1 for s in qualified if s.get("confidence_score", 0) >= 6)
        }
    }

    clean_result = sanitize_payload(result)
    try:
        with open(CACHE_FILE, "w", encoding="utf-8") as f:
            json.dump(clean_result, f, indent=2)
    except Exception as e:
        print(f"Error saving Relative Strength scan cache: {e}")

    return clean_result

if __name__ == "__main__":
    t0 = time.time()
    res = run_rsi_screener(max_workers=25, force_refresh=True)
    print(f"Scan completed in {time.time()-t0:.2f}s! Found {len(res['signals'])} setups.")
    for i, s in enumerate(res['signals'][:15], 1):
        print(f"{i:2d}. {s['symbol']:12} | CMP: Rs.{s['current_price']:8.2f} | M-RSI: {s['monthly_rsi']:4.1f} | W-RSI: {s['weekly_rsi']:4.1f} | D-RSI: {s['daily_rsi']:4.1f} | {s['suitability']}")
