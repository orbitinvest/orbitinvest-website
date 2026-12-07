import React, { useMemo, useState } from 'react';
import {
  Building2,
  Calendar,
  ChevronRight,
  Clock,
  ExternalLink,
  FileText,
  Info,
  MapPin,
  Search,
  ShieldCheck,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  InvestorOwnershipHistoryRecord,
  MajorInvestorRecord,
  MarketIntelligenceAdminConfig,
} from '../types';
import {
  getInvestorProfileMeta,
  InvestorAvatarMark,
  resolveInvestorKey,
} from '../lib/investorBrandRegistry';
import { formatCurrency } from '../lib/api';

export type InvestorCompanyFilter = 'all' | 'tesla' | 'spacex' | 'both';
export type InvestorOwnershipFilter = 'all' | 'direct' | 'institutional';

function safeUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function formatCompactMoney(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val) || val <= 0) return 'Not Disclosed';
  if (val >= 1e12) return `$${(val / 1e12).toFixed(2)}T`;
  if (val >= 1e9) return `$${(val / 1e9).toFixed(1)}B`;
  if (val >= 1e6) return `$${(val / 1e6).toFixed(1)}M`;
  return formatCurrency(val);
}

function formatCompactShares(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val) || val <= 0) return 'Not Disclosed';
  if (val >= 1e9) return `${(val / 1e9).toFixed(2)}B shares`;
  if (val >= 1e6) return `${(val / 1e6).toFixed(1)}M shares`;
  return `${val.toLocaleString('en-US')} shares`;
}

function isDirectIndividual(inv: MajorInvestorRecord): boolean {
  if (inv.investor_category === 'individual_insider') return true;
  const meta = getInvestorProfileMeta(inv.investor_name);
  return meta.ownershipClass === 'direct_insider';
}

export interface VerificationTierInfo {
  tier: 'verified' | 'historical_reported' | 'estimated' | 'not_disclosed';
  label: string;
  shortLabel: string;
  textClass: string;
}

export function classifyVerificationTier(rec: MajorInvestorRecord): VerificationTierInfo {
  if (rec.verification_status === 'verified' && rec.disclosure_tier === 'confirmed') {
    return {
      tier: 'verified',
      label: 'Verified Public Filing',
      shortLabel: 'Verified Filing',
      textClass: 'text-emerald-400',
    };
  }
  if (rec.verification_status === 'estimate' || rec.disclosure_tier === 'unverified') {
    return {
      tier: 'estimated',
      label: 'Estimated / Unverified Record',
      shortLabel: 'Estimated',
      textClass: 'text-amber-300',
    };
  }
  if (rec.verification_status === 'not_disclosed') {
    return {
      tier: 'not_disclosed',
      label: 'Stake Not Publicly Disclosed',
      shortLabel: 'Not Disclosed',
      textClass: 'text-slate-400',
    };
  }
  return {
    tier: 'historical_reported',
    label: 'Reported / Historical Disclosure',
    shortLabel: 'Reported / Historical',
    textClass: 'text-sky-300',
  };
}

export interface AggregatedInvestorCard {
  key: string;
  primaryRecord: MajorInvestorRecord;
  records: MajorInvestorRecord[];
  companies: Array<'tesla' | 'spacex'>;
  totalEstimatedValueUsd: number;
  combinedPercentLabel: string;
  isDirect: boolean;
  hasVerifiedFiling: boolean;
  hasHistoricalOnly: boolean;
  featuredRank: number;
}

export function computeInvestorRecordValue(
  rec: MajorInvestorRecord,
  liveTsla: number | null,
  liveSpcx: number | null
): number {
  const activePrice = rec.company_id === 'tesla' ? liveTsla : liveSpcx;
  if (rec.shares_held && rec.shares_held > 0 && activePrice !== null) {
    return rec.shares_held * activePrice;
  }
  return rec.market_value_usd && rec.market_value_usd > 0 ? rec.market_value_usd : 0;
}

/**
 * Always groups published investor records across Tesla & SpaceX first so every
 * investor reflects their true company affiliation ('tesla', 'spacex', or both),
 * then applies company scope, ownership type, and search filtering.
 */
