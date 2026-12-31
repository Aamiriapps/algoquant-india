"""
Screener.in Momentum & Growth Strategy Engine
=============================================
Fetches live screen results directly from user's Screener.in URL:
https://www.screener.in/screens/4103939/momentum-stocks-by-mohammed-s-ali/

Query Criteria:
- Market Capitalization > 500 Cr
- Current price > 10
- Current price > DMA 200
- DMA 50 > DMA 200
- Relative Strength > 80
- Net profit > 100 Cr
- Net profit > Net Profit preceding year (YoY Profit Growth)
- Sales > Sales preceding year (YoY Sales Growth)
- Return on capital employed (ROCE) > 15%
- Debt to equity < 1.0
- Volume > 10,000

Returns the complete uncapped list (all qualified stocks from the screen, sorted by RSI high to low)
with full swing trading parameters identical to Daily Swing Strategy:
- Supertrend (10, 3)
- Stop Loss (Supertrend SL and 5% Rule SL indicator)
- Targets (T1: 1:1.5, T2: 1:2.5, T3: 1:4)
- Position sizing metrics
- Diagnostic analysis & Action Plan
- Fundamental metrics strip (Market Cap, ROCE %, Net Profit Growth, Sales Growth, D/E)
"""

import os
import re
import json
import time
import html
import urllib.request
from datetime import datetime
from concurrent.futures import ThreadPoolExecutor
import numpy as np
import pandas as pd
from algo_engine import fetch_stock_data, compute_dan_zanger_sl
from stock_filters import filter_out_alcohol_stocks, is_alcohol_stock

CACHE_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "cache")
os.makedirs(CACHE_DIR, exist_ok=True)
CACHE_FILE = os.path.join(CACHE_DIR, "scan_momentum.json")
RAW_SCREENER_CACHE = os.path.join(CACHE_DIR, "screener_4103939_raw.json")

USER_SCREEN_URL = "https://www.screener.in/screens/4103939/momentum-stocks-by-mohammed-s-ali/"

def safe_num(val, default=0.0, ndigits=2):
    """Safely converts any indicator value or numpy float into a clean, JSON-serializable float without NaN or Inf."""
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

def sanitize_dict_for_json(data):
    """Recursively replaces any NaN or Inf floats with safe defaults to guarantee strict browser JSON compatibility."""
    if isinstance(data, dict):
        return {k: sanitize_dict_for_json(v) for k, v in data.items()}
    elif isinstance(data, list):
        return [sanitize_dict_for_json(v) for v in data]
    elif isinstance(data, float):
        if np.isnan(data) or np.isinf(data):
            return 0.0
        return data
    return data

