import React, { useMemo, useState } from 'react';
import {
  Building2,
  Calendar,
  ExternalLink,
  FileText,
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
  if (val === null || val === undefined || !Number.isFinite(val) || val <= 0) return '—';
  if (val >= 1e12) return `$${(val / 1e12).toFixed(2)}T`;
  if (val >= 1e9) return `$${(val / 1e9).toFixed(1)}B`;
  if (val >= 1e6) return `$${(val / 1e6).toFixed(1)}M`;
  return formatCurrency(val);
}

function formatCompactShares(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val) || val <= 0) return '—';
  if (val >= 1e9) return `${(val / 1e9).toFixed(2)}B shares`;
  if (val >= 1e6) return `${(val / 1e6).toFixed(1)}M shares`;
  return `${val.toLocaleString('en-US')} shares`;
}

function isDirectIndividual(inv: MajorInvestorRecord): boolean {
  if (inv.investor_category === 'individual_insider') return true;
  const meta = getInvestorProfileMeta(inv.investor_name);
  return meta.ownershipClass === 'direct_insider';
}

interface AggregatedInvestorCard {
  key: string;
  primaryRecord: MajorInvestorRecord;
  records: MajorInvestorRecord[];
  companies: Array<'tesla' | 'spacex'>;
  totalEstimatedValueUsd: number;
  combinedPercentLabel: string;
  isDirect: boolean;
  featuredRank: number;
}