export function groupAndFilterMajorInvestors(params: {
  investors: MajorInvestorRecord[];
  companyTab: InvestorCompanyFilter;
  ownershipFilter: InvestorOwnershipFilter;
  searchQuery: string;
  teslaPriceUsd: number | null;
  spacexPriceUsd: number | null;
  adminConfig?: MarketIntelligenceAdminConfig;
}): {
  cards: AggregatedInvestorCard[];
  counts: Record<InvestorCompanyFilter, number>;
} {
  const {
    investors,
    companyTab,
    ownershipFilter,
    searchQuery,
    teslaPriceUsd,
    spacexPriceUsd,
    adminConfig,
  } = params;

  const published = investors.filter((inv) => inv && inv.publication_status === 'published');
  const featuredOrder = adminConfig?.featuredInvestorKeys || [];
  const overrides = adminConfig?.investorMediaOverrides || {};

  // Group all published records by canonical investor key first
  const grouped = new Map<string, MajorInvestorRecord[]>();
  for (const rec of published) {
    const key = resolveInvestorKey(rec.investor_name);
    const list = grouped.get(key) || [];
    list.push(rec);
    grouped.set(key, list);
  }

  const allUnified: AggregatedInvestorCard[] = Array.from(grouped.entries()).map(([key, recs]) => {
    // Keep Tesla first then SpaceX in deterministic order
    const orderedRecs = recs.slice().sort((a, b) => {
      if (a.company_id === b.company_id) return (a.sort_order || 0) - (b.sort_order || 0);
      return a.company_id === 'tesla' ? -1 : 1;
    });

    const totalVal = orderedRecs.reduce(
      (acc, r) => acc + computeInvestorRecordValue(r, teslaPriceUsd, spacexPriceUsd),
      0
    );
    const companies: Array<'tesla' | 'spacex'> = [];
    if (orderedRecs.some((r) => r.company_id === 'tesla')) companies.push('tesla');
    if (orderedRecs.some((r) => r.company_id === 'spacex')) companies.push('spacex');

    const primary =
      orderedRecs
        .slice()
        .sort(
          (a, b) =>
            computeInvestorRecordValue(b, teslaPriceUsd, spacexPriceUsd) -
              computeInvestorRecordValue(a, teslaPriceUsd, spacexPriceUsd) ||
            (a.sort_order || 0) - (b.sort_order || 0)
        )[0] || orderedRecs[0];

    const customOrder = overrides[key]?.order;
    const featIdx = featuredOrder.indexOf(key);
    const rank =
      typeof customOrder === 'number'
        ? customOrder
        : featIdx >= 0
        ? featIdx
        : 100 + (primary.sort_order || 0);

    const hasVerifiedFiling = orderedRecs.some(
      (r) => classifyVerificationTier(r).tier === 'verified'
    );
    const hasHistoricalOnly = !hasVerifiedFiling;

    const pctLabel =
      orderedRecs.length === 1
        ? primary.ownership_percent
        : orderedRecs
            .map((r) => `${r.company_id === 'tesla' ? 'TSLA' : 'SPCX'}: ${r.ownership_percent}`)
            .join(' · ');

    return {
      key,
      primaryRecord: primary,
      records: orderedRecs,
      companies,
      totalEstimatedValueUsd: totalVal,
      combinedPercentLabel: pctLabel,
      isDirect: orderedRecs.some((r) => isDirectIndividual(r)),
      hasVerifiedFiling,
      hasHistoricalOnly,
      featuredRank: rank,
    };
  });

  // Compute live counts across the 4 required scopes (respecting type & search filters)
  const matchesTypeAndSearch = (card: AggregatedInvestorCard): boolean => {
    if (ownershipFilter === 'direct' && !card.isDirect) return false;
    if (ownershipFilter === 'institutional' && card.isDirect) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      const meta = getInvestorProfileMeta(card.primaryRecord.investor_name || '');
      const hay = [
        meta.canonicalName,
        meta.shortName,
        meta.organization,
        meta.roleOrSector,
        meta.biography,
        meta.historicalNote,
        ...card.companies,
        ...card.records.map((r) => `${r.investor_name} ${r.investor_type} ${r.shareholding_or_value}`),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    }
    return true;
  };

  const baseFiltered = allUnified.filter(matchesTypeAndSearch);

  const counts: Record<InvestorCompanyFilter, number> = {
    all: baseFiltered.length,
    tesla: baseFiltered.filter((c) => c.companies.includes('tesla')).length,
    spacex: baseFiltered.filter((c) => c.companies.includes('spacex')).length,
    both: baseFiltered.filter(
      (c) => c.companies.includes('tesla') && c.companies.includes('spacex')
    ).length,
  };

  const scoped = baseFiltered
    .filter((card) => {
      if (companyTab === 'tesla') return card.companies.includes('tesla');
      if (companyTab === 'spacex') return card.companies.includes('spacex');
      if (companyTab === 'both') {
        return card.companies.includes('tesla') && card.companies.includes('spacex');
      }
      return true;
    })
    .sort(
      (a, b) =>
        a.featuredRank - b.featuredRank ||
        b.totalEstimatedValueUsd - a.totalEstimatedValueUsd ||
        a.primaryRecord.investor_name.localeCompare(b.primaryRecord.investor_name)
    );

  return { cards: scoped, counts };
}

