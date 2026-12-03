import React, { useMemo, useState } from 'react';
import {
  Activity,
  Briefcase,
  ChevronRight,
  Info,
  Maximize2,
  PieChart,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  InvestmentPlan,
  InvestmentRecord,
  MarketIntelligenceAdminConfig,
  MarketSeriesPoint,
  StrategySubscriptionRecord,
} from '../types';
import {
  simulateAllEightStrategies,
  StrategyBacktestResult,
  StrategyCode,
} from '../lib/strategyBacktest';
import { formatCurrency } from '../lib/api';
import { DEFAULT_PLANS } from '../lib/firestoreBootstrap';
import { ChartDirectInvestBox } from './ChartDirectInvestBox';

const CAPITAL_PRESETS = [5000, 10000, 25000, 50000, 100000];
const HORIZON_OPTIONS: Array<{ id: '3M' | '6M' | '1Y' | 'ALL'; label: string; points?: number }> = [
  { id: '3M', label: '3M', points: 65 },
  { id: '6M', label: '6M', points: 126 },
  { id: '1Y', label: '1Y', points: 252 },
  { id: 'ALL', label: 'ALL', points: undefined },
];

function StrategyCurveSvg({
  result,
  height = 240,
  interactive = true,
}: {
  result: StrategyBacktestResult;
  height?: number;
  interactive?: boolean;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const pts = result.series;
  if (pts.length < 2) {
    return (
      <div
        style={{ height: `${height}px` }}
        className="w-full rounded-lg bg-[#050608] border border-[#191C24] flex items-center justify-center text-xs text-slate-500"
      >
        Calculating strategy simulation...
      </div>
    );
  }

  const viewW = 760;
  const viewH = height;
  const padL = 12;
  const padR = 66;
  const padT = 16;
  const padB = 26;
  const plotW = viewW - padL - padR;
  const plotH = viewH - padT - padB;

  const allVals = pts.flatMap((p) => [p.portfolioValue, p.investedCapital, p.benchmarkValue]);
  const minV = Math.min(...allVals) * 0.97;
  const maxV = Math.max(...allVals) * 1.03;
  const span = maxV - minV || 1;

  const xAt = (i: number) => padL + (i / Math.max(1, pts.length - 1)) * plotW;
  const yAt = (v: number) => padT + plotH - ((v - minV) / span) * plotH;

  const portPath = pts
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(p.portfolioValue).toFixed(1)}`)
    .join(' ');
  const areaPath = `${portPath} L${xAt(pts.length - 1).toFixed(1)},${(padT + plotH).toFixed(1)} L${xAt(0).toFixed(1)},${(padT + plotH).toFixed(1)} Z`;
  const investedPath = pts
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(p.investedCapital).toFixed(1)}`)
    .join(' ');
  const benchPath = pts
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yAt(p.benchmarkValue).toFixed(1)}`)
    .join(' ');

  const activeIdx = hoverIdx !== null && pts[hoverIdx] ? hoverIdx : pts.length - 1;
  const active = pts[activeIdx];
  const gradId = `strat-grad-${result.definition.code}-${height}`;

  const yTicks = [0, 0.5, 1].map((r) => ({
    y: padT + r * plotH,
    val: maxV - r * span,
  }));

  const handleMove = (clientX: number, rect: DOMRect) => {
    if (!interactive) return;
    const relX = ((clientX - rect.left) / rect.width) * viewW;
    const clamped = Math.max(padL, Math.min(padL + plotW, relX));
    const idx = Math.round(((clamped - padL) / plotW) * (pts.length - 1));
    setHoverIdx(Math.max(0, Math.min(pts.length - 1, idx)));
  };

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-400">
        <span className="text-slate-300">{active.date}</span>
        <div className="flex items-center gap-3">
          <span>
            Value <strong className="text-white">{formatCurrency(active.portfolioValue)}</strong>
          </span>
          <span>
            Invested <strong className="text-slate-300">{formatCurrency(active.investedCapital)}</strong>
          </span>
          <span className={active.returnPct >= 0 ? 'text-emerald-400' : 'text-red-400'}>
            {active.returnPct >= 0 ? '+' : ''}
            {active.returnPct.toFixed(1)}%
          </span>
        </div>
      </div>

      <div className="w-full rounded-lg bg-[#050608] border border-[#191C24] overflow-hidden">
        <svg
          viewBox={`0 0 ${viewW} ${viewH}`}
          style={{ height: `${height}px` }}
          className="w-full block cursor-crosshair select-none"
          onMouseMove={(e) => handleMove(e.clientX, e.currentTarget.getBoundingClientRect())}
          onMouseLeave={() => setHoverIdx(null)}
        >
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#F8FAFC" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#F8FAFC" stopOpacity="0" />
            </linearGradient>
          </defs>

          {yTicks.map((t, i) => (
            <g key={`sy-${i}`}>
              <line x1={padL} y1={t.y} x2={padL + plotW} y2={t.y} stroke="#161922" strokeWidth="1" />
              <text
                x={padL + plotW + 6}
                y={t.y + 4}
                fill="#64748B"
                fontSize="10.5"
                fontFamily="ui-monospace, monospace"
              >
                ${Math.round(t.val).toLocaleString('en-US')}
              </text>
            </g>
          ))}

          {/* Benchmark Reference Line */}
          <path
            d={benchPath}
            fill="none"
            stroke="#D4AF37"
            strokeWidth="1.2"
            strokeOpacity="0.55"
            strokeDasharray="4 3"
          />

          {/* Capital Invested Baseline */}
          <path
            d={investedPath}
            fill="none"
            stroke="#64748B"
            strokeWidth="1.2"
            strokeOpacity="0.7"
            strokeDasharray="2 3"
          />

          {/* Strategy Portfolio Value Curve */}
          <path d={areaPath} fill={`url(#${gradId})`} />
          <path
            d={portPath}
            fill="none"
            stroke="#F8FAFC"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {interactive && (
            <>
              <line
                x1={xAt(activeIdx)}
                y1={padT}
                x2={xAt(activeIdx)}
                y2={padT + plotH}
                stroke="#D4AF37"
                strokeOpacity="0.4"
                strokeDasharray="3 3"
              />
              <circle
                cx={xAt(activeIdx)}
                cy={yAt(active.portfolioValue)}
                r="3.8"
                fill="#F8FAFC"
                stroke="#D4AF37"
                strokeWidth="1.8"
              />
            </>
          )}

          {/* Start & End dates */}
          <text
            x={padL}
            y={viewH - 7}
            fill="#64748B"
            fontSize="10"
            fontFamily="ui-monospace, monospace"
          >
            {pts[0].date}
          </text>
          <text
            x={padL + plotW}
            y={viewH - 7}
            textAnchor="end"
            fill="#64748B"
            fontSize="10"
            fontFamily="ui-monospace, monospace"
          >
            {pts[pts.length - 1].date}
          </text>
        </svg>
      </div>
    </div>
  );
}

