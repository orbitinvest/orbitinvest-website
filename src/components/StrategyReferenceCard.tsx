import React, { useMemo, useState } from 'react';
import { ArrowRight, RefreshCw, ShieldAlert } from 'lucide-react';
import { InvestmentPlan, StrategyMarketFeedRecord } from '../types';
import { formatCurrency } from '../lib/api';
import { getLocalizedPlanCopy, useI18n } from '../lib/i18n';
import type { StrategyCode } from '../lib/strategyBacktest';

export interface StrategyBenchmarkClientMeta {
  strategyCode: StrategyCode;
  strategyNumber: number;
  symbol: string;
  exchange: string;
  benchmarkName: string;
  rationale: string;
  visualStyle: 'ink' | 'gold';
}

/**
 * Client-safe metadata mirroring server/strategyMarketData.ts.
 * Ensures every one of the 8 strategies maps to its own distinct public exchange ETF
 * (never TSLA, never SPCX, never Combined TSLA+SPCX) and renders the exact visual
 * palette from the approved reference screenshots ('ink' or 'gold').
 */
export const STRATEGY_BENCHMARK_META: Record<StrategyCode, StrategyBenchmarkClientMeta> = {
  STRAT_RECURRING: {
    strategyCode: 'STRAT_RECURRING',
    strategyNumber: 1,
    symbol: 'SPY',
    exchange: 'NYSE Arca',
    benchmarkName: 'SPDR S&P 500 ETF Trust',
    rationale: 'Broad-market S&P 500 benchmark for disciplined scheduled recurring contributions.',
    visualStyle: 'ink',
  },
  STRAT_DCA: {
    strategyCode: 'STRAT_DCA',
    strategyNumber: 2,
    symbol: 'QQQ',
    exchange: 'NASDAQ',
    benchmarkName: 'Invesco QQQ Trust (Nasdaq-100)',
    rationale: 'Growth index benchmark suited to volatility-smoothing dollar-cost averaging.',
    visualStyle: 'gold',
  },
  STRAT_BUY_HOLD: {
    strategyCode: 'STRAT_BUY_HOLD',
    strategyNumber: 3,
    symbol: 'VTI',
    exchange: 'NYSE Arca',
    benchmarkName: 'Vanguard Total Stock Market ETF',
    rationale: 'Broad U.S. total-market benchmark designed for long-horizon compounding.',
    visualStyle: 'ink',
  },
  STRAT_LUMP_SUM: {
    strategyCode: 'STRAT_LUMP_SUM',
    strategyNumber: 4,
    symbol: 'VUG',
    exchange: 'NYSE Arca',
    benchmarkName: 'Vanguard Growth ETF',
    rationale: 'Large-cap structural growth benchmark for immediate full-capital deployment.',
    visualStyle: 'gold',
  },
  STRAT_MILESTONE: {
    strategyCode: 'STRAT_MILESTONE',
    strategyNumber: 5,
    symbol: 'ITA',
    exchange: 'Cboe BZX',
    benchmarkName: 'iShares U.S. Aerospace & Defense ETF',
    rationale: 'Aerospace & defense sector benchmark aligned with milestone-based capital tranches.',
    visualStyle: 'gold',
  },
  STRAT_PERCENTAGE: {
    strategyCode: 'STRAT_PERCENTAGE',
    strategyNumber: 6,
    symbol: 'AOR',
    exchange: 'NYSE Arca',
    benchmarkName: 'iShares Core 60/40 Balanced Allocation ETF',
    rationale: 'Fixed-weight balanced allocation benchmark maintaining disciplined percentage bands.',
    visualStyle: 'ink',
  },
  STRAT_REBALANCING: {
    strategyCode: 'STRAT_REBALANCING',
    strategyNumber: 7,
    symbol: 'RSP',
    exchange: 'NYSE Arca',
    benchmarkName: 'Invesco S&P 500 Equal Weight ETF',
    rationale: 'Systematic equal-weight rebalancing benchmark trimming winners into underweight sleeves.',
    visualStyle: 'gold',
  },
  STRAT_DIVERSIFICATION: {
    strategyCode: 'STRAT_DIVERSIFICATION',
    strategyNumber: 8,
    symbol: 'VT',
    exchange: 'NYSE Arca',
    benchmarkName: 'Vanguard Total World Stock ETF',
    rationale: 'Global multi-region, cross-sector equity benchmark for worldwide diversification.',
    visualStyle: 'ink',
  },
};

