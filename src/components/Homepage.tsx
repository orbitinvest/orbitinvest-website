import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  ShieldCheck,
  Mail,
  Phone,
  Clock,
  Menu,
  X,
  Lock,
  Building2,
  Rocket,
  FileText,
  Landmark,
  Sparkles,
} from 'lucide-react';
import {
  IntelligencePayload,
  InvestmentPlan,
  PlatformSettings,
  SiteContentRecord,
  SiteFeatureRecord,
} from '../types';
import { formatCurrency, formatMarketPrice } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { useCms } from '../lib/cmsContext';
import { CmsAnnouncementBanner, CmsCustomSectionBlock } from './CmsBlocks';
import { LanguageDropdown } from './LanguageDropdown';
import {
  OrbitInvestWordmark,
  SpaceXLogo,
  TeslaLogo,
  SafeAssetImage,
  CmsBackgroundLayer,
  CmsOptionalBanner,
} from './BrandMarks';
import { OrderedCategoriesSection } from './OrderedCategoriesSection';
import { IntelligenceHub, MajorInvestorsShowcase } from './IntelligenceHub';
import { resolveInvestorKey } from '../lib/investorBrandRegistry';

interface HomepageProps {
  settings: PlatformSettings;
  plans: InvestmentPlan[];
  intelligence: IntelligencePayload | null;
  siteContent?: Record<string, SiteContentRecord>;
  siteFeatures?: Record<string, SiteFeatureRecord>;
  isAuthenticatedCustomer: boolean;
  isAuthenticatedAdmin: boolean;
  onOpenAuth: (mode: 'login' | 'register', queuedPlan?: { planCode: string; amount: number }) => void;
  onGoCustomerDashboard: (queuedPlan?: { planCode: string; amount: number }) => void;
  onGoAdminPortal: () => void;
}

const DEFAULT_HERO_TITLES = new Set([
  'Intelligence-Driven Investing. A Clearer View of Global Markets.',
  'Invest · Grow · Prosper across Tesla, SpaceX, and structured investment strategies.',
  'Direct institutional access to Aerospace & Electric Mobility equity.',
]);

const DEFAULT_HERO_SUBTITLES = new Set([
  'Explore financial intelligence, market developments and investment opportunities through a unified digital platform designed to support informed financial decision-making.',
  'ORBITINVEST connects independent market research, SEC EDGAR filings, and verified portfolio administration across publicly traded Tesla equity, privately held SpaceX developments, and eight structured investment strategies.',
]);

const DEFAULT_ABOUT_TITLES = new Set([
  'Independent research, transparent custody, and structured portfolio discipline.',
]);

const DEFAULT_ABOUT_BODIES = new Set([
  'ORBITINVEST is an independent investment intelligence and portfolio administration platform providing verified deposit accounting, clear separation between publicly traded Tesla (TSLA) shares and privately held SpaceX equity, and eight distinct allocation strategies.',
  'ORBITINVEST is an independent investment intelligence and portfolio administration platform built to provide transparent research, clear distinction between publicly traded and privately held companies, and verified deposit accounting.',
]);

type SnapshotQuoteLike = IntelligencePayload['teslaMarket']['quote'] | undefined | null;

function formatSnapshotDateLabel(rawTimestamp?: string | null): string | null {
  if (!rawTimestamp) return null;
  const trimmed = rawTimestamp.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const parsed = new Date(`${trimmed}T12:00:00Z`);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'UTC',
      });
    }
    return trimmed;
  }
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    return `${parsed.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'UTC',
      hour12: false,
    })} UTC`;
  }
  return trimmed;
}

function formatSignedDollarChange(value: number): string {
  const absFormatted = formatCurrency(Math.abs(value));
  return value >= 0 ? `+${absFormatted}` : `-${absFormatted}`;
}

function resolveSnapshotQuoteDisplay(
  quote: SnapshotQuoteLike,
  defaults?: { ipoPrice?: number; ipoDate?: string }
) {
  const ipoPrice =
    quote && typeof quote.ipoPrice === 'number' && Number.isFinite(quote.ipoPrice) && quote.ipoPrice > 0
      ? quote.ipoPrice
      : defaults?.ipoPrice && defaults.ipoPrice > 0
        ? defaults.ipoPrice
        : null;
  const ipoDateLabel = formatSnapshotDateLabel(quote?.ipoDate || defaults?.ipoDate || null);

  if (!quote) {
    return {
      hasPrice: false,
      price: null as number | null,
      change: null as number | null,
      percentChange: null as number | null,
      priceLabel: 'Current Market Price',
      statusLabel: '',
      updatedLabel: null as string | null,
      isLive: false,
      ipoPrice,
      ipoDateLabel,
    };
  }

  const rawPrice =
    typeof quote.price === 'number' && Number.isFinite(quote.price) && quote.price > 0
      ? quote.price
      : null;
  const rawPrevClose =
    typeof quote.previousClose === 'number' && Number.isFinite(quote.previousClose) && quote.previousClose > 0
      ? quote.previousClose
      : null;

  const effectivePrice = rawPrice ?? rawPrevClose;
  if (effectivePrice === null) {
    return {
      hasPrice: false,
      price: null as number | null,
      change: null as number | null,
      percentChange: null as number | null,
      priceLabel: 'Current Market Price',
      statusLabel: '',
      updatedLabel: null as string | null,
      isLive: false,
      ipoPrice,
      ipoDateLabel,
    };
  }

  const usingPrevCloseFallback = rawPrice === null && rawPrevClose !== null;
  const change = usingPrevCloseFallback
    ? null
    : typeof quote.change === 'number' && Number.isFinite(quote.change)
      ? quote.change
      : rawPrevClose !== null
        ? Number((effectivePrice - rawPrevClose).toFixed(2))
        : null;

  const percentChange = usingPrevCloseFallback
    ? null
    : typeof quote.percentChange === 'number' && Number.isFinite(quote.percentChange)
      ? quote.percentChange
      : change !== null && rawPrevClose !== null
        ? Number(((change / rawPrevClose) * 100).toFixed(2))
        : null;

  const isLive = Boolean(
    quote.isMarketOpen && quote.dataMode === 'live' && !quote.isStale && !usingPrevCloseFallback
  );
  const priceLabel = isLive ? 'Current Market Price' : 'Current Market Price · Close';
  const statusLabel = isLive
    ? 'Live'
    : quote.dataMode === 'reference_post_ipo'
      ? 'Delayed Reference'
      : 'Prev Close · Delayed';

  const timestampSource = isLive
    ? quote.fetchedAt || quote.providerTimestamp
    : quote.providerTimestamp || quote.fetchedAt;
  const updatedLabel = formatSnapshotDateLabel(timestampSource);

  return {
    hasPrice: true,
    price: effectivePrice,
    change,
    percentChange,
    priceLabel,
    statusLabel,
    updatedLabel,
    isLive,
    ipoPrice,
    ipoDateLabel,
  };
}

