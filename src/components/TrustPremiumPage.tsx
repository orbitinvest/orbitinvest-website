import React, { useState } from 'react';
import {
  Award,
  CheckCircle2,
  Coins,
  CreditCard,
  Lock,
  Send,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { CustomerRewardTier, TrustTier } from '../types';
import { formatCurrency, formatDateTime } from '../lib/api';
import { useCms } from '../lib/cmsContext';
import {
  ExtendedTrustPremiumOverview,
  claimCustomerTierReward,
  submitMembershipQualificationPayment,
} from '../lib/firestoreTrustPremium';
import {
  formatRewardFrequencyLabel,
  formatRewardTypeLabel,
  formatTierRewardValue,
} from '../lib/tierRewards';
import {
  TrustTierEmblem,
  formatTrustStatusLabel,
  formatTrustTierLabel,
  getTierAccentClasses,
  getTrustStatusTone,
} from './TrustPremiumBadges';
import { DailyCheckInWidget } from './DailyCheckInWidget';
import { CmsBackgroundLayer } from './BrandMarks';

interface TrustPremiumPageProps {
  uid: string;
  email: string;
  overview: ExtendedTrustPremiumOverview;
  accountStatus: 'active' | 'suspended';
  onRefresh: () => Promise<void>;
  onNavigateTab: (tab: 'deposit' | 'investments' | 'support') => void;
}

const TIER_ORDER: Record<TrustTier, number> = {
  NONE: 0,
  BRONZE: 1,
  SILVER: 2,
  GOLD: 3,
};

export function TrustPremiumPage({
  uid,
  overview,
  accountStatus,
  onRefresh,
  onNavigateTab,
}: TrustPremiumPageProps) {
  const {
    config,
    membership,
    feeDiscounts,
    benefits,
    orbitXp,
    dailyCheckIn,
    tierRewards,
    membershipPayments,
    rewardTransactions,
  } = overview;

  const cms = useCms();
  const fullProgramName = cms.getText('brand.trust_premium.full_name', 'ORBITINVEST TRUST PREMIUM');
  const heroSubtitle = cms.getText(
    'customer.trust.hero_subtitle',
    'Unlock Bronze, Silver, and Gold memberships by completing the specified membership qualification payment. Your automated tier reward scales automatically with your customer tier.'
  );

  const accent = getTierAccentClasses(membership.current_tier);

  // Membership Payment Form State
  const [selectedPayTier, setSelectedPayTier] = useState<'BRONZE' | 'SILVER' | 'GOLD'>('BRONZE');
  const [payMethod, setPayMethod] = useState<'bank_transfer' | 'bitcoin' | 'usdt' | 'account_balance'>('bank_transfer');
  const [payRef, setPayRef] = useState('');
  const [payNote, setPayNote] = useState('');
  const [submittingPayment, setSubmittingPayment] = useState(false);

  // Tier Reward Claim State
  const [claimingTierReward, setClaimingTierReward] = useState(false);
  const [qualifyingEventRef, setQualifyingEventRef] = useState('');

  const [actionMsg, setActionMsg] = useState('');
  const [actionErr, setActionErr] = useState('');

  const clearFeedback = () => {
    setActionMsg('');
    setActionErr('');
  };

  const handleClaimTierReward = async () => {
    clearFeedback();
    if (accountStatus === 'suspended') {
      setActionErr('Your account is currently suspended and cannot claim rewards.');
      return;
    }
    setClaimingTierReward(true);
    try {
      const result = await claimCustomerTierReward({
        qualifyingEventRef:
          tierRewards.config.rewardFrequency === 'per_qualifying_event'
            ? qualifyingEventRef.trim()
            : undefined,
      });
      const formattedValue = formatTierRewardValue(
        result.configuredValue,
        result.rewardType,
        tierRewards.config.currency
      );
      setActionMsg(
        `${result.customerTier} Tier Reward (${formattedValue}) recorded for period ${result.periodKey} · Ref: ${result.transactionReference}. Pending Super Admin credit authorization.`
      );
      setQualifyingEventRef('');
      await onRefresh();
    } catch (err) {
      setActionErr(
        err instanceof Error ? err.message : 'Unable to claim your tier customer reward.'
      );
    } finally {
      setClaimingTierReward(false);
    }
  };

  const getTierPriceUsd = (tier: 'BRONZE' | 'SILVER' | 'GOLD') =>
    tier === 'BRONZE'
      ? config.bronzeThresholdUsd
      : tier === 'SILVER'
      ? config.silverThresholdUsd
      : config.goldThresholdUsd;

  const getTierEnabled = (tier: 'BRONZE' | 'SILVER' | 'GOLD') =>
    tier === 'BRONZE'
      ? config.bronzeEnabled
      : tier === 'SILVER'
      ? config.silverEnabled
      : config.goldEnabled;

  const handleSubmitMembershipPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    const requiredUsd = getTierPriceUsd(selectedPayTier);
    const amountCents = Math.round(requiredUsd * 100);
    setSubmittingPayment(true);
    try {
      await submitMembershipQualificationPayment({
        requestedTier: selectedPayTier,
        amountCents,
        paymentMethod: payMethod,
        paymentReference: payRef.trim(),
        customerNote: payNote.trim() || undefined,
      });
      setActionMsg(
        `${selectedPayTier} qualification payment (${formatCurrency(requiredUsd)}) submitted for Super Admin approval. Your membership tier will activate once verified.`
      );
      setPayRef('');
      setPayNote('');
      await onRefresh();
    } catch (err) {
      setActionErr(
        err instanceof Error ? err.message : 'Unable to submit membership qualification payment.'
      );
    } finally {
      setSubmittingPayment(false);
    }
  };

  const tierCards: Array<{
    tier: 'BRONZE' | 'SILVER' | 'GOLD';
    subtitle: string;
    priceUsd: number;
    requirementNote: string;
    enabled: boolean;
  }> = [
    {
      tier: 'BRONZE',
      subtitle: 'Standard Member',
      priceUsd: config.bronzeThresholdUsd,
      requirementNote:
        config.bronzeRequirementNote ||
        'Complete the Bronze qualification payment and receive Super Admin approval.',
      enabled: config.bronzeEnabled,
    },
    {
      tier: 'SILVER',
      subtitle: 'Premium Member',
      priceUsd: config.silverThresholdUsd,
      requirementNote:
        config.silverRequirementNote ||
        'Complete the Silver qualification payment and receive Super Admin approval.',
      enabled: config.silverEnabled,
    },
    {
      tier: 'GOLD',
      subtitle: 'Elite Member',
      priceUsd: config.goldThresholdUsd,
      requirementNote:
        config.goldRequirementNote ||
        'Complete the Gold qualification payment and receive Super Admin approval.',
      enabled: config.goldEnabled,
    },
  ];

  const selectedTierPriceUsd = getTierPriceUsd(selectedPayTier);
  const selectedTierEnabled = getTierEnabled(selectedPayTier);

  return (
    <div className="space-y-6">
      {actionMsg && (
        <div className="p-3.5 rounded-lg border border-emerald-500/40 bg-emerald-950/40 text-xs text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{actionMsg}</span>
        </div>
      )}
      {actionErr && (
        <div className="p-3.5 rounded-lg border border-red-500/40 bg-red-950/40 text-xs text-red-200">
          {actionErr}
        </div>
      )}

      {/* ========================================================================
          SYSTEM 1: BRONZE, SILVER & GOLD MEMBERSHIP QUALIFICATION (PAYMENT-BASED)
         ======================================================================== */}
      <section className={`relative overflow-hidden rounded-xl border ${accent.border} bg-[#0B152C] p-6 space-y-6`}>
        <CmsBackgroundLayer slotKey="img_trust_premium_banner" />
        <div className="relative z-10 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#1E3158] pb-5">
            <div className="flex items-center gap-4">
              <TrustTierEmblem tier={membership.current_tier} size={56} />
              <div>
                <p
                  data-cms-key="brand.trust_premium.full_name"
                  className="text-[11px] font-bold uppercase tracking-[0.16em] text-amber-400"
                >
                  {fullProgramName} · PAYMENT-QUALIFIED MEMBERSHIP
                </p>
                <h2 className={`font-display text-2xl font-bold mt-0.5 ${accent.title}`}>
                  {formatTrustTierLabel(membership.current_tier)}
                </h2>
                <p data-cms-key="customer.trust.hero_subtitle" className="text-xs text-slate-300 mt-1 max-w-2xl leading-relaxed">
                  {heroSubtitle}
                </p>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs mt-1.5">
                  <span className={`font-semibold ${getTrustStatusTone(membership.status)}`}>
                    {formatTrustStatusLabel(membership.status)}
                  </span>
                  {membership.qualified_at && (
                    <>
                      <span className="text-slate-600">·</span>
                      <span className="text-slate-400">
                        Qualified <span className="font-mono text-slate-200">{membership.qualified_at.slice(0, 10)}</span>
                      </span>
                    </>
                  )}
                  {membership.expires_at && (
                    <>
                      <span className="text-slate-600">·</span>
                      <span className="text-slate-400">
                        Valid through <span className="font-mono text-slate-200">{membership.expires_at.slice(0, 10)}</span>
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => onNavigateTab('deposit')}
                className="min-h-[44px] px-4 py-2 rounded-lg border border-[#24385E] bg-[#060D1F] hover:border-amber-400 text-xs font-semibold text-white cursor-pointer"
              >
                View Payment Details
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('support')}
                className="min-h-[44px] px-4 py-2 rounded-lg border border-[#24385E] bg-[#060D1F] hover:border-amber-400 text-xs font-semibold text-slate-200 cursor-pointer"
              >
                Contact Desk
              </button>
            </div>
          </div>

          {/* 3 Membership Level Qualification Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {tierCards.map((tc) => {
              const isCurrent = membership.current_tier === tc.tier;
              const isReached = TIER_ORDER[membership.current_tier] >= TIER_ORDER[tc.tier];
              const isSelected = selectedPayTier === tc.tier;
              const tierTx =
                benefits.find(
                  (bf) =>
                    bf.tier === tc.tier &&
                    bf.is_enabled === 1 &&
                    bf.benefit_type === 'tx_fee_discount'
                )?.value_percent || 0;
              const tierSvc =
                benefits.find(
                  (bf) =>
                    bf.tier === tc.tier &&
                    bf.is_enabled === 1 &&
                    bf.benefit_type === 'service_fee_discount'
                )?.value_percent || 0;

              return (
                <div
                  key={tc.tier}
                  className={`rounded-xl border p-4 flex flex-col justify-between gap-4 transition ${
                    isSelected
                      ? 'border-amber-400 bg-[#0E1C38]'
                      : isCurrent
                      ? 'border-emerald-500/50 bg-[#081125]'
                      : 'border-[#1E3158] bg-[#081125]'
                  }`}
                >
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <TrustTierEmblem tier={tc.tier} size={36} />
                        <div>
                          <p className="font-display text-sm font-bold text-white">{tc.tier}</p>
                          <p className="text-[11px] text-slate-400">{tc.subtitle}</p>
                        </div>
                      </div>
                      <span
                        className={`text-[11px] font-semibold ${
                          !tc.enabled
                            ? 'text-slate-500'
                            : isCurrent
                            ? 'text-emerald-300'
                            : isReached
                            ? 'text-emerald-300'
                            : 'text-amber-300'
                        }`}
                      >
                        {!tc.enabled
                          ? 'Disabled'
                          : isCurrent
                          ? 'Active Tier'
                          : isReached
                          ? 'Unlocked'
                          : 'Payment Required'}
                      </span>
                    </div>

                    <div className="rounded-lg border border-[#1E3158] bg-[#060D1F] px-3 py-2.5">
                      <span className="block text-[10px] uppercase tracking-wider text-slate-400">
                        Required Qualification Payment ({config.qualificationCurrency})
                      </span>
                      <span className="font-mono tabular-nums text-xl font-bold text-amber-300">
                        {formatCurrency(tc.priceUsd)}
                      </span>
                    </div>

                    <p className="text-[11px] text-slate-300 leading-relaxed">
                      {tc.requirementNote}
                    </p>

                    <div className="text-[11px] text-slate-400 space-y-0.5">
                      <div>
                        Fee Benefit:{' '}
                        <span className="font-mono text-amber-300">{tierTx}% Tx Off</span>
                        {tierSvc > 0 && (
                          <span className="font-mono text-sky-300"> · {tierSvc}% Service Off</span>
                        )}
                      </div>
                      <div>Validity: {config.membershipValidityDays} days upon Super Admin approval</div>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={!tc.enabled || !config.isEnabled}
                    onClick={() => setSelectedPayTier(tc.tier)}
                    className={`min-h-[40px] w-full rounded-lg px-3 py-2 text-xs font-bold cursor-pointer disabled:opacity-40 ${
                      isSelected
                        ? 'bg-amber-400 text-[#060D1F]'
                        : 'border border-amber-400/50 bg-[#060D1F] text-amber-300 hover:bg-amber-400/10'
                    }`}
                  >
                    {isCurrent
                      ? `Selected (${tc.tier} Active)`
                      : isSelected
                      ? `Selected: Unlock ${tc.tier} (${formatCurrency(tc.priceUsd)})`
                      : `Select ${tc.tier} · ${formatCurrency(tc.priceUsd)}`}
                  </button>
                </div>
              );
            })}
          </div>

          {/* Membership Qualification Payment Submission Form + History */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pt-2">
            <form
              onSubmit={handleSubmitMembershipPayment}
              className="lg:col-span-6 rounded-xl border border-[#1E3158] bg-[#081125] p-5 space-y-4 text-xs"
            >
              <div className="border-b border-[#1E3158] pb-3">
                <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                  <CreditCard className="h-4 w-4 text-amber-400" />
                  Submit {selectedPayTier} Membership Qualification Payment
                </h3>
                <p className="text-slate-400 mt-0.5">
                  Send the exact required amount ({formatCurrency(selectedTierPriceUsd)}) and submit your
                  payment reference below. Only Super Admin payment approval activates membership tiers.
                </p>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-300 mb-1">Membership Level</label>
                  <select
                    value={selectedPayTier}
                    onChange={(e) =>
                      setSelectedPayTier(e.target.value as 'BRONZE' | 'SILVER' | 'GOLD')
                    }
                    className="w-full px-3 py-2.5 rounded-lg border border-[#24385E] bg-[#060D1F] text-white"
                  >
                    <option value="BRONZE">
                      Bronze ({formatCurrency(config.bronzeThresholdUsd)})
                    </option>
                    <option value="SILVER">
                      Silver ({formatCurrency(config.silverThresholdUsd)})
                    </option>
                    <option value="GOLD">
                      Gold ({formatCurrency(config.goldThresholdUsd)})
                    </option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-300 mb-1">
                    Required Payment ({config.qualificationCurrency})
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={formatCurrency(selectedTierPriceUsd)}
                    className="w-full px-3 py-2.5 rounded-lg border border-amber-500/40 bg-[#060D1F] font-mono tabular-nums font-bold text-amber-300"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-300 mb-1">Payment Method</label>
                  <select
                    value={payMethod}
                    onChange={(e) =>
                      setPayMethod(
                        e.target.value as
                          | 'bank_transfer'
                          | 'bitcoin'
                          | 'usdt'
                          | 'account_balance'
                      )
                    }
                    className="w-full px-3 py-2.5 rounded-lg border border-[#24385E] bg-[#060D1F] text-white"
                  >
                    <option value="bank_transfer">Bank Wire Transfer</option>
                    <option value="bitcoin">Bitcoin (BTC)</option>
                    <option value="usdt">USDT (TRC20 / ERC20 / BEP20)</option>
                    <option value="account_balance">Cash Balance Deduction Request</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-300 mb-1">Payment / Transaction Reference</label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={160}
                    value={payRef}
                    onChange={(e) => setPayRef(e.target.value)}
                    placeholder="Wire ref, TX hash, or receipt ID"
                    className="w-full px-3 py-2.5 rounded-lg border border-[#24385E] bg-[#060D1F] text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-300 mb-1">Optional Payment Note</label>
                <input
                  type="text"
                  maxLength={600}
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  placeholder="Sender name, wallet network, or transfer date..."
                  className="w-full px-3 py-2.5 rounded-lg border border-[#24385E] bg-[#060D1F] text-white"
                />
              </div>

              <button
                type="submit"
                disabled={
                  submittingPayment ||
                  !config.isEnabled ||
                  !selectedTierEnabled ||
                  accountStatus !== 'active'
                }
                className="min-h-[44px] w-full rounded-lg bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 disabled:opacity-50 text-[#060D1F] font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Send className="h-4 w-4" />
                {submittingPayment
                  ? 'Validating Payment on Server...'
                  : `Submit ${selectedPayTier} Qualification Payment (${formatCurrency(selectedTierPriceUsd)})`}
              </button>
            </form>

            {/* Customer's Membership Payment Submissions */}
            <div className="lg:col-span-6 rounded-xl border border-[#1E3158] bg-[#081125] p-5 space-y-3 text-xs">
              <div className="border-b border-[#1E3158] pb-3">
                <h3 className="font-display text-sm font-bold text-white">
                  Your Membership Payment Submissions
                </h3>
                <p className="text-slate-400 mt-0.5">
                  Super Admin reviews and approves every qualification payment before activating your tier.
                </p>
              </div>
              {membershipPayments.length === 0 ? (
                <p className="text-slate-400 py-8 text-center">
                  No membership qualification payments submitted yet. Select Bronze, Silver, or Gold above to apply.
                </p>
              ) : (
                <div className="divide-y divide-[#162647] max-h-72 overflow-y-auto">
                  {membershipPayments.map((mp) => (
                    <div key={mp.id} className="py-2.5 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-white">
                          {mp.requestedTier} Tier ·{' '}
                          <span className="font-mono text-amber-300">
                            {formatCurrency(mp.amountCents / 100)}
                          </span>
                        </p>
                        <p className="text-[11px] text-slate-400 truncate">
                          {mp.paymentMethod.replace('_', ' ')} · Ref: {mp.paymentReference}
                        </p>
                        {mp.adminNote && (
                          <p className="text-[11px] text-amber-200 mt-0.5">Admin: {mp.adminNote}</p>
                        )}
                      </div>
                      <div className="text-end shrink-0">
                        <span
                          className={`font-semibold uppercase text-[11px] ${
                            mp.status === 'approved'
                              ? 'text-emerald-300'
                              : mp.status === 'rejected'
                              ? 'text-rose-300'
                              : 'text-amber-300'
                          }`}
                        >
                          {mp.status === 'pending' ? 'Awaiting Approval' : mp.status}
                        </span>
                        <div className="text-[10px] font-mono text-slate-500">
                          {formatDateTime(mp.createdAt)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* ========================================================================
          AUTOMATED TIER-BASED CUSTOMER REWARDS (Regular < Bronze < Silver < Gold)
         ======================================================================== */}
      {tierRewards && (
        <section className="rounded-xl border border-amber-400/35 bg-[#0B152C] p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#1E3158] pb-4">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-widest text-amber-400 flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5" />
                Automated Tier-Based Customer Rewards
              </div>
              <h3 className="font-display text-lg font-bold text-white mt-0.5 flex items-center gap-2">
                <Award className="h-5 w-5 text-amber-400" />
                Your Active Reward Tier: {tierRewards.effectiveTier}
              </h3>
              <p className="text-xs text-slate-400 mt-1">
                {formatRewardTypeLabel(tierRewards.config.rewardType)} ·{' '}
                {formatRewardFrequencyLabel(tierRewards.config.rewardFrequency)} · Period{' '}
                <span className="font-mono text-slate-200">{tierRewards.currentPeriodKey}</span>. Upgrading your membership tier automatically unlocks higher tier rewards.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {tierRewards.config.rewardFrequency === 'per_qualifying_event' && (
                <input
                  type="text"
                  value={qualifyingEventRef}
                  onChange={(e) => setQualifyingEventRef(e.target.value)}
                  placeholder="Qualifying event code"
                  className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-xs text-white"
                />
              )}
              <button
                type="button"
                disabled={
                  claimingTierReward ||
                  !tierRewards.config.isEnabled ||
                  tierRewards.alreadyClaimedCurrentPeriod ||
                  accountStatus === 'suspended'
                }
                onClick={() => void handleClaimTierReward()}
                className="min-h-[44px] rounded-xl bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 disabled:opacity-50 px-5 py-2.5 text-xs font-bold text-[#060D1F] inline-flex items-center gap-2 cursor-pointer"
              >
                <Coins className="h-4 w-4" />
                {!tierRewards.config.isEnabled
                  ? 'Tier Rewards Paused'
                  : tierRewards.alreadyClaimedCurrentPeriod
                  ? `Claimed for ${tierRewards.currentPeriodKey}`
                  : claimingTierReward
                  ? 'Verifying & Recording...'
                  : `Claim ${tierRewards.effectiveTier} Reward (${formatTierRewardValue(
                      tierRewards.applicableValue,
                      tierRewards.config.rewardType,
                      tierRewards.config.currency
                    )})`}
              </button>
            </div>
          </div>

          {/* 4-Tier Hierarchy Comparison Strip (Regular < Bronze < Silver < Gold) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {(
              [
                {
                  tier: 'REGULAR' as CustomerRewardTier,
                  label: tierRewards.config.regularLabel,
                  value: tierRewards.config.regularRewardValue,
                  accentText: 'text-slate-200',
                  borderActive: 'border-slate-300/70 bg-slate-500/15',
                },
                {
                  tier: 'BRONZE' as CustomerRewardTier,
                  label: tierRewards.config.bronzeLabel,
                  value: tierRewards.config.bronzeRewardValue,
                  accentText: 'text-orange-300',
                  borderActive: 'border-orange-400/70 bg-orange-500/15',
                },
                {
                  tier: 'SILVER' as CustomerRewardTier,
                  label: tierRewards.config.silverLabel,
                  value: tierRewards.config.silverRewardValue,
                  accentText: 'text-sky-300',
                  borderActive: 'border-sky-400/70 bg-sky-500/15',
                },
                {
                  tier: 'GOLD' as CustomerRewardTier,
                  label: tierRewards.config.goldLabel,
                  value: tierRewards.config.goldRewardValue,
                  accentText: 'text-amber-300',
                  borderActive: 'border-amber-400/80 bg-amber-500/15',
                },
              ] as const
            ).map((item) => {
              const isMine = tierRewards.effectiveTier === item.tier;
              return (
                <div
                  key={item.tier}
                  className={`rounded-xl border p-3.5 transition ${
                    isMine ? item.borderActive : 'border-[#1E3158] bg-[#060D1F]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-[11px] font-bold uppercase tracking-wider ${item.accentText}`}>
                      {item.tier}
                    </span>
                    {isMine && (
                      <span className="text-[10px] font-bold uppercase text-emerald-300">
                        Your Tier
                      </span>
                    )}
                  </div>
                  <div className="font-mono tabular-nums text-lg font-bold text-white mt-1">
                    {formatTierRewardValue(
                      item.value,
                      tierRewards.config.rewardType,
                      tierRewards.config.currency
                    )}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                    {item.label} · {formatRewardFrequencyLabel(tierRewards.config.rewardFrequency)}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-3 gap-3 text-xs">
            <div className="rounded-lg border border-[#1E3158] bg-[#060D1F] p-3">
              <div className="text-[11px] text-slate-400">Tier Rewards Credited</div>
              <div className="font-mono font-bold text-emerald-300 mt-0.5">
                {formatCurrency(tierRewards.creditedCashCents / 100)}
              </div>
            </div>
            <div className="rounded-lg border border-[#1E3158] bg-[#060D1F] p-3">
              <div className="text-[11px] text-slate-400">Pending Admin Credit</div>
              <div className="font-mono font-bold text-amber-300 mt-0.5">
                {formatCurrency(tierRewards.pendingCashCents / 100)}
              </div>
            </div>
            <div className="rounded-lg border border-[#1E3158] bg-[#060D1F] p-3">
              <div className="text-[11px] text-slate-400">Tier Claims Recorded</div>
              <div className="font-mono font-bold text-white mt-0.5">
                {tierRewards.claimHistory.length}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* ========================================================================
          SYSTEM 2: INDEPENDENT DAILY CHECK-IN CASH BENEFITS
         ======================================================================== */}
      <DailyCheckInWidget
        uid={uid}
        overview={overview}
        summary={dailyCheckIn}
        orbitXpBalance={orbitXp.account.balance_xp}
        accountStatus={accountStatus}
        onCheckInSuccess={onRefresh}
      />

      {/* ========================================================================
          CUSTOMER REWARD TRANSACTION HISTORY (TIER REWARDS & DAILY CHECK-IN)
         ======================================================================== */}
      <section className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E3158] pb-3">
          <div>
            <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
              <Coins className="h-4 w-4 text-amber-400" />
              Reward Transaction History
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Immutable ledger of your Tier Customer Rewards and Daily Check-In benefits with tier, reward amount, date, and transaction reference.
            </p>
          </div>
          <span className="font-mono text-xs text-emerald-300 font-semibold">
            {rewardTransactions.length} Record{rewardTransactions.length === 1 ? '' : 's'}
          </span>
        </div>

        {rewardTransactions.length === 0 ? (
          <p className="text-xs text-slate-400 py-6 text-center">
            No reward records yet. Claim your tier reward or complete a daily check-in above.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-start">
              <thead className="text-[11px] uppercase text-slate-400 border-b border-[#1E3158]">
                <tr>
                  <th className="py-2 text-start">Source / Tier</th>
                  <th className="py-2 text-start">Reference &amp; Description</th>
                  <th className="py-2 text-end">Reward Amount</th>
                  <th className="py-2 text-end">Credit Status</th>
                  <th className="py-2 text-end">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#162647]">
                {rewardTransactions.slice(0, 30).map((rt) => (
                  <tr key={rt.id}>
                    <td className="py-2.5">
                      <div className="font-mono text-[11px] text-amber-300">
                        {rt.source === 'tier_reward'
                          ? 'TIER REWARD'
                          : rt.source === 'daily_checkin'
                          ? 'DAILY CHECK-IN'
                          : rt.source === 'daily_shake'
                          ? 'DAILY SHAKE'
                          : 'ADMIN REWARD'}
                      </div>
                      {rt.customerTier && (
                        <div className="text-[10px] font-bold text-sky-300">
                          {rt.customerTier} TIER
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 text-slate-200">
                      {rt.transactionReference && (
                        <div className="font-mono text-[10px] text-slate-400">
                          Ref: {rt.transactionReference}
                        </div>
                      )}
                      <div>{rt.description}</div>
                    </td>
                    <td className="py-2.5 font-mono tabular-nums text-end font-semibold text-emerald-300">
                      {rt.rewardType === 'points_xp' && rt.cashAmountCents === 0
                        ? `+${Number(rt.rewardValue || 0).toLocaleString()} XP`
                        : rt.cashAmountCents > 0
                        ? `+${formatCurrency(rt.cashAmountCents / 100)}`
                        : '$0.00'}
                    </td>
                    <td className="py-2.5 text-end font-semibold">
                      <span
                        className={
                          rt.creditStatus === 'credited'
                            ? 'text-emerald-300'
                            : rt.creditStatus === 'pending_authorization'
                            ? 'text-amber-300'
                            : rt.creditStatus === 'declined'
                            ? 'text-rose-300'
                            : 'text-slate-400'
                        }
                      >
                        {rt.creditStatus === 'credited'
                          ? 'Credited to Balance'
                          : rt.creditStatus === 'pending_authorization'
                          ? 'Pending Admin Credit'
                          : rt.creditStatus === 'declined'
                          ? 'Declined'
                          : '$0 / No Prize'}
                      </span>
                    </td>
                    <td className="py-2.5 font-mono tabular-nums text-end text-slate-400">
                      {formatDateTime(rt.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* ACTIVE MEMBERSHIP BENEFITS MATRIX */}
      <section className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-[#1E3158] pb-3">
          <div>
            <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              Bronze, Silver &amp; Gold Membership Benefits
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Active fee discounts apply strictly to OrbitInvest platform &amp; service fees once your membership tier is active.
            </p>
          </div>
          <span className="font-mono tabular-nums text-xs font-bold text-amber-300">
            {feeDiscounts.txFeeDiscountPercent}% Tx · {feeDiscounts.serviceFeeDiscountPercent}% Svc
          </span>
        </div>

        <div className="divide-y divide-[#162647]">
          {benefits.map((bf) => {
            const unlocked =
              bf.is_enabled === 1 &&
              feeDiscounts.status !== 'suspended' &&
              feeDiscounts.status !== 'expired' &&
              TIER_ORDER[membership.current_tier] >= TIER_ORDER[bf.tier];

            return (
              <div
                key={bf.id}
                className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-4 text-xs"
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center gap-2">
                    {unlocked ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                    ) : (
                      <Lock className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                    )}
                    <span className="font-semibold text-white">{bf.title}</span>
                    <span className="text-[11px] font-mono text-amber-300">{bf.tier}</span>
                  </div>
                  <p className="text-[11px] text-slate-400 ps-5">{bf.description}</p>
                </div>
                <span
                  className={`text-[11px] font-semibold shrink-0 ${
                    bf.is_enabled !== 1
                      ? 'text-slate-500'
                      : unlocked
                      ? 'text-emerald-300'
                      : 'text-slate-400'
                  }`}
                >
                  {bf.is_enabled !== 1 ? 'Disabled' : unlocked ? 'Unlocked' : 'Locked'}
                </span>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
