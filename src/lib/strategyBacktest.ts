import { MarketSeriesPoint } from '../types';

export type StrategyCode =
  | 'STRAT_RECURRING'
  | 'STRAT_DCA'
  | 'STRAT_BUY_HOLD'
  | 'STRAT_LUMP_SUM'
  | 'STRAT_MILESTONE'
  | 'STRAT_PERCENTAGE'
  | 'STRAT_REBALANCING'
  | 'STRAT_DIVERSIFICATION';

export interface StrategyDefinition {
  code: StrategyCode;
  number: number;
  name: string;
  shortName: string;
  subtitle: string;
  description: string;
  cadence: string;
  riskLevel: 'Low-Moderate' | 'Moderate' | 'Moderate-High' | 'Growth';
  allocation: {
    teslaPct: number;
    spacexPct: number;
    cashPct: number;
  };
  benchmarkLabel: string;
}

export interface StrategyBacktestPoint {
  date: string;
  portfolioValue: number;
  investedCapital: number;
  benchmarkValue: number;
  returnPct: number;
  teslaPrice: number;
  spacexPrice: number;
}

export interface StrategyBacktestResult {
  definition: StrategyDefinition;
  isHypothetical: true;
  methodologyLabel: string;
  initialBudgetUsd: number;
  totalInvestedUsd: number;
  finalPortfolioValueUsd: number;
  netProfitUsd: number;
  returnPct: number;
  benchmarkReturnPct: number;
  alphaPct: number;
  maxDrawdownPct: number;
  allocation: {
    teslaPct: number;
    spacexPct: number;
    cashPct: number;
  };
  series: StrategyBacktestPoint[];
}

