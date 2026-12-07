import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { auth, db } from './firebase';
import {
  CustomerRewardFrequency,
  CustomerRewardTier,
  CustomerRewardType,
  CustomerTierRewardSummary,
  DailyCheckInEntryRecord,
  DailyShakeConfigClient,
  DailyShakeEntryRecord,
  DailyShakePrizeConfig,
  EligibleSourceKey,
  MembershipPaymentRecord,
  NotificationRecord,
  OrbitXpActivityRecord,
  OrbitXpTransactionRecord,
  RewardCreditStatus,
  RewardTransactionRecord,
  TierRewardClaimRecord,
  TrustPremiumBenefitRecord,
  TrustPremiumCampaignRecord,
  TrustPremiumConfigClient,
  TrustPremiumHistoryRecord,
  TrustPremiumLessonRecord,
  TrustPremiumManualRequestRecord,
  TrustPremiumOverviewPayload,
  TrustPremiumReferralRecord,
  TrustStatus,
  TrustTier,
} from '../types';
import {
  centsToDollars,
  formatCalendarDateInTz,
  getSecondsUntilNextCalendarDay,
  shiftCalendarDate,
} from './orbitMath';
import { generateSafeFirestoreId, timestampToIso } from './firestoreFinancials';
import {
  computeRewardPeriodKey,
  computeTierRewardForCustomer,
  normalizeCustomerRewardsConfig,
  resolveEffectiveCustomerRewardTier,
} from './tierRewards';

export interface ExtendedTrustPremiumOverview extends TrustPremiumOverviewPayload {
  lessonDocIds: Record<number, string>;
  campaignDocIds: Record<number, string>;
}

const DEFAULT_CONFIG: TrustPremiumConfigClient = {
  isEnabled: true,
  bronzeEnabled: true,
  silverEnabled: true,
  goldEnabled: true,
  bronzeThresholdUsd: 250,
  silverThresholdUsd: 1000,
  goldThresholdUsd: 5000,
  bronzeRequirementNote:
    'Complete the Bronze qualification payment and receive Super Admin payment approval to unlock Bronze membership benefits.',
  silverRequirementNote:
    'Complete the Silver qualification payment and receive Super Admin payment approval to unlock Silver membership benefits.',
  goldRequirementNote:
    'Complete the Gold qualification payment and receive Super Admin payment approval to unlock Gold VIP membership benefits.',
  qualificationCurrency: 'USD',
  eligibleSources: ['verified_deposits'],
  maintainBalanceRequired: false,
  minHoldingDays: 0,
  membershipValidityDays: 365,
  renewalRequired: false,
  gracePeriodDays: 14,
  checkinEnabled: true,
  checkinCashRewardEnabled: true,
  checkinCashRewardCents: 50,
  checkinStreakBonusCashCents: 100,
  checkinDailyXp: 25,
  checkinStreakBonusEnabled: true,
  checkinStreakBonusEveryDays: 7,
  checkinStreakBonusXp: 100,
  checkinTimezone: 'UTC',
  xpEnabled: true,
  xpDailyCap: 500,
  xpExpiryDays: 365,
  xpRedemptionEnabled: false,
  referralXpReward: 250,
  referralRequiresVerifiedDeposit: true,
};

export const DEFAULT_SHAKE_PRIZES_CLIENT: DailyShakePrizeConfig[] = [
  {
    id: 'shake_no_prize',
    label: 'Try Again Tomorrow',
    cashAmountCents: 0,
    probabilityWeight: 55,
    dailyWinCap: 0,
    isEnabled: true,
  },
  {
    id: 'shake_starter_50',
    label: '$0.50 Starter Cash Prize',
    cashAmountCents: 50,
    probabilityWeight: 28,
    dailyWinCap: 0,
    isEnabled: true,
  },
  {
    id: 'shake_boost_200',
    label: '$2.00 Daily Boost Cash',
    cashAmountCents: 200,
    probabilityWeight: 12,
    dailyWinCap: 25,
    isEnabled: true,
  },
  {
    id: 'shake_orbit_500',
    label: '$5.00 Orbit Cash Reward',
    cashAmountCents: 500,
    probabilityWeight: 4,
    dailyWinCap: 10,
    isEnabled: true,
  },
  {
    id: 'shake_grand_2500',
    label: '$25.00 Grand Cash Prize',
    cashAmountCents: 2500,
    probabilityWeight: 1,
    dailyWinCap: 2,
    isEnabled: true,
  },
];

function computeNextTierInfo(
  paidQualifyingCents: number,
  currentTier: TrustTier,
  cfg: TrustPremiumConfigClient
): {
  targetTier: 'BRONZE' | 'SILVER' | 'GOLD' | null;
  thresholdCents: number;
  remainingCents: number;
  progressPercent: number;
} {
  const tiers: Array<{ tier: 'BRONZE' | 'SILVER' | 'GOLD'; enabled: boolean; cents: number }> = [
    { tier: 'BRONZE', enabled: cfg.bronzeEnabled, cents: Math.round(cfg.bronzeThresholdUsd * 100) },
    { tier: 'SILVER', enabled: cfg.silverEnabled, cents: Math.round(cfg.silverThresholdUsd * 100) },
    { tier: 'GOLD', enabled: cfg.goldEnabled, cents: Math.round(cfg.goldThresholdUsd * 100) },
  ];
  const order: Record<TrustTier, number> = { NONE: 0, BRONZE: 1, SILVER: 2, GOLD: 3 };
  const next = tiers.find((t) => t.enabled && order[t.tier] > order[currentTier]);
  if (!next) {
    return {
      targetTier: null,
      thresholdCents: Math.round(cfg.goldThresholdUsd * 100),
      remainingCents: 0,
      progressPercent: 100,
    };
  }
  const remainingCents = Math.max(0, next.cents - paidQualifyingCents);
  const progressPercent =
    next.cents > 0 ? Math.min(100, Math.max(0, Math.round((paidQualifyingCents / next.cents) * 100))) : 0;
  return {
    targetTier: next.tier,
    thresholdCents: next.cents,
    remainingCents,
    progressPercent,
  };
}

