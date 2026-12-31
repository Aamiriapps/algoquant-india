/**
 * ALGOQUANT INDIA - FRONTEND CONTROLLER & DUAL STRATEGY ENGINE
 * Top 200 Market Cap Companies: Daily Swing (50 EMA) & Intraday Momentum (200 EMA 15m)
 */

// Application State
const state = {
    mode: 'daily',           // 'daily' | 'intraday' | 'momentum' | 'rsi' | 'portfolio'
    signals: [],
    industryLeaders: [],
    topBloomingIndustry: null,
    industrySortBy: 'bloom_score',
    sectorRotation: null,
    rsPlaybook: null,
    rsPlaybookSector: 'ALL',
    rsPlaybookBucket: 'ALL',
    rsPlaybookTop2Only: true,      // Step 3 toggle: show only Top 1–2 leaders per sector (hide rank #3+ peers)
    rsPlaybookPos3mOnly: false,    // Toggle: require rs_vs_nifty_3m > 0
    rsPlaybookInstVolOnly: false,  // Toggle: require volume_ratio >= 1.3x
    rsPlaybookTierOnly: false,     // Toggle: require STRONGEST (A+) or STRONG (A) multi-stock sector
    rsPlaybookIncludeNiche: false, // Toggle: hide 1–2 stock Niche groups by default so major sectors lead Step 3
    rsPlaybookPortfolioId: null,   // null = follow portfolioState.activePortfolioId, 'ALL' = all portfolios, or specific portfolio_id
    rsPlaybookPortfolioCache: {},  // { [portfolio_id]: apiResponse }
    rsPlaybookPortfolioLoading: false,
    rsPlaybookPortfoliosListLoading: false,
    rotationWindow: 'daily',     // 'daily' | 'weekly' | 'both'
    rotationSortBy: 'score',     // 'score' | 'breadth' | 'move' | 'alpha'
    rotationGainersOnly: true,
    zangerData: null,
    zangerPatternFilter: 'ALL',
    zangerCapital: 100000,
    zangerRiskPct: 1.0,
    vivekData: null,
    vivekPatternFilter: 'ALL',
    vivekQtrFilter: 'ALL',       // 'ALL' | 'HIGHEST_12Q' | 'HIGHEST_EVER' | 'TOP_PICK'
    vivekPsuView: 'BOTH',        // 'BOTH' | 'PSU' | 'NON_PSU'
    vivekV40Filter: 'ALL',       // 'ALL' | 'RECORD_DOWN' | '12Q_DOWN' | 'BULLISH_PATTERNS'
    vivekV40View: 'BOTH',        // 'BOTH' | 'V40' | 'V40Next'
    vivekV40Pat: 'ALL',
    summary: {},
    activeTab: 'core',       // 'core' | 'enhanced' | 'industries' | 'sector_rotation' | 'zanger_*' | 'vivek_*'
    activeFilter: 'actionable', // Default: Only show genuine actionable stocks that qualify the entry filter
    sortBy: 'rsi_desc',
    searchQuery: '',
    currentChartData: null,
    isLoading: false,
    scanPollTimer: null,
    activeScanReqId: 0
};

// DOM Elements
const el = {
    loadingSpinner: document.getElementById('loading-spinner'),
    signalsContainer: document.getElementById('signals-container'),
    emptyState: document.getElementById('empty-state'),
    btnRefresh: document.getElementById('btn-refresh-scan'),
    btnExportCsv: document.getElementById('btn-export-csv'),
    inputSearch: document.getElementById('input-search'),
    selectSort: document.getElementById('select-sort'),
    strategyTabs: document.querySelectorAll('.strategy-tab'),
    filterPills: document.querySelectorAll('.pill'),
    enhancedExplainer: document.getElementById('enhanced-explainer'),

    // Mode Switcher Buttons
    btnModeDaily: document.getElementById('btn-mode-daily'),
    btnModeMomentum: document.getElementById('btn-mode-momentum'),
    btnModeRsi: document.getElementById('btn-mode-rsi'),
    btnModeZanger: document.getElementById('btn-mode-zanger'),
    btnModeVivek: document.getElementById('btn-mode-vivek'),
    btnModeIntraday: document.getElementById('btn-mode-intraday'),
    btnModePortfolio: document.getElementById('btn-mode-portfolio'),
    screenerView: document.getElementById('screener-view'),
    portfolioView: document.getElementById('portfolio-view'),
    btnRefreshPortfolio: document.getElementById('btn-refresh-portfolio'),

    // Dynamic Headings & Banners
    headerStrategySubtitle: document.getElementById('header-strategy-subtitle'),
    bannerModeVal: document.getElementById('banner-mode-val'),
    bannerSetupVal: document.getElementById('banner-setup-val'),
    tabCoreLabel: document.getElementById('tab-core-label'),
    signalsHeading: document.getElementById('signals-table-heading'),
    signalsDesc: document.getElementById('signals-table-desc'),
    loadingText: document.getElementById('loading-text'),
    kpiTriggersLabel: document.getElementById('kpi-triggers-label'),
    kpiTriggersSub: document.getElementById('kpi-triggers-sub'),

    // KPIs
    kpiTotalScanned: document.getElementById('kpi-total-scanned'),
    kpiTotalTriggers: document.getElementById('kpi-total-triggers'),
    kpiActionableCount: document.getElementById('kpi-actionable-count'),
    kpiUnsuitableCount: document.getElementById('kpi-unsuitable-count'),
    kpiProCount: document.getElementById('kpi-pro-count'),

    // Chart Modal
    chartModal: document.getElementById('chart-modal'),
    btnCloseChartModal: document.getElementById('btn-close-chart-modal'),
    modalStockTitle: document.getElementById('modal-stock-title'),
    modalStockBadges: document.getElementById('modal-stock-badges'),
    modalStatsBar: document.getElementById('modal-stats-bar'),
    chartCanvas: document.getElementById('stock-chart-canvas'),
    legendEmaLabel: document.getElementById('legend-ema-label'),
    legendSecondaryPill: document.getElementById('legend-secondary-pill'),

    // Calc Modal
    calcModal: document.getElementById('calc-modal'),
    btnCloseCalcModal: document.getElementById('btn-close-calc-modal'),
    calcForm: document.getElementById('calc-form'),
    calcSymbol: document.getElementById('calc-symbol'),
    calcCapital: document.getElementById('calc-capital'),
    calcRiskPct: document.getElementById('calc-risk-pct'),
    calcEntryPrice: document.getElementById('calc-entry-price'),
    calcStopLoss: document.getElementById('calc-stop-loss'),
    calcTarget1: document.getElementById('calc-target1'),
    calcResults: document.getElementById('calc-results'),
    resMaxRisk: document.getElementById('res-max-risk'),
    resShares: document.getElementById('res-shares'),
    resTotalInvest: document.getElementById('res-total-invest'),
    resPortfolioPct: document.getElementById('res-portfolio-pct'),
    resProfitT1: document.getElementById('res-profit-t1'),
    resProfitT2: document.getElementById('res-profit-t2')
};

// Initialize Application
document.addEventListener('DOMContentLoaded', () => {
    initEventListeners();
    fetchScanData(false);
    fetchMarketStatus();
});

// Fetch Live Market Status & Benchmark Indices (Nifty 50, India VIX)
async function fetchMarketStatus() {
    try {
        const resp = await fetch('/api/market-status');
        const data = await resp.json();
        if (data.status === 'success') {
            const niftyEl = document.getElementById('nifty-price');
            const niftyChgEl = document.getElementById('nifty-change');
            const vixEl = document.getElementById('vix-price');
            const vixChgEl = document.getElementById('vix-change');
            const mktStatusEl = document.getElementById('market-status-indicator');
            const lastDataTimeEl = document.getElementById('last-data-time');
            const regimeBadgeEl = document.getElementById('market-regime-badge');

            if (niftyEl && data.nifty.price) {
                niftyEl.textContent = '₹' + Number(data.nifty.price).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            }
            if (niftyChgEl && data.nifty.change_pct !== undefined) {
                const sign = data.nifty.change_pct >= 0 ? '+' : '';
                niftyChgEl.textContent = `${sign}${data.nifty.change_pct}%`;
                niftyChgEl.className = `pill-badge ${data.nifty.change_pct >= 0 ? 'badge-green' : 'badge-red'}`;
            }

            if (vixEl && data.vix.price) {
                vixEl.textContent = Number(data.vix.price).toFixed(2);
            }
            if (vixChgEl && data.vix.change_pct !== undefined) {
                const sign = data.vix.change_pct >= 0 ? '+' : '';
                vixChgEl.textContent = `${sign}${data.vix.change_pct}%`;
                vixChgEl.className = `pill-badge ${data.vix.price > 20 ? 'badge-red' : 'badge-green'}`;
            }

            if (mktStatusEl) {
                mktStatusEl.innerHTML = `<span class="pulse-dot ${data.is_open ? 'pulse-green' : 'pulse-amber'}"></span> ${data.market_status_text}`;
            }
            if (lastDataTimeEl && data.time_str) {
                lastDataTimeEl.textContent = data.time_str;
            }
            if (regimeBadgeEl && data.market_regime) {
                regimeBadgeEl.textContent = data.market_regime;
                regimeBadgeEl.className = `regime-badge ${data.regime_badge || 'badge-neutral'}`;
            }
        }
    } catch (e) {
        console.warn('Market status fetch:', e);
    }
}

function initEventListeners() {
    // Mode Switcher: Daily, Momentum, Intraday, Portfolio
    el.btnModeDaily.addEventListener('click', () => {
        if (state.mode === 'daily') return;
        setMode('daily');
    });

    if (el.btnModeMomentum) {
        el.btnModeMomentum.addEventListener('click', () => {
            if (state.mode === 'momentum') return;
            setMode('momentum');
        });
    }

    if (el.btnModeRsi) {
        el.btnModeRsi.addEventListener('click', () => {
            if (state.mode === 'rsi') return;
            setMode('rsi');
        });
    }

    if (el.btnModeZanger) {
        el.btnModeZanger.addEventListener('click', () => {
            if (state.mode === 'zanger') return;
            setMode('zanger');
        });
    }

    if (el.btnModeVivek) {
        el.btnModeVivek.addEventListener('click', () => {
            if (state.mode === 'vivek') return;
            setMode('vivek');
        });
    }

    el.btnModeIntraday.addEventListener('click', () => {
        if (state.mode === 'intraday') return;
        setMode('intraday');
    });

    el.btnModePortfolio.addEventListener('click', () => {
        if (state.mode === 'portfolio') return;
        setMode('portfolio');
    });

    if (el.btnRefreshPortfolio) {
        el.btnRefreshPortfolio.addEventListener('click', () => {
            fetchPortfolioData(true);
        });
    }

    initPortfolioManager();

    // Refresh Button
    el.btnRefresh.addEventListener('click', () => {
        fetchScanData(true);
    });

    // Auto-Refresh Momentum Universe (Dynamic Screener)
    const btnRefreshUniv = document.getElementById('btn-refresh-universe');
    if (btnRefreshUniv) {
        btnRefreshUniv.addEventListener('click', async () => {
            if (state.mode === 'momentum' || state.mode === 'rsi' || state.mode === 'zanger' || state.mode === 'vivek') {
                fetchScanData(true);
                return;
            }
            btnRefreshUniv.disabled = true;
            btnRefreshUniv.innerHTML = '<i class="fa-solid fa-spinner fa-spin text-cyan"></i> Discovering Leaders...';
            try {
                const resp = await fetch('/api/universe/refresh', { method: 'POST' });
                const res = await resp.json();
                showNotification(res.message || 'Auto-discovery started across NSE universe!', 'info');
                setTimeout(() => {
                    fetchScanData(true);
                    btnRefreshUniv.disabled = false;
                    btnRefreshUniv.innerHTML = '<i class="fa-solid fa-arrows-rotate text-cyan"></i> Auto-Refresh Momentum';
                }, 4000);
            } catch (err) {
                console.error(err);
                btnRefreshUniv.disabled = false;
                btnRefreshUniv.innerHTML = '<i class="fa-solid fa-arrows-rotate text-cyan"></i> Auto-Refresh Momentum';
            }
        });
    }

    // Export CSV
    el.btnExportCsv.addEventListener('click', () => {
        window.location.href = `/api/export_csv?mode=${state.mode}`;
    });

    // Search Input
    el.inputSearch.addEventListener('input', (e) => {
        state.searchQuery = e.target.value.trim().toLowerCase();
        renderSignals();
    });

    // Sort By Dropdown
    if (el.selectSort) {
        el.selectSort.addEventListener('change', (e) => {
            state.sortBy = e.target.value;
            renderSignals();
        });
    }

    // Strategy Tabs (Core vs Enhanced Pro)
    el.strategyTabs.forEach(tab => {
        tab.addEventListener('click', () => {
            el.strategyTabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            state.activeTab = tab.dataset.tab;

            if (state.activeTab === 'enhanced') {
                el.enhancedExplainer.classList.remove('hidden');
            } else {
                el.enhancedExplainer.classList.add('hidden');
            }
            if (typeof syncScreenerFilterControls === 'function') {
                syncScreenerFilterControls();
            }
            renderSignals();
        });
    });

    // Filter Pills
    el.filterPills.forEach(pill => {
        pill.addEventListener('click', () => {
            el.filterPills.forEach(p => p.classList.remove('active'));
            pill.classList.add('active');
            state.activeFilter = pill.dataset.filter;
            renderSignals();
        });
    });

    // Modal Close Buttons
    el.btnCloseChartModal.addEventListener('click', () => {
        el.chartModal.classList.add('hidden');
    });

    el.btnCloseCalcModal.addEventListener('click', () => {
        el.calcModal.classList.add('hidden');
    });

    // Close on overlay backdrop click
    window.addEventListener('click', (e) => {
        if (e.target === el.chartModal) el.chartModal.classList.add('hidden');
        if (e.target === el.calcModal) el.calcModal.classList.add('hidden');
    });

    // Position Calculator Form Submission & Live Inputs
    el.calcForm.addEventListener('submit', (e) => {
        e.preventDefault();
        calculatePositionSizing();
    });

    if (el.calcSymbol) {
        el.calcSymbol.addEventListener('input', (e) => {
            e.target.value = e.target.value.toUpperCase().trim();
        });
    }

    const syncRiskPresetPills = () => {
        const currentVal = parseFloat(el.calcRiskPct?.value);
        document.querySelectorAll('.calc-risk-pill').forEach(pill => {
            const pVal = parseFloat(pill.dataset.risk);
            pill.classList.toggle('active', !isNaN(currentVal) && Math.abs(currentVal - pVal) < 0.001);
        });
    };

    document.querySelectorAll('.calc-risk-pill').forEach(pill => {
        pill.addEventListener('click', () => {
            if (el.calcRiskPct) {
                el.calcRiskPct.value = pill.dataset.risk;
                syncRiskPresetPills();
                calculatePositionSizing();
            }
        });
    });

    [el.calcCapital, el.calcRiskPct, el.calcEntryPrice, el.calcStopLoss, el.calcTarget1].forEach(inp => {
        if (!inp) return;
        inp.addEventListener('input', () => {
            if (inp === el.calcRiskPct) syncRiskPresetPills();
            const ePrice = parseFloat(el.calcEntryPrice?.value) || 0;
            const slPrice = parseFloat(el.calcStopLoss?.value) || 0;
            if (ePrice > 0 && slPrice > 0 && Math.abs(ePrice - slPrice) > 0) {
                calculatePositionSizing();
            }
        });
    });
}

function syncScreenerFilterControls() {
    const filterPillsWrap = document.getElementById('filter-pills-container');
    const sortSelectorWrap = document.getElementById('sort-selector-wrap');
    const isCustomRsiSubtab = (state.mode === 'rsi') && (
        state.activeTab === 'industries' ||
        state.activeTab === 'sector_rotation' ||
        state.activeTab === 'rs_playbook'
    );
    const hidePills = (state.mode === 'vivek' || state.mode === 'zanger' || isCustomRsiSubtab);
    if (filterPillsWrap) {
        filterPillsWrap.classList.toggle('hidden', hidePills);
    }
    if (sortSelectorWrap) {
        sortSelectorWrap.classList.toggle('hidden', isCustomRsiSubtab);
    }
}

// Switch between Daily Swing, Momentum Screener, Intraday Momentum, and Pro Swing Portfolio modes
function setMode(newMode) {
    state.mode = newMode;
    if (state.scanPollTimer) {
        clearTimeout(state.scanPollTimer);
        state.scanPollTimer = null;
    }

    if (newMode === 'portfolio') {
        el.btnModeDaily.classList.remove('active');
        if (el.btnModeMomentum) el.btnModeMomentum.classList.remove('active');
        if (el.btnModeRsi) el.btnModeRsi.classList.remove('active');
        if (el.btnModeZanger) el.btnModeZanger.classList.remove('active');
        if (el.btnModeVivek) el.btnModeVivek.classList.remove('active');
        el.btnModeIntraday.classList.remove('active');
        el.btnModePortfolio.classList.add('active');

        if (el.screenerView) el.screenerView.classList.add('hidden');
        if (el.portfolioView) el.portfolioView.classList.remove('hidden');
        el.headerStrategySubtitle.textContent = 'Pro Swing Trader Portfolio & Real-Time Technical Engine';

        fetchPortfolioData(false);
        return;
    }

    // Returning to screener modes
    el.btnModePortfolio.classList.remove('active');
    if (el.portfolioView) el.portfolioView.classList.add('hidden');
    if (el.screenerView) el.screenerView.classList.remove('hidden');

    // Toggle sub-tabs depending on mode
    const tabCoreBtn = document.getElementById('tab-core-btn');
    const tabEnhancedBtn = document.getElementById('tab-enhanced-btn');
    const tabIndustriesBtn = document.getElementById('tab-industries-btn');
    const tabSectorRotationBtn = document.getElementById('tab-sector-rotation-btn');
    const tabRsPlaybookBtn = document.getElementById('tab-rs-playbook-btn');
    const tabZangerReadyBtn = document.getElementById('tab-zanger-ready-btn');
    const tabZangerBreakoutBtn = document.getElementById('tab-zanger-breakout-btn');
    const tabZangerAllBtn = document.getElementById('tab-zanger-all-btn');
    const tabZangerPlaybookBtn = document.getElementById('tab-zanger-playbook-btn');
    const tabVivekAllBtn = document.getElementById('tab-vivek-all-btn');
    const tabVivekV40Btn = document.getElementById('tab-vivek-v40-btn');
    const tabVivekHighestBtn = document.getElementById('tab-vivek-highest-btn');
    const tabVivekBestBtn = document.getElementById('tab-vivek-best-btn');
    const filterPillsWrap = document.getElementById('filter-pills-container');

    const hideAllExtraTabs = () => {
        [tabIndustriesBtn, tabSectorRotationBtn, tabRsPlaybookBtn, tabZangerReadyBtn, tabZangerBreakoutBtn, tabZangerAllBtn, tabZangerPlaybookBtn, tabVivekAllBtn, tabVivekV40Btn, tabVivekHighestBtn, tabVivekBestBtn].forEach(b => {
            if (b) b.classList.add('hidden');
        });
    };

    if (newMode === 'vivek') {
        hideAllExtraTabs();
        if (tabCoreBtn) tabCoreBtn.classList.add('hidden');
        if (tabEnhancedBtn) tabEnhancedBtn.classList.add('hidden');
        if (tabVivekAllBtn) tabVivekAllBtn.classList.remove('hidden');
        if (tabVivekV40Btn) tabVivekV40Btn.classList.remove('hidden');
        if (tabVivekHighestBtn) tabVivekHighestBtn.classList.remove('hidden');
        if (tabVivekBestBtn) tabVivekBestBtn.classList.remove('hidden');
        if (filterPillsWrap) filterPillsWrap.classList.add('hidden');
        if (!String(state.activeTab || '').startsWith('vivek_')) {
            state.activeTab = 'vivek_all';
        }
        el.strategyTabs.forEach(t => t.classList.toggle('active', t.dataset.tab === state.activeTab));
    } else if (newMode === 'zanger') {
        hideAllExtraTabs();
        if (tabCoreBtn) tabCoreBtn.classList.add('hidden');
        if (tabEnhancedBtn) tabEnhancedBtn.classList.add('hidden');
        if (tabZangerReadyBtn) tabZangerReadyBtn.classList.remove('hidden');
        if (tabZangerBreakoutBtn) tabZangerBreakoutBtn.classList.remove('hidden');
        if (tabZangerAllBtn) tabZangerAllBtn.classList.remove('hidden');
        if (tabZangerPlaybookBtn) tabZangerPlaybookBtn.classList.remove('hidden');
        if (filterPillsWrap) filterPillsWrap.classList.add('hidden');
        if (!String(state.activeTab || '').startsWith('zanger_')) {
            state.activeTab = 'zanger_ready';
        }
        el.strategyTabs.forEach(t => t.classList.toggle('active', t.dataset.tab === state.activeTab));
    } else if (newMode === 'rsi') {
        hideAllExtraTabs();
        if (tabCoreBtn) tabCoreBtn.classList.remove('hidden');
        if (tabEnhancedBtn) tabEnhancedBtn.classList.add('hidden');
        if (tabIndustriesBtn) tabIndustriesBtn.classList.remove('hidden');
        if (tabSectorRotationBtn) tabSectorRotationBtn.classList.remove('hidden');
        if (tabRsPlaybookBtn) tabRsPlaybookBtn.classList.remove('hidden');
        if (String(state.activeTab || '').startsWith('zanger_') || String(state.activeTab || '').startsWith('vivek_') || state.activeTab === 'enhanced') {
            state.activeTab = 'core';
            el.strategyTabs.forEach(t => t.classList.toggle('active', t.dataset.tab === 'core'));
        }
        syncScreenerFilterControls();
    } else {
        hideAllExtraTabs();
        if (tabCoreBtn) tabCoreBtn.classList.remove('hidden');
        if (tabEnhancedBtn) tabEnhancedBtn.classList.remove('hidden');
        if (state.activeTab === 'industries' || state.activeTab === 'sector_rotation' || state.activeTab === 'rs_playbook' || String(state.activeTab || '').startsWith('zanger_') || String(state.activeTab || '').startsWith('vivek_')) {
            state.activeTab = 'core';
            el.strategyTabs.forEach(t => t.classList.toggle('active', t.dataset.tab === 'core'));
        }
        syncScreenerFilterControls();
    }
    if (el.enhancedExplainer && state.activeTab !== 'enhanced') {
        el.enhancedExplainer.classList.add('hidden');
    }

    if (newMode === 'daily') {
        el.btnModeDaily.classList.add('active');
        if (el.btnModeMomentum) el.btnModeMomentum.classList.remove('active');
        if (el.btnModeRsi) el.btnModeRsi.classList.remove('active');
        if (el.btnModeZanger) el.btnModeZanger.classList.remove('active');
        if (el.btnModeVivek) el.btnModeVivek.classList.remove('active');
        el.btnModeIntraday.classList.remove('active');

        el.headerStrategySubtitle.textContent = 'Daily 50 EMA + Supertrend (10, 3) Swing Screener';
        el.bannerModeVal.textContent = 'Daily Swing Trading';
        if (el.bannerSetupVal) el.bannerSetupVal.textContent = 'Price vs 50 EMA + Supertrend (10, 3) | Full Swing Lookback';
        el.tabCoreLabel.textContent = 'Core Swing Setup (50 EMA + Supertrend 10,3)';
        el.signalsHeading.textContent = 'Nifty 500 Market Cap Triggers (Daily Timeframe)';
        el.signalsDesc.textContent = 'Real-time scan across NSE Nifty 500 with actionable entry feasibility';
        el.loadingText.textContent = 'Scanning Nifty 500 Indian Stocks (Daily)...';
        el.kpiTriggersLabel.textContent = 'Swing Crossovers';
        el.kpiTriggersSub.textContent = 'Swing triggers found';
        el.calcRiskPct.value = '1.0';
    } else if (newMode === 'momentum') {
        el.btnModeDaily.classList.remove('active');
        if (el.btnModeMomentum) el.btnModeMomentum.classList.add('active');
        if (el.btnModeRsi) el.btnModeRsi.classList.remove('active');
        if (el.btnModeZanger) el.btnModeZanger.classList.remove('active');
        if (el.btnModeVivek) el.btnModeVivek.classList.remove('active');
        el.btnModeIntraday.classList.remove('active');

        el.headerStrategySubtitle.textContent = 'Screener.in Momentum & Growth Strategy (All Qualified Stocks)';
        el.bannerModeVal.textContent = 'Fundamental + Technical Momentum (Full List)';
        if (el.bannerSetupVal) el.bannerSetupVal.textContent = 'Mcap > ₹500 Cr | Price > 200 DMA | 50 DMA > 200 DMA | Relative Strength > 80 | NP > ₹100 Cr & YoY Growth | Sales YoY Growth | ROCE > 15% | D/E < 1 | Vol > 10,000';
        el.tabCoreLabel.textContent = 'Screener.in Momentum Rules (Full List)';
        el.signalsHeading.textContent = 'All Qualified Momentum & Fundamental Growth Leaders';
        el.signalsDesc.innerHTML = 'Showing all qualified stocks directly from your saved Screener: <a href="https://www.screener.in/screens/4103939/momentum-stocks-by-mohammed-s-ali/" target="_blank" style="color: var(--accent-gold); font-weight: 600; text-decoration: underline;"><i class="fa-solid fa-arrow-up-right-from-square"></i> Momentum Stocks by Mohammed S Ali (Screener.in)</a>';
        el.loadingText.textContent = 'Scanning Screener.in Momentum Stocks (Full List)...';
        el.kpiTriggersLabel.textContent = 'Momentum Stocks';
        el.kpiTriggersSub.textContent = 'Qualified leaders found';
        el.calcRiskPct.value = '1.0';
        if (el.selectSort) {
            state.sortBy = 'rsi_desc';
            el.selectSort.value = 'rsi_desc';
        }
        const univText = document.getElementById('btn-universe-text');
        if (univText) univText.textContent = 'Refresh Screener.in';
    } else if (newMode === 'rsi') {
        el.btnModeDaily.classList.remove('active');
        if (el.btnModeMomentum) el.btnModeMomentum.classList.remove('active');
        if (el.btnModeRsi) el.btnModeRsi.classList.add('active');
        if (el.btnModeZanger) el.btnModeZanger.classList.remove('active');
        if (el.btnModeVivek) el.btnModeVivek.classList.remove('active');
        el.btnModeIntraday.classList.remove('active');

        el.headerStrategySubtitle.textContent = 'Relative Strength (> 80) & Fundamental Growth Screener (Avg Vol ≥ 100K/day)';
        el.bannerModeVal.textContent = 'Relative Strength (> 80) + Avg Vol ≥ 100K/day';
        if (el.bannerSetupVal) el.bannerSetupVal.textContent = 'Mcap > ₹500 Cr | Price > 10 | Price > 200 DMA | 50 DMA > 200 DMA | Relative Strength > 80 | NP > ₹100 Cr & YoY Growth | Sales YoY Growth | ROCE > 15% | D/E < 1 | Avg Daily Vol ≥ 100K';
        el.tabCoreLabel.textContent = 'All RS > 80 Stocks (Avg Vol ≥ 100K)';
        el.signalsHeading.textContent = 'Relative Strength (> 80) & Growth Leaders (Avg Vol ≥ 100K/day)';
        el.signalsDesc.innerHTML = 'Showing liquid RS (&gt; 80) stocks with <strong>20D Avg Volume ≥ 100,000 shares/day</strong> from Screener: <a href="https://www.screener.in/screens/4103939/momentum-stocks-by-mohammed-s-ali/" target="_blank" style="color: var(--accent-gold); font-weight: 600; text-decoration: underline;"><i class="fa-solid fa-arrow-up-right-from-square"></i> Momentum Stocks by Mohammed S Ali (Screener.in)</a>';
        el.loadingText.textContent = 'Scanning Screener.in Relative Strength (> 80) & Industry Leaders...';
        el.kpiTriggersLabel.textContent = 'RS > 80 Leaders';
        el.kpiTriggersSub.textContent = 'Relative Strength stocks found';
        el.calcRiskPct.value = '1.0';
        if (el.selectSort) {
            state.sortBy = 'rs_desc';
            el.selectSort.value = 'rs_desc';
        }
        const univText = document.getElementById('btn-universe-text');
        if (univText) univText.textContent = 'Refresh Screener.in';
    } else if (newMode === 'zanger') {
        el.btnModeDaily.classList.remove('active');
        if (el.btnModeMomentum) el.btnModeMomentum.classList.remove('active');
        if (el.btnModeRsi) el.btnModeRsi.classList.remove('active');
        if (el.btnModeZanger) el.btnModeZanger.classList.add('active');
        if (el.btnModeVivek) el.btnModeVivek.classList.remove('active');
        el.btnModeIntraday.classList.remove('active');

        el.headerStrategySubtitle.textContent = 'Dan Zanger ChartPattern.com System — Ready-to-Move Breakouts & Beginner-Safe Risk';
        el.bannerModeVal.textContent = 'Dan Zanger Breakout Lab (+5% Max Chase Cap & ≤ 6% Hard SL)';
        if (el.bannerSetupVal) el.bannerSetupVal.textContent = 'Cup & Handle | High Tight Flag | Ascending Triangle | Flat Base | Bull Flag + 30D Vol Surge + T1 (+15% Trim 30% -> Free Trade)';
        el.signalsHeading.textContent = 'Dan Zanger Ready-to-Move & Breakout Candidates';
        el.signalsDesc.innerHTML = 'Strict Chartpattern.com bases with exact <strong>Pivot Buy Price</strong>, <strong>≤ 6% Hard Stop-Loss</strong>, <strong>T1–T3 Profit Ladder</strong>, and <strong>Beginner 1% Risk Sizing</strong>.';
        el.loadingText.textContent = 'Scanning NSE Leaders for Dan Zanger Chart Bases (Cup & Handle, HTF, Flat Base, Triangles)...';
        el.kpiTriggersLabel.textContent = 'Zanger Bases Found';
        el.kpiTriggersSub.textContent = 'Coiled + triggered patterns';
        el.calcRiskPct.value = '1.0';
        if (el.selectSort) {
            state.sortBy = 'zanger_score_desc';
            el.selectSort.value = 'zanger_score_desc';
        }
        const univText = document.getElementById('btn-universe-text');
        if (univText) univText.textContent = 'Refresh Zanger Scan';
    } else if (newMode === 'vivek') {
        el.btnModeDaily.classList.remove('active');
        if (el.btnModeMomentum) el.btnModeMomentum.classList.remove('active');
        if (el.btnModeRsi) el.btnModeRsi.classList.remove('active');
        if (el.btnModeZanger) el.btnModeZanger.classList.remove('active');
        if (el.btnModeVivek) el.btnModeVivek.classList.add('active');
        el.btnModeIntraday.classList.remove('active');

        el.headerStrategySubtitle.textContent = 'Vivek Singhal Value Strategy — PSU vs Non-PSU, % Down from Top & 12Q Record Profits';
        el.bannerModeVal.textContent = 'Vivek Singhal Value (PSU & Non-PSU + Last 12Q Record Profits)';
        if (el.bannerSetupVal) el.bannerSetupVal.textContent = 'Separated into PSU & Non-PSU | Sorted by % Down from Top | Marks Highest Qtr Profit in Last 12 Quarters';
        el.signalsHeading.textContent = 'Vivek Singhal Value Investing — PSU vs Non-PSU Screener';
        el.signalsDesc.innerHTML = 'Companies from <a href="https://www.screener.in/screens/4183821/value-investing-style/" target="_blank" style="color: var(--accent-cyan); font-weight: 700; text-decoration: underline;"><i class="fa-solid fa-arrow-up-right-from-square"></i> Screener.in Value Investing Style (4183821)</a> split into <strong>PSU</strong> &amp; <strong>Non-PSU</strong>, sorted by <strong>% Down from Top</strong>, with <strong>Highest Profit in Last 12 Quarters</strong> marked.';
        el.loadingText.textContent = 'Classifying PSU vs Non-PSU, % Down from Top & Last 12 Quarters Profit History...';
        el.kpiTriggersLabel.textContent = 'Value Stocks';
        el.kpiTriggersSub.textContent = 'PSU + Non-PSU by % down from top';
        el.calcRiskPct.value = '1.0';
        if (el.selectSort) {
            state.sortBy = 'pct_down_desc';
            el.selectSort.value = 'pct_down_desc';
        }
        const univText = document.getElementById('btn-universe-text');
        if (univText) univText.textContent = 'Refresh Screener.in';
    } else {
        const univText = document.getElementById('btn-universe-text');
        if (univText) univText.textContent = 'Auto-Refresh Momentum Universe';
        el.btnModeDaily.classList.remove('active');
        if (el.btnModeMomentum) el.btnModeMomentum.classList.remove('active');
        if (el.btnModeRsi) el.btnModeRsi.classList.remove('active');
        if (el.btnModeZanger) el.btnModeZanger.classList.remove('active');
        if (el.btnModeVivek) el.btnModeVivek.classList.remove('active');
        el.btnModeIntraday.classList.add('active');

        el.headerStrategySubtitle.textContent = 'Intraday 200 EMA + Supertrend (10, 3) Momentum Screener';
        el.bannerModeVal.textContent = 'Intraday Momentum Trading';
        if (el.bannerSetupVal) el.bannerSetupVal.textContent = 'Intraday 15m Price vs 200 EMA + Supertrend (10, 3)';
        el.tabCoreLabel.textContent = 'Core Intraday Setup (200 EMA + Supertrend 10,3 - 15m)';
        el.signalsHeading.textContent = 'Nifty 500 Market Cap Intraday Triggers (15m Candles)';
        el.signalsDesc.textContent = 'Live intraday session triggers with 200 EMA breakout and suitability analysis';
        el.loadingText.textContent = 'Scanning Nifty 500 Indian Stocks (15m Intraday)...';
        el.kpiTriggersLabel.textContent = 'Intraday Triggers';
        el.kpiTriggersSub.textContent = 'Recent 15m bar breakouts';
        el.calcRiskPct.value = '0.5';
    }

    fetchScanData(false);
}

// Fetch Screener Data from API
async function fetchScanData(forceRefresh = false) {
    if (state.mode === 'portfolio') return;
    if (state.scanPollTimer) {
        clearTimeout(state.scanPollTimer);
        state.scanPollTimer = null;
    }
    const reqMode = state.mode;
    const reqId = ++state.activeScanReqId;
    let keepUpdatingLabel = false;

    state.isLoading = true;
    el.loadingSpinner.classList.remove('hidden');
    if (!state.signals || state.signals.length === 0) {
        el.signalsContainer.innerHTML = '';
    }
    el.emptyState.classList.add('hidden');
    el.btnRefresh.disabled = true;
    el.btnRefresh.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Scanning...';

    try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 20000);
        const url = `/api/scan?mode=${reqMode}&refresh=${forceRefresh}`;
        const resp = await fetch(url, { signal: controller.signal });
        clearTimeout(timeoutId);
        const data = await resp.json();

        // Ignore response if user switched mode while request was in flight
        if (state.mode !== reqMode || reqId !== state.activeScanReqId) return;

        state.signals = data.signals || [];
        state.industryLeaders = data.industry_leaders || [];
        state.topBloomingIndustry = data.top_blooming_industry || null;
        state.sectorRotation = data.sector_rotation || null;
        state.rsPlaybook = data.rs_playbook || null;
        state.zangerData = (reqMode === 'zanger') ? data : state.zangerData;
        state.vivekData = (reqMode === 'vivek') ? data : state.vivekData;
        state.summary = data.summary || {};

        // Update KPIs
        el.kpiTotalScanned.textContent = data.total_scanned_stocks || '500';
        el.kpiTotalTriggers.textContent = data.total_triggers_found || '0';
        el.kpiActionableCount.textContent = (state.summary.actionable_buys || 0) + (state.summary.actionable_sells || 0);
        el.kpiUnsuitableCount.textContent = state.summary.not_suitable || '0';
        el.kpiProCount.textContent = state.summary.pro_enhanced_picks || '0';
        if (data.timestamp && el.kpiTriggersSub) {
            el.kpiTriggersSub.textContent = `Updated: ${data.timestamp}`;
        }

        renderSignals();

        // If background worker is currently updating, show indicator and auto re-check
        if (data.is_updating) {
            keepUpdatingLabel = true;
            el.btnRefresh.innerHTML = '<i class="fa-solid fa-spinner fa-spin text-cyan"></i> Updating live prices...';
            state.scanPollTimer = setTimeout(() => {
                if (state.mode === reqMode) {
                    fetchScanData(false);
                }
            }, 6000);
        }
    } catch (err) {
        console.error('Scan Error:', err);
        if (!state.signals || state.signals.length === 0) {
            el.signalsContainer.innerHTML = `<div class="empty-container"><i class="fa-solid fa-triangle-exclamation empty-icon text-red"></i><div class="empty-title">Failed to fetch market data</div><div class="empty-desc">${err.message}</div></div>`;
        } else if (typeof showNotification === 'function') {
            showNotification('Network delay: displayed last cached scan.', 'warning');
        }
    } finally {
        state.isLoading = false;
        el.loadingSpinner.classList.add('hidden');
        el.btnRefresh.disabled = false;
        if (!keepUpdatingLabel) {
            el.btnRefresh.innerHTML = '<i class="fa-solid fa-rotate"></i> Refresh Scan';
        }
    }
}

// Render Signals List / Cards
function renderSignals() {
    if (state.mode === 'rsi' && state.activeTab === 'industries') {
        renderBloomingIndustries();
        return;
    }
    if (state.mode === 'rsi' && state.activeTab === 'sector_rotation') {
        renderSectorRotation();
        return;
    }
    if (state.mode === 'rsi' && state.activeTab === 'rs_playbook') {
        renderRsPlaybookScreener();
        return;
    }
    if (state.mode === 'zanger') {
        renderZangerSection();
        return;
    }
    if (state.mode === 'vivek') {
        renderVivekSection();
        return;
    }

    let filtered = [...state.signals];

    // Defensive deduplication by symbol: exactly 1 card per stock
    const seenSymbols = new Set();
    filtered = filtered.filter(s => {
        if (!s.symbol || seenSymbols.has(s.symbol)) return false;
        seenSymbols.add(s.symbol);
        return true;
    });

    // Filter by Strategy Tab (Enhanced Pro vs Core)
    // Note: Momentum and RSI modes display all qualified screen leaders across tabs
    if (state.activeTab === 'enhanced' && state.mode !== 'momentum' && state.mode !== 'rsi') {
        filtered = filtered.filter(s => s.enhanced_option && s.enhanced_option.vol_confirmed);
    }

    // Filter by Filter Pill
    if (state.activeFilter === 'actionable') {
        filtered = filtered.filter(s => s.is_actionable);
    } else if (state.activeFilter === 'not_suitable') {
        filtered = filtered.filter(s => !s.is_actionable);
    } else if (state.activeFilter === 'flagged') {
        filtered = filtered.filter(s => s.is_flagged);
    } else if (state.activeFilter === 'BUY') {
        filtered = filtered.filter(s => s.signal_type === 'BUY');
    } else if (state.activeFilter === 'SELL') {
        filtered = filtered.filter(s => s.signal_type === 'SELL');
    }

    // Filter by Search Query
    if (state.searchQuery) {
        filtered = filtered.filter(s =>
            s.symbol.toLowerCase().includes(state.searchQuery) ||
            s.name.toLowerCase().includes(state.searchQuery) ||
            s.sector.toLowerCase().includes(state.searchQuery)
        );
    }

    // User Sort Order Application
    if (state.sortBy === 'rs_desc') {
        filtered.sort((a, b) => (parseFloat(b.rs_rating) || 0) - (parseFloat(a.rs_rating) || 0) || (parseFloat(b.rs_composite) || 0) - (parseFloat(a.rs_composite) || 0));
    } else if (state.sortBy === 'rs_asc') {
        filtered.sort((a, b) => (parseFloat(a.rs_rating) || 0) - (parseFloat(b.rs_rating) || 0) || (parseFloat(a.rs_composite) || 0) - (parseFloat(b.rs_composite) || 0));
    } else if (state.sortBy === 'rs_comp_desc') {
        filtered.sort((a, b) => (parseFloat(b.rs_composite !== undefined ? b.rs_composite : b.roc60) || -999) - (parseFloat(a.rs_composite !== undefined ? a.rs_composite : a.roc60) || -999));
    } else if (state.sortBy === 'rs_comp_asc') {
        filtered.sort((a, b) => (parseFloat(a.rs_composite !== undefined ? a.rs_composite : a.roc60) || 0) - (parseFloat(b.rs_composite !== undefined ? b.rs_composite : b.roc60) || 0));
    } else if (state.sortBy === 'day_chg_desc') {
        filtered.sort((a, b) => (parseFloat(b.day_chg_pct) || -999) - (parseFloat(a.day_chg_pct) || -999));
    } else if (state.sortBy === 'week_chg_desc') {
        filtered.sort((a, b) => (parseFloat(b.week_chg_pct) || -999) - (parseFloat(a.week_chg_pct) || -999));
    } else if (state.sortBy === 'zanger_score_desc') {
        filtered.sort((a, b) => (parseFloat(b.zanger_score) || 0) - (parseFloat(a.zanger_score) || 0));
    } else if (state.sortBy === 'pivot_near') {
        filtered.sort((a, b) => Math.abs(parseFloat(a.pct_from_pivot) || 99) - Math.abs(parseFloat(b.pct_from_pivot) || 99));
    } else if (state.sortBy === 'roc60_desc') {
        filtered.sort((a, b) => (parseFloat(b.roc60 !== undefined ? b.roc60 : b.roc20) || -999) - (parseFloat(a.roc60 !== undefined ? a.roc60 : a.roc20) || -999));
    } else if (state.sortBy === 'roc20_desc') {
        filtered.sort((a, b) => (parseFloat(b.roc20) || -999) - (parseFloat(a.roc20) || -999));
    } else if (state.sortBy === 'rsi_near_50') {
        filtered.sort((a, b) => {
            const rsiA = parseFloat(a.daily_rsi !== undefined ? a.daily_rsi : a.rsi14) || 50;
            const rsiB = parseFloat(b.daily_rsi !== undefined ? b.daily_rsi : b.rsi14) || 50;
            return Math.abs(rsiA - 50.0) - Math.abs(rsiB - 50.0);
        });
    } else if (state.sortBy === 'rsi_desc') {
        filtered.sort((a, b) => (parseFloat(b.rsi14 || b.daily_rsi) || 0) - (parseFloat(a.rsi14 || a.daily_rsi) || 0));
    } else if (state.sortBy === 'rsi_asc') {
        filtered.sort((a, b) => (parseFloat(a.rsi14 || a.daily_rsi) || 0) - (parseFloat(b.rsi14 || b.daily_rsi) || 0));
    } else if (state.sortBy === 'rsi_weekly_desc') {
        filtered.sort((a, b) => (parseFloat(b.weekly_rsi) || 0) - (parseFloat(a.weekly_rsi) || 0));
    } else if (state.sortBy === 'rsi_monthly_desc') {
        filtered.sort((a, b) => (parseFloat(b.monthly_rsi) || 0) - (parseFloat(a.monthly_rsi) || 0));
    } else if (state.sortBy === 'roce_desc') {
        filtered.sort((a, b) => ((b.fundamentals ? b.fundamentals.roce : 0) - (a.fundamentals ? a.fundamentals.roce : 0)));
    } else if (state.sortBy === 'np_growth_desc') {
        filtered.sort((a, b) => ((b.fundamentals ? b.fundamentals.np_growth_pct : 0) - (a.fundamentals ? a.fundamentals.np_growth_pct : 0)));
    } else if (state.sortBy === 'sales_growth_desc') {
        filtered.sort((a, b) => ((b.fundamentals ? b.fundamentals.sales_growth_pct : 0) - (a.fundamentals ? a.fundamentals.sales_growth_pct : 0)));
    } else if (state.sortBy === 'price_desc') {
        filtered.sort((a, b) => (parseFloat(b.current_price) || 0) - (parseFloat(a.current_price) || 0));
    } else if (state.sortBy === 'price_asc') {
        filtered.sort((a, b) => (parseFloat(a.current_price) || 0) - (parseFloat(b.current_price) || 0));
    }

    el.signalsContainer.innerHTML = '';

    if (filtered.length === 0) {
        el.emptyState.classList.remove('hidden');
        return;
    }
    el.emptyState.classList.add('hidden');

    filtered.forEach(s => {
        const card = createSignalCard(s);
        el.signalsContainer.appendChild(card);
    });
}

// Render Blooming Industries & Leaders View inside Relative Strength tab
function renderBloomingIndustries() {
    let groups = [...(state.industryLeaders || [])];
    el.signalsContainer.innerHTML = '';

    if (groups.length === 0) {
        el.emptyState.classList.remove('hidden');
        return;
    }
    el.emptyState.classList.add('hidden');

    // Apply Search Filter (matches Industry name OR any stock symbol/name inside it)
    if (state.searchQuery) {
        groups = groups.filter(g =>
            (g.industry || '').toLowerCase().includes(state.searchQuery) ||
            (g.stocks || []).some(st =>
                (st.symbol || '').toLowerCase().includes(state.searchQuery) ||
                (st.name || '').toLowerCase().includes(state.searchQuery)
            )
        );
    }

    // Apply Industry Sort Mode
    if (state.industrySortBy === 'avg_rs') {
        groups.sort((a, b) => b.avg_rs_rating - a.avg_rs_rating || b.avg_roc60 - a.avg_roc60);
    } else if (state.industrySortBy === 'breadth') {
        groups.sort((a, b) => b.stock_count - a.stock_count || b.avg_rs_rating - a.avg_rs_rating);
    } else if (state.industrySortBy === 'roc60') {
        groups.sort((a, b) => b.avg_roc60 - a.avg_roc60 || b.avg_rs_rating - a.avg_rs_rating);
    } else {
        groups.sort((a, b) => b.bloom_score - a.bloom_score || b.avg_rs_rating - a.avg_rs_rating);
    }

    const top = groups[0] || {};
    const topLdr = top.leader || {};

    let html = `
        <!-- #1 Blooming Industry Hero Spotlight -->
        <div class="rs-bloom-hero">
            <div class="rs-bloom-hero-main">
                <div class="rs-bloom-pill"><i class="fa-solid fa-fire-flame-curved"></i> #1 BLOOMING INDUSTRY RIGHT NOW</div>
                <h2 class="rs-bloom-title">${escHtml(top.industry || '--')}</h2>
                <div class="rs-bloom-stats">
                    <span><strong>${top.stock_count || 0}</strong> RS &gt; 80 Stocks</span>
                    <span>&bull;</span>
                    <span>Bloom Score: <strong class="text-gold">${top.bloom_score || 0}</strong></span>
                    <span>&bull;</span>
                    <span>Avg RS Rating: <strong class="text-green">${top.avg_rs_rating || 0}</strong></span>
                    <span>&bull;</span>
                    <span>Avg 3M Return: <strong class="${(top.avg_roc60 || 0) >= 0 ? 'text-green' : 'text-red'}">${(top.avg_roc60 || 0) >= 0 ? '+' : ''}${top.avg_roc60 || 0}%</strong></span>
                </div>
            </div>
            <div class="rs-bloom-leader-box">
                <div class="rs-leader-tag"><i class="fa-solid fa-crown text-gold"></i> #1 INDUSTRY LEADER</div>
                <div class="rs-leader-name-row">
                    <span class="rs-leader-sym">${escHtml(topLdr.symbol || '--')}</span>
                    <span class="badge badge-success" style="font-size:0.7rem;">RS ${topLdr.rs_rating || '--'}</span>
                </div>
                <div class="rs-leader-sub">${escHtml(topLdr.name || '')} &bull; ₹${Number(topLdr.current_price || 0).toLocaleString('en-IN')}</div>
                <div class="rs-leader-metrics">
                    <span class="${(topLdr.roc60 || 0) >= 0 ? 'text-green' : 'text-red'}">3M: ${(topLdr.roc60 || 0) >= 0 ? '+' : ''}${topLdr.roc60 || 0}%</span>
                    <span>1M: ${(topLdr.roc20 || 0) >= 0 ? '+' : ''}${topLdr.roc20 || 0}%</span>
                    <span>RSI: ${topLdr.rsi14 || '--'}</span>
                </div>
            </div>
        </div>

        <!-- Industry Ranking Controls -->
        <div class="rs-ind-toolbar">
            <div class="rs-ind-toolbar-title">
                <i class="fa-solid fa-layer-group text-cyan"></i> <strong>${groups.length} Blooming Industries</strong> (RS &amp; 3M RS ranked vs ${(state.rsPlaybook && state.rsPlaybook.rs_universe && state.rsPlaybook.rs_universe.universe_size) ? Number(state.rsPlaybook.rs_universe.universe_size).toLocaleString('en-IN') : '1,700+'} NSE &gt; ₹500 Cr stocks)
            </div>
            <div class="rs-ind-sort-pills">
                <button class="pill ${state.industrySortBy === 'bloom_score' ? 'active' : ''}" data-indsort="bloom_score">Bloom Score (Strength + Breadth)</button>
                <button class="pill ${state.industrySortBy === 'avg_rs' ? 'active' : ''}" data-indsort="avg_rs">Highest Avg RS Rating</button>
                <button class="pill ${state.industrySortBy === 'roc60' ? 'active' : ''}" data-indsort="roc60">Strongest 3M Momentum</button>
                <button class="pill ${state.industrySortBy === 'breadth' ? 'active' : ''}" data-indsort="breadth">Most Stocks (Breadth)</button>
            </div>
        </div>
    `;

    html += groups.map((g, idx) => {
        const ldr = g.leader || {};
        const mcapLdr = g.mcap_leader;
        const displayRank = idx + 1;

        return `
            <div class="rs-industry-card ${displayRank === 1 ? 'rs-industry-top' : ''}">
                <div class="rs-ind-card-header">
                    <div class="rs-ind-title-group">
                        <span class="rs-ind-rank">#${displayRank}</span>
                        <div>
                            <h3 class="rs-ind-name">${escHtml(g.industry)}</h3>
                            <div class="rs-ind-substats">
                                <span class="badge badge-cyan" style="font-size:0.7rem;">${g.stock_count} Qualified Stocks</span>
                                <span>Bloom Score: <strong class="text-gold">${g.bloom_score}</strong></span>
                                <span>Avg RS: <strong class="text-green">${g.avg_rs_rating}</strong></span>
                                <span>Avg 1M: <strong class="${g.avg_roc20 >= 0 ? 'text-green' : 'text-red'}">${g.avg_roc20 >= 0 ? '+' : ''}${g.avg_roc20}%</strong></span>
                                <span>Avg 3M: <strong class="${g.avg_roc60 >= 0 ? 'text-green' : 'text-red'}">${g.avg_roc60 >= 0 ? '+' : ''}${g.avg_roc60}%</strong></span>
                                <span>Avg ROCE: <strong>${g.avg_roce}%</strong></span>
                            </div>
                        </div>
                    </div>
                    <button class="btn btn-secondary btn-sm btn-filter-industry" data-industry="${escHtml(g.industry)}">
                        <i class="fa-solid fa-filter"></i> Show All ${g.stock_count} Cards
                    </button>
                </div>

                <!-- Highlighted Leader Strip -->
                <div class="rs-ind-leader-strip">
                    <div class="rs-leader-badge-col">
                        <span class="badge badge-warning" style="font-size:0.72rem;"><i class="fa-solid fa-trophy"></i> #1 RS LEADER</span>
                        <strong class="rs-ldr-sym">${escHtml(ldr.symbol)}</strong>
                        <span class="rs-ldr-fullname">${escHtml(ldr.name)}</span>
                        <span class="rs-ldr-subind">(${escHtml(ldr.sub_industry || g.industry)})</span>
                    </div>
                    <div class="rs-leader-stats-col">
                        <span>CMP: <strong>₹${Number(ldr.current_price || 0).toLocaleString('en-IN')}</strong></span>
                        <span>RS: <strong class="text-green">${ldr.rs_rating}</strong></span>
                        <span>1M: <strong class="${(ldr.roc20 || 0) >= 0 ? 'text-green' : 'text-red'}">${(ldr.roc20 || 0) >= 0 ? '+' : ''}${ldr.roc20}%</strong></span>
                        <span>3M: <strong class="${(ldr.roc60 || 0) >= 0 ? 'text-green' : 'text-red'}">${(ldr.roc60 || 0) >= 0 ? '+' : ''}${ldr.roc60}%</strong></span>
                        <span>RSI: <strong>${ldr.rsi14}</strong></span>
                        <span>ROCE: <strong class="text-cyan">${ldr.roce}%</strong></span>
                        <button class="btn btn-primary btn-xs btn-rs-chart" data-symbol="${escHtml(ldr.symbol)}">
                            <i class="fa-solid fa-chart-candlestick"></i> Chart
                        </button>
                    </div>
                    ${mcapLdr ? `
                        <div class="rs-bellwether-note">
                            <i class="fa-solid fa-building-columns text-cyan"></i> <strong>Largest Bellwether:</strong> ${escHtml(mcapLdr.symbol)} (MCap ₹${Number(mcapLdr.mcap || 0).toLocaleString('en-IN')} Cr &bull; RS ${mcapLdr.rs_rating} &bull; 3M ${mcapLdr.roc60 >= 0 ? '+' : ''}${mcapLdr.roc60}% &bull; RSI ${mcapLdr.rsi14})
                        </div>
                    ` : ''}
                </div>

                <!-- Ranked Stocks Inside This Industry -->
                <div class="rs-ind-table-wrap">
                    <table class="rs-ind-table">
                        <thead>
                            <tr>
                                <th>#</th>
                                <th>Stock</th>
                                <th>Sub-Industry</th>
                                <th>CMP (₹)</th>
                                <th>RS Rating</th>
                                <th>1M %</th>
                                <th>3M %</th>
                                <th>vs Nifty (3M)</th>
                                <th>RSI</th>
                                <th>ROCE %</th>
                                <th>Chart</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${(g.stocks || []).map((st, sIdx) => `
                                <tr class="${sIdx === 0 ? 'rs-row-leader' : ''}">
                                    <td>${sIdx === 0 ? '<i class="fa-solid fa-crown text-gold" title="Industry Leader"></i>' : sIdx + 1}</td>
                                    <td><strong>${escHtml(st.symbol)}</strong> <small class="rs-row-name">${escHtml(st.name)}</small></td>
                                    <td><small>${escHtml(st.sub_industry || g.industry)}</small></td>
                                    <td>₹${Number(st.current_price || 0).toLocaleString('en-IN')}</td>
                                    <td><span class="badge badge-success" style="font-size:0.68rem;" title="Rank #${st.nse_rank || '--'}/${st.nse_universe_size || '--'} NSE > ₹500 Cr">${st.rs_rating}${st.rs_3m_rating ? ` / 3M:${st.rs_3m_rating}` : ''}</span></td>
                                    <td class="${st.roc20 >= 0 ? 'text-green' : 'text-red'}">${st.roc20 >= 0 ? '+' : ''}${st.roc20}%</td>
                                    <td class="${st.roc60 >= 0 ? 'text-green' : 'text-red'}">${st.roc60 >= 0 ? '+' : ''}${st.roc60}%</td>
                                    <td class="${st.rs_vs_nifty_3m >= 0 ? 'text-cyan' : 'text-red'}">${st.rs_vs_nifty_3m >= 0 ? '+' : ''}${st.rs_vs_nifty_3m}%</td>
                                    <td>${st.rsi14}</td>
                                    <td>${st.roce}%</td>
                                    <td>
                                        <button class="btn btn-secondary btn-xs btn-rs-chart" data-symbol="${escHtml(st.symbol)}">
                                            <i class="fa-solid fa-chart-line"></i>
                                        </button>
                                    </td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                </div>
            </div>
        `;
    }).join('');

    el.signalsContainer.innerHTML = html;

    // Bind Industry View Events
    el.signalsContainer.querySelectorAll('[data-indsort]').forEach(btn => {
        btn.addEventListener('click', () => {
            state.industrySortBy = btn.dataset.indsort;
            renderBloomingIndustries();
        });
    });

    el.signalsContainer.querySelectorAll('.btn-filter-industry').forEach(btn => {
        btn.addEventListener('click', () => {
            const ind = btn.dataset.industry || '';
            state.activeTab = 'core';
            el.strategyTabs.forEach(t => t.classList.toggle('active', t.dataset.tab === 'core'));
            if (el.inputSearch) {
                el.inputSearch.value = ind;
                state.searchQuery = ind.toLowerCase();
            }
            renderSignals();
        });
    });

    el.signalsContainer.querySelectorAll('.btn-rs-chart').forEach(btn => {
        btn.addEventListener('click', () => {
            const sym = btn.dataset.symbol;
            const match = state.signals.find(x => x.symbol === sym) || sym;
            openChartModal(match);
        });
    });
}

// Render RS Playbook Screener (O'Neil + Weinstein + Minervini Enter/Pullback + Portfolio Exit Coach)
function renderRsPlaybookScreener() {
    const pb = state.rsPlaybook || {};
    const bench = pb.benchmark || {};
    const regime = pb.market_regime || {};
    const rsUni = pb.rs_universe || {};
    const leadingSecs = pb.leading_sectors || [];
    const nicheSecs = pb.niche_sectors || [];
    const laggingSecs = pb.lagging_sectors || [];
    const enterAll = pb.enter_now || [];
    const pullbackAll = pb.wait_pullback || [];
    const rules = pb.rules || [];
    el.emptyState.classList.add('hidden');

    const filterRows = (rows, { applyTop2 = false, ignorePos3m = false, ignoreInstVol = false, ignoreTier = false, ignoreNiche = false } = {}) => {
        let out = [...rows];
        if (!ignoreNiche && !state.rsPlaybookIncludeNiche) {
            out = out.filter(x => !x.is_niche_sector);
        }
        if (!ignoreTier && state.rsPlaybookTierOnly) {
            out = out.filter(x => Number(x.sector_tier_rank || 0) >= 2);
        }
        if (state.rsPlaybookSector && state.rsPlaybookSector !== 'ALL') {
            out = out.filter(x => x.sector === state.rsPlaybookSector);
        }
        if (!ignorePos3m && state.rsPlaybookPos3mOnly) {
            out = out.filter(x => Number(x.rs_vs_nifty_3m || 0) > 0);
        }
        if (!ignoreInstVol && state.rsPlaybookInstVolOnly) {
            out = out.filter(x => Number(x.volume_ratio || 0) >= 1.3);
        }
        if (applyTop2) {
            out = out.filter(x => Number(x.sector_rank || 99) <= 2);
        }
        if (state.searchQuery) {
            out = out.filter(x =>
                (x.symbol || '').toLowerCase().includes(state.searchQuery) ||
                (x.name || '').toLowerCase().includes(state.searchQuery) ||
                (x.sector || '').toLowerCase().includes(state.searchQuery)
            );
        }
        return out;
    };

    const enterBaseList = filterRows(enterAll, { applyTop2: false });
    const enterList = filterRows(enterAll, { applyTop2: Boolean(state.rsPlaybookTop2Only) });
    const pullbackList = filterRows(pullbackAll, { applyTop2: false });
    const top2EnterCount = enterBaseList.filter(x => Number(x.sector_rank || 99) <= 2).length;
    const pos3mEnterCount = filterRows(enterAll, { applyTop2: Boolean(state.rsPlaybookTop2Only), ignorePos3m: true }).filter(x => Number(x.rs_vs_nifty_3m || 0) > 0).length;
    const instVolEnterCount = filterRows(enterAll, { applyTop2: Boolean(state.rsPlaybookTop2Only), ignoreInstVol: true }).filter(x => Number(x.volume_ratio || 0) >= 1.3).length;
    const tierAEnterCount = filterRows(enterAll, { applyTop2: Boolean(state.rsPlaybookTop2Only), ignoreTier: true }).filter(x => Number(x.sector_tier_rank || 0) >= 2).length;
    const nicheEnterCount = enterAll.filter(x => Boolean(x.is_niche_sector)).length;

    // Ensure all portfolios list is loaded so user can select any portfolio inside RS Playbook
    const allPorts = portfolioState.allPortfolios || [];
    if (allPorts.length === 0 && !state.rsPlaybookPortfoliosListLoading) {
        state.rsPlaybookPortfoliosListLoading = true;
        fetchPortfoliosList()
            .then(() => {
                state.rsPlaybookPortfoliosListLoading = false;
                if (state.mode === 'rsi' && state.activeTab === 'rs_playbook') {
                    renderRsPlaybookScreener();
                }
            })
            .catch(() => { state.rsPlaybookPortfoliosListLoading = false; });
    }

    // Resolve which portfolio is selected inside RS Playbook
    let selectedPid = state.rsPlaybookPortfolioId;
    if (!selectedPid || (selectedPid !== 'ALL' && allPorts.length > 0 && !allPorts.some(p => p.id === selectedPid))) {
        selectedPid = portfolioState.activePortfolioId || (allPorts[0] && allPorts[0].id) || 'default';
    }

    // Fetch missing portfolio data in background (supports single portfolio OR 'ALL')
    if (selectedPid === 'ALL') {
        const missing = allPorts.filter(p => !state.rsPlaybookPortfolioCache[p.id]);
        if (missing.length > 0 && !state.rsPlaybookPortfolioLoading) {
            state.rsPlaybookPortfolioLoading = true;
            Promise.all(
                missing.map(p =>
                    fetch(`/api/portfolio?portfolio_id=${encodeURIComponent(p.id)}&refresh=false`)
                        .then(r => r.json())
                        .then(d => ({ pid: p.id, data: d }))
                        .catch(() => ({ pid: p.id, data: null }))
                )
            ).then(results => {
                results.forEach(({ pid, data }) => {
                    if (data && data.status === 'success') {
                        state.rsPlaybookPortfolioCache[pid] = data;
                    }
                });
                state.rsPlaybookPortfolioLoading = false;
                if (state.mode === 'rsi' && state.activeTab === 'rs_playbook') {
                    renderRsPlaybookScreener();
                }
            }).catch(() => { state.rsPlaybookPortfolioLoading = false; });
        }
    } else if (!state.rsPlaybookPortfolioCache[selectedPid] && !state.rsPlaybookPortfolioLoading) {
        state.rsPlaybookPortfolioLoading = true;
        fetch(`/api/portfolio?portfolio_id=${encodeURIComponent(selectedPid)}&refresh=false`)
            .then(r => r.json())
            .then(d => {
                if (d && d.status === 'success') {
                    state.rsPlaybookPortfolioCache[selectedPid] = d;
                    if (selectedPid === portfolioState.activePortfolioId) {
                        portfolioState.data = d;
                    }
                }
                state.rsPlaybookPortfolioLoading = false;
                if (state.mode === 'rsi' && state.activeTab === 'rs_playbook') {
                    renderRsPlaybookScreener();
                }
            })
            .catch(() => { state.rsPlaybookPortfolioLoading = false; });
    }

    let portHoldings = [];
    let portName = 'Active Portfolio';
    if (selectedPid === 'ALL') {
        portName = 'All Portfolios';
        allPorts.forEach(p => {
            const pd = state.rsPlaybookPortfolioCache[p.id];
            if (pd && Array.isArray(pd.holdings)) {
                pd.holdings.forEach(h => {
                    portHoldings.push({
                        ...h,
                        _portfolio_id: p.id,
                        _portfolio_name: pd.portfolio_name || p.name || p.id,
                    });
                });
            }
        });
    } else {
        const pd = state.rsPlaybookPortfolioCache[selectedPid] || (selectedPid === portfolioState.activePortfolioId && portfolioState.holdings && portfolioState.holdings.length ? {
            portfolio_name: portfolioState.activePortfolioName,
            holdings: portfolioState.holdings,
        } : null);
        const meta = allPorts.find(p => p.id === selectedPid);
        portName = (pd && pd.portfolio_name) || (meta && meta.name) || 'Active Portfolio';
        if (pd && Array.isArray(pd.holdings)) {
            portHoldings = pd.holdings.map(h => ({
                ...h,
                _portfolio_id: selectedPid,
                _portfolio_name: portName,
            }));
        }
    }

    const totalHoldingsAll = allPorts.reduce((sum, p) => sum + Number(p.holdings_count || 0), 0);
    const saveTargetPid = selectedPid === 'ALL' ? (portfolioState.activePortfolioId || (allPorts[0] && allPorts[0].id) || 'default') : selectedPid;
    const saveTargetMeta = allPorts.find(p => p.id === saveTargetPid);
    const saveTargetName = (saveTargetMeta && saveTargetMeta.name) || portfolioState.activePortfolioName || 'Active Portfolio';
    const rsExits = portHoldings.filter(h => h.rs_exit_coach && h.rs_exit_coach.urgency === 'EXIT');
    const rsCautions = portHoldings.filter(h => h.rs_exit_coach && h.rs_exit_coach.urgency === 'CAUTION');

    let html = `
        <div class="zanger-top-suite">
            ${regime.status ? `
                <div class="zanger-regime-bar" style="margin-bottom:0.75rem;">
                    <div class="zanger-regime-left">
                        <div style="display:flex; align-items:center; gap:0.5rem; flex-wrap:wrap;">
                            <span class="badge ${regime.badge || 'badge-warning'}"><i class="fa-solid fa-gauge-high"></i> NIFTY 50 REGIME: ${escHtml(regime.status)}</span>
                            ${regime.nifty_close ? `
                                <span style="font-family:var(--font-mono); font-size:0.8rem; color:#fff;">
                                    NIFTY: <strong>₹${Number(regime.nifty_close).toLocaleString('en-IN')}</strong>
                                    (1D: <strong class="${(regime.nifty_1d_pct || 0) >= 0 ? 'text-green' : 'text-red'}">${(regime.nifty_1d_pct || 0) >= 0 ? '+' : ''}${regime.nifty_1d_pct}%</strong>,
                                    3M: <strong class="${(regime.nifty_3m_pct || 0) >= 0 ? 'text-green' : 'text-red'}">${(regime.nifty_3m_pct || 0) >= 0 ? '+' : ''}${regime.nifty_3m_pct || 0}%</strong>)
                                    &bull; 21 EMA: ₹${Number(regime.nifty_ema21 || 0).toLocaleString('en-IN')}
                                    &bull; 50 DMA: ₹${Number(regime.nifty_dma50 || 0).toLocaleString('en-IN')}
                                    &bull; Dist Days (20D): <strong>${regime.dist_days_20d || 0}</strong>
                                </span>
                            ` : ''}
                        </div>
                        <div class="zanger-regime-guide">
                            <i class="fa-solid fa-shield-halved text-gold"></i> <strong>Masters Size Rule (${regime.position_size_multiplier || 0.5}x):</strong> ${escHtml(regime.guidance || '')}
                        </div>
                    </div>
                </div>
            ` : ''}
            <div class="rs-rot-benchbar">
                <div class="rs-rot-bench-items">
                    <span><i class="fa-solid fa-chess-queen text-gold"></i> <strong>Nifty 1D:</strong> <strong class="${(bench.nifty_1d || 0) >= 0 ? 'text-green' : 'text-red'}">${(bench.nifty_1d || 0) >= 0 ? '+' : ''}${bench.nifty_1d || 0}%</strong></span>
                    <span>&bull;</span>
                    <span><strong>Nifty 1W:</strong> <strong class="${(bench.nifty_1w || 0) >= 0 ? 'text-green' : 'text-red'}">${(bench.nifty_1w || 0) >= 0 ? '+' : ''}${bench.nifty_1w || 0}%</strong></span>
                    <span>&bull;</span>
                    <span><strong>Nifty 3M:</strong> <strong class="${(bench.nifty_3m || 0) >= 0 ? 'text-green' : 'text-red'}">${(bench.nifty_3m || 0) >= 0 ? '+' : ''}${bench.nifty_3m || 0}%</strong></span>
                    <span>&bull;</span>
                    <span><i class="fa-solid fa-bolt text-green"></i> <strong>Enter Now:</strong> <strong class="text-green">${enterList.length}</strong>${state.rsPlaybookTop2Only ? ` <small class="text-muted">(Top 1-2/Sec of ${enterAll.length})</small>` : ''}</span>
                    <span>&bull;</span>
                    <span><i class="fa-solid fa-clock text-amber"></i> <strong>Wait 21 EMA Pullback:</strong> <strong class="text-amber">${pullbackList.length}</strong></span>
                    <span>&bull;</span>
                    <span><i class="fa-solid fa-triangle-exclamation text-red"></i> <strong>${escHtml(portName)} RS Exits:</strong> <strong class="text-red">${rsExits.length}</strong> Exit / <strong class="text-amber">${rsCautions.length}</strong> Caution</span>
                </div>
                <div style="font-size:0.74rem; color:var(--text-muted);">${rsUni.universe_size ? `RS vs ${Number(rsUni.universe_size).toLocaleString('en-IN')} NSE (MCap &gt; ₹${rsUni.mcap_filter_cr || 500} Cr)` : "O'Neil &bull; Weinstein &bull; Minervini &bull; Livermore RS Playbook"}</div>
            </div>

            <div class="rs-playbook-rules-grid">
                ${rules.map(r => `<div class="rs-rule-mini-card">${escHtml(r)}</div>`).join('')}
            </div>

            <div class="vivek-filter-bar" style="margin-bottom:0.5rem;">
                <div class="vivek-pill-group">
                    <span style="font-size:0.74rem; font-weight:700; color:var(--text-muted);"><i class="fa-solid fa-filter"></i> Filter List:</span>
                    <button class="pill ${state.rsPlaybookBucket === 'ALL' ? 'active' : ''}" data-rspb="ALL">All (${enterList.length + pullbackList.length})</button>
                    <button class="pill pill-12q ${state.rsPlaybookBucket === 'ENTER' ? 'active' : ''}" data-rspb="ENTER"><i class="fa-solid fa-bolt"></i> Enter Now Only (${enterList.length})</button>
                    <button class="pill ${state.rsPlaybookBucket === 'PULLBACK' ? 'active' : ''}" data-rspb="PULLBACK"><i class="fa-solid fa-clock"></i> Wait 21 EMA Pullback (${pullbackList.length})</button>
                    <button class="pill ${state.rsPlaybookTierOnly ? 'active' : ''}" id="btn-rspb-tier-a" title="Show only STRONGEST (A+) & STRONG (A) major sectors"><i class="fa-solid fa-medal"></i> Strongest / Strong (A+/A) Only (${tierAEnterCount})</button>
                    <button class="pill ${state.rsPlaybookPos3mOnly ? 'active' : ''}" id="btn-rspb-pos3m" title="Require positive 3-Month RS Alpha vs Nifty 50 (fresh quarterly leadership)"><i class="fa-solid fa-arrow-trend-up"></i> 3M RS Alpha &gt; 0 Only (${pos3mEnterCount})</button>
                    <button class="pill ${state.rsPlaybookInstVolOnly ? 'active' : ''}" id="btn-rspb-instvol" title="Require Institutional Volume surge >= 1.3x 20-day average"><i class="fa-solid fa-building-columns"></i> Inst. Vol &ge; 1.3x (${instVolEnterCount})</button>
                    ${nicheEnterCount > 0 ? `<button class="pill ${state.rsPlaybookIncludeNiche ? 'active' : ''}" id="btn-rspb-niche" title="Include small 1–2 stock Niche sectors inside Step 3/4"><i class="fa-solid fa-seedling"></i> Include Niche 1–2 Stocks (${nicheEnterCount})</button>` : ''}
                </div>
                ${state.rsPlaybookSector !== 'ALL' ? `<button class="btn btn-secondary btn-xs" id="btn-rspb-clear-sec">Clear Sector: ${escHtml(state.rsPlaybookSector)} &times;</button>` : ''}
            </div>
        </div>

        <!-- Step 1: Major Multi-Stock Leading Sectors (Rated Strongest/Strong/Moderate) vs Niche (1-2 Stocks) -->
        <div style="margin-bottom:1.1rem;">
            <div style="font-size:0.86rem; font-weight:800; color:#fff; margin-bottom:0.55rem; display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:0.4rem;">
                <span><i class="fa-solid fa-fire text-green"></i> Step 1 — Major Leading Sectors (&ge; 3 Stocks, Rated Strongest &rarr; Moderate)</span>
                ${laggingSecs.length ? `<small style="color:#f87171;">Avoid Lagging: ${laggingSecs.map(l => escHtml(l.sector) + ' (' + (l.week_alpha >= 0 ? '+' : '') + l.week_alpha + '% 1W Alpha)').join(' &bull; ')}</small>` : ''}
            </div>
            <div class="rs-sector-pills-wrap">
                ${leadingSecs.map(sec => `
                    <div class="rs-sector-box rs-tier-${sec.sector_tier_rank >= 3 ? 'aplus' : (sec.sector_tier_rank === 2 ? 'a' : 'b')} ${state.rsPlaybookSector === sec.sector ? 'selected' : ''}" data-rssec="${escHtml(sec.sector)}">
                        <div style="display:flex; justify-content:space-between; align-items:center; gap:0.4rem; margin-bottom:0.3rem; flex-wrap:wrap;">
                            <strong style="font-size:0.84rem; color:#fff;">${escHtml(sec.sector)} <small class="text-muted">(${sec.total_stocks})</small></strong>
                            <div style="display:flex; align-items:center; gap:0.25rem;">
                                <span class="badge ${escHtml(sec.sector_badge || 'badge-cyan')}" style="font-size:0.62rem;">${escHtml(sec.sector_rating || 'STRONG')}</span>
                                <span class="badge badge-neutral" style="font-size:0.6rem;">${sec.strength_score}/100</span>
                            </div>
                        </div>
                        <div style="font-size:0.74rem; color:var(--text-secondary); display:flex; flex-wrap:wrap; gap:0.5rem;">
                            <span>1W Alpha: <strong class="${sec.week_alpha >= 0 ? 'text-green' : 'text-amber'}">${sec.week_alpha >= 0 ? '+' : ''}${sec.week_alpha}%</strong> (${sec.up_week_breadth_pct}% up)</span>
                            <span>1D Alpha: <strong class="${sec.day_alpha >= 0 ? 'text-green' : 'text-amber'}">${sec.day_alpha >= 0 ? '+' : ''}${sec.day_alpha}%</strong> (${sec.up_today_breadth_pct}% up)</span>
                        </div>
                        <div style="font-size:0.72rem; color:var(--text-muted); margin-top:0.25rem; display:flex; justify-content:space-between; gap:0.4rem; flex-wrap:wrap;">
                            <span>1D Top Mover: <strong class="text-cyan">${escHtml(sec.daily_leader || '--')}</strong>${sec.next_mover ? ` &bull; Coiled: <strong class="text-gold">${escHtml(sec.next_mover)}</strong>` : ''}</span>
                            ${sec.is_dual_confirmed ? '<span class="text-green" style="font-weight:700;">DUAL 1D+1W</span>' : `<span>Avg RS: <strong>${sec.avg_rs_rating}</strong></span>`}
                        </div>
                    </div>
                `).join('')}
            </div>
            ${nicheSecs.length > 0 ? `
                <div class="rs-niche-strip">
                    <span class="rs-niche-label" title="Groups with only 1–2 stocks can show inflated 100% breadth from a single mover, so they are kept separate from major sectors.">
                        <i class="fa-solid fa-seedling text-muted"></i> <strong>Niche / Small Groups (1–2 Stocks — Separate):</strong>
                    </span>
                    ${nicheSecs.map(ns => `
                        <button type="button" class="rs-niche-chip ${state.rsPlaybookSector === ns.sector ? 'selected' : ''}" data-rssec="${escHtml(ns.sector)}" data-isniche="1">
                            <strong>${escHtml(ns.sector)}</strong> (${ns.total_stocks}) &bull; 1D <span class="${ns.day_alpha >= 0 ? 'text-green' : 'text-red'}">${ns.day_alpha >= 0 ? '+' : ''}${ns.day_alpha}%</span> &bull; 1W <span class="${ns.week_alpha >= 0 ? 'text-green' : 'text-red'}">${ns.week_alpha >= 0 ? '+' : ''}${ns.week_alpha}%</span>
                        </button>
                    `).join('')}
                </div>
            ` : ''}
        </div>

        <!-- Step 2: Live Portfolio RS Exit & Hold Rules Audit -->
        <div class="vivek-section-card psu-card" style="margin-bottom:1.25rem;">
            <div class="vivek-section-header psu" style="flex-wrap:wrap; gap:0.75rem;">
                <div class="vivek-section-title-wrap">
                    <i class="fa-solid fa-shield-halved text-amber" style="font-size:1.1rem;"></i>
                    <div>
                        <h3 class="vivek-section-title">Step 2 — Portfolio RS Exit &amp; Hold Rules (${escHtml(portName)} &bull; ${portHoldings.length} Holdings)</h3>
                        <div style="font-size:0.75rem; color:var(--text-secondary);">Checks each holding against RS &gt; 80, Sector Alpha, 21 EMA &amp; Supertrend so you know what to Hold vs Exit/Rotate</div>
                    </div>
                </div>
                <div class="rs-port-actions-wrap">
                    <select id="rspb-portfolio-select" class="sort-select rs-port-select" title="Select Portfolio for RS Exit Audit">
                        <option value="ALL" ${selectedPid === 'ALL' ? 'selected' : ''}>All Portfolios (${totalHoldingsAll})</option>
                        ${allPorts.map(p => `<option value="${escHtml(p.id)}" ${selectedPid === p.id ? 'selected' : ''}>${escHtml(p.name)} (${p.holdings_count || 0})</option>`).join('')}
                    </select>
                    <button class="btn btn-secondary btn-xs" id="btn-rspb-refresh-port" ${state.rsPlaybookPortfolioLoading ? 'disabled' : ''} title="Refresh Live Quotes &amp; RS Exit Audit">
                        <i class="fa-solid fa-rotate ${state.rsPlaybookPortfolioLoading ? 'fa-spin' : ''}"></i> Refresh Audit
                    </button>
                    <button class="btn btn-secondary btn-xs" id="btn-rspb-goto-portfolio"><i class="fa-solid fa-briefcase"></i> Open Portfolio Tab</button>
                </div>
            </div>
            ${allPorts.length > 0 ? `
                <div class="rs-port-selector-bar">
                    <span class="rs-port-selector-label"><i class="fa-solid fa-briefcase text-gold"></i> Select Portfolio:</span>
                    <button type="button" class="p-tab-pill rs-port-pill ${selectedPid === 'ALL' ? 'active' : ''}" data-rspb-pid="ALL">
                        <i class="fa-solid fa-layer-group"></i>
                        <span>All Portfolios</span>
                        <span class="p-tab-badge">${totalHoldingsAll}</span>
                    </button>
                    ${allPorts.map(p => `
                        <button type="button" class="p-tab-pill rs-port-pill ${selectedPid === p.id ? 'active' : ''}" data-rspb-pid="${escHtml(p.id)}">
                            <i class="fa-solid fa-briefcase"></i>
                            <span>${escHtml(p.name)}</span>
                            <span class="p-tab-badge">${p.holdings_count || 0}</span>
                        </button>
                    `).join('')}
                    <span class="rs-port-bookmark-note"><i class="fa-solid fa-bookmark text-gold"></i> Watchlist adds to: <strong>${escHtml(saveTargetName)}</strong></span>
                </div>
            ` : ''}
            ${state.rsPlaybookPortfolioLoading && portHoldings.length === 0 ? `
                <div style="padding:1.1rem; text-align:center; color:var(--text-secondary); font-size:0.84rem;"><i class="fa-solid fa-spinner fa-spin text-cyan"></i> Loading RS Exit Audit for ${escHtml(portName)}...</div>
            ` : portHoldings.length === 0 ? `
                <div style="padding:1rem; text-align:center; color:var(--text-muted); font-size:0.84rem;">No active holdings found in ${escHtml(portName)}. Select another portfolio pill above or add holdings in the Portfolio tab.</div>
            ` : `
                <div class="rs-ind-table-wrap">
                    <table class="rs-ind-table">
                        <thead>
                            <tr>
                                <th>Stock</th>
                                ${selectedPid === 'ALL' ? '<th>Portfolio</th>' : ''}
                                <th>CMP vs 21 EMA</th>
                                <th>RS Status</th>
                                <th>Supertrend</th>
                                <th>RS Theory Verdict</th>
                                <th>Action Guidance</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${portHoldings.map(h => {
                                const rc = h.rs_exit_coach || {};
                                const badgeCls = rc.badge === 'danger' ? 'badge-danger' : (rc.badge === 'warning' ? 'badge-warning' : 'badge-success');
                                return `
                                <tr class="${rc.urgency === 'EXIT' ? 'row-danger-tint' : ''}">
                                    <td><strong>${escHtml(h.symbol)}</strong><small class="rs-row-name">${escHtml(rc.sector || h.sector || '')}</small></td>
                                    ${selectedPid === 'ALL' ? `<td><span class="badge badge-cyan" style="font-size:0.66rem;">${escHtml(h._portfolio_name || '')}</span></td>` : ''}
                                    <td>₹${Number(h.current_price || 0).toLocaleString('en-IN')} <small class="rs-row-name">21 EMA ₹${Number(h.ema21 || 0).toLocaleString('en-IN')} (<strong class="${(h.dist_from_ema21_pct || 0) >= 0 ? 'text-green' : 'text-red'}">${(h.dist_from_ema21_pct || 0) >= 0 ? '+' : ''}${h.dist_from_ema21_pct || 0}%</strong>)</small></td>
                                    <td>${rc.rs_rating !== null && rc.rs_rating !== undefined ? `<span class="badge ${rc.in_rs_80 ? 'badge-success' : 'badge-warning'}" style="font-size:0.68rem;">RS ${rc.rs_rating}/99</span><small class="rs-row-name">${rc.rs_3m_rating ? `3M RS ${rc.rs_3m_rating}` : ''}${rc.nse_rank ? ` &bull; #${rc.nse_rank}/${rc.nse_universe_size || ''}` : ''}</small>` : `<span class="badge badge-neutral" style="font-size:0.68rem;">Outside RS &gt; 80</span>`}</td>
                                    <td><span class="${h.supertrend_dir === 1 ? 'text-green' : 'text-red'}" style="font-weight:700; font-size:0.76rem;">${h.supertrend_dir === 1 ? 'Bullish' : 'SELL'} (₹${h.trailing_sl})</span></td>
                                    <td><span class="badge ${badgeCls}" style="font-size:0.68rem;">${escHtml(rc.action || 'HOLD')}</span></td>
                                    <td style="font-size:0.74rem; color:var(--text-secondary); max-width:340px; white-space:normal;">${escHtml(rc.message || '')}</td>
                                </tr>
                                `;
                            }).join('')}
                        </tbody>
                    </table>
                </div>
            `}
        </div>
    `;

    const renderPlaybookTable = (title, subtitle, clsCard, clsHdr, iconHtml, rows, isPullback, headerExtraHtml = '') => `
        <div class="vivek-section-card ${clsCard}" style="margin-bottom:1.15rem;">
            <div class="vivek-section-header ${clsHdr}" style="flex-wrap:wrap; gap:0.6rem;">
                <div class="vivek-section-title-wrap">
                    ${iconHtml}
                    <div>
                        <h3 class="vivek-section-title">${escHtml(title)} (${rows.length})</h3>
                        <div style="font-size:0.75rem; color:var(--text-secondary);">${escHtml(subtitle)}</div>
                    </div>
                </div>
                ${headerExtraHtml}
            </div>
            ${rows.length === 0 ? `
                <div style="padding:1.2rem; text-align:center; color:var(--text-muted); font-size:0.84rem;">No stocks in this bucket match active filters.</div>
            ` : `
                <div class="rs-ind-table-wrap">
                    <table class="rs-ind-table">
                        <thead>
                            <tr>
                                <th>#</th>
                                <th>Stock &amp; Leading Sector</th>
                                <th>RS &amp; 3M Alpha</th>
                                <th>CMP (₹)</th>
                                <th>1D / 1W %</th>
                                <th>52W Gap</th>
                                <th>RSI / Inst. Vol</th>
                                <th>${isPullback ? 'True 21 EMA Pullback' : 'Entry / Hard SL (-6%)'}</th>
                                <th>T1 (+15%) / T2 (+25%)</th>
                                <th>Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${rows.map((st, i) => {
                                const rs3m = Number(st.rs_vs_nifty_3m || 0);
                                const volR = Number(st.volume_ratio || 1);
                                const isInst = volR >= 1.3;
                                const sRank = Number(st.sector_rank || 1);
                                const rankBadge = sRank === 1
                                    ? '<span class="badge badge-gold" style="font-size:0.58rem;">#1 LEADER</span>'
                                    : (sRank === 2 ? '<span class="badge badge-cyan" style="font-size:0.58rem;">#2 LEADER</span>' : `<span class="badge badge-neutral" style="font-size:0.58rem;">#${sRank} PEER</span>`);
                                return `
                                <tr class="${!isPullback ? 'vivek-row-12q' : ''}">
                                    <td><strong>${i + 1}</strong></td>
                                    <td>
                                        <strong>${escHtml(st.symbol)}</strong> ${rankBadge}
                                        <small class="rs-row-name">${escHtml(st.name)} &bull; <span class="text-cyan">${escHtml(st.sector)}</span> ${st.sector_rating ? `<span class="badge ${escHtml(st.sector_badge || 'badge-neutral')}" style="font-size:0.55rem;">${escHtml(st.sector_rating)}</span>` : ''}</small>
                                    </td>
                                    <td style="white-space:nowrap;">
                                        <span class="badge badge-success" style="font-size:0.7rem;" title="NSE Top 2500 (MCap > 500 Cr) Rank #${st.nse_rank || '--'}/${st.nse_universe_size || '--'}">RS ${st.rs_rating}${st.nse_rank ? ` (#${st.nse_rank})` : ''}</span>
                                        <small class="rs-row-name">3M RS: <strong>${st.rs_3m_rating || st.rs_rating}</strong> &bull; vs Nifty: <strong class="${rs3m > 0 ? 'text-green' : 'text-red'}">${rs3m >= 0 ? '+' : ''}${rs3m}%</strong></small>
                                    </td>
                                    <td>₹${Number(st.current_price || 0).toLocaleString('en-IN')}</td>
                                    <td style="white-space:nowrap;">
                                        <span class="${st.day_chg_pct >= 0 ? 'text-green' : 'text-red'}"><strong>${st.day_chg_pct >= 0 ? '+' : ''}${st.day_chg_pct}%</strong></span>
                                        <small class="rs-row-name">1W: <strong class="${st.week_chg_pct >= 0 ? 'text-green' : 'text-red'}">${st.week_chg_pct >= 0 ? '+' : ''}${st.week_chg_pct}%</strong></small>
                                    </td>
                                    <td>-${st.pct_from_52w_high}%</td>
                                    <td style="font-size:0.75rem; white-space:nowrap;">
                                        <div>RSI: <strong>${st.rsi14}</strong></div>
                                        <div>Vol: <strong class="${isInst ? 'text-gold' : ''}">${volR}x</strong> ${isInst ? '<span class="badge badge-gold" style="font-size:0.56rem;">INST. VOL</span>' : ''}</div>
                                    </td>
                                    <td style="font-size:0.75rem; white-space:nowrap;">
                                        ${isPullback
                                            ? `<div class="text-amber"><strong>21 EMA: ₹${Number(st.pullback_zone || 0).toLocaleString('en-IN')}</strong> <small>(+${Number(st.dist_from_ema21_pct || 0)}% ext)</small></div><div>Hard SL: <span class="text-red">₹${Number(st.hard_sl || 0).toLocaleString('en-IN')}</span></div>`
                                            : `<div class="text-green"><strong>Max Buy: ₹${Number(st.max_chase_price || 0).toLocaleString('en-IN')}</strong></div><div>SL: <strong class="text-red">₹${Number(st.hard_sl || 0).toLocaleString('en-IN')}</strong> (-${st.risk_pct}%)</div>`
                                        }
                                    </td>
                                    <td style="font-size:0.75rem; white-space:nowrap;">
                                        <div>T1: <strong class="text-green">₹${Number(st.target1 || 0).toLocaleString('en-IN')}</strong></div>
                                        <div>T2: <strong class="text-cyan">₹${Number(st.target2 || 0).toLocaleString('en-IN')}</strong></div>
                                    </td>
                                    <td style="white-space:nowrap;">
                                        <button class="btn btn-secondary btn-xs btn-rs-chart" data-symbol="${escHtml(st.symbol)}" title="Inspect Chart"><i class="fa-solid fa-chart-line"></i></button>
                                        <button class="btn btn-primary btn-xs btn-calc" data-symbol="${escHtml(st.symbol)}" data-price="${st.current_price}" data-sl="${st.hard_sl}" data-t1="${st.target1}" title="Size Position"><i class="fa-solid fa-calculator"></i></button>
                                        <button class="btn btn-gold btn-xs btn-rspb-watch" data-symbol="${escHtml(st.symbol)}" data-price="${isPullback ? st.pullback_zone : st.current_price}" data-sl="${st.hard_sl}" data-t1="${st.target1}" data-t2="${st.target2}" data-sector="${escHtml(st.sector)}" data-rs="${st.rs_rating}" title="Add to ${escHtml(saveTargetName)} Watchlist"><i class="fa-solid fa-bookmark"></i></button>
                                    </td>
                                </tr>
                            `;}).join('')}
                        </tbody>
                    </table>
                </div>
            `}
        </div>
    `;

    if (state.rsPlaybookBucket === 'ALL' || state.rsPlaybookBucket === 'ENTER') {
        const step3ToggleHtml = `
            <div class="rs-step-toggles">
                <button type="button" class="pill ${state.rsPlaybookTop2Only ? 'active pill-12q' : ''}" id="btn-rspb-top2-toggle" title="Hide Rank #3+ sympathy peers and show only the Top 1–2 leaders per sector">
                    <i class="fa-solid fa-crown"></i> Top 1–2 Leaders Per Sector Only (${top2EnterCount}/${enterBaseList.length})
                </button>
            </div>
        `;
        html += renderPlaybookTable(
            'Step 3 — Stocks to ENTER NOW (Coiled Leaders in Top Rotating Sectors)',
            state.rsPlaybookTop2Only
                ? 'Showing ONLY Top 1–2 Leaders per leading sector (Rank #3+ sympathy peers hidden) — RS >= 84, Supertrend Bullish, <= 12% below 52W High'
                : 'Showing ALL ranks in Top Leading Sectors — RS >= 84, Supertrend Bullish, <= 12% below 52W High, not extended (+4.5% cap)',
            'nonpsu-card',
            'non-psu',
            '<i class="fa-solid fa-bolt text-green" style="font-size:1.1rem;"></i>',
            enterList,
            false,
            step3ToggleHtml
        );
    }

    if (state.rsPlaybookBucket === 'ALL' || state.rsPlaybookBucket === 'PULLBACK') {
        html += renderPlaybookTable(
            'Step 4 — Extended Sector Leaders (DO NOT CHASE — Wait for True 21 EMA Pullback)',
            'Already up > +4.5% today or RSI > 71 — stalk pullback directly to each stock\'s live 21 EMA instead of buying vertical spikes',
            'v40-card',
            'v40',
            '<i class="fa-solid fa-clock text-amber" style="font-size:1.1rem;"></i>',
            pullbackList,
            true
        );
    }

    el.signalsContainer.innerHTML = html;

    const top2Btn = document.getElementById('btn-rspb-top2-toggle');
    if (top2Btn) {
        top2Btn.addEventListener('click', () => {
            state.rsPlaybookTop2Only = !state.rsPlaybookTop2Only;
            renderRsPlaybookScreener();
        });
    }

    const tierABtn = document.getElementById('btn-rspb-tier-a');
    if (tierABtn) {
        tierABtn.addEventListener('click', () => {
            state.rsPlaybookTierOnly = !state.rsPlaybookTierOnly;
            renderRsPlaybookScreener();
        });
    }

    const nicheBtn = document.getElementById('btn-rspb-niche');
    if (nicheBtn) {
        nicheBtn.addEventListener('click', () => {
            state.rsPlaybookIncludeNiche = !state.rsPlaybookIncludeNiche;
            renderRsPlaybookScreener();
        });
    }

    const pos3mBtn = document.getElementById('btn-rspb-pos3m');
    if (pos3mBtn) {
        pos3mBtn.addEventListener('click', () => {
            state.rsPlaybookPos3mOnly = !state.rsPlaybookPos3mOnly;
            renderRsPlaybookScreener();
        });
    }

    const instVolBtn = document.getElementById('btn-rspb-instvol');
    if (instVolBtn) {
        instVolBtn.addEventListener('click', () => {
            state.rsPlaybookInstVolOnly = !state.rsPlaybookInstVolOnly;
            renderRsPlaybookScreener();
        });
    }

    el.signalsContainer.querySelectorAll('[data-rssec]').forEach(box => {
        box.addEventListener('click', () => {
            const clicked = box.dataset.rssec;
            const isSelecting = (state.rsPlaybookSector !== clicked);
            state.rsPlaybookSector = isSelecting ? clicked : 'ALL';
            if (isSelecting && box.dataset.isniche === '1') {
                state.rsPlaybookIncludeNiche = true;
            }
            renderRsPlaybookScreener();
        });
    });

    const clrSec = document.getElementById('btn-rspb-clear-sec');
    if (clrSec) {
        clrSec.addEventListener('click', () => {
            state.rsPlaybookSector = 'ALL';
            renderRsPlaybookScreener();
        });
    }

    el.signalsContainer.querySelectorAll('[data-rspb]').forEach(btn => {
        btn.addEventListener('click', () => {
            state.rsPlaybookBucket = btn.dataset.rspb || 'ALL';
            renderRsPlaybookScreener();
        });
    });

    const selectPort = (newPid) => {
        if (!newPid) return;
        state.rsPlaybookPortfolioId = newPid;
        if (newPid !== 'ALL' && newPid !== portfolioState.activePortfolioId) {
            fetch('/api/portfolios/switch', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ portfolio_id: newPid }),
            }).then(r => r.json()).then(res => {
                if (res.success) {
                    portfolioState.activePortfolioId = res.active_portfolio_id;
                    portfolioState.activePortfolioName = res.name;
                    if (typeof renderPortfolioTabs === 'function') renderPortfolioTabs();
                }
            }).catch(() => {});
        }
        renderRsPlaybookScreener();
    };

    el.signalsContainer.querySelectorAll('[data-rspb-pid]').forEach(btn => {
        btn.addEventListener('click', () => selectPort(btn.dataset.rspbPid));
    });

    const portSelect = document.getElementById('rspb-portfolio-select');
    if (portSelect) {
        portSelect.addEventListener('change', () => selectPort(portSelect.value));
    }

    const refreshPortBtn = document.getElementById('btn-rspb-refresh-port');
    if (refreshPortBtn) {
        refreshPortBtn.addEventListener('click', async () => {
            if (state.rsPlaybookPortfolioLoading) return;
            state.rsPlaybookPortfolioLoading = true;
            renderRsPlaybookScreener();
            try {
                const targets = selectedPid === 'ALL' ? allPorts.map(p => p.id) : [selectedPid];
                const results = await Promise.all(
                    targets.map(pid =>
                        fetch(`/api/portfolio?portfolio_id=${encodeURIComponent(pid)}&refresh=true`)
                            .then(r => r.json())
                            .then(d => ({ pid, data: d }))
                            .catch(() => ({ pid, data: null }))
                    )
                );
                results.forEach(({ pid, data }) => {
                    if (data && data.status === 'success') {
                        state.rsPlaybookPortfolioCache[pid] = data;
                    }
                });
                if (typeof showNotification === 'function') {
                    showNotification(`Refreshed live RS Exit Audit for ${portName}`, 'success');
                }
            } finally {
                state.rsPlaybookPortfolioLoading = false;
                if (state.mode === 'rsi' && state.activeTab === 'rs_playbook') {
                    renderRsPlaybookScreener();
                }
            }
        });
    }

    const goPort = document.getElementById('btn-rspb-goto-portfolio');
    if (goPort) {
        goPort.addEventListener('click', async () => {
            if (selectedPid !== 'ALL' && selectedPid !== portfolioState.activePortfolioId) {
                await switchActivePortfolio(selectedPid);
            }
            if (typeof setMode === 'function') setMode('portfolio');
        });
    }

    el.signalsContainer.querySelectorAll('.btn-rs-chart').forEach(btn => {
        btn.addEventListener('click', () => {
            const sym = btn.dataset.symbol;
            const match = state.signals.find(x => x.symbol === sym) || sym;
            openChartModal(match);
        });
    });

    el.signalsContainer.querySelectorAll('.btn-calc').forEach(btn => {
        btn.addEventListener('click', () => {
            openCalcModal(btn.dataset.symbol, btn.dataset.price, btn.dataset.sl, btn.dataset.t1);
        });
    });

    el.signalsContainer.querySelectorAll('.btn-rspb-watch').forEach(btn => {
        btn.addEventListener('click', async () => {
            const d = btn.dataset;
            const pid = saveTargetPid || portfolioState.activePortfolioId || 'default';
            btn.disabled = true;
            try {
                const resp = await fetch('/api/portfolio/item', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        type: 'watchlist',
                        portfolio_id: pid,
                        symbol: d.symbol,
                        target_entry_price: parseFloat(d.price),
                        initial_sl: parseFloat(d.sl),
                        target1: parseFloat(d.t1),
                        target2: parseFloat(d.t2),
                        strategy_tag: 'RS_PLAYBOOK',
                        notes: `RS Playbook (${d.sector}, RS ${d.rs})`,
                    }),
                });
                const res = await resp.json();
                delete state.rsPlaybookPortfolioCache[pid];
                if (typeof showNotification === 'function') {
                    showNotification(res.message || res.error || `${d.symbol} added to ${saveTargetName} Watchlist`, res.success ? 'success' : 'warning');
                }
            } catch (e) {
                if (typeof showNotification === 'function') showNotification('Failed to add to Watchlist', 'danger');
            } finally {
                btn.disabled = false;
            }
        });
    });
}

// Render Daily & Weekly Sector Rotation View inside Relative Strength tab
function renderSectorRotation() {
    const rotData = state.sectorRotation || {};
    const bench = rotData.benchmark || {};
    let sectors = [...(rotData.sectors || [])];
    el.signalsContainer.innerHTML = '';

    if (sectors.length === 0) {
        el.emptyState.classList.add('hidden');
        el.signalsContainer.innerHTML = `
            <div class="empty-container">
                <i class="fa-solid fa-arrows-spin fa-spin empty-icon text-cyan"></i>
                <div class="empty-title">Loading Sector Rotation Data...</div>
                <div class="empty-desc">Click <strong>Refresh Scan</strong> above to calculate live Daily &amp; Weekly Sector Rotation across all RS &gt; 80 stocks.</div>
                <button class="btn btn-primary" style="margin-top: 1rem;" onclick="fetchScanData(true)">
                    <i class="fa-solid fa-rotate"></i> Refresh RS Rotation Now
                </button>
            </div>
        `;
        return;
    }
    el.emptyState.classList.add('hidden');

    // Search Filter (matches sector name or any stock symbol/name inside)
    if (state.searchQuery) {
        sectors = sectors.filter(sec =>
            (sec.sector || '').toLowerCase().includes(state.searchQuery) ||
            (sec.stocks || []).some(st =>
                (st.symbol || '').toLowerCase().includes(state.searchQuery) ||
                (st.name || '').toLowerCase().includes(state.searchQuery)
            )
        );
    }

    const win = state.rotationWindow || 'daily';
    const sortMode = state.rotationSortBy || 'score';
    const gainersOnly = state.rotationGainersOnly !== false;

    // Sort sectors based on selected timeframe (daily, weekly, both) & metric
    sectors.sort((a, b) => {
        if (win === 'weekly') {
            if (sortMode === 'breadth') return (b.up_week_breadth_pct - a.up_week_breadth_pct) || (b.up_week_count - a.up_week_count) || (b.avg_week_all - a.avg_week_all);
            if (sortMode === 'move') return (b.avg_week_all - a.avg_week_all) || (b.avg_week_gainers - a.avg_week_gainers);
            if (sortMode === 'alpha') return (b.week_alpha_vs_nifty - a.week_alpha_vs_nifty) || (b.weekly_rotation_score - a.weekly_rotation_score);
            return ((b.up_week_count > 0 ? 1 : 0) - (a.up_week_count > 0 ? 1 : 0)) || (b.weekly_rotation_score - a.weekly_rotation_score) || (b.avg_week_gainers - a.avg_week_gainers);
        }
        if (win === 'both') {
            const syncA = ((a.up_today_count > 0 && a.up_week_count > 0) ? 1 : 0);
            const syncB = ((b.up_today_count > 0 && b.up_week_count > 0) ? 1 : 0);
            if (sortMode === 'breadth') return ((b.up_today_breadth_pct + b.up_week_breadth_pct) - (a.up_today_breadth_pct + a.up_week_breadth_pct));
            if (sortMode === 'move') return ((b.avg_day_all + b.avg_week_all * 0.4) - (a.avg_day_all + a.avg_week_all * 0.4));
            if (sortMode === 'alpha') return ((b.day_alpha_vs_nifty + b.week_alpha_vs_nifty) - (a.day_alpha_vs_nifty + a.week_alpha_vs_nifty));
            return (syncB - syncA) || ((b.daily_rotation_score + b.weekly_rotation_score) - (a.daily_rotation_score + a.weekly_rotation_score));
        }
        // Default: 'daily'
        if (sortMode === 'breadth') return (b.up_today_breadth_pct - a.up_today_breadth_pct) || (b.up_today_count - a.up_today_count) || (b.avg_day_all - a.avg_day_all);
        if (sortMode === 'move') return (b.avg_day_all - a.avg_day_all) || (b.avg_day_gainers - a.avg_day_gainers);
        if (sortMode === 'alpha') return (b.day_alpha_vs_nifty - a.day_alpha_vs_nifty) || (b.daily_rotation_score - a.daily_rotation_score);
        return ((b.up_today_count > 0 ? 1 : 0) - (a.up_today_count > 0 ? 1 : 0)) || (b.daily_rotation_score - a.daily_rotation_score) || (b.avg_day_gainers - a.avg_day_gainers);
    });

    const topDaily = rotData.top_daily_sector || sectors[0] || {};
    const topWeekly = rotData.top_weekly_sector || sectors[0] || {};
    const dLdr = topDaily.daily_leader || {};
    const wLdr = topWeekly.weekly_leader || {};
    const fmtPct = (v) => {
        const n = Number(v || 0);
        return `${n > 0 ? '+' : ''}${n.toFixed(2)}%`;
    };
    const clsPct = (v) => (Number(v || 0) > 0 ? 'text-green' : (Number(v || 0) < 0 ? 'text-red' : 'text-secondary'));

    const roleBadgeHtml = (role) => {
        if (role === 'TODAY LEADER') return '<span class="badge badge-success" style="font-size:0.65rem;"><i class="fa-solid fa-bolt"></i> TODAY LEADER</span>';
        if (role === 'WEEKLY LEADER') return '<span class="badge badge-purple" style="font-size:0.65rem;"><i class="fa-solid fa-crown"></i> WEEKLY LEADER</span>';
        if (role === 'READY TO MOVE') return '<span class="badge badge-warning" style="font-size:0.65rem;"><i class="fa-solid fa-crosshairs"></i> READY TO MOVE</span>';
        if (role === 'DUAL MOVER (1D+1W)') return '<span class="badge badge-cyan" style="font-size:0.65rem;">1D + 1W UP</span>';
        if (role === 'UP TODAY') return '<span class="badge badge-success" style="font-size:0.65rem;">UP TODAY</span>';
        if (role === 'WEEKLY GAINER') return '<span class="badge badge-secondary" style="font-size:0.65rem;">UP 1W</span>';
        return '<span class="badge badge-neutral" style="font-size:0.65rem; opacity:0.8;">CONSOLIDATING</span>';
    };

    let html = `
        <!-- Benchmark & Breadth Summary Strip -->
        <div class="rs-rot-benchbar">
            <div class="rs-rot-bench-items">
                <span><i class="fa-solid fa-chart-line text-cyan"></i> <strong>NIFTY 50 Benchmark:</strong>
                    1D <strong class="${clsPct(bench.nifty_1d)}">${fmtPct(bench.nifty_1d)}</strong> &bull;
                    1W <strong class="${clsPct(bench.nifty_1w)}">${fmtPct(bench.nifty_1w)}</strong>
                </span>
                <span>&bull;</span>
                <span><strong>Up Today (RS &gt; 80):</strong> <strong class="text-green">${bench.total_up_today || 0} / ${bench.total_universe || 0}</strong> stocks</span>
                <span>&bull;</span>
                <span><strong>Up This Week (1W):</strong> <strong class="text-cyan">${bench.total_up_week || 0} / ${bench.total_universe || 0}</strong> stocks</span>
            </div>
            <div style="font-size: 0.75rem; color: var(--text-muted);">
                ${(rotData.rs_universe && rotData.rs_universe.universe_size) ? `RS &amp; 3M RS vs ${Number(rotData.rs_universe.universe_size).toLocaleString('en-IN')} NSE (MCap &gt; ₹${rotData.rs_universe.mcap_filter_cr || 500} Cr)` : 'Spot green sectors &amp; coiled high-RS peers poised for follow-through moves'}
            </div>
        </div>

        <!-- Dual Daily & Weekly Sector Spotlight Cards -->
        <div class="rs-rot-hero-grid">
            <div class="rs-rot-hero-card rs-rot-hero-daily">
                <div class="rs-rot-hero-tag text-green"><i class="fa-solid fa-bolt"></i> #1 DAILY ROTATING SECTOR (TODAY)</div>
                <h2 class="rs-rot-hero-name">${escHtml(topDaily.sector || '--')}</h2>
                <div class="rs-rot-hero-metrics">
                    <span>Up Today: <strong class="text-green">${topDaily.up_today_count || 0}/${topDaily.total_stocks || 0}</strong> (${topDaily.up_today_breadth_pct || 0}%)</span>
                    <span>&bull;</span>
                    <span>Gainers Avg: <strong class="${clsPct(topDaily.avg_day_gainers)}">${fmtPct(topDaily.avg_day_gainers)}</strong></span>
                    <span>&bull;</span>
                    <span>vs Nifty 1D: <strong class="${clsPct(topDaily.day_alpha_vs_nifty)}">${fmtPct(topDaily.day_alpha_vs_nifty)}</strong></span>
                </div>
                <div class="rs-rot-hero-leader">
                    <div>
                        <span class="badge badge-success" style="font-size:0.65rem;">TODAY LEADER</span>
                        <strong style="margin-left:0.35rem; color:#fff; font-family:var(--font-mono);">${escHtml(dLdr.symbol || '--')}</strong>
                        <span style="font-size:0.78rem; color:var(--text-secondary);"> &bull; RS ${dLdr.rs_rating || '--'} &bull; Vol ${dLdr.volume_ratio || 1}x</span>
                    </div>
                    <div style="display:flex; align-items:center; gap:0.55rem; font-family:var(--font-mono); font-size:0.8rem;">
                        <strong class="${clsPct(dLdr.day_chg_pct)}">1D: ${fmtPct(dLdr.day_chg_pct)}</strong>
                        <span class="${clsPct(dLdr.week_chg_pct)}">1W: ${fmtPct(dLdr.week_chg_pct)}</span>
                        ${dLdr.symbol ? `<button class="btn btn-primary btn-xs btn-rs-chart" data-symbol="${escHtml(dLdr.symbol)}"><i class="fa-solid fa-chart-candlestick"></i></button>` : ''}
                    </div>
                </div>
            </div>

            <div class="rs-rot-hero-card rs-rot-hero-weekly">
                <div class="rs-rot-hero-tag" style="color:#c084fc;"><i class="fa-solid fa-calendar-week"></i> #1 WEEKLY ROTATING SECTOR (1W BASIS)</div>
                <h2 class="rs-rot-hero-name">${escHtml(topWeekly.sector || '--')}</h2>
                <div class="rs-rot-hero-metrics">
                    <span>Up 1W: <strong style="color:#c084fc;">${topWeekly.up_week_count || 0}/${topWeekly.total_stocks || 0}</strong> (${topWeekly.up_week_breadth_pct || 0}%)</span>
                    <span>&bull;</span>
                    <span>Gainers Avg: <strong class="${clsPct(topWeekly.avg_week_gainers)}">${fmtPct(topWeekly.avg_week_gainers)}</strong></span>
                    <span>&bull;</span>
                    <span>vs Nifty 1W: <strong class="${clsPct(topWeekly.week_alpha_vs_nifty)}">${fmtPct(topWeekly.week_alpha_vs_nifty)}</strong></span>
                </div>
                <div class="rs-rot-hero-leader">
                    <div>
                        <span class="badge badge-purple" style="font-size:0.65rem;">WEEKLY LEADER</span>
                        <strong style="margin-left:0.35rem; color:#fff; font-family:var(--font-mono);">${escHtml(wLdr.symbol || '--')}</strong>
                        <span style="font-size:0.78rem; color:var(--text-secondary);"> &bull; RS ${wLdr.rs_rating || '--'} &bull; 1M ${fmtPct(wLdr.roc20)}</span>
                    </div>
                    <div style="display:flex; align-items:center; gap:0.55rem; font-family:var(--font-mono); font-size:0.8rem;">
                        <strong class="${clsPct(wLdr.week_chg_pct)}">1W: ${fmtPct(wLdr.week_chg_pct)}</strong>
                        <span class="${clsPct(wLdr.day_chg_pct)}">1D: ${fmtPct(wLdr.day_chg_pct)}</span>
                        ${wLdr.symbol ? `<button class="btn btn-primary btn-xs btn-rs-chart" data-symbol="${escHtml(wLdr.symbol)}"><i class="fa-solid fa-chart-candlestick"></i></button>` : ''}
                    </div>
                </div>
            </div>
        </div>

        <!-- Rotation Filter & Timeframe Controls -->
        <div class="rs-rot-controls">
            <div class="rs-rot-control-row">
                <div class="rs-ind-sort-pills">
                    <button class="pill ${win === 'daily' ? 'active' : ''}" data-rotwindow="daily"><i class="fa-solid fa-sun text-green"></i> Daily Move (Moved Up Today)</button>
                    <button class="pill ${win === 'weekly' ? 'active' : ''}" data-rotwindow="weekly"><i class="fa-solid fa-calendar-week" style="color:#c084fc;"></i> Weekly Basis (1W Rotation)</button>
                    <button class="pill ${win === 'both' ? 'active' : ''}" data-rotwindow="both"><i class="fa-solid fa-layer-group text-cyan"></i> Daily + Weekly Sync</button>
                </div>
                <div class="rs-ind-sort-pills">
                    <button class="pill ${gainersOnly ? 'active' : ''}" id="btn-rot-gainers-toggle">
                        <i class="fa-solid ${gainersOnly ? 'fa-arrow-trend-up text-green' : 'fa-list'}"></i>
                        ${gainersOnly ? (win === 'weekly' ? 'Showing Weekly Gainers Only (1W > 0%)' : 'Showing Up-Today Movers Only (1D > 0%)') : 'Showing All Stocks in Sector'}
                    </button>
                </div>
            </div>
            <div class="rs-rot-control-row">
                <div style="font-size:0.84rem; color:var(--text-primary);">
                    <i class="fa-solid fa-arrows-spin text-green"></i> <strong>${sectors.length} Sectors Tracked</strong>
                    <span style="color:var(--text-muted); margin-left:0.35rem;">(${win === 'weekly' ? 'Ranked by Weekly Sector Rotation' : (win === 'both' ? 'Ranked by Daily + Weekly Alignment' : 'Ranked by Today\'s Sector Move & Breadth')})</span>
                </div>
                <div class="rs-ind-sort-pills">
                    <button class="pill ${sortMode === 'score' ? 'active' : ''}" data-rotsort="score">Rotation Score</button>
                    <button class="pill ${sortMode === 'breadth' ? 'active' : ''}" data-rotsort="breadth">Gainer Breadth (%)</button>
                    <button class="pill ${sortMode === 'move' ? 'active' : ''}" data-rotsort="move">Avg % Move</button>
                    <button class="pill ${sortMode === 'alpha' ? 'active' : ''}" data-rotsort="alpha">Alpha vs Nifty</button>
                </div>
            </div>
        </div>
    `;

    // Render each sector card
    const cardsHtml = sectors.map((sec, idx) => {
        const allStocks = [...(sec.stocks || [])];
        let visibleStocks = allStocks;
        if (gainersOnly) {
            if (win === 'weekly') {
                visibleStocks = allStocks.filter(st => st.week_chg_pct > 0);
            } else if (win === 'both') {
                visibleStocks = allStocks.filter(st => st.day_chg_pct > 0 || st.week_chg_pct > 0);
            } else {
                visibleStocks = allStocks.filter(st => st.day_chg_pct > 0);
            }
        }
        // Sort rows inside sector by active window
        visibleStocks.sort((a, b) => {
            if (win === 'weekly') return (b.week_chg_pct - a.week_chg_pct) || (b.day_chg_pct - a.day_chg_pct);
            if (win === 'both') return ((b.day_chg_pct + b.week_chg_pct * 0.4) - (a.day_chg_pct + a.week_chg_pct * 0.4));
            return (b.day_chg_pct - a.day_chg_pct) || (b.volume_ratio - a.volume_ratio);
        });

        // In "Gainers Only" daily/weekly mode, hide sectors that have 0 movers for that window unless searched
        if (gainersOnly && visibleStocks.length === 0 && !state.searchQuery) {
            return '';
        }

        const dl = sec.daily_leader || {};
        const wl = sec.weekly_leader || {};
        const nm = sec.next_mover;

        return `
            <div class="rs-industry-card ${idx === 0 ? 'rs-industry-top' : ''}">
                <div class="rs-ind-card-header">
                    <div class="rs-ind-title-group">
                        <span class="rs-ind-rank">#${idx + 1}</span>
                        <div>
                            <h3 class="rs-ind-name">${escHtml(sec.sector)}</h3>
                            <div class="rs-ind-substats">
                                <span class="badge ${sec.up_today_count > 0 ? 'badge-success' : 'badge-neutral'}" style="font-size:0.7rem;">
                                    Today: ${sec.up_today_count}/${sec.total_stocks} Up (${sec.up_today_breadth_pct}%) &bull; Avg ${fmtPct(sec.avg_day_all)}
                                </span>
                                <span class="badge ${sec.up_week_count > 0 ? 'badge-purple' : 'badge-neutral'}" style="font-size:0.7rem;">
                                    Weekly: ${sec.up_week_count}/${sec.total_stocks} Up (${sec.up_week_breadth_pct}%) &bull; Avg ${fmtPct(sec.avg_week_all)}
                                </span>
                                <span>1D Alpha vs Nifty: <strong class="${clsPct(sec.day_alpha_vs_nifty)}">${fmtPct(sec.day_alpha_vs_nifty)}</strong></span>
                                <span>1W Alpha vs Nifty: <strong class="${clsPct(sec.week_alpha_vs_nifty)}">${fmtPct(sec.week_alpha_vs_nifty)}</strong></span>
                                <span>Avg RS: <strong class="text-cyan">${sec.avg_rs_rating}</strong></span>
                            </div>
                        </div>
                    </div>
                    <button class="btn btn-secondary btn-sm btn-filter-rot-sector" data-sector="${escHtml(sec.sector)}">
                        <i class="fa-solid fa-filter"></i> Show All ${sec.total_stocks} Cards
                    </button>
                </div>

                <!-- Daily Leader, Weekly Leader & Coiled "Ready to Move" Peer -->
                <div class="rs-rot-leaders-grid">
                    <div class="rs-rot-leader-pill rot-pill-daily">
                        <div class="rs-rot-leader-head">
                            <span class="badge badge-success" style="font-size:0.65rem;"><i class="fa-solid fa-bolt"></i> TODAY'S LEADER</span>
                            <button class="btn btn-secondary btn-xs btn-rs-chart" data-symbol="${escHtml(dl.symbol)}"><i class="fa-solid fa-chart-line"></i></button>
                        </div>
                        <div><strong style="color:#fff; font-family:var(--font-mono);">${escHtml(dl.symbol || '--')}</strong> <small style="color:var(--text-muted);">${escHtml(dl.name || '')}</small></div>
                        <div class="rs-rot-leader-stats">
                            <span>1D: <strong class="${clsPct(dl.day_chg_pct)}">${fmtPct(dl.day_chg_pct)}</strong></span>
                            <span>1W: <strong class="${clsPct(dl.week_chg_pct)}">${fmtPct(dl.week_chg_pct)}</strong></span>
                            <span>Vol: <strong>${dl.volume_ratio || 1}x</strong></span>
                            <span>RS: <strong class="text-cyan">${dl.rs_rating || '--'}</strong></span>
                        </div>
                    </div>

                    <div class="rs-rot-leader-pill rot-pill-weekly">
                        <div class="rs-rot-leader-head">
                            <span class="badge badge-purple" style="font-size:0.65rem;"><i class="fa-solid fa-crown"></i> WEEKLY LEADER</span>
                            <button class="btn btn-secondary btn-xs btn-rs-chart" data-symbol="${escHtml(wl.symbol)}"><i class="fa-solid fa-chart-line"></i></button>
                        </div>
                        <div><strong style="color:#fff; font-family:var(--font-mono);">${escHtml(wl.symbol || '--')}</strong> <small style="color:var(--text-muted);">${escHtml(wl.name || '')}</small></div>
                        <div class="rs-rot-leader-stats">
                            <span>1W: <strong class="${clsPct(wl.week_chg_pct)}">${fmtPct(wl.week_chg_pct)}</strong></span>
                            <span>1D: <strong class="${clsPct(wl.day_chg_pct)}">${fmtPct(wl.day_chg_pct)}</strong></span>
                            <span>1M: <strong class="${clsPct(wl.roc20)}">${fmtPct(wl.roc20)}</strong></span>
                            <span>RS: <strong class="text-cyan">${wl.rs_rating || '--'}</strong></span>
                        </div>
                    </div>

                    ${nm ? `
                        <div class="rs-rot-leader-pill rot-pill-next">
                            <div class="rs-rot-leader-head">
                                <span class="badge badge-warning" style="font-size:0.65rem;"><i class="fa-solid fa-crosshairs"></i> WATCH NEXT (COILED)</span>
                                <button class="btn btn-secondary btn-xs btn-rs-chart" data-symbol="${escHtml(nm.symbol)}"><i class="fa-solid fa-chart-line"></i></button>
                            </div>
                            <div><strong style="color:#fff; font-family:var(--font-mono);">${escHtml(nm.symbol)}</strong> <small style="color:var(--text-muted);">${escHtml(nm.name || '')}</small></div>
                            <div class="rs-rot-leader-stats">
                                <span>RS: <strong class="text-gold">${nm.rs_rating}</strong></span>
                                <span>1D: <strong class="${clsPct(nm.day_chg_pct)}">${fmtPct(nm.day_chg_pct)}</strong></span>
                                <span>1W: <strong class="${clsPct(nm.week_chg_pct)}">${fmtPct(nm.week_chg_pct)}</strong></span>
                                <span>52W Gap: <strong>${nm.pct_from_52w_high}%</strong></span>
                            </div>
                        </div>
                    ` : ''}
                </div>

                <!-- Grouped Sector Stocks Table -->
                <div class="rs-ind-table-wrap">
                    <table class="rs-ind-table">
                        <thead>
                            <tr>
                                <th>#</th>
                                <th>Stock</th>
                                <th>CMP (₹)</th>
                                <th>Daily (1D %)</th>
                                <th>Weekly (1W %)</th>
                                <th>1M %</th>
                                <th>Vol Ratio</th>
                                <th>RS</th>
                                <th>52W Gap</th>
                                <th>Rotation Role</th>
                                <th>Chart</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${visibleStocks.length === 0 ? `
                                <tr><td colspan="11" style="text-align:center; color:var(--text-muted); padding:0.75rem;">No positive movers in this window. Toggle "Showing All Stocks in Sector" to view consolidating peers.</td></tr>
                            ` : visibleStocks.map((st, sIdx) => `
                                <tr class="${st.rotation_role === 'TODAY LEADER' || st.rotation_role === 'WEEKLY LEADER' ? 'rs-row-leader' : ''}">
                                    <td>${sIdx + 1}</td>
                                    <td><strong>${escHtml(st.symbol)}</strong> <small class="rs-row-name">${escHtml(st.name)}</small></td>
                                    <td>₹${Number(st.current_price || 0).toLocaleString('en-IN')}</td>
                                    <td class="${clsPct(st.day_chg_pct)}"><strong>${fmtPct(st.day_chg_pct)}</strong></td>
                                    <td class="${clsPct(st.week_chg_pct)}"><strong>${fmtPct(st.week_chg_pct)}</strong></td>
                                    <td class="${clsPct(st.roc20)}">${fmtPct(st.roc20)}</td>
                                    <td><strong class="${st.volume_ratio >= 1.5 ? 'text-gold' : ''}">${st.volume_ratio}x</strong></td>
                                    <td><span class="badge badge-success" style="font-size:0.68rem;" title="Rank #${st.nse_rank || '--'}/${st.nse_universe_size || '--'} NSE > ₹500 Cr">${st.rs_rating}${st.rs_3m_rating ? ` / 3M:${st.rs_3m_rating}` : ''}</span></td>
                                    <td>${st.pct_from_52w_high}%</td>
                                    <td>${roleBadgeHtml(st.rotation_role)}</td>
                                    <td>
                                        <button class="btn btn-secondary btn-xs btn-rs-chart" data-symbol="${escHtml(st.symbol)}">
                                            <i class="fa-solid fa-chart-line"></i>
                                        </button>
                                    </td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                </div>
            </div>
        `;
    }).filter(Boolean).join('');

    if (!cardsHtml) {
        html += `
            <div class="empty-container" style="margin-top:1rem;">
                <i class="fa-solid fa-filter-circle-xmark empty-icon text-amber"></i>
                <div class="empty-title">No Sectors Matched Current Filter</div>
                <div class="empty-desc">Try toggling "Showing All Stocks in Sector" or switching between Daily and Weekly Rotation above.</div>
            </div>
        `;
    } else {
        html += cardsHtml;
    }

    el.signalsContainer.innerHTML = html;

    // Bind interactive rotation controls
    el.signalsContainer.querySelectorAll('[data-rotwindow]').forEach(btn => {
        btn.addEventListener('click', () => {
            state.rotationWindow = btn.dataset.rotwindow;
            renderSectorRotation();
        });
    });

    const toggleBtn = document.getElementById('btn-rot-gainers-toggle');
    if (toggleBtn) {
        toggleBtn.addEventListener('click', () => {
            state.rotationGainersOnly = !state.rotationGainersOnly;
            renderSectorRotation();
        });
    }

    el.signalsContainer.querySelectorAll('[data-rotsort]').forEach(btn => {
        btn.addEventListener('click', () => {
            state.rotationSortBy = btn.dataset.rotsort;
            renderSectorRotation();
        });
    });

    el.signalsContainer.querySelectorAll('.btn-filter-rot-sector').forEach(btn => {
        btn.addEventListener('click', () => {
            const sec = btn.dataset.sector || '';
            state.activeTab = 'core';
            el.strategyTabs.forEach(t => t.classList.toggle('active', t.dataset.tab === 'core'));
            if (el.inputSearch) {
                el.inputSearch.value = sec;
                state.searchQuery = sec.toLowerCase();
            }
            renderSignals();
        });
    });

    el.signalsContainer.querySelectorAll('.btn-rs-chart').forEach(btn => {
        btn.addEventListener('click', () => {
            const sym = btn.dataset.symbol;
            const match = state.signals.find(x => x.symbol === sym) || sym;
            openChartModal(match);
        });
    });
}

// Render Dan Zanger Breakout Lab (Ready to Move, Active Breakouts, Tight Risk & Playbook)
function renderZangerSection() {
    const zData = state.zangerData || {};
    const regime = zData.market_regime || {};
    const playbook = zData.playbook || {};
    const marketNews = zData.market_news || [];
    const topSectors = zData.top_zanger_sectors || [];
    let allSignals = [...(state.signals || [])];

    el.emptyState.classList.add('hidden');

    const regimeHtml = `
        <div class="zanger-top-suite">
            <div class="zanger-regime-bar">
                <div class="zanger-regime-left">
                    <div style="display:flex; align-items:center; gap:0.5rem; flex-wrap:wrap;">
                        <span class="badge ${regime.badge || 'badge-warning'}"><i class="fa-solid fa-gauge-high"></i> MARKET REGIME: ${escHtml(regime.status || 'LOADING...')}</span>
                        ${regime.nifty_close ? `<span style="font-family:var(--font-mono); font-size:0.82rem; color:#fff;">NIFTY 50: <strong>₹${Number(regime.nifty_close).toLocaleString('en-IN')}</strong> (${regime.nifty_1d_pct >= 0 ? '+' : ''}${regime.nifty_1d_pct}%) &bull; 21 EMA: ₹${Number(regime.nifty_ema21 || 0).toLocaleString('en-IN')} &bull; 50 DMA: ₹${Number(regime.nifty_dma50 || 0).toLocaleString('en-IN')}</span>` : ''}
                    </div>
                    <div class="zanger-regime-guide">
                        <i class="fa-solid fa-shield-halved text-gold"></i> <strong>Beginner Guardrail:</strong> ${escHtml(regime.beginner_guidance || 'Never risk more than 1% of your total account capital on any single trade.')}
                    </div>
                </div>
                ${topSectors.length ? `
                    <div style="display:flex; flex-wrap:wrap; gap:0.35rem; align-items:center;">
                        <span style="font-size:0.74rem; color:var(--text-muted); font-weight:700;">HOT SECTORS:</span>
                        ${topSectors.slice(0, 4).map(sc => `<span class="badge badge-cyan" style="font-size:0.68rem;">${escHtml(sc.sector)} (${sc.count})</span>`).join('')}
                    </div>
                ` : ''}
            </div>
    `;

    // Playbook & News Sub-Tab
    if (state.activeTab === 'zanger_playbook') {
        const rules = playbook.golden_rules || [];
        const patterns = playbook.patterns || [];
        const html = `
            ${regimeHtml}
            </div>
            <div class="rs-ind-card-header" style="margin-bottom:0.85rem;">
                <div>
                    <h2 style="font-size:1.25rem; font-weight:800; color:#fff; margin:0;"><i class="fa-solid fa-trophy text-gold"></i> Dan Zanger's 10 Golden Rules (<em>The Zanger Report</em> / Chartpattern.com)</h2>
                    <p style="font-size:0.84rem; color:var(--text-secondary); margin:0.25rem 0 0;">${escHtml(playbook.overview || '')}</p>
                </div>
            </div>

            <div class="zanger-playbook-grid">
                ${rules.map(r => `
                    <div class="zanger-rule-card">
                        <div class="zanger-rule-num">Golden Rule #${r.num}</div>
                        <div class="zanger-rule-title">${escHtml(r.title)}</div>
                        <div style="font-size:0.82rem; color:var(--text-secondary); line-height:1.45;">${escHtml(r.rule)}</div>
                        <div class="zanger-rule-guard"><i class="fa-solid fa-shield-check"></i> <strong>App Guardrail:</strong> ${escHtml(r.error_guard)}</div>
                    </div>
                `).join('')}
            </div>

            <h3 style="font-size:1.05rem; font-weight:800; color:#fff; margin:1.1rem 0 0.65rem;"><i class="fa-solid fa-shapes text-cyan"></i> 5 Core Chart Patterns Detected Automatically</h3>
            <div class="zanger-playbook-grid">
                ${patterns.map(p => `
                    <div class="zanger-rule-card">
                        <div style="display:flex; justify-content:space-between; align-items:center;">
                            <strong style="color:#fff; font-size:0.95rem;">${escHtml(p.name)}</strong>
                            <span class="badge badge-cyan" style="font-size:0.65rem;">${escHtml(p.win_profile)}</span>
                        </div>
                        <div style="font-size:0.8rem; color:var(--text-secondary); line-height:1.45;">${escHtml(p.description)}</div>
                        <div style="font-size:0.77rem; color:#34d399;"><strong>Exact Trigger:</strong> ${escHtml(p.trigger)}</div>
                    </div>
                `).join('')}
            </div>

            <h3 style="font-size:1.05rem; font-weight:800; color:#fff; margin:1.1rem 0 0.65rem;"><i class="fa-solid fa-newspaper text-green"></i> Verified Indian Market &amp; Breakout Sector News</h3>
            <div class="zanger-playbook-grid">
                ${marketNews.length === 0 ? `<div class="zanger-rule-card"><span style="color:var(--text-muted);">No recent market news cached right now. Click Refresh Scan to fetch latest headlines.</span></div>` : marketNews.map(n => `
                    <div class="zanger-rule-card">
                        <div style="font-size:0.72rem; color:var(--text-muted);">${escHtml(n.source)} &bull; ${escHtml(n.date)}</div>
                        <div style="font-size:0.86rem; font-weight:700; color:#fff; line-height:1.4;">${escHtml(n.title)}</div>
                        ${n.link ? `<a href="${escHtml(n.link)}" target="_blank" rel="noopener" style="font-size:0.76rem; color:var(--accent-cyan); font-weight:700;"><i class="fa-solid fa-arrow-up-right-from-square"></i> Read Verified Source</a>` : ''}
                    </div>
                `).join('')}
            </div>
        `;
        el.signalsContainer.innerHTML = html;
        return;
    }

    // Filter by Zanger Sub-Tab
    let filtered = allSignals;
    if (state.activeTab === 'zanger_ready') {
        filtered = filtered.filter(s => s.zanger_stage === 'READY_TO_MOVE');
    } else if (state.activeTab === 'zanger_breakout') {
        filtered = filtered.filter(s => s.zanger_stage === 'BREAKOUT_NOW');
    }

    // Filter by Pattern Pill
    if (state.zangerPatternFilter && state.zangerPatternFilter !== 'ALL') {
        filtered = filtered.filter(s => s.pattern_code === state.zangerPatternFilter);
    }

    // Search Filter
    if (state.searchQuery) {
        filtered = filtered.filter(s =>
            (s.symbol || '').toLowerCase().includes(state.searchQuery) ||
            (s.name || '').toLowerCase().includes(state.searchQuery) ||
            (s.sector || '').toLowerCase().includes(state.searchQuery) ||
            (s.pattern || '').toLowerCase().includes(state.searchQuery)
        );
    }

    // Sort Order
    if (state.sortBy === 'pivot_near') {
        filtered.sort((a, b) => Math.abs(parseFloat(a.pct_from_pivot) || 99) - Math.abs(parseFloat(b.pct_from_pivot) || 99));
    } else if (state.sortBy === 'day_chg_desc') {
        filtered.sort((a, b) => (parseFloat(b.day_chg_pct) || -999) - (parseFloat(a.day_chg_pct) || -999));
    } else if (state.sortBy === 'week_chg_desc') {
        filtered.sort((a, b) => (parseFloat(b.week_chg_pct) || -999) - (parseFloat(a.week_chg_pct) || -999));
    } else if (state.sortBy === 'rs_desc') {
        filtered.sort((a, b) => (parseFloat(b.rs_rating) || 0) - (parseFloat(a.rs_rating) || 0));
    } else {
        filtered.sort((a, b) => (parseFloat(b.zanger_score) || 0) - (parseFloat(a.zanger_score) || 0));
    }

    const patCounts = { ALL: allSignals.length };
    allSignals.forEach(s => {
        if (s.pattern_code) patCounts[s.pattern_code] = (patCounts[s.pattern_code] || 0) + 1;
    });

    const cap = Math.max(5000, Number(state.zangerCapital || 100000));
    const rPct = Math.max(0.25, Math.min(3.0, Number(state.zangerRiskPct || 1.0)));
    const maxRiskRupees = Math.round(cap * (rPct / 100.0));

    let html = `
        ${regimeHtml}
            <!-- Beginner Error-Proof Risk & Position Sizing Bar -->
            <div class="zanger-sizer-bar">
                <div class="zanger-sizer-inputs">
                    <label for="zanger-cap-input"><i class="fa-solid fa-wallet text-green"></i> Your Capital (₹):</label>
                    <input type="number" id="zanger-cap-input" min="5000" step="5000" value="${cap}">
                    <span style="font-size:0.78rem; font-weight:700; color:var(--text-secondary);">Risk / Trade:</span>
                    <div class="rs-ind-sort-pills">
                        <button class="pill z-risk-pill ${rPct === 0.5 ? 'active' : ''}" data-zrisk="0.5">0.5% (Ultra-Safe)</button>
                        <button class="pill z-risk-pill ${rPct === 1.0 ? 'active' : ''}" data-zrisk="1.0">1.0% (Standard)</button>
                        <button class="pill z-risk-pill ${rPct === 1.5 ? 'active' : ''}" data-zrisk="1.5">1.5% (Pro)</button>
                    </div>
                </div>
                <div style="font-size:0.82rem; color:var(--text-primary);">
                    Max Loss Guardrail: <strong class="text-gold">₹${maxRiskRupees.toLocaleString('en-IN')} / trade</strong> (${rPct}% of ₹${cap.toLocaleString('en-IN')})
                </div>
            </div>

            <!-- Pattern Filter Bar -->
            <div class="zanger-pattern-pills">
                <button class="pill ${state.zangerPatternFilter === 'ALL' ? 'active' : ''}" data-zpat="ALL">All Bases (${patCounts.ALL || 0})</button>
                <button class="pill ${state.zangerPatternFilter === 'HTF' ? 'active' : ''}" data-zpat="HTF">High Tight Flag (${patCounts.HTF || 0})</button>
                <button class="pill ${state.zangerPatternFilter === 'CUP_HANDLE' ? 'active' : ''}" data-zpat="CUP_HANDLE">Cup &amp; Handle (${patCounts.CUP_HANDLE || 0})</button>
                <button class="pill ${state.zangerPatternFilter === 'ASC_TRI' ? 'active' : ''}" data-zpat="ASC_TRI">Ascending Triangle (${patCounts.ASC_TRI || 0})</button>
                <button class="pill ${state.zangerPatternFilter === 'FLAT_BASE' ? 'active' : ''}" data-zpat="FLAT_BASE">Flat Base (${patCounts.FLAT_BASE || 0})</button>
                <button class="pill ${state.zangerPatternFilter === 'BULL_FLAG' ? 'active' : ''}" data-zpat="BULL_FLAG">Bull Flag / Wedge (${patCounts.BULL_FLAG || 0})</button>
            </div>
        </div>
    `;

    if (filtered.length === 0) {
        html += `
            <div class="empty-container">
                <i class="fa-solid fa-crosshairs empty-icon text-cyan"></i>
                <div class="empty-title">${state.activeTab === 'zanger_breakout' ? 'No Fresh Breakouts Triggered Right Now' : 'No Matching Zanger Setups Found'}</div>
                <div class="empty-desc">${state.activeTab === 'zanger_breakout' ? 'Check the "Ready to Move (Coiled)" tab for stocks sitting tightly right below their breakout pivots!' : 'Try clearing your search or switching pattern filters above.'}</div>
            </div>
        `;
    } else {
        html += filtered.map(s => {
            const entry = Number(s.entry_price || s.pivot_price || s.current_price || 1);
            const sl = Number(s.stop_loss || entry * 0.95);
            const riskPerShare = Math.max(entry - sl, entry * 0.02);
            const shares = Math.max(0, Math.floor(maxRiskRupees / riskPerShare));
            const capRequired = Math.round(shares * entry);
            const capPct = ((capRequired / cap) * 100).toFixed(1);
            const actualLoss = Math.round(shares * riskPerShare);

            const cardTone = s.zanger_stage === 'BREAKOUT_NOW'
                ? 'zanger-card-breakout'
                : (s.zanger_stage === 'READY_TO_MOVE' ? 'zanger-card-ready' : 'zanger-card-overext');

            const ch = s.zanger_checklist || {};
            const checkItems = [
                ['Pattern Base', ch.pattern_formed],
                ['Vol Dry-Up', ch.volume_dryup],
                ['Tight Coil', ch.tight_coil],
                ['Near 52W High', ch.near_52w_high],
                ['Stage-2 Trend', ch.stage2_uptrend],
                ['Strong RS', ch.strong_rs],
                ['Risk <= 6%', ch.tight_risk]
            ];

            return `
                <div class="zanger-card ${cardTone}">
                    <div class="card-header">
                        <div class="stock-identity">
                            <div class="stock-title-row">
                                <span class="stock-symbol">${escHtml(s.symbol)}</span>
                                <span class="badge ${s.verdict_badge || 'badge-cyan'}">${escHtml(s.stage_label)}</span>
                                <span class="badge badge-warning" style="font-size:0.7rem;"><i class="fa-solid fa-shapes"></i> ${escHtml(s.pattern)}</span>
                                <span class="badge badge-purple" style="font-size:0.7rem;">Zanger ${s.confidence_score}/7</span>
                            </div>
                            <div class="stock-meta">
                                <span>${escHtml(s.name)}</span>
                                <span>&bull;</span>
                                <span class="text-cyan">${escHtml(s.sector)}</span>
                                <span>&bull;</span>
                                <span>RS Rating: <strong class="text-green">${s.rs_rating || '--'}</strong></span>
                                <span>&bull;</span>
                                <span>1D: <strong class="${s.day_chg_pct >= 0 ? 'text-green' : 'text-red'}">${s.day_chg_pct >= 0 ? '+' : ''}${s.day_chg_pct}%</strong></span>
                                <span>&bull;</span>
                                <span>1W: <strong class="${s.week_chg_pct >= 0 ? 'text-green' : 'text-red'}">${s.week_chg_pct >= 0 ? '+' : ''}${s.week_chg_pct}%</strong></span>
                            </div>
                        </div>
                        <div class="price-display">
                            <div class="current-price">₹${Number(s.current_price || 0).toLocaleString('en-IN')}</div>
                            <div class="price-diff ${s.pct_from_pivot >= 0 ? 'text-green' : 'text-cyan'}">
                                ${s.pct_from_pivot >= 0 ? '+' : ''}${s.pct_from_pivot}% vs Pivot ₹${Number(s.pivot_price).toLocaleString('en-IN')}
                            </div>
                        </div>
                    </div>

                    <div style="font-size:0.82rem; color:var(--text-secondary);">
                        <i class="fa-solid fa-chart-area text-cyan"></i> <strong>Base Structure:</strong> ${escHtml(s.pattern_desc)}
                        &nbsp;&bull;&nbsp; Base Vol Dry-Up: <strong>${s.vol_dryup_ratio}x</strong> &nbsp;&bull;&nbsp; Today Vol Pace: <strong class="${s.volume_ratio >= 1.35 ? 'text-gold' : ''}">${s.volume_ratio}x 30D Avg</strong>
                    </div>

                    <!-- Pivot, Max Chase Cap, Hard SL & Multi-Target Ladder -->
                    <div class="zanger-levels-grid">
                        <div class="zanger-level-box z-pivot">
                            <div class="z-lbl">Breakout Pivot</div>
                            <div class="z-val text-cyan">₹${Number(s.pivot_price).toLocaleString('en-IN')}</div>
                            <div class="z-sub">Max Buy (+5%): ₹${Number(s.max_buy_price).toLocaleString('en-IN')}</div>
                        </div>
                        <div class="zanger-level-box z-sl">
                            <div class="z-lbl">${s.zanger_stage === 'READY_TO_MOVE' ? 'Hard SL (On Breakout)' : 'Hard Stop-Loss'}</div>
                            <div class="z-val text-red">₹${Number(s.stop_loss).toLocaleString('en-IN')}</div>
                            <div class="z-sub">Max Risk: -${s.risk_pct}% from ₹${Number(entry).toLocaleString('en-IN')}</div>
                        </div>
                        <div class="zanger-level-box z-target">
                            <div class="z-lbl">T1 (+15% Trim 30%)</div>
                            <div class="z-val text-green">₹${Number(s.target1).toLocaleString('en-IN')}</div>
                            <div class="z-sub">1:${s.rr_t1} RR &bull; Move SL to Cost</div>
                        </div>
                        <div class="zanger-level-box z-target">
                            <div class="z-lbl">T2 (+25% Trim 30%)</div>
                            <div class="z-val text-green">₹${Number(s.target2).toLocaleString('en-IN')}</div>
                            <div class="z-sub">1:${s.rr_t2} RR &bull; Lock Gains</div>
                        </div>
                        <div class="zanger-level-box z-target">
                            <div class="z-lbl">T3 (+40% Runner)</div>
                            <div class="z-val" style="color:#c084fc;">₹${Number(s.target3).toLocaleString('en-IN')}</div>
                            <div class="z-sub">Trail: 10 EMA ₹${Number(s.ema10).toLocaleString('en-IN')}</div>
                        </div>
                    </div>

                    <!-- Beginner Error-Proof Position Sizing Strip -->
                    <div class="zanger-sizing-strip">
                        <div>
                            <i class="fa-solid fa-shield-halved text-green"></i>
                            <strong>Beginner Safe Sizing:</strong>
                            ${s.is_actionable
                    ? `Buy Max <strong class="text-gold" style="font-family:var(--font-mono);">${shares} Shares</strong> at ~₹${Number(entry).toLocaleString('en-IN')} (Capital: <strong>₹${capRequired.toLocaleString('en-IN')}</strong> / ${capPct}% of account)`
                    : `<strong class="text-amber">DO NOT BUY NOW</strong> — Already +${s.pct_from_pivot}% above pivot (violates +5% Zanger rule)`}
                        </div>
                        <div style="font-family:var(--font-mono); font-size:0.78rem; color:var(--text-secondary);">
                            Guaranteed Max Loss if SL Hits: <strong class="text-red">₹${actualLoss.toLocaleString('en-IN')}</strong>
                        </div>
                    </div>

                    <!-- 7-Point Zanger Checklist -->
                    <div class="zanger-checks-row">
                        ${checkItems.map(([lbl, ok]) => `<span class="zanger-check-chip ${ok ? 'pass' : ''}"><i class="fa-solid ${ok ? 'fa-check' : 'fa-minus'}"></i> ${lbl}</span>`).join('')}
                    </div>

                    <!-- Step-by-Step Guide for Non-Traders -->
                    <details class="zanger-beginner-box" ${s.zanger_stage === 'BREAKOUT_NOW' ? 'open' : ''}>
                        <summary><i class="fa-solid fa-graduation-cap"></i> Step-by-Step Execution Guide (Low-Error Beginner Rules)</summary>
                        <ul class="zanger-beginner-list">
                            ${(s.beginner_steps || []).map(st => `<li>${escHtml(st)}</li>`).join('')}
                        </ul>
                    </details>

                    <div class="zanger-intel-slot" id="zanger-intel-${escHtml(s.symbol)}"></div>

                    <div class="card-actions-row">
                        <div class="card-extra-pills">
                            <span>30D Avg Vol: <strong>${Number(s.avg_volume_30d || 0).toLocaleString('en-IN')}</strong></span>
                            <span>&bull;</span>
                            <span>52W Gap: <strong>${s.pct_from_52w_high}%</strong></span>
                            <span>&bull;</span>
                            <span>RSI: <strong>${s.rsi14}</strong></span>
                            ${s.sl_dan_zanger_found ? `<span>&bull;</span><span>Prev Candle Low SL: <strong>₹${Number(s.sl_dan_zanger).toLocaleString('en-IN')}</strong></span>` : ''}
                        </div>
                        <div class="card-btn-group">
                            <button class="btn btn-gold btn-sm btn-zanger-add-portfolio" data-symbol="${escHtml(s.symbol)}">
                                <i class="fa-solid fa-vault"></i> Add to Portfolio (Zanger Tag)
                            </button>
                            <button class="btn btn-secondary btn-sm btn-zanger-intel" data-symbol="${escHtml(s.symbol)}" data-name="${escHtml(s.name)}">
                                <i class="fa-solid fa-newspaper text-cyan"></i> Verified News &amp; Filings
                            </button>
                            <button class="btn btn-secondary btn-sm btn-rs-chart" data-symbol="${escHtml(s.symbol)}">
                                <i class="fa-solid fa-chart-candlestick"></i> View Chart
                            </button>
                            <button class="btn btn-primary btn-sm btn-calc"
                                data-symbol="${escHtml(s.symbol)}"
                                data-price="${entry}"
                                data-sl="${s.stop_loss}"
                                data-t1="${s.target1}">
                                <i class="fa-solid fa-calculator"></i> Custom Sizing
                            </button>
                        </div>
                    </div>
                </div>
            `;
        }).join('');
    }

    el.signalsContainer.innerHTML = html;

    // Bind Sizing & Filter Events
    const capInp = document.getElementById('zanger-cap-input');
    if (capInp) {
        capInp.addEventListener('change', (e) => {
            const val = parseFloat(e.target.value);
            if (!isNaN(val) && val >= 5000) {
                state.zangerCapital = val;
                renderZangerSection();
            }
        });
    }

    el.signalsContainer.querySelectorAll('.z-risk-pill').forEach(btn => {
        btn.addEventListener('click', () => {
            state.zangerRiskPct = parseFloat(btn.dataset.zrisk) || 1.0;
            renderZangerSection();
        });
    });

    el.signalsContainer.querySelectorAll('[data-zpat]').forEach(btn => {
        btn.addEventListener('click', () => {
            state.zangerPatternFilter = btn.dataset.zpat || 'ALL';
            renderZangerSection();
        });
    });

    el.signalsContainer.querySelectorAll('.btn-zanger-intel').forEach(btn => {
        btn.addEventListener('click', async () => {
            const sym = btn.dataset.symbol;
            const nm = btn.dataset.name || '';
            const slot = document.getElementById(`zanger-intel-${sym}`);
            if (!slot) return;
            btn.disabled = true;
            btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Loading NSE &amp; News...';
            try {
                const resp = await fetch(`/api/stock/${encodeURIComponent(sym)}/intelligence?name=${encodeURIComponent(nm)}`);
                const intel = await resp.json();
                slot.innerHTML = renderStockIntelligencePanel(intel, sym) || '<div class="intel-empty">No recent verified filings or news available.</div>';
            } catch (e) {
                slot.innerHTML = '<div class="intel-empty">Unable to load verified news right now.</div>';
            } finally {
                btn.disabled = false;
                btn.innerHTML = '<i class="fa-solid fa-newspaper text-cyan"></i> Verified News &amp; Filings';
            }
        });
    });

    el.signalsContainer.querySelectorAll('.btn-rs-chart').forEach(btn => {
        btn.addEventListener('click', () => {
            const sym = btn.dataset.symbol;
            const match = state.signals.find(x => x.symbol === sym) || sym;
            openChartModal(match);
        });
    });

    el.signalsContainer.querySelectorAll('.btn-zanger-add-portfolio').forEach(btn => {
        btn.addEventListener('click', () => {
            const sym = btn.dataset.symbol;
            const match = state.signals.find(x => x.symbol === sym);
            if (match) openZangerAddModal(match);
        });
    });

    el.signalsContainer.querySelectorAll('.btn-calc').forEach(btn => {
        btn.addEventListener('click', () => {
            openCalcModal(btn.dataset.symbol, btn.dataset.price, btn.dataset.sl, btn.dataset.t1);
        });
    });
}

// Shared helper: Render 52-Week Low / High, Close % Position & Near Low/High Mark
function render52WeekMarkCell(s) {
    const low52 = Number(s.low_52w || 0);
    const high52 = Number(s.high_52w || 0);
    const pos = Math.max(0, Math.min(100, Number(s.range_52w_pos_pct ?? 50)));
    const abvLow = Number(s.pct_above_52w_low ?? 0);
    const blwHigh = Number(s.pct_down_from_52w ?? 0);
    const zone = s.w52_zone || 'N/A';
    const badge = s.w52_badge || 'badge-neutral';
    return `
        <div class="w52-box">
            <div><span class="badge ${badge}" style="font-size:0.62rem;">${escHtml(zone)}</span></div>
            <div class="w52-bar-track" title="52W Position: ${pos}% (Low ₹${low52.toLocaleString('en-IN')} to High ₹${high52.toLocaleString('en-IN')})">
                <span class="w52-bar-dot" style="left:${pos}%;"></span>
            </div>
            <div class="w52-nums">
                <span title="52W Low &amp; % above Low">L: ₹${low52.toLocaleString('en-IN')} <strong class="text-green">(+${abvLow}%)</strong></span>
                <span title="52W High &amp; % below High">H: ₹${high52.toLocaleString('en-IN')} <strong class="text-amber">(-${blwHigh}%)</strong></span>
            </div>
        </div>
    `;
}

// Render Vivek Singhal V40 & V40 Next Separate Sections
function renderVivekV40Section(sortFn) {
    const vData = state.vivekData || {};
    const vSum = vData.summary || {};
    let allV40 = [...(vData.v40_signals || [])];

    const v40RawCount = allV40.filter(s => s.v40_group === 'V40').length;
    const v40NextRawCount = allV40.filter(s => s.v40_group === 'V40Next').length;
    const recDownCount = allV40.filter(s => s.is_record_profit_price_down).length;
    const q12DownCount = allV40.filter(s => s.is_12q_profit_price_down).length;
    const nearLowCount = allV40.filter(s => s.is_near_52w_low).length;
    const nearHighCount = allV40.filter(s => s.is_near_52w_high).length;
    const bullishPatCount = allV40.filter(s => !(s.pattern || '').includes('Downtrend') && !(s.pattern || '').includes('No Daily')).length;
    const skippedAlc = (vSum.v40_alcohol_skipped || ['UNITDSPR', 'RADICO', 'UBL']).join(', ');

    let filtered = allV40;
    if (state.vivekV40Filter === 'RECORD_DOWN') {
        filtered = filtered.filter(s => s.is_record_profit_price_down);
    } else if (state.vivekV40Filter === '12Q_DOWN') {
        filtered = filtered.filter(s => s.is_12q_profit_price_down);
    } else if (state.vivekV40Filter === 'NEAR_52W_LOW') {
        filtered = filtered.filter(s => s.is_near_52w_low);
    } else if (state.vivekV40Filter === 'NEAR_52W_HIGH') {
        filtered = filtered.filter(s => s.is_near_52w_high);
    } else if (state.vivekV40Filter === 'BULLISH_PATTERNS') {
        filtered = filtered.filter(s => !(s.pattern || '').includes('Downtrend') && !(s.pattern || '').includes('No Daily'));
    }

    if (state.vivekV40Pat && state.vivekV40Pat !== 'ALL') {
        filtered = filtered.filter(s => (s.pattern || '').toLowerCase().includes(state.vivekV40Pat.toLowerCase()));
    }

    if (state.searchQuery) {
        filtered = filtered.filter(s =>
            (s.symbol || '').toLowerCase().includes(state.searchQuery) ||
            (s.name || '').toLowerCase().includes(state.searchQuery) ||
            (s.v40_category || '').toLowerCase().includes(state.searchQuery) ||
            (s.sector || '').toLowerCase().includes(state.searchQuery) ||
            (s.pattern || '').toLowerCase().includes(state.searchQuery)
        );
    }

    filtered = sortFn(filtered);
    const v40List = filtered.filter(s => s.v40_group === 'V40');
    const v40NextList = filtered.filter(s => s.v40_group === 'V40Next');

    const renderQtrResultMark = (s) => {
        const fund = s.fundamentals || {};
        const yoy = fund.np_growth_pct;
        const yoyHtml = (yoy !== undefined && yoy !== null)
            ? `<span class="${yoy >= 0 ? 'text-green' : 'text-red'}" style="font-weight:700;">${yoy >= 0 ? '+' : ''}${yoy}% YoY</span>`
            : '';
        return `
            <div style="display:flex; flex-direction:column; gap:0.2rem;">
                <div><strong>₹${Number(s.np_qtr || 0).toLocaleString('en-IN')} Cr</strong> ${yoyHtml}</div>
                ${s.is_record_profit_price_down
                    ? `<span class="v40-rec-down-badge" title="${escHtml(s.qtr_summary || '')}"><i class="fa-solid fa-fire"></i> HIGHEST-EVER QTR + DOWN (-${s.pct_down_from_high}%)</span>`
                    : (s.is_highest_ever_qtr
                        ? `<span class="badge badge-gold" style="font-size:0.65rem;">HIGHEST-EVER QTR</span>`
                        : (s.is_12q_profit_price_down
                            ? `<span class="vivek-mark-12q" title="${escHtml(s.qtr_summary || '')}"><i class="fa-solid fa-crown"></i> 12Q HIGHEST + DOWN (+${s.qtr_12_beat_pct}%)</span>`
                            : (s.is_highest_12q
                                ? `<span class="vivek-mark-12q"><i class="fa-solid fa-crown"></i> 12Q HIGHEST</span>`
                                : `<small style="color:var(--text-muted); font-size:0.68rem;">${escHtml(s.qtr_summary || '--')}</small>`)))}
            </div>
        `;
    };

    const renderV40Table = (title, subtitle, toneCls, hdrCls, iconCls, rows) => {
        const recCnt = rows.filter(x => x.is_record_profit_price_down).length;
        const q12Cnt = rows.filter(x => x.is_highest_12q).length;
        return `
            <div class="vivek-section-card ${toneCls}">
                <div class="vivek-section-header ${hdrCls}">
                    <div class="vivek-section-title-wrap">
                        <i class="${iconCls}" style="font-size:1.15rem;"></i>
                        <div>
                            <h3 class="vivek-section-title">${escHtml(title)} (${rows.length})</h3>
                            <div style="font-size:0.75rem; color:var(--text-secondary);">${escHtml(subtitle)}</div>
                        </div>
                    </div>
                    <div class="vivek-section-stats">
                        <span class="v40-rec-down-badge"><i class="fa-solid fa-fire"></i> ${recCnt} Record Qtr + Down</span>
                        <span class="vivek-mark-12q"><i class="fa-solid fa-crown"></i> ${q12Cnt} 12Q Peak</span>
                    </div>
                </div>
                ${rows.length === 0 ? `
                    <div style="padding:1.4rem; text-align:center; color:var(--text-muted); font-size:0.85rem;">
                        No companies in this group match your current filters.
                    </div>
                ` : `
                    <div class="rs-ind-table-wrap">
                        <table class="rs-ind-table">
                            <thead>
                                <tr>
                                    <th>#</th>
                                    <th>Stock &amp; Sheet Group</th>
                                    <th>CMP (₹)</th>
                                    <th>Top (₹)</th>
                                    <th>% Down from Top</th>
                                    <th>52W Low / High &amp; Close %</th>
                                    <th>Quarterly Result &amp; Record Status</th>
                                    <th>Chart Pattern Getting Created</th>
                                    <th>SL / Target 1</th>
                                    <th>Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${rows.map((s, idx) => {
                                    const isBullPat = !(s.pattern || '').includes('Downtrend') && !(s.pattern || '').includes('No Daily');
                                    return `
                                    <tr class="${s.is_record_profit_price_down ? 'vivek-row-12q' : ''}">
                                        <td><strong>${idx + 1}</strong></td>
                                        <td>
                                            <strong>${escHtml(s.symbol)}</strong>
                                            <small class="rs-row-name">${escHtml(s.name)} &bull; <span class="text-cyan">${escHtml(s.v40_category || s.sector || '')}</span></small>
                                        </td>
                                        <td>₹${Number(s.current_price || 0).toLocaleString('en-IN')}</td>
                                        <td>₹${Number(s.highest_price || 0).toLocaleString('en-IN')}</td>
                                        <td class="text-amber">
                                            <strong>-${s.pct_down_from_high}%</strong>
                                            <small class="rs-row-name text-green">+${s.upside_to_high_pct}% to top</small>
                                        </td>
                                        <td>${render52WeekMarkCell(s)}</td>
                                        <td>${renderQtrResultMark(s)}</td>
                                        <td>
                                            <span class="badge ${isBullPat ? 'badge-cyan' : 'badge-neutral'}" style="font-size:0.66rem;">${escHtml(s.pattern)}</span>
                                            <span class="v40-pat-desc">${escHtml(s.pattern_desc || '')}</span>
                                        </td>
                                        <td style="font-size:0.74rem; white-space:nowrap;">
                                            <div>SL: <strong class="text-red">₹${Number(s.stop_loss || 0).toLocaleString('en-IN')}</strong></div>
                                            <div>T1: <strong class="text-green">₹${Number(s.target1 || 0).toLocaleString('en-IN')}</strong></div>
                                        </td>
                                        <td style="white-space:nowrap;">
                                            <button class="btn btn-secondary btn-xs btn-rs-chart" data-symbol="${escHtml(s.symbol)}" title="Inspect Candlestick Chart">
                                                <i class="fa-solid fa-chart-line"></i>
                                            </button>
                                            <button class="btn btn-secondary btn-xs btn-v40-intel" data-symbol="${escHtml(s.symbol)}" data-name="${escHtml(s.name)}" title="Verified News &amp; Corporate Filings">
                                                <i class="fa-solid fa-newspaper text-cyan"></i>
                                            </button>
                                            <button class="btn btn-primary btn-xs btn-calc"
                                                data-symbol="${escHtml(s.symbol)}"
                                                data-price="${s.current_price}"
                                                data-sl="${s.stop_loss}"
                                                data-t1="${s.target1}"
                                                title="Position Calculator">
                                                <i class="fa-solid fa-calculator"></i>
                                            </button>
                                        </td>
                                    </tr>
                                `;
                                }).join('')}
                            </tbody>
                        </table>
                    </div>
                `}
                <div id="v40-intel-slot-${hdrCls}" style="padding: 0 1rem 0.75rem;"></div>
            </div>
        `;
    };

    const showV40 = state.vivekV40View === 'BOTH' || state.vivekV40View === 'V40';
    const showV40Next = state.vivekV40View === 'BOTH' || state.vivekV40View === 'V40Next';

    let html = `
        <div class="zanger-top-suite">
            <div class="rs-rot-benchbar">
                <div class="rs-rot-bench-items">
                    <span><i class="fa-solid fa-crown text-gold"></i> <strong>V40:</strong> <strong class="text-gold">${v40RawCount}</strong> Stocks</span>
                    <span>&bull;</span>
                    <span><i class="fa-solid fa-layer-group text-purple"></i> <strong>V40 Next:</strong> <strong style="color:#c084fc;">${v40NextRawCount}</strong> Stocks</span>
                    <span>&bull;</span>
                    <span><i class="fa-solid fa-fire text-amber"></i> <strong>Highest-Ever Qtr + Price Down:</strong> <strong class="text-green">${recDownCount}</strong></span>
                    <span>&bull;</span>
                    <span><i class="fa-solid fa-award text-cyan"></i> <strong>12Q High + Price Down:</strong> <strong class="text-cyan">${q12DownCount}</strong></span>
                    <span>&bull;</span>
                    <span><i class="fa-solid fa-shapes text-green"></i> <strong>Active Chart Setups:</strong> <strong>${bullishPatCount}</strong></span>
                </div>
                <div style="font-size:0.74rem; color:var(--text-muted);">
                    Alcohol-policy excluded: ${escHtml(skippedAlc)}
                </div>
            </div>

            <div class="vivek-filter-bar">
                <div class="vivek-pill-group">
                    <span style="font-size:0.74rem; font-weight:700; color:var(--text-muted); margin-right:0.2rem;"><i class="fa-solid fa-filter"></i> Filter:</span>
                    <button class="pill ${state.vivekV40Filter === 'ALL' ? 'active' : ''}" data-vv40f="ALL">All V40 &amp; V40 Next (${allV40.length})</button>
                    <button class="pill pill-12q ${state.vivekV40Filter === 'RECORD_DOWN' ? 'active' : ''}" data-vv40f="RECORD_DOWN">
                        <i class="fa-solid fa-fire"></i> Highest-Ever Qtr + Price Down (${recDownCount})
                    </button>
                    <button class="pill ${state.vivekV40Filter === '12Q_DOWN' ? 'active' : ''}" data-vv40f="12Q_DOWN">
                        12Q Highest + Price Down (${q12DownCount})
                    </button>
                    <button class="pill ${state.vivekV40Filter === 'BULLISH_PATTERNS' ? 'active' : ''}" data-vv40f="BULLISH_PATTERNS">
                        Active Chart Patterns Only (${bullishPatCount})
                    </button>
                    <button class="pill ${state.vivekV40Filter === 'NEAR_52W_LOW' ? 'active' : ''}" data-vv40f="NEAR_52W_LOW">
                        Near 52W Low (${nearLowCount})
                    </button>
                    <button class="pill ${state.vivekV40Filter === 'NEAR_52W_HIGH' ? 'active' : ''}" data-vv40f="NEAR_52W_HIGH">
                        Near 52W High (${nearHighCount})
                    </button>
                </div>

                <div class="vivek-pill-group">
                    <span style="font-size:0.74rem; font-weight:700; color:var(--text-muted); margin-right:0.2rem;"><i class="fa-solid fa-columns"></i> Section:</span>
                    <button class="pill ${state.vivekV40View === 'BOTH' ? 'active' : ''}" data-vv40v="BOTH">Both Sections</button>
                    <button class="pill ${state.vivekV40View === 'V40' ? 'active' : ''}" data-vv40v="V40">V40 Only (${v40List.length})</button>
                    <button class="pill ${state.vivekV40View === 'V40Next' ? 'active' : ''}" data-vv40v="V40Next">V40 Next Only (${v40NextList.length})</button>
                </div>
            </div>

            <div class="zanger-pattern-pills">
                <button class="pill ${state.vivekV40Pat === 'ALL' ? 'active' : ''}" data-vv40p="ALL">All Patterns (${filtered.length})</button>
                <button class="pill ${state.vivekV40Pat === 'Cup' ? 'active' : ''}" data-vv40p="Cup">Cup &amp; Handle</button>
                <button class="pill ${state.vivekV40Pat === 'Triangle' ? 'active' : ''}" data-vv40p="Triangle">Ascending Triangle</button>
                <button class="pill ${state.vivekV40Pat === 'Double Bottom' ? 'active' : ''}" data-vv40p="Double Bottom">Double Bottom</button>
                <button class="pill ${state.vivekV40Pat === 'Flat Base' ? 'active' : ''}" data-vv40p="Flat Base">Flat Base</button>
                <button class="pill ${state.vivekV40Pat === 'Accumulation' ? 'active' : ''}" data-vv40p="Accumulation">Accumulation Box</button>
                <button class="pill ${state.vivekV40Pat === 'Recovery' ? 'active' : ''}" data-vv40p="Recovery">Stage-2 Recovery</button>
                <button class="pill ${state.vivekV40Pat === 'Reclaim' ? 'active' : ''}" data-vv40p="Reclaim">20 EMA Reclaim</button>
                <button class="pill ${state.vivekV40Pat === 'Bottoming Base' ? 'active' : ''}" data-vv40p="Bottoming Base">Stage-1 Bottoming Base</button>
            </div>
        </div>

        <div class="vivek-dual-sections">
            ${showV40 ? renderV40Table(
                'Section 1: V40 Portfolio Universe (Core Blue-Chips)',
                '40 V40 compounders (with LT, SBIN, VOLTAS, MARUTI replacements) sorted by % Down from Top',
                'v40-card',
                'v40',
                'fa-solid fa-crown text-gold',
                v40List
            ) : ''}
            ${showV40Next ? renderV40Table(
                'Section 2: V40 Next Portfolio Universe (Emerging Leaders)',
                `37 non-alcohol V40 Next growth leaders (skipped alcohol stocks: ${skippedAlc}) sorted by % Down from Top`,
                'v40next-card',
                'v40next',
                'fa-solid fa-layer-group text-cyan',
                v40NextList
            ) : ''}
        </div>
    `;

    el.signalsContainer.innerHTML = html;

    el.signalsContainer.querySelectorAll('[data-vv40f]').forEach(btn => {
        btn.addEventListener('click', () => {
            state.vivekV40Filter = btn.dataset.vv40f || 'ALL';
            renderVivekSection();
        });
    });

    el.signalsContainer.querySelectorAll('[data-vv40v]').forEach(btn => {
        btn.addEventListener('click', () => {
            state.vivekV40View = btn.dataset.vv40v || 'BOTH';
            renderVivekSection();
        });
    });

    el.signalsContainer.querySelectorAll('[data-vv40p]').forEach(btn => {
        btn.addEventListener('click', () => {
            state.vivekV40Pat = btn.dataset.vv40p || 'ALL';
            renderVivekSection();
        });
    });

    el.signalsContainer.querySelectorAll('.btn-v40-intel').forEach(btn => {
        btn.addEventListener('click', async () => {
            const sym = btn.dataset.symbol;
            const nm = btn.dataset.name || '';
            const card = btn.closest('.vivek-section-card');
            const slot = card ? card.querySelector('[id^="v40-intel-slot-"]') : null;
            if (!slot) return;
            btn.disabled = true;
            try {
                const resp = await fetch(`/api/stock/${encodeURIComponent(sym)}/intelligence?name=${encodeURIComponent(nm)}`);
                const intel = await resp.json();
                slot.innerHTML = renderStockIntelligencePanel(intel, sym) || '<div class="intel-empty">No recent filings/news available.</div>';
                slot.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            } catch (e) {
                slot.innerHTML = '<div class="intel-empty">Unable to load verified news right now.</div>';
            } finally {
                btn.disabled = false;
            }
        });
    });

    el.signalsContainer.querySelectorAll('.btn-rs-chart').forEach(btn => {
        btn.addEventListener('click', () => {
            const sym = btn.dataset.symbol;
            const match = allV40.find(x => x.symbol === sym) || sym;
            openChartModal(match);
        });
    });

    el.signalsContainer.querySelectorAll('.btn-calc').forEach(btn => {
        btn.addEventListener('click', () => {
            openCalcModal(btn.dataset.symbol, btn.dataset.price, btn.dataset.sl, btn.dataset.t1);
        });
    });
}

// Render Vivek Singhal Value Investing Section (PSU vs Non-PSU, % Down from Top, Highest Qtr Profit in Last 12Q)
function renderVivekSection() {
    let allSignals = [...(state.signals || [])];
    el.emptyState.classList.add('hidden');

    const sortVivekList = (list) => {
        const arr = [...list];
        if (state.sortBy === 'vivek_score_desc') {
            arr.sort((a, b) => (parseFloat(b.vivek_score) || 0) - (parseFloat(a.vivek_score) || 0));
        } else if (state.sortBy === 'w52_low_near') {
            arr.sort((a, b) => (parseFloat(a.pct_above_52w_low) ?? 999) - (parseFloat(b.pct_above_52w_low) ?? 999));
        } else if (state.sortBy === 'w52_high_near') {
            arr.sort((a, b) => (parseFloat(a.pct_down_from_52w) ?? 999) - (parseFloat(b.pct_down_from_52w) ?? 999));
        } else if (state.sortBy === 'upside_desc') {
            arr.sort((a, b) => (parseFloat(b.upside_to_high_pct) || 0) - (parseFloat(a.upside_to_high_pct) || 0));
        } else if (state.sortBy === 'qtr_12_beat_desc') {
            arr.sort((a, b) => (b.is_highest_12q ? 1 : 0) - (a.is_highest_12q ? 1 : 0) || (parseFloat(b.qtr_12_beat_pct) || -999) - (parseFloat(a.qtr_12_beat_pct) || -999));
        } else if (state.sortBy === 'qtr_beat_desc') {
            arr.sort((a, b) => (parseFloat(b.qtr_beat_pct) || -999) - (parseFloat(a.qtr_beat_pct) || -999));
        } else if (state.sortBy === 'roce_desc') {
            arr.sort((a, b) => ((b.fundamentals ? b.fundamentals.roce : 0) - (a.fundamentals ? a.fundamentals.roce : 0)));
        } else if (state.sortBy === 'rsi_desc') {
            arr.sort((a, b) => (parseFloat(b.rsi14) || 0) - (parseFloat(a.rsi14) || 0));
        } else if (state.sortBy === 'day_chg_desc') {
            arr.sort((a, b) => (parseFloat(b.day_chg_pct) || -999) - (parseFloat(a.day_chg_pct) || -999));
        } else {
            // Default: Strictly sorted by % Down from Top (deepest discount first)
            arr.sort((a, b) => (parseFloat(b.pct_down_from_high) || 0) - (parseFloat(a.pct_down_from_high) || 0));
        }
        return arr;
    };

    if (state.activeTab === 'vivek_v40') {
        return renderVivekV40Section(sortVivekList);
    }

    // Sub-tab base slice
    let tabList = allSignals;
    let tabTitle = 'PSU & Non-PSU Separate Sections — Sorted by % Down from Top';
    if (state.activeTab === 'vivek_highest_q') {
        tabList = allSignals.filter(s => s.is_highest_12q);
        tabTitle = `Companies Declaring Highest Quarter Profit in Last 12 Quarters (${tabList.length} Stocks)`;
    } else if (state.activeTab === 'vivek_best') {
        tabList = allSignals.filter(s => s.is_top_pick);
        tabTitle = `Best High-Return Picks: 12Q Record Profit + Bullish Chart Setup (${tabList.length} Picks)`;
    }

    // Apply Quarterly Result / 12Q / 52W Filter Pill
    if (state.vivekQtrFilter === 'HIGHEST_12Q') {
        tabList = tabList.filter(s => s.is_highest_12q);
    } else if (state.vivekQtrFilter === 'HIGHEST_EVER') {
        tabList = tabList.filter(s => s.is_highest_ever_qtr);
    } else if (state.vivekQtrFilter === 'TOP_PICK') {
        tabList = tabList.filter(s => s.is_top_pick);
    } else if (state.vivekQtrFilter === 'NEAR_52W_LOW') {
        tabList = tabList.filter(s => s.is_near_52w_low);
    } else if (state.vivekQtrFilter === 'NEAR_52W_HIGH') {
        tabList = tabList.filter(s => s.is_near_52w_high);
    }

    // Apply Chart Pattern Filter
    if (state.vivekPatternFilter && state.vivekPatternFilter !== 'ALL') {
        tabList = tabList.filter(s => (s.pattern || '').toLowerCase().includes(state.vivekPatternFilter.toLowerCase()));
    }

    // Apply Search Query
    if (state.searchQuery) {
        tabList = tabList.filter(s =>
            (s.symbol || '').toLowerCase().includes(state.searchQuery) ||
            (s.name || '').toLowerCase().includes(state.searchQuery) ||
            (s.sector || '').toLowerCase().includes(state.searchQuery) ||
            (s.psu_type || '').toLowerCase().includes(state.searchQuery) ||
            (s.pattern || '').toLowerCase().includes(state.searchQuery)
        );
    }

    tabList = sortVivekList(tabList);

    const psuFiltered = tabList.filter(s => s.is_psu);
    const nonPsuFiltered = tabList.filter(s => !s.is_psu);

    const totalCount = allSignals.length;
    const totalPsu = allSignals.filter(s => s.is_psu).length;
    const totalNonPsu = allSignals.filter(s => !s.is_psu).length;
    const h12Count = allSignals.filter(s => s.is_highest_12q).length;
    const psu12qCount = allSignals.filter(s => s.is_psu && s.is_highest_12q).length;
    const nonPsu12qCount = allSignals.filter(s => !s.is_psu && s.is_highest_12q).length;
    const heverCount = allSignals.filter(s => s.is_highest_ever_qtr).length;
    const bestCount = allSignals.filter(s => s.is_top_pick).length;
    const nearLowCount = allSignals.filter(s => s.is_near_52w_low).length;
    const nearHighCount = allSignals.filter(s => s.is_near_52w_high).length;

    const render12QBadge = (s) => {
        if (s.is_highest_12q) {
            return `
                <div>
                    <span class="vivek-mark-12q" title="${escHtml(s.qtr_summary || '')}">
                        <i class="fa-solid fa-crown"></i> 12Q HIGHEST (+${s.qtr_12_beat_pct}%)
                    </span>
                    ${s.is_highest_ever_qtr ? '<div><span class="vivek-mark-ever">ALL-TIME / 8Y PEAK</span></div>' : ''}
                </div>
            `;
        }
        return '<span style="color:var(--text-muted); font-size:0.72rem;">--</span>';
    };

    const renderVivekTableSection = (sectionTitle, sectionSubtitle, tone, iconCls, rows) => {
        const isPsu = tone === 'psu';
        const r12Count = rows.filter(x => x.is_highest_12q).length;
        return `
            <div class="vivek-section-card ${isPsu ? 'psu-card' : 'nonpsu-card'}" id="vivek-sec-${tone}">
                <div class="vivek-section-header ${tone}">
                    <div class="vivek-section-title-wrap">
                        <i class="${iconCls}" style="font-size:1.1rem;"></i>
                        <div>
                            <h3 class="vivek-section-title">${escHtml(sectionTitle)} (${rows.length})</h3>
                            <div style="font-size:0.75rem; color:var(--text-secondary);">${escHtml(sectionSubtitle)}</div>
                        </div>
                    </div>
                    <div class="vivek-section-stats">
                        <span class="vivek-mark-12q"><i class="fa-solid fa-award"></i> ${r12Count} Highest in Last 12Q</span>
                        <span class="badge badge-neutral" style="font-size:0.7rem;">Sorted: % Down from Top</span>
                    </div>
                </div>
                ${rows.length === 0 ? `
                    <div style="padding:1.5rem; text-align:center; color:var(--text-muted); font-size:0.85rem;">
                        No ${isPsu ? 'PSU' : 'Non-PSU'} companies match the active filters.
                    </div>
                ` : `
                    <div class="rs-ind-table-wrap">
                        <table class="rs-ind-table">
                            <thead>
                                <tr>
                                    <th>#</th>
                                    <th>Company &amp; Segment</th>
                                    <th>Sector</th>
                                    <th>CMP (₹)</th>
                                    <th>Top Price (₹)</th>
                                    <th>% Down from Top</th>
                                    <th>52W Low / High &amp; Close %</th>
                                    <th>Qtr NP (Cr)</th>
                                    <th>Last 12Q Profit Mark</th>
                                    <th>ROCE %</th>
                                    <th>P/E</th>
                                    <th>Chart Pattern</th>
                                    <th>Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${rows.map((s, idx) => `
                                    <tr class="${s.is_highest_12q ? 'vivek-row-12q' : ''}">
                                        <td><strong>${idx + 1}</strong></td>
                                        <td>
                                            <strong>${escHtml(s.symbol)}</strong>
                                            <small class="rs-row-name">${escHtml(s.name)} &bull; <span style="color:${isPsu ? '#fbbf24' : '#38bdf8'};">${escHtml(s.psu_type || '')}</span></small>
                                        </td>
                                        <td><small>${escHtml(s.sector || '--')}</small></td>
                                        <td>₹${Number(s.current_price || 0).toLocaleString('en-IN')}</td>
                                        <td>
                                            ₹${Number(s.highest_price || 0).toLocaleString('en-IN')}
                                            <small class="rs-row-name">${escHtml(s.top_label || 'Top')}</small>
                                        </td>
                                        <td class="text-amber">
                                            <strong>-${s.pct_down_from_high}%</strong>
                                            <small class="rs-row-name text-green">+${s.upside_to_high_pct}% upside</small>
                                        </td>
                                        <td>${render52WeekMarkCell(s)}</td>
                                        <td>₹${Number(s.np_qtr || 0).toLocaleString('en-IN')}</td>
                                        <td>${render12QBadge(s)}</td>
                                        <td>${s.fundamentals && s.fundamentals.roce ? s.fundamentals.roce + '%' : '--'}</td>
                                        <td>${s.fundamentals && s.fundamentals.pe ? s.fundamentals.pe : '--'}</td>
                                        <td><span class="badge ${s.is_top_pick ? 'badge-cyan' : 'badge-neutral'}" style="font-size:0.65rem;">${escHtml(s.pattern)}</span></td>
                                        <td style="white-space:nowrap;">
                                            <button class="btn btn-secondary btn-xs btn-rs-chart" data-symbol="${escHtml(s.symbol)}" title="View Chart">
                                                <i class="fa-solid fa-chart-line"></i>
                                            </button>
                                            <button class="btn btn-primary btn-xs btn-calc"
                                                data-symbol="${escHtml(s.symbol)}"
                                                data-price="${s.current_price}"
                                                data-sl="${s.stop_loss}"
                                                data-t1="${s.target1}"
                                                title="Position Size & SL/Targets">
                                                <i class="fa-solid fa-calculator"></i>
                                            </button>
                                        </td>
                                    </tr>
                                `).join('')}
                            </tbody>
                        </table>
                    </div>
                `}
            </div>
        `;
    };

    const renderVivekCard = (s) => {
        const fund = s.fundamentals || {};
        const cardTone = s.is_top_pick ? 'zanger-card-breakout' : (s.is_highest_12q ? 'zanger-card-ready' : '');
        return `
            <div class="zanger-card ${cardTone}">
                <div class="card-header">
                    <div class="stock-identity">
                        <div class="stock-title-row">
                            <span class="stock-symbol">${escHtml(s.symbol)}</span>
                            <span class="badge ${s.is_psu ? 'badge-warning' : 'badge-cyan'}" style="font-size:0.68rem;">${escHtml(s.psu_type || s.psu_category)}</span>
                            ${s.is_highest_12q ? `<span class="vivek-mark-12q"><i class="fa-solid fa-crown"></i> HIGHEST IN LAST 12Q (+${s.qtr_12_beat_pct}%)</span>` : ''}
                            ${s.is_highest_ever_qtr ? `<span class="badge badge-gold" style="font-size:0.66rem;">ALL-TIME / 8Y PEAK</span>` : ''}
                            <span class="badge ${s.w52_badge || 'badge-neutral'}" style="font-size:0.66rem;">${escHtml(s.w52_zone || '')}</span>
                            <span class="badge ${s.verdict_badge || 'badge-neutral'}">${escHtml(s.suitability)}</span>
                            <span class="badge badge-purple" style="font-size:0.68rem;">Score ${s.vivek_score}/100</span>
                        </div>
                        <div class="stock-meta">
                            <span>${escHtml(s.name)}</span>
                            <span>&bull;</span>
                            <span class="text-cyan">${escHtml(s.sector)}</span>
                            <span>&bull;</span>
                            <span>Pattern: <strong class="text-gold">${escHtml(s.pattern)}</strong> (${escHtml(s.signal_state)})</span>
                            <span>&bull;</span>
                            <span>ROCE: <strong class="text-green">${fund.roce || '--'}%</strong></span>
                            <span>&bull;</span>
                            <span>P/E: <strong>${fund.pe || '--'}</strong></span>
                        </div>
                    </div>
                    <div class="price-display">
                        <div class="current-price">₹${Number(s.current_price || 0).toLocaleString('en-IN')}</div>
                        <div class="price-diff text-amber">
                            -${s.pct_down_from_high}% below ${escHtml(s.top_label || 'Top')} (₹${Number(s.highest_price || 0).toLocaleString('en-IN')})
                        </div>
                    </div>
                </div>

                <div style="font-size:0.82rem; color:var(--text-secondary); line-height:1.45;">
                    <div><i class="fa-solid fa-coins text-green"></i> <strong>Last 12 Quarters Proof:</strong> ${escHtml(s.qtr_summary)} <small style="color:var(--text-muted);">(${escHtml(s.qtr_source)})</small></div>
                    <div style="margin-top:0.2rem;"><i class="fa-solid fa-shapes text-cyan"></i> <strong>Chart Pattern Analysis:</strong> ${escHtml(s.pattern_desc)} &bull; RSI: <strong>${s.rsi14}</strong> &bull; Supertrend: <strong class="${s.supertrend_direction.includes('Bullish') ? 'text-green' : 'text-red'}">${escHtml(s.supertrend_direction)}</strong></div>
                </div>

                <div class="zanger-levels-grid">
                    <div class="zanger-level-box z-pivot">
                        <div class="z-lbl">% Down from Top</div>
                        <div class="z-val text-amber">-${s.pct_down_from_high}%</div>
                        <div class="z-sub">Top: ₹${Number(s.highest_price || 0).toLocaleString('en-IN')}</div>
                    </div>
                    <div class="zanger-level-box z-sl">
                        <div class="z-lbl">Suggested Hard SL</div>
                        <div class="z-val text-red">₹${Number(s.stop_loss || 0).toLocaleString('en-IN')}</div>
                        <div class="z-sub">Risk: -${s.risk_pct}%</div>
                    </div>
                    <div class="zanger-level-box z-target">
                        <div class="z-lbl">Target 1 (+15%)</div>
                        <div class="z-val text-green">₹${Number(s.target1 || 0).toLocaleString('en-IN')}</div>
                        <div class="z-sub">${escHtml(s.reward_risk_ratio)}</div>
                    </div>
                    <div class="zanger-level-box z-target">
                        <div class="z-lbl">Target 2 (+30%)</div>
                        <div class="z-val text-green">₹${Number(s.target2 || 0).toLocaleString('en-IN')}</div>
                        <div class="z-sub">50 EMA: ₹${Number(s.ema50 || 0).toLocaleString('en-IN')}</div>
                    </div>
                    <div class="zanger-level-box z-target">
                        <div class="z-lbl">Return to Top Target</div>
                        <div class="z-val" style="color:#c084fc;">₹${Number(s.target3 || 0).toLocaleString('en-IN')}</div>
                        <div class="z-sub text-green">Upside: +${s.upside_to_high_pct}%</div>
                    </div>
                </div>

                <div class="card-actions-row">
                    <div class="card-extra-pills">
                        <span>MCap: <strong>₹${Number(fund.mcap || 0).toLocaleString('en-IN')} Cr</strong></span>
                        <span>&bull;</span>
                        <span>Qtr Profit YoY: <strong class="${(fund.np_growth_pct || 0) >= 0 ? 'text-green' : 'text-red'}">${fund.np_growth_pct >= 0 ? '+' : ''}${fund.np_growth_pct}%</strong></span>
                        <span>&bull;</span>
                        <span>52W Low: <strong class="text-green">₹${Number(s.low_52w || 0).toLocaleString('en-IN')}</strong> (+${s.pct_above_52w_low ?? 0}%)</span>
                        <span>&bull;</span>
                        <span>52W High: <strong class="text-amber">₹${Number(s.high_52w || 0).toLocaleString('en-IN')}</strong> (-${s.pct_down_from_52w}%)</span>
                    </div>
                    <div class="card-btn-group">
                        <button class="btn btn-secondary btn-sm btn-vivek-intel" data-symbol="${escHtml(s.symbol)}" data-name="${escHtml(s.name)}">
                            <i class="fa-solid fa-newspaper text-cyan"></i> Verified News &amp; Filings
                        </button>
                        <button class="btn btn-secondary btn-sm btn-rs-chart" data-symbol="${escHtml(s.symbol)}">
                            <i class="fa-solid fa-chart-candlestick"></i> View Chart
                        </button>
                        <button class="btn btn-primary btn-sm btn-calc"
                            data-symbol="${escHtml(s.symbol)}"
                            data-price="${s.current_price}"
                            data-sl="${s.stop_loss}"
                            data-t1="${s.target1}">
                            <i class="fa-solid fa-calculator"></i> Size Position
                        </button>
                    </div>
                </div>
                <div class="zanger-intel-slot" id="vivek-intel-${escHtml(s.symbol)}"></div>
            </div>
        `;
    };

    let html = `
        <div class="zanger-top-suite">
            <div class="rs-rot-benchbar">
                <div class="rs-rot-bench-items">
                    <span><i class="fa-solid fa-gem text-cyan"></i> <strong>Total:</strong> <strong>${totalCount}</strong></span>
                    <span>&bull;</span>
                    <span><i class="fa-solid fa-landmark text-amber"></i> <strong>PSU:</strong> <strong class="text-amber">${totalPsu}</strong> (${psu12qCount} in 12Q High)</span>
                    <span>&bull;</span>
                    <span><i class="fa-solid fa-building text-cyan"></i> <strong>Non-PSU:</strong> <strong class="text-cyan">${totalNonPsu}</strong> (${nonPsu12qCount} in 12Q High)</span>
                    <span>&bull;</span>
                    <span><i class="fa-solid fa-crown text-green"></i> <strong>Highest in Last 12Q:</strong> <strong class="text-green">${h12Count}</strong></span>
                    <span>&bull;</span>
                    <span><i class="fa-solid fa-rocket text-gold"></i> <strong>Best Picks:</strong> <strong class="text-gold">${bestCount}</strong></span>
                </div>
                <div style="font-size:0.78rem; color:var(--text-secondary);">
                    ${escHtml(tabTitle)}
                </div>
            </div>

            <div class="vivek-filter-bar">
                <div class="vivek-pill-group">
                    <span style="font-size:0.74rem; font-weight:700; color:var(--text-muted); margin-right:0.2rem;"><i class="fa-solid fa-filter"></i> Quarter Filter:</span>
                    <button class="pill ${state.vivekQtrFilter === 'ALL' ? 'active' : ''}" data-vqtr="ALL">All (${totalCount})</button>
                    <button class="pill pill-12q ${state.vivekQtrFilter === 'HIGHEST_12Q' ? 'active' : ''}" data-vqtr="HIGHEST_12Q">
                        <i class="fa-solid fa-crown"></i> Highest Qtr in Last 12Q Only (${h12Count})
                    </button>
                    <button class="pill ${state.vivekQtrFilter === 'HIGHEST_EVER' ? 'active' : ''}" data-vqtr="HIGHEST_EVER">
                        All-Time / 8Y Record Qtr (${heverCount})
                    </button>
                    <button class="pill ${state.vivekQtrFilter === 'TOP_PICK' ? 'active' : ''}" data-vqtr="TOP_PICK">
                        Bullish Chart + 12Q Pick (${bestCount})
                    </button>
                    <button class="pill ${state.vivekQtrFilter === 'NEAR_52W_LOW' ? 'active' : ''}" data-vqtr="NEAR_52W_LOW">
                        Near 52W Low (${nearLowCount})
                    </button>
                    <button class="pill ${state.vivekQtrFilter === 'NEAR_52W_HIGH' ? 'active' : ''}" data-vqtr="NEAR_52W_HIGH">
                        Near 52W High (${nearHighCount})
                    </button>
                </div>

                <div class="vivek-pill-group">
                    <span style="font-size:0.74rem; font-weight:700; color:var(--text-muted); margin-right:0.2rem;"><i class="fa-solid fa-columns"></i> Section:</span>
                    <button class="pill ${state.vivekPsuView === 'BOTH' ? 'active' : ''}" data-vpsu="BOTH">Both Sections</button>
                    <button class="pill ${state.vivekPsuView === 'PSU' ? 'active' : ''}" data-vpsu="PSU">PSU Only (${psuFiltered.length})</button>
                    <button class="pill ${state.vivekPsuView === 'NON_PSU' ? 'active' : ''}" data-vpsu="NON_PSU">Non-PSU Only (${nonPsuFiltered.length})</button>
                </div>
            </div>

            <div class="zanger-pattern-pills">
                <button class="pill ${state.vivekPatternFilter === 'ALL' ? 'active' : ''}" data-vpat="ALL">All Charts (${tabList.length})</button>
                <button class="pill ${state.vivekPatternFilter === 'Cup' ? 'active' : ''}" data-vpat="Cup">Cup &amp; Handle</button>
                <button class="pill ${state.vivekPatternFilter === 'Triangle' ? 'active' : ''}" data-vpat="Triangle">Ascending Triangle</button>
                <button class="pill ${state.vivekPatternFilter === 'Double Bottom' ? 'active' : ''}" data-vpat="Double Bottom">Double Bottom</button>
                <button class="pill ${state.vivekPatternFilter === 'Flat Base' ? 'active' : ''}" data-vpat="Flat Base">Flat Base</button>
                <button class="pill ${state.vivekPatternFilter === 'Accumulation' ? 'active' : ''}" data-vpat="Accumulation">Accumulation Box</button>
                <button class="pill ${state.vivekPatternFilter === 'Bull Flag' ? 'active' : ''}" data-vpat="Bull Flag">Bull Flag</button>
                <button class="pill ${state.vivekPatternFilter === 'Recovery' ? 'active' : ''}" data-vpat="Recovery">Stage-2 Recovery</button>
            </div>
        </div>
    `;

    const showPsu = state.vivekPsuView === 'BOTH' || state.vivekPsuView === 'PSU';
    const showNonPsu = state.vivekPsuView === 'BOTH' || state.vivekPsuView === 'NON_PSU';

    if (tabList.length === 0) {
        html += `
            <div class="empty-container">
                <i class="fa-solid fa-gem empty-icon text-cyan"></i>
                <div class="empty-title">No Matching Vivek Singhal Stocks</div>
                <div class="empty-desc">Try clearing the 12Q / Chart Pattern / Search filters above.</div>
            </div>
        `;
    } else if (state.activeTab === 'vivek_all') {
        html += `<div class="vivek-dual-sections">`;
        if (showPsu) {
            html += renderVivekTableSection(
                'Section 1: PSU Companies (Public Sector Undertakings)',
                'Government-owned Enterprises, PSU Banks, Defence, Railways, Energy & Power PSUs — sorted by % Down from Top',
                'psu',
                'fa-solid fa-landmark text-amber',
                psuFiltered
            );
        }
        if (showNonPsu) {
            html += renderVivekTableSection(
                'Section 2: Non-PSU Companies (Private & MNC Enterprises)',
                'Private Sector & MNC Value Companies from Screener 4183821 — sorted by % Down from Top',
                'non-psu',
                'fa-solid fa-building text-cyan',
                nonPsuFiltered
            );
        }
        html += `</div>`;
    } else {
        // Cards view for "Highest Qtr in Last 12Q" and "Best High-Return Picks", cleanly split into PSU & Non-PSU sections
        if (showPsu) {
            html += `
                <div class="vivek-card-group-hdr psu">
                    <span><i class="fa-solid fa-landmark text-amber"></i> Section 1: PSU Companies (${psuFiltered.length})</span>
                    <span class="vivek-mark-12q">${psuFiltered.filter(x => x.is_highest_12q).length} Highest Profit in Last 12Q</span>
                </div>
                ${psuFiltered.length > 0 ? psuFiltered.map(renderVivekCard).join('') : '<div style="padding:1rem; color:var(--text-muted); font-size:0.84rem;">No PSU companies match the active filters.</div>'}
            `;
        }
        if (showNonPsu) {
            html += `
                <div class="vivek-card-group-hdr non-psu" style="margin-top:1.1rem;">
                    <span><i class="fa-solid fa-building text-cyan"></i> Section 2: Non-PSU Companies (${nonPsuFiltered.length})</span>
                    <span class="vivek-mark-12q">${nonPsuFiltered.filter(x => x.is_highest_12q).length} Highest Profit in Last 12Q</span>
                </div>
                ${nonPsuFiltered.length > 0 ? nonPsuFiltered.map(renderVivekCard).join('') : '<div style="padding:1rem; color:var(--text-muted); font-size:0.84rem;">No Non-PSU companies match the active filters.</div>'}
            `;
        }
    }

    el.signalsContainer.innerHTML = html;

    el.signalsContainer.querySelectorAll('[data-vqtr]').forEach(btn => {
        btn.addEventListener('click', () => {
            state.vivekQtrFilter = btn.dataset.vqtr || 'ALL';
            renderVivekSection();
        });
    });

    el.signalsContainer.querySelectorAll('[data-vpsu]').forEach(btn => {
        btn.addEventListener('click', () => {
            state.vivekPsuView = btn.dataset.vpsu || 'BOTH';
            renderVivekSection();
        });
    });

    el.signalsContainer.querySelectorAll('[data-vpat]').forEach(btn => {
        btn.addEventListener('click', () => {
            state.vivekPatternFilter = btn.dataset.vpat || 'ALL';
            renderVivekSection();
        });
    });

    el.signalsContainer.querySelectorAll('.btn-vivek-intel').forEach(btn => {
        btn.addEventListener('click', async () => {
            const sym = btn.dataset.symbol;
            const nm = btn.dataset.name || '';
            const slot = document.getElementById(`vivek-intel-${sym}`);
            if (!slot) return;
            btn.disabled = true;
            btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Loading NSE &amp; News...';
            try {
                const resp = await fetch(`/api/stock/${encodeURIComponent(sym)}/intelligence?name=${encodeURIComponent(nm)}`);
                const intel = await resp.json();
                slot.innerHTML = renderStockIntelligencePanel(intel, sym) || '<div class="intel-empty">No recent verified filings or news available.</div>';
            } catch (e) {
                slot.innerHTML = '<div class="intel-empty">Unable to load verified news right now.</div>';
            } finally {
                btn.disabled = false;
                btn.innerHTML = '<i class="fa-solid fa-newspaper text-cyan"></i> Verified News &amp; Filings';
            }
        });
    });

    el.signalsContainer.querySelectorAll('.btn-rs-chart').forEach(btn => {
        btn.addEventListener('click', () => {
            const sym = btn.dataset.symbol;
            const match = state.signals.find(x => x.symbol === sym) || sym;
            openChartModal(match);
        });
    });

    el.signalsContainer.querySelectorAll('.btn-calc').forEach(btn => {
        btn.addEventListener('click', () => {
            openCalcModal(btn.dataset.symbol, btn.dataset.price, btn.dataset.sl, btn.dataset.t1);
        });
    });
}

// Shared helper: Render 52-Week Low / High, Close % Position & Near Low/High Mark
function render52WeekMarkCell(s) {
    const low52 = Number(s.low_52w || 0);
    const high52 = Number(s.high_52w || 0);
    const pos = Math.max(0, Math.min(100, Number(s.range_52w_pos_pct ?? 50)));
    const abvLow = Number(s.pct_above_52w_low ?? 0);
    const blwHigh = Number(s.pct_down_from_52w ?? 0);
    const zone = s.w52_zone || 'N/A';
    const badge = s.w52_badge || 'badge-neutral';
    return `
        <div class="w52-box">
            <div><span class="badge ${badge}" style="font-size:0.62rem;">${escHtml(zone)}</span></div>
            <div class="w52-bar-track" title="52W Position: ${pos}% (Low ₹${low52.toLocaleString('en-IN')} to High ₹${high52.toLocaleString('en-IN')})">
                <span class="w52-bar-dot" style="left:${pos}%;"></span>
            </div>
            <div class="w52-nums">
                <span title="52W Low &amp; % above Low">L: ₹${low52.toLocaleString('en-IN')} <strong class="text-green">(+${abvLow}%)</strong></span>
                <span title="52W High &amp; % below High">H: ₹${high52.toLocaleString('en-IN')} <strong class="text-amber">(-${blwHigh}%)</strong></span>
            </div>
        </div>
    `;
}

// Render Vivek Singhal V40 & V40 Next Separate Sections
function renderVivekV40Section(sortFn) {
    const vData = state.vivekData || {};
    const vSum = vData.summary || {};
    let allV40 = [...(vData.v40_signals || [])];

    const v40RawCount = allV40.filter(s => s.v40_group === 'V40').length;
    const v40NextRawCount = allV40.filter(s => s.v40_group === 'V40Next').length;
    const recDownCount = allV40.filter(s => s.is_record_profit_price_down).length;
    const q12DownCount = allV40.filter(s => s.is_12q_profit_price_down).length;
    const nearLowCount = allV40.filter(s => s.is_near_52w_low).length;
    const nearHighCount = allV40.filter(s => s.is_near_52w_high).length;
    const bullishPatCount = allV40.filter(s => !(s.pattern || '').includes('Downtrend') && !(s.pattern || '').includes('No Daily')).length;
    const skippedAlc = (vSum.v40_alcohol_skipped || ['UNITDSPR', 'RADICO', 'UBL']).join(', ');

    let filtered = allV40;
    if (state.vivekV40Filter === 'RECORD_DOWN') {
        filtered = filtered.filter(s => s.is_record_profit_price_down);
    } else if (state.vivekV40Filter === '12Q_DOWN') {
        filtered = filtered.filter(s => s.is_12q_profit_price_down);
    } else if (state.vivekV40Filter === 'NEAR_52W_LOW') {
        filtered = filtered.filter(s => s.is_near_52w_low);
    } else if (state.vivekV40Filter === 'NEAR_52W_HIGH') {
        filtered = filtered.filter(s => s.is_near_52w_high);
    } else if (state.vivekV40Filter === 'BULLISH_PATTERNS') {
        filtered = filtered.filter(s => !(s.pattern || '').includes('Downtrend') && !(s.pattern || '').includes('No Daily'));
    }

    if (state.vivekV40Pat && state.vivekV40Pat !== 'ALL') {
        filtered = filtered.filter(s => (s.pattern || '').toLowerCase().includes(state.vivekV40Pat.toLowerCase()));
    }

    if (state.searchQuery) {
        filtered = filtered.filter(s =>
            (s.symbol || '').toLowerCase().includes(state.searchQuery) ||
            (s.name || '').toLowerCase().includes(state.searchQuery) ||
            (s.v40_category || '').toLowerCase().includes(state.searchQuery) ||
            (s.sector || '').toLowerCase().includes(state.searchQuery) ||
            (s.pattern || '').toLowerCase().includes(state.searchQuery)
        );
    }

    filtered = sortFn(filtered);
    const v40List = filtered.filter(s => s.v40_group === 'V40');
    const v40NextList = filtered.filter(s => s.v40_group === 'V40Next');

    const renderQtrResultMark = (s) => {
        const fund = s.fundamentals || {};
        const yoy = fund.np_growth_pct;
        const yoyHtml = (yoy !== undefined && yoy !== null)
            ? `<span class="${yoy >= 0 ? 'text-green' : 'text-red'}" style="font-weight:700;">${yoy >= 0 ? '+' : ''}${yoy}% YoY</span>`
            : '';
        return `
            <div style="display:flex; flex-direction:column; gap:0.2rem;">
                <div><strong>₹${Number(s.np_qtr || 0).toLocaleString('en-IN')} Cr</strong> ${yoyHtml}</div>
                ${s.is_record_profit_price_down
                    ? `<span class="v40-rec-down-badge" title="${escHtml(s.qtr_summary || '')}"><i class="fa-solid fa-fire"></i> HIGHEST-EVER QTR + DOWN (-${s.pct_down_from_high}%)</span>`
                    : (s.is_highest_ever_qtr
                        ? `<span class="badge badge-gold" style="font-size:0.65rem;">HIGHEST-EVER QTR</span>`
                        : (s.is_12q_profit_price_down
                            ? `<span class="vivek-mark-12q" title="${escHtml(s.qtr_summary || '')}"><i class="fa-solid fa-crown"></i> 12Q HIGHEST + DOWN (+${s.qtr_12_beat_pct}%)</span>`
                            : (s.is_highest_12q
                                ? `<span class="vivek-mark-12q"><i class="fa-solid fa-crown"></i> 12Q HIGHEST</span>`
                                : `<small style="color:var(--text-muted); font-size:0.68rem;">${escHtml(s.qtr_summary || '--')}</small>`)))}
            </div>
        `;
    };

    const renderV40Table = (title, subtitle, toneCls, hdrCls, iconCls, rows) => {
        const recCnt = rows.filter(x => x.is_record_profit_price_down).length;
        const q12Cnt = rows.filter(x => x.is_highest_12q).length;
        return `
            <div class="vivek-section-card ${toneCls}">
                <div class="vivek-section-header ${hdrCls}">
                    <div class="vivek-section-title-wrap">
                        <i class="${iconCls}" style="font-size:1.15rem;"></i>
                        <div>
                            <h3 class="vivek-section-title">${escHtml(title)} (${rows.length})</h3>
                            <div style="font-size:0.75rem; color:var(--text-secondary);">${escHtml(subtitle)}</div>
                        </div>
                    </div>
                    <div class="vivek-section-stats">
                        <span class="v40-rec-down-badge"><i class="fa-solid fa-fire"></i> ${recCnt} Record Qtr + Down</span>
                        <span class="vivek-mark-12q"><i class="fa-solid fa-crown"></i> ${q12Cnt} 12Q Peak</span>
                    </div>
                </div>
                ${rows.length === 0 ? `
                    <div style="padding:1.4rem; text-align:center; color:var(--text-muted); font-size:0.85rem;">
                        No companies in this group match your current filters.
                    </div>
                ` : `
                    <div class="rs-ind-table-wrap">
                        <table class="rs-ind-table">
                            <thead>
                                <tr>
                                    <th>#</th>
                                    <th>Stock &amp; Sheet Group</th>
                                    <th>CMP (₹)</th>
                                    <th>Top (₹)</th>
                                    <th>% Down from Top</th>
                                    <th>52W Low / High &amp; Close %</th>
                                    <th>Quarterly Result &amp; Record Status</th>
                                    <th>Chart Pattern Getting Created</th>
                                    <th>SL / Target 1</th>
                                    <th>Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${rows.map((s, idx) => {
                                    const isBullPat = !(s.pattern || '').includes('Downtrend') && !(s.pattern || '').includes('No Daily');
                                    return `
                                    <tr class="${s.is_record_profit_price_down ? 'vivek-row-12q' : ''}">
                                        <td><strong>${idx + 1}</strong></td>
                                        <td>
                                            <strong>${escHtml(s.symbol)}</strong>
                                            <small class="rs-row-name">${escHtml(s.name)} &bull; <span class="text-cyan">${escHtml(s.v40_category || s.sector || '')}</span></small>
                                        </td>
                                        <td>₹${Number(s.current_price || 0).toLocaleString('en-IN')}</td>
                                        <td>₹${Number(s.highest_price || 0).toLocaleString('en-IN')}</td>
                                        <td class="text-amber">
                                            <strong>-${s.pct_down_from_high}%</strong>
                                            <small class="rs-row-name text-green">+${s.upside_to_high_pct}% to top</small>
                                        </td>
                                        <td>${render52WeekMarkCell(s)}</td>
                                        <td>${renderQtrResultMark(s)}</td>
                                        <td>
                                            <span class="badge ${isBullPat ? 'badge-cyan' : 'badge-neutral'}" style="font-size:0.66rem;">${escHtml(s.pattern)}</span>
                                            <span class="v40-pat-desc">${escHtml(s.pattern_desc || '')}</span>
                                        </td>
                                        <td style="font-size:0.74rem; white-space:nowrap;">
                                            <div>SL: <strong class="text-red">₹${Number(s.stop_loss || 0).toLocaleString('en-IN')}</strong></div>
                                            <div>T1: <strong class="text-green">₹${Number(s.target1 || 0).toLocaleString('en-IN')}</strong></div>
                                        </td>
                                        <td style="white-space:nowrap;">
                                            <button class="btn btn-secondary btn-xs btn-rs-chart" data-symbol="${escHtml(s.symbol)}" title="Inspect Candlestick Chart">
                                                <i class="fa-solid fa-chart-line"></i>
                                            </button>
                                            <button class="btn btn-secondary btn-xs btn-v40-intel" data-symbol="${escHtml(s.symbol)}" data-name="${escHtml(s.name)}" title="Verified News &amp; Corporate Filings">
                                                <i class="fa-solid fa-newspaper text-cyan"></i>
                                            </button>
                                            <button class="btn btn-primary btn-xs btn-calc"
                                                data-symbol="${escHtml(s.symbol)}"
                                                data-price="${s.current_price}"
                                                data-sl="${s.stop_loss}"
                                                data-t1="${s.target1}"
                                                title="Position Calculator">
                                                <i class="fa-solid fa-calculator"></i>
                                            </button>
                                        </td>
                                    </tr>
                                `;
                                }).join('')}
                            </tbody>
                        </table>
                    </div>
                `}
                <div id="v40-intel-slot-${hdrCls}" style="padding: 0 1rem 0.75rem;"></div>
            </div>
        `;
    };

    const showV40 = state.vivekV40View === 'BOTH' || state.vivekV40View === 'V40';
    const showV40Next = state.vivekV40View === 'BOTH' || state.vivekV40View === 'V40Next';

    let html = `
        <div class="zanger-top-suite">
            <div class="rs-rot-benchbar">
                <div class="rs-rot-bench-items">
                    <span><i class="fa-solid fa-crown text-gold"></i> <strong>V40:</strong> <strong class="text-gold">${v40RawCount}</strong> Stocks</span>
                    <span>&bull;</span>
                    <span><i class="fa-solid fa-layer-group text-purple"></i> <strong>V40 Next:</strong> <strong style="color:#c084fc;">${v40NextRawCount}</strong> Stocks</span>
                    <span>&bull;</span>
                    <span><i class="fa-solid fa-fire text-amber"></i> <strong>Highest-Ever Qtr + Price Down:</strong> <strong class="text-green">${recDownCount}</strong></span>
                    <span>&bull;</span>
                    <span><i class="fa-solid fa-award text-cyan"></i> <strong>12Q High + Price Down:</strong> <strong class="text-cyan">${q12DownCount}</strong></span>
                    <span>&bull;</span>
                    <span><i class="fa-solid fa-shapes text-green"></i> <strong>Active Chart Setups:</strong> <strong>${bullishPatCount}</strong></span>
                </div>
                <div style="font-size:0.74rem; color:var(--text-muted);">
                    Alcohol-policy excluded: ${escHtml(skippedAlc)}
                </div>
            </div>

            <div class="vivek-filter-bar">
                <div class="vivek-pill-group">
                    <span style="font-size:0.74rem; font-weight:700; color:var(--text-muted); margin-right:0.2rem;"><i class="fa-solid fa-filter"></i> Filter:</span>
                    <button class="pill ${state.vivekV40Filter === 'ALL' ? 'active' : ''}" data-vv40f="ALL">All V40 &amp; V40 Next (${allV40.length})</button>
                    <button class="pill pill-12q ${state.vivekV40Filter === 'RECORD_DOWN' ? 'active' : ''}" data-vv40f="RECORD_DOWN">
                        <i class="fa-solid fa-fire"></i> Highest-Ever Qtr + Price Down (${recDownCount})
                    </button>
                    <button class="pill ${state.vivekV40Filter === '12Q_DOWN' ? 'active' : ''}" data-vv40f="12Q_DOWN">
                        12Q Highest + Price Down (${q12DownCount})
                    </button>
                    <button class="pill ${state.vivekV40Filter === 'BULLISH_PATTERNS' ? 'active' : ''}" data-vv40f="BULLISH_PATTERNS">
                        Active Chart Patterns Only (${bullishPatCount})
                    </button>
                    <button class="pill ${state.vivekV40Filter === 'NEAR_52W_LOW' ? 'active' : ''}" data-vv40f="NEAR_52W_LOW">
                        Near 52W Low (${nearLowCount})
                    </button>
                    <button class="pill ${state.vivekV40Filter === 'NEAR_52W_HIGH' ? 'active' : ''}" data-vv40f="NEAR_52W_HIGH">
                        Near 52W High (${nearHighCount})
                    </button>
                </div>

                <div class="vivek-pill-group">
                    <span style="font-size:0.74rem; font-weight:700; color:var(--text-muted); margin-right:0.2rem;"><i class="fa-solid fa-columns"></i> Section:</span>
                    <button class="pill ${state.vivekV40View === 'BOTH' ? 'active' : ''}" data-vv40v="BOTH">Both Sections</button>
                    <button class="pill ${state.vivekV40View === 'V40' ? 'active' : ''}" data-vv40v="V40">V40 Only (${v40List.length})</button>
                    <button class="pill ${state.vivekV40View === 'V40Next' ? 'active' : ''}" data-vv40v="V40Next">V40 Next Only (${v40NextList.length})</button>
                </div>
            </div>

            <div class="zanger-pattern-pills">
                <button class="pill ${state.vivekV40Pat === 'ALL' ? 'active' : ''}" data-vv40p="ALL">All Patterns (${filtered.length})</button>
                <button class="pill ${state.vivekV40Pat === 'Cup' ? 'active' : ''}" data-vv40p="Cup">Cup &amp; Handle</button>
                <button class="pill ${state.vivekV40Pat === 'Triangle' ? 'active' : ''}" data-vv40p="Triangle">Ascending Triangle</button>
                <button class="pill ${state.vivekV40Pat === 'Double Bottom' ? 'active' : ''}" data-vv40p="Double Bottom">Double Bottom</button>
                <button class="pill ${state.vivekV40Pat === 'Flat Base' ? 'active' : ''}" data-vv40p="Flat Base">Flat Base</button>
                <button class="pill ${state.vivekV40Pat === 'Accumulation' ? 'active' : ''}" data-vv40p="Accumulation">Accumulation Box</button>
                <button class="pill ${state.vivekV40Pat === 'Recovery' ? 'active' : ''}" data-vv40p="Recovery">Stage-2 Recovery</button>
                <button class="pill ${state.vivekV40Pat === 'Reclaim' ? 'active' : ''}" data-vv40p="Reclaim">20 EMA Reclaim</button>
                <button class="pill ${state.vivekV40Pat === 'Bottoming Base' ? 'active' : ''}" data-vv40p="Bottoming Base">Stage-1 Bottoming Base</button>
            </div>
        </div>

        <div class="vivek-dual-sections">
            ${showV40 ? renderV40Table(
                'Section 1: V40 Portfolio Universe (Core Blue-Chips)',
                '40 V40 compounders (with LT, SBIN, VOLTAS, MARUTI replacements) sorted by % Down from Top',
                'v40-card',
                'v40',
                'fa-solid fa-crown text-gold',
                v40List
            ) : ''}
            ${showV40Next ? renderV40Table(
                'Section 2: V40 Next Portfolio Universe (Emerging Leaders)',
                `37 non-alcohol V40 Next growth leaders (skipped alcohol stocks: ${skippedAlc}) sorted by % Down from Top`,
                'v40next-card',
                'v40next',
                'fa-solid fa-layer-group text-cyan',
                v40NextList
            ) : ''}
        </div>
    `;

    el.signalsContainer.innerHTML = html;

    el.signalsContainer.querySelectorAll('[data-vv40f]').forEach(btn => {
        btn.addEventListener('click', () => {
            state.vivekV40Filter = btn.dataset.vv40f || 'ALL';
            renderVivekSection();
        });
    });

    el.signalsContainer.querySelectorAll('[data-vv40v]').forEach(btn => {
        btn.addEventListener('click', () => {
            state.vivekV40View = btn.dataset.vv40v || 'BOTH';
            renderVivekSection();
        });
    });

    el.signalsContainer.querySelectorAll('[data-vv40p]').forEach(btn => {
        btn.addEventListener('click', () => {
            state.vivekV40Pat = btn.dataset.vv40p || 'ALL';
            renderVivekSection();
        });
    });

    el.signalsContainer.querySelectorAll('.btn-v40-intel').forEach(btn => {
        btn.addEventListener('click', async () => {
            const sym = btn.dataset.symbol;
            const nm = btn.dataset.name || '';
            const card = btn.closest('.vivek-section-card');
            const slot = card ? card.querySelector('[id^="v40-intel-slot-"]') : null;
            if (!slot) return;
            btn.disabled = true;
            try {
                const resp = await fetch(`/api/stock/${encodeURIComponent(sym)}/intelligence?name=${encodeURIComponent(nm)}`);
                const intel = await resp.json();
                slot.innerHTML = renderStockIntelligencePanel(intel, sym) || '<div class="intel-empty">No recent filings/news available.</div>';
                slot.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            } catch (e) {
                slot.innerHTML = '<div class="intel-empty">Unable to load verified news right now.</div>';
            } finally {
                btn.disabled = false;
            }
        });
    });

    el.signalsContainer.querySelectorAll('.btn-rs-chart').forEach(btn => {
        btn.addEventListener('click', () => {
            const sym = btn.dataset.symbol;
            const match = allV40.find(x => x.symbol === sym) || sym;
            openChartModal(match);
        });
    });

    el.signalsContainer.querySelectorAll('.btn-calc').forEach(btn => {
        btn.addEventListener('click', () => {
            openCalcModal(btn.dataset.symbol, btn.dataset.price, btn.dataset.sl, btn.dataset.t1);
        });
    });
}

// Create a Single Signal Card Component
function createSignalCard(s) {
    const card = document.createElement('div');
    const isActionable = Boolean(s.is_actionable);
    const suitabilityStr = String(s.suitability || '');
    const isOverextended = suitabilityStr.includes('OVEREXTENDED') || suitabilityStr.includes('OVER-DUMPED');
    const isInvalidated = suitabilityStr.includes('INVALIDATED') || suitabilityStr.includes('BREAKDOWN');

    card.className = `signal-card ${isActionable ? 'signal-card-actionable' : (isOverextended ? 'signal-card-overextended' : 'signal-card-invalidated')}`;
    if (s.enhanced_option && s.enhanced_option.vol_confirmed) {
        card.classList.add('signal-card-pro');
    }

    const isBuy = s.signal_type === 'BUY';
    const pctChange = parseFloat(s.pct_from_trigger) || 0.0;
    const pctChangeColor = pctChange >= 0 ? 'text-green' : 'text-red';
    const pctChangeSign = pctChange > 0 ? '+' : '';

    // Age / Time Badge
    let ageBadge = '';
    if (state.mode === 'daily') {
        if (s.days_ago === 0) {
            ageBadge = '<span class="badge badge-success"><span class="pulse-dot"></span> TODAY (FRESH)</span>';
        } else if (s.days_ago === 1) {
            ageBadge = '<span class="badge badge-secondary">1 DAY AGO</span>';
        } else {
            ageBadge = `<span class="badge badge-secondary">${s.days_ago || 0} DAYS AGO</span>`;
        }
    } else if (state.mode === 'momentum') {
        ageBadge = '<span class="badge badge-success"><span class="pulse-dot"></span> MOMENTUM LEADER</span>';
    } else if (state.mode === 'rsi') {
        const rsBadge = s.rs_rating ? `RS ${s.rs_rating} LEADER` : 'RS > 80 LEADER';
        ageBadge = `<span class="badge badge-success"><span class="pulse-dot"></span> ${rsBadge}</span>`;
    } else {
        // Intraday (Bars / Minutes)
        if ((s.bars_ago || 0) <= 1) {
            ageBadge = '<span class="badge badge-success"><span class="pulse-dot"></span> LIVE / JUST NOW</span>';
        } else if ((s.bars_ago || 0) <= 4) {
            ageBadge = `<span class="badge badge-secondary">${(s.bars_ago || 0) * 15} MINS AGO</span>`;
        } else {
            ageBadge = `<span class="badge badge-secondary">${s.days_ago || 0}h AGO (${s.bars_ago || 0} bars)</span>`;
        }
    }

    // Suitability Verdict Badge
    let verdictBadge = '';
    if (isActionable) {
        verdictBadge = `<span class="badge badge-success"><i class="fa-solid fa-circle-check"></i> ${suitabilityStr}</span>`;
    } else if (isOverextended) {
        verdictBadge = `<span class="badge badge-warning"><i class="fa-solid fa-triangle-exclamation"></i> ${suitabilityStr}</span>`;
    } else if (isInvalidated) {
        verdictBadge = `<span class="badge badge-danger"><i class="fa-solid fa-ban"></i> ${suitabilityStr}</span>`;
    } else {
        verdictBadge = `<span class="badge badge-amber"><i class="fa-solid fa-shield"></i> ${suitabilityStr}</span>`;
    }

    const proScoreBadge = s.confidence_label ?
        `<span class="badge badge-pro"><i class="fa-solid fa-gauge-high"></i> ${s.confidence_label}</span>` :
        (s.enhanced_option ? `<span class="badge badge-pro"><i class="fa-solid fa-crown"></i> PRO SCORE ${s.enhanced_option.pro_score}</span>` : '');

    card.innerHTML = `
        <div class="card-top-row">
            <div class="stock-identity">
                <span class="stock-symbol">${s.symbol}</span>
                <div>
                    <div class="stock-name">${s.name}</div>
                    <span class="stock-sector">${s.sector}</span>
                </div>
            </div>
            <div class="card-status-badges">
                <span class="badge ${isBuy ? 'badge-success' : 'badge-danger'}">
                    <i class="fa-solid ${isBuy ? 'fa-arrow-trend-up' : 'fa-arrow-trend-down'}"></i> ${s.signal_type}
                </span>
                ${ageBadge}
                ${verdictBadge}
                ${proScoreBadge}
            </div>
        </div>

        <div class="metrics-strip">
            <div class="m-item">
                <span class="m-label">Current Price</span>
                <span class="m-val">₹${s.current_price.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
            </div>
            <div class="m-item">
                <span class="m-label">Trigger Price</span>
                <span class="m-val">₹${s.trigger_price.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
            </div>
            <div class="m-item">
                <span class="m-label">Move Since Trigger</span>
                <span class="m-val ${pctChangeColor}">${pctChangeSign}${s.pct_from_trigger.toFixed(2)}%</span>
            </div>
            <div class="m-item">
                <span class="m-label">${s.main_ema_name}</span>
                <span class="m-val" style="color: var(--accent-cyan)">₹${s.main_ema.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
            </div>
            <div class="m-item">
                <span class="m-label">Supertrend (10,3)</span>
                <span class="m-val" style="color: ${s.supertrend_direction.includes('Bullish') ? 'var(--bullish-green)' : 'var(--bearish-red)'}">
                    ₹${s.supertrend.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                </span>
            </div>
            <div class="m-item">
                <span class="m-label">Stop-Loss (Supertrend)</span>
                <span class="m-val text-red">₹${s.stop_loss.toLocaleString('en-IN', { minimumFractionDigits: 2 })} (-${s.risk_pct}%)</span>
                <div style="font-size:0.75rem; color:var(--text-secondary); margin-top:2px;">
                    <span style="color:var(--accent-gold); font-weight:700;"><i class="fa-solid fa-shield-halved"></i> 5% Rule SL:</span>
                    <strong style="color:#fff;">₹${(s.sl_5pct || (s.current_price * 0.95)).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
                </div>
                ${renderDanZangerSlLine(s)}
            </div>
            <div class="m-item">
                <span class="m-label">Target 1 (1:1.5)</span>
                <span class="m-val text-green">₹${s.target1.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
            </div>
            <div class="m-item">
                <span class="m-label">Target 2 (1:2.5)</span>
                <span class="m-val text-green">₹${s.target2.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
            </div>
            ${s.target3 ? `
            <div class="m-item">
                <span class="m-label">Target 3 (4R)</span>
                <span class="m-val text-green">₹${s.target3.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
            </div>` : ''}
        </div>

        ${s.fundamentals ? `
        <div class="metrics-strip" style="background: rgba(255, 215, 0, 0.05); border: 1px solid rgba(255, 215, 0, 0.2); border-radius: 8px; margin-top: 0.5rem; margin-bottom: 0.75rem;">
            <div class="m-item">
                <span class="m-label" style="color: var(--accent-gold);"><i class="fa-solid fa-building-columns"></i> Market Cap</span>
                <span class="m-val" style="color: #fff;">₹${(s.fundamentals.mcap || 0).toLocaleString('en-IN')} Cr</span>
            </div>
            <div class="m-item">
                <span class="m-label" style="color: var(--accent-gold);"><i class="fa-solid fa-chart-line"></i> ROCE</span>
                <span class="m-val text-green">${s.fundamentals.roce}%</span>
            </div>
            <div class="m-item">
                <span class="m-label" style="color: var(--accent-gold);"><i class="fa-solid fa-sack-dollar"></i> ${(state.mode === 'momentum' || state.mode === 'rsi') ? 'Latest Qtr NP' : 'Net Profit (YoY)'}</span>
                <span class="m-val ${(s.fundamentals.np_growth_pct || 0) >= 0 ? 'text-green' : 'text-red'}">₹${(s.fundamentals.np || 0).toLocaleString('en-IN')} Cr (${(s.fundamentals.np_growth_pct || 0) > 0 ? '+' : ''}${s.fundamentals.np_growth_pct || 0}%)</span>
                ${(state.mode === 'momentum' || state.mode === 'rsi') ? '<div style="font-size:0.7rem; color:var(--text-secondary); margin-top:2px;">Annual NP &gt; ₹100 Cr &bull; YoY Growth Passed</div>' : ''}
            </div>
            <div class="m-item">
                <span class="m-label" style="color: var(--accent-gold);"><i class="fa-solid fa-cart-shopping"></i> ${(state.mode === 'momentum' || state.mode === 'rsi') ? 'Latest Qtr Sales' : 'Sales (YoY)'}</span>
                <span class="m-val ${(s.fundamentals.sales_growth_pct || 0) >= 0 ? 'text-green' : 'text-red'}">₹${(s.fundamentals.sales || 0).toLocaleString('en-IN')} Cr (${(s.fundamentals.sales_growth_pct || 0) > 0 ? '+' : ''}${s.fundamentals.sales_growth_pct || 0}%)</span>
                ${(state.mode === 'momentum' || state.mode === 'rsi') ? '<div style="font-size:0.7rem; color:var(--text-secondary); margin-top:2px;">Annual Sales YoY Growth Passed</div>' : ''}
            </div>
            <div class="m-item">
                <span class="m-label" style="color: var(--accent-gold);"><i class="fa-solid fa-scale-balanced"></i> Debt to Equity</span>
                <span class="m-val" style="color: var(--bullish-green);">${s.fundamentals.debt_to_equity}</span>
            </div>
            ${s.fundamentals.pe ? `
            <div class="m-item">
                <span class="m-label" style="color: var(--accent-gold);"><i class="fa-solid fa-scale-unbalanced"></i> P/E</span>
                <span class="m-val" style="color: #fff;">${s.fundamentals.pe}</span>
            </div>` : ''}
        </div>
        ` : ''}

        <div class="card-analysis-row">
            <div class="analysis-reason">
                <i class="fa-solid fa-circle-info" style="color: var(--accent-cyan); margin-top: 2px;"></i>
                <span><strong>Algo Diagnosis:</strong> ${s.reasons.join(' | ')}</span>
            </div>
            <div class="analysis-action-plan">
                <i class="fa-solid fa-bullseye" style="color: var(--bullish-green); margin-top: 2px;"></i>
                <span><strong>Action Plan:</strong> ${s.action_plan}</span>
            </div>
        </div>

        <div class="card-actions-row">
            <div class="card-extra-pills">
                <span><i class="fa-solid fa-clock"></i> ${state.mode === 'intraday' ? 'Trigger Bar:' : 'Trigger Date:'} <strong>${s.trigger_date || 'Active Setup'}</strong></span>
                <span>&bull;</span>
                <span>Timeframe: <strong>${s.timeframe || 'Daily'}</strong></span>
                <span>&bull;</span>
                <span>RSI: <strong>${s.rsi14 !== undefined ? s.rsi14 : (s.daily_rsi || '--')}</strong></span>
                ${s.rs_rating !== undefined ? `<span>&bull;</span><span>RS Rating: <strong class="text-green">${s.rs_rating}/99</strong>${s.nse_rank ? ` <small class="text-muted">(#${s.nse_rank}/${s.nse_universe_size} NSE &gt;500Cr)</small>` : ''}</span>` : ''}
                ${s.rs_3m_rating !== undefined ? `<span>&bull;</span><span>3M RS: <strong class="text-cyan">${s.rs_3m_rating}/99</strong></span>` : ''}
                ${s.day_chg_pct !== undefined ? `<span>&bull;</span><span>1D: <strong class="${s.day_chg_pct >= 0 ? 'text-green' : 'text-red'}">${s.day_chg_pct > 0 ? '+' : ''}${s.day_chg_pct}%</strong></span>` : ''}
                ${s.week_chg_pct !== undefined ? `<span>&bull;</span><span>1W: <strong class="${s.week_chg_pct >= 0 ? 'text-green' : 'text-red'}">${s.week_chg_pct > 0 ? '+' : ''}${s.week_chg_pct}%</strong></span>` : ''}
                ${s.rs_composite !== undefined ? `<span>&bull;</span><span>RS Score: <strong class="text-cyan">${s.rs_composite > 0 ? '+' : ''}${s.rs_composite}</strong></span>` : ''}
                ${s.roc60 !== undefined ? `<span>&bull;</span><span>3M: <strong class="${s.roc60 >= 0 ? 'text-green' : 'text-red'}">${s.roc60 > 0 ? '+' : ''}${s.roc60}%</strong></span>` : ''}
                ${s.rs_vs_nifty_3m !== undefined ? `<span>&bull;</span><span>vs Nifty: <strong class="${s.rs_vs_nifty_3m >= 0 ? 'text-cyan' : 'text-red'}">${s.rs_vs_nifty_3m > 0 ? '+' : ''}${s.rs_vs_nifty_3m}%</strong></span>` : ''}
                <span>&bull;</span>
                <span>Vol Ratio: <strong>${s.volume_ratio !== undefined ? s.volume_ratio : 1.0}x</strong></span>
                ${s.avg_volume_20d ? `<span>&bull;</span><span>Avg Vol (20D): <strong class="text-cyan">${s.avg_volume_20d >= 1000000 ? (s.avg_volume_20d / 1000000).toFixed(2) + 'M' : Math.round(s.avg_volume_20d / 1000) + 'K'}</strong></span>` : ''}
                ${s.adx14 ? `<span>&bull;</span><span>ADX: <strong>${s.adx14}</strong></span>` : ''}
                ${s.macd_hist !== undefined ? `<span>&bull;</span><span>MACD: <strong>${s.macd_hist > 0 ? '+' : ''}${s.macd_hist}</strong></span>` : ''}
                ${s.roc20 !== undefined ? `<span>&bull;</span><span>ROC20: <strong>${s.roc20 > 0 ? '+' : ''}${s.roc20}%</strong></span>` : ''}
            </div>

            <div class="card-btn-group">
                <button class="btn btn-secondary btn-sm btn-chart" data-symbol="${s.symbol}">
                    <i class="fa-solid fa-chart-candlestick"></i> View ${state.mode === 'intraday' ? '15m' : 'Daily'} Chart
                </button>
                <button class="btn btn-primary btn-sm btn-calc" 
                    data-symbol="${s.symbol}" 
                    data-price="${s.current_price}" 
                    data-sl="${s.stop_loss}" 
                    data-t1="${s.target1}">
                    <i class="fa-solid fa-calculator"></i> Size Position
                </button>
            </div>
        </div>
    `;

    // Bind Button Clicks
    card.querySelector('.btn-chart').addEventListener('click', () => {
        openChartModal(s);
    });

    card.querySelector('.btn-calc').addEventListener('click', (e) => {
        const btn = e.currentTarget;
        openCalcModal(
            btn.dataset.symbol,
            btn.dataset.price,
            btn.dataset.sl,
            btn.dataset.t1
        );
    });

    const btnFlag = card.querySelector('.btn-toggle-rsi-flag');
    if (btnFlag) {
        btnFlag.addEventListener('click', async (e) => {
            const sym = e.currentTarget.dataset.symbol;
            const price = parseFloat(e.currentTarget.dataset.price) || 0;
            try {
                btnFlag.disabled = true;
                btnFlag.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Updating...';
                const res = await fetch('/api/rsi/flag', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ symbol: sym, entry_price: price })
                });
                const data = await res.json();
                if (data.status === 'flagged') {
                    showNotification(`Flagged ${sym} for RSI trailing exit monitoring!`, 'success');
                    s.is_flagged = true;
                } else if (data.status === 'unflagged') {
                    showNotification(`Unflagged ${sym}`, 'info');
                    s.is_flagged = false;
                }
                renderSignals();
            } catch (err) {
                console.error(err);
                showNotification('Failed to update flag state', 'danger');
            } finally {
                btnFlag.disabled = false;
            }
        });
    }

    return card;
}

// Open Interactive Candlestick Chart Modal
async function openChartModal(input) {
    let sym = '';
    let s = null;

    if (typeof input === 'string') {
        sym = input.trim().toUpperCase();
        s = portfolioState.holdings.find(h => h.symbol === sym) ||
            portfolioState.watchlist.find(w => w.symbol === sym) ||
            { symbol: sym, name: sym };
    } else if (input && typeof input === 'object') {
        s = input;
        sym = (s.symbol || '').toUpperCase();
    }

    if (!sym) return;

    // Use daily mode if in portfolio view, else respect active screener mode
    const chartMode = (state.mode === 'intraday') ? 'intraday' : 'daily';
    const isIntraday = chartMode === 'intraday';

    // Header & Badges
    const stockName = s.name || sym;
    const tfLabel = isIntraday ? '15m Intraday' : 'Daily Candlesticks';
    el.modalStockTitle.textContent = `${sym} - ${stockName} (${tfLabel})`;

    const signalBadge = s.signal_type ?
        `<span class="badge ${s.signal_type === 'BUY' ? 'badge-success' : 'badge-danger'}">${s.signal_type}</span>` :
        (s.exit_verdict ? `<span class="badge badge-${s.verdict_badge || 'success'}">${s.exit_verdict}</span>` : '');

    const ageBadge = s.days_ago !== undefined ?
        `<span class="badge badge-secondary">${isIntraday ? `${s.days_ago}h ago` : `${s.days_ago}d ago`}</span>` :
        (s.hold_days !== undefined ? `<span class="badge badge-secondary">Hold: ${s.hold_days}d</span>` : '');

    const suitBadge = s.suitability ?
        `<span class="badge ${s.is_actionable ? 'badge-success' : 'badge-warning'}">${s.suitability}</span>` : '';

    const sma10Badge = s.is_reaching_sma10 ?
        `<span class="badge badge-amber badge-pulsing"><i class="fa-solid fa-bell"></i> ${s.is_touching_sma10 ? 'Testing' : 'Reaching'} 10 SMA (₹${s.sma10})</span>` : '';

    el.modalStockBadges.innerHTML = `${signalBadge} ${ageBadge} ${suitBadge} ${sma10Badge}`;

    // Stats bar
    const cmp = s.current_price || '--';
    const mainEmaName = isIntraday ? '200 EMA' : '50 EMA';
    const mainEmaVal = s.main_ema || s.ema50 || '--';
    const stVal = s.supertrend || '--';
    const isBull = s.supertrend_dir === 1 || s.signal_type === 'BUY';
    const stColor = isBull ? 'var(--bullish-green)' : 'var(--bearish-red)';
    const slVal = s.trailing_sl || s.suggested_sl || s.stop_loss || '--';
    const t1Val = s.target_price_action_high || s.target1 || '--';
    const sma10Html = s.sma10 ? `<span>10 SMA: <strong style="color: #fbbf24">₹${s.sma10}</strong> <small style="color:${(s.dist_from_sma10_pct || 0) >= 0 ? '#4ade80' : '#f87171'}">(${(s.dist_from_sma10_pct || 0) >= 0 ? '+' : ''}${s.dist_from_sma10_pct || 0}%)</small></span>` : '';

    el.modalStatsBar.innerHTML = `
        <span>CMP: <strong>₹${cmp}</strong></span>
        ${sma10Html}
        <span>${mainEmaName}: <strong style="color: var(--accent-cyan)">₹${mainEmaVal}</strong></span>
        <span>Supertrend: <strong style="color: ${stColor}">₹${stVal}</strong></span>
        <span>Stop-Loss: <strong class="text-red">₹${slVal}</strong></span>
        <span>Target: <strong class="text-green">₹${t1Val}</strong></span>
    `;

    // Legend adjustments
    const sma10Pill = document.getElementById('legend-sma10-pill');
    if (!isIntraday) {
        if (sma10Pill) sma10Pill.classList.remove('hidden');
        el.legendEmaLabel.textContent = '50 EMA';
        if (state.mode === 'portfolio') {
            el.legendSecondaryPill.classList.add('hidden');
        } else {
            el.legendSecondaryPill.classList.remove('hidden');
        }
    } else {
        if (sma10Pill) sma10Pill.classList.add('hidden');
        el.legendEmaLabel.textContent = '200 EMA (Intraday)';
        el.legendSecondaryPill.classList.add('hidden');
    }

    el.chartModal.classList.remove('hidden');

    try {
        const resp = await fetch(`/api/stock/${sym}?mode=${chartMode}`);
        const chartData = await resp.json();
        if (chartData.error) {
            console.error('Failed to load chart data:', chartData.error);
            return;
        }
        state.currentChartData = chartData;

        const chartSignal = {
            stop_loss: parseFloat(slVal) || null,
            target1: parseFloat(t1Val) || null,
            ...s
        };

        renderCandlestickChart(chartData, chartSignal);
    } catch (err) {
        console.error('Failed to load chart data:', err);
    }
}

// Render High-Resolution Candlestick Chart on Canvas
function renderCandlestickChart(chartData, signalInfo) {
    const canvas = el.chartCanvas;
    const ctx = canvas.getContext('2d');

    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);

    const w = rect.width;
    const h = rect.height;

    // Background
    ctx.fillStyle = '#090d16';
    ctx.fillRect(0, 0, w, h);

    const candles = chartData.candles || [];
    if (candles.length === 0) return;

    // Show last 65 candles for high clarity
    const visibleCandles = candles.slice(-65);
    const n = visibleCandles.length;

    let minPrice = Infinity;
    let maxPrice = -Infinity;

    visibleCandles.forEach(c => {
        if (c.low < minPrice) minPrice = c.low;
        if (c.high > maxPrice) maxPrice = c.high;
    });

    if (signalInfo && signalInfo.stop_loss && signalInfo.stop_loss < minPrice) minPrice = signalInfo.stop_loss * 0.99;
    if (signalInfo && signalInfo.target1 && signalInfo.target1 > maxPrice) maxPrice = signalInfo.target1 * 1.01;

    const padPrice = (maxPrice - minPrice) * 0.08;
    minPrice -= padPrice;
    maxPrice += padPrice;
    const priceRange = maxPrice - minPrice;

    const paddingLeft = 15;
    const paddingRight = 80;
    const paddingTop = 20;
    const paddingBottom = 30;

    const plotW = w - paddingLeft - paddingRight;
    const plotH = h - paddingTop - paddingBottom;

    const priceToY = (p) => paddingTop + plotH - ((p - minPrice) / priceRange) * plotH;
    const candleW = Math.max(2, (plotW / n) * 0.7);
    const stepX = plotW / n;

    // Grid Lines
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
    ctx.lineWidth = 1;
    ctx.fillStyle = '#64748b';
    ctx.font = '10px JetBrains Mono';
    ctx.textAlign = 'left';

    const numGridLines = 6;
    for (let i = 0; i <= numGridLines; i++) {
        const gridPrice = minPrice + (priceRange / numGridLines) * i;
        const y = priceToY(gridPrice);
        ctx.beginPath();
        ctx.moveTo(paddingLeft, y);
        ctx.lineTo(w - paddingRight, y);
        ctx.stroke();

        ctx.fillText('₹' + gridPrice.toFixed(1), w - paddingRight + 8, y + 3);
    }

    const timeToXMap = {};
    visibleCandles.forEach((c, idx) => {
        timeToXMap[c.time] = paddingLeft + (idx + 0.5) * stepX;
    });

    // Secondary EMA (200 EMA on daily screener; hidden in portfolio view for pure 50 EMA focus)
    if (chartData.secondary_ema && chartData.secondary_ema.length > 0 && state.mode !== 'portfolio') {
        ctx.beginPath();
        ctx.strokeStyle = '#8b5cf6';
        ctx.lineWidth = 1.5;
        let started = false;
        chartData.secondary_ema.forEach(p => {
            if (timeToXMap[p.time] !== undefined) {
                const x = timeToXMap[p.time];
                const y = priceToY(p.value);
                if (!started) { ctx.moveTo(x, y); started = true; }
                else { ctx.lineTo(x, y); }
            }
        });
        ctx.stroke();
    }

    // 10 SMA Line (Warm Amber)
    if (chartData.sma10 && chartData.sma10.length > 0) {
        ctx.beginPath();
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 1.8;
        let started = false;
        chartData.sma10.forEach(p => {
            if (timeToXMap[p.time] !== undefined) {
                const x = timeToXMap[p.time];
                const y = priceToY(p.value);
                if (!started) { ctx.moveTo(x, y); started = true; }
                else { ctx.lineTo(x, y); }
            }
        });
        ctx.stroke();
    }

    // Main EMA (50 EMA for Daily or 200 EMA for Intraday)
    if (chartData.main_ema) {
        ctx.beginPath();
        ctx.strokeStyle = '#06b6d4';
        ctx.lineWidth = 2.0;
        let started = false;
        chartData.main_ema.forEach(p => {
            if (timeToXMap[p.time] !== undefined) {
                const x = timeToXMap[p.time];
                const y = priceToY(p.value);
                if (!started) { ctx.moveTo(x, y); started = true; }
                else { ctx.lineTo(x, y); }
            }
        });
        ctx.stroke();
    }

    // Supertrend Stepped Lines
    if (chartData.supertrend) {
        ctx.lineWidth = 2.0;
        let prevPoint = null;
        chartData.supertrend.forEach(p => {
            if (timeToXMap[p.time] !== undefined) {
                const x = timeToXMap[p.time];
                const y = priceToY(p.value);
                if (prevPoint) {
                    ctx.beginPath();
                    ctx.strokeStyle = p.color;
                    ctx.moveTo(prevPoint.x, prevPoint.y);
                    ctx.lineTo(x, y);
                    ctx.stroke();
                }
                prevPoint = { x, y };
            }
        });
    }

    // Draw Candlesticks
    visibleCandles.forEach((c, idx) => {
        const x = paddingLeft + (idx + 0.5) * stepX;
        const openY = priceToY(c.open);
        const closeY = priceToY(c.close);
        const highY = priceToY(c.high);
        const lowY = priceToY(c.low);

        const isGreen = c.close >= c.open;
        const candleColor = isGreen ? '#10b981' : '#f43f5e';

        // High-Low Wick
        ctx.beginPath();
        ctx.strokeStyle = candleColor;
        ctx.lineWidth = 1.2;
        ctx.moveTo(x, highY);
        ctx.lineTo(x, lowY);
        ctx.stroke();

        // Real Body
        ctx.fillStyle = candleColor;
        const bodyY = Math.min(openY, closeY);
        const bodyH = Math.max(Math.abs(closeY - openY), 1.5);
        ctx.fillRect(x - candleW / 2, bodyY, candleW, bodyH);

        // Date / Time labels on X-axis (every 10 candles)
        if (idx % 10 === 0 || idx === n - 1) {
            ctx.fillStyle = '#64748b';
            ctx.font = '9px JetBrains Mono';
            ctx.textAlign = 'center';
            const label = state.mode === 'daily' ? c.time.slice(5) : c.time.slice(11, 16);
            ctx.fillText(label, x, h - 10);
        }
    });

    // Horizontal Stop-Loss Line (Dashed Red)
    if (signalInfo.stop_loss) {
        const slY = priceToY(signalInfo.stop_loss);
        ctx.save();
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(paddingLeft, slY);
        ctx.lineTo(w - paddingRight, slY);
        ctx.stroke();
        ctx.fillStyle = '#ef4444';
        ctx.font = '10px JetBrains Mono';
        ctx.textAlign = 'left';
        ctx.fillText(`SL: ₹${signalInfo.stop_loss}`, w - paddingRight + 8, slY + 3);
        ctx.restore();
    }

    // Horizontal Target 1 Line (Dashed Green)
    if (signalInfo.target1) {
        const t1Y = priceToY(signalInfo.target1);
        ctx.save();
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = '#10b981';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(paddingLeft, t1Y);
        ctx.lineTo(w - paddingRight, t1Y);
        ctx.stroke();
        ctx.fillStyle = '#10b981';
        ctx.font = '10px JetBrains Mono';
        ctx.textAlign = 'left';
        ctx.fillText(`T1: ₹${signalInfo.target1}`, w - paddingRight + 8, t1Y + 3);
        ctx.restore();
    }
}

function getActivePortfolioRiskSettings() {
    const activeP = (portfolioState.allPortfolios || []).find(p => p.id === portfolioState.activePortfolioId);
    const capital = parseFloat(activeP?.total_capital ?? portfolioState.summary?.total_capital ?? 500000) || 500000;
    const riskPct = parseFloat(activeP?.max_risk_per_trade_pct ?? portfolioState.summary?.max_risk_per_trade_pct ?? 1.0) || 1.0;
    return { capital, riskPct };
}

// Open Position Sizing Calculator Modal
function openCalcModal(symbol = '', price = '', sl = '', t1 = '', customCapital = null, customRiskPct = null) {
    el.calcSymbol.value = (symbol || '').toUpperCase().trim();

    if (customCapital !== null && !isNaN(parseFloat(customCapital)) && parseFloat(customCapital) > 0) {
        el.calcCapital.value = parseFloat(customCapital);
    }
    if (customRiskPct !== null && !isNaN(parseFloat(customRiskPct)) && parseFloat(customRiskPct) > 0) {
        el.calcRiskPct.value = parseFloat(customRiskPct);
    }

    const activeRiskVal = parseFloat(el.calcRiskPct.value);
    document.querySelectorAll('.calc-risk-pill').forEach(pill => {
        pill.classList.toggle('active', Math.abs(parseFloat(pill.dataset.risk) - activeRiskVal) < 0.001);
    });

    const pNum = parseFloat(price);
    const slNum = parseFloat(sl);
    const t1Num = parseFloat(t1);

    el.calcEntryPrice.value = (!isNaN(pNum) && pNum > 0) ? pNum.toFixed(2) : '';
    el.calcStopLoss.value = (!isNaN(slNum) && slNum > 0) ? slNum.toFixed(2) : '';
    if (!isNaN(t1Num) && t1Num > 0) {
        el.calcTarget1.value = t1Num.toFixed(2);
    } else if (!isNaN(pNum) && pNum > 0) {
        el.calcTarget1.value = (pNum * 1.05).toFixed(2);
    } else {
        el.calcTarget1.value = '';
    }

    el.calcResults.classList.add('hidden');
    el.calcModal.classList.remove('hidden');

    if (!isNaN(pNum) && pNum > 0 && !isNaN(slNum) && slNum > 0 && Math.abs(pNum - slNum) > 0) {
        calculatePositionSizing();
    } else if (!el.calcSymbol.value) {
        setTimeout(() => el.calcSymbol.focus(), 50);
    } else {
        setTimeout(() => el.calcEntryPrice.focus(), 50);
    }
}

// Calculate Position Sizing
async function calculatePositionSizing() {
    const capital = parseFloat(el.calcCapital.value) || 200000;
    const riskPct = parseFloat(el.calcRiskPct.value) || 1.0;
    const entryPrice = parseFloat(el.calcEntryPrice.value) || 0;
    const stopLoss = parseFloat(el.calcStopLoss.value) || 0;
    const target1 = parseFloat(el.calcTarget1?.value) || 0;

    if (entryPrice <= 0 || stopLoss <= 0 || Math.abs(entryPrice - stopLoss) <= 0) return;

    try {
        const resp = await fetch('/api/calculate_position', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                capital: capital,
                risk_pct: riskPct,
                entry_price: entryPrice,
                stop_loss: stopLoss,
                target1: target1 > 0 ? target1 : null
            })
        });

        const res = await resp.json();
        if (res.error) {
            alert(res.error);
            return;
        }

        el.resMaxRisk.textContent = `₹${res.max_risk_amount.toLocaleString('en-IN')}`;
        el.resShares.textContent = `${res.shares_to_buy.toLocaleString('en-IN')} Shares`;
        el.resTotalInvest.textContent = `₹${res.total_investment.toLocaleString('en-IN')}`;
        el.resPortfolioPct.textContent = `${res.portfolio_allocation_pct}% of Capital`;
        el.resProfitT1.textContent = `+₹${res.profit_target1.toLocaleString('en-IN')}`;
        el.resProfitT2.textContent = `+₹${res.profit_target2.toLocaleString('en-IN')}`;

        el.calcResults.classList.remove('hidden');
    } catch (err) {
        console.error('Calculation error:', err);
    }
}

// ==============================================================================
// PRO SWING TRADER PORTFOLIO & REAL-TIME ANALYZER CONTROLLER
// ==============================================================================

const portfolioState = {
    holdings: [],
    watchlist: [],
    history: [],
    summary: {},
    history_stats: {},
    activeSubtab: 'holdings',
    addType: 'watchlist',
    pendingConfirmAction: null,
    holdingsFilter: 'all',
    allPortfolios: [],
    activePortfolioId: 'default',
    activePortfolioName: 'Main Swing Portfolio',
    lastQuickAnalysis: null
};

function escapeHtml(str) {
    if (!str) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

function initPortfolioManager() {
    const segBtnWatchlist = document.getElementById('seg-btn-watchlist');
    const segBtnHolding = document.getElementById('seg-btn-holding');
    const holdingFields = document.getElementById('holding-fields');
    const watchlistFields = document.getElementById('watchlist-fields');
    const btnAddText = document.getElementById('btn-add-text');
    const pForm = document.getElementById('portfolio-add-form');
    const inputSymbol = document.getElementById('input-p-symbol');
    const btnQuickAnalyze = document.getElementById('btn-quick-analyze');
    const quickChips = document.querySelectorAll('#quick-stock-chips .chip');
    const btnToggleRules = document.getElementById('btn-toggle-pro-rules');
    const proRulesContent = document.getElementById('pro-rules-content');
    const toggleRulesText = document.getElementById('toggle-rules-text');

    // Subtabs buttons
    const subtabBtns = document.querySelectorAll('.p-subtab');

    // Set today's date as default in buy date input
    const inputBuyDate = document.getElementById('input-p-buydate');
    if (inputBuyDate) {
        inputBuyDate.value = new Date().toISOString().split('T')[0];
    }

    // Uppercase symbol input automatically
    if (inputSymbol) {
        inputSymbol.addEventListener('input', (e) => {
            e.target.value = e.target.value.toUpperCase().trim();
        });
    }

    // Segmented toggle: Watchlist vs Holding
    if (segBtnWatchlist && segBtnHolding) {
        segBtnWatchlist.addEventListener('click', () => {
            portfolioState.addType = 'watchlist';
            segBtnWatchlist.classList.add('active');
            segBtnHolding.classList.remove('active');
            watchlistFields.classList.remove('hidden');
            holdingFields.classList.add('hidden');
            btnAddText.textContent = 'Add to Watchlist';
        });

        segBtnHolding.addEventListener('click', () => {
            portfolioState.addType = 'holding';
            segBtnHolding.classList.add('active');
            segBtnWatchlist.classList.remove('active');
            holdingFields.classList.remove('hidden');
            watchlistFields.classList.add('hidden');
            btnAddText.textContent = 'Add to Portfolio Holdings';
        });
    }

    // Quick stock chips click
    quickChips.forEach(chip => {
        chip.addEventListener('click', () => {
            if (inputSymbol) {
                inputSymbol.value = chip.dataset.sym;
                runQuickAnalysis();
            }
        });
    });

    // Quick live analysis button
    if (btnQuickAnalyze) {
        btnQuickAnalyze.addEventListener('click', () => {
            runQuickAnalysis();
        });
    }

    // Position Size Calculator buttons inside Stock Analyzer & Portfolio Manager
    const btnHeaderPosCalc = document.getElementById('btn-header-pos-calc');
    const btnAnalyzerPosCalc = document.getElementById('btn-analyzer-pos-calc');
    if (btnHeaderPosCalc) {
        btnHeaderPosCalc.addEventListener('click', () => openPortfolioPositionCalculator(btnHeaderPosCalc));
    }
    if (btnAnalyzerPosCalc) {
        btnAnalyzerPosCalc.addEventListener('click', () => openPortfolioPositionCalculator(btnAnalyzerPosCalc));
    }

    // Form submit: Add stock
    if (pForm) {
        pForm.addEventListener('submit', handlePortfolioAdd);
    }

    // Toggle Pro Rules
    if (btnToggleRules && proRulesContent) {
        btnToggleRules.addEventListener('click', () => {
            const isHidden = proRulesContent.classList.contains('hidden');
            if (isHidden) {
                proRulesContent.classList.remove('hidden');
                toggleRulesText.textContent = 'Hide Rules';
            } else {
                proRulesContent.classList.add('hidden');
                toggleRulesText.textContent = 'View Rules';
            }
        });
    }

    // Subtabs Navigation
    subtabBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            subtabBtns.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            const target = btn.dataset.target;
            portfolioState.activeSubtab = target;

            const elHoldings = document.getElementById('tab-content-holdings');
            const elAllocation = document.getElementById('tab-content-allocation');
            const elAladdin = document.getElementById('tab-content-aladdin');
            const elWatchlist = document.getElementById('tab-content-watchlist');
            const elHistory = document.getElementById('tab-content-history');

            if (elHoldings) elHoldings.classList.toggle('hidden', target !== 'holdings');
            if (elAllocation) {
                elAllocation.classList.toggle('hidden', target !== 'allocation');
                if (target === 'allocation') renderAllocationBreakdown();
            }
            if (elAladdin) elAladdin.classList.toggle('hidden', target !== 'aladdin');
            if (elWatchlist) elWatchlist.classList.toggle('hidden', target !== 'watchlist');
            if (elHistory) elHistory.classList.toggle('hidden', target !== 'history');
        });
    });

    const btnOpenAladdin = document.getElementById('btn-view-aladdin-matrix');
    if (btnOpenAladdin) {
        btnOpenAladdin.addEventListener('click', () => {
            const subtabAladdin = document.getElementById('subtab-aladdin');
            if (subtabAladdin) {
                subtabAladdin.click();
                subtabAladdin.scrollIntoView({ behavior: 'smooth' });
            }
        });
    }

    // Modals setup
    initPortfolioModals();
}

function initPortfolioModals() {
    // Edit Modal close & cancel
    const btnCloseEdit = document.getElementById('btn-close-edit-modal');
    const btnCancelEdit = document.getElementById('btn-cancel-edit');
    const editModal = document.getElementById('edit-item-modal');
    const editForm = document.getElementById('edit-item-form');

    if (btnCloseEdit) btnCloseEdit.addEventListener('click', () => editModal.classList.add('hidden'));
    if (btnCancelEdit) btnCancelEdit.addEventListener('click', () => editModal.classList.add('hidden'));
    if (editForm) editForm.addEventListener('submit', handleSaveEdit);

    // Close/Exit Trade Modal
    const btnCloseExit = document.getElementById('btn-close-exit-modal');
    const btnCancelExit = document.getElementById('btn-cancel-exit');
    const exitModal = document.getElementById('close-trade-modal');
    const exitForm = document.getElementById('close-trade-form');
    const inputExitPrice = document.getElementById('input-exit-price');
    const modalCreateP = document.getElementById('create-portfolio-modal');
    const modalPSettings = document.getElementById('portfolio-settings-modal');

    if (btnCloseExit) btnCloseExit.addEventListener('click', () => exitModal.classList.add('hidden'));
    if (btnCancelExit) btnCancelExit.addEventListener('click', () => exitModal.classList.add('hidden'));
    if (exitForm) exitForm.addEventListener('submit', handleConfirmExitTrade);

    if (inputExitPrice) {
        inputExitPrice.addEventListener('input', updateExitPnlPreview);
    }

    const inputExitShares = document.getElementById('input-exit-shares');
    if (inputExitShares) {
        inputExitShares.addEventListener('input', updateExitPnlPreview);
    }

    const inputExitDate = document.getElementById('input-exit-date');
    if (inputExitDate) {
        inputExitDate.addEventListener('change', () => {
            const id = document.getElementById('exit-item-id').value;
            const holding = portfolioState.holdings.find(h => h.id === id);
            if (holding && holding.buy_date && inputExitDate.value) {
                const diffTime = new Date(inputExitDate.value) - new Date(holding.buy_date);
                const diffDays = Math.max(0, Math.floor(diffTime / (1000 * 60 * 60 * 24)));
                const holdDaysInput = document.getElementById('input-exit-hold-days');
                if (holdDaysInput) holdDaysInput.value = diffDays;
            }
        });
    }

    // Confirm Modal
    const btnCloseConfirm = document.getElementById('btn-close-confirm-modal');
    const btnCancelConfirm = document.getElementById('btn-confirm-cancel');
    const btnProceedConfirm = document.getElementById('btn-confirm-proceed');
    const confirmModalEl = document.getElementById('confirm-modal');

    if (btnCloseConfirm) btnCloseConfirm.addEventListener('click', () => confirmModalEl && confirmModalEl.classList.add('hidden'));
    if (btnCancelConfirm) btnCancelConfirm.addEventListener('click', () => confirmModalEl && confirmModalEl.classList.add('hidden'));
    if (btnProceedConfirm) {
        btnProceedConfirm.addEventListener('click', () => {
            if (confirmModalEl) confirmModalEl.classList.add('hidden');
            if (typeof portfolioState.pendingConfirmAction === 'function') {
                portfolioState.pendingConfirmAction();
                portfolioState.pendingConfirmAction = null;
            }
        });
    }

    // Global functions for inline onclick bindings
    window.openCreatePortfolioModal = function () {
        const modal = document.getElementById('create-portfolio-modal');
        const inputName = document.getElementById('input-new-p-name');
        if (modal) {
            if (inputName) inputName.value = '';
            modal.classList.remove('hidden');
            if (inputName) setTimeout(() => inputName.focus(), 50);
        }
    };

    window.closeCreatePortfolioModal = function () {
        const modal = document.getElementById('create-portfolio-modal');
        if (modal) modal.classList.add('hidden');
    };

    window.openPortfolioSettingsModal = function () {
        const modal = document.getElementById('portfolio-settings-modal');
        const currentP = portfolioState.allPortfolios.find(p => p.id === portfolioState.activePortfolioId);
        const settingsPId = document.getElementById('settings-p-id');
        const inputName = document.getElementById('input-settings-p-name');
        const inputCap = document.getElementById('input-settings-p-capital');
        const inputRisk = document.getElementById('input-settings-p-risk');

        if (settingsPId) settingsPId.value = portfolioState.activePortfolioId;
        if (inputName) inputName.value = currentP ? currentP.name : (portfolioState.activePortfolioName || '');
        if (inputCap) inputCap.value = currentP ? currentP.total_capital : 500000;
        if (inputRisk) inputRisk.value = currentP ? currentP.max_risk_per_trade_pct : 1.0;

        if (modal) modal.classList.remove('hidden');
    };

    window.closePortfolioSettingsModal = function () {
        const modal = document.getElementById('portfolio-settings-modal');
        if (modal) modal.classList.add('hidden');
    };

    // Create Portfolio Modal Elements
    const btnOpenCreateP = document.getElementById('btn-create-portfolio');
    const btnCloseCreateP = document.getElementById('btn-close-create-pmodal');
    const btnCancelCreateP = document.getElementById('btn-cancel-create-p');
    const formCreateP = document.getElementById('create-portfolio-form');
    const inputNewPName = document.getElementById('input-new-p-name');
    const inputNewPCapital = document.getElementById('input-new-p-capital');
    const inputNewPRisk = document.getElementById('input-new-p-risk');

    if (btnOpenCreateP) {
        btnOpenCreateP.addEventListener('click', window.openCreatePortfolioModal);
    }
    if (btnCloseCreateP) {
        btnCloseCreateP.addEventListener('click', window.closeCreatePortfolioModal);
    }
    if (btnCancelCreateP) {
        btnCancelCreateP.addEventListener('click', window.closeCreatePortfolioModal);
    }
    window.handleCreatePortfolioSubmit = async function (e) {
        if (e) e.preventDefault();
        const inputNewPName = document.getElementById('input-new-p-name');
        const inputNewPCapital = document.getElementById('input-new-p-capital');
        const inputNewPRisk = document.getElementById('input-new-p-risk');
        const modalCreateP = document.getElementById('create-portfolio-modal');

        const name = (inputNewPName?.value || '').trim();
        const capital = parseFloat(inputNewPCapital?.value || '500000');
        const risk = parseFloat(inputNewPRisk?.value || '1.0');
        if (!name) {
            alert('Please enter a portfolio name.');
            return;
        }

        try {
            const resp = await fetch('/api/portfolios', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name, total_capital: capital, max_risk_pct: risk })
            });
            const res = await resp.json();
            if (res.error) {
                alert(res.error);
                return;
            }
            if (modalCreateP) modalCreateP.classList.add('hidden');
            if (res.portfolio && res.portfolio.id) {
                portfolioState.activePortfolioId = res.portfolio.id;
                portfolioState.activePortfolioName = res.portfolio.name;
            }
            await fetchPortfoliosList();
            await fetchPortfolioData(false);
        } catch (err) {
            console.error('Error creating portfolio:', err);
        }
    };

    window.handlePortfolioSettingsSubmit = async function (e) {
        if (e) e.preventDefault();
        const settingsPId = document.getElementById('settings-p-id');
        const inputSettingsPName = document.getElementById('input-settings-p-name');
        const inputSettingsPCapital = document.getElementById('input-settings-p-capital');
        const inputSettingsPRisk = document.getElementById('input-settings-p-risk');
        const modalPSettings = document.getElementById('portfolio-settings-modal');

        const pid = settingsPId?.value || portfolioState.activePortfolioId;
        const name = (inputSettingsPName?.value || '').trim();
        const capital = parseFloat(inputSettingsPCapital?.value || '500000');
        const risk = parseFloat(inputSettingsPRisk?.value || '1.0');
        if (!name) {
            alert('Please enter a portfolio name.');
            return;
        }

        try {
            const resp = await fetch(`/api/portfolios/${pid}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name, total_capital: capital, max_risk_pct: risk })
            });
            const res = await resp.json();
            if (res.error) {
                alert(res.error);
                return;
            }
            if (modalPSettings) modalPSettings.classList.add('hidden');
            if (res.portfolio) {
                portfolioState.activePortfolioName = res.portfolio.name;
            }
            await fetchPortfoliosList();
            await fetchPortfolioData(false);
        } catch (err) {
            console.error('Error updating portfolio:', err);
        }
    };

    window.handleDeleteActivePortfolio = function () {
        const settingsPId = document.getElementById('settings-p-id');
        const modalPSettings = document.getElementById('portfolio-settings-modal');
        const pid = settingsPId?.value || portfolioState.activePortfolioId;
        if (portfolioState.allPortfolios.length <= 1) {
            alert('Cannot delete the only portfolio. You must have at least one active portfolio.');
            return;
        }
        const currentP = portfolioState.allPortfolios.find(p => p.id === pid);
        const pName = currentP ? currentP.name : 'this portfolio';

        if (modalPSettings) modalPSettings.classList.add('hidden');
        confirmModal(`Are you sure you want to delete portfolio <strong>"${escapeHtml(pName)}"</strong>?<br><br><span class="text-red">All associated holdings, watchlist items, and trade journal records inside this portfolio will be deleted!</span>`, async () => {
            try {
                const resp = await fetch(`/api/portfolios/${pid}`, { method: 'DELETE' });
                const res = await resp.json();
                if (res.error) {
                    alert(res.error);
                    return;
                }
                if (res.active_portfolio_id) {
                    portfolioState.activePortfolioId = res.active_portfolio_id;
                }
                await fetchPortfoliosList();
                await fetchPortfolioData(false);
            } catch (err) {
                console.error('Error deleting portfolio:', err);
            }
        });
    };

    const formPSettings = document.getElementById('portfolio-settings-form');
    const btnDeleteActiveP = document.getElementById('btn-delete-active-portfolio');

    if (formCreateP) {
        formCreateP.addEventListener('submit', window.handleCreatePortfolioSubmit);
    }

    if (formPSettings) {
        formPSettings.addEventListener('submit', window.handlePortfolioSettingsSubmit);
    }

    if (btnDeleteActiveP) {
        btnDeleteActiveP.addEventListener('click', window.handleDeleteActivePortfolio);
    }

    // Close on backdrop click
    window.addEventListener('click', (e) => {
        if (editModal && e.target === editModal) editModal.classList.add('hidden');
        if (exitModal && e.target === exitModal) exitModal.classList.add('hidden');
        if (confirmModalEl && e.target === confirmModalEl) confirmModalEl.classList.add('hidden');
        if (modalCreateP && e.target === modalCreateP) modalCreateP.classList.add('hidden');
        if (modalPSettings && e.target === modalPSettings) modalPSettings.classList.add('hidden');
    });

    // Initial load of portfolios tabs
    fetchPortfoliosList();
}

// Fetch all portfolios list and active ID
async function fetchPortfoliosList() {
    try {
        const resp = await fetch('/api/portfolios');
        const data = await resp.json();
        if (data.portfolios) {
            portfolioState.allPortfolios = data.portfolios;
            if (data.active_portfolio_id) {
                portfolioState.activePortfolioId = data.active_portfolio_id;
            }
            renderPortfolioTabs();
        }
    } catch (e) {
        console.error('Error fetching portfolios list:', e);
    }
}

function renderPortfolioChartPatternStrip(item) {
    if (!item || !item.pattern) return '';
    const isBull = Boolean(item.pattern_bullish);
    const piv = Number(item.pattern_pivot || 0);
    const baseLow = Number(item.pattern_base_low || 0);
    return `
        <div class="p-pattern-box ${isBull ? 'pat-bullish' : 'pat-weak'}">
            <div class="p-pattern-head">
                <span>
                    <i class="fa-solid fa-shapes ${isBull ? 'text-green' : 'text-amber'}"></i>
                    <strong>Chart Pattern Forming:</strong>
                    <span class="${isBull ? 'text-green' : 'text-gold'}" style="font-weight:800;">${escHtml(item.pattern)}</span>
                </span>
                <span class="badge ${isBull ? 'badge-success' : 'badge-warning'}" style="font-size:0.68rem;">${escHtml(item.pattern_state || 'WATCH')}</span>
            </div>
            <div class="p-pattern-meta">
                ${escHtml(item.pattern_desc || '')}
                ${piv > 0 ? ` &bull; <strong>Pivot:</strong> <span class="text-cyan">₹${piv.toLocaleString('en-IN')}</span>` : ''}
                ${baseLow > 0 ? ` &bull; <strong>Base Support:</strong> <span class="text-amber">₹${baseLow.toLocaleString('en-IN')}</span>` : ''}
            </div>
        </div>
    `;
}

// Render tabs for all portfolios
function renderPortfolioTabs() {
    const container = document.getElementById('portfolio-tabs-container');
    if (!container) return;

    if (!portfolioState.allPortfolios || portfolioState.allPortfolios.length === 0) {
        container.innerHTML = '<span class="text-muted" style="font-size:0.8rem;">No portfolios</span>';
        return;
    }

    container.innerHTML = portfolioState.allPortfolios.map(p => {
        const isActive = p.id === portfolioState.activePortfolioId;
        return `
            <button type="button" class="p-tab-pill ${isActive ? 'active' : ''}" data-id="${p.id}" title="${p.name} (${p.holdings_count} active holdings)">
                <i class="fa-solid fa-briefcase"></i>
                <span>${escapeHtml(p.name)}</span>
                <span class="p-tab-badge">${p.holdings_count}</span>
            </button>
        `;
    }).join('');

    // Attach click events to pills
    container.querySelectorAll('.p-tab-pill').forEach(btn => {
        btn.addEventListener('click', () => {
            const pid = btn.dataset.id;
            if (pid && pid !== portfolioState.activePortfolioId) {
                switchActivePortfolio(pid);
            }
        });
    });
}

// Switch Active Portfolio
async function switchActivePortfolio(portfolioId) {
    try {
        const resp = await fetch('/api/portfolios/switch', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ portfolio_id: portfolioId })
        });
        const res = await resp.json();
        if (res.success) {
            portfolioState.activePortfolioId = res.active_portfolio_id;
            portfolioState.activePortfolioName = res.name;
            renderPortfolioTabs();
            fetchPortfolioData(false);
            fetchPortfoliosList(); // update counts
        } else {
            alert(res.error || 'Failed to switch portfolio');
        }
    } catch (e) {
        console.error('Error switching portfolio:', e);
    }
}

// Fetch Full Portfolio Data
async function fetchPortfolioData(force = false) {
    const btnRefresh = document.getElementById('btn-refresh-portfolio');
    if (btnRefresh) {
        btnRefresh.disabled = true;
        btnRefresh.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Refreshing...';
    }

    try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 45000);
        const url = `/api/portfolio?refresh=${force}${portfolioState.activePortfolioId ? `&portfolio_id=${portfolioState.activePortfolioId}` : ''}`;
        const resp = await fetch(url, { signal: controller.signal });
        clearTimeout(timeoutId);
        if (!resp.ok) {
            throw new Error(`HTTP ${resp.status}`);
        }
        const data = await resp.json();

        if (data.status === 'success') {
            portfolioState.holdings = data.holdings || [];
            portfolioState.watchlist = data.watchlist || [];
            portfolioState.history = data.history || [];
            portfolioState.summary = data.summary || {};
            portfolioState.history_stats = data.history_stats || {};
            portfolioState.aladdin_diagnostics = data.aladdin_diagnostics || {};
            portfolioState.data = data;
            if (data.portfolio_id) {
                portfolioState.activePortfolioId = data.portfolio_id;
            }
            if (data.portfolio_name) {
                portfolioState.activePortfolioName = data.portfolio_name;
            }
            if (force) {
                state.rsPlaybookPortfolioCache = {};
            }
            state.rsPlaybookPortfolioCache[portfolioState.activePortfolioId] = data;

            renderPortfolioSummary();
            renderHoldings();
            renderAllocationBreakdown();
            renderAladdinDoctor();
            renderWatchlist();
            renderHistory();
            fetchPortfoliosList(); // keeps tab count badges synchronized
            if (force && typeof showNotification === 'function') {
                showNotification('Live prices, dynamic SL/Targets & verified NSE news refreshed!', 'success');
            }
        } else {
            throw new Error(data.error || 'Failed to load portfolio data');
        }
    } catch (err) {
        console.error('Portfolio Fetch Error:', err);
        const isTimeout = err && err.name === 'AbortError';
        const errMsg = isTimeout
            ? 'Live quote request timed out. Please retry loading your portfolio.'
            : 'Unable to load portfolio data right now. Please try again.';
        if ((!portfolioState.holdings || portfolioState.holdings.length === 0) && (!portfolioState.watchlist || portfolioState.watchlist.length === 0)) {
            const container = document.getElementById('holdings-list-container');
            if (container) {
                container.innerHTML = `
                    <div class="empty-container">
                        <i class="fa-solid fa-wifi empty-icon" style="color: var(--accent-amber);"></i>
                        <div class="empty-title">Portfolio Data Delayed</div>
                        <div class="empty-desc">${errMsg}</div>
                        <button class="btn-primary" style="margin-top: 1rem;" onclick="fetchPortfolioData(false)">
                            <i class="fa-solid fa-rotate"></i> Retry Loading Portfolio
                        </button>
                    </div>
                `;
            }
        }
        if (typeof showNotification === 'function') {
            showNotification(errMsg, 'warning');
        }
    } finally {
        if (btnRefresh) {
            btnRefresh.disabled = false;
            btnRefresh.innerHTML = '<i class="fa-solid fa-rotate"></i> Refresh Live Quotes';
        }
    }
}

// Render Summary KPIs & Risk Alerts
function renderPortfolioSummary() {
    const s = portfolioState.summary || {};
    const hs = portfolioState.history_stats || {};
    const diag = portfolioState.aladdin_diagnostics || {};
    const dSumm = diag.summary || {};

    const elInvested = document.getElementById('pkpi-invested');
    const elCapDeployed = document.getElementById('pkpi-capital-deployed');
    const elValue = document.getElementById('pkpi-value');
    const elActiveCount = document.getElementById('pkpi-active-count');
    const elPnl = document.getElementById('pkpi-pnl');
    const elPnlCard = document.getElementById('pkpi-pnl-card');
    const elOpenRisk = document.getElementById('pkpi-open-risk');
    const elRiskPct = document.getElementById('pkpi-risk-pct');
    const elRealizedPnl = document.getElementById('pkpi-realized-pnl');
    const elWinRate = document.getElementById('pkpi-win-rate');

    const badgeHoldings = document.getElementById('badge-holdings-count');
    const badgeWatchlist = document.getElementById('badge-watchlist-count');
    const badgeHistory = document.getElementById('badge-history-count');
    const badgeAladdinTraps = document.getElementById('badge-aladdin-traps');

    if (badgeHoldings) badgeHoldings.textContent = portfolioState.holdings.length;
    if (badgeWatchlist) badgeWatchlist.textContent = portfolioState.watchlist.length;
    if (badgeHistory) badgeHistory.textContent = portfolioState.history.length;
    if (badgeAladdinTraps) badgeAladdinTraps.textContent = `${(diag.stage4_traps || []).length} Traps`;

    // Aladdin Quick Diagnostic Banner Elements
    const elScoreVal = document.getElementById('aladdin-score-val');
    const elScoreCircle = document.getElementById('aladdin-score-circle');
    const elRunnersStat = document.getElementById('val-runners-stat');
    const elBasesStat = document.getElementById('val-bases-stat');
    const elTrapsStat = document.getElementById('val-traps-stat');

    if (elScoreVal) {
        const score = diag.health_score || 0;
        elScoreVal.textContent = `${score}%`;
        if (elScoreCircle) {
            elScoreCircle.className = `aladdin-score-circle ${score < 50 ? 'border-red' : (score < 75 ? 'border-amber' : 'border-green')}`;
        }
    }
    if (elRunnersStat) elRunnersStat.textContent = `${(diag.stage2_runners || []).length} Stocks (${dSumm.runners_pct || 0}%)`;
    if (elBasesStat) elBasesStat.textContent = `${(diag.stage1_bases || []).length} Stocks (${dSumm.bases_pct || 0}%)`;
    if (elTrapsStat) elTrapsStat.textContent = `${(diag.stage4_traps || []).length} Traps (-₹${Math.abs(dSumm.total_trapped_loss || 0).toLocaleString('en-IN')})`;

    if (elInvested) elInvested.textContent = `₹${(s.total_invested || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
    if (elCapDeployed) elCapDeployed.textContent = `${s.capital_deployed_pct || 0}% of ₹${((s.total_capital || 500000) / 100000).toFixed(1)}L Capital`;
    if (elValue) elValue.textContent = `₹${(s.current_portfolio_value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
    if (elActiveCount) elActiveCount.textContent = `${s.active_positions_count || 0} Active Positions (${s.active_positions_count >= 4 && s.active_positions_count <= 8 ? 'Optimal Diversification' : 'Target 4-8 Stocks'})`;

    const pnl = s.total_unrealized_pnl || 0;
    const pnlPct = s.total_pnl_pct || 0;
    const isPos = pnl >= 0;
    if (elPnl) {
        elPnl.textContent = `${isPos ? '+' : ''}₹${pnl.toLocaleString('en-IN', { maximumFractionDigits: 2 })} (${isPos ? '+' : ''}${pnlPct}%)`;
        elPnl.className = `kpi-value ${isPos ? 'text-green' : 'text-red'}`;
    }

    if (elOpenRisk) elOpenRisk.textContent = `₹${(s.total_open_risk || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
    if (elRiskPct) elRiskPct.textContent = `${s.total_risk_pct_of_capital || 0}% of Capital at stake`;

    const realPnl = hs.total_realized_pnl || 0;
    if (elRealizedPnl) {
        elRealizedPnl.textContent = `${realPnl >= 0 ? '+' : ''}₹${realPnl.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
        elRealizedPnl.className = `kpi-value ${realPnl >= 0 ? 'text-gold' : 'text-red'}`;
    }
    if (elWinRate) {
        const xirrBadge = (hs.xirr_pct !== null && hs.xirr_pct !== undefined)
            ? ` &bull; XIRR: <span class="${hs.xirr_pct >= 0 ? 'text-green' : 'text-red'} font-bold">${hs.xirr_pct >= 0 ? '+' : ''}${hs.xirr_pct}%</span>`
            : '';
        elWinRate.innerHTML = `Win Rate: ${hs.win_rate || 0}% (${hs.wins_count || 0}W / ${hs.losses_count || 0}L)${xirrBadge}`;
    }

    // Render Risk Alerts Banner
    const alertsContainer = document.getElementById('portfolio-alerts-container');
    if (alertsContainer) {
        const alerts = s.risk_alerts || [];
        if (alerts.length > 0) {
            alertsContainer.innerHTML = alerts.map(a => `
                <div class="alert-banner-item alert-${a.type}">
                    <i class="fa-solid fa-triangle-exclamation"></i>
                    <div>${a.message}</div>
                </div>
            `).join('');
            alertsContainer.classList.remove('hidden');
        } else {
            alertsContainer.innerHTML = '';
            alertsContainer.classList.add('hidden');
        }
    }
}

function escHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

// Render Verified News, Corporate Actions & Fear/Caution Assessment Panel
function renderStockIntelligencePanel(intel, symbol) {
    if (!intel || !intel.assessment) {
        return '';
    }
    const a = intel.assessment;
    const badgeClass = a.badge === 'danger' ? 'badge-danger' : (a.badge === 'warning' ? 'badge-warning' : (a.badge === 'success' ? 'badge-success' : 'badge-cyan'));
    const borderTone = a.verdict === 'HIGH_RISK' ? 'intel-risk-high' : (a.verdict === 'CAUTION' ? 'intel-risk-caution' : (a.verdict === 'POSITIVE' ? 'intel-risk-positive' : 'intel-risk-neutral'));

    const upcoming = intel.upcoming_events || [];
    const ca = intel.corporate_actions || [];
    const filings = intel.announcements || [];
    const news = intel.news || [];
    const totalCount = upcoming.length + ca.length + filings.length + news.length;

    const renderEventRows = (items, kind) => {
        if (!items || items.length === 0) return '';
        return items.map(it => {
            const impBadge = it.badge === 'danger' ? 'badge-danger' : (it.badge === 'warning' ? 'badge-warning' : (it.badge === 'success' ? 'badge-success' : 'badge-secondary'));
            const titleText = it.subject || (it.purpose ? `${it.purpose}${it.details ? ' — ' + it.details : ''}` : it.title) || '';
            const dateText = it.ex_date ? `Ex-Date: ${it.ex_date}` : (it.date || '');
            const linkHtml = it.link ? `<a href="${escHtml(it.link)}" target="_blank" rel="noopener" class="intel-link"><i class="fa-solid fa-arrow-up-right-from-square"></i> Verify Source</a>` : '';
            return `
                <div class="intel-item-row">
                    <div class="intel-item-top">
                        <span class="badge ${impBadge}" style="font-size:0.65rem;">${escHtml(it.impact_label || kind)}</span>
                        <span class="intel-item-meta">${escHtml(it.source || kind)} &bull; ${escHtml(dateText)}</span>
                        ${linkHtml}
                    </div>
                    <div class="intel-item-title">${escHtml(titleText)}</div>
                    ${it.effect_note ? `<div class="intel-item-effect"><i class="fa-solid fa-scale-balanced"></i> <strong>Impact:</strong> ${escHtml(it.effect_note)}</div>` : ''}
                </div>
            `;
        }).join('');
    };

    return `
        <div class="intel-panel ${borderTone}">
            <div class="intel-verdict-bar">
                <div class="intel-verdict-left">
                    <span class="badge ${badgeClass}"><i class="fa-solid ${a.verdict === 'HIGH_RISK' ? 'fa-triangle-exclamation' : (a.verdict === 'CAUTION' ? 'fa-eye' : 'fa-shield-check')}"></i> ${escHtml(a.verdict_title)}</span>
                    <span class="intel-verified-tag"><i class="fa-solid fa-certificate text-cyan"></i> 100% Verified NSE &amp; News (${escHtml(intel.fetched_at || 'Live')})</span>
                </div>
            </div>
            <div class="intel-fear-summary">
                <strong>Fear / Caution Check:</strong> ${escHtml(a.should_fear_summary)}
            </div>
            <details class="intel-details">
                <summary class="intel-details-toggle">
                    <span><i class="fa-solid fa-newspaper"></i> View Corporate Actions, NSE Filings &amp; News (${totalCount} verified items)</span>
                    <span class="intel-pills-mini">
                        ${upcoming.length ? `<span class="badge badge-warning" style="font-size:0.65rem;">${upcoming.length} Upcoming</span>` : ''}
                        ${ca.length ? `<span class="badge badge-cyan" style="font-size:0.65rem;">${ca.length} Corp Actions</span>` : ''}
                        ${filings.length ? `<span class="badge badge-secondary" style="font-size:0.65rem;">${filings.length} NSE Filings</span>` : ''}
                        ${news.length ? `<span class="badge badge-secondary" style="font-size:0.65rem;">${news.length} News</span>` : ''}
                    </span>
                </summary>
                <div class="intel-details-body">
                    ${totalCount === 0 ? `<div class="intel-empty">No recent corporate actions, exchange filings, or news found for ${escHtml(symbol)} in the last 45–60 days.</div>` : `
                        ${upcoming.length ? `<div class="intel-group-title"><i class="fa-solid fa-calendar-check text-amber"></i> Upcoming NSE Events / Board Meetings</div>${renderEventRows(upcoming, 'Upcoming Event')}` : ''}
                        ${ca.length ? `<div class="intel-group-title"><i class="fa-solid fa-coins text-cyan"></i> Corporate Actions (Dividends / Splits / Bonus)</div>${renderEventRows(ca, 'Corporate Action')}` : ''}
                        ${filings.length ? `<div class="intel-group-title"><i class="fa-solid fa-building-columns text-purple"></i> Official NSE Corporate Filings</div>${renderEventRows(filings, 'NSE Filing')}` : ''}
                        ${news.length ? `<div class="intel-group-title"><i class="fa-solid fa-newspaper text-green"></i> Verified Market News</div>${renderEventRows(news, 'News')}` : ''}
                    `}
                </div>
            </details>
        </div>
    `;
}

// Render Pro Trade Plan Strip & Targets (SL, T1, T2, T3, T4)
function renderTradePlanStrip(plan, isBought = true) {
    if (!plan) return '';
    const sl = plan.sl || {};
    const t1 = plan.t1 || {};
    const t2 = plan.t2 || {};
    const t3 = plan.t3 || {};
    const t4 = plan.t4 || {};

    const formatNum = (n) => (n != null && !isNaN(n)) ? Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 }) : '--';
    const momRegime = plan.momentum_regime || 'STEADY UPTREND';
    const momBadge = plan.momentum_badge || 'cyan';
    const slDistVal = Number(sl.dist_pct || 0);
    const slDistText = slDistVal >= 0 ? `-${slDistVal}% below CMP` : `BREACHED (+${Math.abs(slDistVal)}%)`;

    return `
        <!-- Pro Trade Plan & Targets (SL, T1, T2, T3, T4) -->
        <div class="trade-plan-container">
            <div class="trade-plan-header">
                <span class="tp-title"><i class="fa-solid fa-crosshairs"></i> LIVE ADAPTIVE TRADE PLAN &amp; TARGETS</span>
                <span class="tp-sub" style="display:flex; align-items:center; gap:0.5rem; flex-wrap:wrap;">
                    <span class="badge badge-${momBadge}" style="font-size:0.65rem;"><i class="fa-solid fa-gauge-high"></i> ${escHtml(momRegime)}</span>
                    <span>${isBought ? 'Auto-updated SL &amp; forward targets on every refresh' : 'Dynamic Levels for Swing Entry'}</span>
                </span>
            </div>
            <div class="trade-plan-grid">
                <!-- Stop Loss -->
                <div class="tp-card tp-card-sl">
                    <div class="tp-card-badge tp-badge-sl"><i class="fa-solid fa-shield-halved"></i> Live Trailing SL</div>
                    <div class="tp-card-price text-red">₹${formatNum(sl.price)}</div>
                    <div class="tp-card-sub text-red">${slDistText} (${escHtml(sl.label || 'Trailing SL')})</div>
                    <div style="margin-top:6px; padding-top:4px; border-top:1px dashed rgba(255,255,255,0.15); font-size:0.75rem; color:var(--text-secondary); line-height:1.2;">
                        <span style="color:var(--accent-gold); font-weight:700;"><i class="fa-solid fa-shield-halved"></i> 5% Rule SL:</span>
                        <strong style="color:#fff;">₹${formatNum(sl.sl_5pct || (plan.entry_price * 0.95))}</strong>
                        ${renderDanZangerSlLine(sl)}
                    </div>
                    ${sl.locked_profit_amt > 0
            ? `<div class="tp-card-profit text-green" style="margin-top:3px;">Locked Profit: +₹${formatNum(sl.locked_profit_amt)}</div>`
            : (sl.open_risk_amt != null ? `<div class="tp-card-profit text-red" style="margin-top:3px;">Open Risk: ₹${formatNum(sl.open_risk_amt)}</div>` : '')
        }
                </div>

                <!-- Target 1 -->
                <div class="tp-card tp-card-target ${t1.is_hit ? 'tp-hit' : ''}">
                    <div class="tp-card-badge tp-badge-t1">
                        ${t1.is_hit ? '<i class="fa-solid fa-circle-check"></i> ' : ''}T1 &bull; Live
                    </div>
                    <div class="tp-card-price text-green">₹${formatNum(t1.price)}</div>
                    <div class="tp-card-sub text-green">+${t1.dist_pct || 0}% from CMP</div>
                    <div class="tp-card-profit text-green">+₹${formatNum(t1.profit)}</div>
                </div>

                <!-- Target 2 -->
                <div class="tp-card tp-card-target ${t2.is_hit ? 'tp-hit' : ''}">
                    <div class="tp-card-badge tp-badge-t2">
                        ${t2.is_hit ? '<i class="fa-solid fa-circle-check"></i> ' : ''}T2 &bull; Live
                    </div>
                    <div class="tp-card-price text-green">₹${formatNum(t2.price)}</div>
                    <div class="tp-card-sub text-green">+${t2.dist_pct || 0}% from CMP</div>
                    <div class="tp-card-profit text-green">+₹${formatNum(t2.profit)}</div>
                </div>

                <!-- Target 3 -->
                <div class="tp-card tp-card-target ${t3.is_hit ? 'tp-hit' : ''}">
                    <div class="tp-card-badge tp-badge-t3">
                        ${t3.is_hit ? '<i class="fa-solid fa-circle-check"></i> ' : ''}T3 &bull; Live/ATH
                    </div>
                    <div class="tp-card-price text-cyan">₹${formatNum(t3.price)}</div>
                    <div class="tp-card-sub text-cyan">+${t3.dist_pct || 0}% from CMP</div>
                    <div class="tp-card-profit text-cyan">+₹${formatNum(t3.profit)}</div>
                </div>

                <!-- Target 4 (Runner) -->
                <div class="tp-card tp-card-target ${t4.is_hit ? 'tp-hit' : ''}">
                    <div class="tp-card-badge tp-badge-t4">
                        ${t4.is_hit ? '<i class="fa-solid fa-circle-check"></i> ' : ''}T4 &bull; Runner
                    </div>
                    <div class="tp-card-price" style="color:#c084fc;">₹${formatNum(t4.price)}</div>
                    <div class="tp-card-sub" style="color:#c084fc;">+${t4.dist_pct || 0}% from CMP</div>
                    <div class="tp-card-profit" style="color:#c084fc;">+₹${formatNum(t4.profit)}</div>
                </div>
            </div>
        </div>
    `;
}

// Render Active Holdings (Exit & Trailing Stop Tracker)
function renderHoldings() {
    const container = document.getElementById('holdings-list-container');
    if (!container) return;

    // Wire Holdings Filter Pills cleanly
    const filterBar = document.getElementById('holdings-filter-bar');
    if (filterBar) {
        filterBar.querySelectorAll('[data-hfilter]').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.hfilter === (portfolioState.holdingsFilter || 'all'));
            btn.onclick = () => {
                portfolioState.holdingsFilter = btn.dataset.hfilter || 'all';
                renderHoldings();
            };
        });
    }

    let listToShow = [...(portfolioState.holdings || [])];
    if (portfolioState.holdingsFilter === 'zanger') {
        listToShow = listToShow.filter(h => (h.strategy_tag || '').toUpperCase() === 'DAN_ZANGER');
    } else if (portfolioState.holdingsFilter === 'action') {
        listToShow = listToShow.filter(h =>
            h.urgency === 'CRITICAL' ||
            h.urgency === 'HIGH' ||
            h.urgency === 'ACTIONABLE' ||
            (h.zanger_coaching && ['CRITICAL', 'HIGH', 'ACTIONABLE'].includes(h.zanger_coaching.urgency))
        );
    }

    if (listToShow.length === 0) {
        const emptyMsg = portfolioState.holdingsFilter === 'zanger'
            ? 'No Dan Zanger tagged holdings yet. Use "Add to Portfolio (Zanger Tag)" inside Dan Zanger Lab or edit any holding to tag it!'
            : (portfolioState.holdingsFilter === 'action'
                ? 'No urgent Exit or Trim alerts right now — your open positions are holding cleanly!'
                : 'Enter a stock you own above, select "Already Bought", and let the system calculate real-time exit and trailing stop-loss signals.');
        container.innerHTML = `
            <div class="empty-container">
                <i class="fa-solid fa-vault empty-icon"></i>
                <div class="empty-title">No Matching Holdings</div>
                <div class="empty-desc">${emptyMsg}</div>
            </div>
        `;
        return;
    }

    container.innerHTML = listToShow.map(h => {
        if (h.error) {
            return `
                <div class="holding-card border-critical">
                    <div class="p-card-top">
                        <div class="p-symbol-group">
                            <span class="p-symbol">${h.symbol}</span>
                            <span class="p-name">${h.name}</span>
                        </div>
                    </div>
                    <div class="text-red font-bold">${h.error}</div>
                    <div class="p-card-bottom">
                        <button class="btn btn-xs btn-danger btn-delete-item" data-type="holding" data-id="${h.id}" data-sym="${h.symbol}">
                            <i class="fa-solid fa-trash"></i> Delete
                        </button>
                    </div>
                </div>
            `;
        }

        const isGain = (h.unrealized_pnl || 0) >= 0;
        const pnlSign = isGain ? '+' : '';
        const dayMovePos = (h.day_change_pct || 0) >= 0;

        let borderClass = '';
        if (h.urgency === 'CRITICAL' || h.urgency === 'HIGH') borderClass = 'border-critical';
        else if (h.urgency === 'ACTIONABLE') borderClass = 'border-gold';
        else if (h.is_reaching_ema21) borderClass = 'border-amber-glow';

        return `
            <div class="holding-card ${borderClass}">
                <div class="p-card-top">
                    <div class="p-symbol-group">
                        <span class="p-symbol">${h.symbol}</span>
                        <div>
                            <div class="p-name">${h.name}</div>
                            <span class="p-sector-badge">${h.sector} &bull; Bought ${h.hold_days}d ago</span>
                            ${(h.strategy_tag || '').toUpperCase() === 'DAN_ZANGER' ? `
                                <span class="badge badge-warning" style="font-size:0.7rem; font-weight:800; margin-left:0.35rem;">
                                    <i class="fa-solid fa-trophy"></i> DAN ZANGER${h.zanger_pattern ? ' &bull; ' + escHtml(h.zanger_pattern) : ''}
                                </span>
                            ` : ''}
                            <span class="badge badge-cyan" style="font-size:0.72rem; font-weight:700; margin-left:0.35rem;" title="Percentage allocation of total invested capital">
                                <i class="fa-solid fa-chart-pie"></i> ${h.allocation_pct || 0}% Weight
                            </span>
                            ${h.pattern ? `
                                <span class="badge ${h.pattern_bullish ? 'badge-success' : 'badge-warning'}" style="font-size:0.7rem; font-weight:700; margin-left:0.35rem;" title="${escHtml(h.pattern_desc || '')}">
                                    <i class="fa-solid fa-shapes"></i> ${escHtml(h.pattern)}
                                </span>
                            ` : ''}
                            ${h.is_reaching_ema21 ? `
                                <span class="badge badge-amber badge-pulsing" style="font-size:0.72rem; font-weight:700; margin-left:0.35rem;" title="${h.ema21_flag_text || 'Reaching 21 EMA'}">
                                    <i class="fa-solid fa-bell text-amber"></i> ${h.is_touching_ema21 ? 'TESTING' : 'REACHING'} 21 EMA (₹${h.ema21})
                                </span>
                            ` : ''}
                        </div>
                    </div>
                    <div class="p-price-group">
                        <div class="p-ltp">₹${h.current_price.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</div>
                        <div class="p-change ${dayMovePos ? 'text-green' : 'text-red'}">
                            ${dayMovePos ? '+' : ''}${h.day_change_pct}% Today
                        </div>
                    </div>
                </div>

                <!-- Position Metrics Grid -->
                <div class="p-metrics-row">
                    <div class="p-metric-item">
                        <span class="p-m-lbl">Avg Buy Price</span>
                        <span class="p-m-val">₹${h.buy_price.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</span>
                    </div>
                    <div class="p-metric-item">
                        <span class="p-m-lbl">Quantity</span>
                        <span class="p-m-val">${h.quantity} Shares</span>
                    </div>
                    <div class="p-metric-item">
                        <span class="p-m-lbl">Invested Capital</span>
                        <span class="p-m-val">₹${h.invested_capital.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</span>
                        <span style="font-size:0.75rem; color:var(--accent-cyan); font-weight:700;">
                            ${h.allocation_pct || 0}% allocation
                        </span>
                    </div>
                    <div class="p-metric-item">
                        <span class="p-m-lbl">Current Value</span>
                        <span class="p-m-val">₹${h.current_value.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</span>
                    </div>
                    <div class="p-metric-item">
                        <span class="p-m-lbl">Unrealized P&L</span>
                        <span class="p-m-val ${isGain ? 'text-green' : 'text-red'}">
                            ${pnlSign}₹${h.unrealized_pnl.toLocaleString('en-IN', { maximumFractionDigits: 2 })} (${pnlSign}${h.pnl_pct}%)
                        </span>
                    </div>
                    <div class="p-metric-item ${h.is_reaching_ema21 ? 'highlight-box-amber' : ''}">
                        <span class="p-m-lbl">21 EMA (Daily)</span>
                        <span class="p-m-val ${h.is_reaching_ema21 ? 'text-amber font-bold' : ''}">
                            ₹${(h.ema21 || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                        </span>
                        <div style="font-size:0.75rem; margin-top:2px; display:flex; align-items:center; gap:4px;">
                            <span class="${(h.dist_from_ema21_pct || 0) >= 0 ? 'text-green' : 'text-red'} font-bold">
                                ${(h.dist_from_ema21_pct || 0) >= 0 ? '+' : ''}${h.dist_from_ema21_pct || 0}%
                            </span>
                            ${h.is_touching_ema21 ? '<span class="badge badge-xs badge-warning" style="font-size:0.65rem; padding:1px 4px;">Touched</span>' : (h.is_reaching_ema21 ? '<span class="badge badge-xs badge-amber" style="font-size:0.65rem; padding:1px 4px;">Reaching</span>' : '')}
                        </div>
                    </div>
                    <div class="p-metric-item highlight-box">
                        <span class="p-m-lbl">Supertrend Trailing SL</span>
                        <span class="p-m-val ${h.supertrend_dir === 1 ? 'text-green' : 'text-red'}">
                            ₹${h.trailing_sl.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                            <small style="font-size:0.7rem; font-weight:700;">(${h.supertrend_dir === 1 ? 'Bullish' : 'SELL SIGNAL'})</small>
                        </span>
                        <div style="font-size:0.75rem; color:var(--text-secondary); margin-top:3px;">
                            <span style="color:var(--accent-gold); font-weight:700;"><i class="fa-solid fa-shield-halved"></i> 5% Rule SL:</span>
                            <strong style="color:#fff;">₹${((h.sl_5pct || (h.current_price * 0.95))).toLocaleString('en-IN', { maximumFractionDigits: 2 })}</strong>
                        </div>
                        ${renderDanZangerSlLine(h)}
                    </div>
                    <div class="p-metric-item">
                        <span class="p-m-lbl">Price Action High / ATH</span>
                        <span class="p-m-val text-cyan">
                            ₹${h.target_price_action_high || h.target1} / ₹${h.target_ath || h.target2}
                        </span>
                    </div>
                </div>

                <!-- Pro Trade Plan & Targets (SL, T1, T2, T3, T4) -->
                ${renderPortfolioChartPatternStrip(h)}
                ${renderTradePlanStrip(h.trade_plan, true)}

                ${h.rs_exit_coach ? `
                    <div class="rs-exit-box ${h.rs_exit_coach.badge === 'danger' ? 'rs-exit-danger' : (h.rs_exit_coach.badge === 'warning' ? 'rs-exit-warning' : '')}">
                        <div class="zanger-coach-head">
                            <span>
                                <i class="fa-solid fa-chess-queen ${h.rs_exit_coach.badge === 'danger' ? 'text-red' : (h.rs_exit_coach.badge === 'warning' ? 'text-amber' : 'text-green')}"></i>
                                RS THEORY EXIT &amp; ROTATION COACH
                                ${h.rs_exit_coach.rs_rating !== null && h.rs_exit_coach.rs_rating !== undefined ? `<span class="badge ${h.rs_exit_coach.in_rs_80 ? 'badge-success' : 'badge-warning'}" style="font-size:0.65rem; margin-left:0.35rem;">RS ${h.rs_exit_coach.rs_rating}/99${h.rs_exit_coach.nse_rank ? ` (#${h.rs_exit_coach.nse_rank}/${h.rs_exit_coach.nse_universe_size})` : ''}</span>` : `<span class="badge badge-neutral" style="font-size:0.65rem; margin-left:0.35rem;">Outside RS &gt; 80</span>`}
                            </span>
                            <span class="badge badge-${h.rs_exit_coach.badge}" style="font-size:0.7rem;">${escHtml(h.rs_exit_coach.action)}</span>
                        </div>
                        <div style="font-size:0.8rem; color:#fff; line-height:1.4;">${escHtml(h.rs_exit_coach.message)}</div>
                    </div>
                ` : ''}

                ${h.zanger_coaching ? `
                    <div class="zanger-coach-box coach-${h.zanger_coaching.badge === 'danger' ? 'danger' : (h.zanger_coaching.badge === 'success' ? 'success' : 'warning')}">
                        <div class="zanger-coach-head">
                            <span><i class="fa-solid fa-trophy text-gold"></i> DAN ZANGER LIVE TRADE COACH</span>
                            <span class="badge badge-${h.zanger_coaching.badge}" style="font-size:0.72rem;">${escHtml(h.zanger_coaching.action)}</span>
                        </div>
                        <div style="font-size:0.82rem; color:#fff; line-height:1.4;">${escHtml(h.zanger_coaching.message)}</div>
                        <div class="zanger-coach-metrics">
                            <span>Hard SL: <strong class="text-red">₹${Number(h.zanger_coaching.hard_sl || 0).toLocaleString('en-IN')}</strong></span>
                            <span>21 EMA Trail: <strong class="text-cyan">₹${Number(h.zanger_coaching.ema21 || 0).toLocaleString('en-IN')}</strong></span>
                            <span>50 EMA: <strong>₹${Number(h.ema50 || 0).toLocaleString('en-IN')}</strong></span>
                            <span>T1 (+15% Trim 30%): <strong class="text-green">₹${Number(h.zanger_coaching.t1_trim_price || 0).toLocaleString('en-IN')}</strong></span>
                            <span>T2 (+25% Trim 30%): <strong class="text-green">₹${Number(h.zanger_coaching.t2_trim_price || 0).toLocaleString('en-IN')}</strong></span>
                        </div>
                    </div>
                ` : ''}

                <!-- Real-Time Exit Verdict Box -->
                <div class="p-verdict-box verdict-${h.verdict_badge}">
                    <div class="p-verdict-title">
                        <i class="fa-solid fa-crosshairs"></i> ${h.exit_verdict}
                    </div>
                    <div class="p-verdict-plan">
                        <strong>Action Plan:</strong> ${h.action_plan}
                    </div>
                    <div style="font-size:0.75rem; color:var(--text-secondary); margin-top:0.25rem;">
                        <strong>Technical Reasoning:</strong> ${(h.reasons || []).join(' ')}
                    </div>
                </div>

                <!-- Verified Live News, Corporate Actions & Fear/Caution Assessment -->
                ${renderStockIntelligencePanel(h.intelligence, h.symbol)}

                <!-- Card Bottom Actions -->
                <div class="p-card-bottom">
                    <div class="p-notes-text">
                        ${h.notes ? `<i class="fa-solid fa-note-sticky"></i> "${h.notes}"` : ''}
                    </div>
                    <div class="p-actions-group">
                        <button class="btn btn-xs btn-outline-cyan btn-size-position"
                            data-sym="${h.symbol}"
                            data-price="${h.current_price}"
                            data-sl="${h.trailing_sl || h.stop_loss || ''}"
                            data-t1="${h.target1 || ''}"
                            title="Calculate position sizing for this stock">
                            <i class="fa-solid fa-calculator"></i> Size
                        </button>
                        <button class="btn btn-xs btn-outline btn-open-chart" data-sym="${h.symbol}">
                            <i class="fa-solid fa-chart-line"></i> Chart
                        </button>
                        <button class="btn btn-xs btn-outline btn-edit-item" data-type="holding" data-id="${h.id}">
                            <i class="fa-solid fa-pen"></i> Edit
                        </button>
                        <button class="btn btn-xs btn-gold btn-open-exit" data-id="${h.id}">
                            <i class="fa-solid fa-flag-checkered"></i> Exit Trade
                        </button>
                        <button class="btn btn-xs btn-danger btn-delete-item" data-type="holding" data-id="${h.id}" data-sym="${h.symbol}">
                            <i class="fa-solid fa-trash"></i>
                        </button>
                    </div>
                </div>
            </div>
        `;
    }).join('');

    bindPortfolioCardEvents();
}

// Render Aladdin Portfolio Doctor & Recovery Roadmap
function renderAladdinDoctor() {
    const container = document.getElementById('aladdin-doctor-container');
    if (!container) return;

    const diag = portfolioState.aladdin_diagnostics || {};
    const dSumm = diag.summary || {};
    const score = diag.health_score || 0;
    const runners = diag.stage2_runners || [];
    const bases = diag.stage1_bases || [];
    const traps = diag.stage4_traps || [];
    const special = diag.special_cases || [];

    let html = `
        <!-- Executive Institutional Aladdin Briefing -->
        <div class="aladdin-hero-card">
            <div class="aladdin-hero-top">
                <div class="aladdin-badge-group">
                    <span class="aladdin-tag"><i class="fa-solid fa-brain-circuit"></i> ALADDIN PORTFOLIO OPTIMIZATION</span>
                    <span class="aladdin-status-badge ${score < 50 ? 'status-critical' : 'status-healthy'}">
                        ${diag.health_status || 'ANALYSIS COMPLETE'}
                    </span>
                </div>
                <div class="aladdin-score-large">
                    <span class="score-number">${score}</span><span class="score-den">/100</span>
                    <div class="score-sub">Trend Alignment Score</div>
                </div>
            </div>

            <div class="aladdin-insight-box">
                <h4 class="insight-title"><i class="fa-solid fa-triangle-exclamation text-amber"></i> Root Cause Diagnosis: The "Buy Low & Wait" Value Trap</h4>
                <p class="insight-p">
                    You currently have <strong>₹${((dSumm.traps_invested || 0)).toLocaleString('en-IN')} (${dSumm.traps_pct || 0}% of your total capital)</strong> locked in <strong>${traps.length} Stage 4 downtrend stocks</strong> (ACC, DABUR, HUL, SBICARD, HDFCBANK, RELIANCE) with an open loss of <strong>-₹${Math.abs(dSumm.total_trapped_loss || 0).toLocaleString('en-IN')}</strong>.
                </p>
                <p class="insight-p">
                    While these are fundamentally great blue chips, <strong>price is trading below the Daily 50 EMA with Supertrend SELL signals</strong>. In quantitative finance, holding falling knives leads to massive <strong>Opportunity Cost (~₹${(dSumm.estimated_opportunity_cost_monthly || 0).toLocaleString('en-IN')}/month)</strong> while momentum market leaders gained 30% to 80%.
                </p>
                <div class="aladdin-callout">
                    <i class="fa-solid fa-lightbulb text-gold"></i>
                    <div>
                        <strong>The Aladdin Solution:</strong> Stop averaging down on falling knives. Execute <em>Capital Recycling</em>: redeploy trapped capital from dead Stage 4 stocks into top-scoring <strong>7/7 Elite Momentum BUY Setups</strong> to recover losses in 15–30 days instead of waiting 1–2 years for break-even.
                    </div>
                </div>
            </div>
        </div>

        <!-- The 3 Buckets Grid -->
        <div class="aladdin-buckets-grid">
            <!-- Bucket 1: Stage 2 Runners -->
            <div class="aladdin-bucket-card card-glass border-green">
                <div class="bucket-header bg-green-subtle">
                    <div class="bucket-title-group">
                        <span class="bucket-tag text-green"><i class="fa-solid fa-rocket"></i> BUCKET 1: STAGE 2 WINNERS</span>
                        <h3>Let Profits Run</h3>
                    </div>
                    <span class="bucket-badge bg-green">${runners.length} Stocks</span>
                </div>
                <div class="bucket-body">
                    <p class="bucket-desc">Secular institutional momentum. Price is above 50 EMA and Supertrend is Bullish Green.</p>
                    <div class="bucket-items-list">
                        ${runners.length > 0 ? runners.map(r => `
                            <div class="bucket-stock-item">
                                <div class="bsi-top">
                                    <span class="bsi-sym">${r.symbol}</span>
                                    <span class="bsi-pnl text-green">+${r.pnl_pct}% (+₹${r.unrealized_pnl.toLocaleString('en-IN')})</span>
                                </div>
                                <div class="bsi-plan text-cyan"><strong>Plan:</strong> ${r.rationale}</div>
                            </div>
                        `).join('') : '<div class="text-muted p-2">No active Stage 2 winners currently.</div>'}
                    </div>
                </div>
            </div>

            <!-- Bucket 2: Stage 1 Bases -->
            <div class="aladdin-bucket-card card-glass border-cyan">
                <div class="bucket-header bg-cyan-subtle">
                    <div class="bucket-title-group">
                        <span class="bucket-tag text-cyan"><i class="fa-solid fa-layer-group"></i> BUCKET 2: STAGE 1 BASING</span>
                        <h3>Patience at Support</h3>
                    </div>
                    <span class="bucket-badge bg-cyan">${bases.length} Stocks</span>
                </div>
                <div class="bucket-body">
                    <p class="bucket-desc">Supertrend has turned Green (early accumulation). Hold with trailing stop; DO NOT average down until 50 EMA breakout.</p>
                    <div class="bucket-items-list">
                        ${bases.length > 0 ? bases.map(b => `
                            <div class="bucket-stock-item">
                                <div class="bsi-top">
                                    <span class="bsi-sym">${b.symbol}</span>
                                    <span class="bsi-pnl ${b.pnl_pct >= 0 ? 'text-green' : 'text-amber'}">${b.pnl_pct >= 0 ? '+' : ''}${b.pnl_pct}%</span>
                                </div>
                                <div class="bsi-plan"><strong>Plan:</strong> ${b.rationale}</div>
                            </div>
                        `).join('') : '<div class="text-muted p-2">No active basing stocks currently.</div>'}
                    </div>
                </div>
            </div>

            <!-- Bucket 3: Stage 4 Traps -->
            <div class="aladdin-bucket-card card-glass border-critical">
                <div class="bucket-header bg-red-subtle">
                    <div class="bucket-title-group">
                        <span class="bucket-tag text-red"><i class="fa-solid fa-triangle-exclamation"></i> BUCKET 3: VALUE TRAPS</span>
                        <h3>Capital Recycling Needed</h3>
                    </div>
                    <span class="bucket-badge bg-red">${traps.length} Stocks</span>
                </div>
                <div class="bucket-body">
                    <p class="bucket-desc">Supertrend SELL & below Daily 50 EMA. Negative relative strength. Bleeding your capital through opportunity cost.</p>
                    <div class="bucket-items-list">
                        ${traps.length > 0 ? traps.map(t => `
                            <div class="bucket-stock-item">
                                <div class="bsi-top">
                                    <span class="bsi-sym">${t.symbol}</span>
                                    <span class="bsi-pnl text-red">${t.pnl_pct}% (-₹${Math.abs(t.unrealized_pnl).toLocaleString('en-IN')})</span>
                                </div>
                                <div class="bsi-plan text-amber"><strong>Relief Target:</strong> ₹${t.relief_exit_target} &bull; ${t.rationale}</div>
                            </div>
                        `).join('') : '<div class="text-muted p-2">Zero value traps in portfolio!</div>'}
                    </div>
                </div>
            </div>
        </div>

        <!-- Special Case: Suzlon Deep Dive -->
        ${special.length > 0 ? special.map(s => `
            <div class="aladdin-special-box card-glass">
                <div class="asb-header">
                    <span class="badge badge-warning"><i class="fa-solid fa-wind"></i> SPECIAL SITUATION: ${s.symbol}</span>
                    <span class="text-red font-bold">${s.pnl_pct}% (-₹${Math.abs(s.unrealized_pnl).toLocaleString('en-IN')})</span>
                </div>
                <div class="asb-body">
                    <p><strong>LTP:</strong> ₹${s.current_price} &bull; <strong>Buy Price:</strong> ₹${s.buy_price} &bull; <strong>Quantity:</strong> ${s.quantity} shares (₹${s.invested_capital.toLocaleString('en-IN')} invested)</p>
                    <p class="asb-rationale">${s.rationale}</p>
                </div>
            </div>
        `).join('') : ''}

        <!-- Interactive Capital Recycling Roadmap Table -->
        <div class="card-glass aladdin-roadmap-card">
            <div class="arm-header">
                <div>
                    <h3 class="arm-title"><i class="fa-solid fa-arrows-spin text-cyan"></i> Capital Recycling & Recovery Roadmap</h3>
                    <p class="arm-sub">How swapping dead Stage 4 capital into Long Momentum Swings (Price > 50 EMA & Supertrend Green) recovers losses rapidly</p>
                </div>
            </div>
            <div class="arm-table-wrapper">
                <table class="arm-table">
                    <thead>
                        <tr>
                            <th>Trapped Stock</th>
                            <th>Capital Locked</th>
                            <th>Current Loss</th>
                            <th>Breakdown Status</th>
                            <th>Recommended Action</th>
                            <th>Aladdin Swap Edge</th>
                            <th>Est. Recovery Time</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${traps.map(t => `
                            <tr>
                                <td><strong>${t.symbol}</strong><br><small class="text-muted">${t.name}</small></td>
                                <td>₹${t.invested_capital.toLocaleString('en-IN')}</td>
                                <td class="text-red font-bold">${t.pnl_pct}%<br><small>-₹${Math.abs(t.unrealized_pnl).toLocaleString('en-IN')}</small></td>
                                <td><span class="badge badge-danger">Supertrend SELL</span><br><small>Below 50 EMA</small></td>
                                <td>
                                    <strong>Exit on Relief (₹${t.relief_exit_target})</strong><br>
                                    <small>Or Recycle Capital</small>
                                </td>
                                <td>
                                    <span class="text-green font-bold">Swap into 7/7 Elite BUY</span><br>
                                    <small>Expected +8% to +12% target</small>
                                </td>
                                <td><span class="badge badge-success">15–25 Days</span></td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            </div>
        </div>
    `;

    container.innerHTML = html;
}

// Render Watchlist (Looking to Buy - Entry Signals Only)
function renderWatchlist() {
    const container = document.getElementById('watchlist-list-container');
    if (!container) return;

    if (portfolioState.watchlist.length === 0) {
        container.innerHTML = `
            <div class="empty-container">
                <i class="fa-solid fa-binoculars empty-icon"></i>
                <div class="empty-title">Watchlist is Empty</div>
                <div class="empty-desc">Enter any NSE stock above and select "Looking to Buy" to evaluate fresh breakout entry signals, exact stop-losses, and profit targets.</div>
            </div>
        `;
        return;
    }

    container.innerHTML = portfolioState.watchlist.map(w => {
        if (w.error) {
            return `
                <div class="watchlist-card border-critical">
                    <div class="p-card-top">
                        <span class="p-symbol">${w.symbol}</span>
                    </div>
                    <div class="text-red font-bold">${w.error}</div>
                    <div class="p-card-bottom">
                        <button class="btn btn-xs btn-danger btn-delete-item" data-type="watchlist" data-id="${w.id}" data-sym="${w.symbol}">
                            <i class="fa-solid fa-trash"></i> Delete
                        </button>
                    </div>
                </div>
            `;
        }

        const dayMovePos = (w.day_change_pct || 0) >= 0;

        return `
            <div class="watchlist-card ${w.is_reaching_ema21 ? 'border-amber-glow' : ''}">
                <div class="p-card-top">
                    <div class="p-symbol-group">
                        <span class="p-symbol">${w.symbol}</span>
                        <div>
                            <div class="p-name">${w.name}</div>
                            <span class="p-sector-badge">${w.sector}</span>
                            ${w.pattern ? `
                                <span class="badge ${w.pattern_bullish ? 'badge-success' : 'badge-warning'}" style="font-size:0.7rem; font-weight:700; margin-left:0.35rem;" title="${escHtml(w.pattern_desc || '')}">
                                    <i class="fa-solid fa-shapes"></i> ${escHtml(w.pattern)}
                                </span>
                            ` : ''}
                            ${(w.strategy_tag || '').toUpperCase() === 'DAN_ZANGER' ? `
                                <span class="badge badge-warning" style="font-size:0.7rem; font-weight:800; margin-left:0.35rem;">
                                    <i class="fa-solid fa-trophy"></i> DAN ZANGER${w.zanger_pattern ? ' &bull; ' + escHtml(w.zanger_pattern) : ''}
                                </span>
                            ` : ''}
                            ${w.is_reaching_ema21 ? `
                                <span class="badge badge-amber badge-pulsing" style="font-size:0.72rem; font-weight:700; margin-left:0.35rem;" title="${w.ema21_flag_text || 'Reaching 21 EMA'}">
                                    <i class="fa-solid fa-bell text-amber"></i> ${w.is_touching_ema21 ? 'TESTING' : 'REACHING'} 21 EMA (₹${w.ema21})
                                </span>
                            ` : ''}
                        </div>
                    </div>
                    <div class="p-price-group">
                        <div class="p-ltp">₹${w.current_price.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</div>
                        <div class="p-change ${dayMovePos ? 'text-green' : 'text-red'}">
                            ${dayMovePos ? '+' : ''}${w.day_change_pct}% Today
                        </div>
                    </div>
                </div>

                <!-- Technical Indicators Snapshot -->
                <div class="p-metrics-row">
                    <div class="p-metric-item ${w.is_reaching_ema21 ? 'highlight-box-amber' : ''}">
                        <span class="p-m-lbl">21 EMA (Daily)</span>
                        <span class="p-m-val ${w.is_reaching_ema21 ? 'text-amber font-bold' : ''}">
                            ₹${(w.ema21 || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                        </span>
                        <div style="font-size:0.75rem; margin-top:2px; display:flex; align-items:center; gap:4px;">
                            <span class="${(w.dist_from_ema21_pct || 0) >= 0 ? 'text-green' : 'text-red'} font-bold">
                                ${(w.dist_from_ema21_pct || 0) >= 0 ? '+' : ''}${w.dist_from_ema21_pct || 0}%
                            </span>
                            ${w.is_touching_ema21 ? '<span class="badge badge-xs badge-warning" style="font-size:0.65rem; padding:1px 4px;">Touched</span>' : (w.is_reaching_ema21 ? '<span class="badge badge-xs badge-amber" style="font-size:0.65rem; padding:1px 4px;">Reaching</span>' : '')}
                        </div>
                    </div>
                    <div class="p-metric-item">
                        <span class="p-m-lbl">50 EMA (Daily)</span>
                        <span class="p-m-val">₹${w.ema50}</span>
                    </div>
                    <div class="p-metric-item">
                        <span class="p-m-lbl">Distance from EMA</span>
                        <span class="p-m-val ${w.dist_from_ema50_pct > 0 ? 'text-green' : 'text-red'}">
                            ${w.dist_from_ema50_pct > 0 ? '+' : ''}${w.dist_from_ema50_pct}%
                        </span>
                    </div>
                    <div class="p-metric-item">
                        <span class="p-m-lbl">Supertrend (10,3)</span>
                        <span class="p-m-val ${w.supertrend_dir === 1 ? 'text-green' : 'text-red'}">
                            ₹${w.supertrend} (${w.supertrend_badge})
                        </span>
                    </div>
                    <div class="p-metric-item">
                        <span class="p-m-lbl">RSI (14)</span>
                        <span class="p-m-val">${w.rsi14}</span>
                    </div>
                    <div class="p-metric-item">
                        <span class="p-m-lbl">Supertrend SL</span>
                        <span class="p-m-val text-red">₹${w.suggested_sl} (-${w.risk_pct}%)</span>
                        <div style="font-size:0.75rem; color:var(--text-secondary); margin-top:2px;">
                            <span style="color:var(--accent-gold); font-weight:700;"><i class="fa-solid fa-shield-halved"></i> 5% Rule SL:</span>
                            <strong style="color:#fff;">₹${((w.sl_5pct || (w.current_price * 0.95))).toLocaleString('en-IN', { maximumFractionDigits: 2 })}</strong>
                        </div>
                        ${renderDanZangerSlLine(w)}
                    </div>
                    <div class="p-metric-item highlight-box">
                        <span class="p-m-lbl">Target: PA High / ATH</span>
                        <span class="p-m-val text-green">₹${w.target_price_action_high || w.target1} / ₹${w.target_ath || w.target2}</span>
                    </div>
                    <div class="p-metric-item">
                        <span class="p-m-lbl">Position Size (₹2k risk)</span>
                        <span class="p-m-val text-cyan">${w.rec_shares_2k_risk} shares</span>
                    </div>
                </div>

                <!-- Pro Trade Plan & Targets (SL, T1, T2, T3, T4) -->
                ${renderPortfolioChartPatternStrip(w)}
                ${renderTradePlanStrip(w.trade_plan, false)}

                <!-- Entry Verdict Box -->
                <div class="p-verdict-box verdict-${w.verdict_badge}">
                    <div class="p-verdict-title">
                        <i class="fa-solid fa-bullseye"></i> ${w.entry_verdict}
                    </div>
                    <div class="p-verdict-plan">
                        <strong>Action Plan:</strong> ${w.action_plan}
                    </div>
                    <div style="font-size:0.75rem; color:var(--text-secondary); margin-top:0.25rem;">
                        <strong>Technical Reasons:</strong> ${(w.reasons || []).join(' ')}
                    </div>
                </div>

                <!-- Verified Live News, Corporate Actions & Fear/Caution Assessment -->
                ${renderStockIntelligencePanel(w.intelligence, w.symbol)}

                <!-- Bottom Actions -->
                <div class="p-card-bottom">
                    <div class="p-notes-text">
                        ${w.notes ? `<i class="fa-solid fa-note-sticky"></i> "${w.notes}"` : ''}
                    </div>
                    <div class="p-actions-group">
                        <button class="btn btn-xs btn-outline-cyan btn-size-position"
                            data-sym="${w.symbol}"
                            data-price="${w.target_entry_price || w.current_price}"
                            data-sl="${w.suggested_sl || ''}"
                            data-t1="${w.target1 || ''}"
                            title="Calculate position sizing for this setup">
                            <i class="fa-solid fa-calculator"></i> Size
                        </button>
                        <button class="btn btn-xs btn-outline btn-open-chart" data-sym="${w.symbol}">
                            <i class="fa-solid fa-chart-line"></i> Chart
                        </button>
                        <button class="btn btn-xs btn-success btn-convert-holding" data-sym="${w.symbol}" data-price="${w.current_price}">
                            <i class="fa-solid fa-cart-shopping"></i> Bought! Move to Holdings
                        </button>
                        <button class="btn btn-xs btn-outline btn-edit-item" data-type="watchlist" data-id="${w.id}">
                            <i class="fa-solid fa-pen"></i> Edit
                        </button>
                        <button class="btn btn-xs btn-danger btn-delete-item" data-type="watchlist" data-id="${w.id}" data-sym="${w.symbol}">
                            <i class="fa-solid fa-trash"></i>
                        </button>
                    </div>
                </div>
            </div>
        `;
    }).join('');

    bindPortfolioCardEvents();
}

// Render Allocation & Capital Weights Breakdown
function renderAllocationBreakdown() {
    const container = document.getElementById('allocation-breakdown-container');
    if (!container) return;

    const holdings = portfolioState.holdings || [];
    const summary = portfolioState.summary || {};
    const totalInvested = summary.total_invested || 0;
    const totalCapital = summary.total_capital || 500000;

    if (holdings.length === 0) {
        container.innerHTML = `
            <div class="empty-container">
                <i class="fa-solid fa-chart-pie empty-icon"></i>
                <div class="empty-title">No Active Holdings to Allocate</div>
                <div class="empty-desc">Add stocks to your active holdings to see individual percentage weights, concentration distribution, and capital deployment analysis.</div>
            </div>
        `;
        return;
    }

    // Sort holdings by invested capital descending
    const sorted = [...holdings].sort((a, b) => (b.invested_capital || 0) - (a.invested_capital || 0));

    // Sector breakdown calculation
    const sectorMap = {};
    sorted.forEach(h => {
        const sec = h.sector || 'Others';
        sectorMap[sec] = (sectorMap[sec] || 0) + (h.invested_capital || 0);
    });
    const sectorsSorted = Object.entries(sectorMap)
        .map(([name, inv]) => ({
            name,
            invested: inv,
            pct: totalInvested > 0 ? ((inv / totalInvested) * 100).toFixed(1) : 0
        }))
        .sort((a, b) => b.invested - a.invested);

    const colors = ['#06b6d4', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#3b82f6', '#14b8a6', '#f97316', '#6366f1', '#a855f7'];

    container.innerHTML = `
        <div class="card-glass" style="padding:1.5rem; margin-bottom:1.5rem; border-radius:12px;">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:1rem; margin-bottom:1.25rem;">
                <div>
                    <h3 style="margin:0; font-size:1.15rem; display:flex; align-items:center; gap:0.5rem;">
                        <i class="fa-solid fa-chart-pie text-cyan"></i> Portfolio Capital Allocation & Position Weights
                    </h3>
                    <p style="margin:0.25rem 0 0 0; font-size:0.8rem; color:var(--text-secondary);">
                        Total Deployed: <strong>₹${totalInvested.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</strong> (${summary.capital_deployed_pct || 0}% of ₹${(totalCapital / 100000).toFixed(1)}L Capital) across <strong>${holdings.length} stocks</strong>
                    </p>
                </div>
                <div style="font-size:0.8rem; background:rgba(6, 182, 212, 0.1); border:1px solid rgba(6, 182, 212, 0.25); border-radius:8px; padding:0.4rem 0.8rem; color:var(--accent-cyan);">
                    <i class="fa-solid fa-shield-halved"></i> Recommended Max Per Stock: <strong>15% - 25%</strong>
                </div>
            </div>

            <!-- Multi-Color Segmented Allocation Bar -->
            <div style="display:flex; height:20px; width:100%; border-radius:10px; overflow:hidden; background:rgba(255,255,255,0.05); margin-bottom:1.5rem; border:1px solid rgba(255,255,255,0.1);">
                ${sorted.map((h, idx) => {
        const color = colors[idx % colors.length];
        const alloc = h.allocation_pct || (totalInvested > 0 ? ((h.invested_capital / totalInvested) * 100).toFixed(1) : 0);
        if (alloc <= 0) return '';
        return `<div style="width:${alloc}%; background:${color}; height:100%;" title="${h.symbol}: ${alloc}% (₹${Math.round(h.invested_capital).toLocaleString('en-IN')})"></div>`;
    }).join('')}
            </div>

            <!-- Stock Allocation Table -->
            <div class="history-table-wrapper">
                <table class="history-table">
                    <thead>
                        <tr>
                            <th>Stock</th>
                            <th>Sector</th>
                            <th>Invested Capital</th>
                            <th>Current Value</th>
                            <th>Portfolio Allocation %</th>
                            <th>Weight Visual</th>
                            <th>Concentration Risk</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${sorted.map((h, idx) => {
        const alloc = parseFloat(h.allocation_pct || (totalInvested > 0 ? ((h.invested_capital / totalInvested) * 100).toFixed(2) : 0));
        const color = colors[idx % colors.length];
        let riskBadge = '<span class="badge badge-success">Balanced (&le;15%)</span>';
        if (alloc > 25) {
            riskBadge = '<span class="badge badge-danger">High Concentration (&gt;25%)</span>';
        } else if (alloc > 15) {
            riskBadge = '<span class="badge badge-warning">Moderate (15-25%)</span>';
        }

        return `
                                <tr>
                                    <td>
                                        <div style="display:flex; align-items:center; gap:0.5rem;">
                                            <span style="display:inline-block; width:10px; height:10px; border-radius:50%; background:${color};"></span>
                                            <strong>${h.symbol}</strong>
                                            <small style="color:var(--text-muted); font-size:0.75rem;">(${h.quantity} shs)</small>
                                        </div>
                                    </td>
                                    <td><small style="color:var(--text-secondary);">${h.sector}</small></td>
                                    <td>₹${h.invested_capital.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</td>
                                    <td class="${(h.unrealized_pnl || 0) >= 0 ? 'text-green' : 'text-red'} font-bold">
                                        ₹${h.current_value.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                                    </td>
                                    <td style="font-weight:800; font-family:var(--font-mono); font-size:0.95rem; color:${color};">
                                        ${alloc.toFixed(2)}%
                                    </td>
                                    <td style="min-width:140px;">
                                        <div style="background:rgba(255,255,255,0.06); height:8px; border-radius:4px; overflow:hidden;">
                                            <div style="width:${Math.min(alloc, 100)}%; background:${color}; height:100%;"></div>
                                        </div>
                                    </td>
                                    <td>${riskBadge}</td>
                                </tr>
                            `;
    }).join('')}
                    </tbody>
                </table>
            </div>

            <!-- Sector Breakdown Grid -->
            <div style="margin-top:2rem;">
                <h4 style="font-size:0.95rem; color:var(--text-secondary); margin-bottom:0.75rem; display:flex; align-items:center; gap:0.5rem;">
                    <i class="fa-solid fa-layer-group text-cyan"></i> Sector-Wise Capital Distribution
                </h4>
                <div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(220px, 1fr)); gap:0.75rem;">
                    ${sectorsSorted.map(sec => `
                        <div class="card-glass" style="padding:0.75rem 1rem; border-radius:8px; border:1px solid rgba(255,255,255,0.06);">
                            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.35rem;">
                                <strong style="font-size:0.85rem;">${sec.name}</strong>
                                <span style="font-weight:700; color:var(--accent-cyan); font-size:0.85rem;">${sec.pct}%</span>
                            </div>
                            <div style="font-size:0.75rem; color:var(--text-muted); margin-bottom:0.4rem;">
                                ₹${Math.round(sec.invested).toLocaleString('en-IN')}
                            </div>
                            <div style="background:rgba(255,255,255,0.06); height:5px; border-radius:3px; overflow:hidden;">
                                <div style="width:${Math.min(sec.pct, 100)}%; background:var(--accent-cyan); height:100%;"></div>
                            </div>
                        </div>
                    `).join('')}
                </div>
            </div>
        </div>
    `;
}

// Render Historical Trade Journal
function renderHistory() {
    const container = document.getElementById('history-list-container');
    const kpiBar = document.getElementById('history-kpi-bar');
    if (!container) return;

    const exportBtn = document.getElementById('btn-export-history-csv');
    if (exportBtn) {
        exportBtn.href = `/api/portfolio/export_history_csv?portfolio_id=${encodeURIComponent(portfolioState.active_portfolio_id || 'default')}`;
        exportBtn.style.display = portfolioState.history.length > 0 ? 'inline-flex' : 'none';
    }

    if (portfolioState.history.length === 0) {
        if (kpiBar) kpiBar.innerHTML = '';
        container.innerHTML = `
            <div class="empty-container">
                <i class="fa-solid fa-book-bookmark empty-icon"></i>
                <div class="empty-title">Trade Journal is Empty</div>
                <div class="empty-desc">When you exit a holding, click "Exit Trade" and it will be recorded into this journal with realized P&L, hold duration, and exit rationale to help you refine your pro trading edge.</div>
            </div>
        `;
        return;
    }

    // Render History KPI Dashboard (XIRR, CAGR, Realized Profit, Win Rate, Duration)
    const hs = portfolioState.history_stats || {};
    if (kpiBar) {
        const hasXirr = hs.xirr_pct !== null && hs.xirr_pct !== undefined;
        const xirrFormatted = hasXirr ? `${hs.xirr_pct >= 0 ? '+' : ''}${hs.xirr_pct}%` : 'N/A';
        const xirrClass = hasXirr ? (hs.xirr_pct >= 0 ? 'text-green' : 'text-red') : 'text-muted';

        const cagrFormatted = hs.cagr_pct !== undefined && hs.cagr_pct !== null ? `${hs.cagr_pct >= 0 ? '+' : ''}${hs.cagr_pct}%` : 'N/A';
        const cagrClass = (hs.cagr_pct || 0) >= 0 ? 'text-green' : 'text-red';
        const spanDays = hs.cagr_span_days || hs.avg_hold_days || 0;
        const isCagrApplicable = hs.cagr_is_applicable;

        kpiBar.innerHTML = `
            <div class="history-kpi-card highlight-xirr">
                <div class="history-kpi-label">
                    <span><i class="fa-solid fa-bolt text-green"></i> XIRR Return</span>
                    <span class="metric-tag metric-tag-green" title="Applicable standard for irregular cash flows">Money-Weighted</span>
                </div>
                <div class="history-kpi-val ${xirrClass}">${xirrFormatted}</div>
                <div class="history-kpi-sub">
                    <strong>Primary Metric:</strong> Annualized rate accounting for cash timing across entries and exits.
                </div>
            </div>

            <div class="history-kpi-card highlight-cagr">
                <div class="history-kpi-label">
                    <span><i class="fa-solid fa-chart-line text-cyan"></i> Account CAGR</span>
                    <span class="metric-tag ${isCagrApplicable ? 'metric-tag-cyan' : 'metric-tag-muted'}">
                        ${isCagrApplicable ? 'Compounded' : 'Annualized (' + spanDays + 'd)'}
                    </span>
                </div>
                <div class="history-kpi-val ${cagrClass}">${cagrFormatted}</div>
                <div class="history-kpi-sub" title="${hs.cagr_note || ''}">
                    ${hs.cagr_note || ('Compounding pace of account capital across ' + spanDays + ' calendar days')}
                </div>
            </div>

            <div class="history-kpi-card">
                <div class="history-kpi-label">
                    <span><i class="fa-solid fa-sack-dollar text-gold"></i> Realized Profit</span>
                    <span class="metric-tag metric-tag-muted">${portfolioState.history.length} Trades</span>
                </div>
                <div class="history-kpi-val ${(hs.total_realized_pnl || 0) >= 0 ? 'text-gold' : 'text-red'}">
                    ${(hs.total_realized_pnl || 0) >= 0 ? '+' : ''}₹${(hs.total_realized_pnl || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                </div>
                <div class="history-kpi-sub">
                    Total net closed gains banked into account capital
                </div>
            </div>

            <div class="history-kpi-card">
                <div class="history-kpi-label">
                    <span><i class="fa-solid fa-bullseye text-purple"></i> Win Ratio</span>
                    <span class="metric-tag metric-tag-muted">PF: ${hs.profit_factor || 1.0}</span>
                </div>
                <div class="history-kpi-val text-cyan">${hs.win_rate || 0}%</div>
                <div class="history-kpi-sub">
                    ${hs.wins_count || 0} Wins &nbsp;|&nbsp; ${hs.losses_count || 0} Losses &nbsp;(Profit Factor: ${hs.profit_factor || 1.0})
                </div>
            </div>

            <div class="history-kpi-card">
                <div class="history-kpi-label">
                    <span><i class="fa-solid fa-clock-rotate-left"></i> Hold Horizon</span>
                    <span class="metric-tag metric-tag-muted">${spanDays}d Span</span>
                </div>
                <div class="history-kpi-val text-secondary">
                    ${hs.avg_hold_days || 0} <span style="font-size:0.95rem; font-weight:500;">Days Avg</span>
                </div>
                <div class="history-kpi-sub">
                    Average holding duration per closed swing position
                </div>
            </div>
        `;
    }

    container.innerHTML = `
        <table class="history-table">
            <thead>
                <tr>
                    <th>Stock</th>
                    <th>Buy Date &rarr; Exit Date</th>
                    <th>Duration</th>
                    <th>Buy &rarr; Exit Price</th>
                    <th>Quantity</th>
                    <th>Realized P&L</th>
                    <th>Return %</th>
                    <th>Annualized Return</th>
                    <th>Exit Reason</th>
                    <th>Actions</th>
                </tr>
            </thead>
            <tbody>
                ${portfolioState.history.map(t => {
        const isWin = (t.realized_pnl || 0) > 0;
        const pnlSign = isWin ? '+' : '';
        const annRet = t.ann_return_pct !== undefined ? t.ann_return_pct : (t.hold_days > 0 ? ((t.return_pct || 0) * 365 / t.hold_days).toFixed(1) : t.return_pct);
        const annColor = annRet >= 0 ? 'text-green' : 'text-red';
        const annSign = annRet >= 0 ? '+' : '';

        return `
                        <tr>
                            <td>
                                <strong>${t.symbol}</strong><br>
                                <small style="color:var(--text-muted);">${t.name}</small>
                            </td>
                            <td>${t.buy_date} &rarr; ${t.exit_date}</td>
                            <td><strong>${t.hold_days} days</strong></td>
                            <td>₹${t.buy_price} &rarr; ₹${t.exit_price}</td>
                            <td>${t.quantity}</td>
                            <td class="${isWin ? 'text-green' : 'text-red'} font-bold">
                                ${pnlSign}₹${t.realized_pnl.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                            </td>
                            <td>
                                <span class="badge ${isWin ? 'badge-success' : 'badge-danger'}">
                                    ${pnlSign}${t.return_pct}%
                                </span>
                            </td>
                            <td>
                                <div style="display:flex; flex-direction:column;">
                                    <span class="${annColor} font-bold">
                                        ${annSign}${annRet}%
                                    </span>
                                    <small style="color:var(--text-muted); font-size:0.7rem;">p.a. (365d)</small>
                                </div>
                            </td>
                            <td>
                                <small style="color:var(--text-secondary);">${t.exit_reason}</small>
                            </td>
                            <td>
                                <button class="btn btn-xs btn-danger btn-delete-item" data-type="history" data-id="${t.id}" data-sym="${t.symbol}">
                                    <i class="fa-solid fa-trash"></i>
                                </button>
                            </td>
                        </tr>
                    `;
    }).join('')}
            </tbody>
        </table>
    `;

    bindPortfolioCardEvents();
}

// Bind card button actions (Chart, Edit, Exit, Delete, Convert)
function bindPortfolioCardEvents() {
    // Size Position buttons on Holding & Watchlist cards
    document.querySelectorAll('.btn-size-position').forEach(btn => {
        btn.addEventListener('click', () => {
            const { capital, riskPct } = getActivePortfolioRiskSettings();
            openCalcModal(
                btn.dataset.sym || '',
                btn.dataset.price || '',
                btn.dataset.sl || '',
                btn.dataset.t1 || '',
                capital,
                riskPct
            );
        });
    });

    // Chart buttons
    document.querySelectorAll('.btn-open-chart').forEach(btn => {
        btn.addEventListener('click', () => {
            const sym = btn.dataset.sym;
            if (typeof openChartModal === 'function') {
                openChartModal(sym);
            }
        });
    });

    // Delete buttons with confirmation modal
    document.querySelectorAll('.btn-delete-item').forEach(btn => {
        btn.addEventListener('click', () => {
            const type = btn.dataset.type;
            const id = btn.dataset.id;
            const sym = btn.dataset.sym;

            confirmModal(`Are you sure you want to delete <strong>${sym}</strong> from your ${type === 'holding' ? 'Active Holdings' : (type === 'watchlist' ? 'Watchlist' : 'Trade Journal')}?`, async () => {
                try {
                    const resp = await fetch(`/api/portfolio/item?type=${type}&id=${id}&portfolio_id=${portfolioState.activePortfolioId || ''}`, { method: 'DELETE' });
                    const res = await resp.json();
                    if (res.success) {
                        state.rsPlaybookPortfolioCache = {};
                        fetchPortfolioData(false);
                    } else {
                        alert(res.error || 'Failed to delete');
                    }
                } catch (e) {
                    console.error('Delete error:', e);
                }
            });
        });
    });

    // Edit buttons
    document.querySelectorAll('.btn-edit-item').forEach(btn => {
        btn.addEventListener('click', () => {
            const type = btn.dataset.type;
            const id = btn.dataset.id;
            openEditModal(type, id);
        });
    });

    // Exit Trade buttons
    document.querySelectorAll('.btn-open-exit').forEach(btn => {
        btn.addEventListener('click', () => {
            const id = btn.dataset.id;
            openExitModal(id);
        });
    });

    // Convert Watchlist item to Holding
    document.querySelectorAll('.btn-convert-holding').forEach(btn => {
        btn.addEventListener('click', () => {
            const sym = btn.dataset.sym;
            const price = btn.dataset.price;

            // Switch add form to holding mode with prefilled values
            document.getElementById('seg-btn-holding').click();
            document.getElementById('input-p-symbol').value = sym;
            document.getElementById('input-p-buyprice').value = price;
            document.getElementById('input-p-qty').value = '100';
            document.getElementById('input-p-symbol').scrollIntoView({ behavior: 'smooth' });
        });
    });
}

// Open Position Size Calculator from Stock Analyzer & Portfolio Manager
async function openPortfolioPositionCalculator(triggerBtn = null) {
    const { capital, riskPct } = getActivePortfolioRiskSettings();
    const sym = (document.getElementById('input-p-symbol')?.value || '').trim().toUpperCase();
    const isBought = portfolioState.addType === 'holding';

    const formBuyPrice = parseFloat(document.getElementById('input-p-buyprice')?.value) || 0;
    const formTargetEntry = parseFloat(document.getElementById('input-p-target-entry')?.value) || 0;
    const formSl = parseFloat(document.getElementById('input-p-sl')?.value) || 0;

    let entryPrice = isBought ? formBuyPrice : formTargetEntry;
    let stopLoss = isBought ? formSl : 0;
    let target1 = 0;

    if (!sym) {
        openCalcModal('', entryPrice || '', stopLoss || '', '', capital, riskPct);
        return;
    }

    const cached = portfolioState.lastQuickAnalysis;
    if (cached && cached.symbol === sym && !cached.error) {
        if (!entryPrice) entryPrice = cached.current_price || 0;
        if (!stopLoss) stopLoss = (isBought ? cached.trailing_sl : cached.suggested_sl) || cached.sl_5pct || 0;
        target1 = cached.target1 || cached.trade_plan?.t1?.price || 0;
        openCalcModal(sym, entryPrice || '', stopLoss || '', target1 || '', capital, riskPct);
        return;
    }

    if (entryPrice > 0 && stopLoss > 0) {
        openCalcModal(sym, entryPrice, stopLoss, '', capital, riskPct);
        return;
    }

    const originalHtml = triggerBtn ? triggerBtn.innerHTML : null;
    if (triggerBtn) {
        triggerBtn.disabled = true;
        triggerBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Loading...';
    }
    try {
        const resp = await fetch(`/api/portfolio/analyze?symbol=${encodeURIComponent(sym)}&is_bought=${isBought}`);
        const data = await resp.json();
        if (!data.error) {
            portfolioState.lastQuickAnalysis = data;
            if (!entryPrice) entryPrice = data.current_price || 0;
            if (!stopLoss) stopLoss = (isBought ? data.trailing_sl : data.suggested_sl) || data.sl_5pct || 0;
            target1 = data.target1 || data.trade_plan?.t1?.price || 0;
        }
    } catch (err) {
        console.error('Error pre-filling position calculator:', err);
    } finally {
        if (triggerBtn && originalHtml !== null) {
            triggerBtn.disabled = false;
            triggerBtn.innerHTML = originalHtml;
        }
    }

    openCalcModal(sym, entryPrice || '', stopLoss || '', target1 || '', capital, riskPct);
}

function renderDanZangerSlLine(obj) {
    if (!obj) return '';
    if (obj.sl_dan_zanger_found && obj.sl_dan_zanger !== null && obj.sl_dan_zanger !== undefined) {
        const valStr = Number(obj.sl_dan_zanger).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        const dateNote = obj.sl_dan_zanger_prev_date ? ` (Prev Low ${escapeHtml(obj.sl_dan_zanger_prev_date)})` : '';
        return `
            <div style="font-size:0.74rem; color:var(--text-secondary); margin-top:2px;" title="${escapeHtml(obj.sl_dan_zanger_text || 'Dan Zanger Previous Day Low SL')}">
                <span style="color:var(--accent-cyan); font-weight:700;"><i class="fa-solid fa-layer-group"></i> Dan Zanger SL:</span>
                <strong style="color:#fff;">₹${valStr}</strong><span style="color:var(--text-muted); font-size:0.68rem;">${dateNote}</span>
            </div>
        `;
    }
    const reasonText = obj.sl_dan_zanger_text || 'Dan Zanger SL: Not found';
    const shortReason = reasonText.replace(/^Dan Zanger SL:\s*/i, '');
    return `
        <div style="font-size:0.72rem; color:var(--text-muted); margin-top:2px;" title="${escapeHtml(reasonText)}">
            <span style="color:var(--accent-cyan); font-weight:600;"><i class="fa-solid fa-layer-group"></i> Dan Zanger SL:</span>
            <span>${escapeHtml(shortReason)}</span>
        </div>
    `;
}

// Compute and update the inline Position Size Calculator inside Live Technical Analysis
function updateInlinePositionCalc() {
    const capEl = document.getElementById('inline-calc-capital');
    const riskEl = document.getElementById('inline-calc-risk');
    const entryEl = document.getElementById('inline-calc-entry');
    const slEl = document.getElementById('inline-calc-sl');
    if (!capEl || !riskEl || !entryEl || !slEl) return;

    const capital = parseFloat(capEl.value) || 0;
    const riskPct = parseFloat(riskEl.value) || 0;
    const entry = parseFloat(entryEl.value) || 0;
    const sl = parseFloat(slEl.value) || 0;

    const outShares = document.getElementById('inline-res-shares');
    const outInvest = document.getElementById('inline-res-invest');
    const outAlloc = document.getElementById('inline-res-alloc');
    const outMaxRisk = document.getElementById('inline-res-maxrisk');
    const outRps = document.getElementById('inline-res-rps');
    const outT1 = document.getElementById('inline-res-t1');
    const outT2 = document.getElementById('inline-res-t2');
    const warnEl = document.getElementById('inline-calc-warning');

    if (capital <= 0 || riskPct <= 0 || entry <= 0 || sl <= 0 || Math.abs(entry - sl) <= 0) {
        if (outShares) outShares.textContent = '--';
        if (outInvest) outInvest.textContent = '--';
        if (outAlloc) outAlloc.textContent = '--';
        if (outMaxRisk) outMaxRisk.textContent = '--';
        if (outRps) outRps.textContent = '--';
        if (outT1) outT1.textContent = '--';
        if (outT2) outT2.textContent = '--';
        if (warnEl) {
            warnEl.textContent = 'Enter valid capital, risk %, entry price, and stop-loss (different from entry).';
            warnEl.classList.remove('hidden');
        }
        return;
    }

    const maxRisk = capital * (riskPct / 100.0);
    const rps = Math.abs(entry - sl);
    const shares = Math.floor(maxRisk / rps);
    const invest = shares * entry;
    const allocPct = (invest / capital) * 100.0;
    const t1Gain = shares * (1.5 * rps);
    const t2Gain = shares * (2.5 * rps);

    if (outShares) outShares.textContent = `${shares.toLocaleString('en-IN')} Shares`;
    if (outInvest) outInvest.textContent = `₹${Math.round(invest).toLocaleString('en-IN')}`;
    if (outAlloc) outAlloc.textContent = `${allocPct.toFixed(1)}% of Capital`;
    if (outMaxRisk) outMaxRisk.textContent = `₹${Math.round(maxRisk).toLocaleString('en-IN')}`;
    if (outRps) outRps.textContent = `₹${rps.toFixed(2)} / share`;
    if (outT1) outT1.textContent = `+₹${Math.round(t1Gain).toLocaleString('en-IN')}`;
    if (outT2) outT2.textContent = `+₹${Math.round(t2Gain).toLocaleString('en-IN')}`;

    if (warnEl) {
        const warnings = [];
        if (sl >= entry) warnings.push('Stop-loss is at or above entry price (not a standard long SL).');
        if (allocPct > 25) warnings.push(`High concentration (${allocPct.toFixed(1)}% of capital). Consider widening SL or trimming risk %.`);
        if (shares === 0) warnings.push('Risk per share exceeds max risk budget — 0 shares fit within budget.');
        if (warnings.length > 0) {
            warnEl.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i> ${warnings.join(' ')}`;
            warnEl.classList.remove('hidden');
        } else {
            warnEl.classList.add('hidden');
        }
    }
}

// Live Technical Analysis Preview
async function runQuickAnalysis() {
    const inputSymbol = document.getElementById('input-p-symbol');
    const previewContainer = document.getElementById('live-analysis-preview');
    if (!inputSymbol || !previewContainer) return;

    const sym = inputSymbol.value.trim().toUpperCase();
    if (!sym) {
        alert('Please enter a stock symbol first (e.g. RELIANCE, TATASTEEL, INFY).');
        inputSymbol.focus();
        return;
    }

    previewContainer.classList.remove('hidden');
    previewContainer.innerHTML = '<div class="text-cyan"><i class="fa-solid fa-spinner fa-spin"></i> Fetching real-time exchange data and calculating swing indicators...</div>';

    const isBought = portfolioState.addType === 'holding';
    const buyPrice = isBought ? (document.getElementById('input-p-buyprice').value || 0) : 0;
    const qty = isBought ? (document.getElementById('input-p-qty').value || 0) : 0;
    const buyDate = isBought ? document.getElementById('input-p-buydate').value : '';
    const initialSl = isBought ? document.getElementById('input-p-sl').value : '';

    try {
        const url = `/api/portfolio/analyze?symbol=${encodeURIComponent(sym)}&is_bought=${isBought}&buy_price=${buyPrice}&quantity=${qty}&buy_date=${buyDate}&initial_sl=${initialSl}`;
        const resp = await fetch(url);
        const data = await resp.json();

        if (data.error) {
            portfolioState.lastQuickAnalysis = null;
            previewContainer.innerHTML = `<div class="text-red"><i class="fa-solid fa-triangle-exclamation"></i> ${data.error}</div>`;
            return;
        }

        portfolioState.lastQuickAnalysis = data;
        const { capital: portCapital, riskPct: portRiskPct } = getActivePortfolioRiskSettings();
        const formEntry = isBought
            ? (parseFloat(document.getElementById('input-p-buyprice')?.value) || 0)
            : (parseFloat(document.getElementById('input-p-target-entry')?.value) || 0);
        const defaultEntry = formEntry > 0 ? formEntry : data.current_price;
        const defaultStSl = isBought ? (data.trailing_sl || data.suggested_sl || data.sl_5pct) : (data.suggested_sl || data.sl_5pct);
        const defaultSl5 = data.sl_5pct || Number((data.current_price * 0.95).toFixed(2));
        const formSlVal = isBought ? (parseFloat(document.getElementById('input-p-sl')?.value) || 0) : 0;
        const initialCalcSl = formSlVal > 0 ? formSlVal : defaultStSl;
        const defaultT1 = data.target1 || data.trade_plan?.t1?.price || Number((defaultEntry * 1.05).toFixed(2));

        const isGain = (data.unrealized_pnl || 0) >= 0;

        previewContainer.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid var(--border-color); padding-bottom:0.75rem;">
                <div>
                    <strong style="font-size:1.15rem; font-family:var(--font-mono);">${data.symbol}</strong>
                    <span style="color:var(--text-secondary); margin-left:0.5rem;">${data.name} &bull; ${data.sector}</span>
                </div>
                <div style="text-align:right;">
                    <div style="font-size:1.2rem; font-weight:800; font-family:var(--font-mono);">₹${data.current_price}</div>
                    <small class="${data.day_change_pct >= 0 ? 'text-green' : 'text-red'} font-bold">
                        ${data.day_change_pct >= 0 ? '+' : ''}${data.day_change_pct}% Today
                    </small>
                </div>
            </div>

            <div class="preview-grid">
                <div class="preview-stat">
                    <div class="preview-stat-label">50 EMA</div>
                    <div class="preview-stat-val">₹${data.ema50}</div>
                </div>
                <div class="preview-stat">
                    <div class="preview-stat-label">Distance to 50 EMA</div>
                    <div class="preview-stat-val ${data.dist_from_ema50_pct >= 0 ? 'text-green' : 'text-red'}">
                        ${data.dist_from_ema50_pct >= 0 ? '+' : ''}${data.dist_from_ema50_pct}%
                    </div>
                </div>
                <div class="preview-stat">
                    <div class="preview-stat-label">Supertrend (10,3)</div>
                    <div class="preview-stat-val ${data.supertrend_dir === 1 ? 'text-green' : 'text-red'}">
                        ₹${data.supertrend} (${data.supertrend_badge})
                    </div>
                </div>
                <div class="preview-stat">
                    <div class="preview-stat-label">RSI 14</div>
                    <div class="preview-stat-val">${data.rsi14}</div>
                </div>
                <div class="preview-stat">
                    <div class="preview-stat-label">Volume Ratio</div>
                    <div class="preview-stat-val ${data.volume_surge_x >= 1.1 ? 'text-green' : ''}">
                        ${data.volume_surge_x}x 20d MA
                    </div>
                </div>
                <div class="preview-stat">
                    <div class="preview-stat-label">${isBought ? 'Supertrend Trailing SL' : 'Supertrend Suggested SL'}</div>
                    <div class="preview-stat-val text-red">₹${isBought ? data.trailing_sl : data.suggested_sl}</div>
                    <div style="font-size:0.75rem; color:var(--text-secondary); margin-top:3px;">
                        <span style="color:var(--accent-gold); font-weight:700;"><i class="fa-solid fa-shield-halved"></i> 5% Rule SL:</span>
                        <strong style="color:#fff;">₹${((data.sl_5pct || (data.current_price * 0.95))).toFixed(2)}</strong>
                    </div>
                    ${renderDanZangerSlLine(data)}
                </div>
                <div class="preview-stat">
                    <div class="preview-stat-label">Price Action High</div>
                    <div class="preview-stat-val text-cyan">₹${data.price_action_high || data.target1} (${data.dist_to_swing_high_pct > 0 ? '+' : ''}${data.dist_to_swing_high_pct}%)</div>
                </div>
                <div class="preview-stat">
                    <div class="preview-stat-label">All-Time High (ATH)</div>
                    <div class="preview-stat-val text-gold">₹${data.high_52w || data.target2} (${data.dist_to_ath_pct > 0 ? '+' : ''}${data.dist_to_ath_pct}%)</div>
                </div>
            </div>

            <!-- Pro Trade Plan & Targets (SL, T1, T2, T3, T4) -->
            ${renderTradePlanStrip(data.trade_plan, isBought)}

            <!-- Inline Position Size Calculator -->
            <div class="inline-pos-calc-card" id="inline-pos-calc-card">
                <div class="inline-pos-calc-header">
                    <div class="inline-pos-calc-title">
                        <i class="fa-solid fa-calculator"></i> Position Size Calculator (${data.symbol})
                    </div>
                    <div class="inline-pos-calc-actions">
                        <button type="button" class="btn btn-xs btn-secondary" id="btn-inline-apply-form"
                            title="Populate the Stock Analyzer form with calculated quantity, entry, and stop-loss">
                            <i class="fa-solid fa-arrow-up-from-bracket"></i> Apply Qty to Form
                        </button>
                        <button type="button" class="btn btn-xs btn-outline-cyan" id="btn-inline-open-modal">
                            <i class="fa-solid fa-up-right-from-square"></i> Full Calculator
                        </button>
                    </div>
                </div>

                <div class="inline-calc-inputs">
                    <div class="inline-calc-field">
                        <label for="inline-calc-capital">Total Capital (₹)</label>
                        <input type="number" id="inline-calc-capital" value="${portCapital}" step="any" min="1000">
                    </div>
                    <div class="inline-calc-field">
                        <label for="inline-calc-risk">Risk Per Trade (%)</label>
                        <input type="number" id="inline-calc-risk" value="${portRiskPct}" step="0.1" min="0.1" max="20">
                    </div>
                    <div class="inline-calc-field">
                        <label for="inline-calc-entry">Entry Price (₹)</label>
                        <input type="number" id="inline-calc-entry" value="${Number(defaultEntry).toFixed(2)}" step="any" min="0.05">
                    </div>
                    <div class="inline-calc-field">
                        <label for="inline-calc-sl">Stop-Loss (₹)</label>
                        <input type="number" id="inline-calc-sl" value="${Number(initialCalcSl).toFixed(2)}" step="any" min="0.05">
                        <div class="inline-sl-pills">
                            <button type="button" class="inline-sl-pill" data-sl="${Number(defaultStSl).toFixed(2)}">Supertrend: ₹${Number(defaultStSl).toFixed(2)}</button>
                            <button type="button" class="inline-sl-pill" data-sl="${Number(defaultSl5).toFixed(2)}">5% Rule: ₹${Number(defaultSl5).toFixed(2)}</button>
                            ${data.sl_dan_zanger_found && data.sl_dan_zanger ? `<button type="button" class="inline-sl-pill" data-sl="${Number(data.sl_dan_zanger).toFixed(2)}" title="${escapeHtml(data.sl_dan_zanger_text || '')}">Dan Zanger: ₹${Number(data.sl_dan_zanger).toFixed(2)}</button>` : `<span class="inline-sl-pill" style="opacity:0.55; cursor:not-allowed;" title="${escapeHtml(data.sl_dan_zanger_text || 'Not found')}">Dan Zanger: Not found</span>`}
                        </div>
                    </div>
                </div>

                <div class="inline-calc-results">
                    <div class="inline-calc-res-item highlight-box">
                        <span class="inline-calc-res-lbl">Recommended Qty</span>
                        <span class="inline-calc-res-val text-green" id="inline-res-shares">--</span>
                    </div>
                    <div class="inline-calc-res-item">
                        <span class="inline-calc-res-lbl">Capital Required</span>
                        <span class="inline-calc-res-val text-cyan" id="inline-res-invest">--</span>
                        <small id="inline-res-alloc" style="font-size:0.7rem; color:var(--text-muted);">--</small>
                    </div>
                    <div class="inline-calc-res-item">
                        <span class="inline-calc-res-lbl">Max Risk Budget</span>
                        <span class="inline-calc-res-val text-red" id="inline-res-maxrisk">--</span>
                        <small id="inline-res-rps" style="font-size:0.7rem; color:var(--text-muted);">--</small>
                    </div>
                    <div class="inline-calc-res-item">
                        <span class="inline-calc-res-lbl">Est. Gain @ 1.5R / 2.5R</span>
                        <span class="inline-calc-res-val text-green"><span id="inline-res-t1">--</span> / <span id="inline-res-t2">--</span></span>
                    </div>
                </div>
                <div class="inline-calc-warning hidden" id="inline-calc-warning"></div>
            </div>

            <div class="p-verdict-box verdict-${data.verdict_badge}">
                <div class="p-verdict-title">
                    <i class="fa-solid fa-crosshairs"></i> ${isBought ? data.exit_verdict : data.entry_verdict}
                </div>
                <div class="p-verdict-plan">
                    <strong>Action Plan:</strong> ${data.action_plan}
                </div>
                <div style="font-size:0.75rem; color:var(--text-secondary); margin-top:0.25rem;">
                    <strong>Technical Reasoning:</strong> ${(data.reasons || []).join(' ')}
                </div>
            </div>

            ${renderStockIntelligencePanel(data.intelligence, data.symbol)}
        `;

        // Wire inline Position Size Calculator events
        ['inline-calc-capital', 'inline-calc-risk', 'inline-calc-entry', 'inline-calc-sl'].forEach(id => {
            const inp = document.getElementById(id);
            if (inp) inp.addEventListener('input', updateInlinePositionCalc);
        });

        document.querySelectorAll('#inline-pos-calc-card .inline-sl-pill[data-sl]').forEach(pill => {
            pill.addEventListener('click', () => {
                const slInput = document.getElementById('inline-calc-sl');
                if (slInput && pill.dataset.sl) {
                    slInput.value = pill.dataset.sl;
                    updateInlinePositionCalc();
                }
            });
        });

        const btnInlineModal = document.getElementById('btn-inline-open-modal');
        if (btnInlineModal) {
            btnInlineModal.addEventListener('click', () => {
                const cap = parseFloat(document.getElementById('inline-calc-capital')?.value) || portCapital;
                const rsk = parseFloat(document.getElementById('inline-calc-risk')?.value) || portRiskPct;
                const ent = parseFloat(document.getElementById('inline-calc-entry')?.value) || defaultEntry;
                const slv = parseFloat(document.getElementById('inline-calc-sl')?.value) || initialCalcSl;
                openCalcModal(data.symbol, ent, slv, defaultT1, cap, rsk);
            });
        }

        const btnInlineApply = document.getElementById('btn-inline-apply-form');
        if (btnInlineApply) {
            btnInlineApply.addEventListener('click', () => {
                const cap = parseFloat(document.getElementById('inline-calc-capital')?.value) || 0;
                const rsk = parseFloat(document.getElementById('inline-calc-risk')?.value) || 0;
                const ent = parseFloat(document.getElementById('inline-calc-entry')?.value) || 0;
                const slv = parseFloat(document.getElementById('inline-calc-sl')?.value) || 0;
                const rps = Math.abs(ent - slv);
                const qty = (cap > 0 && rsk > 0 && rps > 0) ? Math.floor((cap * (rsk / 100.0)) / rps) : 0;

                if (portfolioState.addType === 'holding') {
                    const buyInput = document.getElementById('input-p-buyprice');
                    const qtyInput = document.getElementById('input-p-qty');
                    const slInput = document.getElementById('input-p-sl');
                    if (buyInput && ent > 0) buyInput.value = ent.toFixed(2);
                    if (qtyInput && qty > 0) qtyInput.value = qty;
                    if (slInput && slv > 0) slInput.value = slv.toFixed(2);
                } else {
                    const targetEntryInput = document.getElementById('input-p-target-entry');
                    const notesInput = document.getElementById('input-p-notes');
                    if (targetEntryInput && ent > 0) targetEntryInput.value = ent.toFixed(2);
                    if (notesInput && qty > 0) {
                        notesInput.value = `Sized: ${qty} shares @ ₹${ent.toFixed(2)} | SL ₹${slv.toFixed(2)} (${rsk}% risk)`;
                    }
                }
                if (typeof showNotification === 'function') {
                    showNotification(`Applied ${qty} shares @ ₹${ent.toFixed(2)} (SL ₹${slv.toFixed(2)}) to form!`, 'success');
                }
            });
        }

        updateInlinePositionCalc();
    } catch (e) {
        previewContainer.innerHTML = `<div class="text-red">Error analyzing stock: ${e.message}</div>`;
    }
}

// Add Stock to Portfolio or Watchlist
async function handlePortfolioAdd(e) {
    e.preventDefault();
    const sym = document.getElementById('input-p-symbol').value.trim().toUpperCase();
    if (!sym) return;

    const type = portfolioState.addType; // 'holding' | 'watchlist'
    const stratTagEl = document.getElementById('input-p-strategy-tag');
    const payload = {
        symbol: sym,
        strategy_tag: stratTagEl ? stratTagEl.value : 'STANDARD'
    };

    if (type === 'holding') {
        const buyPrice = parseFloat(document.getElementById('input-p-buyprice').value);
        const qty = parseInt(document.getElementById('input-p-qty').value, 10);
        const buyDate = document.getElementById('input-p-buydate').value;
        const initialSl = parseFloat(document.getElementById('input-p-sl').value) || null;

        if (!buyPrice || buyPrice <= 0 || !qty || qty <= 0) {
            alert('Please provide a valid Buy Price and Quantity for your holding.');
            return;
        }

        payload.buy_price = buyPrice;
        payload.quantity = qty;
        payload.buy_date = buyDate;
        payload.initial_sl = initialSl;
    } else {
        const targetEntry = parseFloat(document.getElementById('input-p-target-entry').value) || null;
        const notes = document.getElementById('input-p-notes').value.trim();
        payload.target_entry_price = targetEntry;
        payload.notes = notes;
    }

    try {
        const resp = await fetch('/api/portfolio/item', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ type: type, data: payload, portfolio_id: portfolioState.activePortfolioId })
        });
        const res = await resp.json();

        if (res.error) {
            alert(res.error);
            return;
        }

        // Reset inputs and preview
        document.getElementById('input-p-symbol').value = '';
        if (type === 'holding') {
            document.getElementById('input-p-buyprice').value = '';
            document.getElementById('input-p-qty').value = '';
            document.getElementById('input-p-sl').value = '';
        } else {
            document.getElementById('input-p-target-entry').value = '';
            document.getElementById('input-p-notes').value = '';
        }
        document.getElementById('live-analysis-preview').classList.add('hidden');

        // Switch to relevant subtab and refresh
        if (type === 'holding') {
            document.getElementById('subtab-holdings').click();
        } else {
            document.getElementById('subtab-watchlist').click();
        }

        state.rsPlaybookPortfolioCache = {};
        fetchPortfolioData(false);
    } catch (err) {
        console.error('Add Error:', err);
    }
}

// Open Edit Modal
function openEditModal(type, id) {
    const modal = document.getElementById('edit-item-modal');
    const form = document.getElementById('edit-item-form');
    if (!modal || !form) return;

    let item = null;
    if (type === 'holding') {
        item = portfolioState.holdings.find(h => h.id === id);
    } else {
        item = portfolioState.watchlist.find(w => w.id === id);
    }
    if (!item) return;

    document.getElementById('edit-item-id').value = id;
    document.getElementById('edit-item-type').value = type;
    document.getElementById('edit-symbol').value = item.symbol;
    document.getElementById('edit-notes').value = item.notes || '';
    const editTagEl = document.getElementById('edit-strategy-tag');
    if (editTagEl) editTagEl.value = (item.strategy_tag || 'STANDARD').toUpperCase();

    const holdingFields = document.getElementById('edit-holding-fields');
    const watchlistFields = document.getElementById('edit-watchlist-fields');
    const groupBuyDate = document.getElementById('edit-group-buydate');

    if (type === 'holding') {
        holdingFields.classList.remove('hidden');
        watchlistFields.classList.add('hidden');
        groupBuyDate.classList.remove('hidden');

        document.getElementById('edit-buyprice').value = item.buy_price || '';
        document.getElementById('edit-quantity').value = item.quantity || '';
        document.getElementById('edit-buydate').value = item.buy_date || '';
        document.getElementById('edit-initial-sl').value = item.initial_sl || '';
        document.getElementById('edit-target1').value = item.target1 || '';
        document.getElementById('edit-target2').value = item.target2 || '';
        document.getElementById('edit-target3').value = item.target3 || '';
        document.getElementById('edit-target4').value = item.target4 || '';
    } else {
        holdingFields.classList.add('hidden');
        watchlistFields.classList.remove('hidden');
        groupBuyDate.classList.add('hidden');

        document.getElementById('edit-target-entry').value = item.target_entry_price || '';
    }

    modal.classList.remove('hidden');
}

// Save Edit
async function handleSaveEdit(e) {
    e.preventDefault();
    const id = document.getElementById('edit-item-id').value;
    const type = document.getElementById('edit-item-type').value;
    const modal = document.getElementById('edit-item-modal');

    const editTagEl = document.getElementById('edit-strategy-tag');
    const payload = {
        strategy_tag: editTagEl ? editTagEl.value : 'STANDARD',
        notes: document.getElementById('edit-notes').value.trim()
    };

    if (type === 'holding') {
        payload.buy_price = parseFloat(document.getElementById('edit-buyprice').value);
        payload.quantity = parseInt(document.getElementById('edit-quantity').value, 10);
        payload.buy_date = document.getElementById('edit-buydate').value;
        payload.initial_sl = parseFloat(document.getElementById('edit-initial-sl').value) || null;
        payload.target1 = parseFloat(document.getElementById('edit-target1').value) || null;
        payload.target2 = parseFloat(document.getElementById('edit-target2').value) || null;
        payload.target3 = parseFloat(document.getElementById('edit-target3').value) || null;
        payload.target4 = parseFloat(document.getElementById('edit-target4').value) || null;
    } else {
        payload.target_entry_price = parseFloat(document.getElementById('edit-target-entry').value) || null;
    }

    try {
        const resp = await fetch('/api/portfolio/item', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ type: type, id: id, data: payload, portfolio_id: portfolioState.activePortfolioId })
        });
        const res = await resp.json();

        if (res.error) {
            alert(res.error);
            return;
        }

        modal.classList.add('hidden');
        state.rsPlaybookPortfolioCache = {};
        fetchPortfolioData(false);
    } catch (err) {
        console.error('Update Error:', err);
    }
}

// Open Exit Trade Modal
function openExitModal(id) {
    const modal = document.getElementById('close-trade-modal');
    if (!modal) return;

    const holding = portfolioState.holdings.find(h => h.id === id);
    if (!holding) return;

    const totalQty = parseInt(holding.quantity, 10) || 1;

    document.getElementById('exit-item-id').value = id;
    document.getElementById('exit-buy-price').value = holding.buy_price;
    document.getElementById('exit-qty').value = totalQty;

    document.getElementById('exit-symbol-label').textContent = holding.symbol;
    document.getElementById('exit-qty-label').textContent = `${totalQty} shares`;
    document.getElementById('exit-buy-label').textContent = `₹${holding.buy_price}`;

    const inputExitShares = document.getElementById('input-exit-shares');
    if (inputExitShares) {
        inputExitShares.max = totalQty;
        inputExitShares.value = totalQty; // Default to full exit
    }
    const hintEl = document.getElementById('exit-total-shares-hint');
    if (hintEl) hintEl.textContent = totalQty;

    document.getElementById('input-exit-price').value = holding.current_price;
    document.getElementById('input-exit-date').value = new Date().toISOString().split('T')[0];

    // Hold duration can be any number for history (auto-calculated from dates, or user specified)
    const holdDaysInput = document.getElementById('input-exit-hold-days');
    if (holdDaysInput) {
        holdDaysInput.value = (holding.hold_days !== undefined && holding.hold_days !== null) ? holding.hold_days : '';
    }

    updateExitPnlPreview();
    modal.classList.remove('hidden');
}

// Live calculation in Exit Modal (supports partial exit shares)
function updateExitPnlPreview() {
    const buyPrice = parseFloat(document.getElementById('exit-buy-price').value) || 0;
    const totalQty = parseInt(document.getElementById('exit-qty').value, 10) || 0;
    const inputShares = document.getElementById('input-exit-shares');
    let sellQty = inputShares ? parseInt(inputShares.value, 10) : totalQty;
    if (isNaN(sellQty) || sellQty <= 0) sellQty = totalQty;
    if (sellQty > totalQty) sellQty = totalQty;

    const exitPrice = parseFloat(document.getElementById('input-exit-price').value) || 0;

    const pnl = (exitPrice - buyPrice) * sellQty;
    const pnlPct = buyPrice > 0 ? ((exitPrice - buyPrice) / buyPrice) * 100 : 0;
    const isGain = pnl >= 0;

    const typeLabel = document.getElementById('exit-sell-type-label');
    if (typeLabel) {
        if (sellQty < totalQty) {
            typeLabel.textContent = `(Partial Exit: Selling ${sellQty}, Retaining ${totalQty - sellQty})`;
            typeLabel.className = 'text-amber font-bold';
        } else {
            typeLabel.textContent = `(Full Exit: Selling all ${totalQty})`;
            typeLabel.className = 'text-cyan font-bold';
        }
    }

    const display = document.getElementById('exit-pnl-display');
    if (display) {
        display.textContent = `${isGain ? '+' : ''}₹${pnl.toLocaleString('en-IN', { maximumFractionDigits: 2 })} (${isGain ? '+' : ''}${pnlPct.toFixed(2)}%) for ${sellQty} shs`;
        display.className = `exit-pnl-val ${isGain ? 'text-green' : 'text-red'}`;
    }
}

// Confirm Exit Trade & Move to Journal (supports partial exit)
async function handleConfirmExitTrade(e) {
    e.preventDefault();
    const id = document.getElementById('exit-item-id').value;
    const exitPrice = parseFloat(document.getElementById('input-exit-price').value);
    const exitDate = document.getElementById('input-exit-date').value;
    const reason = document.getElementById('select-exit-reason').value;
    const holdDaysInput = document.getElementById('input-exit-hold-days');
    const holdDays = (holdDaysInput && holdDaysInput.value.trim() !== '') ? parseInt(holdDaysInput.value, 10) : null;
    const totalQty = parseInt(document.getElementById('exit-qty').value, 10) || 1;
    const inputShares = document.getElementById('input-exit-shares');
    const exitQty = inputShares ? parseInt(inputShares.value, 10) : totalQty;
    const modal = document.getElementById('close-trade-modal');

    if (!exitPrice || exitPrice <= 0) {
        alert('Please enter a valid exit price.');
        return;
    }
    if (!exitQty || exitQty <= 0) {
        alert('Please enter a valid quantity to sell.');
        return;
    }
    if (exitQty > totalQty) {
        alert(`Cannot sell ${exitQty} shares. You only own ${totalQty} shares.`);
        return;
    }

    try {
        const resp = await fetch('/api/portfolio/close_trade', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                id: id,
                exit_price: exitPrice,
                exit_date: exitDate,
                exit_reason: reason,
                hold_days: holdDays,
                exit_qty: exitQty,
                portfolio_id: portfolioState.activePortfolioId
            })
        });
        const res = await resp.json();

        if (res.error) {
            alert(res.error);
            return;
        }

        modal.classList.add('hidden');
        if (typeof showNotification === 'function') {
            showNotification(res.message || 'Exit trade recorded successfully!', 'success');
        }
        if (res.is_partial) {
            document.getElementById('subtab-holdings').click();
        } else {
            document.getElementById('subtab-history').click();
        }
        state.rsPlaybookPortfolioCache = {};
        fetchPortfolioData(false);
    } catch (err) {
        console.error('Exit Trade Error:', err);
    }
}

// Generic Confirmation Modal
function confirmModal(message, onConfirm) {
    const modal = document.getElementById('confirm-modal');
    const msgEl = document.getElementById('confirm-modal-message');
    if (!modal || !msgEl) return;

    msgEl.innerHTML = message;
    portfolioState.pendingConfirmAction = onConfirm;
    modal.classList.remove('hidden');
}

// ==============================================================================
// DAN ZANGER ONE-CLICK ADD TO PORTFOLIO MODAL (TAGGED DAN_ZANGER)
// ==============================================================================
async function openZangerAddModal(s) {
    const modal = document.getElementById('zanger-add-modal');
    if (!modal || !s) return;

    const pSelect = document.getElementById('zadd-portfolio-id');
    if (pSelect) {
        try {
            const resp = await fetch('/api/portfolios');
            const meta = await resp.json();
            const list = meta.portfolios || [];
            const activeId = portfolioState.activePortfolioId || meta.active_portfolio_id || 'default';
            portfolioState.allPortfolios = list;
            pSelect.innerHTML = list.map(p =>
                `<option value="${escHtml(p.id)}" ${p.id === activeId ? 'selected' : ''}>${escHtml(p.name)} (${p.holdings_count || 0} holdings)</option>`
            ).join('');
        } catch (e) {
            pSelect.innerHTML = '<option value="default">Default Portfolio</option>';
        }
    }

    const cap = Math.max(5000, Number(state.zangerCapital || 100000));
    const rPct = Math.max(0.25, Math.min(3.0, Number(state.zangerRiskPct || 1.0)));
    const maxRiskRupees = cap * (rPct / 100.0);
    const entry = Number(s.zanger_stage === 'BREAKOUT_NOW' ? s.current_price : (s.pivot_price || s.current_price || 0));
    const sl = Number(s.stop_loss || entry * 0.95);
    const rps = Math.max(entry - sl, entry * 0.02);
    const recShares = Math.max(1, Math.floor(maxRiskRupees / rps));

    document.getElementById('zadd-symbol').value = s.symbol || '';
    document.getElementById('zadd-pattern').value = s.pattern || '';
    document.getElementById('zadd-pivot').value = s.pivot_price || '';
    document.getElementById('zadd-t1').value = s.target1 || '';
    document.getElementById('zadd-t2').value = s.target2 || '';
    document.getElementById('zadd-t3').value = s.target3 || '';
    document.getElementById('zadd-price').value = entry.toFixed(2);
    document.getElementById('zadd-qty').value = recShares;
    document.getElementById('zadd-sl').value = sl.toFixed(2);
    document.getElementById('zadd-buydate').value = new Date().toISOString().slice(0, 10);
    document.getElementById('zadd-notes').value = `Dan Zanger ${s.pattern || 'Breakout'} (Pivot ₹${s.pivot_price || entry})`;
    document.getElementById('zadd-type').value = s.zanger_stage === 'BREAKOUT_NOW' ? 'holding' : 'watchlist';
    document.getElementById('zadd-subtitle').textContent = `${s.symbol} • ${s.pattern || 'Breakout'} • Pivot ₹${s.pivot_price} • Auto-tagged DAN_ZANGER`;

    const qtyInp = document.getElementById('zadd-qty');
    const holdingRow = document.getElementById('zadd-holding-row');
    const typeSel = document.getElementById('zadd-type');
    if (qtyInp && typeSel) {
        qtyInp.required = (typeSel.value === 'holding');
    }

    modal.classList.remove('hidden');
}

document.addEventListener('DOMContentLoaded', () => {
    const zModal = document.getElementById('zanger-add-modal');
    const zForm = document.getElementById('zanger-add-form');
    const zClose = document.getElementById('btn-close-zadd-modal');
    const zCancel = document.getElementById('btn-cancel-zadd');
    const zType = document.getElementById('zadd-type');

    if (zClose && zModal) zClose.addEventListener('click', () => zModal.classList.add('hidden'));
    if (zCancel && zModal) zCancel.addEventListener('click', () => zModal.classList.add('hidden'));
    if (zModal) {
        window.addEventListener('click', (e) => {
            if (e.target === zModal) zModal.classList.add('hidden');
        });
    }
    if (zType) {
        zType.addEventListener('change', () => {
            const qtyInp = document.getElementById('zadd-qty');
            if (qtyInp) qtyInp.required = (zType.value === 'holding');
        });
    }

    if (zForm && zModal) {
        zForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const sym = document.getElementById('zadd-symbol').value.trim().toUpperCase();
            const targetPortfolioId = document.getElementById('zadd-portfolio-id').value || portfolioState.activePortfolioId;
            const entryType = document.getElementById('zadd-type').value;
            const price = parseFloat(document.getElementById('zadd-price').value) || 0;
            const qty = parseInt(document.getElementById('zadd-qty').value, 10) || 1;
            const sl = parseFloat(document.getElementById('zadd-sl').value) || null;
            const buyDate = document.getElementById('zadd-buydate').value;
            const notes = document.getElementById('zadd-notes').value.trim();
            const pattern = document.getElementById('zadd-pattern').value;
            const pivot = parseFloat(document.getElementById('zadd-pivot').value) || null;
            const t1 = parseFloat(document.getElementById('zadd-t1').value) || null;
            const t2 = parseFloat(document.getElementById('zadd-t2').value) || null;
            const t3 = parseFloat(document.getElementById('zadd-t3').value) || null;

            const itemData = {
                symbol: sym,
                strategy_tag: 'DAN_ZANGER',
                zanger_pattern: pattern,
                zanger_pivot: pivot,
                initial_sl: sl,
                target1: t1,
                target2: t2,
                target3: t3,
                notes: notes
            };
            if (entryType === 'holding') {
                itemData.buy_price = price;
                itemData.quantity = qty;
                itemData.buy_date = buyDate;
            } else {
                itemData.target_entry_price = price || pivot;
            }

            try {
                const resp = await fetch('/api/portfolio/item', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ type: entryType, data: itemData, portfolio_id: targetPortfolioId })
                });
                const res = await resp.json();
                if (res.error) {
                    alert(res.error);
                    return;
                }
                zModal.classList.add('hidden');
                if (targetPortfolioId) portfolioState.activePortfolioId = targetPortfolioId;
                if (typeof showNotification === 'function') {
                    showNotification(`${sym} added to Portfolio with DAN ZANGER tag! Live Hold/Trim/Exit rules active.`, 'success');
                }
            } catch (err) {
                console.error('Zanger Portfolio Add Error:', err);
                alert('Failed to save to portfolio.');
            }
        });
    }
});