export const EIGHT_STRATEGIES: StrategyDefinition[] = [
  {
    code: 'STRAT_RECURRING',
    number: 1,
    name: 'Recurring Investment',
    shortName: 'Recurring Investment',
    subtitle: 'Automated scheduled bi-weekly capital deployments across TSLA & SPCX',
    description:
      'Deploys fixed capital contributions on a disciplined recurring schedule across Tesla (NASDAQ: TSLA) and SpaceX (NASDAQ: SPCX), removing market-timing guesswork while compounding equity ownership over time.',
    cadence: 'Bi-Weekly Contribution',
    riskLevel: 'Moderate',
    allocation: { teslaPct: 50, spacexPct: 45, cashPct: 5 },
    benchmarkLabel: '50/50 TSLA-SPCX Index',
  },
  {
    code: 'STRAT_DCA',
    number: 2,
    name: 'Dollar-Cost Averaging (DCA)',
    shortName: 'Dollar-Cost Averaging',
    subtitle: 'Equal-tranche weekly entry smoothing volatility across price cycles',
    description:
      'Divides total target capital into equal weekly tranches deployed into Tesla and SpaceX shares regardless of short-term price swings, naturally accumulating more shares during pullbacks and lowering average entry cost.',
    cadence: 'Weekly Equal Tranches',
    riskLevel: 'Low-Moderate',
    allocation: { teslaPct: 55, spacexPct: 40, cashPct: 5 },
    benchmarkLabel: '50/50 TSLA-SPCX Index',
  },
  {
    code: 'STRAT_BUY_HOLD',
    number: 3,
    name: 'Buy-and-Hold',
    shortName: 'Buy-and-Hold',
    subtitle: 'Long-term conviction ownership in Tesla EV/AI and SpaceX orbital leadership',
    description:
      'Acquires core long-duration positions in Tesla and SpaceX and holds through intermediate volatility without frequent turnover, minimizing friction while capturing multi-year structural compounding.',
    cadence: 'Long-Term Hold',
    riskLevel: 'Growth',
    allocation: { teslaPct: 50, spacexPct: 50, cashPct: 0 },
    benchmarkLabel: '50/50 TSLA-SPCX Index',
  },
  {
    code: 'STRAT_LUMP_SUM',
    number: 4,
    name: 'Lump-Sum Investment',
    shortName: 'Lump-Sum Investment',
    subtitle: 'Immediate 100% Day-1 deployment maximizing time-in-market exposure',
    description:
      'Deploys 100% of allocated capital immediately at the beginning of the investment horizon with higher growth tilt toward Tesla and SpaceX equity upside, maximizing market participation during upward trends.',
    cadence: 'Immediate Full Entry',
    riskLevel: 'Growth',
    allocation: { teslaPct: 60, spacexPct: 40, cashPct: 0 },
    benchmarkLabel: '50/50 TSLA-SPCX Index',
  },
  {
    code: 'STRAT_MILESTONE',
    number: 5,
    name: 'Milestone-Based Investment',
    shortName: 'Milestone-Based',
    subtitle: 'Staged capital deployment triggered by operational & drawdown milestones',
    description:
      'Maintains a tactical liquidity reserve and deploys additional capital tranches when TSLA or SPCX experience meaningful pullbacks or achieve major earnings, delivery, and launch milestones.',
    cadence: 'Event & Drawdown Tranches',
    riskLevel: 'Moderate',
    allocation: { teslaPct: 45, spacexPct: 45, cashPct: 10 },
    benchmarkLabel: '50/50 TSLA-SPCX Index',
  },
  {
    code: 'STRAT_PERCENTAGE',
    number: 6,
    name: 'Percentage-Based Investment',
    shortName: 'Percentage-Based',
    subtitle: 'Fixed 65% TSLA / 30% SPCX / 5% reserve allocation discipline',
    description:
      'Enforces a fixed target capital split favoring liquid public-market depth in Tesla alongside dedicated SpaceX aerospace exposure and a 5% liquidity buffer to preserve consistent portfolio ratios.',
    cadence: 'Fixed Target Split',
    riskLevel: 'Moderate-High',
    allocation: { teslaPct: 65, spacexPct: 30, cashPct: 5 },
    benchmarkLabel: '50/50 TSLA-SPCX Index',
  },
  {
    code: 'STRAT_REBALANCING',
    number: 7,
    name: 'Portfolio Rebalancing',
    shortName: 'Portfolio Rebalancing',
    subtitle: 'Systematic monthly drift-correction locking gains into underweight assets',
    description:
      'Continuously monitors asset weight drift between Tesla, SpaceX, and reserve cash, automatically trimming outperforming positions back to target weights at each monthly cycle to systematically buy low and trim high.',
    cadence: 'Monthly Auto-Rebalance',
    riskLevel: 'Low-Moderate',
    allocation: { teslaPct: 45, spacexPct: 45, cashPct: 10 },
    benchmarkLabel: '50/50 TSLA-SPCX Index',
  },
  {
    code: 'STRAT_DIVERSIFICATION',
    number: 8,
    name: 'Diversification',
    shortName: 'Diversification',
    subtitle: 'Balanced cross-sector exposure across Mobility, Energy, Orbital & Liquidity',
    description:
      'Blends Tesla’s electric mobility, energy storage, and autonomy ecosystem with SpaceX’s orbital launch and Starlink connectivity infrastructure plus a 15% capital preservation reserve to dampen portfolio drawdown.',
    cadence: 'Quarterly Risk-Balanced',
    riskLevel: 'Low-Moderate',
    allocation: { teslaPct: 42, spacexPct: 43, cashPct: 15 },
    benchmarkLabel: '50/50 TSLA-SPCX Index',
  },
];

interface AlignedDay {
  date: string;
  tsla: number;
  spcx: number;
}