export function MajorInvestorsDirectory({
  investors,
  ownershipHistory = [],
  teslaPriceUsd,
  spacexPriceUsd,
  adminConfig,
  embedded = false,
}: {
  investors: MajorInvestorRecord[];
  ownershipHistory?: InvestorOwnershipHistoryRecord[];
  teslaPriceUsd?: number | null;
  spacexPriceUsd?: number | null;
  adminConfig?: MarketIntelligenceAdminConfig;
  embedded?: boolean;
}) {
  const [companyTab, setCompanyTab] = useState<'all' | 'tesla' | 'spacex'>('all');
  const [ownershipFilter, setOwnershipFilter] = useState<'all' | 'direct' | 'institutional'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedInvestor, setSelectedInvestor] = useState<AggregatedInvestorCard | null>(null);

  const liveTsla = teslaPriceUsd && teslaPriceUsd > 0 ? teslaPriceUsd : 413.73;
  const liveSpcx = spacexPriceUsd && spacexPriceUsd > 0 ? spacexPriceUsd : 141.09;

  const computeRecordValue = (rec: MajorInvestorRecord): number => {
    if (rec.shares_held && rec.shares_held > 0) {
      return rec.shares_held * (rec.company_id === 'tesla' ? liveTsla : liveSpcx);
    }
    return rec.market_value_usd && rec.market_value_usd > 0 ? rec.market_value_usd : 0;
  };

  const cards = useMemo<AggregatedInvestorCard[]>(() => {
    const filteredRaw = investors.filter((inv) => {
      if (inv.publication_status !== 'published') return false;
      if (companyTab !== 'all' && inv.company_id !== companyTab) return false;
      const direct = isDirectIndividual(inv);
      if (ownershipFilter === 'direct' && !direct) return false;
      if (ownershipFilter === 'institutional' && direct) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const meta = getInvestorProfileMeta(inv.investor_name);
        return (
          inv.investor_name.toLowerCase().includes(q) ||
          inv.investor_type.toLowerCase().includes(q) ||
          inv.company_id.toLowerCase().includes(q) ||
          meta.roleOrSector.toLowerCase().includes(q)
        );
      }
      return true;
    });

    const featuredOrder = adminConfig?.featuredInvestorKeys || [];
    const overrides = adminConfig?.investorMediaOverrides || {};

    if (companyTab !== 'all') {
      return filteredRaw
        .map((rec) => {
          const key = resolveInvestorKey(rec.investor_name);
          const customOrder = overrides[key]?.order;
          const featIdx = featuredOrder.indexOf(key);
          const rank =
            typeof customOrder === 'number'
              ? customOrder
              : featIdx >= 0
              ? featIdx
              : 100 + (rec.sort_order || 0);
          return {
            key: `${key}_${rec.company_id}`,
            primaryRecord: rec,
            records: [rec],
            companies: [rec.company_id],
            totalEstimatedValueUsd: computeRecordValue(rec),
            combinedPercentLabel: rec.ownership_percent,
            isDirect: isDirectIndividual(rec),
            featuredRank: rank,
          };
        })
        .sort((a, b) => a.featuredRank - b.featuredRank || b.totalEstimatedValueUsd - a.totalEstimatedValueUsd);
    }

    // Merge multi-company shareholders (e.g., Elon Musk, BlackRock, Vanguard, Fidelity, State Street) in "All" view
    const grouped = new Map<string, MajorInvestorRecord[]>();
    for (const rec of filteredRaw) {
      const key = resolveInvestorKey(rec.investor_name);
      const list = grouped.get(key) || [];
      list.push(rec);
      grouped.set(key, list);
    }

    return Array.from(grouped.entries())
      .map(([key, recs]) => {
        const totalVal = recs.reduce((acc, r) => acc + computeRecordValue(r), 0);
        const companies = Array.from(new Set(recs.map((r) => r.company_id))) as Array<'tesla' | 'spacex'>;
        const primary = recs.slice().sort((a, b) => computeRecordValue(b) - computeRecordValue(a))[0];
        const customOrder = overrides[key]?.order;
        const featIdx = featuredOrder.indexOf(key);
        const rank =
          typeof customOrder === 'number'
            ? customOrder
            : featIdx >= 0
            ? featIdx
            : 100 + (primary.sort_order || 0);

        const pctLabel =
          recs.length === 1
            ? primary.ownership_percent
            : recs
                .map((r) => `${r.company_id === 'tesla' ? 'TSLA' : 'SPCX'} ${r.ownership_percent}`)
                .join(' · ');

        return {
          key,
          primaryRecord: primary,
          records: recs,
          companies,
          totalEstimatedValueUsd: totalVal,
          combinedPercentLabel: pctLabel,
          isDirect: isDirectIndividual(primary),
          featuredRank: rank,
        };
      })
      .sort((a, b) => a.featuredRank - b.featuredRank || b.totalEstimatedValueUsd - a.totalEstimatedValueUsd);
  }, [investors, companyTab, ownershipFilter, searchQuery, liveTsla, liveSpcx, adminConfig]);

  const selectedHistory = useMemo(() => {
    if (!selectedInvestor) return [];
    const baseKey = resolveInvestorKey(selectedInvestor.primaryRecord.investor_name);
    return ownershipHistory
      .filter((h) => resolveInvestorKey(h.investor_name) === baseKey)
      .sort((a, b) => b.reporting_date.localeCompare(a.reporting_date));
  }, [selectedInvestor, ownershipHistory]);

  return (
    <section
      className={`${
        embedded ? '' : 'rounded-xl border border-[#1E212B] bg-[#0B0C10] p-5 sm:p-6'
      } space-y-5`}
    >
      {/* Header & Filter Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-[#191C24] pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <Users className="h-5 w-5 text-amber-400" />
            <h2 className="font-display text-lg sm:text-xl font-bold text-white tracking-tight">
              Major Investors &amp; Shareholders — Tesla &amp; SpaceX
            </h2>
          </div>
          <p className="text-xs text-slate-400">
            Verified SEC Form 4, Schedule 13D/G, 13F-HR, and SpaceX NASDAQ IPO beneficial ownership disclosures. Values dynamically adjust with live TSLA &amp; SPCX share prices.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center bg-[#06070A] border border-[#1E212B] rounded-lg p-0.5">
            {(
              [
                { id: 'all', label: 'All Major' },
                { id: 'tesla', label: 'Tesla (TSLA)' },
                { id: 'spacex', label: 'SpaceX (SPCX)' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCompanyTab(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  companyTab === tab.id
                    ? 'bg-[#1D202A] text-amber-300 font-semibold border border-amber-500/35'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="inline-flex items-center bg-[#06070A] border border-[#1E212B] rounded-lg p-0.5">
            {(
              [
                { id: 'all', label: 'All Types' },
                { id: 'direct', label: 'Direct Insiders' },
                { id: 'institutional', label: 'Institutional & Funds' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setOwnershipFilter(f.id)}
                className={`px-2.5 py-1.5 text-xs rounded-md transition-colors cursor-pointer ${
                  ownershipFilter === f.id
                    ? 'bg-[#1D202A] text-white font-semibold'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="relative min-w-[200px]">
            <Search className="h-3.5 w-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search investor or firm..."
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-[#1E212B] bg-[#06070A] text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-500/50"
            />
          </div>
        </div>
      </div>

      {/* Investor Cards Grid — Matching Dark Obsidian Executive Aesthetic */}
      {cards.length === 0 ? (
        <div className="py-10 text-center text-xs text-slate-400 border border-[#191C24] rounded-xl bg-[#07080B]">
          No shareholders match the active filter criteria.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3.5">
          {cards.map((card) => {
            const baseKey = resolveInvestorKey(card.primaryRecord.investor_name);
            const meta = getInvestorProfileMeta(card.primaryRecord.investor_name);
            const override = adminConfig?.investorMediaOverrides?.[baseKey];
            const affiliationLabel =
              card.companies.length === 2
                ? 'Tesla & SpaceX'
                : card.companies[0] === 'tesla'
                ? 'Tesla (TSLA)'
                : 'SpaceX (SPCX)';

            return (
              <button
                key={card.key}
                type="button"
                onClick={() => setSelectedInvestor(card)}
                className="group text-center rounded-xl border border-[#1D2029] bg-[#0E1015] hover:bg-[#13161E] hover:border-amber-500/45 p-4 flex flex-col justify-between gap-3 transition-all cursor-pointer"
              >
                <div className="space-y-2.5">
                  <InvestorAvatarMark
                    investorName={card.primaryRecord.investor_name}
                    customImageUrl={override?.imageUrl}
                    size="md"
                  />
                  <div>
                    <h3 className="font-display text-sm font-bold text-white group-hover:text-amber-300 transition-colors line-clamp-1">
                      {meta.shortName}
                    </h3>
                    <p className="text-[11px] text-slate-400 mt-0.5">{affiliationLabel}</p>
                    <p className="text-[10px] font-mono text-slate-500 mt-0.5">
                      {card.isDirect ? 'Direct Ownership' : 'Institutional / Fund'}
                    </p>
                  </div>
                </div>

                <div className="pt-2.5 border-t border-[#1A1D26] space-y-1">
                  <div className="flex items-center justify-center gap-2 font-mono tabular-nums text-xs">
                    <span className="font-bold text-white">
                      {card.records.length === 1
                        ? card.primaryRecord.ownership_percent
                        : card.primaryRecord.ownership_percent}
                    </span>
                    <span className="text-slate-600">|</span>
                    <span className="font-semibold text-amber-300">
                      {formatCompactMoney(card.totalEstimatedValueUsd)}
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-500 line-clamp-1">
                    {card.records.length === 2
                      ? card.combinedPercentLabel
                      : card.primaryRecord.filing_form || card.primaryRecord.source_name}
                  </p>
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
            aria-label={`${meta.canonicalName} Shareholder Profile`}
          >
            <div className="w-full max-w-2xl rounded-2xl border border-[#262A36] bg-[#0B0C10] p-6 space-y-6 my-auto max-h-[92vh] overflow-y-auto">
              {/* Top Profile Banner */}
              <div className="flex items-start justify-between gap-4 border-b border-[#1B1E26] pb-5">
                <div className="flex items-center gap-4">
                  <InvestorAvatarMark
                    investorName={selectedInvestor.primaryRecord.investor_name}
                    customImageUrl={override?.imageUrl}
                    size="lg"
                  />
                  <div className="space-y-1">
                    <h3 className="font-display text-xl font-bold text-white">
                      {meta.canonicalName}
                    </h3>
                    <p className="text-xs text-amber-300 font-medium">{meta.roleOrSector}</p>
                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
                      <span className="inline-flex items-center gap-1">
                        {selectedInvestor.isDirect ? (
                          <UserCheck className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <Building2 className="h-3.5 w-3.5 text-slate-300" />
                        )}
                        {selectedInvestor.isDirect
                          ? 'Direct Individual / Insider Ownership'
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
                  className="p-2 rounded-lg border border-[#262A36] bg-[#11131A] text-slate-300 hover:text-white cursor-pointer"
                  aria-label="Close investor profile"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Biography */}
              <div className="space-y-1.5">
                <h4 className="text-[11px] uppercase tracking-wider font-mono text-slate-500">
                  Investor Overview &amp; Governance Profile
                </h4>
                <p className="text-sm text-slate-300 leading-relaxed">{biography}</p>
              </div>

              {/* Position Breakdown across Tesla & SpaceX */}
              <div className="space-y-3">
                <h4 className="text-[11px] uppercase tracking-wider font-mono text-slate-500">
                  Verified Disclosed Equity Positions
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {selectedInvestor.records.map((rec) => {
                    const liveVal = computeRecordValue(rec);
                    const href = safeUrl(rec.source_url);
                    return (
                      <div
                        key={`pos-${rec.id}-${rec.company_id}`}
                        className="rounded-xl border border-[#1E212B] bg-[#07080B] p-4 space-y-2.5"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-display text-sm font-bold text-white">
                            {rec.company_id === 'tesla' ? 'Tesla (NASDAQ: TSLA)' : 'SpaceX (NASDAQ: SPCX)'}
                          </span>
                          <span className="font-mono text-xs font-bold text-amber-300">
                            {rec.ownership_percent}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-2 text-xs font-mono tabular-nums pt-1">
                          <div>
                            <span className="text-[10px] text-slate-500 block">Est. Position Value</span>
                            <span className="text-white font-semibold">{formatCompactMoney(liveVal)}</span>
                          </div>
                          <div>
                            <span className="text-[10px] text-slate-500 block">Disclosed Shares</span>
                            <span className="text-slate-200">{formatCompactShares(rec.shares_held)}</span>
                          </div>
                        </div>
                        <div className="text-[11px] text-slate-400 space-y-1 pt-2 border-t border-[#181B23]">
                          <p>{rec.shareholding_or_value}</p>
                          <div className="flex items-center justify-between pt-1">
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
                                {rec.filing_form || 'SEC Filing'}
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

              {/* Historical Ownership Changes */}
              <div className="space-y-2.5">
                <h4 className="text-[11px] uppercase tracking-wider font-mono text-slate-500">
                  Historical Ownership &amp; Filing Timeline
                </h4>
                {selectedHistory.length === 0 ? (
                  <p className="text-xs text-slate-500 rounded-lg border border-[#191C24] bg-[#07080B] p-3.5">
                    Latest verified filing recorded on {selectedInvestor.primaryRecord.reporting_date} via{' '}
                    {selectedInvestor.primaryRecord.source_name}.
                  </p>
                ) : (
                  <div className="rounded-lg border border-[#191C24] bg-[#07080B] overflow-hidden">
                    <table className="w-full text-xs font-mono tabular-nums">
                      <thead>
                        <tr className="border-b border-[#191C24] text-slate-500">
                          <th className="py-2 px-3 text-start">Date</th>
                          <th className="py-2 px-3 text-start">Asset</th>
                          <th className="py-2 px-3 text-start">Filing</th>
                          <th className="py-2 px-3 text-end">Stake</th>
                          <th className="py-2 px-3 text-end">Share Change</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#14171F]">
                        {selectedHistory.map((h) => {
                          const href = safeUrl(h.source_url);
                          const delta = h.shares_delta;
                          return (
                            <tr key={h.id} className="hover:bg-[#0E1016]">
                              <td className="py-2 px-3 text-slate-300">{h.reporting_date}</td>
                              <td className="py-2 px-3 text-white uppercase">
                                {h.company_id === 'tesla' ? 'TSLA' : 'SPCX'}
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
                                    <ExternalLink className="h-2.5 w-2.5" />
                                  </a>
                                ) : (
                                  <span className="text-slate-300">{h.filing_form}</span>
                                )}
                              </td>
                              <td className="py-2 px-3 text-end text-white">{h.ownership_percent}</td>
                              <td
                                className={`py-2 px-3 text-end ${
                                  delta && delta > 0
                                    ? 'text-emerald-400'
                                    : delta && delta < 0
                                    ? 'text-red-400'
                                    : 'text-slate-500'
                                }`}
                              >
                                {delta === null || delta === undefined
                                  ? 'Baseline'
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

              <div className="flex items-center justify-between pt-2 border-t border-[#191C24] text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                  Sourced from official SEC EDGAR filings &amp; public ownership disclosures
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedInvestor(null)}
                  className="px-4 py-1.5 rounded-lg bg-[#161922] text-white font-medium hover:bg-[#1E222E] cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </section>
  );
}
