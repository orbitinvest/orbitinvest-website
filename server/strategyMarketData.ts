import type { StrategyCode } from '../src/lib/strategyBacktest';
import type { StrategyMarketFeedRecord, StrategyMarketPoint } from '../src/types';

export interface StrategyBenchmarkDefinition {
  strategyCode: StrategyCode;
  strategyNumber: number;
  symbol: string;
  exchange: string;
  benchmarkName: string;
  rationale: string;
  visualStyle: 'ink' | 'gold';
}

/**
 * Eight distinct, genuine public exchange-traded benchmark symbols—one per strategy.
 * Explicitly excludes TSLA and SPCX so the 8 investment strategies never copy the
 * Tesla, SpaceX, or Combined Tesla+SpaceX charts.
 */
export const STRATEGY_BENCHMARK_MAP: Record<StrategyCode, StrategyBenchmarkDefinition> = {
  STRAT_RECURRING: {
    strategyCode: 'STRAT_RECURRING',
    strategyNumber: 1,
    symbol: 'SPY',
    exchange: 'NYSE Arca',
    benchmarkName: 'SPDR S&P 500 ETF Trust',
    rationale: 'Core broad-market index benchmark for disciplined scheduled recurring contributions.',
    visualStyle: 'ink',
  },
  STRAT_DCA: {
    strategyCode: 'STRAT_DCA',
    strategyNumber: 2,
    symbol: 'QQQ',
    exchange: 'NASDAQ',
    benchmarkName: 'Invesco QQQ Trust (Nasdaq-100)',
    rationale: 'High-beta growth index benchmark suited to volatility-smoothing dollar-cost averaging.',
    visualStyle: 'gold',
  },
  STRAT_BUY_HOLD: {
    strategyCode: 'STRAT_BUY_HOLD',
    strategyNumber: 3,
    symbol: 'VTI',
    exchange: 'NYSE Arca',
    benchmarkName: 'Vanguard Total Stock Market ETF',
    rationale: 'Broad U.S. total-market benchmark designed for low-turnover multi-year compounding.',
    visualStyle: 'ink',
  },
  STRAT_LUMP_SUM: {
    strategyCode: 'STRAT_LUMP_SUM',
    strategyNumber: 4,
    symbol: 'VUG',
    exchange: 'NYSE Arca',
    benchmarkName: 'Vanguard Growth ETF',
    rationale: 'Large-cap structural growth benchmark for immediate full-capital time-in-market deployment.',
    visualStyle: 'gold',
  },
  STRAT_MILESTONE: {
    strategyCode: 'STRAT_MILESTONE',
    strategyNumber: 5,
    symbol: 'ITA',
    exchange: 'Cboe BZX',
    benchmarkName: 'iShares U.S. Aerospace & Defense ETF',
    rationale: 'Contract- and launch-catalyst aerospace & defense sector benchmark for milestone deployment.',
    visualStyle: 'gold',
  },
  STRAT_PERCENTAGE: {
    strategyCode: 'STRAT_PERCENTAGE',
    strategyNumber: 6,
    symbol: 'AOR',
    exchange: 'NYSE Arca',
    benchmarkName: 'iShares Core 60/40 Balanced Allocation ETF',
    rationale: 'Fixed-weight multi-asset allocation benchmark maintaining strict percentage target bands.',
    visualStyle: 'ink',
  },
  STRAT_REBALANCING: {
    strategyCode: 'STRAT_REBALANCING',
    strategyNumber: 7,
    symbol: 'RSP',
    exchange: 'NYSE Arca',
    benchmarkName: 'Invesco S&P 500 Equal Weight ETF',
    rationale: 'Systematic periodic equal-weight rebalancing benchmark trimming winners into underweight sleeves.',
    visualStyle: 'gold',
  },
  STRAT_DIVERSIFICATION: {
    strategyCode: 'STRAT_DIVERSIFICATION',
    strategyNumber: 8,
    symbol: 'VT',
    exchange: 'NYSE Arca',
    benchmarkName: 'Vanguard Total World Stock ETF',
    rationale: 'Global cross-sector, multi-region equity benchmark spanning worldwide diversification.',
    visualStyle: 'ink',
  },
};

export const ALL_STRATEGY_BENCHMARKS: StrategyBenchmarkDefinition[] = Object.values(
  STRATEGY_BENCHMARK_MAP
).sort((a, b) => a.strategyNumber - b.strategyNumber);

const CACHE_TTL_MS = 10 * 60_000;
let lastSyncAtMs = 0;
let inFlightSync: Promise<Record<string, StrategyMarketFeedRecord>> | null = null;

function buildEmptyRecord(def: StrategyBenchmarkDefinition): StrategyMarketFeedRecord {
  return {
    strategyCode: def.strategyCode,
    symbol: def.symbol,
    exchange: def.exchange,
    benchmarkName: def.benchmarkName,
    rationale: def.rationale,
    visualStyle: def.visualStyle,
    currency: 'USD',
    price: null,
    previousClose: null,
    change: null,
    percentChange: null,
    provider: 'Yahoo Finance Exchange Feed',
    status: 'syncing',
    fetchedAt: null,
    series: [],
  };
}

const strategyMarketCache: Record<string, StrategyMarketFeedRecord> = Object.fromEntries(
  ALL_STRATEGY_BENCHMARKS.map((def) => [def.strategyCode, buildEmptyRecord(def)])
);

