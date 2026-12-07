import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  ALL_STRATEGY_BENCHMARKS,
  STRATEGY_BENCHMARK_MAP,
  fetchAndCacheStrategyMarkets,
} from '../server/strategyMarketData';
import {
  STRATEGY_BENCHMARK_META,
  StrategyReferenceCard,
  calculateStrategyFeeSummary,
} from '../src/components/StrategyReferenceCard';
import { StrategyPerformanceCharts } from '../src/components/StrategyPerformanceCharts';
import { OrderedCategoriesSection } from '../src/components/OrderedCategoriesSection';
import { DEFAULT_PLANS } from '../src/lib/firestoreBootstrap';
import { LanguageProvider } from '../src/lib/i18n';
import { CmsProvider } from '../src/lib/cmsContext';
import type { StrategyMarketFeedRecord } from '../src/types';

const EIGHT_STRATEGY_CODES = [
  'STRAT_RECURRING',
  'STRAT_DCA',
  'STRAT_BUY_HOLD',
  'STRAT_LUMP_SUM',
  'STRAT_MILESTONE',
  'STRAT_PERCENTAGE',
  'STRAT_REBALANCING',
  'STRAT_DIVERSIFICATION',
] as const;

function buildSampleStrategyMarkets(): Record<string, StrategyMarketFeedRecord> {
  const result: Record<string, StrategyMarketFeedRecord> = {};
  const basePrices: Record<string, number> = {
    SPY: 612.45,
    QQQ: 534.8,
    VTI: 301.25,
    VUG: 428.9,
    ITA: 162.4,
    AOR: 59.85,
    RSP: 184.6,
    VT: 126.15,
  };

  for (const def of ALL_STRATEGY_BENCHMARKS) {
    const base = basePrices[def.symbol] || 100;
    const series = Array.from({ length: 24 }, (_, idx) => {
      const day = String(idx + 1).padStart(2, '0');
      const wave = Math.sin(idx * 0.65) * 4.2 + idx * 0.35;
      return {
        date: `2026-11-${day}`,
        close: Number((base + wave).toFixed(2)),
      };
    });
    const latest = series[series.length - 1].close;
    const prev = series[series.length - 2].close;
    result[def.strategyCode] = {
      strategyCode: def.strategyCode,
      symbol: def.symbol,
      exchange: def.exchange,
      benchmarkName: def.benchmarkName,
      rationale: def.rationale,
      visualStyle: def.visualStyle,
      currency: 'USD',
      price: latest,
      previousClose: prev,
      change: Number((latest - prev).toFixed(2)),
      percentChange: Number((((latest - prev) / prev) * 100).toFixed(2)),
      provider: 'Yahoo Finance Exchange Feed',
      status: 'live',
      fetchedAt: '2026-12-06T12:00:00.000Z',
      series,
    };
  }
  return result;
}

