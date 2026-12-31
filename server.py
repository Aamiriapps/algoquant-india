import os
import sys
import json
import csv
import io
import math
import time
import traceback
import threading
from datetime import datetime, timezone, timedelta, time as d_time
import numpy as np
from flask import Flask, jsonify, request, send_from_directory, Response
from flask_cors import CORS
from algo_engine import run_full_scan, get_chart_data, LIQUID_UNIVERSE
from stock_filters import filter_out_alcohol_stocks
try:
    from dynamic_universe import get_active_universe, refresh_dynamic_momentum_universe, load_cached_universe
except ImportError:
    get_active_universe = None
    refresh_dynamic_momentum_universe = None
    load_cached_universe = None

from portfolio_manager import (
    analyze_entire_portfolio,
    analyze_single_stock,
    add_portfolio_item,
    update_portfolio_item,
    delete_portfolio_item,
    close_trade_and_log,
    get_all_portfolios_meta,
    create_new_portfolio,
    update_portfolio_meta,
    delete_user_portfolio,
    switch_active_portfolio,
    load_portfolio_data,
    get_portfolio_by_id
)

try:
    from screener_momentum import run_momentum_screener
except ImportError:
    run_momentum_screener = None

try:
    from screener_rsi import run_rsi_screener, toggle_flag_rsi_trade, load_flagged_trades
except ImportError:
    run_rsi_screener = None
    toggle_flag_rsi_trade = None
    load_flagged_trades = None

try:
    from screener_zanger import run_zanger_screener
except ImportError:
    run_zanger_screener = None

try:
    from screener_vivek import run_vivek_screener
except ImportError:
    run_vivek_screener = None

if sys.platform == "win32":
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

app = Flask(__name__, static_folder="static", static_url_path="")
app.config['SEND_FILE_MAX_AGE_DEFAULT'] = 0
CORS(app)

@app.after_request
def add_header(response):
    response.headers['Cache-Control'] = 'no-cache, no-store, must-revalidate, max-age=0'
    response.headers['Pragma'] = 'no-cache'
    response.headers['Expires'] = '0'
    return response

# Persistent Disk Cache for Instant Startup
CACHE_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "cache")
os.makedirs(CACHE_DIR, exist_ok=True)

def load_disk_cache(mode: str):
    file_path = os.path.join(CACHE_DIR, f"scan_{mode}.json")
    if os.path.exists(file_path):
        try:
            with open(file_path, "r", encoding="utf-8") as f:
                data = json.load(f)
                if isinstance(data, dict) and isinstance(data.get("signals"), list):
                    data["signals"] = filter_out_alcohol_stocks(data["signals"])
                    data["total_triggers_found"] = len(data["signals"])
                return data
        except Exception as e:
            print(f"Error loading {mode} cache from disk: {e}")
    return None

def sanitize_payload(obj):
    """Recursively purges any NaN/Inf floats and numpy scalars for strict browser JSON."""
    if isinstance(obj, (np.floating, float)):
        val = float(obj)
        if math.isnan(val) or math.isinf(val):
            return 0.0
        return val
    elif isinstance(obj, np.integer):
        return int(obj)
    elif isinstance(obj, np.bool_):
        return bool(obj)
    elif isinstance(obj, dict):
        return {k: sanitize_payload(v) for k, v in obj.items()}
    elif isinstance(obj, list):
        return [sanitize_payload(v) for v in obj]
    return obj

def save_disk_cache(mode: str, data: dict):
    if not data:
        return
    file_path = os.path.join(CACHE_DIR, f"scan_{mode}.json")
    try:
        clean_data = sanitize_payload(data)
        with open(file_path, "w", encoding="utf-8") as f:
            json.dump(clean_data, f, indent=2)
    except Exception as e:
        print(f"Error saving {mode} cache to disk: {e}")

# Multi-Strategy Cache: Daily Swing, Intraday Momentum, Screener.in Momentum, and RSI 60-60-50
SCAN_CACHE = {
    "daily": {
        "data": load_disk_cache("daily"),
        "last_scanned": None,
        "is_scanning": False
    },
    "intraday": {
        "data": load_disk_cache("intraday"),
        "last_scanned": None,
        "is_scanning": False
    },
    "momentum": {
        "data": load_disk_cache("momentum"),
        "last_scanned": None,
        "is_scanning": False
    },
    "rsi": {
        "data": load_disk_cache("rsi"),
        "last_scanned": None,
        "is_scanning": False
    },
    "zanger": {
        "data": load_disk_cache("zanger"),
        "last_scanned": None,
        "is_scanning": False
    },
    "vivek": {
        "data": load_disk_cache("vivek"),
        "last_scanned": None,
        "is_scanning": False
    }
}