async function fetchYahooBenchmarkSeries(
  def: StrategyBenchmarkDefinition
): Promise<StrategyMarketFeedRecord> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
    def.symbol
  )}?range=6mo&interval=1d`;

  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; ORBITINVESTMarketSync/1.0)',
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(8000),
  });

  if (!res.ok) {
    throw new Error(`Upstream HTTP ${res.status} for ${def.symbol}`);
  }

  const json = (await res.json()) as {
    chart?: {
      result?: Array<{
        meta?: {
          symbol?: string;
          currency?: string;
          fullExchangeName?: string;
          exchangeName?: string;
          regularMarketPrice?: number;
          chartPreviousClose?: number;
          previousClose?: number;
        };
        timestamp?: number[];
        indicators?: {
          quote?: Array<{
            close?: Array<number | null>;
            open?: Array<number | null>;
            high?: Array<number | null>;
            low?: Array<number | null>;
            volume?: Array<number | null>;
          }>;
        };
      }>;
      error?: { description?: string } | null;
    };
  };

  const result = json?.chart?.result?.[0];
  if (!result) {
    throw new Error(json?.chart?.error?.description || `No chart result for ${def.symbol}`);
  }

  const returnedSymbol = String(result.meta?.symbol || '').trim().toUpperCase();
  if (returnedSymbol && returnedSymbol !== def.symbol) {
    throw new Error(`Symbol mismatch: expected ${def.symbol}, received ${returnedSymbol}`);
  }

  const timestamps = Array.isArray(result.timestamp) ? result.timestamp : [];
  const quote = result.indicators?.quote?.[0];
  const closes = Array.isArray(quote?.close) ? quote.close : [];

  const points: StrategyMarketPoint[] = [];
  for (let i = 0; i < timestamps.length; i++) {
    const ts = timestamps[i];
    const close = closes[i];
    if (typeof ts !== 'number' || typeof close !== 'number' || !Number.isFinite(close) || close <= 0) {
      continue;
    }
    const isoDate = new Date(ts * 1000).toISOString().slice(0, 10);
    points.push({
      date: isoDate,
      close: Number(close.toFixed(2)),
    });
  }

  if (points.length < 5) {
    throw new Error(`Insufficient verified trading bars for ${def.symbol}`);
  }

  const latestClose = points[points.length - 1].close;
  const metaPrice =
    typeof result.meta?.regularMarketPrice === 'number' &&
    Number.isFinite(result.meta.regularMarketPrice) &&
    result.meta.regularMarketPrice > 0
      ? Number(result.meta.regularMarketPrice.toFixed(2))
      : latestClose;

  const prevClose =
    points.length >= 2
      ? points[points.length - 2].close
      : typeof result.meta?.previousClose === 'number' && Number.isFinite(result.meta.previousClose)
      ? Number(result.meta.previousClose.toFixed(2))
      : null;

  const change = prevClose && prevClose > 0 ? Number((metaPrice - prevClose).toFixed(2)) : null;
  const percentChange =
    change !== null && prevClose && prevClose > 0
      ? Number(((change / prevClose) * 100).toFixed(2))
      : null;

  return {
    strategyCode: def.strategyCode,
    symbol: def.symbol,
    exchange: String(result.meta?.fullExchangeName || def.exchange),
    benchmarkName: def.benchmarkName,
    rationale: def.rationale,
    visualStyle: def.visualStyle,
    currency: String(result.meta?.currency || 'USD'),
    price: metaPrice,
    previousClose: prevClose,
    change,
    percentChange,
    provider: 'Yahoo Finance Exchange Feed',
    status: 'live',
    fetchedAt: new Date().toISOString(),
    series: points,
  };
}

export function getCachedStrategyMarketsSync(): Record<string, StrategyMarketFeedRecord> {
  return { ...strategyMarketCache };
}

export async function fetchAndCacheStrategyMarkets(
  force = false
): Promise<Record<string, StrategyMarketFeedRecord>> {
  const now = Date.now();
  const allLive = ALL_STRATEGY_BENCHMARKS.every(
    (def) => strategyMarketCache[def.strategyCode]?.status === 'live'
  );
  if (!force && allLive && now - lastSyncAtMs < CACHE_TTL_MS) {
    return getCachedStrategyMarketsSync();
  }

  if (inFlightSync) {
    return inFlightSync;
  }

  inFlightSync = (async () => {
    await Promise.all(
      ALL_STRATEGY_BENCHMARKS.map(async (def) => {
        try {
          const fresh = await fetchYahooBenchmarkSeries(def);
          strategyMarketCache[def.strategyCode] = fresh;
        } catch (err) {
          const existing = strategyMarketCache[def.strategyCode];
          if (existing && existing.series.length > 0) {
            // Preserve last genuine cached series without fabricating values
            strategyMarketCache[def.strategyCode] = {
              ...existing,
              error: err instanceof Error ? err.message : 'Temporary upstream refresh error',
            };
          } else {
            strategyMarketCache[def.strategyCode] = {
              ...buildEmptyRecord(def),
              status: 'unavailable',
              error: err instanceof Error ? err.message : 'Unable to reach live exchange feed',
            };
          }
        }
      })
    );
    lastSyncAtMs = Date.now();
    return getCachedStrategyMarketsSync();
  })().finally(() => {
    inFlightSync = null;
  });

  return inFlightSync;
}