export function Homepage({
  settings,
  plans,
  intelligence,
  siteContent = {},
  siteFeatures = {},
  isAuthenticatedCustomer,
  isAuthenticatedAdmin,
  onOpenAuth,
  onGoCustomerDashboard,
  onGoAdminPortal,
}: HomepageProps) {
  const { language, setLanguage, t } = useI18n();
  const cms = useCms();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const visiblePlans = plans.filter(
    (p) =>
      p.category_group === 'tesla' ||
      p.category_group === 'spacex' ||
      p.category_group === 'combined' ||
      p.category_group === 'strategy'
  );

  // Resolves CMS published/preview override first; empty string ('') means intentionally removed with zero trace
  const resolveCopy = (key: string, fallbackText: string): string => {
    const override = cms.getExplicitOverride(key);
    if (override !== null) {
      if (override === '') return '';
      return key.startsWith('brand.') ? override : cms.applyRenames(override);
    }
    const rec = siteContent[key];
    if (rec && rec.isPublished && typeof rec.content === 'string') {
      if (rec.content.trim() === '') return '';
      return key.startsWith('brand.') ? rec.content : cms.applyRenames(rec.content);
    }
    return key.startsWith('brand.') ? fallbackText : cms.applyRenames(fallbackText);
  };

  const isFeatureOn = (key: string, defaultOn = true): boolean => {
    if (siteFeatures[key]) return siteFeatures[key].enabled;
    return cms.isFeatureEnabled(key, defaultOn);
  };

  const brandName = resolveCopy('brand.company.name', settings.company_name || 'ORBITINVEST');
  const brandTagline = resolveCopy('brand.company.tagline', t('tagline'));

  // Use CMS published/preview text -> custom platformSettings -> localized translation fallback
  const resolvedHeroTitle = resolveCopy(
    'homepage.hero.title',
    DEFAULT_HERO_TITLES.has((settings.hero_title || '').trim())
      ? t('heroTitle')
      : settings.hero_title
  );
  const resolvedHeroSubtitle = resolveCopy(
    'homepage.hero.subtitle',
    DEFAULT_HERO_SUBTITLES.has((settings.hero_subtitle || '').trim())
      ? t('heroSubtitle')
      : settings.hero_subtitle
  );
  const resolvedAboutTitle = resolveCopy(
    'homepage.about.title',
    DEFAULT_ABOUT_TITLES.has((settings.about_title || '').trim())
      ? t('aboutTitle')
      : settings.about_title
  );
  const resolvedAboutBody = resolveCopy(
    'homepage.about.body',
    DEFAULT_ABOUT_BODIES.has((settings.about_body || '').trim())
      ? t('aboutBody')
      : settings.about_body
  );

  const marketIntelligenceEnabled =
    isFeatureOn('market_intelligence', true) &&
    cms.isBlockVisible('feature.market_intelligence', true);
  const languageSwitcherEnabled = cms.isBlockVisible('feature.language_switcher', true);
  const showTestOptionA = cms.isBlockVisible('feature.test_promo_option_a', false);
  const showTestOptionB = cms.isBlockVisible('feature.test_promo_option_b', false);

  const visitorSections = cms.getSections('visitor');
  const hasDedicatedInvestorsSection = visitorSections.some(
    (sec) => sec.kind === 'builtin' && sec.builtinKey === 'investors' && sec.visible
  );

  const tslaQuote = intelligence?.teslaMarket?.quote;
  const spcxQuote = intelligence?.spacexMarket?.quote;
  const filingsCount = intelligence?.teslaSecFilings?.filings?.length || 0;
  const investorCount = useMemo(() => {
    const list = intelligence?.majorInvestors || [];
    const keys = new Set<string>();
    for (const inv of list) {
      if (inv && inv.publication_status === 'published') {
        keys.add(resolveInvestorKey(inv.investor_name));
      }
    }
    return keys.size;
  }, [intelligence?.majorInvestors]);

  const handleSelectInvest = (planCode: string, amount: number) => {
    if (isAuthenticatedCustomer) {
      onGoCustomerDashboard({ planCode, amount });
    } else {
      onOpenAuth('register', { planCode, amount });
    }
  };

  const navLinks = cms
    .getOrderedBlocks('visitor_nav', [
      { id: 'nav.overview', href: '#top', key: 'visitor.nav.overview', label: resolveCopy('visitor.nav.overview', t('navOverview')) },
      { id: 'nav.opportunities', href: '#opportunities', key: 'visitor.nav.opportunities', label: resolveCopy('visitor.nav.opportunities', t('navOpportunities')) },
      { id: 'nav.intelligence', href: '#intelligence', key: 'visitor.nav.intelligence', label: resolveCopy('visitor.nav.intelligence', t('navIntelligence')) },
      { id: 'nav.investors', href: '#investors', key: 'visitor.nav.investors', label: resolveCopy('visitor.nav.investors', t('navInvestors')) },
      { id: 'nav.how_it_works', href: '#how-it-works', key: 'visitor.nav.how_it_works', label: resolveCopy('visitor.nav.how_it_works', t('navHowItWorks')) },
      { id: 'nav.about', href: '#about', key: 'visitor.nav.about', label: resolveCopy('visitor.nav.about', t('navAbout')) },
      { id: 'nav.support', href: '#support', key: 'visitor.nav.support', label: resolveCopy('visitor.nav.support', t('navSupport')) },
    ])
    .filter((link) => cms.isBlockVisible(link.id, true) && link.label.trim().length > 0);

  const signInLabel = resolveCopy('visitor.header.sign_in', t('clientLogin'));
  const createAccountLabel = resolveCopy('visitor.header.create_account', t('registerAccount'));
  const dashboardCtaLabel = resolveCopy('visitor.header.dashboard_cta', t('investorDashboard'));
  const adminCtaLabel = resolveCopy('visitor.header.admin_cta', t('adminConsole'));

  const renderBuiltinSection = (builtinKey?: string) => {
    switch (builtinKey) {
      case 'hero': {
        const heroEyebrow = resolveCopy('visitor.hero.eyebrow', t('visitorOverviewBadge'));
        const heroExploreLabel = resolveCopy('visitor.hero.cta_secondary', t('explorePlans'));
        const heroPortalLabel = isAuthenticatedCustomer
          ? dashboardCtaLabel
          : resolveCopy('visitor.hero.cta_primary', t('accessInvestorPortal'));

        const showExploreBtn = cms.isBlockVisible('hero.cta_explore', true) && heroExploreLabel.trim().length > 0;
        const showPortalBtn = cms.isBlockVisible('hero.cta_portal', true) && heroPortalLabel.trim().length > 0;
        const showRegisterBtn =
          !isAuthenticatedCustomer &&
          cms.isBlockVisible('hero.cta_register', true) &&
          createAccountLabel.trim().length > 0;
        const showBrandLogos = cms.isBlockVisible('hero.brand_logos', true);
        const showComplianceNote = cms.isBlockVisible('hero.compliance_note', true);

        const showMediaCard = cms.isBlockVisible('hero.media_card', true);
        const showSnapTesla = cms.isBlockVisible('hero.snapshot_tesla', true);
        const showSnapSpacex = cms.isBlockVisible('hero.snapshot_spacex', true);
        const showMarketSnapshot =
          cms.isBlockVisible('hero.market_snapshot', true) && (showSnapTesla || showSnapSpacex);
        const showRightColumn = showMediaCard || showMarketSnapshot;

        const hasAnyCta = showExploreBtn || showPortalBtn || showRegisterBtn;
        const hasLeftColumnContent =
          heroEyebrow.trim().length > 0 ||
          resolvedHeroTitle.trim().length > 0 ||
          resolvedHeroSubtitle.trim().length > 0 ||
          hasAnyCta ||
          showBrandLogos ||
          showComplianceNote;

        if (!hasLeftColumnContent && !showRightColumn) return null;

        return (
          <section key="builtin_hero" id="top" className="relative overflow-hidden bg-[#060D1F] text-white border-b border-[#1A2B4F]">
            <CmsBackgroundLayer slotKey="bg_homepage_hero" />
            <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-16">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
                {/* Left Executive Column */}
                {hasLeftColumnContent && (
                  <div className={`${showRightColumn ? 'lg:col-span-6' : 'lg:col-span-12'} flex flex-col justify-center`}>
                    {heroEyebrow.trim() && (
                      <div
                        data-cms-key="visitor.hero.eyebrow"
                        className="inline-flex items-center gap-2 text-xs font-semibold tracking-wider text-amber-400 uppercase mb-3"
                      >
                        <Landmark className="h-3.5 w-3.5 shrink-0" />
                        <span>{heroEyebrow}</span>
                      </div>
                    )}

                    {resolvedHeroTitle.trim() && (
                      <h1
                        data-cms-key="homepage.hero.title"
                        className="font-display text-[clamp(2rem,3.8vw,3.15rem)] font-bold leading-[1.12] tracking-tight text-white [text-wrap:balance] mb-4"
                      >
                        {resolvedHeroTitle}
                      </h1>
                    )}

                    {resolvedHeroSubtitle.trim() && (
                      <p
                        data-cms-key="homepage.hero.subtitle"
                        className="text-sm sm:text-base text-slate-300 leading-relaxed max-w-xl mb-6"
                      >
                        {resolvedHeroSubtitle}
                      </p>
                    )}

                    {hasAnyCta && (
                      <div className="flex flex-wrap items-center gap-3">
                        {showExploreBtn && (
                          <a
                            href="#opportunities"
                            data-cms-key="visitor.hero.cta_secondary"
                            className="inline-flex items-center gap-2 px-5 py-3 rounded-lg bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 text-[#060D1F] font-bold text-sm transition-colors whitespace-nowrap shrink-0"
                          >
                            {heroExploreLabel}
                            <ArrowRight className="h-4 w-4" />
                          </a>
                        )}
                        {showPortalBtn && (
                          <button
                            type="button"
                            data-cms-key="visitor.hero.cta_primary"
                            onClick={() =>
                              isAuthenticatedCustomer ? onGoCustomerDashboard() : onOpenAuth('login')
                            }
                            className="inline-flex items-center gap-2 px-5 py-3 rounded-lg border border-[#2A4273] bg-[#0B152C] hover:border-amber-400 text-white font-semibold text-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {heroPortalLabel}
                          </button>
                        )}
                        {showRegisterBtn && (
                          <button
                            type="button"
                            data-cms-key="visitor.header.create_account"
                            onClick={() => onOpenAuth('register')}
                            className="inline-flex items-center gap-1.5 px-3.5 py-3 text-xs font-semibold text-amber-300 hover:text-amber-200 whitespace-nowrap cursor-pointer"
                          >
                            {createAccountLabel}
                            <ArrowRight className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    )}

                    {/* Dual Flagship Mandates */}
                    {showBrandLogos && (
                      <div className="mt-8 pt-6 border-t border-[#1A2B4F] flex flex-wrap items-center gap-8 text-slate-200">
                        <TeslaLogo className="h-9" />
                        <SpaceXLogo className="h-9" />
                      </div>
                    )}

                    {showComplianceNote && (
                      <p className="mt-5 text-[11px] text-slate-400 leading-relaxed max-w-xl">
                        {cms.applyRenames(t('heroComplianceNote'))}
                      </p>
                    )}
                  </div>
                )}

                {/* Right Visitor Research Terminal & Institutional Snapshot */}
                {showRightColumn && (
                  <div className={`${hasLeftColumnContent ? 'lg:col-span-6' : 'lg:col-span-12'} flex flex-col gap-4`}>
                    {showMediaCard && (
                      <div className="relative h-56 sm:h-64 rounded-xl overflow-hidden border border-[#1E3158]">
                        <SafeAssetImage
                          slotKey="img_homepage_hero_card"
                          src="/assets/images/hero_wealth_aerospace.jpg"
                          alt={`${brandName} aerospace and capital markets research`}
                          fallbackType="hero"
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-[#060D1F]/95 via-[#060D1F]/30 to-transparent" />
                      </div>
                    )}

                    {showMarketSnapshot && (() => {
                      const tslaDisplay = resolveSnapshotQuoteDisplay(tslaQuote, {
                        ipoPrice: 1.13,
                        ipoDate: '2010-06-29',
                      });
                      const spcxDisplay = resolveSnapshotQuoteDisplay(spcxQuote, {
                        ipoPrice: 135,
                        ipoDate: '2026-06-12',
                      });
                      const isLoadingMarket = intelligence === null;
                      return (
                        <div
                          data-testid="market-snapshot"
                          className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-4"
                        >
                          <div className="flex items-center justify-between gap-2 border-b border-[#1E3158] pb-3">
                            <span className="text-xs font-bold text-white uppercase tracking-wider">
                              {t('marketSnapshotTitle')}
                            </span>
                            <span className="font-mono text-[11px] text-amber-300">
                              {visiblePlans.length || 10} {t('activeCategoriesCount')}
                            </span>
                          </div>

                          <div className={`grid grid-cols-1 ${showSnapTesla && showSnapSpacex ? 'sm:grid-cols-2' : ''} gap-3.5`}>
                            {showSnapTesla && (
                              <a
                                href="#intelligence"
                                data-testid="market-snapshot-tesla"
                                className="p-3.5 rounded-lg border border-[#1E3158] bg-[#081125] hover:border-amber-400/50 transition-colors space-y-2"
                              >
                                <div className="flex items-center justify-between gap-2 text-[11px]">
                                  <span className="inline-flex items-center gap-1.5 text-emerald-300 font-semibold">
                                    <Building2 className="h-3.5 w-3.5 shrink-0" />
                                    Tesla, Inc.
                                  </span>
                                  <span className="font-mono text-slate-300 whitespace-nowrap">
                                    NASDAQ: TSLA
                                  </span>
                                </div>
                                {tslaDisplay.hasPrice && tslaDisplay.price !== null ? (
                                  <div className="space-y-1">
                                    <p className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                                      {tslaDisplay.priceLabel}
                                    </p>
                                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                      <span className="font-mono tabular-nums text-xl font-bold text-white">
                                        {formatMarketPrice(tslaDisplay.price)}
                                      </span>
                                      {tslaDisplay.change !== null && tslaDisplay.percentChange !== null && (
                                        <span
                                          className={`font-mono tabular-nums text-xs font-semibold ${
                                            tslaDisplay.change >= 0 ? 'text-emerald-400' : 'text-red-400'
                                          }`}
                                        >
                                          {formatSignedDollarChange(tslaDisplay.change)} (
                                          {tslaDisplay.percentChange >= 0 ? '+' : ''}
                                          {tslaDisplay.percentChange.toFixed(2)}%)
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-[10px] text-slate-400 flex items-center gap-1.5 font-mono">
                                      <Clock className="h-3 w-3 text-slate-500 shrink-0" />
                                      <span>
                                        {tslaDisplay.statusLabel}
                                        {tslaDisplay.updatedLabel ? ` · ${tslaDisplay.updatedLabel}` : ''}
                                      </span>
                                    </p>
                                  </div>
                                ) : (
                                  <p className="text-xs font-medium text-slate-300 py-1">
                                    {isLoadingMarket
                                      ? 'Loading verified NASDAQ: TSLA quote...'
                                      : 'Verified market quote temporarily unavailable'}
                                  </p>
                                )}
                                <div className="pt-1.5 border-t border-[#162647] space-y-1 text-[11px] text-slate-400">
                                  {tslaDisplay.ipoPrice !== null && (
                                    <p className="font-mono text-[10px] text-slate-400">
                                      IPO Price:{' '}
                                      <span className="text-slate-300 font-semibold">
                                        {formatMarketPrice(tslaDisplay.ipoPrice)}
                                      </span>
                                      {tslaDisplay.ipoDateLabel ? ` (adj. · ${tslaDisplay.ipoDateLabel})` : ''}
                                    </p>
                                  )}
                                  <p className="flex items-center gap-1">
                                    <FileText className="h-3 w-3 text-amber-400 shrink-0" />
                                    <span>
                                      {filingsCount} {t('filingsCachedLabel')}
                                    </span>
                                  </p>
                                </div>
                              </a>
                            )}

                            {showSnapSpacex && (
                              <a
                                href="#intelligence"
                                data-testid="market-snapshot-spacex"
                                className="p-3.5 rounded-lg border border-[#1E3158] bg-[#081125] hover:border-amber-400/50 transition-colors space-y-2"
                              >
                                <div className="flex items-center justify-between gap-2 text-[11px]">
                                  <span className="inline-flex items-center gap-1.5 text-amber-300 font-semibold">
                                    <Rocket className="h-3.5 w-3.5 shrink-0" />
                                    SpaceX
                                  </span>
                                  <span className="font-mono text-amber-300/90 whitespace-nowrap">
                                    NASDAQ: SPCX
                                  </span>
                                </div>
                                {spcxDisplay.hasPrice && spcxDisplay.price !== null ? (
                                  <div className="space-y-1">
                                    <p className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                                      {spcxDisplay.priceLabel}
                                    </p>
                                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                      <span className="font-mono tabular-nums text-xl font-bold text-white">
                                        {formatMarketPrice(spcxDisplay.price)}
                                      </span>
                                      {spcxDisplay.change !== null && spcxDisplay.percentChange !== null && (
                                        <span
                                          className={`font-mono tabular-nums text-xs font-semibold ${
                                            spcxDisplay.change >= 0 ? 'text-emerald-400' : 'text-red-400'
                                          }`}
                                        >
                                          {formatSignedDollarChange(spcxDisplay.change)} (
                                          {spcxDisplay.percentChange >= 0 ? '+' : ''}
                                          {spcxDisplay.percentChange.toFixed(2)}%)
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-[10px] text-slate-400 flex items-center gap-1.5 font-mono">
                                      <Clock className="h-3 w-3 text-slate-500 shrink-0" />
                                      <span>
                                        {spcxDisplay.statusLabel}
                                        {spcxDisplay.updatedLabel ? ` · ${spcxDisplay.updatedLabel}` : ''}
                                      </span>
                                    </p>
                                  </div>
                                ) : (
                                  <p className="text-xs font-medium text-slate-300 py-1">
                                    {isLoadingMarket
                                      ? 'Loading verified NASDAQ: SPCX quote...'
                                      : 'Verified NASDAQ: SPCX quote temporarily unavailable'}
                                  </p>
                                )}
                                <div className="pt-1.5 border-t border-[#162647] space-y-1 text-[11px] text-slate-400">
                                  <p className="font-mono text-[10px] text-slate-400">
                                    IPO Price:{' '}
                                    <span className="text-slate-300 font-semibold">
                                      {formatMarketPrice(spcxDisplay.ipoPrice ?? 135)}
                                    </span>{' '}
                                    (Jun 12, 2026 · Nasdaq-100)
                                  </p>
                                  <p>
                                    {investorCount} {t('investorsDbTab')}
                                  </p>
                                </div>
                              </a>
                            )}
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                )}
              </div>
            </div>
          </section>
        );
      }

      case 'mandate_strip': {
        const mandateCards = cms
          .getOrderedBlocks('visitor_mandate_cards', [
            {
              id: 'mandate.highlight_1',
              titleKey: 'visitor.hero.highlight_1_title',
              bodyKey: 'visitor.hero.highlight_1_body',
              title: resolveCopy('visitor.hero.highlight_1_title', t('mandateSequenceLabel')),
              body: resolveCopy('visitor.hero.highlight_1_body', t('mandateSequenceValue')),
            },
            {
              id: 'mandate.highlight_2',
              titleKey: 'visitor.hero.highlight_2_title',
              bodyKey: 'visitor.hero.highlight_2_body',
              title: resolveCopy('visitor.hero.highlight_2_title', t('settlementLabel')),
              body: resolveCopy('visitor.hero.highlight_2_body', t('settlementValue')),
            },
            {
              id: 'mandate.highlight_3',
              titleKey: 'visitor.hero.highlight_3_title',
              bodyKey: 'visitor.hero.highlight_3_body',
              title: resolveCopy('visitor.hero.highlight_3_title', t('custodyLabel')),
              body: resolveCopy('visitor.hero.highlight_3_body', t('custodyValue')),
            },
          ])
          .filter(
            (card) =>
              cms.isBlockVisible(card.id, true) &&
              (card.title.trim().length > 0 || card.body.trim().length > 0)
          );

        if (mandateCards.length === 0) return null;

        const gridColsCls =
          mandateCards.length === 1
            ? 'grid-cols-1'
            : mandateCards.length === 2
              ? 'grid-cols-1 sm:grid-cols-2'
              : 'grid-cols-1 sm:grid-cols-3';

        return (
          <section key="builtin_mandate_strip" id="mandate-strip" className="bg-[#0B152C] text-slate-200 border-b border-[#1A2B4F]">
            <div className={`max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 grid ${gridColsCls} gap-6`}>
              {mandateCards.map((card) => (
                <div key={card.id}>
                  {card.title.trim() && (
                    <p data-cms-key={card.titleKey} className="text-xs text-slate-400 mb-1">
                      {card.title}
                    </p>
                  )}
                  {card.body.trim() && (
                    <p
                      data-cms-key={card.bodyKey}
                      className="font-display text-sm sm:text-base font-semibold text-white"
                    >
                      {card.body}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </section>
        );
      }

      case 'opportunities': {
        const defaultOppEyebrow = 'Tesla & SpaceX Investments';
        const defaultOppTitle = 'Tesla & SpaceX Equity Mandates';
        const defaultOppSubtitle =
          'Direct participation in publicly traded Tesla (NASDAQ: TSLA) and SpaceX (NASDAQ: SPCX · Nasdaq-100) equity with transparent mandate terms, clear fee structure, and explicit risk disclosures. Enter your preferred capital amount and proceed directly to verified deposit submission.';
        const rawOppEyebrow = resolveCopy('visitor.opportunities.eyebrow', defaultOppEyebrow);
        const rawOppTitle = resolveCopy('visitor.opportunities.title', defaultOppTitle);
        const rawOppSubtitle = resolveCopy('visitor.opportunities.subtitle', defaultOppSubtitle);
        const oppEyebrow =
          rawOppEyebrow === t('yourInvestmentPlans') ||
          rawOppEyebrow === 'Investment Opportunities' ||
          rawOppEyebrow === 'Investment Categories' ||
          rawOppEyebrow === 'Tesla Investment'
            ? defaultOppEyebrow
            : rawOppEyebrow;
        const oppTitle =
          rawOppTitle === t('plansSectionTitle') ||
          rawOppTitle === 'Structured Portfolios Across Tesla, SpaceX & Eight Allocation Strategies' ||
          rawOppTitle === 'Tesla, SpaceX, Combined Dual-Equity & Eight Investment Strategies' ||
          rawOppTitle === 'Tesla, Inc. (NASDAQ: TSLA) Investment'
            ? defaultOppTitle
            : rawOppTitle;
        const oppSubtitle =
          rawOppSubtitle === t('plansSectionSubtitle') ||
          rawOppSubtitle.includes('SpaceX private market access') ||
          rawOppSubtitle.toLowerCase().includes('privately held') ||
          rawOppSubtitle ===
            'Direct participation in Tesla equity with transparent mandate terms, clear fee structure, and explicit risk disclosures. Enter your preferred capital amount and proceed directly to verified deposit submission.'
            ? defaultOppSubtitle
            : rawOppSubtitle;
        const hasOppHeader =
          oppEyebrow.trim().length > 0 || oppTitle.trim().length > 0 || oppSubtitle.trim().length > 0;
        return (
          <section key="builtin_opportunities" id="opportunities" className="relative overflow-hidden py-16 lg:py-20 bg-[#060D1F] border-b border-[#1A2B4F]">
            <CmsBackgroundLayer slotKey="bg_investments_section" />
            <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
              {hasOppHeader && (
                <div className="max-w-3xl mb-12">
                  {oppEyebrow.trim() && (
                    <p data-cms-key="visitor.opportunities.eyebrow" className="text-xs font-semibold text-amber-400 tracking-wide mb-2">
                      {oppEyebrow}
                    </p>
                  )}
                  {oppTitle.trim() && (
                    <h2 data-cms-key="visitor.opportunities.title" className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-white [text-wrap:balance]">
                      {oppTitle}
                    </h2>
                  )}
                  {oppSubtitle.trim() && (
                    <p data-cms-key="visitor.opportunities.subtitle" className="mt-3 text-slate-300 text-sm sm:text-base leading-relaxed">
                      {oppSubtitle}
                    </p>
                  )}
                </div>
              )}

              <OrderedCategoriesSection
                plans={visiblePlans}
                combinedPresets={intelligence?.combinedPresets}
                strategyProfiles={intelligence?.strategyProfiles}
                onSelectInvest={handleSelectInvest}
                allowedCategories={['tesla', 'spacex']}
                singlePlanPerCategory
              />
            </div>
          </section>
        );
      }

      case 'intelligence':
        if (!marketIntelligenceEnabled) return null;
        return (
          <section key="builtin_intelligence" id="intelligence" className="py-16 lg:py-20 bg-[#071024] border-b border-[#1A2B4F]">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
              <CmsOptionalBanner slotKey="img_ai_intelligence_banner" />
              <IntelligenceHub
                intelligence={intelligence}
                hideInvestorsSection={hasDedicatedInvestorsSection}
                plans={visiblePlans}
                combinedPresets={intelligence?.combinedPresets}
                onSelectInvest={handleSelectInvest}
              />
            </div>
          </section>
        );

      case 'investors':
        return (
          <section key="builtin_investors" id="investors" className="py-16 lg:py-20 bg-[#060D1F] border-b border-[#1A2B4F]">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
              <MajorInvestorsShowcase
                investors={intelligence?.majorInvestors || []}
                ownershipHistory={intelligence?.investorOwnershipHistory}
                spacexListingStatus="public"
                teslaPriceUsd={tslaQuote?.price}
                spacexPriceUsd={spcxQuote?.price}
              />
            </div>
          </section>
        );

      case 'how_it_works': {
        const howEyebrow = resolveCopy('visitor.how_it_works.eyebrow', t('navHowItWorks'));
        const howTitle = resolveCopy('visitor.how_it_works.title', t('howHeading'));
        const howSubtitleOverride = cms.getExplicitOverride('visitor.how_it_works.subtitle');
        const howSubtitle = howSubtitleOverride !== null ? (howSubtitleOverride === '' ? '' : cms.applyRenames(howSubtitleOverride)) : '';

        const orderedSteps = cms
          .getOrderedBlocks('how_it_works_steps', [
            {
              id: 'step.1',
              titleKey: 'visitor.how_it_works.step1_title',
              bodyKey: 'visitor.how_it_works.step1_body',
              title: resolveCopy('visitor.how_it_works.step1_title', t('howStep1Title')),
              body: resolveCopy('visitor.how_it_works.step1_body', t('howStep1Body')),
            },
            {
              id: 'step.2',
              titleKey: 'visitor.how_it_works.step2_title',
              bodyKey: 'visitor.how_it_works.step2_body',
              title: resolveCopy('visitor.how_it_works.step2_title', t('howStep2Title')),
              body: resolveCopy('visitor.how_it_works.step2_body', t('howStep2Body')),
            },
            {
              id: 'step.3',
              titleKey: 'visitor.how_it_works.step3_title',
              bodyKey: 'visitor.how_it_works.step3_body',
              title: resolveCopy('visitor.how_it_works.step3_title', t('howStep3Title')),
              body: resolveCopy('visitor.how_it_works.step3_body', t('howStep3Body')),
            },
            {
              id: 'step.4',
              titleKey: 'visitor.how_it_works.step4_title',
              bodyKey: 'visitor.how_it_works.step4_body',
              title: resolveCopy('visitor.how_it_works.step4_title', t('howStep4Title')),
              body: resolveCopy('visitor.how_it_works.step4_body', t('howStep4Body')),
            },
          ])
          .filter(
            (step) =>
              cms.isBlockVisible(step.id, true) &&
              (step.title.trim().length > 0 || step.body.trim().length > 0)
          );

        const hasHowHeader =
          howEyebrow.trim().length > 0 || howTitle.trim().length > 0 || howSubtitle.trim().length > 0;

        if (!hasHowHeader && orderedSteps.length === 0) return null;

        const stepsGridCls =
          orderedSteps.length === 1
            ? 'grid-cols-1'
            : orderedSteps.length === 2
              ? 'grid-cols-1 md:grid-cols-2'
              : orderedSteps.length === 3
                ? 'grid-cols-1 md:grid-cols-3'
                : 'grid-cols-1 md:grid-cols-2 lg:grid-cols-4';

        return (
          <section key="builtin_how_it_works" id="how-it-works" className="py-16 lg:py-20 bg-[#071024] border-b border-[#1A2B4F]">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
              {hasHowHeader && (
                <div className="max-w-2xl mb-12">
                  {howEyebrow.trim() && (
                    <p data-cms-key="visitor.how_it_works.eyebrow" className="text-xs font-semibold text-amber-400 tracking-wide mb-2">
                      {howEyebrow}
                    </p>
                  )}
                  {howTitle.trim() && (
                    <h2 data-cms-key="visitor.how_it_works.title" className="font-display text-3xl font-bold tracking-tight text-white">
                      {howTitle}
                    </h2>
                  )}
                  {howSubtitle.trim() && (
                    <p data-cms-key="visitor.how_it_works.subtitle" className="mt-2.5 text-sm text-slate-300 leading-relaxed">
                      {howSubtitle}
                    </p>
                  )}
                </div>
              )}

              {orderedSteps.length > 0 && (
                <div className={`grid ${stepsGridCls} gap-8`}>
                  {orderedSteps.map((step, idx) => (
                    <div key={step.id} className="pt-4 border-t border-[#24385E]">
                      <span className="font-mono text-sm font-bold text-amber-400 block mb-2">
                        {String(idx + 1).padStart(2, '0')}.
                      </span>
                      {step.title.trim() && (
                        <h3 data-cms-key={step.titleKey} className="font-display text-lg font-bold text-white mb-2">
                          {step.title}
                        </h3>
                      )}
                      {step.body.trim() && (
                        <p data-cms-key={step.bodyKey} className="text-sm text-slate-300 leading-relaxed">
                          {step.body}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        );
      }

      case 'about': {
        const showImageCard = cms.isBlockVisible('about.image_card', true);
        const showFeature1 = cms.isBlockVisible('about.feature_1', true);
        const showFeature2 = cms.isBlockVisible('about.feature_2', true);
        const aboutEyebrow = resolveCopy('visitor.about.eyebrow', t('aboutEyebrow'));
        const hasRightCopy =
          aboutEyebrow.trim().length > 0 ||
          resolvedAboutTitle.trim().length > 0 ||
          resolvedAboutBody.trim().length > 0 ||
          showFeature1 ||
          showFeature2;

        if (!showImageCard && !hasRightCopy) return null;

        return (
          <section key="builtin_about" id="about" className="py-16 lg:py-20 bg-[#0B152C] border-b border-[#1A2B4F] text-white">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
                {showImageCard && (
                  <div className={hasRightCopy ? 'lg:col-span-6' : 'lg:col-span-12'}>
                    <div className="h-72 sm:h-96 lg:h-full min-h-[320px] rounded-xl overflow-hidden border border-[#1E3158]">
                      <SafeAssetImage
                        slotKey="img_homepage_about"
                        src="/assets/images/about_institutional.jpg"
                        alt={`${brandName} research and institutional custody desk`}
                        fallbackType="about"
                        className="w-full h-full object-cover"
                      />
                    </div>
                  </div>
                )}
                {hasRightCopy && (
                  <div className={`${showImageCard ? 'lg:col-span-6' : 'lg:col-span-12'} flex flex-col justify-center`}>
                    {aboutEyebrow.trim() && (
                      <p data-cms-key="visitor.about.eyebrow" className="text-xs font-semibold text-amber-400 tracking-wide mb-2">
                        {aboutEyebrow}
                      </p>
                    )}
                    {resolvedAboutTitle.trim() && (
                      <h2 data-cms-key="homepage.about.title" className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-white [text-wrap:balance] mb-5">
                        {resolvedAboutTitle}
                      </h2>
                    )}
                    {resolvedAboutBody.trim() && (
                      <p data-cms-key="homepage.about.body" className="text-base text-slate-300 leading-relaxed mb-8">
                        {resolvedAboutBody}
                      </p>
                    )}

                    {(showFeature1 || showFeature2) && (
                      <div className="space-y-4 border-t border-[#1E3158] pt-6">
                        {showFeature1 && (
                          <div className="flex items-start gap-3">
                            <ShieldCheck className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
                            <div>
                              <p className="text-sm font-semibold text-white">{cms.applyRenames(t('aboutFeature1Title'))}</p>
                              <p className="text-sm text-slate-400">{cms.applyRenames(t('aboutFeature1Body'))}</p>
                            </div>
                          </div>
                        )}
                        {showFeature2 && (
                          <div className="flex items-start gap-3">
                            <Lock className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
                            <div>
                              <p className="text-sm font-semibold text-white">{cms.applyRenames(t('aboutFeature2Title'))}</p>
                              <p className="text-sm text-slate-400">{cms.applyRenames(t('aboutFeature2Body'))}</p>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </section>
        );
      }

      case 'support': {
        const showContactDetails = cms.isBlockVisible('support.contact_details', true);
        const supEyebrow = resolveCopy('visitor.support.eyebrow', t('supportEyebrow'));
        const supTitle = resolveCopy('visitor.support.title', t('supportHeading'));
        const supNotice = resolveCopy('homepage.support.notice', t('supportDesc'));
        const hasLeftColumn =
          supEyebrow.trim().length > 0 ||
          supTitle.trim().length > 0 ||
          supNotice.trim().length > 0 ||
          showContactDetails;

        if (!hasLeftColumn) return null;

        return (
          <section key="builtin_support" id="support" className="py-16 lg:py-20 bg-[#060D1F] border-b border-[#1A2B4F]">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-12">
                {hasLeftColumn && (
                  <div className="lg:col-span-12">
                    {supEyebrow.trim() && (
                      <p data-cms-key="visitor.support.eyebrow" className="text-xs font-semibold text-amber-400 tracking-wide mb-2">
                        {supEyebrow}
                      </p>
                    )}
                    {supTitle.trim() && (
                      <h2 data-cms-key="visitor.support.title" className="font-display text-3xl font-bold tracking-tight text-white mb-4">
                        {supTitle}
                      </h2>
                    )}
                    {supNotice.trim() && (
                      <p data-cms-key="homepage.support.notice" className="text-sm text-slate-300 leading-relaxed mb-8">
                        {supNotice}
                      </p>
                    )}

                    {showContactDetails && (
                      <div className="space-y-5 text-sm">
                        <div className="flex items-start gap-3">
                          <Mail className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
                          <div>
                            <span className="block text-xs text-slate-400">{t('supportEmailLabel')}</span>
                            <span className="font-medium text-white">{settings.support_email}</span>
                          </div>
                        </div>
                        <div className="flex items-start gap-3">
                          <Phone className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
                          <div>
                            <span className="block text-xs text-slate-400">{t('supportPhoneLabel')}</span>
                            <span className="font-mono tabular-nums font-medium text-white">
                              {settings.support_phone}
                            </span>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </section>
        );
      }

      case 'footer': {
        const footerCopyright = resolveCopy(
          'visitor.footer.copyright',
          `© ${new Date().getFullYear()} ${brandName}. ${t('allRightsReserved')}`
        );
        const footerDisclaimer = resolveCopy('visitor.footer.disclaimer', t('independentDisclosure'));
        const footerOppLabel = resolveCopy('visitor.nav.opportunities', t('navOpportunities'));
        const footerIntelLabel = resolveCopy('visitor.nav.intelligence', t('navIntelligence'));
        const footerInvLabel = resolveCopy('visitor.nav.investors', t('navInvestors'));
        const hasBottomLegal = footerCopyright.trim().length > 0 || footerDisclaimer.trim().length > 0;

        return (
          <footer key="builtin_footer" className="bg-[#050A18] text-slate-400 py-10">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
              <div className="flex items-center gap-3">
                <OrbitInvestWordmark
                  slotKey="logo_footer"
                  companyName={brandName}
                  subtitle={brandTagline}
                  showSubtitle={brandTagline.trim().length > 0}
                  size="lg"
                />
              </div>

              <div className="flex flex-wrap items-center gap-6 text-xs">
                {cms.isBlockVisible('nav.opportunities', true) && footerOppLabel.trim() && (
                  <a href="#opportunities" className="hover:text-white transition-colors">
                    {footerOppLabel}
                  </a>
                )}
                {cms.isBlockVisible('nav.intelligence', true) && footerIntelLabel.trim() && (
                  <a href="#intelligence" className="hover:text-white transition-colors">
                    {footerIntelLabel}
                  </a>
                )}
                {cms.isBlockVisible('nav.investors', true) && footerInvLabel.trim() && (
                  <a href="#investors" className="hover:text-white transition-colors">
                    {footerInvLabel}
                  </a>
                )}
                {createAccountLabel.trim() && (
                  <button
                    type="button"
                    onClick={() => onOpenAuth('register')}
                    className="hover:text-white transition-colors cursor-pointer"
                  >
                    {createAccountLabel}
                  </button>
                )}
                {signInLabel.trim() && (
                  <button
                    type="button"
                    onClick={() => onOpenAuth('login')}
                    className="hover:text-white transition-colors cursor-pointer"
                  >
                    {signInLabel}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onGoAdminPortal}
                  className="text-amber-400 hover:text-amber-300 font-semibold transition-colors cursor-pointer"
                >
                  {isAuthenticatedAdmin ? (adminCtaLabel || t('adminPortal')) : t('adminPortal')}
                </button>
              </div>
            </div>
            {hasBottomLegal && (
              <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mt-6 pt-5 border-t border-[#152445] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-[11px] text-slate-500">
                {footerCopyright.trim() && (
                  <span data-cms-key="visitor.footer.copyright">{footerCopyright}</span>
                )}
                {footerDisclaimer.trim() && (
                  <span data-cms-key="visitor.footer.disclaimer">{footerDisclaimer}</span>
                )}
              </div>
            )}
          </footer>
        );
      }

      default:
        return null;
    }
  };

  return (
    <div className="min-h-screen bg-[#060D1F] text-slate-100">
      {/* Top Bar: Clean 3-zone executive navigation with single dropdown language selector */}
      <header className="sticky top-0 z-40 bg-[#060D1F]/95 backdrop-blur border-b border-[#1A2B4F] text-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <a href="#top" data-cms-key="brand.company.name" className="whitespace-nowrap shrink-0">
            <OrbitInvestWordmark
              slotKey="logo_main"
              companyName={brandName}
              showSubtitle={false}
              size="md"
            />
          </a>

          {navLinks.length > 0 && (
            <nav className="hidden xl:flex items-center gap-5 text-xs font-medium text-slate-300">
              {navLinks.map((link) => (
                <a
                  key={link.id}
                  href={link.href}
                  data-cms-key={link.key}
                  className="hover:text-amber-300 transition-colors whitespace-nowrap shrink-0"
                >
                  {link.label}
                </a>
              ))}
            </nav>
          )}

          <div className="flex items-center gap-2.5 shrink-0">
            {languageSwitcherEnabled && (
              <div className="hidden sm:block">
                <LanguageDropdown value={language} onChange={setLanguage} variant="dark" />
              </div>
            )}

            {!isAuthenticatedCustomer && createAccountLabel.trim() && (
              <button
                type="button"
                data-cms-key="visitor.header.create_account"
                onClick={() => onOpenAuth('register')}
                className="hidden md:inline-flex items-center px-3.5 py-2 rounded-lg border border-[#2A4273] bg-[#0B152C] hover:border-amber-400 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {createAccountLabel}
              </button>
            )}

            {isAuthenticatedAdmin && adminCtaLabel.trim() && (
              <button
                type="button"
                data-cms-key="visitor.header.admin_cta"
                onClick={onGoAdminPortal}
                className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-2 rounded-lg border border-amber-400/50 bg-amber-400/15 hover:bg-amber-400/25 text-xs font-semibold text-amber-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>{adminCtaLabel}</span>
              </button>
            )}

            {(isAuthenticatedCustomer ? dashboardCtaLabel : signInLabel).trim() && (
              <button
                type="button"
                data-cms-key={isAuthenticatedCustomer ? 'visitor.header.dashboard_cta' : 'visitor.header.sign_in'}
                onClick={() =>
                  isAuthenticatedCustomer ? onGoCustomerDashboard() : onOpenAuth('login')
                }
                className="hidden sm:inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 text-[#060D1F] text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isAuthenticatedCustomer ? dashboardCtaLabel : signInLabel}
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}

            <button
              type="button"
              aria-label="Toggle navigation menu"
              onClick={() => setMobileNavOpen((prev) => !prev)}
              className="xl:hidden inline-flex items-center justify-center h-10 w-10 rounded-lg border border-[#24385E] text-slate-200 hover:bg-[#0D1A36] cursor-pointer"
            >
              {mobileNavOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* Mobile & Tablet Drawer */}
        {mobileNavOpen && (
          <div className="xl:hidden border-t border-[#1A2B4F] bg-[#071024] px-4 py-4 space-y-3">
            <div className="pb-3 border-b border-[#1A2B4F] flex items-center justify-between">
              <a
                href="#top"
                onClick={() => setMobileNavOpen(false)}
                className="inline-flex items-center"
              >
                <OrbitInvestWordmark
                  slotKey="logo_main"
                  companyName={brandName}
                  size="sm"
                />
              </a>
            </div>
            {languageSwitcherEnabled && (
              <div className="pb-3 border-b border-[#1A2B4F] space-y-1.5">
                <span className="text-[11px] font-medium text-slate-400 block">
                  {t('chooseLanguage')}
                </span>
                <LanguageDropdown value={language} onChange={setLanguage} variant="dark" fullWidth />
              </div>
            )}

            {navLinks.length > 0 && (
              <div className="grid grid-cols-2 gap-1 text-sm">
                {navLinks.map((link) => (
                  <a
                    key={link.id}
                    href={link.href}
                    data-cms-key={link.key}
                    onClick={() => setMobileNavOpen(false)}
                    className="py-2 px-2 rounded-md font-medium text-slate-200 hover:bg-[#0E1B38] hover:text-amber-300"
                  >
                    {link.label}
                  </a>
                ))}
              </div>
            )}

            <div className="pt-2 border-t border-[#1A2B4F] flex flex-col sm:flex-row gap-2">
              {(isAuthenticatedCustomer ? dashboardCtaLabel : signInLabel).trim() && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileNavOpen(false);
                    if (isAuthenticatedCustomer) onGoCustomerDashboard();
                    else onOpenAuth('login');
                  }}
                  className="flex-1 py-2.5 px-4 rounded-lg bg-gradient-to-r from-amber-500 to-yellow-400 text-[#060D1F] text-sm font-bold cursor-pointer"
                >
                  {isAuthenticatedCustomer ? dashboardCtaLabel : signInLabel}
                </button>
              )}
              {!isAuthenticatedCustomer && createAccountLabel.trim() && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileNavOpen(false);
                    onOpenAuth('register');
                  }}
                  className="flex-1 py-2.5 px-4 rounded-lg border border-[#24385E] text-white text-sm font-medium cursor-pointer"
                >
                  {createAccountLabel}
                </button>
              )}
              {isAuthenticatedAdmin && adminCtaLabel.trim() && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileNavOpen(false);
                    onGoAdminPortal();
                  }}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-lg border border-amber-400/45 bg-amber-400/10 text-amber-300 text-sm font-semibold cursor-pointer"
                >
                  <ShieldCheck className="h-4 w-4" />
                  {adminCtaLabel}
                </button>
              )}
            </div>
          </div>
        )}
      </header>

      {/* Global CMS Visitor Announcement / Promotional Banner */}
      <CmsAnnouncementBanner surface="visitor" />

      {/* Optional Independently Switchable Test Items (Super Admin ON/OFF Controls — Default OFF) */}
      {showTestOptionA && (
        <div
          data-cms-block-id="feature.test_promo_option_a"
          className="border-b border-amber-400/30 bg-[#0D1A36] px-4 sm:px-6 lg:px-8 py-3"
        >
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2.5 text-slate-200">
              <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-amber-300 border border-amber-400/40 bg-amber-500/10 px-2 py-0.5 rounded">
                Research Desk Preview
              </span>
              <span>
                Quarterly Tesla (NASDAQ: TSLA) &amp; SpaceX (NASDAQ: SPCX) institutional allocation briefings are live inside the Market Intelligence Centre.
              </span>
            </div>
            <a
              href="#intelligence"
              className="inline-flex items-center gap-1 text-amber-300 hover:text-amber-200 font-semibold whitespace-nowrap"
            >
              Open Terminal <ArrowRight className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      )}

      {showTestOptionB && (
        <div
          data-cms-block-id="feature.test_promo_option_b"
          className="border-b border-emerald-400/30 bg-[#091A2B] px-4 sm:px-6 lg:px-8 py-3"
        >
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2.5 text-slate-200">
              <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-emerald-300 border border-emerald-400/40 bg-emerald-500/10 px-2 py-0.5 rounded">
                Aerospace Briefing
              </span>
              <span>
                Compare SpaceX (NASDAQ: SPCX) allocations alongside Tesla (NASDAQ: TSLA) and eight systematic portfolio strategies.
              </span>
            </div>
            <a
              href="#opportunities"
              className="inline-flex items-center gap-1 text-emerald-300 hover:text-emerald-200 font-semibold whitespace-nowrap"
            >
              Compare Mandates <ArrowRight className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      )}

      {/* Dynamically Ordered Built-In & Super Admin Custom Sections */}
      {visitorSections
        .filter((sec) => sec.visible)
        .map((sec) =>
          sec.kind === 'custom' ? (
            <CmsCustomSectionBlock key={sec.id} section={sec} />
          ) : (
            renderBuiltinSection(sec.builtinKey)
          )
        )}
    </div>
  );
}