def is_nse_market_open() -> bool:
    """Returns True during NSE regular market hours (Mon-Fri 09:15 - 15:30 IST)."""
    now_utc = datetime.now(timezone.utc)
    ist = now_utc + timedelta(hours=5, minutes=30)
    return (ist.weekday() < 5) and (d_time(9, 15) <= ist.time() <= d_time(15, 30))

def background_cache_worker(mode: str):
    """Refreshes cache in background thread without blocking web server."""
    global SCAN_CACHE
    if SCAN_CACHE[mode]["is_scanning"]:
        return
    SCAN_CACHE[mode]["is_scanning"] = True
    try:
        print(f"[{mode.upper()}] Starting background scan across Nifty 500 stocks...", flush=True)
        if mode == "momentum" and run_momentum_screener:
            data = run_momentum_screener(top_n=None, force_refresh=True)
        elif mode == "rsi" and run_rsi_screener:
            data = run_rsi_screener(force_refresh=True)
        elif mode == "zanger" and run_zanger_screener:
            data = run_zanger_screener(force_refresh=True)
        elif mode == "vivek" and run_vivek_screener:
            data = run_vivek_screener(force_refresh=True)
        else:
            data = run_full_scan(mode=mode)
        clean_data = sanitize_payload(data)
        SCAN_CACHE[mode]["data"] = clean_data
        SCAN_CACHE[mode]["last_scanned"] = datetime.now().isoformat()
        save_disk_cache(mode, clean_data)
        triggers = clean_data.get("total_triggers_found", 0) if clean_data else 0
        print(f"[{mode.upper()}] Background scan complete! {triggers} triggers found.", flush=True)
    except Exception as e:
        print(f"Error caching {mode} scan: {e}", flush=True)
        traceback.print_exc()
    finally:
        SCAN_CACHE[mode]["is_scanning"] = False

@app.route("/")
def index():
    return send_from_directory("static", "index.html")

@app.route("/favicon.ico")
def favicon():
    return send_from_directory("static", "nalain-logo.png", mimetype="image/png")

MARKET_STATUS_CACHE = {
    "data": None,
    "timestamp": 0
}

@app.route("/api/market-status", methods=["GET"])
def api_market_status():
    """Returns live Nifty 50, India VIX, and NSE market trading session status."""
    global MARKET_STATUS_CACHE
    now_ts = time.time()
    if MARKET_STATUS_CACHE["data"] and (now_ts - MARKET_STATUS_CACHE["timestamp"] < 30.0):
        return jsonify(MARKET_STATUS_CACHE["data"])
        
    try:
        from algo_engine import _HTTP_SESSION
        session = _HTTP_SESSION
    except Exception:
        import requests
        session = requests
        
    indices_data = {}
    for sym, key in [('^NSEI', 'nifty'), ('^INDIAVIX', 'vix')]:
        try:
            url = f"https://query1.finance.yahoo.com/v8/finance/chart/{sym}?range=5d&interval=1d"
            r = session.get(url, headers={"User-Agent": "Mozilla/5.0"}, timeout=5)
            q = r.json()["chart"]["result"][0]
            meta = q["meta"]
            price = meta.get("regularMarketPrice", 0.0)
            prev = meta.get("previousClose") or meta.get("chartPreviousClose") or price
            diff = round(price - prev, 2)
            pct = round((diff / prev) * 100, 2) if prev else 0.0
            indices_data[key] = {"price": price, "change": diff, "change_pct": pct}
        except Exception:
            indices_data[key] = {"price": 0.0, "change": 0.0, "change_pct": 0.0}

    # Market Open Status (NSE regular hours: 09:15 - 15:30 IST, Mon-Fri)
    now_utc = datetime.now(timezone.utc)
    ist = now_utc + timedelta(hours=5, minutes=30)
    weekday = ist.weekday()
    market_time = ist.time()
    is_open = (weekday < 5) and (d_time(9, 15) <= market_time <= d_time(15, 30))

    # Market Regime Assessment
    nifty_pct = indices_data.get("nifty", {}).get("change_pct", 0.0)
    vix_val = indices_data.get("vix", {}).get("price", 15.0)
    if nifty_pct >= 0.2 and vix_val < 18.0:
        regime = "BULLISH TRENDING"
        regime_badge = "badge-success"
    elif nifty_pct < -0.5 or vix_val > 21.0:
        regime = "RISK-OFF / VOLATILE"
        regime_badge = "badge-danger"
    else:
        regime = "CONSOLIDATION / NEUTRAL"
        regime_badge = "badge-neutral"

    res = {
        "status": "success",
        "nifty": indices_data.get("nifty", {}),
        "vix": indices_data.get("vix", {}),
        "is_open": is_open,
        "market_status_text": "MARKET OPEN (LIVE)" if is_open else "MARKET CLOSED",
        "market_regime": regime,
        "regime_badge": regime_badge,
        "time_str": ist.strftime("%I:%M %p IST"),
        "date_str": ist.strftime("%d %b %Y")
    }
    MARKET_STATUS_CACHE["data"] = res
    MARKET_STATUS_CACHE["timestamp"] = now_ts
    return jsonify(res)

