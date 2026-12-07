import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowRightLeft,
  Clock,
  ExternalLink,
  FileText,
  Globe,
  Layers,
  PieChart,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Users,
} from 'lucide-react';
import {
  CombinedAllocationPresetRecord,
  IntelligencePayload,
  InvestmentPlan,
  InvestmentRecord,
  MarketIntelligenceAdminConfig,
  MarketQuoteBlock,
  MarketSeriesPoint,
  StrategySubscriptionRecord,
} from '../types';
import {
  apiRequest,
  convertWithRates,
  formatCurrency,
  formatDateTime,
  formatMoneyWithCurrency,
} from '../lib/api';
import {
  DEFAULT_MARKET_INTELLIGENCE_CONFIG,
  subscribeMarketIntelligenceConfig,
} from '../lib/marketIntelligenceConfig';
import {
  CombinedMarketComparisonChart,
  SingleAssetMarketChart,
} from './InteractiveMarketChart';
import { MajorInvestorsDirectory } from './MajorInvestorsDirectory';
import { StrategyPerformanceCharts } from './StrategyPerformanceCharts';
import { StrategyCode } from '../lib/strategyBacktest';
import { useCms } from '../lib/cmsContext';
import { DEFAULT_PLANS } from '../lib/firestoreBootstrap';

function safeExternalUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

const FALLBACK_SPACEX_QUOTE: MarketQuoteBlock = {
  configured: false,
  provider: 'Twelve Data · NASDAQ: SPCX Market Feed',
  symbol: 'SPCX',
  exchange: 'NASDAQ',
  currency: 'USD',
  price: null,
  open: null,
  high: null,
  low: null,
  previousClose: null,
  change: null,
  percentChange: null,
  volume: null,
  marketCap: null,
  sharesOutstanding: null,
  fiftyTwoWeekHigh: null,
  fiftyTwoWeekLow: null,
  ipoPrice: 135.0,
  ipoDate: '2026-06-12',
  marketStatus: 'Quote Temporarily Unavailable',
  isMarketOpen: false,
  isStale: true,
  staleReason: 'Live NASDAQ: SPCX quote temporarily unavailable',
  fetchedAt: null,
  sourceAttribution: 'NASDAQ: SPCX (Nasdaq-100 · IPO Jun 12, 2026 Class A Shares)',
  dataMode: 'unconfigured',
  dataDelayLabel: 'NASDAQ: SPCX',
  note: 'SpaceX became publicly traded on June 12, 2026 on the Nasdaq under ticker SPCX (Nasdaq-100), offering Class A shares while Elon Musk retains roughly 82% voting power through super-voting Class B shares.',
};

type CentreSectionTab =
  | 'all'
  | 'tesla'
  | 'spacex'
  | 'combined'
  | 'investors'
  | 'strategies'
  | 'filings_fx';

