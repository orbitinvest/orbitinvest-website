import React, { useEffect, useState } from 'react';
import { ArrowRight, PieChart, ShieldAlert } from 'lucide-react';
import {
  CombinedAllocationPresetRecord,
  InvestmentPlan,
  StrategyMarketFeedRecord,
  StrategyProfileRecord,
} from '../types';
import { apiRequest, formatCurrency } from '../lib/api';
import { getLocalizedPlanCopy, useI18n } from '../lib/i18n';
import { useCms } from '../lib/cmsContext';
import {
  TeslaLogo,
  SpaceXLogo,
  SafeAssetImage,
  CmsOptionalBanner,
} from './BrandMarks';
import { StrategyReferenceCard } from './StrategyReferenceCard';

export function OrderedCategoriesSection({
  plans,
  combinedPresets = [],
  strategyProfiles: _strategyProfiles = [],
  strategyMarkets: initialStrategyMarkets,
  onSelectInvest,
  allowedCategories,
  singlePlanPerCategory = false,
}: {
  plans: InvestmentPlan[];
  combinedPresets?: CombinedAllocationPresetRecord[];
  strategyProfiles?: StrategyProfileRecord[];
  strategyMarkets?: Record<string, StrategyMarketFeedRecord>;
  onSelectInvest: (planCode: string, amount: number) => void;
  allowedCategories?: Array<'tesla' | 'spacex' | 'combined' | 'strategy'>;
  singlePlanPerCategory?: boolean;
}) {
  const { language, t } = useI18n();
  const cms = useCms();
  const resolveCopy = (key: string, fallback: string) => {
    const explicit = cms.getExplicitOverride(key);
    if (explicit !== null) return explicit === '' ? '' : cms.applyRenames(explicit);
    return cms.applyRenames(fallback);
  };
  const investCtaLabel = resolveCopy('visitor.opportunities.invest_cta', t('investNow'));
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [selectedPresetCode, setSelectedPresetCode] = useState<string>('PRESET_50_50');
  const [customTeslaPct, setCustomTeslaPct] = useState<number>(50);
  const [strategyMarkets, setStrategyMarkets] = useState<
    Record<string, StrategyMarketFeedRecord>
  >(initialStrategyMarkets || {});
  const [loadingStrategyFeeds, setLoadingStrategyFeeds] = useState(false);

  useEffect(() => {
    if (initialStrategyMarkets && Object.keys(initialStrategyMarkets).length > 0) {
      setStrategyMarkets((prev) => ({ ...prev, ...initialStrategyMarkets }));
    }
  }, [initialStrategyMarkets]);

  const strategyAllowed = !allowedCategories || allowedCategories.includes('strategy');
  const hasAnyLiveStrategyFeed = Object.values(strategyMarkets).some(
    (feed) => (feed?.series?.length || 0) >= 2
  );

  useEffect(() => {
    if (!strategyAllowed || hasAnyLiveStrategyFeed) return;
    let active = true;
    setLoadingStrategyFeeds(true);
    apiRequest<{
      ok?: boolean;
      strategyMarkets?: Record<string, StrategyMarketFeedRecord>;
      strategies?: Record<string, StrategyMarketFeedRecord>;
    }>(
      '/api/public/market/strategies',
      { method: 'GET' }
    )
      .then((res) => {
        const feeds = res?.strategyMarkets || res?.strategies;
        if (active && feeds) {
          setStrategyMarkets(feeds);
        }
      })
      .catch(() => {
        // Honest unavailable UI shown inside StrategyReferenceChart
      })
      .finally(() => {
        if (active) setLoadingStrategyFeeds(false);
      });
    return () => {
      active = false;
    };
  }, [strategyAllowed, hasAnyLiveStrategyFeed]);

  const isCategoryAllowed = (cat: 'tesla' | 'spacex' | 'combined' | 'strategy') =>
    !allowedCategories || allowedCategories.includes(cat);
  const isSingleTeslaMode =
    Boolean(allowedCategories) &&
    allowedCategories?.length === 1 &&
    allowedCategories[0] === 'tesla';

  const sortedPlans = [...plans]
    .filter(
      (p) =>
        p.category_group === 'tesla' ||
        p.category_group === 'spacex' ||
        p.category_group === 'combined' ||
        p.category_group === 'strategy'
    )
    .sort((a, b) => a.sort_order - b.sort_order);

  const allTeslaPlans = sortedPlans.filter((p) => p.category_group === 'tesla');
  const teslaPlans = singlePlanPerCategory ? allTeslaPlans.slice(0, 1) : allTeslaPlans;
  const allSpacexPlans = sortedPlans.filter((p) => p.category_group === 'spacex');
  const spacexPlans = singlePlanPerCategory ? allSpacexPlans.slice(0, 1) : allSpacexPlans;
  const combinedPlans = sortedPlans.filter((p) => p.category_group === 'combined');
  const rawStrategyPlans = sortedPlans.filter((p) => p.category_group === 'strategy');

  // Granular ON/OFF & drag-and-drop ordering for the 8 individual strategy cards
  const orderedVisibleStrategyPlans: InvestmentPlan[] = cms
    .getOrderedBlocks(
      'strategy_cards',
      rawStrategyPlans.map((p) => ({ id: `strategy.${p.code}`, plan: p }))
    )
    .filter((item) => cms.isBlockVisible(item.id, true))
    .map((item) => item.plan);

  // Granular ON/OFF & drag-and-drop ordering for Combined Dual-Equity presets
  const basePresets: CombinedAllocationPresetRecord[] =
    combinedPresets.length > 0
      ? combinedPresets
      : [
          { id: 1, code: 'PRESET_50_50', name: '50 / 50 Balanced', tesla_bps: 5000, spacex_bps: 5000, is_custom: 0, fee_bps: 125, min_amount_cents: 50000, max_amount_cents: 100000000, description: '', is_active: 1, sort_order: 1 },
          { id: 2, code: 'PRESET_60_40', name: '60 / 40 TSLA Lead', tesla_bps: 6000, spacex_bps: 4000, is_custom: 0, fee_bps: 125, min_amount_cents: 50000, max_amount_cents: 100000000, description: '', is_active: 1, sort_order: 2 },
          { id: 3, code: 'PRESET_70_30', name: '70 / 30 Core EV', tesla_bps: 7000, spacex_bps: 3000, is_custom: 0, fee_bps: 125, min_amount_cents: 50000, max_amount_cents: 100000000, description: '', is_active: 1, sort_order: 3 },
          { id: 4, code: 'CUSTOM', name: 'Custom Split', tesla_bps: 5000, spacex_bps: 5000, is_custom: 1, fee_bps: 135, min_amount_cents: 100000, max_amount_cents: 100000000, description: '', is_active: 1, sort_order: 4 },
        ];

  const orderedVisiblePresets = cms
    .getOrderedBlocks(
      'combined_presets',
      basePresets.map((pr) => ({ ...pr, id: `preset.${pr.code}`, presetId: pr.id }))
    )
    .filter((item) => cms.isBlockVisible(item.id, true));

  const triggerInvest = (plan: InvestmentPlan) => {
    const raw = amounts[plan.code] ?? String(plan.min_amount);
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < plan.min_amount || parsed > plan.max_amount) {
      setErrors((prev) => ({
        ...prev,
        [plan.code]: `${t('amountMinMaxError')} (${formatCurrency(plan.min_amount)} – ${formatCurrency(plan.max_amount)})`,
      }));
      return;
    }
    setErrors((prev) => ({ ...prev, [plan.code]: '' }));
    onSelectInvest(plan.code, parsed);
  };

  const renderPrimaryAnchorCard = (
    plan: InvestmentPlan,
    kind: 'tesla' | 'spacex'
  ) => {
    const amountVal = amounts[plan.code] ?? String(plan.min_amount);
    const copy = getLocalizedPlanCopy(plan, language);
    const displayName =
      kind === 'spacex' &&
      (copy.name === 'SpaceX Orbital Mandate' ||
        copy.name.toLowerCase().includes('private'))
        ? 'SpaceX Equity Mandate'
        : copy.name;
    const displaySubtitle =
      kind === 'spacex' &&
      (copy.subtitle.toLowerCase().includes('private') || !copy.subtitle.includes('SPCX'))
        ? 'Public Equity · NASDAQ: SPCX'
        : copy.subtitle;
    const companyLabel = kind === 'tesla' ? 'Tesla, Inc.' : 'SpaceX';
    const imageSrc =
      kind === 'tesla'
        ? '/assets/images/plan_tesla_mobility.jpg'
        : '/assets/images/plan_spacex_aerospace.jpg';

    return (
      <article
        key={plan.id}
        data-testid={`equity-mandate-${kind}`}
        className="rounded-xl border border-[#1E3158] bg-[#0B152C] overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch shadow-lg"
      >
        <div className="lg:col-span-5 relative min-h-[240px]">
          <SafeAssetImage
            slotKey={kind === 'tesla' ? 'img_plan_tesla' : 'img_plan_spacex'}
            src={imageSrc}
            alt={displayName}
            fallbackType={kind}
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#060D1F]/90 via-[#060D1F]/35 to-transparent" />
          <div className="absolute bottom-4 inset-x-5 flex items-end justify-between gap-3">
            {kind === 'tesla' ? <TeslaLogo className="h-9" /> : <SpaceXLogo className="h-9" />}
            <span className="font-mono text-xs tabular-nums text-amber-300">
              {copy.duration_label}
            </span>
          </div>
        </div>

        <div className="lg:col-span-7 p-6 sm:p-7 flex flex-col justify-between space-y-5">
          <div>
            <p className="text-xs font-medium text-amber-400 mb-1">
              {companyLabel} · {displaySubtitle}
            </p>
            <h3 className="font-display text-xl sm:text-2xl font-bold text-white mb-2">
              {displayName}
            </h3>
            <p className="text-sm text-slate-300 leading-relaxed mb-3">{copy.description}</p>
            {copy.objective && (
              <p className="text-xs text-slate-300 leading-relaxed mb-2">
                <strong className="text-white">{t('objectiveLabel')}:</strong> {copy.objective}
              </p>
            )}
            {copy.explanation && (
              <p className="text-xs text-slate-400 leading-relaxed">{copy.explanation}</p>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 py-3 border-y border-[#1E3158] text-xs">
            <div>
              <span className="text-slate-400 block">{t('minimumLabel')}</span>
              <span className="font-mono tabular-nums font-semibold text-white">
                {formatCurrency(plan.min_amount)}
              </span>
            </div>
            <div>
              <span className="text-slate-400 block">{t('maximumLabel')}</span>
              <span className="font-mono tabular-nums font-semibold text-white">
                {formatCurrency(plan.max_amount)}
              </span>
            </div>
            <div>
              <span className="text-slate-400 block">{t('mgmtFeeLabel')}</span>
              <span className="font-mono tabular-nums font-semibold text-amber-300">
                {plan.fee_percent}%
              </span>
            </div>
            <div>
              <span className="text-slate-400 block">{t('riskProfileLabel')}</span>
              <span className="font-medium text-slate-200">{copy.risk_level}</span>
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <div className="relative flex-1">
                <span className="absolute start-3.5 top-1/2 -translate-y-1/2 font-mono text-sm text-slate-400">
                  $
                </span>
                <input
                  type="number"
                  min={plan.min_amount}
                  max={plan.max_amount}
                  step="50"
                  aria-label={`Investment amount for ${displayName}`}
                  value={amountVal}
                  onChange={(e) => {
                    setAmounts((prev) => ({ ...prev, [plan.code]: e.target.value }));
                    setErrors((prev) => ({ ...prev, [plan.code]: '' }));
                  }}
                  className="w-full ps-8 pe-4 py-2.5 rounded-lg border border-[#24385E] bg-[#060D1F] font-mono tabular-nums text-sm text-white focus:outline-none focus:ring-2 focus:ring-amber-400"
                />
              </div>
              {investCtaLabel.trim() && (
                <button
                  type="button"
                  data-cms-key="visitor.opportunities.invest_cta"
                  onClick={() => triggerInvest(plan)}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 text-[#060D1F] text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                >
                  {investCtaLabel} ({plan.code})
                  <ArrowRight className="h-4 w-4" />
                </button>
              )}
            </div>
            {errors[plan.code] && (
              <p className="text-xs text-red-400">{errors[plan.code]}</p>
            )}
            <p className="text-[11px] text-slate-400 flex items-start gap-1.5 leading-relaxed">
              <ShieldAlert className="h-3.5 w-3.5 text-amber-400 shrink-0 mt-0.5" />
              <span>{copy.risk_disclosure || plan.terms_summary}</span>
            </p>
          </div>
        </div>
      </article>
    );
  };

  const activePreset =
    orderedVisiblePresets.find((pr) => pr.code === selectedPresetCode) ||
    orderedVisiblePresets[0] ||
    basePresets[0];
  const activeTeslaPct =
    activePreset?.is_custom === 1
      ? customTeslaPct
      : activePreset
        ? activePreset.tesla_bps / 100
        : 50;
  const activeSpacexPct = 100 - activeTeslaPct;

  const renderCategoryHeader = (
    titleKey: string,
    titleFallback: string,
    subtitleKey: string,
    subtitleFallback: string,
    titleColorCls: string
  ) => {
    const titleVal = resolveCopy(titleKey, titleFallback);
    const subVal = resolveCopy(subtitleKey, subtitleFallback);
    if (!titleVal.trim() && !subVal.trim()) return null;
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E3158] pb-2.5">
        {titleVal.trim() && (
          <h3 data-cms-key={titleKey} className={`font-display text-base sm:text-lg font-bold ${titleColorCls}`}>
            {titleVal}
          </h3>
        )}
        {subVal.trim() && (
          <span data-cms-key={subtitleKey} className="text-xs text-slate-400">
            {subVal}
          </span>
        )}
      </div>
    );
  };

  const categoryRenderers = cms.getOrderedBlocks('opportunities_categories', [
    {
      id: 'cat.tesla',
      render: () => {
        if (!isCategoryAllowed('tesla') || !cms.isBlockVisible('cat.tesla', true) || teslaPlans.length === 0) return null;
        const teslaTitleFallback = isSingleTeslaMode
          ? t('seqTesla').replace(/^0?1[.\s·-]+/i, '')
          : t('seqTesla');
        return (
          <div key="cat.tesla" className="space-y-4">
            {renderCategoryHeader(
              'visitor.opportunities.cat1_title',
              teslaTitleFallback,
              'visitor.opportunities.cat1_subtitle',
              t('seqTeslaTag'),
              'text-amber-400'
            )}
            {teslaPlans.map((plan) => renderPrimaryAnchorCard(plan, 'tesla'))}
          </div>
        );
      },
    },
    {
      id: 'cat.spacex',
      render: () => {
        if (!isCategoryAllowed('spacex') || !cms.isBlockVisible('cat.spacex', true) || spacexPlans.length === 0) return null;
        return (
          <div key="cat.spacex" className="space-y-4">
            {renderCategoryHeader(
              'visitor.opportunities.cat2_title',
              t('seqSpacex'),
              'visitor.opportunities.cat2_subtitle',
              t('seqSpacexTag'),
              'text-sky-300'
            )}
            {spacexPlans.map((plan) => renderPrimaryAnchorCard(plan, 'spacex'))}
          </div>
        );
      },
    },
    {
      id: 'cat.combined',
      render: () => {
        if (!isCategoryAllowed('combined') || !cms.isBlockVisible('cat.combined', true) || combinedPlans.length === 0) return null;
        return (
          <div key="cat.combined" className="space-y-4">
            {renderCategoryHeader(
              'visitor.opportunities.cat3_title',
              t('seqCombined'),
              'visitor.opportunities.cat3_subtitle',
              t('seqCombinedTag'),
              'text-emerald-300'
            )}

            <CmsOptionalBanner slotKey="img_plan_combined" />

            {combinedPlans.map((plan) => {
              const amountVal = amounts[plan.code] ?? String(plan.min_amount);
              const numericAmount = Number(amountVal) || 0;
              const copy = getLocalizedPlanCopy(plan, language);
              const totalCents = Math.max(0, Math.round(numericAmount * 100));
              const feeBps = activePreset ? activePreset.fee_bps : Math.round(plan.fee_percent * 100);
              const feeCents = Math.round((totalCents * feeBps) / 10000);
              const netCents = Math.max(0, totalCents - feeCents);
              const tslaCents = Math.round((netCents * activeTeslaPct) / 100);
              const spcxCents = Math.max(0, netCents - tslaCents);

              return (
                <article
                  key={plan.id}
                  className="rounded-xl border border-amber-500/35 bg-gradient-to-br from-[#0D1A36] to-[#081125] p-6 sm:p-7 space-y-5 shadow-lg"
                >
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#1E3158] pb-4">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-4">
                        <TeslaLogo className="h-7" />
                        <span className="text-amber-400 font-mono text-sm font-bold">+</span>
                        <SpaceXLogo className="h-7" />
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-emerald-500/35 bg-emerald-500/10 text-[11px] font-mono text-emerald-300">
                          <PieChart className="h-3 w-3" />
                          DUAL-EQUITY ({plan.code})
                        </span>
                      </div>
                      <h4 className="font-display text-xl font-bold text-white pt-1">{copy.name}</h4>
                      <p className="text-xs sm:text-sm text-slate-300 leading-relaxed max-w-3xl">
                        {copy.description}
                      </p>
                    </div>

                    <div className="grid grid-cols-3 gap-4 shrink-0 text-xs bg-[#060D1F] border border-[#1E3158] rounded-lg p-3.5">
                      <div>
                        <span className="text-slate-400 block">{t('minMaxLabel')}</span>
                        <span className="font-mono tabular-nums font-semibold text-white">
                          {formatCurrency(plan.min_amount)} – {formatCurrency(plan.max_amount)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 block">{t('mgmtFeeLabel')}</span>
                        <span className="font-mono tabular-nums font-semibold text-amber-300">
                          {(feeBps / 100).toFixed(2)}%
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 block">{t('riskProfileLabel')}</span>
                        <span className="font-medium text-slate-200">{copy.risk_level}</span>
                      </div>
                    </div>
                  </div>

                  {/* Preset & Custom Split Configurator */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                    <div className="lg:col-span-7 space-y-3">
                      {orderedVisiblePresets.length > 0 && (
                        <>
                          <p className="text-xs font-semibold text-amber-300">
                            Select Dual-Equity Split Preset (Tesla TSLA / SpaceX SPCX = 100%)
                          </p>
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                            {orderedVisiblePresets.map((preset) => {
                              const active = activePreset?.code === preset.code;
                              return (
                                <button
                                  key={preset.code}
                                  type="button"
                                  onClick={() => setSelectedPresetCode(preset.code)}
                                  className={`p-3 rounded-lg border text-start transition-colors cursor-pointer ${
                                    active
                                      ? 'border-amber-400 bg-amber-500/15 text-white'
                                      : 'border-[#1E3158] bg-[#060D1F] text-slate-300 hover:border-[#2E487D]'
                                  }`}
                                >
                                  <span className="block text-xs font-bold">{preset.name}</span>
                                  <span className="block font-mono text-[11px] text-amber-300 mt-0.5">
                                    {preset.is_custom
                                      ? 'User Defined'
                                      : `${preset.tesla_bps / 100}% / ${preset.spacex_bps / 100}%`}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </>
                      )}

                      {activePreset?.is_custom === 1 && cms.isBlockVisible('preset.CUSTOM', true) && (
                        <div className="p-3.5 rounded-lg border border-[#1E3158] bg-[#060D1F] space-y-2">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-emerald-300 font-mono">
                              Tesla (TSLA): {activeTeslaPct}%
                            </span>
                            <span className="text-sky-300 font-mono">
                              SpaceX (SPCX): {activeSpacexPct}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={5}
                            max={95}
                            step={5}
                            value={customTeslaPct}
                            onChange={(e) => setCustomTeslaPct(Number(e.target.value))}
                            aria-label="Custom Tesla percentage split"
                            className="w-full accent-amber-400 cursor-pointer"
                          />
                        </div>
                      )}

                      {/* Exact Split Bar */}
                      <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-[#060D1F] border border-[#1E3158]">
                        <div
                          className="bg-emerald-400 transition-all"
                          style={{ width: `${activeTeslaPct}%` }}
                        />
                        <div
                          className="bg-sky-400 transition-all"
                          style={{ width: `${activeSpacexPct}%` }}
                        />
                      </div>
                    </div>

                    {/* Live Penny-Exact Breakdown & Invest CTA */}
                    <div className="lg:col-span-5 space-y-3 bg-[#060D1F] border border-[#1E3158] rounded-xl p-4">
                      <div className="grid grid-cols-3 gap-2 text-xs pb-3 border-b border-[#162647]">
                        <div>
                          <span className="text-slate-400 block text-[11px]">TSLA ({activeTeslaPct}%)</span>
                          <span className="font-mono tabular-nums font-bold text-emerald-300">
                            {formatCurrency(tslaCents / 100)}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400 block text-[11px]">SpaceX ({activeSpacexPct}%)</span>
                          <span className="font-mono tabular-nums font-bold text-sky-300">
                            {formatCurrency(spcxCents / 100)}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400 block text-[11px]">Mgmt Fee</span>
                          <span className="font-mono tabular-nums font-semibold text-amber-300">
                            {formatCurrency(feeCents / 100)}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                        <div className="relative flex-1">
                          <span className="absolute start-3 top-1/2 -translate-y-1/2 font-mono text-xs text-slate-400">
                            $
                          </span>
                          <input
                            type="number"
                            min={plan.min_amount}
                            max={plan.max_amount}
                            step="50"
                            aria-label={`Investment amount for ${copy.name}`}
                            value={amountVal}
                            onChange={(e) => {
                              setAmounts((prev) => ({ ...prev, [plan.code]: e.target.value }));
                              setErrors((prev) => ({ ...prev, [plan.code]: '' }));
                            }}
                            className="w-full ps-7 pe-3 py-2 rounded-lg border border-[#24385E] bg-[#0B152C] font-mono tabular-nums text-xs text-white focus:outline-none focus:ring-2 focus:ring-amber-400"
                          />
                        </div>
                        {investCtaLabel.trim() && (
                          <button
                            type="button"
                            data-cms-key="visitor.opportunities.invest_cta"
                            onClick={() => triggerInvest(plan)}
                            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 text-[#060D1F] text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {investCtaLabel} ({plan.code})
                            <ArrowRight className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                      {errors[plan.code] && (
                        <p className="text-xs text-red-400">{errors[plan.code]}</p>
                      )}
                      <p className="text-[11px] text-slate-400 leading-relaxed">
                        {copy.risk_disclosure || plan.terms_summary}
                      </p>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        );
      },
    },
    {
      id: 'cat.strategies',
      render: () => {
        if (!isCategoryAllowed('strategy') || !cms.isBlockVisible('cat.strategies', true) || orderedVisibleStrategyPlans.length === 0) {
          return null;
        }
        return (
          <div key="cat.strategies" className="space-y-4">
            {renderCategoryHeader(
              'visitor.opportunities.cat4_title',
              t('seqStrategies'),
              'visitor.opportunities.cat4_subtitle',
              t('seqStrategiesTag'),
              'text-white'
            )}

            <CmsOptionalBanner slotKey="img_plan_strategies" />

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {orderedVisibleStrategyPlans.map((plan) => (
                <StrategyReferenceCard
                  key={plan.id}
                  plan={plan}
                  feed={strategyMarkets[plan.code]}
                  loadingFeed={loadingStrategyFeeds && !strategyMarkets[plan.code]?.series?.length}
                  onSelectInvest={onSelectInvest}
                />
              ))}
            </div>
          </div>
        );
      },
    },
  ]);

  const renderedBlocks = categoryRenderers.map((c) => c.render()).filter(Boolean);
  if (renderedBlocks.length === 0) return null;

  return <div className="space-y-12">{renderedBlocks}</div>;
}