@app.route("/api/scan", methods=["GET"])
def api_scan():
    """
    Returns scan results with resilient fallback:
    - Never blocks the HTTP worker thread if cached/disk data is available.
    - If user requests force refresh, triggers background scan and immediately returns cached data with is_updating=True.
    """
    mode = request.args.get("mode", "daily").lower()
    if mode not in ["daily", "intraday", "momentum", "rsi", "zanger", "vivek"]:
        return jsonify({"status": "ignored", "message": f"Invalid scan mode '{mode}'", "signals": []}), 400
        
    force_refresh = request.args.get("refresh", "false").lower() == "true"
    buy_only = request.args.get("buy_only", "true").lower() == "true" if mode == "daily" else False
    days = int(request.args.get("days", 14))
    bars = int(request.args.get("bars", 25))
    
    global SCAN_CACHE
    now_ts = time.time()
    # During live market hours: 2 mins for Intraday, 5 mins for Daily / Momentum / RSI
    # After hours: 30 mins
    if is_nse_market_open():
        max_cache_age_sec = 120.0 if mode == "intraday" else 300.0
    else:
        max_cache_age_sec = 300.0 if mode == "intraday" else 1800.0

    # Also treat any cache from an earlier calendar day as stale if market has opened today
    now_ist = datetime.now(timezone.utc) + timedelta(hours=5, minutes=30)
    today_open_ist = now_ist.replace(hour=9, minute=15, second=0, microsecond=0)
    def _is_from_before_todays_open(dt_obj):
        return (now_ist.weekday() < 5) and (now_ist >= today_open_ist) and (dt_obj.date() < now_ist.date() or (dt_obj.date() == now_ist.date() and dt_obj.time() < d_time(9, 15)))

    if not force_refresh:
        # Check in-memory cache and its age
        mem_data = SCAN_CACHE[mode]["data"]
        last_scanned_str = SCAN_CACHE[mode]["last_scanned"]
        is_mem_fresh = False
        if mem_data is not None and last_scanned_str:
            try:
                scanned_dt = datetime.fromisoformat(last_scanned_str)
                age = (datetime.now() - scanned_dt).total_seconds()
                is_mem_fresh = (age < max_cache_age_sec) and not _is_from_before_todays_open(scanned_dt)
            except Exception:
                is_mem_fresh = False

        if is_mem_fresh:
            return jsonify(mem_data)

        # Check disk cache and file age
        disk_data = load_disk_cache(mode)
        if disk_data is not None:
            file_path = os.path.join(CACHE_DIR, f"scan_{mode}.json")
            file_mtime = os.path.getmtime(file_path) if os.path.exists(file_path) else 0
            file_age = now_ts - file_mtime
            file_dt = datetime.fromtimestamp(file_mtime) if file_mtime else datetime(2000, 1, 1)

            # If disk cache is fresh, serve it immediately
            if file_age < max_cache_age_sec and not _is_from_before_todays_open(file_dt):
                SCAN_CACHE[mode]["data"] = disk_data
                SCAN_CACHE[mode]["last_scanned"] = file_dt.isoformat()
                return jsonify(disk_data)
            
            # If disk cache is expired, serve stale data immediately while auto-refreshing in background
            SCAN_CACHE[mode]["data"] = disk_data
            if not SCAN_CACHE[mode]["is_scanning"]:
                print(f"[{mode.upper()}] Cache expired (age: {file_age/60:.1f} mins). Triggering auto-refresh in background...", flush=True)
                threading.Thread(target=background_cache_worker, args=(mode,), daemon=True).start()
            res = dict(disk_data)
            res["is_updating"] = True
            return jsonify(res)

        # If cold startup and already scanning, wait up to 10 seconds
        if SCAN_CACHE[mode]["is_scanning"]:
            for _ in range(20):
                time.sleep(0.5)
                if SCAN_CACHE[mode]["data"] is not None:
                    return jsonify(sanitize_payload(SCAN_CACHE[mode]["data"]))
                if not SCAN_CACHE[mode]["is_scanning"]:
                    break
    else:
        # Force refresh requested: trigger background worker without blocking web server
        if not SCAN_CACHE[mode]["is_scanning"]:
            threading.Thread(target=background_cache_worker, args=(mode,), daemon=True).start()
        if SCAN_CACHE[mode]["data"] is not None:
            res = dict(SCAN_CACHE[mode]["data"])
            res["is_updating"] = True
            return jsonify(sanitize_payload(res))
        
    if mode == "momentum" and run_momentum_screener:
        results = run_momentum_screener(top_n=None, force_refresh=force_refresh)
    elif mode == "rsi" and run_rsi_screener:
        results = run_rsi_screener(force_refresh=force_refresh)
    elif mode == "zanger" and run_zanger_screener:
        results = run_zanger_screener(force_refresh=force_refresh)
    elif mode == "vivek" and run_vivek_screener:
        results = run_vivek_screener(force_refresh=force_refresh)
    else:
        results = run_full_scan(mode=mode, days_lookback=days, bars_lookback=bars, buy_only=buy_only)
    clean_results = sanitize_payload(results)
    SCAN_CACHE[mode]["data"] = clean_results
    SCAN_CACHE[mode]["last_scanned"] = datetime.now().isoformat()
    save_disk_cache(mode, clean_results)
    return jsonify(clean_results)