def fetch_screener_in_screen(screen_id: str = "4103939", max_pages: int = 10) -> list:
    """
    Fetches all matching stocks across all paginated pages from screener.in.
    Extracts live CMP, P/E, Market Cap, Qtr Net Profit, Profit Var %, Qtr Sales, Sales Var %, ROCE %, 200 DMA, and RSI.
    """
    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"
    }
    
    stocks = []
    seen_symbols = set()
    page = 1
    
    while page <= max_pages:
        url = f"https://www.screener.in/screens/{screen_id}/momentum-stocks-by-mohammed-s-ali/?page={page}"
        req = urllib.request.Request(url, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=12) as resp:
                content = resp.read().decode("utf-8", errors="replace")
        except Exception as e:
            print(f"[SCREENER.IN] Error fetching page {page}: {e}")
            break

        rows = re.findall(r'<tr[^>]*>(.*?)</tr>', content, re.DOTALL)
        page_added = 0
        
        for r in rows:
            cols = [re.sub(r'<[^>]+>', '', c).strip() for c in re.findall(r'<td[^>]*>(.*?)</td>', r, re.DOTALL)]
            if len(cols) >= 13:
                # Column 0: S.No., 1: Company, 2: CMP, 3: P/E, 4: Mar Cap, 5: Div Yld, 6: NP Qtr, 7: Qtr Profit Var, 8: Sales Qtr, 9: Qtr Sales Var, 10: ROCE, 11: 200 DMA, 12: RSI
                links = re.findall(r'/company/([A-Za-z0-9_-]+)/', r)
                sym = links[0] if links else cols[1].strip()
                sym = sym.upper()
                
                if sym in seen_symbols:
                    continue
                seen_symbols.add(sym)
                page_added += 1

                def to_f(val):
                    if not val:
                        return None
                    try:
                        return float(val.replace(',', '').replace('%', '').strip())
                    except Exception:
                        return None

                cleaned_name = html.unescape(cols[1]).strip()
                if is_alcohol_stock(sym, name=cleaned_name):
                    continue

                stocks.append({
                    "sno": cols[0].rstrip('.'),
                    "symbol": sym,
                    "screener_slug": sym,
                    "name": cleaned_name,
                    "cmp": to_f(cols[2]) or 0.0,
                    "pe": to_f(cols[3]),
                    "mcap": to_f(cols[4]) or 0.0,
                    "div_yield": to_f(cols[5]),
                    "np_qtr": to_f(cols[6]) or 0.0,
                    "profit_var_pct": to_f(cols[7]) or 0.0,
                    "sales_qtr": to_f(cols[8]) or 0.0,
                    "sales_var_pct": to_f(cols[9]) or 0.0,
                    "roce": to_f(cols[10]) or 0.0,
                    "dma200": to_f(cols[11]) or 0.0,
                    "rsi": to_f(cols[12]) or 65.0,
                })

        if page_added == 0:
            break
        page += 1

    if stocks:
        # Cache raw data to disk
        try:
            with open(RAW_SCREENER_CACHE, "w", encoding="utf-8") as f:
                json.dump(stocks, f, indent=2)
        except Exception:
            pass
        return stocks

    # Fallback to cached raw screen if screener.in was temporarily unreachable
    if os.path.exists(RAW_SCREENER_CACHE):
        try:
            with open(RAW_SCREENER_CACHE, "r", encoding="utf-8") as f:
                cached = json.load(f)
                if cached and len(cached) > 0:
                    print(f"[SCREENER.IN] Loaded {len(cached)} stocks from raw disk cache fallback.")
                    return cached
        except Exception:
            pass

    return []

