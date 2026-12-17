# AlgoQuant India: NSE Algorithmic Trading & Screener Suite (Nifty 500 + Screener.in)

A systematic quantitative trading and screening suite for the **Indian Stock Market (NSE/BSE)** combining the **Dynamic NSE Nifty 500 Universe** with **live Screener.in Fundamental + Relative Strength screens**, strictly filtering out illiquid penny stocks.

The platform provides **five integrated dashboard modes**:
1. **📅 Daily Swing Strategy** (`50 EMA + Supertrend 10, 3` on Daily Timeframe)
2. **🚀 Momentum Screener** (Live Screener.in Fundamental + Technical Momentum Screen, full uncapped list)
3. **📈 Relative Strength (`RS > 80`) & Blooming Industries** (Liquid `≥ 100K` Avg Daily Vol leaders, RS Rating 81–99, Nifty Alpha & Industry Bloom Rankings)
4. **⚡ Intraday Strategy** (`200 EMA + Supertrend 10, 3` on 15-Minute Candles)
5. **🎯 Pro Swing Portfolio** (Multi-portfolio P&L tracker, adaptive SL/Targets & verified NSE Stock Intelligence)

---

## 🎯 Strategy & Screener Specifications

### 1. Daily Swing Trading Strategy (Daily Timeframe)
- **Universe**: Dynamic NSE Nifty 500 Market Cap Indian Companies
- **Timeframe**: Daily (`1d`)
- **Core Indicators**:
  - `EMA = 50`
  - `Supertrend: Period = 10, Multiplier = 3`
- **Signal Logic**:
  - **BUY**: Daily Close > 50 EMA AND Supertrend == Bullish (Green)
  - **SELL**: Daily Close < 50 EMA AND Supertrend == Bearish (Red)
- **Scan Lookback**: Last 7–14 Trading Days
- **Entry Suitability Classification**:
  - **Actionable (Option to Perform Entry)**: Triggered within 0–3 sessions, price within $\le 2.5\%$ buffer, stop-loss risk $\le 5.0\%$, favorable 1:1.5 and 1:2.5 Risk-to-Reward ratio.
  - **Not Suitable (Avoid / Do Not Chase)**: Overextended (> 4% from trigger), Invalidated (broken back below 50 EMA), or Risk Too Wide (> 6%).

---