@app.route("/api/universe", methods=["GET"])
def api_get_universe():
    """Returns active dynamic universe information and constituent symbols."""
    active = get_active_universe() if get_active_universe else []
    cached = load_cached_universe() if load_cached_universe else {}
    return jsonify({
        "status": "success",
        "total_stocks": len(active),
        "last_updated": (cached or {}).get("last_updated", datetime.now().isoformat()),
        "top_momentum_leaders": (cached or {}).get("top_momentum_leaders", []),
        "stocks": active
    })

@app.route("/api/universe/refresh", methods=["POST"])
def api_refresh_universe():
    """Triggers dynamic momentum discovery across NSE stocks and refreshes screener."""
    if not refresh_dynamic_momentum_universe:
        return jsonify({"error": "Dynamic universe module not found"}), 500
    
    def worker():
        try:
            print("[UNIVERSE REFRESH] Running dynamic momentum screener across Nifty 500...")
            refresh_dynamic_momentum_universe(top_n=500)
            # Invalidate daily scan cache to re-scan with fresh momentum leaders
            global SCAN_CACHE
            background_cache_worker("daily")
        except Exception as e:
            print(f"Error in background universe refresh: {e}")
            
    threading.Thread(target=worker, daemon=True).start()
    return jsonify({
        "status": "started",
        "message": "Auto-discovery launched in background. Analyzing momentum leaders across NSE stocks and refreshing screener!"
    })

@app.route("/api/rsi/flag", methods=["POST"])
def api_rsi_toggle_flag():
    """Toggles or sets user trade flag for RSI strategy tracking."""
    if not toggle_flag_rsi_trade:
        return jsonify({"status": "error", "message": "RSI module not loaded"}), 500
    try:
        req = request.get_json() or {}
        symbol = req.get("symbol", "").strip()
        entry_price = float(req.get("entry_price", 0.0))
        notes = req.get("notes", "")
        if not symbol:
            return jsonify({"status": "error", "message": "Symbol is required"}), 400
        res = toggle_flag_rsi_trade(symbol, entry_price=entry_price, notes=notes)
        return jsonify(res)
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500

@app.route("/api/rsi/flagged", methods=["GET"])
def api_rsi_flagged():
    """Returns all currently flagged RSI trades along with live metrics and exit alert status."""
    if not load_flagged_trades:
        return jsonify({"status": "error", "flagged": []}), 500
    try:
        flagged = load_flagged_trades()
        # Merge with latest scan results if available to provide real-time alert state
        scan_data = SCAN_CACHE.get("rsi", {}).get("data") or load_disk_cache("rsi") or {}
        scan_signals = {s.get("symbol"): s for s in scan_data.get("signals", [])}
        
        items = []
        for sym, meta in flagged.items():
            live_item = scan_signals.get(sym, {})
            daily_rsi = live_item.get("daily_rsi") or meta.get("last_daily_rsi", 50.0)
            trailing_sl = live_item.get("trailing_sl") or meta.get("trailing_sl", 0.0)
            cmp = live_item.get("cmp") or meta.get("entry_price", 0.0)
            
            # Determine alert state
            if daily_rsi < 50.0:
                alert_status = "EXIT_SIGNAL"
                alert_msg = f"ALERT: Daily RSI dropped to {daily_rsi:.1f} (< 50). Close trade immediately!"
                alert_badge = "badge-danger"
            elif daily_rsi <= 52.0:
                alert_status = "CAUTION"
                alert_msg = f"CAUTION: Daily RSI is testing 50 support ({daily_rsi:.1f}). Prepare exit if breaks below."
                alert_badge = "badge-warning"
            else:
                alert_status = "HOLD"
                alert_msg = f"HEALTHY: Daily RSI is {daily_rsi:.1f} (≥ 50). Continue riding trade with trailing SL ₹{trailing_sl:.2f}."
                alert_badge = "badge-success"

            items.append({
                "symbol": sym,
                "company_name": live_item.get("company_name", meta.get("company_name", sym)),
                "entry_price": meta.get("entry_price", cmp),
                "cmp": cmp,
                "monthly_rsi": live_item.get("monthly_rsi", 60.0),
                "weekly_rsi": live_item.get("weekly_rsi", 60.0),
                "daily_rsi": daily_rsi,
                "trailing_sl": trailing_sl,
                "flagged_at": meta.get("flagged_at", ""),
                "notes": meta.get("notes", ""),
                "alert_status": alert_status,
                "alert_msg": alert_msg,
                "alert_badge": alert_badge
            })
        return jsonify({"status": "success", "count": len(items), "flagged": items})
    except Exception as e:
        return jsonify({"status": "error", "message": str(e), "flagged": []}), 500