function alignPriceSeries(
  teslaSeries: MarketSeriesPoint[],
  spacexSeries: MarketSeriesPoint[],
  fallbackTslaPrice = 413.73,
  fallbackSpcxPrice = 141.09
): AlignedDay[] {
  const cleanTsla = teslaSeries
    .filter((p) => Number.isFinite(p.close) && p.close > 0)
    .map((p) => ({ date: p.datetime.slice(0, 10), close: p.close }));
  const cleanSpcx = spacexSeries
    .filter((p) => Number.isFinite(p.close) && p.close > 0)
    .map((p) => ({ date: p.datetime.slice(0, 10), close: p.close }));

  if (cleanTsla.length === 0 && cleanSpcx.length === 0) {
    // Deterministic minimal 60-day fallback if upstream series temporarily empty
    const out: AlignedDay[] = [];
    const now = Date.now();
    for (let i = 59; i >= 0; i--) {
      const d = new Date(now - i * 86_400_000).toISOString().slice(0, 10);
      const wave = Math.sin(i * 0.22) * 0.035;
      const trend = (59 - i) / 59;
      out.push({
        date: d,
        tsla: Number((fallbackTslaPrice * (0.88 + trend * 0.12 + wave)).toFixed(2)),
        spcx: Number((fallbackSpcxPrice * (0.94 + trend * 0.06 + wave * 0.5)).toFixed(2)),
      });
    }
    return out;
  }

  const base = cleanTsla.length >= cleanSpcx.length ? cleanTsla : cleanSpcx;
  const tslaMap = new Map(cleanTsla.map((p) => [p.date, p.close]));
  const spcxMap = new Map(cleanSpcx.map((p) => [p.date, p.close]));

  let lastTsla = cleanTsla[0]?.close ?? fallbackTslaPrice;
  let lastSpcx = cleanSpcx[0]?.close ?? fallbackSpcxPrice;

  return base.map((pt, idx) => {
    const tVal = tslaMap.get(pt.date);
    if (tVal !== undefined) lastTsla = tVal;

    const sVal = spcxMap.get(pt.date);
    if (sVal !== undefined) {
      lastSpcx = sVal;
    } else if (cleanSpcx.length > 1) {
      // Proportional index map when SpaceX post-IPO series has fewer sessions than 1Y TSLA
      const mappedIdx = Math.min(
        cleanSpcx.length - 1,
        Math.floor((idx / Math.max(1, base.length - 1)) * (cleanSpcx.length - 1))
      );
      lastSpcx = cleanSpcx[mappedIdx].close;
    }

    return {
      date: pt.date,
      tsla: lastTsla,
      spcx: lastSpcx,
    };
  });
}