export async function fetchCustomerTrustPremiumOverview(
  uid: string
): Promise<ExtendedTrustPremiumOverview> {
  const readFresh = async (ref: ReturnType<typeof doc>) => {
    try {
      return await getDocFromServer(ref);
    } catch {
      return await getDoc(ref).catch(() => null);
    }
  };

  const [
    cfgSnap,
    memSnap,
    benefitsSnap,
    xpAcctSnap,
    xpTxsSnap,
    xpActSnap,
    checkInsSnap,
    shakeCfgSnap,
    shakeEntriesSnap,
    tierRewardsCfgSnap,
    tierRewardClaimsSnap,
    memPaymentsSnap,
    rewardTxSnap,
    lessonsSnap,
    lessonCompsSnap,
    campaignsSnap,
    campClaimsSnap,
    refsSnap,
    histSnap,
    manualReqSnap,
    notifSnap,
    cashSnap,
    depositsSnap,
    withdrawalsSnap,
    holdingsSnap,
    combinedSnap,
    stratSnap,
  ] = await Promise.all([
    readFresh(doc(db, 'trustPremiumConfig', 'default')),
    readFresh(doc(db, 'trustPremiumMemberships', uid)),
    getDocs(collection(db, 'trustPremiumBenefits')).catch(() => null),
    getDoc(doc(db, 'orbitXpAccounts', uid)).catch(() => null),
    getDocs(query(collection(db, 'orbitXpTransactions'), where('userId', '==', uid))).catch(() => null),
    getDocs(collection(db, 'orbitXpActivities')).catch(() => null),
    getDocs(query(collection(db, 'dailyCheckIns'), where('userId', '==', uid))).catch(() => null),
    getDoc(doc(db, 'dailyShakeConfig', 'default')).catch(() => null),
    getDocs(query(collection(db, 'dailyShakeEntries'), where('userId', '==', uid))).catch(() => null),
    readFresh(doc(db, 'customerRewardsConfig', 'default')),
    getDocs(query(collection(db, 'tierRewardClaims'), where('userId', '==', uid))).catch(() => null),
    getDocs(query(collection(db, 'membershipPayments'), where('userId', '==', uid))).catch(() => null),
    getDocs(query(collection(db, 'rewardTransactions'), where('userId', '==', uid))).catch(() => null),
    getDocs(query(collection(db, 'trustPremiumLessons'), where('isEnabled', '==', true))).catch(() => null),
    getDocs(query(collection(db, 'trustPremiumLessonCompletions'), where('userId', '==', uid))).catch(() => null),
    getDocs(query(collection(db, 'trustPremiumCampaigns'), where('isActive', '==', true))).catch(() => null),
    getDocs(query(collection(db, 'trustPremiumCampaignClaims'), where('userId', '==', uid))).catch(() => null),
    getDocs(query(collection(db, 'trustPremiumReferrals'), where('referrerUserId', '==', uid))).catch(() => null),
    getDocs(query(collection(db, 'trustPremiumHistory'), where('userId', '==', uid))).catch(() => null),
    getDocs(query(collection(db, 'trustPremiumManualRequests'), where('userId', '==', uid))).catch(() => null),
    getDocs(query(collection(db, 'trustPremiumNotifications'), where('userId', '==', uid))).catch(() => null),
    getDoc(doc(db, 'customerCashAccounts', uid)).catch(() => null),
    getDocs(query(collection(db, 'deposits'), where('userId', '==', uid))).catch(() => null),
    getDocs(query(collection(db, 'withdrawalRequests'), where('userId', '==', uid))).catch(() => null),
    getDocs(query(collection(db, 'customerHoldings'), where('userId', '==', uid))).catch(() => null),
    getDocs(query(collection(db, 'combinedPortfolios'), where('userId', '==', uid))).catch(() => null),
    getDocs(query(collection(db, 'strategySubscriptions'), where('userId', '==', uid))).catch(() => null),
  ]);

  const rawCfg = cfgSnap?.exists() ? cfgSnap.data() : null;
  const config: TrustPremiumConfigClient = {
    isEnabled: rawCfg ? rawCfg.isEnabled !== false : DEFAULT_CONFIG.isEnabled,
    bronzeEnabled: rawCfg ? rawCfg.bronzeEnabled !== false : DEFAULT_CONFIG.bronzeEnabled,
    silverEnabled: rawCfg ? rawCfg.silverEnabled !== false : DEFAULT_CONFIG.silverEnabled,
    goldEnabled: rawCfg ? rawCfg.goldEnabled !== false : DEFAULT_CONFIG.goldEnabled,
    bronzeThresholdUsd: rawCfg
      ? centsToDollars(Number(rawCfg.bronzeThresholdCents ?? 25000))
      : DEFAULT_CONFIG.bronzeThresholdUsd,
    silverThresholdUsd: rawCfg
      ? centsToDollars(Number(rawCfg.silverThresholdCents ?? 100000))
      : DEFAULT_CONFIG.silverThresholdUsd,
    goldThresholdUsd: rawCfg
      ? centsToDollars(Number(rawCfg.goldThresholdCents ?? 500000))
      : DEFAULT_CONFIG.goldThresholdUsd,
    bronzeRequirementNote:
      typeof rawCfg?.bronzeRequirementNote === 'string' && rawCfg.bronzeRequirementNote.trim()
        ? rawCfg.bronzeRequirementNote
        : DEFAULT_CONFIG.bronzeRequirementNote,
    silverRequirementNote:
      typeof rawCfg?.silverRequirementNote === 'string' && rawCfg.silverRequirementNote.trim()
        ? rawCfg.silverRequirementNote
        : DEFAULT_CONFIG.silverRequirementNote,
    goldRequirementNote:
      typeof rawCfg?.goldRequirementNote === 'string' && rawCfg.goldRequirementNote.trim()
        ? rawCfg.goldRequirementNote
        : DEFAULT_CONFIG.goldRequirementNote,
    qualificationCurrency: String(rawCfg?.qualificationCurrency || 'USD'),
    eligibleSources: Array.isArray(rawCfg?.eligibleSources)
      ? (rawCfg.eligibleSources as EligibleSourceKey[])
      : DEFAULT_CONFIG.eligibleSources,
    maintainBalanceRequired: Boolean(rawCfg?.maintainBalanceRequired),
    minHoldingDays: Number(rawCfg?.minHoldingDays ?? 0),
    membershipValidityDays: Number(rawCfg?.membershipValidityDays ?? 365),
    renewalRequired: Boolean(rawCfg?.renewalRequired),
    gracePeriodDays: Number(rawCfg?.gracePeriodDays ?? 14),
    checkinEnabled: rawCfg ? rawCfg.checkinEnabled !== false : true,
    checkinCashRewardEnabled: rawCfg ? rawCfg.checkinCashRewardEnabled !== false : true,
    checkinCashRewardCents: Math.max(0, Math.round(Number(rawCfg?.checkinCashRewardCents ?? 50))),
    checkinStreakBonusCashCents: Math.max(
      0,
      Math.round(Number(rawCfg?.checkinStreakBonusCashCents ?? 100))
    ),
    checkinDailyXp: Number(rawCfg?.checkinDailyXp ?? 25),
    checkinStreakBonusEnabled: rawCfg ? rawCfg.checkinStreakBonusEnabled !== false : true,
    checkinStreakBonusEveryDays: Number(rawCfg?.checkinStreakBonusEveryDays ?? 7),
    checkinStreakBonusXp: Number(rawCfg?.checkinStreakBonusXp ?? 100),
    checkinTimezone: String(rawCfg?.checkinTimezone || 'UTC'),
    xpEnabled: rawCfg ? rawCfg.xpEnabled !== false : true,
    xpDailyCap: Number(rawCfg?.xpDailyCap ?? 500),
    xpExpiryDays: Number(rawCfg?.xpExpiryDays ?? 365),
    xpRedemptionEnabled: Boolean(rawCfg?.xpRedemptionEnabled),
    referralXpReward: Number(rawCfg?.referralXpReward ?? 250),
    referralRequiresVerifiedDeposit: rawCfg ? rawCfg.referralRequiresVerifiedDeposit !== false : true,
  };

  const nowIso = new Date().toISOString();

  // Membership Payments submitted by customer (approved by Super Admin only)
  const membershipPayments: MembershipPaymentRecord[] = (memPaymentsSnap?.docs || [])
    .map((d) => {
      const p = d.data();
      return {
        id: String(p.id || d.id),
        userId: String(p.userId || uid),
        customerEmail: String(p.customerEmail || ''),
        requestedTier: (p.requestedTier || 'BRONZE') as 'BRONZE' | 'SILVER' | 'GOLD',
        amountCents: Math.max(0, Math.round(Number(p.amountCents || 0))),
        currency: String(p.currency || config.qualificationCurrency || 'USD'),
        paymentMethod: (p.paymentMethod || 'bank_transfer') as MembershipPaymentRecord['paymentMethod'],
        paymentReference: String(p.paymentReference || ''),
        customerNote: typeof p.customerNote === 'string' ? p.customerNote : null,
        status: (p.status || 'pending') as MembershipPaymentRecord['status'],
        adminNote: typeof p.adminNote === 'string' ? p.adminNote : null,
        approvedBy: typeof p.approvedBy === 'string' ? p.approvedBy : null,
        createdAt: timestampToIso(p.createdAt) || nowIso,
        reviewedAt: p.reviewedAt ? timestampToIso(p.reviewedAt) : null,
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const approvedPaymentsCents = membershipPayments
    .filter((p) => p.status === 'approved')
    .reduce((sum, p) => sum + p.amountCents, 0);

  // Informational ledger snapshot (never auto-upgrades membership without Super Admin payment approval)
  const verifiedDepositsGrossCents = (depositsSnap?.docs || []).reduce((sum, d) => {
    const data = d.data();
    const st = String(data.status || '').toUpperCase();
    return st === 'APPROVED' || st === 'CREDITED' ? sum + Number(data.amountCents || 0) : sum;
  }, 0);
  const completedWithdrawalsCents = (withdrawalsSnap?.docs || []).reduce((sum, d) => {
    const data = d.data();
    return String(data.status || '').toUpperCase() === 'COMPLETED'
      ? sum + Number(data.grossAmountCents || 0)
      : sum;
  }, 0);
  const verifiedDepositsNetCents = Math.max(0, verifiedDepositsGrossCents - completedWithdrawalsCents);
  const availableCashCents = cashSnap?.exists()
    ? Number(cashSnap.data().availableCents ?? cashSnap.data().availableCashCents ?? 0)
    : 0;
  const reconciledHoldingsCents = (holdingsSnap?.docs || []).reduce(
    (s, d) => s + Number(d.data().totalCostBasisCents || 0),
    0
  );
  const combinedPortfoliosCents = (combinedSnap?.docs || []).reduce(
    (s, d) => s + Number(d.data().totalAllocatedCents || 0),
    0
  );
  const strategySubscriptionsCents = (stratSnap?.docs || []).reduce(
    (s, d) => s + Number(d.data().allocatedAmountCents || 0),
    0
  );

  // Preserve existing Super Admin-recorded membership tiers; NEVER auto-upgrade from check-ins or shakes
  const memData = memSnap?.exists() ? memSnap.data() : null;
  const paidQualificationCents = Math.max(
    approvedPaymentsCents,
    Number(memData?.paidQualificationCents || 0)
  );
  const qualifyingCents = Math.max(
    paidQualificationCents,
    Number(memData?.verifiedQualifyingCents || 0)
  );

  const isManualOverride = Boolean(memData?.isManualOverride);
  const currentTier: TrustTier =
    isManualOverride && memData?.manualOverrideTier
      ? (memData.manualOverrideTier as TrustTier)
      : memData?.currentTier
        ? (memData.currentTier as TrustTier)
        : 'NONE';

  const status: TrustStatus = memData?.status
    ? (memData.status as TrustStatus)
    : currentTier !== 'NONE'
      ? 'active'
      : 'not_qualified';

  const membership = {
    user_id: 1,
    current_tier: currentTier,
    status,
    verified_qualifying_cents: paidQualificationCents > 0 ? paidQualificationCents : qualifyingCents,
    qualified_at: memData?.qualifiedAt ? timestampToIso(memData.qualifiedAt) : null,
    activated_at: memData?.activatedAt ? timestampToIso(memData.activatedAt) : null,
    expires_at: memData?.expiresAt ? timestampToIso(memData.expiresAt) : null,
    grace_until: memData?.graceUntil ? timestampToIso(memData.graceUntil) : null,
    last_evaluated_at: memData?.updatedAt ? timestampToIso(memData.updatedAt) : nowIso,
    is_manual_override: isManualOverride ? 1 : 0,
    manual_override_tier: (memData?.manualOverrideTier as TrustTier | null) || null,
    manual_override_reason:
      typeof memData?.manualOverrideReason === 'string' ? memData.manualOverrideReason : null,
    suspended_reason: typeof memData?.suspendedReason === 'string' ? memData.suspendedReason : null,
    updated_at: memData?.updatedAt ? timestampToIso(memData.updatedAt) : nowIso,
    breakdown: {
      currency: config.qualificationCurrency,
      fxRateFromUsd: 1,
      eligibleSources: config.eligibleSources,
      verifiedDepositsGrossCents,
      completedWithdrawalsCents,
      verifiedDepositsNetCents,
      availableCashCents,
      reconciledHoldingsCents,
      combinedPortfoliosCents,
      strategySubscriptionsCents,
      realizedLossAdjustmentCents: 0,
      finalQualifyingUsdCents: paidQualificationCents,
      finalQualifyingCurrencyCents: paidQualificationCents,
      minHoldingDaysApplied: config.minHoldingDays,
    },
    nextTier: computeNextTierInfo(paidQualificationCents, currentTier, config),
  };

  const benefits: TrustPremiumBenefitRecord[] = (benefitsSnap?.docs || [])
    .map((d, idx) => {
      const data = d.data();
      return {
        id: idx + 1,
        tier: (data.tier || 'BRONZE') as 'BRONZE' | 'SILVER' | 'GOLD',
        code: String(data.code || d.id),
        title: String(data.title || d.id),
        description: String(data.description || ''),
        benefit_type: (data.benefitType || 'custom') as TrustPremiumBenefitRecord['benefit_type'],
        value_percent: Number(data.valuePercent ?? 0),
        value_text: typeof data.valueText === 'string' ? data.valueText : null,
        is_enabled: data.isEnabled === false ? 0 : 1,
        sort_order: Number(data.sortOrder ?? idx + 1),
        created_at: nowIso,
        updated_at: nowIso,
      };
    })
    .sort((a, b) => a.sort_order - b.sort_order);

  const isDiscountActive =
    config.isEnabled &&
    currentTier !== 'NONE' &&
    (status === 'active' || status === 'manual_override' || status === 'grace_period');

  const tierOrder: Record<TrustTier, number> = { NONE: 0, BRONZE: 1, SILVER: 2, GOLD: 3 };
  const activeTierBenefits = isDiscountActive
    ? benefits.filter((b) => b.is_enabled === 1 && tierOrder[b.tier] <= tierOrder[currentTier])
    : [];

  const txFeeDiscountPercent = activeTierBenefits
    .filter((b) => b.benefit_type === 'tx_fee_discount')
    .reduce((max, b) => Math.max(max, b.value_percent), 0);
  const serviceFeeDiscountPercent = activeTierBenefits
    .filter((b) => b.benefit_type === 'service_fee_discount')
    .reduce((max, b) => Math.max(max, b.value_percent), 0);

  const feeDiscounts = {
    tier: currentTier,
    status,
    txFeeDiscountPercent,
    serviceFeeDiscountPercent,
    prioritySupport: isDiscountActive && tierOrder[currentTier] >= 2,
    campaignAccess: isDiscountActive && tierOrder[currentTier] >= 1,
    vipPrivilege: isDiscountActive && currentTier === 'GOLD',
    isDiscountActive,
  };

  // Reward Transactions (unified cash rewards ledger for Daily Check-In + Daily Shake)
  const rewardTransactions: RewardTransactionRecord[] = (rewardTxSnap?.docs || [])
    .map((d) => {
      const t = d.data();
      return {
        id: String(t.id || d.id),
        userId: String(t.userId || uid),
        customerEmail: typeof t.customerEmail === 'string' ? t.customerEmail : undefined,
        source: (t.source || 'daily_checkin') as RewardTransactionRecord['source'],
        sourceRefId: String(t.sourceRefId || ''),
        customerTier:
          t.customerTier === 'REGULAR' ||
          t.customerTier === 'BRONZE' ||
          t.customerTier === 'SILVER' ||
          t.customerTier === 'GOLD'
            ? (t.customerTier as CustomerRewardTier)
            : null,
        rewardType:
          t.rewardType === 'fixed_cash' ||
          t.rewardType === 'percentage_bonus' ||
          t.rewardType === 'points_xp'
            ? (t.rewardType as CustomerRewardType)
            : null,
        rewardFrequency:
          t.rewardFrequency === 'daily' ||
          t.rewardFrequency === 'weekly' ||
          t.rewardFrequency === 'monthly' ||
          t.rewardFrequency === 'per_qualifying_event'
            ? (t.rewardFrequency as CustomerRewardFrequency)
            : null,
        rewardValue: typeof t.rewardValue === 'number' ? t.rewardValue : null,
        periodKey: typeof t.periodKey === 'string' ? t.periodKey : null,
        transactionReference:
          typeof t.transactionReference === 'string' ? t.transactionReference : null,
        cashAmountCents: Math.max(0, Math.round(Number(t.cashAmountCents || 0))),
        creditStatus: (t.creditStatus || 'pending_authorization') as RewardCreditStatus,
        description: String(t.description || ''),
        prizeLabel: typeof t.prizeLabel === 'string' ? t.prizeLabel : null,
        streakCount: typeof t.streakCount === 'number' ? t.streakCount : null,
        adminNote: typeof t.adminNote === 'string' ? t.adminNote : null,
        authorizedBy: typeof t.authorizedBy === 'string' ? t.authorizedBy : null,
        ledgerTransactionId: typeof t.ledgerTransactionId === 'string' ? t.ledgerTransactionId : null,
        createdAt: timestampToIso(t.createdAt) || nowIso,
        creditedAt: t.creditedAt ? timestampToIso(t.creditedAt) : null,
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  // SYSTEM 2: INDEPENDENT DAILY CHECK-IN CASH BENEFITS (preserving all existing records)
  const checkInHistory: DailyCheckInEntryRecord[] = (checkInsSnap?.docs || [])
    .map((d, idx) => {
      const data = d.data();
      const baseCash = Math.max(0, Math.round(Number(data.cashRewardCents ?? 0)));
      const bonusCash = Math.max(0, Math.round(Number(data.bonusCashCents ?? 0)));
      const defaultStatus: RewardCreditStatus =
        baseCash + bonusCash > 0 ? 'pending_authorization' : 'zero_reward';
      return {
        id: idx + 1,
        docId: d.id,
        checkin_date: String(data.checkinDate || ''),
        server_utc_at: timestampToIso(data.createdAt) || nowIso,
        timezone: String(data.timezone || config.checkinTimezone),
        streak_count: Number(data.streakCount ?? 1),
        xp_awarded: Number(data.xpAwarded ?? 0),
        bonus_xp: Number(data.bonusXp ?? 0),
        cash_reward_cents: baseCash,
        bonus_cash_cents: bonusCash,
        credit_status: (data.creditStatus || defaultStatus) as RewardCreditStatus,
      };
    })
    .filter((x) => Boolean(x.checkin_date))
    .sort((a, b) => b.checkin_date.localeCompare(a.checkin_date));

  const now = new Date();
  const todayDate = formatCalendarDateInTz(now, config.checkinTimezone);
  const yesterdayDate = shiftCalendarDate(todayDate, -1);
  const checkedInToday = checkInHistory.some((h) => h.checkin_date === todayDate);
  const latestCheckIn = checkInHistory[0] || null;
  const currentStreak =
    latestCheckIn &&
    (latestCheckIn.checkin_date === todayDate || latestCheckIn.checkin_date === yesterdayDate)
      ? latestCheckIn.streak_count
      : 0;

  const checkInTotalCashCents = checkInHistory.reduce(
    (s, h) => s + h.cash_reward_cents + h.bonus_cash_cents,
    0
  );
  const checkInPendingCashCents = checkInHistory
    .filter((h) => h.credit_status === 'pending_authorization')
    .reduce((s, h) => s + h.cash_reward_cents + h.bonus_cash_cents, 0);
  const checkInCreditedCashCents = checkInHistory
    .filter((h) => h.credit_status === 'credited')
    .reduce((s, h) => s + h.cash_reward_cents + h.bonus_cash_cents, 0);

  const dailyCheckIn = {
    enabled: config.checkinEnabled,
    cashRewardEnabled: config.checkinCashRewardEnabled,
    dailyCashRewardCents: config.checkinCashRewardEnabled ? config.checkinCashRewardCents : 0,
    streakBonusCashCents:
      config.checkinCashRewardEnabled && config.checkinStreakBonusEnabled
        ? config.checkinStreakBonusCashCents
        : 0,
    checkedInToday,
    todayDate,
    timezone: config.checkinTimezone,
    currentStreak,
    totalDaysCheckedIn: checkInHistory.length,
    totalCashEarnedCents: checkInTotalCashCents,
    pendingCashCents: checkInPendingCashCents,
    creditedCashCents: checkInCreditedCashCents,
    lastCheckInDate: latestCheckIn?.checkin_date || null,
    dailyXpReward: config.checkinDailyXp,
    streakBonusEveryDays: config.checkinStreakBonusEveryDays,
    streakBonusXp: config.checkinStreakBonusXp,
    nextAvailableInSeconds: checkedInToday
      ? getSecondsUntilNextCalendarDay(now, config.checkinTimezone)
      : 0,
    history: checkInHistory,
  };

  // SYSTEM 3: INDEPENDENT DAILY SHAKE CASH PRIZE FEATURE
  const rawShake = shakeCfgSnap?.exists() ? shakeCfgSnap.data() : null;
  const shakePrizes: DailyShakePrizeConfig[] =
    rawShake && Array.isArray(rawShake.prizes) && rawShake.prizes.length > 0
      ? rawShake.prizes.map((p: Record<string, unknown>, idx: number) => ({
          id: String(p.id || `prize_${idx + 1}`),
          label: String(p.label || `Prize ${idx + 1}`),
          cashAmountCents: Math.max(0, Math.round(Number(p.cashAmountCents ?? 0))),
          probabilityWeight: Math.max(0, Number(p.probabilityWeight ?? 0)),
          dailyWinCap: Math.max(0, Math.round(Number(p.dailyWinCap ?? 0))),
          isEnabled: p.isEnabled !== false,
        }))
      : DEFAULT_SHAKE_PRIZES_CLIENT;

  const shakeConfig: DailyShakeConfigClient = {
    isEnabled: rawShake ? rawShake.isEnabled !== false : true,
    dailyParticipationLimitPerUser: Math.min(
      20,
      Math.max(1, Math.round(Number(rawShake?.dailyParticipationLimitPerUser ?? 1)))
    ),
    dailyRewardBudgetCents: Math.max(0, Math.round(Number(rawShake?.dailyRewardBudgetCents ?? 25000))),
    timezone: String(rawShake?.timezone || 'UTC'),
    prizes: shakePrizes,
    updatedAt: rawShake?.updatedAt ? timestampToIso(rawShake.updatedAt) : nowIso,
  };

  const shakeHistory: DailyShakeEntryRecord[] = (shakeEntriesSnap?.docs || [])
    .map((d) => {
      const e = d.data();
      return {
        id: String(e.id || d.id),
        userId: String(e.userId || uid),
        shakeDate: String(e.shakeDate || ''),
        attemptNumber: Math.max(1, Math.round(Number(e.attemptNumber ?? 1))),
        prizeId: String(e.prizeId || ''),
        prizeLabel: String(e.prizeLabel || ''),
        cashAmountCents: Math.max(0, Math.round(Number(e.cashAmountCents ?? 0))),
        creditStatus: (e.creditStatus || 'no_prize') as RewardCreditStatus,
        createdAt: timestampToIso(e.createdAt) || nowIso,
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const shakeTodayDate = formatCalendarDateInTz(now, shakeConfig.timezone);
  const shakesUsedToday = shakeHistory.filter((s) => s.shakeDate === shakeTodayDate).length;
  const shakesRemainingToday = Math.max(
    0,
    shakeConfig.dailyParticipationLimitPerUser - shakesUsedToday
  );

  const dailyShake = {
    config: shakeConfig,
    todayDate: shakeTodayDate,
    shakesUsedToday,
    shakesRemainingToday,
    totalCashWonCents: shakeHistory.reduce((s, h) => s + h.cashAmountCents, 0),
    pendingCashCents: shakeHistory
      .filter((h) => h.creditStatus === 'pending_authorization')
      .reduce((s, h) => s + h.cashAmountCents, 0),
    creditedCashCents: shakeHistory
      .filter((h) => h.creditStatus === 'credited')
      .reduce((s, h) => s + h.cashAmountCents, 0),
    nextResetInSeconds:
      shakesRemainingToday === 0
        ? getSecondsUntilNextCalendarDay(now, shakeConfig.timezone)
        : 0,
    history: shakeHistory,
  };

  // SYSTEM 4: PERMANENT AUTOMATED TIER-BASED CUSTOMER REWARDS (Regular < Bronze < Silver < Gold)
  const rawTierRewardsCfg = tierRewardsCfgSnap?.exists()
    ? (tierRewardsCfgSnap.data() as Record<string, unknown>)
    : null;
  const tierRewardsConfig = normalizeCustomerRewardsConfig(rawTierRewardsCfg);
  const effectiveRewardTier = resolveEffectiveCustomerRewardTier({
    currentTier,
    status,
    isManualOverride,
    manualOverrideTier: memData?.manualOverrideTier,
  });
  const computedTierReward = computeTierRewardForCustomer({
    tier: effectiveRewardTier,
    config: tierRewardsConfig,
    qualifyingBaseCents: qualifyingCents,
  });
  const currentTierPeriodKey = computeRewardPeriodKey(
    tierRewardsConfig.rewardFrequency,
    now,
    tierRewardsConfig.timezone,
  );
  const tierClaimHistory: TierRewardClaimRecord[] = (tierRewardClaimsSnap?.docs || [])
    .map((d) => {
      const c = d.data();
      return {
        id: String(c.id || d.id),
        userId: String(c.userId || uid),
        customerEmail: typeof c.customerEmail === 'string' ? c.customerEmail : undefined,
        customerTier: (c.customerTier || 'REGULAR') as CustomerRewardTier,
        rewardType: (c.rewardType || 'fixed_cash') as CustomerRewardType,
        rewardFrequency: (c.rewardFrequency || 'daily') as CustomerRewardFrequency,
        configuredValue: Math.max(0, Math.round(Number(c.configuredValue ?? 0))),
        cashAmountCents: Math.max(0, Math.round(Number(c.cashAmountCents ?? 0))),
        xpAwarded: Math.max(0, Math.round(Number(c.xpAwarded ?? 0))),
        periodKey: String(c.periodKey || ''),
        transactionReference: String(c.transactionReference || d.id),
        rewardTxId: typeof c.rewardTxId === 'string' ? c.rewardTxId : null,
        creditStatus: (c.creditStatus || 'pending_authorization') as RewardCreditStatus,
        description: String(c.description || ''),
        createdAt: timestampToIso(c.createdAt) || nowIso,
        creditedAt: c.authorizedAt ? timestampToIso(c.authorizedAt) : null,
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const alreadyClaimedCurrentPeriod =
    tierRewardsConfig.rewardFrequency !== 'per_qualifying_event' &&
    tierClaimHistory.some(
      (c) =>
        c.rewardFrequency === tierRewardsConfig.rewardFrequency &&
        c.periodKey === currentTierPeriodKey,
    );

  const tierRewards: CustomerTierRewardSummary = {
    config: tierRewardsConfig,
    effectiveTier: effectiveRewardTier,
    applicableValue: computedTierReward.configuredValue,
    applicableCashCents: computedTierReward.cashAmountCents,
    applicableXp: computedTierReward.xpAwarded,
    applicableLabel: computedTierReward.label,
    currentPeriodKey: currentTierPeriodKey,
    alreadyClaimedCurrentPeriod,
    totalCashEarnedCents: tierClaimHistory.reduce((s, c) => s + c.cashAmountCents, 0),
    pendingCashCents: tierClaimHistory
      .filter((c) => c.creditStatus === 'pending_authorization')
      .reduce((s, c) => s + c.cashAmountCents, 0),
    creditedCashCents: tierClaimHistory
      .filter((c) => c.creditStatus === 'credited')
      .reduce((s, c) => s + c.cashAmountCents, 0),
    totalXpEarned: tierClaimHistory.reduce((s, c) => s + c.xpAwarded, 0),
    claimHistory: tierClaimHistory,
  };

  // Lesson completions & lessons (preserved)
  const completedLessonMap = new Map<string, string>();
  (lessonCompsSnap?.docs || []).forEach((d) => {
    const data = d.data();
    if (data.lessonId) {
      completedLessonMap.set(String(data.lessonId), timestampToIso(data.createdAt) || nowIso);
    }
  });

  const lessonDocIds: Record<number, string> = {};
  const lessons: TrustPremiumLessonRecord[] = (lessonsSnap?.docs || [])
    .map((d, idx) => {
      const data = d.data();
      const numId = idx + 1;
      lessonDocIds[numId] = d.id;
      const completedAt = completedLessonMap.get(d.id) || null;
      return {
        id: numId,
        code: String(data.code || d.id),
        title: String(data.title || d.id),
        category: String(data.category || 'Education'),
        summary: String(data.summary || ''),
        content_body: String(data.contentBody || ''),
        duration_minutes: Number(data.durationMinutes ?? 4),
        xp_reward: Number(data.xpReward ?? 50),
        is_enabled: data.isEnabled === false ? 0 : 1,
        sort_order: Number(data.sortOrder ?? numId),
        is_completed: completedAt ? 1 : 0,
        completed_at: completedAt,
      };
    })
    .sort((a, b) => a.sort_order - b.sort_order);

  // Campaign claims & campaigns (preserved)
  const claimedCampaignMap = new Map<string, string>();
  (campClaimsSnap?.docs || []).forEach((d) => {
    const data = d.data();
    if (data.campaignId) {
      claimedCampaignMap.set(String(data.campaignId), timestampToIso(data.createdAt) || nowIso);
    }
  });

  const campaignDocIds: Record<number, string> = {};
  const campaigns: TrustPremiumCampaignRecord[] = (campaignsSnap?.docs || []).map((d, idx) => {
    const data = d.data();
    const numId = idx + 1;
    campaignDocIds[numId] = d.id;
    const claimedAt = claimedCampaignMap.get(d.id) || null;
    return {
      id: numId,
      code: String(data.code || d.id),
      title: String(data.title || d.id),
      description: String(data.description || ''),
      eligible_tiers_json: JSON.stringify(['NONE', 'BRONZE', 'SILVER', 'GOLD']),
      category: (data.category === 'announcement' ? 'announcement' : 'campaign') as
        | 'campaign'
        | 'announcement',
      reward_type: (data.rewardType || 'xp_bonus') as TrustPremiumCampaignRecord['reward_type'],
      reward_xp: Number(data.rewardXp ?? 0),
      starts_at: null,
      ends_at: null,
      max_claims: 1,
      current_claims: claimedAt ? 1 : 0,
      is_active: data.isActive === false ? 0 : 1,
      is_claimed: claimedAt ? 1 : 0,
      claimed_at: claimedAt,
    };
  });

  // Preserved ORBIT XP Account + derived activity XP
  const checkInXpSum = checkInHistory.reduce((s, h) => s + h.xp_awarded + h.bonus_xp, 0);
  const lessonXpSum = (lessonCompsSnap?.docs || []).reduce(
    (s, d) => s + Number(d.data().xpAwarded || 0),
    0
  );
  const campaignXpSum = (campClaimsSnap?.docs || []).reduce(
    (s, d) => s + Number(d.data().xpAwarded || 0),
    0
  );
  const derivedXpTotal = checkInXpSum + lessonXpSum + campaignXpSum;
  const xpAcctData = xpAcctSnap?.exists() ? xpAcctSnap.data() : null;
  const balanceXp = Math.max(Number(xpAcctData?.balanceXp ?? 0), derivedXpTotal);
  const lifetimeEarnedXp = Math.max(Number(xpAcctData?.lifetimeEarnedXp ?? 0), derivedXpTotal);

  const xpTransactions: OrbitXpTransactionRecord[] = (xpTxsSnap?.docs || [])
    .map((d, idx) => {
      const data = d.data();
      return {
        id: idx + 1,
        user_id: 1,
        direction: (data.direction || 'credit') as 'credit' | 'debit' | 'expire',
        activity_code: String(data.activityCode || 'ACTIVITY'),
        xp_amount: Number(data.xpAmount || 0),
        balance_after_xp: Number(data.balanceAfterXp || balanceXp),
        reference_id: d.id,
        idempotency_key: String(data.idempotencyKey || d.id),
        description: String(data.description || ''),
        expires_at: null,
        created_at: timestampToIso(data.createdAt) || nowIso,
      };
    })
    .sort((a, b) => b.created_at.localeCompare(a.created_at));

  const xpActivities: OrbitXpActivityRecord[] = (xpActSnap?.docs || []).map((d) => {
    const data = d.data();
    return {
      code: String(data.code || d.id),
      title: String(data.title || d.id),
      description: String(data.description || ''),
      xp_amount: Number(data.xpReward ?? 0),
      daily_limit_xp: config.xpDailyCap,
      is_enabled: data.isEnabled === false ? 0 : 1,
      requires_verification: 1,
    };
  });

  const referrals: TrustPremiumReferralRecord[] = (refsSnap?.docs || []).map((d, idx) => {
    const data = d.data();
    return {
      id: idx + 1,
      referrer_user_id: 1,
      referred_user_id: idx + 100,
      referral_code: `ORBIT-${uid.slice(0, 8).toUpperCase()}`,
      status: (data.status || 'pending') as TrustPremiumReferralRecord['status'],
      xp_awarded: Number(data.xpAwarded ?? 0),
      reason: null,
      created_at: timestampToIso(data.createdAt) || nowIso,
      rewarded_at: data.status === 'rewarded' ? timestampToIso(data.createdAt) : null,
      referred_email: typeof data.referredEmail === 'string' ? data.referredEmail : undefined,
    };
  });

  const membershipHistory: TrustPremiumHistoryRecord[] = (histSnap?.docs || [])
    .map((d, idx) => {
      const data = d.data();
      return {
        id: idx + 1,
        user_id: 1,
        event_type: String(data.eventType || 'evaluation'),
        previous_tier: (data.previousTier || 'NONE') as TrustTier,
        new_tier: (data.newTier || 'NONE') as TrustTier,
        previous_status: String(data.previousStatus || 'not_qualified'),
        new_status: String(data.newStatus || 'active'),
        verified_qualifying_cents: Number(data.verifiedQualifyingCents ?? 0),
        reason: String(data.reason || ''),
        actor: String(data.actor || 'system'),
        created_at: timestampToIso(data.createdAt) || nowIso,
      };
    })
    .sort((a, b) => b.created_at.localeCompare(a.created_at));

  const manualRequests: TrustPremiumManualRequestRecord[] = (manualReqSnap?.docs || [])
    .map((d, idx) => {
      const data = d.data();
      return {
        id: idx + 1,
        user_id: 1,
        requested_tier: (data.requestedTier || 'SILVER') as 'BRONZE' | 'SILVER' | 'GOLD',
        reason: String(data.reason || ''),
        status: (data.status || 'pending') as 'pending' | 'approved' | 'rejected',
        admin_note: typeof data.adminNote === 'string' ? data.adminNote : null,
        created_at: timestampToIso(data.createdAt) || nowIso,
        reviewed_at: data.reviewedAt ? timestampToIso(data.reviewedAt) : null,
        customer_email: typeof data.customerEmail === 'string' ? data.customerEmail : undefined,
      };
    })
    .sort((a, b) => b.created_at.localeCompare(a.created_at));

  const trustNotifications: NotificationRecord[] = (notifSnap?.docs || [])
    .map((d, idx) => {
      const data = d.data();
      return {
        id: idx + 1,
        user_id: 1,
        title: String(data.title || 'Trust Premium Update'),
        message: String(data.message || ''),
        severity: (data.severity || 'info') as NotificationRecord['severity'],
        is_read: data.isRead ? 1 : 0,
        created_at: timestampToIso(data.createdAt) || nowIso,
      };
    })
    .sort((a, b) => b.created_at.localeCompare(a.created_at));

  return {
    config,
    membership,
    feeDiscounts,
    benefits,
    orbitXp: {
      account: {
        user_id: 1,
        balance_xp: balanceXp,
        lifetime_earned_xp: lifetimeEarnedXp,
        lifetime_redeemed_xp: Number(xpAcctData?.lifetimeRedeemedXp ?? 0),
        updated_at: xpAcctData?.updatedAt ? timestampToIso(xpAcctData.updatedAt) : nowIso,
      },
      transactions: xpTransactions,
      activities: xpActivities,
    },
    dailyCheckIn,
    dailyShake,
    tierRewards,
    membershipPayments,
    rewardTransactions,
    lessons,
    referrals: {
      myReferralCode: `ORBIT-${uid.slice(0, 8).toUpperCase()}`,
      items: referrals,
    },
    campaigns,
    membershipHistory,
    manualRequests,
    trustNotifications,
    lessonDocIds,
    campaignDocIds,
  };
}

async function getFreshBearerToken(): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in again to verify your session.');
  }
  return user.getIdToken();
}

/**
 * Server-validated Daily Check-In Cash Benefit
 */
export async function performCustomerDailyCheckIn(
  _uid: string,
  overview: ExtendedTrustPremiumOverview
): Promise<{
  checkinDate: string;
  streakCount: number;
  cashRewardCents: number;
  bonusCashCents: number;
  totalCashCents: number;
  xpAwarded: number;
  bonusXp: number;
  creditStatus: 'pending_authorization' | 'zero_reward';
}> {
  if (!overview.config.checkinEnabled) {
    throw new Error('Daily check-ins are currently paused by platform administration.');
  }
  const token = await getFreshBearerToken();
  const res = await fetch('/api/rewards/daily-checkin', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({}),
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(
      typeof body.error === 'string' ? body.error : 'Unable to complete server-verified daily check-in.'
    );
  }
  return {
    checkinDate: String(body.checkinDate || overview.dailyCheckIn.todayDate),
    streakCount: Number(body.streakCount || 1),
    cashRewardCents: Number(body.cashRewardCents || 0),
    bonusCashCents: Number(body.bonusCashCents || 0),
    totalCashCents: Number(body.totalCashCents || 0),
    xpAwarded: Number(body.xpAwarded || 0),
    bonusXp: Number(body.bonusXp || 0),
    creditStatus:
      body.creditStatus === 'pending_authorization' ? 'pending_authorization' : 'zero_reward',
  };
}

/**
 * Server-validated Daily Shake Cash Prize Draw
 */
export async function performCustomerDailyShake(): Promise<{
  entryId: string;
  rewardTxId: string;
  shakeDate: string;
  attemptNumber: number;
  shakesRemainingToday: number;
  prizeId: string;
  prizeLabel: string;
  cashAmountCents: number;
  creditStatus: 'pending_authorization' | 'no_prize';
}> {
  const token = await getFreshBearerToken();
  const res = await fetch('/api/rewards/daily-shake', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({}),
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(
      typeof body.error === 'string' ? body.error : 'Unable to complete Daily Shake.'
    );
  }
  return {
    entryId: String(body.entryId || ''),
    rewardTxId: String(body.rewardTxId || ''),
    shakeDate: String(body.shakeDate || ''),
    attemptNumber: Number(body.attemptNumber || 1),
    shakesRemainingToday: Number(body.shakesRemainingToday || 0),
    prizeId: String(body.prizeId || ''),
    prizeLabel: String(body.prizeLabel || 'Daily Shake Result'),
    cashAmountCents: Number(body.cashAmountCents || 0),
    creditStatus:
      body.creditStatus === 'pending_authorization' ? 'pending_authorization' : 'no_prize',
  };
}

/**
 * Server-validated Automated Tier-Based Customer Reward Claim
 */
export async function claimCustomerTierReward(params?: {
  qualifyingEventRef?: string;
}): Promise<{
  claimId: string;
  rewardTxId: string;
  customerTier: CustomerRewardTier;
  rewardType: CustomerRewardType;
  rewardFrequency: CustomerRewardFrequency;
  configuredValue: number;
  cashAmountCents: number;
  xpAwarded: number;
  periodKey: string;
  transactionReference: string;
  creditStatus: 'pending_authorization' | 'zero_reward';
  label: string;
  description: string;
}> {
  const token = await getFreshBearerToken();
  const res = await fetch('/api/rewards/tier-reward', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      qualifyingEventRef: params?.qualifyingEventRef,
    }),
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(
      typeof body.error === 'string'
        ? body.error
        : 'Unable to process your tier-based customer reward claim.',
    );
  }
  return {
    claimId: String(body.claimId || ''),
    rewardTxId: String(body.rewardTxId || ''),
    customerTier: (body.customerTier || 'REGULAR') as CustomerRewardTier,
    rewardType: (body.rewardType || 'fixed_cash') as CustomerRewardType,
    rewardFrequency: (body.rewardFrequency || 'daily') as CustomerRewardFrequency,
    configuredValue: Number(body.configuredValue || 0),
    cashAmountCents: Number(body.cashAmountCents || 0),
    xpAwarded: Number(body.xpAwarded || 0),
    periodKey: String(body.periodKey || ''),
    transactionReference: String(body.transactionReference || ''),
    creditStatus:
      body.creditStatus === 'pending_authorization' ? 'pending_authorization' : 'zero_reward',
    label: String(body.label || 'Customer Tier Reward'),
    description: String(body.description || ''),
  };
}

/**
 * Server-validated Membership Qualification Payment Submission
 */
export async function submitMembershipQualificationPayment(params: {
  requestedTier: 'BRONZE' | 'SILVER' | 'GOLD';
  amountCents: number;
  paymentMethod: 'bank_transfer' | 'bitcoin' | 'usdt' | 'account_balance';
  paymentReference: string;
  customerNote?: string;
}): Promise<{
  paymentId: string;
  requestedTier: 'BRONZE' | 'SILVER' | 'GOLD';
  amountCents: number;
  currency: string;
  status: 'pending';
}> {
  const token = await getFreshBearerToken();
  const res = await fetch('/api/rewards/membership-payment', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(params),
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(
      typeof body.error === 'string'
        ? body.error
        : 'Unable to submit membership qualification payment.'
    );
  }
  return {
    paymentId: String(body.paymentId || ''),
    requestedTier: (body.requestedTier || params.requestedTier) as 'BRONZE' | 'SILVER' | 'GOLD',
    amountCents: Number(body.amountCents || params.amountCents),
    currency: String(body.currency || 'USD'),
    status: 'pending',
  };
}

export async function completeCustomerLesson(
  uid: string,
  lessonDocId: string,
  xpReward: number
): Promise<void> {
  const compId = `${uid}_${lessonDocId}`;
  const existing = await getDoc(doc(db, 'trustPremiumLessonCompletions', compId)).catch(() => null);
  if (existing && existing.exists()) {
    throw new Error('You have already completed this briefing.');
  }
  await setDoc(doc(db, 'trustPremiumLessonCompletions', compId), {
    id: compId,
    userId: uid,
    lessonId: lessonDocId,
    xpAwarded: Math.max(0, Math.round(xpReward)),
    createdAt: serverTimestamp(),
  });
}

export async function claimCustomerCampaign(
  uid: string,
  campaignDocId: string,
  rewardXp: number
): Promise<void> {
  const claimId = `${uid}_${campaignDocId}`;
  const existing = await getDoc(doc(db, 'trustPremiumCampaignClaims', claimId)).catch(() => null);
  if (existing && existing.exists()) {
    throw new Error('This campaign reward has already been claimed.');
  }
  await setDoc(doc(db, 'trustPremiumCampaignClaims', claimId), {
    id: claimId,
    userId: uid,
    campaignId: campaignDocId,
    xpAwarded: Math.max(0, Math.round(rewardXp)),
    createdAt: serverTimestamp(),
  });
}

export async function submitManualTierReviewRequest(params: {
  uid: string;
  email: string;
  requestedTier: 'BRONZE' | 'SILVER' | 'GOLD';
  reason: string;
}): Promise<{ reqId: string }> {
  const cleanReason = params.reason.trim();
  if (cleanReason.length < 3) {
    throw new Error('Provide a concise reason (at least 3 characters) for your review request.');
  }
  const reqId = generateSafeFirestoreId('tpmreq');
  await setDoc(doc(db, 'trustPremiumManualRequests', reqId), {
    id: reqId,
    userId: params.uid,
    customerEmail: params.email.trim().toLowerCase().slice(0, 254),
    requestedTier: params.requestedTier,
    reason: cleanReason.slice(0, 1000),
    status: 'pending',
    createdAt: serverTimestamp(),
  });
  return { reqId };
}
