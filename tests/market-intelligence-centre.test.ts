import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  buildCentralizedIntelligence,
  fetchMarketSeriesByRange,
  getCachedSpaceXMarketSync,
  getCachedTeslaMarketSync,
  getMarketFeedStatusReport,
  MarketTimeframe,
} from '../server/marketData';
import {
  EIGHT_STRATEGIES,
  simulateAllEightStrategies,
  simulateStrategyPerformance,
} from '../src/lib/strategyBacktest';
import {
  DEFAULT_MARKET_INTELLIGENCE_CONFIG,
  sanitizeMarketIntelligenceConfig,
} from '../src/lib/marketIntelligenceConfig';
import { MarketIntelligenceCentre } from '../src/components/MarketIntelligenceCentre';
import { CmsProvider } from '../src/lib/cmsContext';
import { LanguageProvider } from '../src/lib/i18n';
import { DEFAULT_PLANS } from '../src/lib/firestoreBootstrap';
import { IntelligencePayload } from '../src/types';

describe('ORBITINVEST Premium Live Market Intelligence Centre', () => {
  it('tracks SpaceX accurately as publicly traded on Nasdaq (NASDAQ: SPCX · Nasdaq-100, IPO June 12, 2026)', () => {
    const intel = buildCentralizedIntelligence();
    const spacexProfile = intel.profiles.find((p) => p.id === 'spacex');
    expect(spacexProfile).toBeDefined();
    expect(spacexProfile?.listing_status).toBe('public');
    expect(spacexProfile?.ticker_or_status).toContain('NASDAQ: SPCX');
    expect(spacexProfile?.ticker_or_status).toContain('Nasdaq-100');
    expect(spacexProfile?.ipo_symbol).toBe('SPCX');
    expect(spacexProfile?.ipo_exchange).toBe('NASDAQ');
    expect(spacexProfile?.summary).toContain('June 12, 2026');
    expect(spacexProfile?.disclosure_note).toContain('82%');
    expect(spacexProfile?.operations_overview).toContain('xAI');

    const spacexIpo = intel.ipoInfo?.find((i) => i.company_id === 'spacex');
    expect(spacexIpo).toBeDefined();
    expect(spacexIpo?.symbol).toBe('SPCX');
    expect(spacexIpo?.exchange).toBe('NASDAQ');
    expect(spacexIpo?.ipo_date).toBe('2026-06-12');
    expect(spacexIpo?.ipo_price_display).toContain('$135.00');
  });

  it('provides a verified NASDAQ: TSLA quote and multi-session series from real cached Twelve Data snapshot', () => {
    const tesla = getCachedTeslaMarketSync();
    expect(tesla.quote.symbol).toBe('TSLA');
    expect(tesla.quote.exchange).toBe('NASDAQ');
    expect(tesla.quote.price).not.toBeNull();
    expect(tesla.quote.price!).toBeGreaterThan(50);
    expect(tesla.series.length).toBeGreaterThan(20);
  });

  it('provides SpaceX NASDAQ: SPCX public metadata with June 12, 2026 IPO reference ($135.00) and zero Privately Held labels', () => {
    const spacex = getCachedSpaceXMarketSync();
    expect(spacex.quote.symbol).toBe('SPCX');
    expect(spacex.quote.exchange).toBe('NASDAQ');
    expect(spacex.quote.ipoDate).toBe('2026-06-12');
    expect(spacex.quote.ipoPrice).toBe(135);
    expect(spacex.series.length).toBeGreaterThanOrEqual(5);
    expect(JSON.stringify(spacex)).not.toMatch(/Privately Held/i);
  });

  it('renders exactly 1 Tesla Live Stock Chart, 1 SpaceX Live Stock Chart, and 1 Combined Chart with unique SVG gradient IDs and direct invest boxes', () => {
    const intel = buildCentralizedIntelligence() as unknown as IntelligencePayload;
    const html = renderToStaticMarkup(
      React.createElement(
        LanguageProvider,
        null,
        React.createElement(
          CmsProvider,
          { siteContent: {}, siteFeatures: {} },
          React.createElement(MarketIntelligenceCentre, {
            intelligence: intel,
            plans: DEFAULT_PLANS,
            onSelectInvest: () => {},
          })
        )
      )
    );

    const teslaMatches = html.match(/data-chart-id="tesla-live-chart"/g) || [];
    const spacexMatches = html.match(/data-chart-id="spacex-live-chart"/g) || [];
    const combinedMatches = html.match(/data-chart-id="combined-live-chart"/g) || [];

    expect(teslaMatches).toHaveLength(1);
    expect(spacexMatches).toHaveLength(1);
    expect(combinedMatches).toHaveLength(1);

    expect(html).toContain('Tesla Live Stock Chart');
    expect(html).toContain('SpaceX Live Stock Chart');
    expect(html).toContain('Combined Tesla &amp; SpaceX Live Chart');
    expect(html).toContain('NASDAQ: SPCX');
    expect(html).toContain('Invest Now (TMS)');
    expect(html).toContain('Invest Now (OMP)');
    expect(html).toContain('Invest Now (CMBX)');
    expect(html).not.toMatch(/Privately Held/i);

    // Verify desktop and mobile SVGs use distinct gradient IDs
    expect(html.match(/id="orbitGrad-TSLA-desktop"/g) || []).toHaveLength(1);
    expect(html.match(/id="orbitGrad-TSLA-mobile"/g) || []).toHaveLength(1);
    expect(html.match(/id="orbitGrad-SPCX-desktop"/g) || []).toHaveLength(1);
    expect(html.match(/id="orbitGrad-SPCX-mobile"/g) || []).toHaveLength(1);
  });

  it('supports all 7 timeframes (1D, 1W, 1M, 3M, 6M, 1Y, ALL) for SpaceX NASDAQ: SPCX without throwing', async () => {
    const ranges: MarketTimeframe[] = ['1D', '1W', '1M', '3M', '6M', '1Y', 'ALL'];
    for (const tf of ranges) {
      const payload = await fetchMarketSeriesByRange('SPCX', tf);
      expect(payload.symbol).toBe('SPCX');
      expect(payload.exchange).toBe('NASDAQ');
      expect(payload.range).toBe(tf);
      expect(payload.series.length).toBeGreaterThanOrEqual(2);
      for (const bar of payload.series) {
        expect(Number.isFinite(bar.close)).toBe(true);
        expect(bar.high).toBeGreaterThanOrEqual(bar.low);
      }
    }
  });

  it('includes documented major Tesla & SpaceX (NASDAQ: SPCX) shareholders including Elon Musk ~82% Class B voting control', () => {
    const intel = buildCentralizedIntelligence();
    const names = intel.majorInvestors.map((i) => i.investor_name.toLowerCase());

    const requiredInvestors = [
      'elon musk',
      'blackrock',
      'vanguard',
      'fidelity',
      'state street',
      'alphabet',
      'founders fund',
      'valor equity',
      'gigafund',
    ];
    for (const req of requiredInvestors) {
      expect(names.some((n) => n.includes(req))).toBe(true);
    }

    const elonSpacex = intel.majorInvestors.find(
      (i) => i.company_id === 'spacex' && i.investor_name.toLowerCase().includes('elon musk')
    );
    expect(elonSpacex).toBeDefined();
    expect(elonSpacex?.ownership_percent).toContain('82%');
    expect(elonSpacex?.shareholding_or_value).toContain('Class B');
  });

  it('exposes market feed status report without leaking any API key secrets', () => {
    const report = getMarketFeedStatusReport();
    const serialized = JSON.stringify(report);
    expect(report.tesla.symbol).toBe('TSLA');
    expect(report.spacex.symbol).toBe('SPCX');
    expect(report.spacex.exchange).toBe('NASDAQ');
    expect(serialized.toLowerCase()).not.toContain('apikey');
    if (process.env.TWELVE_DATA_API_KEY) {
      expect(serialized).not.toContain(process.env.TWELVE_DATA_API_KEY);
    }
  });

  it('simulates all 8 investment strategies cleanly with hypothetical labeling and 100% allocation sums', () => {
    expect(EIGHT_STRATEGIES).toHaveLength(8);
    const teslaSeries = getCachedTeslaMarketSync().series.slice(-60);
    const spacexSeries = getCachedSpaceXMarketSync().series;

    const all = simulateAllEightStrategies(teslaSeries, spacexSeries, 25000);
    expect(all).toHaveLength(8);

    for (const res of all) {
      expect(res.isHypothetical).toBe(true);
      expect(res.methodologyLabel.toLowerCase()).toContain('hypothetical');
      expect(res.allocation.teslaPct + res.allocation.spacexPct + res.allocation.cashPct).toBe(100);
      expect(Number.isFinite(res.finalPortfolioValueUsd)).toBe(true);
      expect(res.finalPortfolioValueUsd).toBeGreaterThan(0);
      expect(res.totalInvestedUsd).toBeGreaterThan(0);
      expect(res.series.length).toBeGreaterThan(5);
    }

    const dca = simulateStrategyPerformance('STRAT_DCA', teslaSeries, spacexSeries, 10000);
    expect(dca.initialBudgetUsd).toBe(10000);
    expect(Math.round(dca.totalInvestedUsd)).toBe(10000);
  });

  it('sanitizes Super Admin Market Intelligence Centre config bounds safely', () => {
    const clean = sanitizeMarketIntelligenceConfig({
      desktopChartHeight: 9999,
      defaultRange: 'INVALID',
      defaultChartType: 'candlestick',
      autoRefreshSeconds: 5,
      defaultSimulationCapital: -50,
    });
    expect(clean.desktopChartHeight).toBe(DEFAULT_MARKET_INTELLIGENCE_CONFIG.desktopChartHeight);
    expect(clean.defaultRange).toBe('1Y');
    expect(clean.defaultChartType).toBe('candlestick');
    expect(clean.autoRefreshSeconds).toBe(DEFAULT_MARKET_INTELLIGENCE_CONFIG.autoRefreshSeconds);
    expect(clean.defaultSimulationCapital).toBe(
      DEFAULT_MARKET_INTELLIGENCE_CONFIG.defaultSimulationCapital
    );
  });

  it('renders MarketIntelligenceCentre safely without throwing when majorInvestors or ownershipHistory is undefined', () => {
    const intel = buildCentralizedIntelligence() as unknown as IntelligencePayload;
    const partialIntel = {
      ...intel,
      majorInvestors: undefined as unknown as IntelligencePayload['majorInvestors'],
      investorOwnershipHistory: undefined,
    };

    const html = renderToStaticMarkup(
      React.createElement(
        LanguageProvider,
        null,
        React.createElement(
          CmsProvider,
          { siteContent: {}, siteFeatures: {} },
          React.createElement(MarketIntelligenceCentre, {
            intelligence: partialIntel,
            plans: DEFAULT_PLANS,
          })
        )
      )
    );

    expect(html).toContain('Tesla Live Stock Chart');
    expect(html).toContain('MAJOR INVESTORS – TESLA &amp; SPACEX');
  });
});