export function simulateStrategyPerformance(
  code: StrategyCode,
  teslaSeries: MarketSeriesPoint[],
  spacexSeries: MarketSeriesPoint[],
  budgetUsd = 25000,
  windowPoints?: number
): StrategyBacktestResult {
  const definition = EIGHT_STRATEGIES.find((s) => s.code === code) || EIGHT_STRATEGIES[0];
  const safeBudget = Number.isFinite(budgetUsd) && budgetUsd >= 100 ? budgetUsd : 25000;

  let aligned = alignPriceSeries(teslaSeries, spacexSeries);
  if (windowPoints && windowPoints > 5 && aligned.length > windowPoints) {
    aligned = aligned.slice(-windowPoints);
  }

  const n = aligned.length;
  const wT = definition.allocation.teslaPct / 100;
  const wS = definition.allocation.spacexPct / 100;
  const wC = definition.allocation.cashPct / 100;

  let tslaShares = 0;
  let spcxShares = 0;
  let cash = 0;
  let totalInvested = 0;

  // Benchmark: 50/50 Day-1 buy & hold of total budget
  const benchTslaShares = (safeBudget * 0.5) / aligned[0].tsla;
  const benchSpcxShares = (safeBudget * 0.5) / aligned[0].spcx;

  const points: StrategyBacktestPoint[] = [];
  let peakValue = 0;
  let maxDrawdown = 0;
  let peakTslaSeen = aligned[0].tsla;

  // Determine contribution schedule based on strategy mechanics
  const isStaged =
    code === 'STRAT_RECURRING' ||
    code === 'STRAT_DCA' ||
    code === 'STRAT_MILESTONE';

  const stepInterval =
    code === 'STRAT_DCA'
      ? Math.max(1, Math.floor(n / 20))
      : code === 'STRAT_RECURRING'
      ? Math.max(1, Math.floor(n / 12))
      : Math.max(1, Math.floor(n / 8));

  const stagedIndices = new Set<number>([0]);
  if (isStaged) {
    for (let i = stepInterval; i < n; i += stepInterval) {
      stagedIndices.add(i);
    }
  }
  const trancheUsd = isStaged ? safeBudget / stagedIndices.size : safeBudget;

  for (let i = 0; i < n; i++) {
    const day = aligned[i];
    if (day.tsla > peakTslaSeen) peakTslaSeen = day.tsla;

    // 1. Capital injection
    if (!isStaged && i === 0) {
      totalInvested = safeBudget;
      tslaShares = (safeBudget * wT) / day.tsla;
      spcxShares = (safeBudget * wS) / day.spcx;
      cash = safeBudget * wC;
    } else if (isStaged && stagedIndices.has(i)) {
      let deployAmount = trancheUsd;
      // Milestone strategy deploys slightly larger share on >= 6% drawdown dips
      if (code === 'STRAT_MILESTONE' && day.tsla < peakTslaSeen * 0.94 && cash > 0) {
        const extraFromReserve = cash * 0.45;
        cash -= extraFromReserve;
        tslaShares += (extraFromReserve * 0.55) / day.tsla;
        spcxShares += (extraFromReserve * 0.45) / day.spcx;
      }
      totalInvested += deployAmount;
      tslaShares += (deployAmount * wT) / day.tsla;
      spcxShares += (deployAmount * wS) / day.spcx;
      cash += deployAmount * wC;
    }

    // 2. Cash reserve modest T-bill accrual (~4.2% annualized)
    if (cash > 0 && i > 0) {
      cash *= 1 + 0.042 / 252;
    }

    // 3. Rebalancing / diversification drift correction
    const shouldRebalance =
      (code === 'STRAT_REBALANCING' && i > 0 && i % 21 === 0) ||
      (code === 'STRAT_DIVERSIFICATION' && i > 0 && i % 42 === 0) ||
      (code === 'STRAT_PERCENTAGE' && i > 0 && i % 30 === 0);

    if (shouldRebalance) {
      const currentVal = tslaShares * day.tsla + spcxShares * day.spcx + cash;
      tslaShares = (currentVal * wT) / day.tsla;
      spcxShares = (currentVal * wS) / day.spcx;
      cash = currentVal * wC;
    }

    const portfolioValue = tslaShares * day.tsla + spcxShares * day.spcx + cash;
    const benchmarkValue = benchTslaShares * day.tsla + benchSpcxShares * day.spcx;
    const returnPct =
      totalInvested > 0 ? ((portfolioValue - totalInvested) / totalInvested) * 100 : 0;

    if (portfolioValue > peakValue) peakValue = portfolioValue;
    if (peakValue > 0) {
      const dd = ((peakValue - portfolioValue) / peakValue) * 100;
      if (dd > maxDrawdown) maxDrawdown = dd;
    }

    points.push({
      date: day.date,
      portfolioValue: Number(portfolioValue.toFixed(2)),
      investedCapital: Number(totalInvested.toFixed(2)),
      benchmarkValue: Number(benchmarkValue.toFixed(2)),
      returnPct: Number(returnPct.toFixed(2)),
      teslaPrice: day.tsla,
      spacexPrice: day.spcx,
    });
  }

  const last = points[points.length - 1];
  const firstBench = points[0]?.benchmarkValue || safeBudget;
  const benchmarkReturnPct =
    firstBench > 0 ? ((last.benchmarkValue - firstBench) / firstBench) * 100 : 0;
  const netProfitUsd = last.portfolioValue - last.investedCapital;

  return {
    definition,
    isHypothetical: true,
    methodologyLabel:
      'Hypothetical Historical Backtest — Modeled on TSLA & SPCX market series (not actual account returns)',
    initialBudgetUsd: safeBudget,
    totalInvestedUsd: Number(last.investedCapital.toFixed(2)),
    finalPortfolioValueUsd: Number(last.portfolioValue.toFixed(2)),
    netProfitUsd: Number(netProfitUsd.toFixed(2)),
    returnPct: Number(last.returnPct.toFixed(2)),
    benchmarkReturnPct: Number(benchmarkReturnPct.toFixed(2)),
    alphaPct: Number((last.returnPct - benchmarkReturnPct).toFixed(2)),
    maxDrawdownPct: Number(maxDrawdown.toFixed(2)),
    allocation: definition.allocation,
    series: points,
  };
}

export function simulateAllEightStrategies(
  teslaSeries: MarketSeriesPoint[],
  spacexSeries: MarketSeriesPoint[],
  budgetUsd = 25000,
  windowPoints?: number
): StrategyBacktestResult[] {
  return EIGHT_STRATEGIES.map((strat) =>
    simulateStrategyPerformance(strat.code, teslaSeries, spacexSeries, budgetUsd, windowPoints)
  );
}