export function MarketIntelligenceCentre({
  intelligence: initialIntelligence,
  compact = false,
  hideInvestorsSection = false,
  plans = [],
  combinedPresets = [],
  customerSubscriptions = [],
  customerInvestments = [],
  onSelectStrategyForAction,
  onSelectInvest,
}: {
  intelligence: IntelligencePayload | null;
  compact?: boolean;
  hideInvestorsSection?: boolean;
  plans?: InvestmentPlan[];
  combinedPresets?: CombinedAllocationPresetRecord[];
  customerSubscriptions?: StrategySubscriptionRecord[];
  customerInvestments?: InvestmentRecord[];
  onSelectStrategyForAction?: (strategyCode: StrategyCode) => void;
  onSelectInvest?: (planCode: string, amount: number) => void;
}) {
  const cms = useCms();
  const planLookup = useMemo(() => {
    const map = new Map<string, InvestmentPlan>();
    for (const p of DEFAULT_PLANS) {
      map.set(p.code, p);
    }
    for (const p of plans) {
      map.set(p.code, p);
    }
    return map;
  }, [plans]);
  const teslaPlan = planLookup.get('TMS') || null;
  const spacexPlan = planLookup.get('OMP') || null;
  const combinedPlan = planLookup.get('CMBX') || null;
  const [livePayload, setLivePayload] = useState<IntelligencePayload | null>(initialIntelligence);
  const [adminConfig, setAdminConfig] = useState<MarketIntelligenceAdminConfig>(
    DEFAULT_MARKET_INTELLIGENCE_CONFIG
  );
  const [activeSection, setActiveSection] = useState<CentreSectionTab>('all');
  const [refreshing, setRefreshing] = useState(false);
  const [lastSyncError, setLastSyncError] = useState<string | null>(null);
  const [fxAmount, setFxAmount] = useState('1000');
  const [fxFrom, setFxFrom] = useState('USD');
  const [fxTo, setFxTo] = useState('EUR');

  useEffect(() => {
    if (initialIntelligence) {
      setLivePayload(initialIntelligence);
    }
  }, [initialIntelligence]);

  // Live Firestore Super Admin configuration listener
  useEffect(() => {
    const unsub = subscribeMarketIntelligenceConfig((cfg) => {
      setAdminConfig(cfg);
    });
    return () => unsub();
  }, []);

  const refreshMarketFeeds = useCallback(async (forceSync = false) => {
    setRefreshing(true);
    setLastSyncError(null);
    try {
      const [data, stratRes] = await Promise.all([
        apiRequest<IntelligencePayload | { ok?: boolean; intelligence?: IntelligencePayload }>(
          '/api/public/intelligence',
          { method: 'GET' }
        ),
        apiRequest<{
          ok?: boolean;
          strategyMarkets?: IntelligencePayload['strategyMarkets'];
          strategies?: IntelligencePayload['strategyMarkets'];
        }>(
          forceSync ? '/api/public/market/strategies?refresh=1' : '/api/public/market/strategies',
          { method: 'GET' }
        ).catch(() => null),
      ]);
      const payload =
        data && 'intelligence' in data && data.intelligence
          ? data.intelligence
          : (data as IntelligencePayload);
      const freshStrategyMarkets = stratRes?.strategyMarkets || stratRes?.strategies;
      if (payload && payload.teslaMarket) {
        setLivePayload({
          ...payload,
          strategyMarkets:
            freshStrategyMarkets && Object.keys(freshStrategyMarkets).length > 0
              ? freshStrategyMarkets
              : payload.strategyMarkets,
        });
      }
    } catch (err) {
      setLastSyncError(err instanceof Error ? err.message : 'Unable to refresh market feed');
    } finally {
      setRefreshing(false);
    }
  }, []);

  // Auto-sync on mount if initial payload lacks spacexMarket or live TSLA series
  useEffect(() => {
    if (!livePayload || !livePayload.spacexMarket || !livePayload.teslaMarket?.series?.length) {
      void refreshMarketFeeds(false);
    }
  }, []);

  // Periodic automatic market refresh governed by Super Admin config
  useEffect(() => {
    const sec = Math.max(45, adminConfig.autoRefreshSeconds || 120);
    const id = window.setInterval(() => {
      void refreshMarketFeeds(false);
    }, sec * 1000);
    return () => window.clearInterval(id);
  }, [adminConfig.autoRefreshSeconds, refreshMarketFeeds]);

  const intelligence = livePayload || initialIntelligence;

  const spacexQuote: MarketQuoteBlock = useMemo(() => {
    return intelligence?.spacexMarket?.quote || FALLBACK_SPACEX_QUOTE;
  }, [intelligence]);

  const spacexSeries: MarketSeriesPoint[] = useMemo(() => {
    return intelligence?.spacexMarket?.series || [];
  }, [intelligence]);

  const teslaQuote = intelligence?.teslaMarket?.quote;
  const teslaSeries = intelligence?.teslaMarket?.series || [];

  if (!intelligence || !teslaQuote) {
    return (
      <section className="rounded-2xl border border-[#1E212B] bg-[#050507] p-8 text-center space-y-3">
        <Activity className="h-6 w-6 text-amber-400 mx-auto animate-pulse" />
        <p className="text-sm text-slate-300">
          Initializing ORBITINVEST Live Market Intelligence Centre...
        </p>
      </section>
    );
  }

  const lastUpdateTimestamp =
    teslaQuote.fetchedAt || spacexQuote.fetchedAt || intelligence.syncedAt || null;

  const rates = intelligence.currencyRates || [];
  const availableCodes = rates.length > 0 ? rates.map((r) => r.quote_currency) : ['USD', 'EUR', 'GBP', 'NGN'];
  const numericFx = Number(fxAmount);
  const fxConversion =
    Number.isFinite(numericFx) && numericFx >= 0
      ? convertWithRates(numericFx, fxFrom, fxTo, rates)
      : null;

  const canShowTesla =
    adminConfig.showTeslaChart && cms.isBlockVisible('market.tesla_chart', true);
  const canShowSpacex =
    adminConfig.showSpacexChart && cms.isBlockVisible('market.spacex_chart', true);
  const canShowCombined =
    adminConfig.showCombinedChart && cms.isBlockVisible('market.combined_chart', true);
  const canShowInvestors =
    !compact &&
    !hideInvestorsSection &&
    adminConfig.showInvestorsSection &&
    cms.isBlockVisible('market.investors_directory', true);
  const canShowStrategies =
    !compact &&
    adminConfig.showStrategiesSection &&
    cms.isBlockVisible('market.strategy_charts', true);
  const canShowFilings =
    !compact &&
    adminConfig.showSecFilingsSection &&
    cms.isBlockVisible('market.sec_filings_fx', true);

  const anyModuleEnabled =
    canShowTesla ||
    canShowSpacex ||
    canShowCombined ||
    canShowInvestors ||
    canShowStrategies ||
    canShowFilings;

  if (!anyModuleEnabled) return null;

  const effectiveSection: CentreSectionTab =
    (activeSection === 'tesla' && !canShowTesla) ||
    (activeSection === 'spacex' && !canShowSpacex) ||
    (activeSection === 'combined' && !canShowCombined) ||
    (activeSection === 'investors' && !canShowInvestors) ||
    (activeSection === 'strategies' && !canShowStrategies) ||
    (activeSection === 'filings_fx' && !canShowFilings)
      ? 'all'
      : activeSection;

  const showTesla = canShowTesla && (effectiveSection === 'all' || effectiveSection === 'tesla');
  const showSpacex = canShowSpacex && (effectiveSection === 'all' || effectiveSection === 'spacex');
  const showCombined =
    canShowCombined && (effectiveSection === 'all' || effectiveSection === 'combined');
  const showInvestors =
    canShowInvestors && (effectiveSection === 'all' || effectiveSection === 'investors');
  const showStrategies =
    canShowStrategies && (effectiveSection === 'all' || effectiveSection === 'strategies');
  const showFilings =
    canShowFilings && (effectiveSection === 'all' || effectiveSection === 'filings_fx');

  const rawTabs: Array<{
    id: CentreSectionTab;
    blockId?: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    enabled: boolean;
  }> = [
    { id: 'all', label: compact ? 'All Charts' : 'Full Centre', icon: Layers, enabled: true },
    { id: 'tesla', blockId: 'market.tesla_chart', label: 'Tesla (TSLA)', icon: TrendingUp, enabled: canShowTesla },
    { id: 'spacex', blockId: 'market.spacex_chart', label: 'SpaceX (SPCX)', icon: TrendingUp, enabled: canShowSpacex },
    { id: 'combined', blockId: 'market.combined_chart', label: 'Combined', icon: Activity, enabled: canShowCombined },
    { id: 'investors', blockId: 'market.investors_directory', label: 'Major Investors', icon: Users, enabled: canShowInvestors },
    { id: 'strategies', blockId: 'market.strategy_charts', label: '8 Strategies', icon: PieChart, enabled: canShowStrategies },
    { id: 'filings_fx', blockId: 'market.sec_filings_fx', label: 'SEC Filings & FX', icon: FileText, enabled: canShowFilings },
  ];

  const orderedSubTabs = cms.getOrderedBlocks(
    'market_intelligence_modules',
    rawTabs.slice(1).map((tab) => ({ ...tab, tabId: tab.id, id: tab.blockId || tab.id }))
  );

  const navTabs: Array<{ id: CentreSectionTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'all', label: rawTabs[0].label, icon: Layers },
    ...orderedSubTabs
      .filter((tab) => tab.enabled)
      .map((tab) => ({ id: tab.tabId, label: tab.label, icon: tab.icon })),
  ];

  const intelEyebrow = cms.getText('visitor.intelligence.eyebrow', 'ORBITINVEST Market Intelligence Centre');
  const intelTitle = cms.getText(
    'visitor.intelligence.title',
    'Tesla (NASDAQ: TSLA) & SpaceX (NASDAQ: SPCX) Live Market Terminal'
  );
  const intelSubtitle = cms.getText(
    'visitor.intelligence.subtitle',
    'Full-width institutional market charts for Tesla (TSLA) and SpaceX (NASDAQ: SPCX · Nasdaq-100, IPO June 12, 2026), Class A/B governance, xAI acquisition updates, major shareholders, SEC EDGAR filings, and 8 strategy backtests.'
  );

  return (
    <div className="w-full rounded-2xl border border-[#1D2029] bg-[#050507] text-slate-100 overflow-hidden">
      {/* PREMIUM PURE-BLACK MARKET INTELLIGENCE HEADER */}
      <div className="px-5 sm:px-7 py-5 border-b border-[#191C24] bg-[#08090C] space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            {intelEyebrow.trim() && (
              <div className="flex items-center gap-2.5">
                <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
                <span
                  data-cms-key="visitor.intelligence.eyebrow"
                  className="font-mono text-[11px] uppercase tracking-[0.18em] text-amber-300 font-semibold"
                >
                  {intelEyebrow}
                </span>
              </div>
            )}
            {intelTitle.trim() && (
              <h2
                data-cms-key="visitor.intelligence.title"
                className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight"
              >
                {intelTitle}
              </h2>
            )}
            {intelSubtitle.trim() && (
              <p data-cms-key="visitor.intelligence.subtitle" className="text-xs text-slate-400">
                {intelSubtitle}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {lastUpdateTimestamp && (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-slate-400 px-3 py-1.5 rounded-lg border border-[#1B1E26] bg-[#050608]">
                <Clock className="h-3.5 w-3.5 text-amber-400" />
                Updated {formatDateTime(lastUpdateTimestamp)}
              </span>
            )}

            <button
              type="button"
              onClick={() => void refreshMarketFeeds(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-amber-500/35 bg-[#14120B] text-amber-300 text-xs font-medium hover:bg-amber-500/15 disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              {refreshing ? 'Syncing...' : 'Refresh Feed'}
            </button>
          </div>
        </div>

        {/* Section Navigation Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {navTabs.map((tab) => {
            const Icon = tab.icon;
            const active = effectiveSection === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveSection(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#171A23] text-amber-300 border border-amber-500/40 font-semibold'
                    : 'text-slate-400 hover:text-white border border-transparent hover:bg-[#0F1117]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {lastSyncError && (
          <div className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3.5 py-2">
            Market feed notice: {lastSyncError}. Displaying latest verified cached quotes.
          </div>
        )}
      </div>

      {/* MAIN FULL-WIDTH CONTENT STACK — ordered dynamically by Super Admin drag-and-drop & strictly deduplicated */}
      <div className="p-4 sm:p-6 space-y-6">
        {(() => {
          const ordered = cms.getOrderedBlocks('market_intelligence_modules', [
            {
              id: 'market.tesla_chart',
              render: () =>
                showTesla ? (
                  <SingleAssetMarketChart
                    key="market.tesla_chart"
                    symbol="TSLA"
                    companyName="Tesla, Inc."
                    chartTitle="Tesla Live Stock Chart"
                    chartBadge="TESLA LIVE STOCK CHART · NASDAQ: TSLA"
                    initialQuote={teslaQuote}
                    initialSeries={teslaSeries}
                    defaultRange={adminConfig.defaultRange}
                    defaultChartType={adminConfig.defaultChartType}
                    desktopHeight={adminConfig.desktopChartHeight}
                    showVolumeDefault={adminConfig.showVolume}
                    showSma20Default={adminConfig.showSma20}
                    accentColor="#F8FAFC"
                    investPlan={teslaPlan}
                    onSelectInvest={onSelectInvest}
                  />
                ) : null,
            },
            {
              id: 'market.spacex_chart',
              render: () =>
                showSpacex ? (
                  <SingleAssetMarketChart
                    key="market.spacex_chart"
                    symbol="SPCX"
                    companyName="SpaceX (Space Exploration Technologies Corp.)"
                    chartTitle="SpaceX Live Stock Chart"
                    chartBadge="SPACEX LIVE STOCK CHART · NASDAQ: SPCX (NASDAQ-100)"
                    initialQuote={spacexQuote}
                    initialSeries={spacexSeries}
                    defaultRange={adminConfig.defaultRange}
                    defaultChartType={adminConfig.defaultChartType}
                    desktopHeight={adminConfig.desktopChartHeight}
                    showVolumeDefault={adminConfig.showVolume}
                    showSma20Default={adminConfig.showSma20}
                    accentColor="#E5B94C"
                    investPlan={spacexPlan}
                    onSelectInvest={onSelectInvest}
                  />
                ) : null,
            },
            {
              id: 'market.combined_chart',
              render: () =>
                showCombined ? (
                  <CombinedMarketComparisonChart
                    key="market.combined_chart"
                    chartTitle="Combined Tesla & SpaceX Live Chart"
                    chartBadge="DUAL COMPARISON · TSLA + SPCX"
                    teslaQuote={teslaQuote}
                    teslaSeries={teslaSeries}
                    spacexQuote={spacexQuote}
                    spacexSeries={spacexSeries}
                    defaultRange={adminConfig.defaultRange}
                    desktopHeight={adminConfig.desktopChartHeight}
                    investPlan={combinedPlan}
                    combinedPresets={
                      combinedPresets.length > 0
                        ? combinedPresets
                        : intelligence.combinedPresets || []
                    }
                    onSelectInvest={onSelectInvest}
                  />
                ) : null,
            },
            {
              id: 'market.investors_directory',
              render: () =>
                showInvestors ? (
                  <MajorInvestorsDirectory
                    key="market.investors_directory"
                    investors={Array.isArray(intelligence.majorInvestors) ? intelligence.majorInvestors : []}
                    ownershipHistory={
                      Array.isArray(intelligence.investorOwnershipHistory)
                        ? intelligence.investorOwnershipHistory
                        : []
                    }
                    teslaPriceUsd={teslaQuote.price}
                    spacexPriceUsd={spacexQuote.price}
                    adminConfig={adminConfig}
                  />
                ) : null,
            },
            {
              id: 'market.strategy_charts',
              render: () =>
                showStrategies ? (
                  <StrategyPerformanceCharts
                    key="market.strategy_charts"
                    teslaSeries={teslaSeries}
                    spacexSeries={spacexSeries}
                    strategyMarkets={intelligence.strategyMarkets}
                    adminConfig={adminConfig}
                    plans={plans}
                    customerSubscriptions={customerSubscriptions}
                    customerInvestments={customerInvestments}
                    onSelectStrategyForAction={onSelectStrategyForAction}
                    onSelectInvest={onSelectInvest}
                  />
                ) : null,
            },
            {
              id: 'market.sec_filings_fx',
              render: () =>
                showFilings ? (
                  <section
                    key="market.sec_filings_fx"
                    className="rounded-xl border border-[#1E212B] bg-[#0B0C10] p-5 sm:p-6 space-y-6"
                  >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#191C24] pb-4">
              <div>
                  <h2 className="font-display text-lg font-bold text-white">
                    Official SEC EDGAR Filings, IPO Records &amp; Live FX Desk
                  </h2>
                  <p className="text-xs text-slate-400">
                    Direct regulatory links for Tesla (NASDAQ: TSLA · CIK 0001318605) and SpaceX (NASDAQ: SPCX · Nasdaq-100 · IPO Jun 12, 2026 · CIK 0001181412).
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-emerald-400">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Verified Primary Regulatory Records
                </span>
              </div>

              {/* Listing & IPO Snapshot Cards */}
              {intelligence.ipoInfo && intelligence.ipoInfo.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {intelligence.ipoInfo.map((ipo) => {
                    const link = safeExternalUrl(ipo.filing_url);
                    return (
                      <div
                        key={ipo.id}
                        className="rounded-xl border border-[#1D2029] bg-[#0E1015] p-4 space-y-2.5"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-display text-sm font-bold text-white">
                            {ipo.company_id === 'tesla'
                              ? `Tesla, Inc. — ${ipo.exchange}: ${ipo.symbol}`
                              : `SpaceX — ${ipo.exchange || 'NASDAQ'}: ${ipo.symbol || 'SPCX'}`}
                          </span>
                          <span className="font-mono text-xs text-amber-300 font-semibold">
                            IPO {ipo.ipo_date || '2026-06-12'}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-2 font-mono text-xs tabular-nums">
                          <div>
                            <span className="text-[10px] text-slate-500 block">IPO Price</span>
                            <span className="text-white font-semibold">{ipo.ipo_price_display}</span>
                          </div>
                          <div>
                            <span className="text-[10px] text-slate-500 block">Gross Proceeds</span>
                            <span className="text-white font-semibold">
                              {ipo.gross_proceeds_usd
                                ? ipo.gross_proceeds_usd >= 1e9
                                  ? `$${(ipo.gross_proceeds_usd / 1e9).toFixed(1)}B`
                                  : `$${(ipo.gross_proceeds_usd / 1e6).toFixed(1)}M`
                                : '—'}
                            </span>
                          </div>
                          <div>
                            <span className="text-[10px] text-slate-500 block">Listing &amp; Underwriters</span>
                            <span className="text-slate-300 line-clamp-1">{ipo.underwriters}</span>
                          </div>
                        </div>
                        <p className="text-xs text-slate-400 leading-relaxed">{ipo.notes}</p>
                        {link && (
                          <a
                            href={link}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs text-amber-300 hover:underline font-medium"
                          >
                            {ipo.source_name} <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* SEC Filings + Live FX Split */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <div className="lg:col-span-7 rounded-xl border border-[#1D2029] bg-[#07080B] overflow-hidden">
                  <div className="px-4 py-3 border-b border-[#191C24] flex items-center justify-between">
                    <span className="font-display text-sm font-bold text-white">
                      Recent SEC EDGAR Submissions (TSLA &amp; SPCX)
                    </span>
                    <span className="font-mono text-[11px] text-slate-500">Official sec.gov</span>
                  </div>
                  <div className="divide-y divide-[#151821] max-h-80 overflow-y-auto">
                    {[
                      ...(intelligence.teslaSecFilings?.filings || []).slice(0, 6).map((f) => ({ ...f, ticker: 'TSLA' })),
                      ...(intelligence.spacexSecFilings?.filings || []).slice(0, 6).map((f) => ({ ...f, ticker: 'SPCX' })),
                    ]
                    .sort((a, b) => b.filingDate.localeCompare(a.filingDate))
                    .slice(0, 10)
                    .map((filing) => {
                      const href = safeExternalUrl(filing.url);
                      return (
                        <div
                          key={`${filing.ticker}-${filing.accessionNumber}`}
                          className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs hover:bg-[#0E1016]"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 font-mono">
                              <span
                                className={
                                  filing.ticker === 'TSLA'
                                    ? 'text-white font-semibold'
                                    : 'text-amber-300 font-semibold'
                                }
                              >
                                {filing.ticker}
                              </span>
                              <span className="text-slate-300">{filing.form}</span>
                              <span className="text-slate-500">{filing.filingDate}</span>
                            </div>
                            <p className="text-slate-400 truncate mt-0.5">{filing.description}</p>
                          </div>
                          {href && (
                            <a
                              href={href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-amber-300 hover:underline shrink-0 font-mono text-[11px]"
                            >
                              EDGAR <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                      );
                    })}
                </div>
              </div>

              {/* Compact Verified FX Converter */}
              <div className="lg:col-span-5 rounded-xl border border-[#1D2029] bg-[#07080B] p-4 space-y-3.5">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-2 font-display text-sm font-bold text-white">
                    <ArrowRightLeft className="h-4 w-4 text-amber-400" />
                    Multi-Currency FX Desk
                  </span>
                  <span className="inline-flex items-center gap-1 text-[10px] font-mono text-slate-500">
                    <Globe className="h-3 w-3" />
                    ECB Reference
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="col-span-3">
                    <label className="text-[11px] text-slate-500 block mb-1">Amount</label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={fxAmount}
                      onChange={(e) => setFxAmount(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-[#1F2330] bg-[#050608] font-mono tabular-nums text-white"
                    />
                  </div>
                  <div className="col-span-1">
                    <label className="text-[11px] text-slate-500 block mb-1">From</label>
                    <select
                      value={fxFrom}
                      onChange={(e) => setFxFrom(e.target.value)}
                      className="w-full px-2.5 py-2 rounded-lg border border-[#1F2330] bg-[#050608] font-mono text-white"
                    >
                      {availableCodes.map((c) => (
                        <option key={`f-${c}`} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-span-2">
                    <label className="text-[11px] text-slate-500 block mb-1">To</label>
                    <select
                      value={fxTo}
                      onChange={(e) => setFxTo(e.target.value)}
                      className="w-full px-2.5 py-2 rounded-lg border border-[#1F2330] bg-[#050608] font-mono text-white"
                    >
                      {availableCodes.map((c) => (
                        <option key={`t-${c}`} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="rounded-lg border border-amber-500/30 bg-[#050608] p-3.5 font-mono tabular-nums">
                  <span className="text-[10px] uppercase text-slate-500 block">Converted Value</span>
                  {fxConversion ? (
                    <>
                      <span className="text-xl font-bold text-amber-300 block mt-0.5">
                        {formatMoneyWithCurrency(fxConversion.convertedAmount, fxTo)}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        1 {fxFrom} = {fxConversion.effectiveRate.toFixed(5)} {fxTo}
                      </span>
                    </>
                  ) : (
                    <span className="text-xs text-slate-400">
                      FX reference rates synchronizing...
                    </span>
                  )}
                </div>
              </div>
            </div>
          </section>
                ) : null,
            },
          ]);
          const seenIds = new Set<string>();
          return ordered
            .filter((mod) => {
              if (seenIds.has(mod.id)) return false;
              seenIds.add(mod.id);
              return true;
            })
            .map((mod) => mod.render());
        })()}
      </div>
    </div>
  );
}
