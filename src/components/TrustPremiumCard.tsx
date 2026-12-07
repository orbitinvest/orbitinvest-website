import React from 'react';
import { Award, ArrowRight, ShieldCheck, Coins, AlertTriangle } from 'lucide-react';
import { TrustPremiumOverviewPayload } from '../types';
import { formatCurrency } from '../lib/api';
import { useCms } from '../lib/cmsContext';
import { formatRewardFrequencyLabel, formatTierRewardValue } from '../lib/tierRewards';
import {
  TrustTierEmblem,
  formatTrustStatusLabel,
  formatTrustTierLabel,
  getTierAccentClasses,
  getTrustStatusTone,
} from './TrustPremiumBadges';

interface TrustPremiumCardProps {
  overview: TrustPremiumOverviewPayload;
  onExplore: () => void;
}

export function TrustPremiumCard({ overview, onExplore }: TrustPremiumCardProps) {
  const cms = useCms();
  const { config, membership, feeDiscounts, benefits, dailyCheckIn, tierRewards } = overview;
  const accent = getTierAccentClasses(membership.current_tier);

  const fullProgramName = cms.getText('brand.trust_premium.full_name', 'ORBITINVEST TRUST PREMIUM');
  const shortProgramName = cms.getText('brand.trust_premium.short_name', 'Trust Premium');
  const programTagline = cms.getText(
    'brand.trust_premium.tagline',
    'Paid Membership Tiers · Automated Tier Rewards & Daily Cash Benefits'
  );
  const cardCtaLabel = cms.getText('customer.trust.card_cta', `Manage ${shortProgramName}`);

  const activeBenefits = benefits.filter(
    (b) => b.tier === membership.current_tier && b.is_enabled === 1
  );

  const totalRewardCashCents =
    (dailyCheckIn?.totalCashEarnedCents || 0) + (tierRewards?.totalCashEarnedCents || 0);
  const pendingRewardCashCents =
    (dailyCheckIn?.pendingCashCents || 0) + (tierRewards?.pendingCashCents || 0);

  const tierPrices = [
    { tier: 'BRONZE' as const, price: config.bronzeThresholdUsd, enabled: config.bronzeEnabled },
    { tier: 'SILVER' as const, price: config.silverThresholdUsd, enabled: config.silverEnabled },
    { tier: 'GOLD' as const, price: config.goldThresholdUsd, enabled: config.goldEnabled },
  ];

  const assignedRewardDisplay = tierRewards
    ? formatTierRewardValue(
        tierRewards.applicableValue,
        tierRewards.config.rewardType,
        tierRewards.config.currency
      )
    : null;
  const assignedFrequencyDisplay = tierRewards
    ? formatRewardFrequencyLabel(tierRewards.config.rewardFrequency)
    : null;

  return (
    <section
      aria-label={`${fullProgramName} Membership`}
      className={`rounded-xl border ${accent.border} ${accent.surface} p-5 sm:p-6 space-y-5`}
    >
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#1E3158] pb-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <TrustTierEmblem tier={membership.current_tier} size={48} />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
              <span
                data-cms-key="brand.trust_premium.full_name"
                className="text-[11px] font-bold uppercase tracking-[0.14em] text-amber-400"
              >
                {fullProgramName}
              </span>
              <span className="text-slate-600">·</span>
              <span className={`text-xs font-semibold ${getTrustStatusTone(membership.status)}`}>
                {formatTrustStatusLabel(membership.status)}
              </span>
            </div>
            <h2 className={`font-display text-lg sm:text-xl font-bold mt-0.5 ${accent.title}`}>
              {formatTrustTierLabel(membership.current_tier)}
            </h2>
            <p data-cms-key="brand.trust_premium.tagline" className="text-xs text-slate-400">
              {programTagline}
            </p>
          </div>
        </div>

        <button
          type="button"
          data-cms-key="customer.trust.card_cta"
          onClick={onExplore}
          className="min-h-[44px] px-4 py-2.5 rounded-lg bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 text-[#060D1F] text-xs font-bold inline-flex items-center gap-2 shrink-0 cursor-pointer"
        >
          <Award className="h-4 w-4" />
          {cardCtaLabel}
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {!config.isEnabled && (
        <div className="p-3 rounded-lg border border-amber-500/35 bg-amber-950/25 text-xs text-amber-200 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
          <span>{shortProgramName} membership upgrades are currently paused by platform administration.</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
        {/* Payment Required for Each Membership Level */}
        <div className="lg:col-span-7 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-slate-300 font-semibold">
              Required Membership Qualification Payment ({config.qualificationCurrency})
            </span>
            <span className="text-[11px] text-slate-400">
              Super Admin payment approval required · Daily rewards never auto-upgrade tiers
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            {tierPrices.map((tp) => {
              const isCurrent = membership.current_tier === tp.tier;
              return (
                <div
                  key={tp.tier}
                  className={`rounded-lg border p-3 text-xs ${
                    isCurrent
                      ? 'border-amber-400/60 bg-amber-500/10'
                      : 'border-[#1E3158] bg-[#060D1F]'
                  }`}
                >
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    {tp.tier}
                  </span>
                  <span className="font-mono tabular-nums text-sm font-bold text-white block mt-0.5">
                    {formatCurrency(tp.price)}
                  </span>
                  <span className="text-[10px] text-amber-300 block mt-0.5">
                    {!tp.enabled ? 'Disabled' : isCurrent ? 'Active Tier' : 'Unlock via Payment'}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Key Privileges + Automated Tier Reward Summary */}
        <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 gap-4 lg:border-s lg:border-[#1E3158] lg:ps-5">
          <div className="space-y-1">
            <p className="text-[11px] uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
              Active Fee Benefits
            </p>
            <p className="font-mono tabular-nums text-sm font-bold text-white">
              {feeDiscounts.txFeeDiscountPercent}% Tx · {feeDiscounts.serviceFeeDiscountPercent}% Service Off
            </p>
            <p className="text-[11px] text-slate-400 truncate">
              {activeBenefits.length > 0
                ? `${activeBenefits.length} verified ${membership.current_tier.toLowerCase()} privileges active`
                : `Starts at ${formatCurrency(config.bronzeThresholdUsd)} Bronze payment`}
            </p>
          </div>

          <div className="space-y-1">
            <p className="text-[11px] uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <Coins className="h-3.5 w-3.5 text-amber-400" />
              {tierRewards ? `${tierRewards.effectiveTier} Tier Reward` : 'Customer Rewards'}
            </p>
            <p className="font-mono tabular-nums text-sm font-bold text-emerald-300">
              {assignedRewardDisplay
                ? `${assignedRewardDisplay} / ${assignedFrequencyDisplay}`
                : formatCurrency(totalRewardCashCents / 100)}
            </p>
            <p className="text-[11px] text-slate-400">
              {pendingRewardCashCents > 0
                ? `${formatCurrency(pendingRewardCashCents / 100)} pending admin credit`
                : tierRewards?.alreadyClaimedCurrentPeriod
                ? `Claimed for ${tierRewards.currentPeriodKey}`
                : 'Auto-assigned by customer tier'}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