export function StrategyPerformanceCharts({
  teslaSeries,
  spacexSeries,
  adminConfig,
  plans = [],
  customerSubscriptions = [],
  customerInvestments = [],
  onSelectStrategyForAction,
  onSelectInvest,
}: {
  teslaSeries: MarketSeriesPoint[];
  spacexSeries: MarketSeriesPoint[];
  adminConfig?: MarketIntelligenceAdminConfig;
  plans?: InvestmentPlan[];
  customerSubscriptions?: StrategySubscriptionRecord[];
  customerInvestments?: InvestmentRecord[];
  onSelectStrategyForAction?: (strategyCode: StrategyCode) => void;
  onSelectInvest?: (planCode: string, amount: number) => void;
}) {
  const planByCode = useMemo(() => {
    const map = new Map<string, InvestmentPlan>();
    for (const p of DEFAULT_PLANS) {
      map.set(p.code, p);
    }
    for (const p of plans) {
      map.set(p.code, p);
    }
    return map;
  }, [plans]);

  const handleDirectInvest = useMemo(() => {
    if (onSelectInvest) return onSelectInvest;
    if (onSelectStrategyForAction) {
      return (planCode: string) => onSelectStrategyForAction(planCode as StrategyCode);
    }
    return undefined;
  }, [onSelectInvest, onSelectStrategyForAction]);
  const defaultCap = adminConfig?.defaultSimulationCapital || 25000;
  const [capitalUsd, setCapitalUsd] = useState<number>(defaultCap);
  const [horizon, setHorizon] = useState<'3M' | '6M' | '1Y' | 'ALL'>('1Y');
  const [expandedCode, setExpandedCode] = useState<StrategyCode | null>(null);

  const horizonSpec = HORIZON_OPTIONS.find((h) => h.id === horizon) || HORIZON_OPTIONS[2];

  const results = useMemo(() => {
    const raw = simulateAllEightStrategies(
      teslaSeries,
      spacexSeries,
      capitalUsd,
      horizonSpec.points
    );
    const overrides = adminConfig?.strategyOverrides || {};
    return raw
      .filter((r) => overrides[r.definition.code]?.enabled !== false)
      .map((r) => {
        const ov = overrides[r.definition.code];
        if (!ov) return r;
        return {
          ...r,
          definition: {
            ...r.definition,
            name: ov.title?.trim() || r.definition.name,
            description: ov.description?.trim() || r.definition.description,
          },
        };
      });
  }, [teslaSeries, spacexSeries, capitalUsd, horizonSpec.points, adminConfig]);

  const expandedStrategy = useMemo(
    () => results.find((r) => r.definition.code === expandedCode) || null,
    [results, expandedCode]
  );

  // Separate actual customer performance map by plan_code
  const actualByCode = useMemo(() => {
    const map = new Map<string, { allocatedUsd: number; realizedPnlUsd: number; count: number }>();
    for (const sub of customerSubscriptions) {
      const cur = map.get(sub.plan_code) || { allocatedUsd: 0, realizedPnlUsd: 0, count: 0 };
      cur.allocatedUsd += sub.net_allocated_usd || sub.allocated_usd || 0;
      cur.realizedPnlUsd += sub.realized_pnl_usd || 0;
      cur.count += 1;
      map.set(sub.plan_code, cur);
    }
    for (const inv of customerInvestments) {
      if (inv.category_group === 'strategy' || inv.plan_code.startsWith('STRAT_')) {
        const cur = map.get(inv.plan_code) || { allocatedUsd: 0, realizedPnlUsd: 0, count: 0 };
        cur.allocatedUsd += inv.principal_amount || 0;
        cur.realizedPnlUsd += inv.accrued_profit || 0;
        cur.count += 1;
        map.set(inv.plan_code, cur);
      }
    }
    return map;
  }, [customerSubscriptions, customerInvestments]);

  const totalActualAllocated = Array.from(actualByCode.values()).reduce(
    (sum, item) => sum + item.allocatedUsd,
    0
  );
  const totalActualPnl = Array.from(actualByCode.values()).reduce(
    (sum, item) => sum + item.realizedPnlUsd,
    0
  );

  return (
    <section className="rounded-xl border border-[#1E212B] bg-[#0B0C10] p-5 sm:p-6 space-y-6">
      {/* Section Header & Simulator Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-[#191C24] pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <PieChart className="h-5 w-5 text-amber-400" />
            <h2 className="font-display text-lg sm:text-xl font-bold text-white tracking-tight">
              8 Investment Strategies — Large Interactive Performance Charts
            </h2>
          </div>
          <p className="text-xs text-slate-400">
            Interactive historical backtests modeled directly on Tesla (TSLA) &amp; SpaceX (SPCX) price series. Click any strategy to open its full-width analytical breakdown.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Simulated Capital Selector */}
          <div className="flex items-center gap-1.5 bg-[#06070A] border border-[#1E212B] rounded-lg px-2.5 py-1">
            <span className="text-[11px] font-mono text-slate-500">Sim Capital:</span>
            <select
              value={capitalUsd}
              onChange={(e) => setCapitalUsd(Number(e.target.value))}
              className="bg-transparent text-xs font-mono font-semibold text-amber-300 focus:outline-none cursor-pointer"
              aria-label="Simulated investment capital"
            >
              {CAPITAL_PRESETS.map((amt) => (
                <option key={amt} value={amt} className="bg-[#0B0C10] text-white">
                  {formatCurrency(amt)}
                </option>
              ))}
            </select>
          </div>

          {/* Horizon Selector */}
          <div className="inline-flex items-center bg-[#06070A] border border-[#1E212B] rounded-lg p-0.5">
            {HORIZON_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setHorizon(opt.id)}
                className={`px-2.5 py-1.5 text-xs font-mono rounded-md cursor-pointer ${
                  horizon === opt.id
                    ? 'bg-[#1D202A] text-amber-300 font-semibold border border-amber-500/35'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Clear Hypothetical vs Actual Customer Performance Banner */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 rounded-lg border border-amber-500/25 bg-[#0E0D09] px-4 py-3 flex items-start gap-3 text-xs">
          <Info className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <span className="font-semibold text-amber-300 block">
              Hypothetical Market Simulation (Illustrative Historical Model)
            </span>
            <p className="text-slate-400 leading-relaxed">
              White curve = Simulated Strategy Portfolio Value · Grey dashed = Total Capital Contributed · Gold dashed = 50/50 TSLA/SPCX Benchmark. Past simulated performance does not guarantee future returns.
            </p>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-lg border border-[#1E212B] bg-[#07080B] px-4 py-3 flex items-center justify-between gap-3 text-xs">
          <div className="space-y-0.5">
            <span className="inline-flex items-center gap-1.5 font-semibold text-white">
              <Briefcase className="h-3.5 w-3.5 text-emerald-400" />
              Your Actual Account Strategy Holdings
            </span>
            <p className="text-slate-400">
              {totalActualAllocated > 0
                ? 'Verified ledger balances separated from hypothetical models.'
                : 'No active strategy subscriptions in your account ledger yet.'}
            </p>
          </div>
          <div className="text-end font-mono tabular-nums shrink-0">
            <span className="text-sm font-bold text-white block">
              {formatCurrency(totalActualAllocated)}
            </span>
            <span
              className={`text-[11px] ${
                totalActualPnl >= 0 ? 'text-emerald-400' : 'text-red-400'
              }`}
            >
              {totalActualPnl >= 0 ? '+' : ''}
              {formatCurrency(totalActualPnl)} Realized
            </span>
          </div>
        </div>
      </div>

      {/* 8 LARGE INTERACTIVE STRATEGY CHART CARDS (2-Column Spacious Desktop Layout) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {results.map((strat) => {
          const isUp = strat.returnPct >= 0;
          const actual = actualByCode.get(strat.definition.code);

          return (
            <article
              key={strat.definition.code}
              className="rounded-xl border border-[#1E212B] bg-[#0E1015] hover:border-[#2E3342] transition-colors p-5 space-y-4"
            >
              {/* Card Top Row */}
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="h-6 w-6 rounded-full border border-amber-500/40 bg-[#14120B] text-amber-300 font-mono text-xs font-bold flex items-center justify-center shrink-0">
                      {strat.definition.number}
                    </span>
                    <h3 className="font-display text-base font-bold text-white">
                      {strat.definition.name}
                    </h3>
                  </div>
                  <p className="text-xs text-slate-400 line-clamp-1">
                    {strat.definition.subtitle}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setExpandedCode(strat.definition.code)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#252936] bg-[#0B0C10] text-xs font-medium text-slate-200 hover:text-amber-300 hover:border-amber-500/40 shrink-0 cursor-pointer"
                >
                  <Maximize2 className="h-3 w-3" />
                  Deep Dive
                </button>
              </div>

              {/* Headline Metrics */}
              <div className="grid grid-cols-3 gap-3 py-2.5 border-y border-[#191C24] font-mono tabular-nums">
                <div>
                  <span className="text-[10px] uppercase text-slate-500 block">
                    Simulated Value
                  </span>
                  <span className="text-base sm:text-lg font-bold text-white">
                    {formatCurrency(strat.finalPortfolioValueUsd)}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-slate-500 block">
                    Invested ({horizon})
                  </span>
                  <span className="text-sm sm:text-base font-semibold text-slate-300">
                    {formatCurrency(strat.totalInvestedUsd)}
                  </span>
                </div>
                <div className="text-end">
                  <span className="text-[10px] uppercase text-slate-500 block">
                    Simulated Return
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 text-sm sm:text-base font-bold ${
                      isUp ? 'text-emerald-400' : 'text-red-400'
                    }`}
                  >
                    {isUp ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
                    {isUp ? '+' : ''}
                    {strat.returnPct.toFixed(1)}%
                  </span>
                </div>
              </div>

              {/* Large Interactive Strategy Chart (240px high per card) */}
              <StrategyCurveSvg result={strat} height={240} interactive />

              {/* Asset Allocation Bar & Comparison Footer */}
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                  <span>
                    TSLA <strong className="text-white">{strat.allocation.teslaPct}%</strong> · SPCX{' '}
                    <strong className="text-amber-300">{strat.allocation.spacexPct}%</strong>
                    {strat.allocation.cashPct > 0 && (
                      <>
                        {' '}
                        · Reserve <strong className="text-slate-300">{strat.allocation.cashPct}%</strong>
                      </>
                    )}
                  </span>
                  <span className="text-slate-500">
                    Max DD: -{strat.maxDrawdownPct.toFixed(1)}%
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full overflow-hidden bg-[#181B23] flex">
                  <div
                    style={{ width: `${strat.allocation.teslaPct}%` }}
                    className="bg-slate-100 h-full"
                    title={`Tesla ${strat.allocation.teslaPct}%`}
                  />
                  <div
                    style={{ width: `${strat.allocation.spacexPct}%` }}
                    className="bg-amber-400 h-full"
                    title={`SpaceX ${strat.allocation.spacexPct}%`}
                  />
                  {strat.allocation.cashPct > 0 && (
                    <div
                      style={{ width: `${strat.allocation.cashPct}%` }}
                      className="bg-slate-600 h-full"
                      title={`Cash Reserve ${strat.allocation.cashPct}%`}
                    />
                  )}
                </div>

                {actual && actual.allocatedUsd > 0 && (
                  <div className="flex items-center justify-between text-[11px] font-mono bg-[#07080B] border border-emerald-500/25 rounded-md px-3 py-1.5">
                    <span className="text-emerald-400 font-semibold">
                      Your Actual Ledger Allocation
                    </span>
                    <span className="text-white">
                      {formatCurrency(actual.allocatedUsd)} ({actual.realizedPnlUsd >= 0 ? '+' : ''}
                      {formatCurrency(actual.realizedPnlUsd)})
                    </span>
                  </div>
                )}
              </div>

              {/* Direct Investment Panel Underneath Each Strategy Chart */}
              {(() => {
                const stratPlan = planByCode.get(strat.definition.code);
                if (!stratPlan || !handleDirectInvest) return null;
                return (
                  <ChartDirectInvestBox
                    plan={stratPlan}
                    onSelectInvest={handleDirectInvest}
                    compact
                  />
                );
              })()}
            </article>
          );
        })}
      </div>

      {/* FULL-WIDTH EXPANDED STRATEGY ANALYTICAL MODAL */}
      {expandedStrategy && (
        <div
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label={`${expandedStrategy.definition.name} Deep-Dive Analytics`}
        >
          <div className="w-full max-w-5xl rounded-2xl border border-[#262A36] bg-[#08090C] p-6 space-y-6 my-auto max-h-[94vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-4 border-b border-[#1B1E26] pb-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2.5">
                  <span className="h-7 w-7 rounded-full border border-amber-500/40 bg-[#14120B] text-amber-300 font-mono text-xs font-bold flex items-center justify-center">
                    {expandedStrategy.definition.number}
                  </span>
                  <h3 className="font-display text-xl font-bold text-white">
                    {expandedStrategy.definition.name}
                  </h3>
                  <span className="font-mono text-xs text-slate-400">
                    ({expandedStrategy.definition.code})
                  </span>
                </div>
                <p className="text-xs text-slate-400">{expandedStrategy.methodologyLabel}</p>
              </div>
              <button
                type="button"
                onClick={() => setExpandedCode(null)}
                className="p-2 rounded-lg border border-[#262A36] bg-[#11131A] text-slate-300 hover:text-white cursor-pointer"
                aria-label="Close strategy deep dive"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 font-mono tabular-nums">
              <div className="p-3.5 rounded-lg bg-[#0E1015] border border-[#1E212B]">
                <span className="text-[10px] uppercase text-slate-500 block">Investment Amount</span>
                <span className="text-lg font-bold text-white">
                  {formatCurrency(expandedStrategy.totalInvestedUsd)}
                </span>
              </div>
              <div className="p-3.5 rounded-lg bg-[#0E1015] border border-[#1E212B]">
                <span className="text-[10px] uppercase text-slate-500 block">Portfolio Value</span>
                <span className="text-lg font-bold text-amber-300">
                  {formatCurrency(expandedStrategy.finalPortfolioValueUsd)}
                </span>
              </div>
              <div className="p-3.5 rounded-lg bg-[#0E1015] border border-[#1E212B]">
                <span className="text-[10px] uppercase text-slate-500 block">Net Gain / Loss</span>
                <span
                  className={`text-lg font-bold ${
                    expandedStrategy.netProfitUsd >= 0 ? 'text-emerald-400' : 'text-red-400'
                  }`}
                >
                  {expandedStrategy.netProfitUsd >= 0 ? '+' : ''}
                  {formatCurrency(expandedStrategy.netProfitUsd)}
                </span>
              </div>
              <div className="p-3.5 rounded-lg bg-[#0E1015] border border-[#1E212B]">
                <span className="text-[10px] uppercase text-slate-500 block">vs 50/50 Benchmark</span>
                <span
                  className={`text-lg font-bold ${
                    expandedStrategy.alphaPct >= 0 ? 'text-emerald-400' : 'text-red-400'
                  }`}
                >
                  {expandedStrategy.alphaPct >= 0 ? '+' : ''}
                  {expandedStrategy.alphaPct.toFixed(2)}%
                </span>
              </div>
              <div className="p-3.5 rounded-lg bg-[#0E1015] border border-[#1E212B]">
                <span className="text-[10px] uppercase text-slate-500 block">Max Drawdown</span>
                <span className="text-lg font-bold text-slate-200">
                  -{expandedStrategy.maxDrawdownPct.toFixed(1)}%
                </span>
              </div>
            </div>

            {/* Large 420px Strategy Curve */}
            <StrategyCurveSvg result={expandedStrategy} height={420} interactive />

            {/* Strategy Description & Performance Comparison */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="p-4 rounded-xl bg-[#0D0F14] border border-[#1E212B] space-y-2">
                <h4 className="font-display text-sm font-bold text-white">
                  Strategy Mechanics &amp; Cadence
                </h4>
                <p className="text-slate-300 leading-relaxed">
                  {expandedStrategy.definition.description}
                </p>
                <div className="flex flex-wrap items-center gap-4 pt-2 font-mono text-[11px] text-slate-400">
                  <span>Cadence: {expandedStrategy.definition.cadence}</span>
                  <span>Risk Profile: {expandedStrategy.definition.riskLevel}</span>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-[#0D0F14] border border-[#1E212B] space-y-2.5">
                <h4 className="font-display text-sm font-bold text-white">
                  Target Asset Allocation &amp; Benchmark
                </h4>
                <div className="space-y-1.5 font-mono">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Tesla (NASDAQ: TSLA)</span>
                    <span className="text-white font-semibold">
                      {expandedStrategy.allocation.teslaPct}%
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">SpaceX (NASDAQ: SPCX)</span>
                    <span className="text-amber-300 font-semibold">
                      {expandedStrategy.allocation.spacexPct}%
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Liquidity / T-Bill Reserve</span>
                    <span className="text-slate-300 font-semibold">
                      {expandedStrategy.allocation.cashPct}%
                    </span>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-[#1A1D26]">
                    <span className="text-slate-400">50/50 Benchmark Return ({horizon})</span>
                    <span className="text-amber-300">
                      {expandedStrategy.benchmarkReturnPct >= 0 ? '+' : ''}
                      {expandedStrategy.benchmarkReturnPct.toFixed(2)}%
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Direct Investment Box inside Expanded Strategy Deep-Dive Modal */}
            {(() => {
              const expandedPlan = planByCode.get(expandedStrategy.definition.code);
              if (!expandedPlan || !handleDirectInvest) return null;
              return (
                <ChartDirectInvestBox
                  plan={expandedPlan}
                  onSelectInvest={(code, amt) => {
                    setExpandedCode(null);
                    handleDirectInvest(code, amt);
                  }}
                />
              );
            })()}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#1B1E26]">
              <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-500">
                <ShieldCheck className="h-3.5 w-3.5 text-amber-400" />
                Hypothetical backtest simulation — does not represent guaranteed future performance or actual customer ledger profits.
              </span>
              <div className="flex items-center gap-2">
                {onSelectStrategyForAction && !onSelectInvest && (
                  <button
                    type="button"
                    onClick={() => {
                      const code = expandedStrategy.definition.code;
                      setExpandedCode(null);
                      onSelectStrategyForAction(code);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-500 text-[#050608] text-xs font-bold hover:bg-amber-400 cursor-pointer"
                  >
                    Allocate in Portfolio
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setExpandedCode(null)}
                  className="px-4 py-2 rounded-lg border border-[#262A36] bg-[#141720] text-xs font-medium text-white hover:bg-[#1D212D] cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