def enrich_momentum_stock(stock: dict) -> dict:
    """
    Enriches a Screener.in stock with full Daily Swing Strategy parameters:
    - Supertrend (10, 3)
    - Supertrend SL & 5% Rule SL
    - Targets 1-3 (1.5R, 2.5R, 4R)
    - Golden cross / DMA status
    - Algo Diagnosis and Action Plan
    """
    sym = stock["symbol"]
    name = stock["name"]
    if is_alcohol_stock(sym, name=name):
        return None
    
    # Map BSE-only numeric tickers to recognized symbols for live Yahoo candles and interactive charts
    if sym == "512399":
        sym = "SERA"
        name = "Sera Investments & Finance (BSE: 512399)"
    elif sym == "515008":
        sym = "MODINSU"
        name = "Modern Insulators Ltd (BSE: 515008)"
    elif sym == "544224":
        sym = "AFCOM"
        name = "Afcom Holdings Ltd (BSE: 544224)"
        
    screener_cmp = float(stock.get("cmp", 0.0))
    screener_dma200 = float(stock.get("dma200", 0.0))
    screener_rsi = float(stock.get("rsi", 65.0))
    
    # Try fetching OHLCV from Yahoo Finance
    df = None
    try:
        df = fetch_stock_data(sym, range_str="1y", interval="1d")
    except Exception:
        pass

    if df is not None and len(df) >= 20:
        latest_close = safe_num(df['close'].iloc[-1], screener_cmp, 2)
        last_dt = df['date'].iloc[-1] if 'date' in df.columns else None
        latest_date_str = last_dt.strftime("%Y-%m-%d") if hasattr(last_dt, 'strftime') else datetime.now().strftime("%Y-%m-%d")
        # If OHLCV disk fallback is from a prior day while Screener.in scraped a fresher CMP today, prefer screener_cmp
        is_ohlcv_stale = hasattr(last_dt, 'date') and (last_dt.date() < datetime.now().date()) and (datetime.now().weekday() < 5) and (datetime.now().hour >= 9)
        if is_ohlcv_stale and screener_cmp > 0:
            curr_close = screener_cmp
        else:
            curr_close = latest_close if latest_close > 0 else screener_cmp
        
        # 21 EMA, 50 DMA and 200 DMA
        ema21 = safe_num(df['close'].ewm(span=21, adjust=False).mean().iloc[-1], curr_close * 0.98, 2)
        dma50 = safe_num(df['close'].tail(50).mean() if len(df) >= 50 else df['close'].mean(), curr_close * 0.96, 2)
        dma200 = safe_num(df['close'].tail(200).mean() if len(df) >= 200 else (screener_dma200 or curr_close * 0.85), curr_close * 0.85, 2)
        
        # Supertrend
        curr_st = safe_num(df['supertrend'].iloc[-1] if 'supertrend' in df.columns else (curr_close * 0.94), curr_close * 0.94, 2)
        curr_st_dir = int(df['st_dir'].iloc[-1]) if ('st_dir' in df.columns and not pd.isna(df['st_dir'].iloc[-1])) else 1
        
        # ATR & RSI
        curr_atr = safe_num(df['atr'].iloc[-1] if 'atr' in df.columns else (curr_close * 0.02), curr_close * 0.02, 2)
        curr_rsi = screener_rsi if screener_rsi > 0 else safe_num(df['rsi14'].iloc[-1] if 'rsi14' in df.columns else 65.0, 65.0, 1)
        
        # Daily (1D) & Weekly (5-session) % moves
        if is_ohlcv_stale and screener_cmp > 0:
            prev_close = safe_num(df['close'].iloc[-1], curr_close, 2)
            week_base_close = safe_num(df['close'].iloc[-5] if len(df) >= 5 else df['close'].iloc[0], curr_close, 2)
        else:
            prev_close = safe_num(df['close'].iloc[-2] if len(df) >= 2 else curr_close, curr_close, 2)
            week_base_close = safe_num(df['close'].iloc[-6] if len(df) >= 6 else df['close'].iloc[0], curr_close, 2)
        day_chg_pct = round(((curr_close / prev_close) - 1.0) * 100.0, 2) if prev_close > 0 else 0.0
        week_chg_pct = round(((curr_close / week_base_close) - 1.0) * 100.0, 2) if week_base_close > 0 else 0.0

        # Volume & Momentum indicators
        curr_vol = safe_num(df["volume"].iloc[-1], 10000.0, 0)
        avg_vol20 = safe_num(df["vol_sma20"].iloc[-1] if "vol_sma20" in df.columns else df["volume"].tail(20).mean(), 10000.0, 0)
        vol_ratio = safe_num((curr_vol / avg_vol20) if avg_vol20 > 0 else 1.0, 1.0, 2)
        
        curr_adx = safe_num(df["adx14"].iloc[-1] if "adx14" in df.columns else 25.0, 25.0, 1)
        curr_macd_h = safe_num(df["macd_hist"].iloc[-1] if "macd_hist" in df.columns else 0.5, 0.5, 3)
        curr_roc20 = safe_num(df["roc20"].iloc[-1] if "roc20" in df.columns else 5.0, 5.0, 2)
        curr_roc60 = safe_num(df["roc60"].iloc[-1] if "roc60" in df.columns else 15.0, 15.0, 2)
        curr_roc126 = safe_num(((curr_close / float(df["close"].iloc[-126])) - 1.0) * 100.0 if len(df) >= 126 else curr_roc60 * 1.4, curr_roc60 * 1.4, 2)
        curr_roc250 = safe_num(((curr_close / float(df["close"].iloc[0])) - 1.0) * 100.0 if len(df) >= 200 else curr_roc126 * 1.5, curr_roc126 * 1.5, 2)
        rs_composite = round(0.30 * curr_roc20 + 0.35 * curr_roc60 + 0.20 * curr_roc126 + 0.15 * curr_roc250, 2)
        curr_52w_gap = safe_num(df["pct_from_52w_high"].iloc[-1] if "pct_from_52w_high" in df.columns else 0.0, 0.0, 1)
        has_ohlcv = True
    else:
        # Fallback using live Screener.in numbers directly
        curr_close = screener_cmp
        ema21 = round(curr_close * 0.98, 2)
        dma50 = round(curr_close * 0.96, 2)
        dma200 = screener_dma200 if screener_dma200 > 0 else round(curr_close * 0.85, 2)
        curr_st = round(curr_close * 0.94, 2)
        curr_st_dir = 1
        curr_atr = round(curr_close * 0.02, 2)
        curr_rsi = screener_rsi
        vol_ratio = 1.2
        curr_adx = 26.0
        curr_macd_h = 0.5
        curr_roc20 = 6.5
        curr_roc60 = 18.0
        curr_roc126 = 28.0
        curr_roc250 = 40.0
        rs_composite = round(0.30 * curr_roc20 + 0.35 * curr_roc60 + 0.20 * curr_roc126 + 0.15 * curr_roc250, 2)
        curr_52w_gap = 5.0
        curr_vol = 0.0
        avg_vol20 = 0.0
        prev_close = curr_close
        day_chg_pct = 0.0
        week_chg_pct = 0.0
        latest_date_str = datetime.now().strftime("%Y-%m-%d")
        has_ohlcv = False

    # Stop Loss calculation
    # Supertrend Stop Loss
    if curr_st < curr_close and curr_st_dir == 1:
        stop_loss = round(curr_st, 2)
    else:
        stop_loss = round(min(dma50, curr_close * 0.94), 2)

    # 5% Stop Loss Rule & Dan Zanger Stop Loss Thesis (Previous Day's Low)
    sl_5pct = round(curr_close * 0.95, 2)
    dz_sl = compute_dan_zanger_sl(df, entry_date_str=None, allow_today_default=True)
    risk_pct = round(((curr_close - stop_loss) / curr_close) * 100, 2)
    risk_per_share = max(curr_close - stop_loss, curr_close * 0.02)

    # Targets (1:1.5, 1:2.5, 1:4)
    target1 = round(curr_close + (risk_per_share * 1.5), 2)
    target2 = round(curr_close + (risk_per_share * 2.5), 2)
    target3 = round(curr_close + (risk_per_share * 4.0), 2)

    pct_from_50dma = round(((curr_close - dma50) / dma50) * 100, 2) if dma50 > 0 else 0.0
    pct_from_200dma = round(((curr_close - dma200) / dma200) * 100, 2) if dma200 > 0 else 0.0

    # Confidence score calculation (out of 7)
    c_score = 4 # Base for meeting all fundamental + technical criteria in user screen
    if curr_st_dir == 1: c_score += 1
    if 60 <= curr_rsi <= 75: c_score += 1
    if stock.get("roce", 0) >= 25.0: c_score += 1
    c_score = min(c_score, 7)

    confidence_label = "ELITE MOMENTUM LEADER" if c_score >= 6 else "HIGH CONVICTION SWING"
    suitability_verdict = "ACTIONABLE - STRONG MOMENTUM"

    profit_var = stock.get('profit_var_pct')
    profit_var_str = f"+{profit_var:.1f}%" if (profit_var is not None and profit_var > 0) else f"{profit_var}%" if profit_var is not None else "Growing"
    
    sales_var = stock.get('sales_var_pct')
    sales_var_str = f"+{sales_var:.1f}%" if (sales_var is not None and sales_var > 0) else f"{sales_var}%" if sales_var is not None else "Growing"

    reasons = [
        f"Relative Strength > 80 (Screener.in Ranked Leader) | Daily RSI: {curr_rsi:.1f}",
        f"Golden Cross / Above 200 DMA ₹{dma200:.1f} (+{pct_from_200dma:.1f}%) and 50 DMA ₹{dma50:.1f}",
        f"ROCE: {stock.get('roce', 0)}% | Qtr Net Profit: ₹{stock.get('np_qtr', 0):,} Cr ({profit_var_str} YoY)",
        f"Qtr Sales: ₹{stock.get('sales_qtr', 0):,} Cr ({sales_var_str} YoY) | Debt to Equity < 1.0"
    ]

    dz_plan_part = f" | Dan Zanger SL: ₹{dz_sl['sl']:.2f} (Prev Low {dz_sl['prev_date']})" if dz_sl["found"] else ""
    action_plan = (
        f"Initiate buy above ₹{curr_close:.2f} on momentum continuation. "
        f"Trail SL at Supertrend ₹{stop_loss:.2f} (5% SL: ₹{sl_5pct:.2f}{dz_plan_part}). "
        f"Book partial profits at T1 ₹{target1:.2f} and T2 ₹{target2:.2f}."
    )

    return {
        "symbol": sym,
        "screener_slug": stock.get("screener_slug", sym),
        "name": name,
        "sector": "Momentum / Growth",
        "signal_type": "BUY",
        "timeframe": "Daily",
        "trigger_date": latest_date_str,
        "days_ago": 0,
        "trigger_price": round(dma50, 2),
        "current_price": round(curr_close, 2),
        "main_ema": round(dma50, 2),
        "main_ema_name": "50 DMA",
        "ema21": round(ema21, 2),
        "ema200": round(dma200, 2),
        "dma50": round(dma50, 2),
        "dma200": round(dma200, 2),
        "supertrend": round(curr_st, 2),
        "supertrend_direction": "Bullish (Green)" if curr_st_dir == 1 else "Bearish (Red)",
        "atr": round(curr_atr, 2),
        "rsi14": round(curr_rsi, 1),
        "adx14": round(curr_adx, 1),
        "macd_hist": round(curr_macd_h, 3),
        "prev_close": round(prev_close, 2),
        "day_chg_pct": round(day_chg_pct, 2),
        "week_chg_pct": round(week_chg_pct, 2),
        "moved_up_today": bool(day_chg_pct > 0),
        "moved_up_week": bool(week_chg_pct > 0),
        "roc20": round(curr_roc20, 2),
        "roc60": round(curr_roc60, 2),
        "roc126": round(curr_roc126, 2),
        "roc250": round(curr_roc250, 2),
        "rs_composite": rs_composite,
        "pct_from_52w_high": round(curr_52w_gap, 1),
        "volume": int(round(curr_vol)),
        "avg_volume_20d": int(round(avg_vol20)),
        "volume_ratio": round(vol_ratio, 2),
        "pct_from_trigger": pct_from_50dma,
        "pct_from_ema": pct_from_50dma,
        "stop_loss": stop_loss,
        "sl_5pct": sl_5pct,
        "sl_rule_5pct_text": f"As per 5% stop loss rule, suggested SL is ₹{sl_5pct:.2f}",
        "sl_dan_zanger": dz_sl["sl"],
        "sl_dan_zanger_found": dz_sl["found"],
        "sl_dan_zanger_prev_date": dz_sl["prev_date"],
        "sl_dan_zanger_entry_date": dz_sl["entry_date"],
        "sl_dan_zanger_text": dz_sl["text"],
        "risk_pct": risk_pct,
        "target1": target1,
        "target2": target2,
        "target3": target3,
        "reward_risk_ratio": "1:1.5 (T1) / 1:2.5 (T2) / 1:4 (T3)",
        "suitability": suitability_verdict,
        "verdict_badge": "badge-success",
        "is_actionable": True,
        "reasons": reasons,
        "action_plan": action_plan,
        "confidence_score": c_score,
        "confidence_label": confidence_label,
        "confidence_badge": "badge-success",
        "has_ohlcv": has_ohlcv,
        "enhanced_option": {
            "trend_aligned": True,
            "vol_confirmed": bool(vol_ratio >= 1.0),
            "rsi_healthy": bool(60 <= curr_rsi <= 80),
            "adx_trending": bool(curr_adx >= 25),
            "macd_bullish": bool(curr_macd_h > 0),
            "momentum_ok": True,
            "near_highs": bool(curr_52w_gap <= 15),
            "pro_score": f"{c_score}/7",
            "pro_status": confidence_label
        },
        "fundamentals": {
            "mcap": stock.get("mcap", 0.0),
            "np": stock.get("np_qtr", 0.0),
            "np_growth_pct": stock.get("profit_var_pct", 0.0),
            "sales": stock.get("sales_qtr", 0.0),
            "sales_growth_pct": stock.get("sales_var_pct", 0.0),
            "roce": stock.get("roce", 0.0),
            "pe": stock.get("pe"),
            "div_yield": stock.get("div_yield"),
            "debt_to_equity": "< 1.0"
        }
    }