function CompanyLabels({ companies }: { companies: Array<'tesla' | 'spacex'> }) {
  const hasTesla = companies.includes('tesla');
  const hasSpacex = companies.includes('spacex');

  return (
    <div className="flex flex-wrap items-center gap-1.5" aria-label="Associated companies">
      {hasTesla && (
        <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold tracking-wider uppercase border border-slate-600/70 bg-[#121621] text-slate-100">
          Tesla
        </span>
      )}
      {hasSpacex && (
        <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold tracking-wider uppercase border border-amber-500/45 bg-amber-500/10 text-amber-300">
          SpaceX
        </span>
      )}
      {hasTesla && hasSpacex && (
        <span className="text-[10px] font-mono text-slate-400">· Both</span>
      )}
    </div>
  );
}

export function MajorInvestorsDirectory({
  investors = [],
  ownershipHistory = [],
  teslaPriceUsd,
  spacexPriceUsd,
  adminConfig,
  embedded = false,
}: {
  investors?: MajorInvestorRecord[];
  ownershipHistory?: InvestorOwnershipHistoryRecord[];
  teslaPriceUsd?: number | null;
  spacexPriceUsd?: number | null;
  adminConfig?: MarketIntelligenceAdminConfig;
  embedded?: boolean;
}) {
  const safeInvestors = useMemo(
    () => (Array.isArray(investors) ? investors : []),
    [investors]
  );
  const safeOwnershipHistory = useMemo(
    () => (Array.isArray(ownershipHistory) ? ownershipHistory : []),
    [ownershipHistory]
  );

  const [companyTab, setCompanyTab] = useState<InvestorCompanyFilter>('all');
  const [ownershipFilter, setOwnershipFilter] = useState<InvestorOwnershipFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedInvestor, setSelectedInvestor] = useState<AggregatedInvestorCard | null>(null);

  const liveTsla =
    typeof teslaPriceUsd === 'number' && Number.isFinite(teslaPriceUsd) && teslaPriceUsd > 0
      ? teslaPriceUsd
      : null;
  const liveSpcx =
    typeof spacexPriceUsd === 'number' && Number.isFinite(spacexPriceUsd) && spacexPriceUsd > 0
      ? spacexPriceUsd
      : null;

  const { cards, counts } = useMemo(
    () =>
      groupAndFilterMajorInvestors({
        investors: safeInvestors,
        companyTab,
        ownershipFilter,
        searchQuery,
        teslaPriceUsd: liveTsla,
        spacexPriceUsd: liveSpcx,
        adminConfig,
      }),
    [safeInvestors, companyTab, ownershipFilter, searchQuery, liveTsla, liveSpcx, adminConfig]
  );

  const selectedHistory = useMemo(() => {
    if (!selectedInvestor) return [];
    const baseKey = resolveInvestorKey(selectedInvestor.primaryRecord.investor_name);
    return safeOwnershipHistory
      .filter((h) => h && resolveInvestorKey(h.investor_name || '') === baseKey)
      .sort((a, b) => (b.reporting_date || '').localeCompare(a.reporting_date || ''));
  }, [selectedInvestor, safeOwnershipHistory]);

  return (
    <section
      data-testid="combined-major-investors-dashboard"
      className={`${
        embedded ? '' : 'rounded-2xl border border-[#1E2330] bg-[#080A0F] p-5 sm:p-7'
      } space-y-6`}
    >
      {/* Unified Header */}
      <div className="space-y-4 border-b border-[#1A1F2C] pb-5">
        <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
          <div className="space-y-1.5 max-w-3xl">
            <div className="flex items-center gap-2 text-amber-400">
              <Users className="h-4 w-4 shrink-0" />
              <span className="font-mono text-[11px] uppercase tracking-[0.16em] font-semibold">
                Unified Shareholder &amp; Institutional Registry
              </span>
            </div>
            <h2 className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight">
              MAJOR INVESTORS – TESLA &amp; SPACEX
            </h2>
            <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
              One combined directory of documented Tesla (NASDAQ: TSLA) and SpaceX (NASDAQ: SPCX) insiders, board directors, and institutional investors. Verified SEC filings are explicitly separated from reported and historical pre-IPO records.
            </p>
          </div>

          <div className="font-mono tabular-nums text-[11px] text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-white font-semibold">{counts.all} Investors</span>
            <span className="text-slate-600">·</span>
            <span>{counts.tesla} Tesla</span>
            <span className="text-slate-600">·</span>
            <span>{counts.spacex} SpaceX</span>
            <span className="text-slate-600">·</span>
            <span className="text-amber-300">{counts.both} Both Companies</span>
          </div>
        </div>

        {/* 4 Required Company Filters + Type Filter + Search */}
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
          <div
            role="tablist"
            aria-label="Filter major investors by company"
            className="flex flex-wrap items-center gap-1.5 bg-[#05070B] border border-[#1E2330] rounded-xl p-1"
          >
            {(
              [
                { id: 'all', label: 'All Investors', count: counts.all },
                { id: 'tesla', label: 'Tesla Investors', count: counts.tesla },
                { id: 'spacex', label: 'SpaceX Investors', count: counts.spacex },
                { id: 'both', label: 'Both Companies', count: counts.both },
              ] as const
            ).map((tab) => {
              const active = companyTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setCompanyTab(tab.id)}
                  className={`min-h-[38px] px-3 sm:px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer inline-flex items-center gap-1.5 ${
                    active
                      ? 'bg-[#191E2A] text-amber-300 font-semibold border border-amber-500/40'
                      : 'text-slate-400 hover:text-white border border-transparent'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`font-mono tabular-nums text-[10px] ${
                      active ? 'text-amber-200' : 'text-slate-500'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
            <div className="inline-flex items-center bg-[#05070B] border border-[#1E2330] rounded-xl p-1">
              {(
                [
                  { id: 'all', label: 'All Types' },
                  { id: 'direct', label: 'Individuals' },
                  { id: 'institutional', label: 'Institutions' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setOwnershipFilter(f.id)}
                  className={`min-h-[36px] px-3 py-1.5 text-xs rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                    ownershipFilter === f.id
                      ? 'bg-[#191E2A] text-white font-semibold'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="relative min-w-[220px] flex-1 sm:flex-initial">
              <Search className="h-3.5 w-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search investor or organization..."
                aria-label="Search major investors"
                className="w-full min-h-[40px] pl-8 pr-3 py-2 text-xs rounded-xl border border-[#1E2330] bg-[#05070B] text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-500/50"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Verification Transparency Strip */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-slate-400 bg-[#0B0E16] border border-[#1A202E] rounded-xl px-4 py-2.5">
        <div className="flex items-start sm:items-center gap-2">
          <Info className="h-3.5 w-3.5 text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
          <span>
            <strong className="text-slate-200 font-medium">Verification Standard:</strong> Tesla Form 4 / 13F-HR and SpaceX IPO Class A/B governance records are marked{' '}
            <span className="text-emerald-400 font-medium">Verified Filing</span>. Legacy pre-IPO backers and executives without itemized public share counts are marked{' '}
            <span className="text-sky-300 font-medium">Reported / Historical</span> and never displayed as estimated valuations.
          </span>
        </div>
      </div>

      {/* Unified Investor Cards Grid */}
      {cards.length === 0 ? (
        <div className="py-12 text-center text-xs text-slate-400 border border-[#1A1F2C] rounded-xl bg-[#07090E]">
          No investors match the active filter criteria.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {cards.map((card) => {
            const baseKey = resolveInvestorKey(card.primaryRecord.investor_name);
            const meta = getInvestorProfileMeta(card.primaryRecord.investor_name);
            const override = adminConfig?.investorMediaOverrides?.[baseKey];
            const primaryTier = classifyVerificationTier(card.primaryRecord);

            // Pick the focal record matching the selected company tab when possible
            const focusedRecord =
              companyTab === 'tesla' || companyTab === 'spacex'
                ? card.records.find((r) => r.company_id === companyTab) || card.primaryRecord
                : card.primaryRecord;
            const focusedTier = classifyVerificationTier(focusedRecord);
            const focusedVal =
              companyTab === 'tesla' || companyTab === 'spacex'
                ? computeInvestorRecordValue(focusedRecord, liveTsla, liveSpcx)
                : card.totalEstimatedValueUsd;

            const descriptionPreview =
              override?.bio?.trim() || focusedRecord.shareholding_or_value || meta.biography;

            return (
              <button
                key={card.key}
                type="button"
                onClick={() => setSelectedInvestor(card)}
                className="group text-left rounded-xl border border-[#1D2230] bg-[#0C0F16] hover:bg-[#111520] hover:border-amber-500/45 p-5 flex flex-col justify-between gap-4 transition-colors cursor-pointer"
              >
                <div className="space-y-3.5">
                  {/* Top Row: Photo/Emblem + Identity + Company Labels */}
                  <div className="flex items-start gap-3.5">
                    <InvestorAvatarMark
                      investorName={card.primaryRecord.investor_name}
                      customImageUrl={override?.imageUrl}
                      size="md"
                      align="left"
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <CompanyLabels companies={card.companies} />
                      <h3 className="font-display text-base font-bold text-white group-hover:text-amber-300 transition-colors leading-snug">
                        {meta.canonicalName}
                      </h3>
                      <p className="text-xs text-slate-300 line-clamp-1">{meta.organization}</p>
                      <p className="text-[11px] text-slate-500 line-clamp-1">{meta.roleOrSector}</p>
                    </div>
                  </div>

                  {/* Verified Shareholding / Ownership Metrics */}
                  <div className="rounded-lg border border-[#191E2B] bg-[#080A10] px-3.5 py-2.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[10px] font-mono uppercase tracking-wider">
                      <span className={focusedTier.textClass}>{focusedTier.shortLabel}</span>
                      <span className="text-slate-500">
                        {card.isDirect ? 'Individual / Insider' : 'Institutional / Fund'}
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between gap-3 font-mono tabular-nums">
                      <span className="text-xs font-semibold text-white line-clamp-1">
                        {companyTab === 'all' && card.records.length === 2
                          ? card.combinedPercentLabel
                          : focusedRecord.ownership_percent}
                      </span>
                      {focusedVal > 0 && (
                        <span className="text-xs font-bold text-amber-300 shrink-0">
                          {formatCompactMoney(focusedVal)}
                        </span>
                      )}
                    </div>
                    {focusedRecord.shares_held ? (
                      <p className="text-[11px] font-mono tabular-nums text-slate-400">
                        {formatCompactShares(focusedRecord.shares_held)} · {focusedRecord.filing_form}
                      </p>
                    ) : (
                      <p className="text-[11px] font-mono text-slate-500 line-clamp-1">
                        {focusedRecord.filing_form || focusedRecord.source_name}
                      </p>
                    )}
                  </div>

                  {/* Description & Historical Context */}
                  <div className="space-y-2">
                    <p className="text-xs text-slate-300 leading-relaxed line-clamp-2">
                      {descriptionPreview}
                    </p>
                    <p className="text-[11px] text-slate-500 leading-relaxed line-clamp-2 flex items-start gap-1.5">
                      <Clock className="h-3 w-3 text-slate-500 shrink-0 mt-0.5" />
                      <span>{meta.historicalNote}</span>
                    </p>
                  </div>
                </div>

                {/* Footer Cue */}
                <div className="pt-3 border-t border-[#181D29] flex items-center justify-between text-[11px]">
                  <span className="font-mono text-slate-500">
                    {primaryTier.tier === 'verified' ? 'SEC EDGAR Verified' : 'Reported Record'} ·{' '}
                    {focusedRecord.reporting_date}
                  </span>
                  <span className="inline-flex items-center gap-1 font-medium text-amber-300 group-hover:translate-x-0.5 transition-transform">
                    Profile &amp; History
                    <ChevronRight className="h-3.5 w-3.5" />
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* INVESTOR FULL PROFILE MODAL */}
      {selectedInvestor && (() => {
        const baseKey = resolveInvestorKey(selectedInvestor.primaryRecord.investor_name);
        const meta = getInvestorProfileMeta(selectedInvestor.primaryRecord.investor_name);
        const override = adminConfig?.investorMediaOverrides?.[baseKey];
        const biography = override?.bio?.trim() || meta.biography;

        return (
          <div
            className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
            role="dialog"
            aria-modal="true"
            aria-label={`${meta.canonicalName} Investor Profile`}
          >
            <div className="w-full max-w-2xl rounded-2xl border border-[#262C3C] bg-[#0B0D13] p-5 sm:p-6 space-y-6 my-auto max-h-[92vh] overflow-y-auto">
              {/* Top Profile Banner */}
              <div className="flex items-start justify-between gap-4 border-b border-[#1C212E] pb-5">
                <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                  <InvestorAvatarMark
                    investorName={selectedInvestor.primaryRecord.investor_name}
                    customImageUrl={override?.imageUrl}
                    size="lg"
                    align="left"
                  />
                  <div className="space-y-1.5">
                    <CompanyLabels companies={selectedInvestor.companies} />
                    <h3 className="font-display text-xl font-bold text-white">
                      {meta.canonicalName}
                    </h3>
                    <p className="text-xs text-amber-300 font-medium">
                      {meta.organization} · {meta.roleOrSector}
                    </p>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400">
                      <span className="inline-flex items-center gap-1">
                        {selectedInvestor.isDirect ? (
                          <UserCheck className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <Building2 className="h-3.5 w-3.5 text-slate-300" />
                        )}
                        {selectedInvestor.isDirect
                          ? 'Direct Individual / Insider'
                          : 'Institutional Asset Manager / Fund'}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5 text-slate-500" />
                        {meta.headquarters}
                      </span>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedInvestor(null)}
                  className="p-2 rounded-lg border border-[#262C3C] bg-[#111520] text-slate-300 hover:text-white cursor-pointer shrink-0"
                  aria-label="Close investor profile"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Investor Description & Historical Context */}
              <div className="grid grid-cols-1 gap-4">
                <div className="space-y-1.5">
                  <h4 className="text-[11px] uppercase tracking-wider font-mono text-slate-500">
                    Investor Overview &amp; Organization Profile
                  </h4>
                  <p className="text-sm text-slate-300 leading-relaxed">{biography}</p>
                </div>

                <div className="rounded-xl border border-[#1B202E] bg-[#07090E] p-4 space-y-1.5">
                  <h4 className="text-[11px] uppercase tracking-wider font-mono text-slate-500 flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5 text-amber-400" />
                    Relevant Historical Context
                  </h4>
                  <p className="text-xs text-slate-300 leading-relaxed">{meta.historicalNote}</p>
                </div>
              </div>

              {/* Position Breakdown across Tesla & SpaceX */}
              <div className="space-y-3">
                <h4 className="text-[11px] uppercase tracking-wider font-mono text-slate-500">
                  Disclosed Shareholding &amp; Ownership Records
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {selectedInvestor.records.map((rec) => {
                    const liveVal = computeInvestorRecordValue(rec, liveTsla, liveSpcx);
                    const href = safeUrl(rec.source_url);
                    const tierInfo = classifyVerificationTier(rec);
                    return (
                      <div
                        key={`pos-${rec.id}-${rec.company_id}`}
                        className="rounded-xl border border-[#1E2330] bg-[#07090E] p-4 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <span className="font-display text-sm font-bold text-white block">
                              {rec.company_id === 'tesla'
                                ? 'Tesla (NASDAQ: TSLA)'
                                : 'SpaceX (NASDAQ: SPCX)'}
                            </span>
                            <span className={`font-mono text-[10px] uppercase tracking-wider ${tierInfo.textClass}`}>
                              {tierInfo.label}
                            </span>
                          </div>
                        </div>

                        <div className="font-mono text-xs font-bold text-amber-300">
                          {rec.ownership_percent}
                        </div>

                        <div className="grid grid-cols-2 gap-2 text-xs font-mono tabular-nums pt-1">
                          <div>
                            <span className="text-[10px] text-slate-500 block">
                              {liveVal > 0 ? 'Disclosed Position Value' : 'Position Value'}
                            </span>
                            <span className="text-white font-semibold">
                              {formatCompactMoney(liveVal)}
                            </span>
                          </div>
                          <div>
                            <span className="text-[10px] text-slate-500 block">Disclosed Shares</span>
                            <span className="text-slate-200">
                              {formatCompactShares(rec.shares_held)}
                            </span>
                          </div>
                        </div>

                        <div className="text-[11px] text-slate-400 space-y-1.5 pt-2 border-t border-[#181D29]">
                          <p>{rec.shareholding_or_value}</p>
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                            <span className="inline-flex items-center gap-1 text-slate-500 font-mono">
                              <Calendar className="h-3 w-3" />
                              {rec.reporting_date}
                            </span>
                            {href && (
                              <a
                                href={href}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-amber-300 hover:underline font-medium"
                              >
                                <FileText className="h-3 w-3" />
                                {rec.filing_form || 'Source Record'}
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Historical Ownership Timeline */}
              <div className="space-y-2.5">
                <h4 className="text-[11px] uppercase tracking-wider font-mono text-slate-500">
                  Historical Ownership &amp; Milestone Timeline
                </h4>
                {selectedHistory.length === 0 ? (
                  <p className="text-xs text-slate-400 rounded-lg border border-[#1B202E] bg-[#07090E] p-3.5">
                    Latest documented disclosure recorded on{' '}
                    <span className="font-mono text-slate-200">
                      {selectedInvestor.primaryRecord.reporting_date}
                    </span>{' '}
                    via {selectedInvestor.primaryRecord.source_name}.
                  </p>
                ) : (
                  <div className="rounded-lg border border-[#1B202E] bg-[#07090E] overflow-x-auto">
                    <table className="w-full text-xs font-mono tabular-nums min-w-[480px]">
                      <thead>
                        <tr className="border-b border-[#1B202E] text-slate-500">
                          <th className="py-2 px-3 text-start">Date</th>
                          <th className="py-2 px-3 text-start">Company</th>
                          <th className="py-2 px-3 text-start">Disclosure / Milestone</th>
                          <th className="py-2 px-3 text-end">Stake</th>
                          <th className="py-2 px-3 text-end">Change</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#141824]">
                        {selectedHistory.map((h) => {
                          const href = safeUrl(h.source_url);
                          const delta = h.shares_delta;
                          return (
                            <tr key={h.id} className="hover:bg-[#0F131D]">
                              <td className="py-2 px-3 text-slate-300 whitespace-nowrap">
                                {h.reporting_date}
                              </td>
                              <td className="py-2 px-3 text-white uppercase">
                                {h.company_id === 'tesla' ? 'Tesla' : 'SpaceX'}
                              </td>
                              <td className="py-2 px-3">
                                {href ? (
                                  <a
                                    href={href}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-amber-300 hover:underline inline-flex items-center gap-1"
                                  >
                                    {h.filing_form}
                                    <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                                  </a>
                                ) : (
                                  <span className="text-slate-300">{h.filing_form}</span>
                                )}
                              </td>
                              <td className="py-2 px-3 text-end text-white">{h.ownership_percent}</td>
                              <td
                                className={`py-2 px-3 text-end whitespace-nowrap ${
                                  delta && delta > 0
                                    ? 'text-emerald-400'
                                    : delta && delta < 0
                                    ? 'text-red-400'
                                    : 'text-slate-500'
                                }`}
                              >
                                {delta === null || delta === undefined
                                  ? h.disclosure_tier === 'historical'
                                    ? 'Historical'
                                    : 'Baseline'
                                  : `${delta > 0 ? '+' : ''}${formatCompactShares(Math.abs(delta))}`}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-[#1B202E] text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                  Sourced from official SEC EDGAR filings &amp; documented corporate disclosures
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedInvestor(null)}
                  className="px-4 py-2 rounded-lg bg-[#171C28] text-white font-medium hover:bg-[#202738] cursor-pointer"
                >
                  Close Profile
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </section>
  );
}