export interface StrategyFeeSummary {
  amountUsd: number;
  feePercent: number;
  feeCents: number;
  feeUsd: number;
  netAllocatedCents: number;
  netAllocatedUsd: number;
  isValid: boolean;
  errorMessage: string | null;
}

/**
 * Pure integer-cent fee and min/max limit validation helper shared by UI & tests.
 */
export function calculateStrategyFeeSummary(
  amountUsd: number,
  plan: Pick<InvestmentPlan, 'min_amount' | 'max_amount' | 'fee_percent'>
): StrategyFeeSummary {
  const safeFeePercent = Number.isFinite(plan.fee_percent) && plan.fee_percent >= 0 ? plan.fee_percent : 0;
  if (!Number.isFinite(amountUsd) || amountUsd <= 0) {
    return {
      amountUsd: 0,
      feePercent: safeFeePercent,
      feeCents: 0,
      feeUsd: 0,
      netAllocatedCents: 0,
      netAllocatedUsd: 0,
      isValid: false,
      errorMessage: `Enter an amount between ${formatCurrency(plan.min_amount)} and ${formatCurrency(plan.max_amount)}.`,
    };
  }

  const grossCents = Math.round(amountUsd * 100);
  const feeBps = Math.round(safeFeePercent * 100);
  const feeCents = Math.round((grossCents * feeBps) / 10000);
  const netAllocatedCents = Math.max(0, grossCents - feeCents);

  if (amountUsd < plan.min_amount) {
    return {
      amountUsd,
      feePercent: safeFeePercent,
      feeCents,
      feeUsd: feeCents / 100,
      netAllocatedCents,
      netAllocatedUsd: netAllocatedCents / 100,
      isValid: false,
      errorMessage: `Minimum investment for this strategy is ${formatCurrency(plan.min_amount)}.`,
    };
  }

  if (amountUsd > plan.max_amount) {
    return {
      amountUsd,
      feePercent: safeFeePercent,
      feeCents,
      feeUsd: feeCents / 100,
      netAllocatedCents,
      netAllocatedUsd: netAllocatedCents / 100,
      isValid: false,
      errorMessage: `Maximum investment for this strategy is ${formatCurrency(plan.max_amount)}.`,
    };
  }

  return {
    amountUsd,
    feePercent: safeFeePercent,
    feeCents,
    feeUsd: feeCents / 100,
    netAllocatedCents,
    netAllocatedUsd: netAllocatedCents / 100,
    isValid: true,
    errorMessage: null,
  };
}

/**
 * Generates a smooth monotone-like cubic Bezier SVG path matching the exact
 * rounded wave geometry in the reference screenshots.
 */