def run_momentum_screener(top_n: int = None, max_workers: int = 15, force_refresh: bool = False) -> dict:
    """
    Scans the exact user screen from screener.in (4103939) and returns the entire qualified list.
    Default sort order: RSI high to low.
    """
    t_start = time.time()
    
    # Check cache if not forcing refresh
    if not force_refresh and os.path.exists(CACHE_FILE):
        try:
            mtime = os.path.getmtime(CACHE_FILE)
            if (time.time() - mtime) < 300: # 5 min cache
                with open(CACHE_FILE, "r", encoding="utf-8") as f:
                    cached_data = json.load(f)
                    if cached_data.get("signals") and len(cached_data["signals"]) > 0:
                        return cached_data
        except Exception:
            pass

    # 1. Fetch raw screen results from Screener.in (excluding alcohol stocks)
    raw_stocks = filter_out_alcohol_stocks(fetch_screener_in_screen("4103939"))
    if not raw_stocks:
        print("[SCREENER.IN] Warning: No stocks fetched from screener.in screen.")
    
    # 2. Enrich stocks with full swing trading indicators in parallel
    qualified = []
    with ThreadPoolExecutor(max_workers=max_workers) as executor:
        results = executor.map(enrich_momentum_stock, raw_stocks)
        for r in results:
            if r:
                qualified.append(r)
                
    # 3. Enrich RS Rating, vs Nifty Alpha, and Verified Industries
    try:
        from screener_rsi import enrich_rs_metrics_and_industries
        qualified, _, _, _ = enrich_rs_metrics_and_industries(qualified)
    except Exception:
        pass
    qualified = filter_out_alcohol_stocks(qualified)

    # 4. Default sort order is based on RS Rating & RSI high to low
    qualified.sort(key=lambda x: (float(x.get("rs_rating", 0.0)), float(x.get("rsi14", 0.0))), reverse=True)

    # Show entire list (uncapped unless explicit positive top_n requested)
    output_signals = qualified[:top_n] if (top_n is not None and top_n > 0) else qualified
    
    t_elapsed = round(time.time() - t_start, 2)
    
    result = {
        "status": "success",
        "mode": "momentum",
        "source_url": USER_SCREEN_URL,
        "query": (
            "Market Capitalization > 500 AND Current price > 10 AND "
            "Current price > DMA 200 AND DMA 50 > DMA 200 AND "
            "Relative Strength >80 AND Net profit > 100 AND "
            "Net profit > Net Profit preceding year AND Sales > Sales preceding year AND "
            "Return on capital employed > 15 AND Debt to equity < 1 AND Volume > 10000"
        ),
        "timestamp": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        "scan_duration_sec": t_elapsed,
        "total_scanned_stocks": len(raw_stocks),
        "total_triggers_found": len(output_signals),
        "signals": output_signals,
        "summary": {
            "total_candidates_passed_all": len(qualified),
            "top_listed": len(output_signals),
            "actionable_buys": len(output_signals),
            "actionable_sells": 0,
            "not_suitable": 0,
            "pro_enhanced_picks": sum(1 for s in output_signals if s.get("confidence_score", 0) >= 6)
        }
    }
    
    # Sanitize any residual NaN / Inf values for strict browser JSON compatibility
    result = sanitize_dict_for_json(result)

    # Save to disk cache
    try:
        with open(CACHE_FILE, "w", encoding="utf-8") as f:
            json.dump(result, f, indent=2, allow_nan=False)
    except Exception as e:
        print(f"Error saving momentum scan cache: {e}")
        
    return result

if __name__ == "__main__":
    res = run_momentum_screener(top_n=None, force_refresh=True)
    print(f"Total Qualified Signals Returned from Screener.in: {len(res['signals'])}")
    for i, s in enumerate(res['signals'], 1):
        fund = s["fundamentals"]
        print(f"{i:2d}. {s['symbol']:12} | CMP: ₹{s['current_price']:8.2f} | 50 DMA: ₹{s['dma50']:8.2f} | 200 DMA: ₹{s['dma200']:8.2f} | RSI: {s['rsi14']:4.1f} | ROCE: {fund['roce']}% | Qtr NP: ₹{fund['np']:,} Cr ({fund['np_growth_pct']}%)")