@app.route("/api/stock/<symbol>", methods=["GET"])
def api_stock_chart(symbol):
    """
    Returns candlestick OHLCV and indicator data for the interactive chart.
    Query param `mode`: 'daily' or 'intraday'
    """
    mode = request.args.get("mode", "daily").lower()
    if mode not in ["daily", "intraday"]:
        mode = "daily"
    data = get_chart_data(symbol, mode=mode)
    return jsonify(data)

@app.route("/api/calculate_position", methods=["POST"])
def api_calculate_position():
    """
    Calculates exact risk management position sizing based on:
    - Capital (₹)
    - Max Risk % (default 1.0% for swing, 0.5% for intraday)
    - Entry Price
    - Stop Loss Level
    - Optional Target 1 Price
    """
    req = request.get_json() or {}
    capital = float(req.get("capital", 200000))
    risk_pct = float(req.get("risk_pct", 1.0))
    entry_price = float(req.get("entry_price", 1000))
    stop_loss = float(req.get("stop_loss", 960))
    custom_target1 = req.get("target1")

    if capital <= 0 or risk_pct <= 0 or entry_price <= 0 or stop_loss <= 0:
        return jsonify({"error": "Capital, risk %, entry price, and stop loss must be positive values"}), 400

    max_risk_amount = capital * (risk_pct / 100.0)
    risk_per_share = abs(entry_price - stop_loss)

    if risk_per_share <= 0:
        return jsonify({"error": "Stop loss cannot be identical to entry price"}), 400

    shares = int(max_risk_amount // risk_per_share)
    total_investment = round(shares * entry_price, 2)
    position_pct_of_capital = round((total_investment / capital) * 100.0, 2)

    default_t1 = round(entry_price + (1.5 * risk_per_share if entry_price > stop_loss else -1.5 * risk_per_share), 2)
    try:
        target1 = round(float(custom_target1), 2) if custom_target1 is not None and float(custom_target1) > 0 else default_t1
    except (TypeError, ValueError):
        target1 = default_t1
    target2 = round(entry_price + (2.5 * risk_per_share if entry_price > stop_loss else -2.5 * risk_per_share), 2)
    potential_profit_t1 = round(shares * abs(target1 - entry_price), 2)
    potential_profit_t2 = round(shares * abs(target2 - entry_price), 2)

    return jsonify({
        "capital": capital,
        "risk_pct": risk_pct,
        "max_risk_amount": round(max_risk_amount, 2),
        "shares_to_buy": shares,
        "total_investment": total_investment,
        "portfolio_allocation_pct": position_pct_of_capital,
        "risk_per_share": round(risk_per_share, 2),
        "target1": target1,
        "target2": target2,
        "profit_target1": potential_profit_t1,
        "profit_target2": potential_profit_t2,
        "reward_risk_ratio": "1 : 1.5 (T1) / 2.5 (T2)"
    })

@app.route("/api/export_csv", methods=["GET"])
def api_export_csv():
    """Exports current scan results to CSV."""
    mode = request.args.get("mode", "daily").lower()
    if mode not in ["daily", "intraday", "momentum", "rsi", "zanger", "vivek"]:
        mode = "daily"
        
    global SCAN_CACHE
    if SCAN_CACHE[mode]["data"] is None:
        if mode == "momentum" and run_momentum_screener:
            SCAN_CACHE[mode]["data"] = run_momentum_screener(top_n=None, force_refresh=False)
        elif mode == "rsi" and run_rsi_screener:
            SCAN_CACHE[mode]["data"] = run_rsi_screener(force_refresh=False)
        elif mode == "zanger" and run_zanger_screener:
            SCAN_CACHE[mode]["data"] = run_zanger_screener(force_refresh=False)
        elif mode == "vivek" and run_vivek_screener:
            SCAN_CACHE[mode]["data"] = run_vivek_screener(force_refresh=False)
        else:
            SCAN_CACHE[mode]["data"] = run_full_scan(mode=mode)
        
    signals = SCAN_CACHE[mode]["data"].get("signals", [])
    output = io.StringIO()
    writer = csv.writer(output)
    
    ema_label = "200 EMA (Intraday)" if mode == "intraday" else "50 EMA (Daily)"
    time_label = "Trigger Bar Time" if mode == "intraday" else "Trigger Date"
    
    writer.writerow([
        "Symbol", "Company Name", "Sector", "Strategy Mode", "Signal", "Age", time_label, 
        "Trigger Price (₹)", "Current Price (₹)", "% Move", ema_label, "Supertrend (10,3)", 
        "Stop Loss (₹)", "Risk %", "Target 1 (₹)", "Target 2 (₹)", "Suitability Verdict", "Reason", "Action Plan"
    ])
    
    for s in signals:
        writer.writerow([
            s.get("symbol", ""), s.get("name", ""), s.get("sector", ""), mode.upper(), s.get("signal_type", "BUY"), 
            f"{s.get('bars_ago', 0)} bars" if mode == "intraday" else f"{s.get('days_ago', 0)}d",
            s.get("trigger_date", ""), s.get("trigger_price", 0), s.get("current_price", 0), s.get("pct_from_trigger", 0),
            s.get("main_ema", 0), s.get("supertrend", 0), s.get("stop_loss", 0), s.get("risk_pct", 0),
            s.get("target1", 0), s.get("target2", 0), s.get("suitability", ""),
            s["reasons"][0] if s.get("reasons") else "", s.get("action_plan", "")
        ])
        
    output.seek(0)
    return Response(
        output.getvalue(),
        mimetype="text/csv",
        headers={"Content-Disposition": f"attachment;filename=nse_{mode}_algo_signals_{datetime.now().strftime('%Y%m%d_%H%M')}.csv"}
    )

@app.route("/api/tracker", methods=["GET"])
def api_tracker():
    """
    Returns historical signal performance audit data.
    Query param `mode`: 'intraday' (last 7 days) or 'swing' (last 3 months)
    """
    mode = request.args.get("mode", "intraday").lower()
    if mode not in ["intraday", "swing"]:
        mode = "intraday"
        
    summary_path = os.path.join(CACHE_DIR, "tracker_summary.json")
    trades_path = os.path.join(CACHE_DIR, f"tracker_{mode}_{'7d' if mode=='intraday' else '3m'}.json")
    
    summary = {}
    trades = []
    
    if os.path.exists(summary_path):
        try:
            with open(summary_path, "r", encoding="utf-8") as f:
                full_summary = json.load(f)
                summary = full_summary.get(mode, {})
        except Exception as e:
            print(f"Error loading tracker summary: {e}")
            
    if os.path.exists(trades_path):
        try:
            with open(trades_path, "r", encoding="utf-8") as f:
                trades = json.load(f)
        except Exception as e:
            print(f"Error loading tracker trades: {e}")
            
    return jsonify({
        "status": "success",
        "mode": mode,
        "summary": summary,
        "total_trades_count": len(trades),
        "trades": trades
    })

# ==============================================================================
# PRO SWING TRADER PORTFOLIO & REAL-TIME ANALYZER ENDPOINTS
# ==============================================================================

@app.route("/api/rs-universe", methods=["GET"])
def api_rs_universe():
    """Returns Top 2,500 NSE (MCap > 500 Cr) RS Universe metadata and optional symbol lookup."""
    force = request.args.get("refresh", "false").lower() == "true"
    sym = (request.args.get("symbol") or "").strip().upper()
    try:
        from nse_rs_universe import get_nse_2500_universe, get_rs_universe_meta, lookup_nse_rs
        uni = get_nse_2500_universe(force_refresh=force, allow_build=True)
        meta = get_rs_universe_meta(uni)
        out = {"status": "success", "rs_universe": meta}
        if sym:
            out["stock"] = lookup_nse_rs(sym, auto_build=False)
        return jsonify(out)
    except Exception as e:
        return jsonify({"status": "error", "error": str(e)}), 500

@app.route("/api/portfolios", methods=["GET"])
def api_list_portfolios():
    """Lists metadata for all user portfolios and which one is active."""
    return jsonify(get_all_portfolios_meta())

@app.route("/api/portfolios", methods=["POST"])
def api_create_portfolio():
    """Creates a new user portfolio."""
    req = request.get_json() or {}
    name = req.get("name", "").strip()
    capital = float(req.get("total_capital", 500000.0))
    risk_pct = float(req.get("max_risk_pct", 1.0))
    res = create_new_portfolio(name, capital, risk_pct)
    if "error" in res:
        return jsonify(res), 400
    return jsonify(res)

@app.route("/api/portfolios/<portfolio_id>", methods=["PUT"])
def api_update_portfolio(portfolio_id):
    """Updates portfolio name, capital, or risk limit."""
    req = request.get_json() or {}
    name = req.get("name")
    capital = req.get("total_capital")
    risk_pct = req.get("max_risk_pct")
    res = update_portfolio_meta(portfolio_id, name, capital, risk_pct)
    if "error" in res:
        return jsonify(res), 400
    return jsonify(res)

@app.route("/api/portfolios/<portfolio_id>", methods=["DELETE"])
def api_delete_portfolio(portfolio_id):
    """Deletes a portfolio if there are at least two portfolios."""
    res = delete_user_portfolio(portfolio_id)
    if "error" in res:
        return jsonify(res), 400
    return jsonify(res)

@app.route("/api/portfolios/switch", methods=["POST"])
def api_switch_portfolio():
    """Switches the active portfolio."""
    req = request.get_json() or {}
    portfolio_id = req.get("portfolio_id")
    if not portfolio_id:
        return jsonify({"error": "Portfolio ID is required"}), 400
    res = switch_active_portfolio(portfolio_id)
    if "error" in res:
        return jsonify(res), 400
    return jsonify(res)

@app.route("/api/portfolio", methods=["GET"])
def api_get_portfolio():
    """Returns real-time analysis of entire portfolio & watchlist."""
    force = request.args.get("refresh", "false").lower() == "true"
    portfolio_id = request.args.get("portfolio_id")
    result = analyze_entire_portfolio(portfolio_id=portfolio_id, force_refresh=force)
    return jsonify(sanitize_payload(result))

@app.route("/api/stock/<symbol>/intelligence", methods=["GET"])
def api_stock_intelligence(symbol):
    """Returns verified NSE Corporate Actions, Filings, News & Fear/Caution Assessment."""
    try:
        from stock_intelligence import get_stock_intelligence
        force = request.args.get("refresh", "false").lower() == "true"
        name = request.args.get("name", "")
        return jsonify(sanitize_payload(get_stock_intelligence(symbol, company_name=name, force_refresh=force)))
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route("/api/portfolio/analyze", methods=["GET"])
def api_analyze_stock():
    """
    On-demand analysis for any custom symbol (even before adding to portfolio).
    Query params: symbol, is_bought (true/false), buy_price, quantity, buy_date, initial_sl
    """
    symbol = request.args.get("symbol", "").strip()
    if not symbol:
        return jsonify({"error": "Symbol is required"}), 400
        
    is_bought = request.args.get("is_bought", "false").lower() == "true"
    buy_price = float(request.args.get("buy_price", 0.0)) if request.args.get("buy_price") else None
    quantity = int(request.args.get("quantity", 0)) if request.args.get("quantity") else 0
    buy_date = request.args.get("buy_date", "")
    initial_sl = float(request.args.get("initial_sl", 0.0)) if request.args.get("initial_sl") else None
    target1 = float(request.args.get("target1", 0.0)) if request.args.get("target1") else None
    target2 = float(request.args.get("target2", 0.0)) if request.args.get("target2") else None
    target3 = float(request.args.get("target3", 0.0)) if request.args.get("target3") else None
    target4 = float(request.args.get("target4", 0.0)) if request.args.get("target4") else None
    
    result = analyze_single_stock(
        symbol=symbol,
        is_bought=is_bought,
        buy_price=buy_price,
        quantity=quantity,
        buy_date=buy_date,
        initial_sl=initial_sl,
        target1=target1,
        target2=target2,
        target3=target3,
        target4=target4,
        force_network=True
    )
    return jsonify(sanitize_payload(result))

@app.route("/api/portfolio/item", methods=["POST"])
def api_add_portfolio_item():
    """Adds a holding or watchlist item."""
    req = request.get_json() or {}
    item_type = req.get("type", "holding")
    item_data = req.get("data", {})
    portfolio_id = req.get("portfolio_id") or request.args.get("portfolio_id")
    if not item_data.get("symbol"):
        return jsonify({"error": "Symbol is required"}), 400
        
    res = add_portfolio_item(item_type, item_data, portfolio_id=portfolio_id)
    if "error" in res:
        return jsonify(res), 400
    return jsonify(res)

@app.route("/api/portfolio/item", methods=["PUT"])
def api_update_portfolio_item():
    """Updates a holding or watchlist item."""
    req = request.get_json() or {}
    item_type = req.get("type", "holding")
    item_id = req.get("id")
    item_data = req.get("data", {})
    portfolio_id = req.get("portfolio_id") or request.args.get("portfolio_id")
    if not item_id:
        return jsonify({"error": "Item ID is required"}), 400
        
    res = update_portfolio_item(item_type, item_id, item_data, portfolio_id=portfolio_id)
    if "error" in res:
        return jsonify(res), 400
    return jsonify(res)

@app.route("/api/portfolio/item", methods=["DELETE"])
def api_delete_portfolio_item():
    """Deletes an item upon user confirmation."""
    item_type = request.args.get("type", "holding")
    item_id = request.args.get("id")
    portfolio_id = request.args.get("portfolio_id")
    if not item_id:
        return jsonify({"error": "Item ID is required"}), 400
        
    res = delete_portfolio_item(item_type, item_id, portfolio_id=portfolio_id)
    if "error" in res:
        return jsonify(res), 400
    return jsonify(res)

@app.route("/api/portfolio/close_trade", methods=["POST"])
def api_close_trade():
    """Exits a holding (full or partial) and logs it into the historical Trade Journal."""
    req = request.get_json() or {}
    item_id = req.get("id")
    exit_price = float(req.get("exit_price", 0.0))
    exit_date = req.get("exit_date")
    exit_reason = req.get("exit_reason", "")
    hold_days = req.get("hold_days")
    portfolio_id = req.get("portfolio_id") or request.args.get("portfolio_id")
    exit_qty = req.get("exit_qty")
    if exit_qty is not None and str(exit_qty).strip() != "":
        try:
            exit_qty = int(exit_qty)
        except ValueError:
            exit_qty = None
    else:
        exit_qty = None

    if hold_days is not None and str(hold_days).strip() != "":
        try:
            hold_days = int(hold_days)
        except ValueError:
            hold_days = None
    else:
        hold_days = None
    
    if not item_id or exit_price <= 0:
        return jsonify({"error": "Valid Item ID and Exit Price are required"}), 400
        
    res = close_trade_and_log(
        item_id,
        exit_price,
        exit_date,
        exit_reason,
        hold_days=hold_days,
        portfolio_id=portfolio_id,
        exit_qty=exit_qty
    )
    if "error" in res:
        return jsonify(res), 400
    return jsonify(res)

@app.route("/api/portfolio/export_history_csv", methods=["GET"])
def api_export_history_csv():
    """Exports the closed trades journal of the specified portfolio to CSV for audit and methodology study."""
    data = load_portfolio_data()
    portfolio_id = request.args.get("portfolio_id")
    target_p, _ = get_portfolio_by_id(data, portfolio_id)
    if not target_p:
        return jsonify({"error": "Portfolio not found"}), 404

    history = target_p.get("history", [])
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow([
        "Symbol", "Company Name", "Buy Date", "Exit Date", "Hold Duration (Days)",
        "Buy Price (₹)", "Exit Price (₹)", "Quantity", "Realized P&L (₹)",
        "Return %", "Annualized Return %", "Outcome", "Exit Reason", "Notes"
    ])
    for t in history:
        h_days = int(t.get("hold_days", 0))
        ret_pct = float(t.get("return_pct", 0.0))
        ann_ret = t.get("ann_return_pct")
        if ann_ret is None:
            ann_ret = round(ret_pct * (365.0 / h_days), 1) if h_days > 0 else round(ret_pct, 1)

        writer.writerow([
            t.get("symbol", ""),
            t.get("name", ""),
            t.get("buy_date", ""),
            t.get("exit_date", ""),
            h_days,
            t.get("buy_price", 0.0),
            t.get("exit_price", 0.0),
            t.get("quantity", 0),
            t.get("realized_pnl", 0.0),
            f"{ret_pct}%",
            f"{ann_ret}%",
            "WIN" if t.get("is_win", False) else "LOSS",
            t.get("exit_reason", ""),
            t.get("notes", "")
        ])

    output.seek(0)
    p_name = target_p.get("name", "portfolio").replace(" ", "_").lower()
    return Response(
        output.getvalue(),
        mimetype="text/csv",
        headers={"Content-Disposition": f"attachment;filename=trade_history_{p_name}_{datetime.now().strftime('%Y%m%d_%H%M')}.csv"}
    )

def get_free_port(default_port=5000):
    """Finds an available port if the default port is occupied by another application."""
    if os.environ.get("PORT"):
        return int(os.environ.get("PORT"))
    import socket
    for p in [default_port, 5001, 5002, 5005, 8080]:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            try:
                s.bind(("0.0.0.0", p))
                return p
            except OSError:
                continue
    return default_port

if __name__ == "__main__":
    port = get_free_port(5000)
    
    # Save active port info to disk for tools and batch scripts
    try:
        with open(os.path.join(CACHE_DIR, "server_info.json"), "w", encoding="utf-8") as f:
            json.dump({"port": port, "url": f"http://localhost:{port}"}, f)
    except Exception:
        pass

    print("=" * 70)
    print("  AlgoQuant India Web Server - NSE Nifty 500 Algorithmic Screener")
    print("=" * 70)
    if port != 5000:
        print(f"[PORT NOTICE] Port 5000 is currently in use by another app.")
        print(f"[PORT NOTICE] Running AlgoQuant India on port {port} -> http://localhost:{port}")
    else:
        print(f"Server starting on http://localhost:{port} ...")
    
    # Pre-warm Daily, Intraday, Momentum, RSI, Zanger, and Vivek scans sequentially in background
    def startup_prewarm_sequence():
        for m in ["daily", "intraday", "momentum", "rsi", "zanger", "vivek"]:
            background_cache_worker(m)

    print("[STARTUP] Launching staggered background pre-warm (daily -> intraday -> momentum -> rsi -> zanger -> vivek)...", flush=True)
    threading.Thread(target=startup_prewarm_sequence, daemon=True).start()
    
    print(f"\nServer ready! Open in browser: http://localhost:{port}")
    print("Press Ctrl+C in this console window anytime to stop the server.\n")
    
    app.run(host="0.0.0.0", port=port, debug=False, threaded=True)
