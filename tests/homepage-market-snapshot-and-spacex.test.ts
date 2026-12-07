import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Homepage } from '../src/components/Homepage';
import { CmsProvider } from '../src/lib/cmsContext';
import { LanguageProvider } from '../src/lib/i18n';
import { DEFAULT_PLANS, DEFAULT_PLATFORM_SETTINGS } from '../src/lib/firestoreBootstrap';
import { buildCentralizedIntelligence } from '../server/marketData';
import { IntelligencePayload, InvestmentPlan } from '../src/types';

function renderHomepage(options: {
  intelligence: IntelligencePayload | null;
  plans?: InvestmentPlan[];
}): string {
  return renderToStaticMarkup(
    React.createElement(
      LanguageProvider,
      null,
      React.createElement(
        CmsProvider,
        { siteContent: {}, siteFeatures: {} },
        React.createElement(Homepage, {
          settings: DEFAULT_PLATFORM_SETTINGS,
          plans: options.plans ?? DEFAULT_PLANS,
          intelligence: options.intelligence,
          isAuthenticatedCustomer: false,
          isAuthenticatedAdmin: false,
          onOpenAuth: () => {},
          onGoCustomerDashboard: () => {},
          onGoAdminPortal: () => {},
        })
      )
    )
  );
}

describe('Homepage Market Snapshot, Tesla Live Price & SpaceX Equity Mandate', () => {
  it('preserves Market Snapshot with verified Tesla (NASDAQ: TSLA) and SpaceX (NASDAQ: SPCX · Nasdaq-100) public listings', () => {
    const baseIntel = buildCentralizedIntelligence() as unknown as IntelligencePayload;
    const intel: IntelligencePayload = {
      ...baseIntel,
      teslaMarket: {
        ...baseIntel.teslaMarket,
        quote: {
          ...baseIntel.teslaMarket.quote,
          configured: true,
          symbol: 'TSLA',
          exchange: 'NASDAQ',
          price: 410.65,
          previousClose: 424.76,
          change: -14.11,
          percentChange: -3.32,
          isMarketOpen: false,
          isStale: false,
          dataMode: 'delayed',
          providerTimestamp: '2026-12-04',
          fetchedAt: '2026-12-05T21:11:31.204Z',
        },
      },
      spacexMarket: {
        ...baseIntel.spacexMarket,
        quote: {
          ...baseIntel.spacexMarket.quote,
          configured: true,
          symbol: 'SPCX',
          exchange: 'NASDAQ',
          price: 178.4,
          previousClose: 174.1,
          change: 4.3,
          percentChange: 2.47,
          ipoPrice: 135,
          ipoDate: '2026-06-12',
          isMarketOpen: false,
          isStale: false,
          dataMode: 'delayed',
          providerTimestamp: '2026-12-04',
          fetchedAt: '2026-12-05T21:11:31.204Z',
        },
      },
    };

    const html = renderHomepage({ intelligence: intel });

    expect(html).toContain('data-testid="market-snapshot"');
    expect(html).toContain('data-testid="market-snapshot-tesla"');
    expect(html).toContain('data-testid="market-snapshot-spacex"');

    // Tesla verified quote fields + clear Current Market Price vs IPO Price distinction
    expect(html).toContain('Tesla, Inc.');
    expect(html).toContain('NASDAQ: TSLA');
    expect(html).toContain('Current Market Price');
    expect(html).toContain('$410.65');
    expect(html).toContain('-$14.11 (-3.32%)');
    expect(html).toContain('Prev Close · Delayed · Dec 4, 2026');
    expect(html).toContain('IPO Price:');
    expect(html).toContain('$1.13');

    // SpaceX accurately presented as publicly traded on Nasdaq (NASDAQ: SPCX · Nasdaq-100, IPO June 12, 2026)
    expect(html).toContain('SpaceX');
    expect(html).toContain('NASDAQ: SPCX');
    expect(html).toContain('$178.40');
    expect(html).toContain('+$4.30 (+2.47%)');
    expect(html).toContain('$135.00');
    expect(html).toContain('Jun 12, 2026 · Nasdaq-100');
    expect(html).not.toMatch(/Privately Held/i);
  });

  it('never displays $0 or blank when Tesla or SpaceX quotes are missing, zero, or loading', () => {
    const extractMarketSnapshotHtml = (fullHtml: string) => {
      const start = fullHtml.indexOf('data-testid="market-snapshot"');
      const end = fullHtml.indexOf('id="mandate-strip"', start);
      return start >= 0 ? fullHtml.slice(start, end > start ? end : start + 4000) : '';
    };

    // Loading state (intelligence = null)
    const loadingSnapshot = extractMarketSnapshotHtml(renderHomepage({ intelligence: null }));
    expect(loadingSnapshot).toContain('Loading verified NASDAQ: TSLA quote...');
    expect(loadingSnapshot).toContain('Loading verified NASDAQ: SPCX quote...');
    expect(loadingSnapshot).not.toContain('$0.00');
    expect(loadingSnapshot).not.toContain('$0');
    expect(loadingSnapshot).not.toMatch(/Privately Held/i);

    // Zero / missing price with no previousClose -> honest unavailable message
    const baseIntel = buildCentralizedIntelligence() as unknown as IntelligencePayload;
    const emptyQuoteIntel: IntelligencePayload = {
      ...baseIntel,
      teslaMarket: {
        ...baseIntel.teslaMarket,
        quote: {
          ...baseIntel.teslaMarket.quote,
          configured: false,
          price: 0,
          previousClose: null,
          high: null,
          low: null,
          fiftyTwoWeekHigh: null,
          fiftyTwoWeekLow: null,
          change: null,
          percentChange: null,
        },
        series: [],
      },
      spacexMarket: {
        ...baseIntel.spacexMarket,
        quote: {
          ...baseIntel.spacexMarket.quote,
          configured: false,
          price: null,
          previousClose: null,
          high: null,
          low: null,
          fiftyTwoWeekHigh: null,
          fiftyTwoWeekLow: null,
          change: null,
          percentChange: null,
        },
        series: [],
      },
    };
    const fullUnavailableHtml = renderHomepage({ intelligence: emptyQuoteIntel });
    const unavailableSnapshot = extractMarketSnapshotHtml(fullUnavailableHtml);
    expect(unavailableSnapshot).toContain('Verified market quote temporarily unavailable');
    expect(unavailableSnapshot).not.toContain('$0.00');
    expect(unavailableSnapshot).not.toContain('$0');

    // Market Intelligence charts must also never display $0.00 for missing price/high/low stats
    const intelStart = fullUnavailableHtml.indexOf('id="intelligence"');
    const intelSlice = intelStart >= 0 ? fullUnavailableHtml.slice(intelStart, intelStart + 16000) : '';
    expect(intelSlice).toContain('Unavailable');
    expect(intelSlice).not.toContain('$0.00');

    // Fallback to previousClose when live price is unavailable
    const prevCloseIntel: IntelligencePayload = {
      ...baseIntel,
      teslaMarket: {
        ...baseIntel.teslaMarket,
        quote: {
          ...baseIntel.teslaMarket.quote,
          configured: false,
          price: null,
          previousClose: 424.76,
          change: null,
          percentChange: null,
          providerTimestamp: '2026-12-04',
        },
      },
    };
    const prevCloseHtml = renderHomepage({ intelligence: prevCloseIntel });
    expect(prevCloseHtml).toContain('$424.76');
    expect(prevCloseHtml).toContain('Prev Close · Delayed · Dec 4, 2026');
  });

  it('renders the SpaceX Equity Mandate (NASDAQ: SPCX) directly underneath the Tesla Equity Mandate with preserved financial limits', () => {
    const intel = buildCentralizedIntelligence() as unknown as IntelligencePayload;
    const legacyPlans: InvestmentPlan[] = DEFAULT_PLANS.map((p) =>
      p.code === 'OMP' ? { ...p, name: 'SpaceX Orbital Mandate' } : p
    );

    const html = renderHomepage({ intelligence: intel, plans: legacyPlans });

    const teslaIdx = html.indexOf('data-testid="equity-mandate-tesla"');
    const spacexIdx = html.indexOf('data-testid="equity-mandate-spacex"');
    expect(teslaIdx).toBeGreaterThan(-1);
    expect(spacexIdx).toBeGreaterThan(teslaIdx);

    // Both mandates present with complete matching fields
    expect(html).toContain('Tesla Equity Mandate');
    expect(html).toContain('SpaceX Equity Mandate');
    expect(html).toContain('Tesla, Inc. · Public Equity · NASDAQ: TSLA');
    expect(html).toContain('SpaceX · Public Equity · NASDAQ: SPCX');
    expect(html).toContain('Invest Now (TMS)');
    expect(html).toContain('Invest Now (OMP)');

    // Financial limits and fees preserved unchanged
    expect(html).toContain('$500.00');
    expect(html).toContain('$250,000.00');
    expect(html).toContain('1.5%');
    expect(html).toContain('$1,000.00');
    expect(html).toContain('$500,000.00');
    expect(html).toContain('2%');
    expect(html).toContain('Investment amount for Tesla Equity Mandate');
    expect(html).toContain('Investment amount for SpaceX Equity Mandate');
  });
});
