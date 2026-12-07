import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { buildCentralizedIntelligence } from '../server/marketData';
import {
  classifyVerificationTier,
  groupAndFilterMajorInvestors,
  MajorInvestorsDirectory,
} from '../src/components/MajorInvestorsDirectory';
import { Homepage } from '../src/components/Homepage';
import { MarketIntelligenceCentre } from '../src/components/MarketIntelligenceCentre';
import { LanguageProvider } from '../src/lib/i18n';
import { CmsProvider } from '../src/lib/cmsContext';
import { DEFAULT_PLANS, DEFAULT_PLATFORM_SETTINGS } from '../src/lib/firestoreBootstrap';
import {
  INVESTOR_PROFILE_CATALOG,
  resolveInvestorKey,
} from '../src/lib/investorBrandRegistry';
import { IntelligencePayload } from '../src/types';

describe('Combined Tesla & SpaceX Major Investors Dashboard', () => {
  const intel = buildCentralizedIntelligence() as unknown as IntelligencePayload;

  it('restores all four original individual investor photographs in the central brand registry', () => {
    const individualKeys = ['elon_musk', 'gwynne_shotwell', 'robyn_denholm', 'kimbal_musk'] as const;
    for (const key of individualKeys) {
      const profile = INVESTOR_PROFILE_CATALOG[key];
      expect(profile).toBeDefined();
      expect(profile.portraitSrc).toBeTruthy();
      expect(typeof profile.portraitSrc).toBe('string');
      expect(profile.organization.length).toBeGreaterThan(3);
      expect(profile.historicalNote.length).toBeGreaterThan(20);
    }

    // Confirm all four individuals exist in majorInvestorsStore so their portraits render in the directory
    const investorKeys = new Set(intel.majorInvestors.map((i) => resolveInvestorKey(i.investor_name)));
    for (const key of individualKeys) {
      expect(investorKeys.has(key)).toBe(true);
    }
  });

  it('supports all four required filters (All, Tesla, SpaceX, Both Companies) inside ONE unified directory', () => {
    const allRes = groupAndFilterMajorInvestors({
      investors: intel.majorInvestors,
      companyTab: 'all',
      ownershipFilter: 'all',
      searchQuery: '',
      teslaPriceUsd: 400,
      spacexPriceUsd: 135,
    });

    const teslaRes = groupAndFilterMajorInvestors({
      investors: intel.majorInvestors,
      companyTab: 'tesla',
      ownershipFilter: 'all',
      searchQuery: '',
      teslaPriceUsd: 400,
      spacexPriceUsd: 135,
    });

    const spacexRes = groupAndFilterMajorInvestors({
      investors: intel.majorInvestors,
      companyTab: 'spacex',
      ownershipFilter: 'all',
      searchQuery: '',
      teslaPriceUsd: 400,
      spacexPriceUsd: 135,
    });

    const bothRes = groupAndFilterMajorInvestors({
      investors: intel.majorInvestors,
      companyTab: 'both',
      ownershipFilter: 'all',
      searchQuery: '',
      teslaPriceUsd: 400,
      spacexPriceUsd: 135,
    });

    // Deduplicated unique count across both companies
    expect(allRes.counts.all).toBe(allRes.cards.length);
    expect(allRes.counts.all).toBeGreaterThanOrEqual(13);

    // Tesla filter only includes Tesla-affiliated investors
    expect(teslaRes.cards.length).toBe(allRes.counts.tesla);
    expect(teslaRes.cards.every((c) => c.companies.includes('tesla'))).toBe(true);

    // SpaceX filter only includes SpaceX-affiliated investors (including Gwynne Shotwell)
    expect(spacexRes.cards.length).toBe(allRes.counts.spacex);
    expect(spacexRes.cards.every((c) => c.companies.includes('spacex'))).toBe(true);
    expect(spacexRes.cards.some((c) => c.key === 'gwynne_shotwell')).toBe(true);

    // Both Companies filter includes Elon Musk, Kimbal Musk, and Fidelity (dual-company records)
    expect(bothRes.cards.length).toBe(allRes.counts.both);
    expect(bothRes.cards.length).toBeGreaterThanOrEqual(3);
    expect(
      bothRes.cards.every(
        (c) => c.companies.includes('tesla') && c.companies.includes('spacex')
      )
    ).toBe(true);
    const bothKeys = bothRes.cards.map((c) => c.key);
    expect(bothKeys).toContain('elon_musk');
    expect(bothKeys).toContain('kimbal_musk');
    expect(bothKeys).toContain('fidelity');
  });

  it('clearly separates Verified Public Filings from Reported / Historical records without inventing share values', () => {
    const elonTesla = intel.majorInvestors.find(
      (i) => i.company_id === 'tesla' && resolveInvestorKey(i.investor_name) === 'elon_musk'
    );
    const gwynneSpacex = intel.majorInvestors.find(
      (i) => i.company_id === 'spacex' && resolveInvestorKey(i.investor_name) === 'gwynne_shotwell'
    );
    const foundersFund = intel.majorInvestors.find(
      (i) => i.company_id === 'spacex' && resolveInvestorKey(i.investor_name) === 'founders_fund'
    );

    expect(elonTesla).toBeDefined();
    expect(classifyVerificationTier(elonTesla!).tier).toBe('verified');
    expect(classifyVerificationTier(elonTesla!).label).toBe('Verified Public Filing');

    expect(gwynneSpacex).toBeDefined();
    expect(gwynneSpacex!.shares_held).toBeNull();
    expect(gwynneSpacex!.market_value_usd).toBeNull();
    expect(classifyVerificationTier(gwynneSpacex!).tier).toBe('historical_reported');

    expect(foundersFund).toBeDefined();
    expect(foundersFund!.shares_held).toBeNull();
    expect(foundersFund!.market_value_usd).toBeNull();
    expect(classifyVerificationTier(foundersFund!).tier).toBe('historical_reported');
  });

  it('renders the exact title MAJOR INVESTORS – TESLA & SPACEX with all four filter controls and restored portraits', () => {
    const html = renderToStaticMarkup(
      React.createElement(MajorInvestorsDirectory, {
        investors: intel.majorInvestors,
        ownershipHistory: intel.investorOwnershipHistory,
        teslaPriceUsd: 400,
        spacexPriceUsd: 135,
      })
    );

    expect(html).toContain('MAJOR INVESTORS – TESLA &amp; SPACEX');
    expect(html).toContain('All Investors');
    expect(html).toContain('Tesla Investors');
    expect(html).toContain('SpaceX Investors');
    expect(html).toContain('Both Companies');
    expect(html).toContain('Gwynne Shotwell');
    expect(html).toContain('Elon Musk');
    expect(html).toContain('Robyn M. Denholm');
    expect(html).toContain('Kimbal Musk');
    expect(html).toContain('Verified Filing');
    expect(html).toContain('Reported / Historical');
  });

  it('renders ONLY ONE combined Major Investors dashboard on the public Homepage while preserving Tesla & SpaceX charts', () => {
    const html = renderToStaticMarkup(
      React.createElement(
        LanguageProvider,
        null,
        React.createElement(
          CmsProvider,
          { siteContent: {}, siteFeatures: {} },
          React.createElement(Homepage, {
            settings: DEFAULT_PLATFORM_SETTINGS,
            plans: DEFAULT_PLANS,
            intelligence: intel,
            isAuthenticatedCustomer: false,
            isAuthenticatedAdmin: false,
            onOpenAuth: () => {},
            onGoCustomerDashboard: () => {},
            onGoAdminPortal: () => {},
          })
        )
      )
    );

    const dashboardMatches = html.match(/data-testid="combined-major-investors-dashboard"/g) || [];
    expect(dashboardMatches).toHaveLength(1);

    const titleMatches = html.match(/MAJOR INVESTORS – TESLA &amp; SPACEX/g) || [];
    expect(titleMatches).toHaveLength(1);

    // Ensure Tesla, SpaceX, and Combined charts remain completely intact
    expect(html).toContain('Tesla Live Stock Chart');
    expect(html).toContain('SpaceX Live Stock Chart');
    expect(html).toContain('Combined Tesla &amp; SpaceX Live Chart');
  });

  it('renders ONE combined Major Investors dashboard inside MarketIntelligenceCentre when used in the Customer Dashboard', () => {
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
          })
        )
      )
    );

    const dashboardMatches = html.match(/data-testid="combined-major-investors-dashboard"/g) || [];
    expect(dashboardMatches).toHaveLength(1);
    expect(html).toContain('MAJOR INVESTORS – TESLA &amp; SPACEX');
  });
});