function buildSmoothCurvePath(coords: Array<{ x: number; y: number }>): string {
  if (coords.length === 0) return '';
  if (coords.length === 1) return `M${coords[0].x.toFixed(1)},${coords[0].y.toFixed(1)}`;
  if (coords.length === 2) {
    return `M${coords[0].x.toFixed(1)},${coords[0].y.toFixed(1)} L${coords[1].x.toFixed(1)},${coords[1].y.toFixed(1)}`;
  }

  let d = `M${coords[0].x.toFixed(1)},${coords[0].y.toFixed(1)}`;
  const tension = 0.22;

  for (let i = 0; i < coords.length - 1; i++) {
    const p0 = coords[Math.max(0, i - 1)];
    const p1 = coords[i];
    const p2 = coords[i + 1];
    const p3 = coords[Math.min(coords.length - 1, i + 2)];

    const cp1x = p1.x + (p2.x - p0.x) * tension;
    const cp1y = p1.y + (p2.y - p0.y) * tension;
    const cp2x = p2.x - (p3.x - p1.x) * tension;
    const cp2y = p2.y - (p3.y - p1.y) * tension;

    d += ` C${cp1x.toFixed(1)},${cp1y.toFixed(1)} ${cp2x.toFixed(1)},${cp2y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
  }
  return d;
}

interface StrategyReferenceChartProps {
  strategyCode: string;
  symbol: string;
  exchange: string;
  visualStyle: 'ink' | 'gold';
  feed?: StrategyMarketFeedRecord | null;
  loading?: boolean;
}

export function StrategyReferenceChart({
  strategyCode,
  symbol,
  exchange,
  visualStyle,
  feed,
  loading = false,
}: StrategyReferenceChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const series = useMemo(() => {
    const raw = Array.isArray(feed?.series) ? feed!.series : [];
    // Downsample cleanly to ~48 bars for crisp smooth reference geometry while preserving endpoints
    if (raw.length <= 54) return raw;
    const step = (raw.length - 1) / 47;
    const sampled: typeof raw = [];
    for (let i = 0; i < 48; i++) {
      const idx = i === 47 ? raw.length - 1 : Math.round(i * step);
      const pt = raw[idx];
      if (pt) sampled.push(pt);
    }
    return sampled;
  }, [feed]);

  const strokeColor = visualStyle === 'gold' ? '#B8922E' : '#0F172A';
  const gradientColor = visualStyle === 'gold' ? '#C29B38' : '#0F172A';
  const gradientTopOpacity = visualStyle === 'gold' ? 0.22 : 0.15;
  const gradId = `orbit-strat-ref-grad-${strategyCode}`;

  if (series.length < 2) {
    return (
      <div
        data-testid={`strategy-chart-box-${strategyCode}`}
        className="w-full h-[210px] rounded-xl bg-[#FAFBFC] border border-slate-100 flex flex-col items-center justify-center gap-2 px-4 text-center"
      >
        {loading || feed?.status === 'syncing' ? (
          <>
            <RefreshCw className="h-4 w-4 text-slate-400 animate-spin" />
            <p className="text-xs font-medium text-slate-500">
              Syncing live {symbol} ({exchange}) exchange feed...
            </p>
          </>
        ) : (
          <p className="text-xs font-medium text-slate-500">
            Live {symbol} ({exchange}) market feed temporarily unavailable.
          </p>
        )}
      </div>
    );
  }

  const viewW = 640;
  const viewH = 210;
  const padL = 22;
  const padR = 22;
  const padT = 22;
  const padB = 22;
  const plotW = viewW - padL - padR;
  const plotH = viewH - padT - padB;

  const closes = series.map((p) => p.close);
  const rawMin = Math.min(...closes);
  const rawMax = Math.max(...closes);
  const pad = Math.max((rawMax - rawMin) * 0.12, rawMax * 0.008, 0.5);
  const minV = rawMin - pad;
  const maxV = rawMax + pad;
  const span = maxV - minV || 1;

  const coords = series.map((pt, i) => ({
    x: padL + (i / Math.max(1, series.length - 1)) * plotW,
    y: padT + plotH - ((pt.close - minV) / span) * plotH,
  }));

  const linePath = buildSmoothCurvePath(coords);
  const areaPath = `${linePath} L${coords[coords.length - 1].x.toFixed(1)},${(padT + plotH).toFixed(1)} L${coords[0].x.toFixed(1)},${(padT + plotH).toFixed(1)} Z`;

  const activeIdx =
    hoverIdx !== null && hoverIdx >= 0 && hoverIdx < series.length
      ? hoverIdx
      : series.length - 1;
  const activePoint = series[activeIdx];
  const activeCoord = coords[activeIdx];
  const activeXPct = (activeCoord.x / viewW) * 100;
  const activeYPct = (activeCoord.y / viewH) * 100;
  const flipTooltipLeft = activeXPct > 52;

  const updatePointerIndex = (clientX: number, rect: DOMRect) => {
    if (rect.width <= 0) return;
    const relX = ((clientX - rect.left) / rect.width) * viewW;
    const clamped = Math.max(padL, Math.min(padL + plotW, relX));
    const idx = Math.round(((clamped - padL) / plotW) * (series.length - 1));
    setHoverIdx(Math.max(0, Math.min(series.length - 1, idx)));
  };

  return (
    <div
      data-testid={`strategy-chart-box-${strategyCode}`}
      data-chart-symbol={symbol}
      data-chart-style={visualStyle}
      className="relative w-full h-[210px] rounded-xl bg-[#FAFBFC] border border-slate-100 overflow-hidden select-none"
    >
      <svg
        viewBox={`0 0 ${viewW} ${viewH}`}
        preserveAspectRatio="none"
        className="w-full h-full block cursor-crosshair touch-none"
        role="img"
        aria-label={`Live ${symbol} chart for ${strategyCode}`}
        onMouseMove={(e) => updatePointerIndex(e.clientX, e.currentTarget.getBoundingClientRect())}
        onTouchMove={(e) => {
          if (e.touches[0]) {
            updatePointerIndex(e.touches[0].clientX, e.currentTarget.getBoundingClientRect());
          }
        }}
        onMouseLeave={() => setHoverIdx(null)}
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={gradientColor} stopOpacity={gradientTopOpacity} />
            <stop offset="100%" stopColor={gradientColor} stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* Soft Vertical Area Gradient Fill */}
        <path d={areaPath} fill={`url(#${gradId})`} />

        {/* Subtle Vertical Crosshair Hairline (Exact Reference Style) */}
        <line
          x1={activeCoord.x}
          y1={padT - 8}
          x2={activeCoord.x}
          y2={padT + plotH + 8}
          stroke="#CBD5E1"
          strokeWidth="1.2"
        />

        {/* Smooth Reference Curve Line */}
        <path
          d={linePath}
          fill="none"
          stroke={strokeColor}
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Active Data Point Marker with Clean White Halo */}
        <circle
          cx={activeCoord.x}
          cy={activeCoord.y}
          r="4.5"
          fill={strokeColor}
          stroke="#FFFFFF"
          strokeWidth="2.4"
        />
      </svg>

      {/* Pure White Floating Reference Tooltip Card */}
      <div
        data-testid={`strategy-tooltip-${strategyCode}`}
        style={{
          left: flipTooltipLeft
            ? `max(12px, calc(${activeXPct.toFixed(1)}% - 178px))`
            : `min(calc(100% - 178px), calc(${activeXPct.toFixed(1)}% + 14px))`,
          top: `clamp(14px, calc(${activeYPct.toFixed(1)}% - 34px), 118px)`,
        }}
        className="pointer-events-none absolute z-10 min-w-[160px] rounded-xl bg-white border border-slate-100 shadow-[0_8px_24px_rgba(15,23,42,0.12)] px-4 py-2.5"
      >
        <div className="text-xs font-medium text-[#334155] leading-snug">
          {activePoint.date}
        </div>
        <div className="mt-0.5 text-sm font-semibold font-mono tabular-nums text-[#0F172A]">
          {symbol} : ${activePoint.close.toFixed(2)}
        </div>
      </div>
    </div>
  );
}