describe('Eight Investment Strategies — Dedicated Live Charts & Exact Reference White-Card Design', () => {
  it('assigns 8 distinct public exchange ETF symbols with zero TSLA, zero SPCX, and zero duplicates', () => {
    expect(ALL_STRATEGY_BENCHMARKS).toHaveLength(8);
    const symbols = ALL_STRATEGY_BENCHMARKS.map((b) => b.symbol);
    const uniqueSymbols = new Set(symbols);
    expect(uniqueSymbols.size).toBe(8);
    expect(symbols).not.toContain('TSLA');
    expect(symbols).not.toContain('SPCX');

    for (const code of EIGHT_STRATEGY_CODES) {
      expect(STRATEGY_BENCHMARK_MAP[code]).toBeDefined();
      expect(STRATEGY_BENCHMARK_META[code]).toBeDefined();
      expect(STRATEGY_BENCHMARK_META[code].symbol).toBe(STRATEGY_BENCHMARK_MAP[code].symbol);
      expect(STRATEGY_BENCHMARK_META[code].visualStyle).toBe(STRATEGY_BENCHMARK_MAP[code].visualStyle);
    }

    const styles = new Set(ALL_STRATEGY_BENCHMARKS.map((b) => b.visualStyle));
    expect(styles.has('ink')).toBe(true);
    expect(styles.has('gold')).toBe(true);
  });

  it('never fabricates live strategy prices when upstream exchange feeds fail', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('Simulated network failure'));
    try {
      const markets = await fetchAndCacheStrategyMarkets(true);
      for (const code of EIGHT_STRATEGY_CODES) {
        const rec = markets[code];
        expect(rec).toBeDefined();
        expect(rec.status).toBe('unavailable');
        expect(rec.price).toBeNull();
        expect(rec.series).toEqual([]);
      }
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('enforces minimum/maximum investment bounds and calculates accurate fees across all 8 strategies', () => {
    const strategyPlans = DEFAULT_PLANS.filter((p) => p.category_group === 'strategy');
    expect(strategyPlans).toHaveLength(8);

    for (const plan of strategyPlans) {
      const belowMin = calculateStrategyFeeSummary(plan.min_amount - 1, plan);
      expect(belowMin.isValid).toBe(false);
      expect(belowMin.errorMessage).toContain('Minimum');

      const aboveMax = calculateStrategyFeeSummary(plan.max_amount + 1, plan);
      expect(aboveMax.isValid).toBe(false);
      expect(aboveMax.errorMessage).toContain('Maximum');

      const validAmt = plan.min_amount;
      const valid = calculateStrategyFeeSummary(validAmt, plan);
      expect(valid.isValid).toBe(true);
      expect(valid.errorMessage).toBeNull();
      const expectedFeeCents = Math.round(
        (Math.round(validAmt * 100) * Math.round(plan.fee_percent * 100)) / 10000
      );
      expect(valid.feeCents).toBe(expectedFeeCents);
      expect(valid.netAllocatedCents).toBe(Math.round(validAmt * 100) - expectedFeeCents);
    }
  });

  it('renders all 8 strategy cards in StrategyPerformanceCharts using the exact white-card chart design (zero black chart background) with dedicated symbols, limits, fees, and INVEST NOW buttons', () => {
    const strategyMarkets = buildSampleStrategyMarkets();
    const html = renderToStaticMarkup(
      <LanguageProvider>
        <CmsProvider siteContent={{}}>
          <StrategyPerformanceCharts
            strategyMarkets={strategyMarkets}
            plans={DEFAULT_PLANS}
            onSelectInvest={() => {}}
          />
        </CmsProvider>
      </LanguageProvider>
    );

    expect(html).not.toContain('bg-[#050608]');
    expect(html).not.toContain('bg-[#0E1015]');

    expect(html).toContain('bg-white');
    expect(html).toContain('bg-[#FAFBFC]');
    expect(html).toContain('stroke="#0F172A"');
    expect(html).toContain('stroke="#B8922E"');

    for (const code of EIGHT_STRATEGY_CODES) {
      const symbol = STRATEGY_BENCHMARK_MAP[code].symbol;
      expect(html).toContain(`data-testid="strategy-card-${code}"`);
      expect(html).toContain(`data-chart-symbol="${symbol}"`);
      expect(html).toContain(`data-testid="strategy-tooltip-${code}"`);
      expect(html).toContain(`${symbol} : $`);
      expect(html).toContain(`data-testid="strategy-min-${code}"`);
      expect(html).toContain(`data-testid="strategy-max-${code}"`);
      expect(html).toContain(`data-testid="strategy-fee-${code}"`);
      expect(html).toContain(`data-testid="strategy-invest-btn-${code}"`);
    }

    expect(html).not.toContain('data-chart-symbol="TSLA"');
    expect(html).not.toContain('data-chart-symbol="SPCX"');
  });

  it('renders all 8 white-card live strategy charts inside OrderedCategoriesSection (Customer Dashboard Investments tab)', () => {
    const strategyMarkets = buildSampleStrategyMarkets();
    const html = renderToStaticMarkup(
      <LanguageProvider>
        <CmsProvider siteContent={{}}>
          <OrderedCategoriesSection
            plans={DEFAULT_PLANS}
            strategyMarkets={strategyMarkets}
            allowedCategories={['strategy']}
            onSelectInvest={() => {}}
          />
        </CmsProvider>
      </LanguageProvider>
    );

    expect(html).not.toContain('bg-[#050608]');
    for (const code of EIGHT_STRATEGY_CODES) {
      expect(html).toContain(`data-testid="strategy-card-${code}"`);
      expect(html).toContain(`data-testid="strategy-invest-btn-${code}"`);
    }
  });

  it('renders an honest unavailable message (no fake chart curve) when a strategy feed is unavailable', () => {
    const plan = DEFAULT_PLANS.find((p) => p.code === 'STRAT_RECURRING')!;
    const html = renderToStaticMarkup(
      <LanguageProvider>
        <StrategyReferenceCard
          plan={plan}
          feed={{
            strategyCode: 'STRAT_RECURRING',
            symbol: 'SPY',
            exchange: 'NYSE Arca',
            benchmarkName: 'SPDR S&P 500 ETF Trust',
            rationale: 'Test',
            visualStyle: 'ink',
            currency: 'USD',
            price: null,
            previousClose: null,
            change: null,
            percentChange: null,
            provider: 'Yahoo Finance Exchange Feed',
            status: 'unavailable',
            fetchedAt: null,
            series: [],
          }}
        />
      </LanguageProvider>
    );

    expect(html).toContain('Live SPY (NYSE Arca) market feed temporarily unavailable.');
    expect(html).not.toContain('strategy-tooltip-STRAT_RECURRING');
  });
});