### 2. Momentum Screener (Fundamental + Technical Leaders)
- **Source**: Live Screener.in query ([Screen 4103939](https://www.screener.in/screens/4103939/momentum-stocks-by-mohammed-s-ali/)) enriched in parallel with Yahoo Finance OHLCV data (`screener_momentum.py`).
- **Qualification Criteria**:
  - Market Capitalization > ₹500 Cr & Current Price > ₹10
  - Trend Alignment: `Price > 200 DMA` and `50 DMA > 200 DMA` (Golden Cross)
  - **Relative Strength > 80** & Volume > 10,000
  - Fundamental Strength: Net Profit > ₹100 Cr, YoY Net Profit & Sales Growth, **ROCE > 15%**, Debt-to-Equity < 1.0
- **Swing Enrichment & Outputs**:
  - Returns the **complete uncapped list** of qualified stocks (with BSE-to-Yahoo ticker mapping support).
  - Computes **Supertrend (10, 3) Stop-Loss**, **5% Stop-Loss Rule**, **Targets T1 (1:1.5R), T2 (1:2.5R), T3 (1:4R)**, **7-point Confidence Score**, and a full fundamentals strip (Market Cap, ROCE %, Qtr Net Profit & Sales YoY %, D/E).

---

### 3. Relative Strength (`RS > 80`) & Blooming Industries Screener
- **Liquidity & Momentum Pool (`screener_rsi.py`)**:
  - Built on the RS > 80 Fundamental + Technical Growth universe and strictly filtered for institutional liquidity (**20-Day Average Daily Volume ≥ 100,000 shares**).
- **Relative Strength Analytics**:
  - **RS Rating (81–99)**: Percentile rank across the qualified RS > 80 pool based on **Composite RS** (`0.30 × ROC20 + 0.35 × ROC60 + 0.20 × ROC126 + 0.15 × ROC250`).
  - **RS vs Nifty (3M Alpha)**: Exact 60-day return outperformance against the `^NSEI` benchmark.
- **Blooming Industries & Leaders Sub-Tab (`industry_mapper.py`)**:
  - Resolves canonical NSE/BSE industries using the official **NSE Nifty Total Market CSV**, Yahoo Finance metadata, and Screener.in fallback.
  - Groups qualifying `RS > 80` stocks by industry, ranks sectors by **Bloom Score** (combining average RS Rating, sector breadth, and 1M/3M ROC momentum), and spotlights the **#1 Momentum Leader** and **Market-Cap Leader** per industry.

---

### 4. Intraday Momentum Strategy (15-Minute Timeframe)
- **Universe**: Dynamic NSE Nifty 500 Market Cap Indian Companies
- **Timeframe**: 15-Minute (`15m` candles, 25 bars per trading day)
- **Core Indicators**:
  - `EMA = 200` (Intraday Trend Anchor)
  - `Supertrend: Period = 10, Multiplier = 3`
- **Signal Logic**:
  - **INTRADAY BUY**: 15m Close > 200 EMA AND Supertrend == Bullish (Green)
  - **INTRADAY SHORT**: 15m Close < 200 EMA AND Supertrend == Bearish (Red)
- **Scan Lookback**: Live / Recent Intraday Session Bars (last 25 bars)
- **Intraday Suitability Classification**:
  - **Actionable Intraday Entry**: Fresh trigger (1–4 bars ago), tight pullback to 200 EMA / Supertrend support, stop-loss $\le 1.8\%$, Target 1 (1:1.5) and Target 2 (1:2.5).
  - **Not Suitable Intraday**: Overextended (> 2.0% intraday surge), Invalidated (crossed back through 200 EMA), or Risk Too Wide (> 2.8%).

---

### 5. Pro Swing Portfolio & Verified Stock Intelligence
- **Multi-Portfolio Management (`portfolio_manager.py`)**: Create and switch isolated portfolios, track open holdings, log closed trades, and export trade history to CSV.
- **Dynamic Risk & Targets**: Momentum-adaptive Stop-Loss and Target tracking on portfolio refresh.
- **Verified Exchange Intelligence (`stock_intelligence.py`)**: Real-time NSE corporate actions, exchange filings, board meetings, and news impact checks per holding.

---

### 🌟 Enhanced Pro Algo Option
- **Volume Expansion Filter**: Trigger volume $> 1.05\times$ (Daily) or $> 1.2\times$ (Intraday) 20-period Volume SMA.
- **RSI Momentum Corridor**: RSI between 42 and 68 (prevents buying at overbought exhaustion while ensuring momentum).
- **Macro 200 EMA Golden Trend Filter**: Ensures secular market direction alignment.

---

## 🖥️ Web Dashboard Features (`http://localhost:5000`)
- **5-Mode Navigation Switcher**: Seamlessly toggle between **Daily Swing**, **Momentum Screener**, **Relative Strength**, **Intraday**, and **Pro Swing Portfolio** (plus live **NIFTY 50** & **INDIA VIX** status bar).
- **Multi-Metric Sorting & Filtering**: Sort across RS Rating, RS Composite Score, 3M/1M ROC, RSI, ROCE %, Net Profit Growth, Sales Growth, and CMP, plus search and Actionable/All/Not Suitable filters.
- **Blooming Industries View**: Dedicated sub-tab inside Relative Strength showing the #1 Blooming Industry spotlight and sector-by-sector leaderboards.
- **Interactive Candlestick Charts**:
  - Daily/Momentum/RS modes display Daily candles with 50 EMA, 200 EMA, and Supertrend bands.
  - Intraday mode displays 15m candles with 200 EMA and Supertrend bands, plus pre-drawn Stop-Loss and Target levels.
- **Position Sizing Calculator**: Calculates recommended shares and total investment based on your capital and risk budget.
- **1-Click CSV Export**: Download signals or portfolio trade history for Zerodha, Groww, Angel One, or Excel journals.

---

## 🚀 How to Run

### Web Terminal Dashboard
Double click [`start_dashboard.bat`](file:///c:/Users/Mohammed%20Ali/Youtube/start_dashboard.bat) or run:
```powershell
python server.py
```
Open **`http://localhost:5000`** in your browser.

### Terminal CLI Scanner
```powershell
# Daily Swing Scan (Actionable Only)
python algo_scanner_cli.py --mode daily --actionable

# Intraday 15m Momentum Scan (Actionable Only)
python algo_scanner_cli.py --mode intraday --actionable

# Enhanced Pro Setups Only
python algo_scanner_cli.py --mode daily --enhanced
python algo_scanner_cli.py --mode intraday --enhanced
```

---

## 👨‍💻 Author & Maintainer

**Mohammed Sadakath Ali**
- **GitHub**: [@Aamiriapps](https://github.com/Aamiriapps) / [@mohammedsadakathali-hub](https://github.com/mohammedsadakathali-hub)
- **Project**: [AlgoQuant India](https://github.com/Aamiriapps/algoquant-india)
- **Focus**: Quantitative Finance, Algorithmic Trading Systems & Full-Stack Development

---

## ⚠️ Disclaimer

*AlgoQuant India is designed for algorithmic screening, educational, and research purposes. Market trading involves capital risk. Always practice sound risk management (e.g., maximum 1% risk per trade) and verify setups before executing live trades.*