export interface StrategyReferenceCardProps {
  plan: InvestmentPlan;
  feed?: StrategyMarketFeedRecord | null;
  loadingFeed?: boolean;
  titleOverride?: string;
  descriptionOverride?: string;
  actualAllocation?: { allocatedUsd: number; realizedPnlUsd: number; count: number } | null;
  onSelectInvest?: (planCode: string, amount: number) => void;
}

export function StrategyReferenceCard({
  plan,
  feed,
  loadingFeed = false,
  titleOverride,
  descriptionOverride,
  actualAllocation,
  onSelectInvest,
}: StrategyReferenceCardProps) {
  const { language, t } = useI18n();
  const copy = getLocalizedPlanCopy(plan, language);

  const meta =
    STRATEGY_BENCHMARK_META[plan.code as StrategyCode] || {
      strategyCode: plan.code as StrategyCode,
      strategyNumber: plan.sort_order || 1,
      symbol: feed?.symbol || 'SPY',
      exchange: feed?.exchange || 'NYSE Arca',
      benchmarkName: feed?.benchmarkName || 'Market Benchmark ETF',
      rationale: feed?.rationale || '',
      visualStyle: 'ink' as const,
    };

  const symbol = feed?.symbol || meta.symbol;
  const exchange = feed?.exchange || meta.exchange;
  const benchmarkName = feed?.benchmarkName || meta.benchmarkName;
  const visualStyle = feed?.visualStyle || meta.visualStyle;

  const [amountInput, setAmountInput] = useState<string>(String(plan.min_amount));
  const [submitError, setSubmitError] = useState<string>('');

  const parsedAmount = Number(amountInput);
  const feeSummary = useMemo(
    () => calculateStrategyFeeSummary(parsedAmount, plan),
    [parsedAmount, plan]
  );

  const displayName = titleOverride?.trim() || copy.name || plan.name;
  const displayDescription = descriptionOverride?.trim() || copy.description || plan.description;
  const horizonLabel = `${plan.duration_days} days`;

  const handleInvestClick = () => {
    if (!feeSummary.isValid) {
      setSubmitError(feeSummary.errorMessage || 'Invalid investment amount.');
      return;
    }
    setSubmitError('');
    if (onSelectInvest) {
      onSelectInvest(plan.code, feeSummary.amountUsd);
    }
  };

  const pctChange = feed?.percentChange ?? null;
  const isPositive = pctChange !== null ? pctChange >= 0 : true;

  return (
    <article
      data-testid={`strategy-card-${plan.code}`}
      data-strategy-symbol={symbol}
      className="rounded-2xl bg-white border border-slate-200/90 shadow-[0_6px_28px_rgba(15,23,42,0.06)] p-5 sm:p-6 flex flex-col justify-between gap-5 text-[#0F172A]"
    >
      {/* Top Header: Strategy Number, Title, Live Quote Summary & Preserved Description */}
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-slate-100 border border-slate-200 font-mono text-[11px] font-bold text-[#0F172A] shrink-0">
                {String(meta.strategyNumber).padStart(2, '0')}
              </span>
              <h3 className="font-display text-base sm:text-lg font-bold text-[#0F172A] tracking-tight">
                {displayName}
              </h3>
            </div>
            <p className="text-xs font-medium text-slate-500">
              {copy.subtitle}
            </p>
          </div>

          <div className="text-end font-mono tabular-nums shrink-0">
            <span className="block text-[11px] font-semibold text-slate-500">
              {symbol}
            </span>
            {feed?.price !== null && feed?.price !== undefined ? (
              <div className="flex items-baseline justify-end gap-1.5">
                <span className="text-sm sm:text-base font-bold text-[#0F172A]">
                  ${feed.price.toFixed(2)}
                </span>
                {pctChange !== null && (
                  <span
                    className={`text-[11px] font-semibold ${
                      isPositive ? 'text-emerald-600' : 'text-rose-600'
                    }`}
                  >
                    {isPositive ? '+' : ''}
                    {pctChange.toFixed(2)}%
                  </span>
                )}
              </div>
            ) : (
              <span className="text-xs text-slate-400">Live feed</span>
            )}
          </div>
        </div>

        <p className="text-xs sm:text-[13px] text-slate-600 leading-relaxed">
          {displayDescription}
        </p>

        {/* Dedicated Live Strategy Chart — Exact White-Card Reference Design */}
        <StrategyReferenceChart
          strategyCode={plan.code}
          symbol={symbol}
          exchange={exchange}
          visualStyle={visualStyle}
          feed={feed}
          loading={loadingFeed}
        />

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <span>
            Live Benchmark: <strong className="font-semibold text-slate-700">{symbol}</strong> · {benchmarkName} ({exchange})
          </span>
          <span className="font-mono text-[10px] text-slate-400">
            {plan.code}
          </span>
        </div>
      </div>

      {/* Exact Reference 2×2 Metric Grid (Minimum / Maximum / Horizon / Investment Fee) */}
      <div className="grid grid-cols-2 gap-x-6 gap-y-4 pt-4 border-t border-slate-100">
        <div>
          <span className="block text-xs font-medium text-[#64748B]">
            Minimum
          </span>
          <span
            data-testid={`strategy-min-${plan.code}`}
            className="mt-1 block font-mono tabular-nums text-base sm:text-lg font-bold text-[#0F172A]"
          >
            {formatCurrency(plan.min_amount)}
          </span>
        </div>

        <div>
          <span className="block text-xs font-medium text-[#64748B]">
            Maximum
          </span>
          <span
            data-testid={`strategy-max-${plan.code}`}
            className="mt-1 block font-mono tabular-nums text-base sm:text-lg font-bold text-[#0F172A]"
          >
            {formatCurrency(plan.max_amount)}
          </span>
        </div>

        <div>
          <span className="block text-xs font-medium text-[#64748B]">
            Horizon
          </span>
          <span className="mt-1 block font-mono tabular-nums text-base sm:text-lg font-bold text-[#0F172A]">
            {horizonLabel}
          </span>
        </div>

        <div>
          <span className="block text-xs font-medium text-[#64748B]">
            Investment Fee
          </span>
          <span
            data-testid={`strategy-fee-${plan.code}`}
            className="mt-1 block font-mono tabular-nums text-base sm:text-lg font-bold text-[#0F172A]"
          >
            {plan.fee_percent.toFixed(2)}%
          </span>
        </div>
      </div>

      {/* Actual Customer Account Allocation (when present in Firestore ledger) */}
      {actualAllocation && actualAllocation.allocatedUsd > 0 && (
        <div className="flex items-center justify-between gap-2 rounded-lg bg-emerald-50 border border-emerald-200/80 px-3 py-2 text-xs font-mono tabular-nums">
          <span className="font-semibold text-emerald-800">
            Your Active Allocation
          </span>
          <span className="font-bold text-emerald-950">
            {formatCurrency(actualAllocation.allocatedUsd)} (
            {actualAllocation.realizedPnlUsd >= 0 ? '+' : ''}
            {formatCurrency(actualAllocation.realizedPnlUsd)})
          </span>
        </div>
      )}

      {/* Amount Input, Real-Time Fee Calculation & Prominent INVEST NOW CTA */}
      <div className="space-y-3 pt-4 border-t border-slate-100">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <label
              htmlFor={`strategy-amount-${plan.code}`}
              className="font-semibold text-slate-700"
            >
              Investment Amount (USD)
            </label>
            <span className="font-mono tabular-nums text-[11px] text-slate-500">
              {formatCurrency(plan.min_amount)} – {formatCurrency(plan.max_amount)}
            </span>
          </div>

          <div className="relative">
            <span className="absolute start-3.5 top-1/2 -translate-y-1/2 font-mono text-sm font-semibold text-slate-400">
              $
            </span>
            <input
              id={`strategy-amount-${plan.code}`}
              data-testid={`strategy-amount-input-${plan.code}`}
              type="number"
              min={plan.min_amount}
              max={plan.max_amount}
              step="50"
              value={amountInput}
              onChange={(e) => {
                setAmountInput(e.target.value);
                setSubmitError('');
              }}
              className="w-full min-h-[44px] ps-8 pe-4 py-2.5 rounded-xl border border-slate-200 bg-[#F8FAFC] font-mono tabular-nums text-sm font-semibold text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0F172A]/20 focus:border-[#0F172A]"
            />
          </div>

          {/* Live Calculated Investment Fee & Net Capital Breakdown */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-600 pt-0.5">
            <span>
              Investment Fee ({plan.fee_percent.toFixed(2)}%):{' '}
              <strong className="text-[#0F172A]">{formatCurrency(feeSummary.feeUsd)}</strong>
            </span>
            <span>
              Net Invested:{' '}
              <strong className="text-[#0F172A]">{formatCurrency(feeSummary.netAllocatedUsd)}</strong>
            </span>
          </div>

          {(submitError || (!feeSummary.isValid && amountInput.trim() !== '')) && (
            <p role="alert" className="text-xs font-medium text-rose-600">
              {submitError || feeSummary.errorMessage}
            </p>
          )}
        </div>

        <button
          type="button"
          data-testid={`strategy-invest-btn-${plan.code}`}
          onClick={handleInvestClick}
          className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] active:bg-[#020617] text-white text-xs sm:text-sm font-bold tracking-wide uppercase px-5 py-3 shadow-sm transition-colors cursor-pointer"
        >
          <span>{t('investNow') || 'INVEST NOW'}</span>
          <ArrowRight className="h-4 w-4" />
        </button>

        <p className="text-[11px] text-slate-500 flex items-start gap-1.5 leading-relaxed">
          <ShieldAlert className="h-3.5 w-3.5 text-slate-400 shrink-0 mt-0.5" />
          <span>
            {copy.risk_disclosure ||
              'Live market benchmark feed shown for reference. Investments remain subject to verification and market risk.'}
          </span>
        </p>
      </div>
    </article>
  );
}
