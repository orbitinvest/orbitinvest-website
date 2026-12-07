import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  CalendarCheck2,
  CheckCircle2,
  Coins,
  CreditCard,
  Download,
  Edit3,
  Gift,
  Lock,
  Plus,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  CustomerRewardFrequency,
  CustomerRewardTier,
  CustomerRewardType,
  CustomerRewardsConfigClient,
  DailyShakePrizeConfig,
  MembershipPaymentRecord,
  RewardCreditStatus,
  RewardTransactionRecord,
  TierRewardClaimRecord,
  TrustStatus,
  TrustTier,
} from '../types';
import { formatCurrency, formatDateTime } from '../lib/api';
import { db } from '../lib/firebase';
import { generateSafeFirestoreId, timestampToIso } from '../lib/firestoreFinancials';
import { centsToDollars, dollarsToCents } from '../lib/orbitMath';
import { DEFAULT_SHAKE_PRIZES_CLIENT } from '../lib/firestoreTrustPremium';
import {
  buildFirestoreNotificationDoc,
  dispatchNotificationEmailAndLog,
} from '../lib/notificationService';
import {
  DEFAULT_CUSTOMER_REWARDS_CONFIG,
  buildTierRewardClaimId,
  buildTierRewardTransactionRef,
  computeRewardPeriodKey,
  computeTierRewardForCustomer,
  formatRewardFrequencyLabel,
  formatRewardTypeLabel,
  formatTierRewardValue,
  normalizeCustomerRewardsConfig,
  resolveEffectiveCustomerRewardTier,
  validateTierRewardsHierarchy,
} from '../lib/tierRewards';
import { formatTrustStatusLabel, getTrustStatusTone } from './TrustPremiumBadges';

interface AdminTrustPremiumPanelProps {
  adminUid: string;
  isSuperAdmin: boolean;
}

type AdminTpSubTab =
  | 'membership_pricing'
  | 'tier_rewards'
  | 'benefits'
  | 'checkin_rewards'
  | 'daily_shake'
  | 'reward_history';

interface MemberRow {
  uid: string;
  customerEmail: string;
  customerName: string;
  accountStatus: string;
  currentTier: TrustTier;
  effectiveRewardTier: CustomerRewardTier;
  status: TrustStatus;
  paidQualificationCents: number;
  verifiedQualifyingCents: number;
  isManualOverride: boolean;
  manualOverrideTier: TrustTier | null;
  manualOverrideReason: string | null;
  qualifiedAt: string | null;
  expiresAt: string | null;
  xpBalance: number;
  lifetimeEarnedXp: number;
  totalCheckins: number;
  latestStreak: number;
  checkInCashCreditedCents: number;
  checkInCashPendingCents: number;
  shakeCashCreditedCents: number;
  shakeCashPendingCents: number;
  tierCashCreditedCents: number;
  tierCashPendingCents: number;
  totalTierClaims: number;
  totalShakes: number;
}

interface BenefitRow {
  id: string;
  tier: 'BRONZE' | 'SILVER' | 'GOLD';
  code: string;
  title: string;
  description: string;
  benefitType:
    | 'tx_fee_discount'
    | 'service_fee_discount'
    | 'priority_support'
    | 'campaign_access'
    | 'vip_privilege'
    | 'custom';
  valuePercent: number;
  isEnabled: boolean;
  sortOrder: number;
}

interface CampaignRow {
  id: string;
  code: string;
  title: string;
  description: string;
  category: 'campaign' | 'announcement';
  rewardType: 'xp_bonus' | 'fee_waiver' | 'badge' | 'announcement';
  rewardXp: number;
  isActive: boolean;
}

interface ManualReqRow {
  id: string;
  userId: string;
  customerEmail: string;
  requestedTier: 'BRONZE' | 'SILVER' | 'GOLD';
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  adminNote: string | null;
  createdAt: string;
}

interface CheckInRow {
  id: string;
  userId: string;
  customerEmail: string;
  checkinDate: string;
  timezone: string;
  streakCount: number;
  cashRewardCents: number;
  bonusCashCents: number;
  creditStatus: RewardCreditStatus;
  xpAwarded: number;
  bonusXp: number;
  createdAt: string;
}

interface ShakeEntryRow {
  id: string;
  userId: string;
  customerEmail: string;
  shakeDate: string;
  attemptNumber: number;
  prizeLabel: string;
  cashAmountCents: number;
  creditStatus: RewardCreditStatus;
  createdAt: string;
}

interface TpAuditRow {
  id: string;
  actor: string;
  action: string;
  targetType: string;
  targetId: string;
  reason: string;
  createdAt: string;
}

function downloadTextFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function AdminTrustPremiumPanel({
  adminUid,
  isSuperAdmin,
}: AdminTrustPremiumPanelProps) {
  const [subTab, setSubTab] = useState<AdminTpSubTab>('membership_pricing');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const [members, setMembers] = useState<MemberRow[]>([]);
  const [benefits, setBenefits] = useState<BenefitRow[]>([]);
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [manualRequests, setManualRequests] = useState<ManualReqRow[]>([]);
  const [membershipPayments, setMembershipPayments] = useState<MembershipPaymentRecord[]>([]);
  const [checkIns, setCheckIns] = useState<CheckInRow[]>([]);
  const [shakeEntries, setShakeEntries] = useState<ShakeEntryRow[]>([]);
  const [tierRewardClaims, setTierRewardClaims] = useState<TierRewardClaimRecord[]>([]);
  const [rewardTransactions, setRewardTransactions] = useState<RewardTransactionRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<TpAuditRow[]>([]);

  // Permanent Tier-Based Customer Rewards Config (Regular < Bronze < Silver < Gold)
  const [savedTierRewardsConfig, setSavedTierRewardsConfig] = useState<CustomerRewardsConfigClient>(
    DEFAULT_CUSTOMER_REWARDS_CONFIG
  );
  const [tierRewardsDraft, setTierRewardsDraft] = useState<{
    isEnabled: boolean;
    rewardType: CustomerRewardType;
    rewardFrequency: CustomerRewardFrequency;
    currency: string;
    timezone: string;
    regularInput: string;
    bronzeInput: string;
    silverInput: string;
    goldInput: string;
    regularLabel: string;
    bronzeLabel: string;
    silverLabel: string;
    goldLabel: string;
  }>({
    isEnabled: true,
    rewardType: 'fixed_cash',
    rewardFrequency: 'daily',
    currency: 'USD',
    timezone: 'UTC',
    regularInput: '1.00',
    bronzeInput: '2.50',
    silverInput: '5.00',
    goldInput: '10.00',
    regularLabel: 'Regular Customer Reward',
    bronzeLabel: 'Bronze Customer Reward',
    silverLabel: 'Silver Customer Reward',
    goldLabel: 'Gold Customer Reward',
  });
  const [adminEventRefInput, setAdminEventRefInput] = useState('');

  // Shared Firestore config state (edited via separate dedicated forms for Membership Pricing vs Daily Check-In)
  const [cfgDraft, setCfgDraft] = useState({
    isEnabled: true,
    bronzeEnabled: true,
    silverEnabled: true,
    goldEnabled: true,
    bronzeThresholdUsd: '250',
    silverThresholdUsd: '1000',
    goldThresholdUsd: '5000',
    bronzeRequirementNote:
      'Submit the Bronze membership qualification payment for Super Admin verification.',
    silverRequirementNote:
      'Submit the Silver membership qualification payment for Super Admin verification.',
    goldRequirementNote:
      'Submit the Gold membership qualification payment for Super Admin verification.',
    qualificationCurrency: 'USD',
    membershipValidityDays: '365',
    renewalRequired: false,
    gracePeriodDays: '14',
    checkinEnabled: true,
    checkinCashRewardEnabled: true,
    checkinCashRewardUsd: '0.50',
    checkinStreakBonusEnabled: true,
    checkinStreakBonusEveryDays: '7',
    checkinStreakBonusCashUsd: '1.00',
    checkinDailyXp: '25',
    checkinStreakBonusXp: '100',
    checkinTimezone: 'UTC',
    xpEnabled: true,
    xpDailyCap: '500',
    xpExpiryDays: '365',
    xpRedemptionEnabled: false,
  });

  // Dedicated Daily Shake Config State
  const [shakeDraft, setShakeDraft] = useState<{
    isEnabled: boolean;
    dailyParticipationLimitPerUser: string;
    dailyRewardBudgetUsd: string;
    timezone: string;
    prizes: DailyShakePrizeConfig[];
  }>({
    isEnabled: true,
    dailyParticipationLimitPerUser: '1',
    dailyRewardBudgetUsd: '250.00',
    timezone: 'UTC',
    prizes: DEFAULT_SHAKE_PRIZES_CLIENT,
  });

  // New / Editing Benefit state
  const [newBenefit, setNewBenefit] = useState({
    tier: 'BRONZE' as 'BRONZE' | 'SILVER' | 'GOLD',
    title: '',
    description: '',
    benefitType: 'custom' as BenefitRow['benefitType'],
    valuePercent: '0',
  });
  const [editingBenefitId, setEditingBenefitId] = useState<string | null>(null);
  const [editBenefitDraft, setEditBenefitDraft] = useState<{
    tier: 'BRONZE' | 'SILVER' | 'GOLD';
    title: string;
    description: string;
    benefitType: BenefitRow['benefitType'];
    valuePercent: string;
  } | null>(null);

  // Member management modal & filters
  const [memberSearch, setMemberSearch] = useState('');
  const [selectedMember, setSelectedMember] = useState<MemberRow | null>(null);
  const [overrideTier, setOverrideTier] = useState<'BRONZE' | 'SILVER' | 'GOLD'>('SILVER');
  const [memberReason, setMemberReason] = useState('');
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);

  // Reward History Filters
  const [rewardStatusFilter, setRewardStatusFilter] = useState<
    'all' | 'pending_authorization' | 'credited' | 'declined'
  >('all');
  const [rewardSourceFilter, setRewardSourceFilter] = useState<
    'all' | 'tier_reward' | 'daily_checkin' | 'daily_shake'
  >('all');
  const [rewardSearch, setRewardSearch] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setErr('');
    try {
      const readDocFresh = async (ref: ReturnType<typeof doc>) => {
        try {
          return await getDocFromServer(ref);
        } catch {
          return await getDoc(ref).catch(() => null);
        }
      };

      const [
        cfgSnap,
        shakeCfgSnap,
        tierRewCfgSnap,
        tierClaimsSnap,
        benSnap,
        memSnap,
        memPaySnap,
        xpAcctSnap,
        chkSnap,
        shakeEntSnap,
        rewTxSnap,
        campSnap,
        reqSnap,
        audSnap,
        usersSnap,
      ] = await Promise.all([
        readDocFresh(doc(db, 'trustPremiumConfig', 'default')),
        readDocFresh(doc(db, 'dailyShakeConfig', 'default')),
        readDocFresh(doc(db, 'customerRewardsConfig', 'default')),
        getDocs(collection(db, 'tierRewardClaims')).catch(() => null),
        getDocs(collection(db, 'trustPremiumBenefits')).catch(() => null),
        getDocs(collection(db, 'trustPremiumMemberships')).catch(() => null),
        getDocs(collection(db, 'membershipPayments')).catch(() => null),
        getDocs(collection(db, 'orbitXpAccounts')).catch(() => null),
        getDocs(collection(db, 'dailyCheckIns')).catch(() => null),
        getDocs(collection(db, 'dailyShakeEntries')).catch(() => null),
        getDocs(collection(db, 'rewardTransactions')).catch(() => null),
        getDocs(collection(db, 'trustPremiumCampaigns')).catch(() => null),
        getDocs(collection(db, 'trustPremiumManualRequests')).catch(() => null),
        getDocs(collection(db, 'trustPremiumAuditLogs')).catch(() => null),
        getDocs(collection(db, 'users')).catch(() => null),
      ]);

      const normalizedTierCfg = normalizeCustomerRewardsConfig(
        tierRewCfgSnap?.exists() ? (tierRewCfgSnap.data() as Record<string, unknown>) : null
      );
      setSavedTierRewardsConfig(normalizedTierCfg);
      const formatDraftVal = (val: number, rType: CustomerRewardType) => {
        if (rType === 'points_xp') return String(Math.round(val));
        return (val / 100).toFixed(2);
      };
      setTierRewardsDraft({
        isEnabled: normalizedTierCfg.isEnabled,
        rewardType: normalizedTierCfg.rewardType,
        rewardFrequency: normalizedTierCfg.rewardFrequency,
        currency: normalizedTierCfg.currency,
        timezone: normalizedTierCfg.timezone,
        regularInput: formatDraftVal(normalizedTierCfg.regularRewardValue, normalizedTierCfg.rewardType),
        bronzeInput: formatDraftVal(normalizedTierCfg.bronzeRewardValue, normalizedTierCfg.rewardType),
        silverInput: formatDraftVal(normalizedTierCfg.silverRewardValue, normalizedTierCfg.rewardType),
        goldInput: formatDraftVal(normalizedTierCfg.goldRewardValue, normalizedTierCfg.rewardType),
        regularLabel: normalizedTierCfg.regularLabel,
        bronzeLabel: normalizedTierCfg.bronzeLabel,
        silverLabel: normalizedTierCfg.silverLabel,
        goldLabel: normalizedTierCfg.goldLabel,
      });

      if (cfgSnap?.exists()) {
        const c = cfgSnap.data();
        setCfgDraft({
          isEnabled: c.isEnabled !== false,
          bronzeEnabled: c.bronzeEnabled !== false,
          silverEnabled: c.silverEnabled !== false,
          goldEnabled: c.goldEnabled !== false,
          bronzeThresholdUsd: (Number(c.bronzeThresholdCents ?? 25000) / 100).toFixed(2),
          silverThresholdUsd: (Number(c.silverThresholdCents ?? 100000) / 100).toFixed(2),
          goldThresholdUsd: (Number(c.goldThresholdCents ?? 500000) / 100).toFixed(2),
          bronzeRequirementNote:
            typeof c.bronzeRequirementNote === 'string' && c.bronzeRequirementNote.trim()
              ? c.bronzeRequirementNote
              : 'Submit the Bronze membership qualification payment for Super Admin verification.',
          silverRequirementNote:
            typeof c.silverRequirementNote === 'string' && c.silverRequirementNote.trim()
              ? c.silverRequirementNote
              : 'Submit the Silver membership qualification payment for Super Admin verification.',
          goldRequirementNote:
            typeof c.goldRequirementNote === 'string' && c.goldRequirementNote.trim()
              ? c.goldRequirementNote
              : 'Submit the Gold membership qualification payment for Super Admin verification.',
          qualificationCurrency: String(c.qualificationCurrency || 'USD'),
          membershipValidityDays: String(Number(c.membershipValidityDays ?? 365)),
          renewalRequired: Boolean(c.renewalRequired),
          gracePeriodDays: String(Number(c.gracePeriodDays ?? 14)),
          checkinEnabled: c.checkinEnabled !== false,
          checkinCashRewardEnabled: c.checkinCashRewardEnabled !== false,
          checkinCashRewardUsd: (Number(c.checkinCashRewardCents ?? 50) / 100).toFixed(2),
          checkinStreakBonusEnabled: c.checkinStreakBonusEnabled !== false,
          checkinStreakBonusEveryDays: String(Number(c.checkinStreakBonusEveryDays ?? 7)),
          checkinStreakBonusCashUsd: (Number(c.checkinStreakBonusCashCents ?? 100) / 100).toFixed(2),
          checkinDailyXp: String(Number(c.checkinDailyXp ?? 25)),
          checkinStreakBonusXp: String(Number(c.checkinStreakBonusXp ?? 100)),
          checkinTimezone: String(c.checkinTimezone || 'UTC'),
          xpEnabled: c.xpEnabled !== false,
          xpDailyCap: String(Number(c.xpDailyCap ?? 500)),
          xpExpiryDays: String(Number(c.xpExpiryDays ?? 365)),
          xpRedemptionEnabled: Boolean(c.xpRedemptionEnabled),
        });
      }

      if (shakeCfgSnap?.exists()) {
        const s = shakeCfgSnap.data();
        const rawPrizes = Array.isArray(s.prizes) ? s.prizes : [];
        const prizes: DailyShakePrizeConfig[] =
          rawPrizes.length > 0
            ? rawPrizes.map((p: Record<string, unknown>, idx: number) => ({
                id: String(p.id || `prize_${idx + 1}`),
                label: String(p.label || `Prize ${idx + 1}`),
                cashAmountCents: Math.max(0, Math.round(Number(p.cashAmountCents ?? 0))),
                probabilityWeight: Math.max(0, Number(p.probabilityWeight ?? 0)),
                dailyWinCap: Math.max(0, Math.round(Number(p.dailyWinCap ?? 0))),
                isEnabled: p.isEnabled !== false,
              }))
            : DEFAULT_SHAKE_PRIZES_CLIENT;
        setShakeDraft({
          isEnabled: s.isEnabled !== false,
          dailyParticipationLimitPerUser: String(
            Math.max(1, Math.round(Number(s.dailyParticipationLimitPerUser ?? 1)))
          ),
          dailyRewardBudgetUsd: (Number(s.dailyRewardBudgetCents ?? 25000) / 100).toFixed(2),
          timezone: String(s.timezone || 'UTC'),
          prizes,
        });
      }

      const userMap = new Map<string, { fullName: string; email: string; status: string }>();
      (usersSnap?.docs || []).forEach((d) => {
        const u = d.data();
        userMap.set(d.id, {
          fullName: String(u.fullName || 'Investor'),
          email: String(u.email || ''),
          status: String(u.status || 'active'),
        });
      });

      const memMap = new Map<string, Record<string, unknown>>();
      (memSnap?.docs || []).forEach((d) => memMap.set(d.id, d.data()));

      const xpMap = new Map<string, Record<string, unknown>>();
      (xpAcctSnap?.docs || []).forEach((d) => xpMap.set(d.id, d.data()));

      const paymentsList: MembershipPaymentRecord[] = (memPaySnap?.docs || [])
        .map((d) => {
          const p = d.data();
          const uid = String(p.userId || '');
          return {
            id: String(p.id || d.id),
            userId: uid,
            customerEmail: String(p.customerEmail || userMap.get(uid)?.email || uid),
            requestedTier: (p.requestedTier || 'BRONZE') as 'BRONZE' | 'SILVER' | 'GOLD',
            amountCents: Math.max(0, Math.round(Number(p.amountCents || 0))),
            currency: String(p.currency || 'USD'),
            paymentMethod: (p.paymentMethod || 'bank_transfer') as MembershipPaymentRecord['paymentMethod'],
            paymentReference: String(p.paymentReference || ''),
            customerNote: typeof p.customerNote === 'string' ? p.customerNote : null,
            status: (p.status || 'pending') as MembershipPaymentRecord['status'],
            adminNote: typeof p.adminNote === 'string' ? p.adminNote : null,
            approvedBy: typeof p.approvedBy === 'string' ? p.approvedBy : null,
            createdAt: timestampToIso(p.createdAt),
            reviewedAt: p.reviewedAt ? timestampToIso(p.reviewedAt) : null,
          };
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

      const allCheckins: CheckInRow[] = (chkSnap?.docs || [])
        .map((d) => {
          const c = d.data();
          const uid = String(c.userId || '');
          const baseCash = Math.max(0, Math.round(Number(c.cashRewardCents || 0)));
          const bonusCash = Math.max(0, Math.round(Number(c.bonusCashCents || 0)));
          return {
            id: String(c.id || d.id),
            userId: uid,
            customerEmail: userMap.get(uid)?.email || uid,
            checkinDate: String(c.checkinDate || ''),
            timezone: String(c.timezone || 'UTC'),
            streakCount: Number(c.streakCount || 1),
            cashRewardCents: baseCash,
            bonusCashCents: bonusCash,
            creditStatus: (c.creditStatus ||
              (baseCash + bonusCash > 0 ? 'pending_authorization' : 'zero_reward')) as RewardCreditStatus,
            xpAwarded: Number(c.xpAwarded || 0),
            bonusXp: Number(c.bonusXp || 0),
            createdAt: timestampToIso(c.createdAt),
          };
        })
        .sort((a, b) => b.checkinDate.localeCompare(a.checkinDate));

      const allShakes: ShakeEntryRow[] = (shakeEntSnap?.docs || [])
        .map((d) => {
          const s = d.data();
          const uid = String(s.userId || '');
          return {
            id: String(s.id || d.id),
            userId: uid,
            customerEmail: String(s.customerEmail || userMap.get(uid)?.email || uid),
            shakeDate: String(s.shakeDate || ''),
            attemptNumber: Math.max(1, Math.round(Number(s.attemptNumber || 1))),
            prizeLabel: String(s.prizeLabel || ''),
            cashAmountCents: Math.max(0, Math.round(Number(s.cashAmountCents || 0))),
            creditStatus: (s.creditStatus || 'no_prize') as RewardCreditStatus,
            createdAt: timestampToIso(s.createdAt),
          };
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

      const allTierClaims: TierRewardClaimRecord[] = (tierClaimsSnap?.docs || [])
        .map((d) => {
          const c = d.data();
          const uid = String(c.userId || '');
          return {
            id: String(c.id || d.id),
            userId: uid,
            customerEmail: String(c.customerEmail || userMap.get(uid)?.email || uid),
            customerTier: (c.customerTier || 'REGULAR') as CustomerRewardTier,
            rewardType: (c.rewardType || 'fixed_cash') as CustomerRewardType,
            rewardFrequency: (c.rewardFrequency || 'daily') as CustomerRewardFrequency,
            configuredValue: Math.max(0, Math.round(Number(c.configuredValue || 0))),
            cashAmountCents: Math.max(0, Math.round(Number(c.cashAmountCents || 0))),
            xpAwarded: Math.max(0, Math.round(Number(c.xpAwarded || 0))),
            periodKey: String(c.periodKey || ''),
            transactionReference: String(c.transactionReference || d.id),
            rewardTxId: typeof c.rewardTxId === 'string' ? c.rewardTxId : null,
            creditStatus: (c.creditStatus || 'pending_authorization') as RewardCreditStatus,
            description: String(c.description || ''),
            createdAt: timestampToIso(c.createdAt),
            creditedAt: c.authorizedAt ? timestampToIso(c.authorizedAt) : null,
          };
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

      const allRewardTxs: RewardTransactionRecord[] = (rewTxSnap?.docs || [])
        .map((d) => {
          const t = d.data();
          const uid = String(t.userId || '');
          return {
            id: String(t.id || d.id),
            userId: uid,
            customerEmail: String(t.customerEmail || userMap.get(uid)?.email || uid),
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
            createdAt: timestampToIso(t.createdAt),
            creditedAt: t.creditedAt ? timestampToIso(t.creditedAt) : null,
          };
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

      const memberList: MemberRow[] = Array.from(userMap.entries()).map(([uid, info]) => {
        const m = memMap.get(uid) || {};
        const xp = xpMap.get(uid) || {};
        const userChks = allCheckins.filter((c) => c.userId === uid);
        const userShakes = allShakes.filter((s) => s.userId === uid);
        const userTierClaims = allTierClaims.filter((c) => c.userId === uid);
        const userApprovedPayments = paymentsList
          .filter((p) => p.userId === uid && p.status === 'approved')
          .reduce((s, p) => s + p.amountCents, 0);

        const checkInCashCreditedCents = userChks
          .filter((c) => c.creditStatus === 'credited')
          .reduce((s, c) => s + c.cashRewardCents + c.bonusCashCents, 0);
        const checkInCashPendingCents = userChks
          .filter((c) => c.creditStatus === 'pending_authorization')
          .reduce((s, c) => s + c.cashRewardCents + c.bonusCashCents, 0);
        const shakeCashCreditedCents = userShakes
          .filter((sh) => sh.creditStatus === 'credited')
          .reduce((s, sh) => s + sh.cashAmountCents, 0);
        const shakeCashPendingCents = userShakes
          .filter((sh) => sh.creditStatus === 'pending_authorization')
          .reduce((s, sh) => s + sh.cashAmountCents, 0);
        const tierCashCreditedCents = userTierClaims
          .filter((tc) => tc.creditStatus === 'credited')
          .reduce((s, tc) => s + tc.cashAmountCents, 0);
        const tierCashPendingCents = userTierClaims
          .filter((tc) => tc.creditStatus === 'pending_authorization')
          .reduce((s, tc) => s + tc.cashAmountCents, 0);

        const rawCurrentTier = (m.currentTier || 'NONE') as TrustTier;
        const rawStatus = (m.status || 'not_qualified') as TrustStatus;
        const effectiveRewardTier = resolveEffectiveCustomerRewardTier({
          currentTier: rawCurrentTier,
          status: rawStatus,
          isManualOverride: Boolean(m.isManualOverride),
          manualOverrideTier: (m.manualOverrideTier as TrustTier) || null,
        });

        return {
          uid,
          customerEmail: info.email,
          customerName: info.fullName,
          accountStatus: info.status,
          currentTier: rawCurrentTier,
          effectiveRewardTier,
          status: rawStatus,
          paidQualificationCents: Math.max(
            userApprovedPayments,
            Number(m.paidQualificationCents || 0)
          ),
          verifiedQualifyingCents: Number(m.verifiedQualifyingCents || 0),
          isManualOverride: Boolean(m.isManualOverride),
          manualOverrideTier: (m.manualOverrideTier as TrustTier) || null,
          manualOverrideReason:
            typeof m.manualOverrideReason === 'string' ? m.manualOverrideReason : null,
          qualifiedAt: typeof m.qualifiedAt === 'string' ? m.qualifiedAt : null,
          expiresAt: typeof m.expiresAt === 'string' ? m.expiresAt : null,
          xpBalance: Number(xp.balanceXp || 0),
          lifetimeEarnedXp: Number(xp.lifetimeEarnedXp || 0),
          totalCheckins: userChks.length,
          latestStreak: userChks[0]?.streakCount || 0,
          checkInCashCreditedCents,
          checkInCashPendingCents,
          shakeCashCreditedCents,
          shakeCashPendingCents,
          tierCashCreditedCents,
          tierCashPendingCents,
          totalTierClaims: userTierClaims.length,
          totalShakes: userShakes.length,
        };
      });

      const benefitList: BenefitRow[] = (benSnap?.docs || [])
        .map((d) => {
          const b = d.data();
          return {
            id: String(b.id || d.id),
            tier: (b.tier || 'BRONZE') as BenefitRow['tier'],
            code: String(b.code || ''),
            title: String(b.title || ''),
            description: String(b.description || ''),
            benefitType: (b.benefitType || 'custom') as BenefitRow['benefitType'],
            valuePercent: Number(b.valuePercent || 0),
            isEnabled: b.isEnabled !== false,
            sortOrder: Number(b.sortOrder || 0),
          };
        })
        .sort((a, b) => a.sortOrder - b.sortOrder);

      const campList: CampaignRow[] = (campSnap?.docs || []).map((d) => {
        const c = d.data();
        return {
          id: String(c.id || d.id),
          code: String(c.code || ''),
          title: String(c.title || ''),
          description: String(c.description || ''),
          category: (c.category === 'announcement' ? 'announcement' : 'campaign') as
            | 'campaign'
            | 'announcement',
          rewardType: (c.rewardType || 'xp_bonus') as CampaignRow['rewardType'],
          rewardXp: Number(c.rewardXp || 0),
          isActive: c.isActive !== false,
        };
      });

      const reqList: ManualReqRow[] = (reqSnap?.docs || [])
        .map((d) => {
          const r = d.data();
          return {
            id: String(r.id || d.id),
            userId: String(r.userId || ''),
            customerEmail: String(r.customerEmail || ''),
            requestedTier: (r.requestedTier || 'BRONZE') as 'BRONZE' | 'SILVER' | 'GOLD',
            reason: String(r.reason || ''),
            status: (r.status || 'pending') as ManualReqRow['status'],
            adminNote: typeof r.adminNote === 'string' ? r.adminNote : null,
            createdAt: timestampToIso(r.createdAt),
          };
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

      const audList: TpAuditRow[] = (audSnap?.docs || [])
        .map((d) => {
          const a = d.data();
          return {
            id: String(a.id || d.id),
            actor: String(a.actor || ''),
            action: String(a.action || ''),
            targetType: String(a.targetType || ''),
            targetId: String(a.targetId || ''),
            reason: String(a.reason || ''),
            createdAt: String(a.createdAt || ''),
          };
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

      setMembers(memberList);
      setBenefits(benefitList);
      setCampaigns(campList);
      setManualRequests(reqList);
      setMembershipPayments(paymentsList);
      setCheckIns(allCheckins);
      setShakeEntries(allShakes);
      setTierRewardClaims(allTierClaims);
      setRewardTransactions(allRewardTxs);
      setAuditLogs(audList);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to load Trust Premium & Daily Rewards workspace.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const requireSuperAdmin = (): boolean => {
    if (!isSuperAdmin) {
      setErr('Super Admin privileges are required to modify settings, approve payments, or authorize cash credits.');
      return false;
    }
    return true;
  };

  // Shared helper to persist trustPremiumConfig/default cleanly
  const persistTrustPremiumConfig = async (auditAction: string, auditReason: string) => {
    const bronzeCents = dollarsToCents(Number(cfgDraft.bronzeThresholdUsd || 0));
    const silverCents = dollarsToCents(Number(cfgDraft.silverThresholdUsd || 0));
    const goldCents = dollarsToCents(Number(cfgDraft.goldThresholdUsd || 0));
    if (!(0 < bronzeCents && bronzeCents < silverCents && silverCents < goldCents)) {
      throw new Error('Membership qualification prices must satisfy: $0 < Bronze < Silver < Gold.');
    }
    const checkinCashCents = Math.max(0, dollarsToCents(Number(cfgDraft.checkinCashRewardUsd || 0)));
    const streakCashCents = Math.max(
      0,
      dollarsToCents(Number(cfgDraft.checkinStreakBonusCashUsd || 0))
    );

    const nowIso = new Date().toISOString();
    const logId = generateSafeFirestoreId('tpa');
    const batch = writeBatch(db);
    batch.set(doc(db, 'trustPremiumConfig', 'default'), {
      id: 'default',
      isEnabled: cfgDraft.isEnabled,
      bronzeEnabled: cfgDraft.bronzeEnabled,
      silverEnabled: cfgDraft.silverEnabled,
      goldEnabled: cfgDraft.goldEnabled,
      bronzeThresholdCents: bronzeCents,
      silverThresholdCents: silverCents,
      goldThresholdCents: goldCents,
      bronzeRequirementNote: cfgDraft.bronzeRequirementNote.trim().slice(0, 600),
      silverRequirementNote: cfgDraft.silverRequirementNote.trim().slice(0, 600),
      goldRequirementNote: cfgDraft.goldRequirementNote.trim().slice(0, 600),
      qualificationCurrency: cfgDraft.qualificationCurrency.trim().toUpperCase().slice(0, 10) || 'USD',
      eligibleSources: ['verified_deposits'],
      maintainBalanceRequired: false,
      minHoldingDays: 0,
      membershipValidityDays: Math.max(1, Math.round(Number(cfgDraft.membershipValidityDays || 365))),
      renewalRequired: cfgDraft.renewalRequired,
      gracePeriodDays: Math.max(0, Math.round(Number(cfgDraft.gracePeriodDays || 14))),
      checkinEnabled: cfgDraft.checkinEnabled,
      checkinCashRewardEnabled: cfgDraft.checkinCashRewardEnabled,
      checkinCashRewardCents: checkinCashCents,
      checkinStreakBonusCashCents: streakCashCents,
      checkinDailyXp: Math.max(0, Math.round(Number(cfgDraft.checkinDailyXp || 0))),
      checkinStreakBonusEnabled: cfgDraft.checkinStreakBonusEnabled,
      checkinStreakBonusEveryDays: Math.max(
        1,
        Math.round(Number(cfgDraft.checkinStreakBonusEveryDays || 7))
      ),
      checkinStreakBonusXp: Math.max(0, Math.round(Number(cfgDraft.checkinStreakBonusXp || 0))),
      checkinTimezone: cfgDraft.checkinTimezone.trim() || 'UTC',
      xpEnabled: cfgDraft.xpEnabled,
      xpDailyCap: Math.max(1, Math.round(Number(cfgDraft.xpDailyCap || 500))),
      xpExpiryDays: Math.max(1, Math.round(Number(cfgDraft.xpExpiryDays || 365))),
      xpRedemptionEnabled: cfgDraft.xpRedemptionEnabled,
      updatedAt: nowIso,
    });
    batch.set(doc(db, 'trustPremiumAuditLogs', logId), {
      id: logId,
      actor: adminUid,
      action: auditAction,
      targetType: 'trustPremiumConfig',
      targetId: 'default',
      reason: auditReason.slice(0, 500),
      createdAt: nowIso,
    });
    await batch.commit();
  };

  // 1. Save Membership Qualification & Pricing
  const handleSaveMembershipPricing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requireSuperAdmin()) return;
    setSaving(true);
    setErr('');
    setMsg('');
    try {
      await persistTrustPremiumConfig(
        'UPDATE_MEMBERSHIP_PRICING',
        `Updated payment prices: Bronze $${cfgDraft.bronzeThresholdUsd}, Silver $${cfgDraft.silverThresholdUsd}, Gold $${cfgDraft.goldThresholdUsd}`
      );
      setMsg('Membership qualification prices and requirements saved.');
      await loadData();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to save membership pricing.');
    } finally {
      setSaving(false);
    }
  };

  // 1b. Approve or Reject Customer Membership Payment
  const handleReviewMembershipPayment = async (
    payment: MembershipPaymentRecord,
    decision: 'approved' | 'rejected'
  ) => {
    if (!requireSuperAdmin()) return;
    setSaving(true);
    setErr('');
    setMsg('');
    try {
      const nowIso = new Date().toISOString();
      const validityDays = Math.max(1, Math.round(Number(cfgDraft.membershipValidityDays || 365)));
      const expiresAt = new Date(Date.now() + validityDays * 86_400_000).toISOString();
      const existingMem = members.find((m) => m.uid === payment.userId);
      const prevTier: TrustTier = existingMem?.currentTier || 'NONE';
      const prevStatus: TrustStatus = existingMem?.status || 'not_qualified';
      const nextPaidTotal = (existingMem?.paidQualificationCents || 0) + payment.amountCents;

      const batch = writeBatch(db);
      const adminNote =
        decision === 'approved'
          ? `Approved by Super Admin — ${payment.requestedTier} membership activated.`
          : 'Declined by Super Admin — payment could not be verified.';

      batch.update(doc(db, 'membershipPayments', payment.id), {
        status: decision,
        adminNote,
        approvedBy: adminUid,
        reviewedAt: nowIso,
      });

      if (decision === 'approved') {
        batch.set(doc(db, 'trustPremiumMemberships', payment.userId), {
          userId: payment.userId,
          currentTier: payment.requestedTier,
          status: 'active',
          verifiedQualifyingCents: nextPaidTotal,
          paidQualificationCents: nextPaidTotal,
          lastMembershipPaymentId: payment.id,
          isManualOverride: false,
          qualifiedAt: nowIso,
          expiresAt,
          updatedAt: nowIso,
        });

        const histId = generateSafeFirestoreId('tph');
        batch.set(doc(db, 'trustPremiumHistory', histId), {
          id: histId,
          userId: payment.userId,
          eventType: 'MEMBERSHIP_PAYMENT_APPROVED',
          previousTier: prevTier,
          newTier: payment.requestedTier,
          previousStatus: prevStatus,
          newStatus: 'active',
          verifiedQualifyingCents: nextPaidTotal,
          reason: `Super Admin approved ${payment.requestedTier} payment ($${(payment.amountCents / 100).toFixed(2)}, Ref: ${payment.paymentReference})`,
          actor: adminUid,
          createdAt: nowIso,
        });

        const txId = generateSafeFirestoreId('tx');
        batch.set(doc(db, 'transactions', txId), {
          id: txId,
          userId: payment.userId,
          type: 'membership_payment',
          amountCents: payment.amountCents,
          feeCents: 0,
          direction: 'debit',
          status: 'completed',
          reconciliationStatus: 'reconciled',
          reference: payment.paymentReference.slice(0, 120),
          idempotencyKey: `mpmt_${payment.id}`,
          description: `Trust Premium ${payment.requestedTier} Membership Qualification Payment Approved`,
          createdAt: serverTimestamp(),
        });

        const notifId = generateSafeFirestoreId('tpn');
        batch.set(doc(db, 'trustPremiumNotifications', notifId), {
          id: notifId,
          userId: payment.userId,
          isBroadcast: false,
          title: `${payment.requestedTier} Membership Activated`,
          message: `Your ${payment.requestedTier} qualification payment (${formatCurrency(payment.amountCents / 100)}) has been approved by Super Admin.`,
          isRead: false,
          createdAt: nowIso,
        });
      }

      const unifiedMembershipNotif = buildFirestoreNotificationDoc({
        userId: payment.userId,
        eventType: decision === 'approved' ? 'membership_upgraded' : 'membership_rejected',
        entityId: `${payment.id}_${decision}`,
        title:
          decision === 'approved'
            ? `Trust Premium Upgraded to ${payment.requestedTier}`
            : `${payment.requestedTier} Membership Payment Declined`,
        message:
          decision === 'approved'
            ? `Your ${payment.requestedTier} qualification payment (${formatCurrency(payment.amountCents / 100)}, Ref: ${payment.paymentReference}) has been approved. Updated tier reward rates and privileges are active immediately.`
            : `Your ${payment.requestedTier} qualification payment (Ref: ${payment.paymentReference}) was declined during verification. Contact support for clarification.`,
        severity: decision === 'approved' ? 'success' : 'error',
        category: 'rewards',
        actionTab: 'trust_premium',
        relatedEntityType: 'membershipPayments',
        relatedEntityId: payment.id,
        transactionReference: payment.paymentReference,
        amountCents: payment.amountCents,
        currency: payment.currency || 'USD',
      });
      batch.set(doc(db, 'notifications', unifiedMembershipNotif.docId), unifiedMembershipNotif.payload);

      const logId = generateSafeFirestoreId('tpa');
      batch.set(doc(db, 'trustPremiumAuditLogs', logId), {
        id: logId,
        actor: adminUid,
        action: decision === 'approved' ? 'APPROVE_MEMBERSHIP_PAYMENT' : 'REJECT_MEMBERSHIP_PAYMENT',
        targetType: 'membershipPayments',
        targetId: payment.id,
        reason: `${decision.toUpperCase()} ${payment.requestedTier} payment ($${(payment.amountCents / 100).toFixed(2)}) for ${payment.customerEmail}`,
        createdAt: nowIso,
      });

      await batch.commit();

      if (payment.customerEmail) {
        void dispatchNotificationEmailAndLog({
          notificationId: unifiedMembershipNotif.docId,
          eventId: unifiedMembershipNotif.docId,
          eventType: decision === 'approved' ? 'membership_upgraded' : 'membership_rejected',
          category: 'rewards',
          recipientUid: payment.userId,
          recipientEmail: payment.customerEmail,
          title: String(unifiedMembershipNotif.payload.title),
          message: String(unifiedMembershipNotif.payload.message),
          amountFormatted: formatCurrency(payment.amountCents / 100),
          reference: payment.paymentReference,
          statusLabel: decision === 'approved' ? `${payment.requestedTier} Active` : 'Declined',
          isAdminAction: true,
        });
      }

      setMsg(
        decision === 'approved'
          ? `Approved ${payment.requestedTier} membership payment for ${payment.customerEmail}. Tier is now active.`
          : `Rejected membership payment for ${payment.customerEmail}.`
      );
      await loadData();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to review membership payment.');
    } finally {
      setSaving(false);
    }
  };

  // 2. Save Daily Check-In Cash Reward Settings (Independent Form)
  const handleSaveCheckInRewards = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requireSuperAdmin()) return;
    setSaving(true);
    setErr('');
    setMsg('');
    try {
      await persistTrustPremiumConfig(
        'UPDATE_DAILY_CHECKIN_CASH_REWARDS',
        `Daily Check-In ${cfgDraft.checkinEnabled ? 'ON' : 'OFF'}, Cash Reward ${
          cfgDraft.checkinCashRewardEnabled ? `$${cfgDraft.checkinCashRewardUsd}` : 'DISABLED'
        }, Streak Bonus $${cfgDraft.checkinStreakBonusCashUsd}`
      );
      setMsg('Daily Check-In cash reward settings saved.');
      await loadData();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to save Daily Check-In settings.');
    } finally {
      setSaving(false);
    }
  };

  // 3. Save Daily Shake Prizes & Reward Limits (Independent Collection dailyShakeConfig/default)
  const handleSaveDailyShake = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requireSuperAdmin()) return;
    if (shakeDraft.prizes.length === 0) {
      setErr('Add at least one Daily Shake prize entry.');
      return;
    }
    const limit = Math.min(20, Math.max(1, Math.round(Number(shakeDraft.dailyParticipationLimitPerUser || 1))));
    const budgetCents = Math.max(0, dollarsToCents(Number(shakeDraft.dailyRewardBudgetUsd || 0)));
    const cleanedPrizes = shakeDraft.prizes.slice(0, 20).map((p, idx) => ({
      id: (p.id || `prize_${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64),
      label: (p.label.trim() || `Prize ${idx + 1}`).slice(0, 160),
      cashAmountCents: Math.max(0, Math.round(Number(p.cashAmountCents || 0))),
      probabilityWeight: Math.max(0, Number(p.probabilityWeight || 0)),
      dailyWinCap: Math.max(0, Math.round(Number(p.dailyWinCap || 0))),
      isEnabled: Boolean(p.isEnabled),
    }));
    const maxPrizeCents = cleanedPrizes.reduce((m, p) => Math.max(m, p.cashAmountCents), 0);

    setSaving(true);
    setErr('');
    setMsg('');
    try {
      const nowIso = new Date().toISOString();
      const logId = generateSafeFirestoreId('tpa');
      const batch = writeBatch(db);
      batch.set(doc(db, 'dailyShakeConfig', 'default'), {
        id: 'default',
        isEnabled: shakeDraft.isEnabled,
        dailyParticipationLimitPerUser: limit,
        dailyRewardBudgetCents: budgetCents,
        maxPrizeCents,
        timezone: shakeDraft.timezone.trim() || 'UTC',
        prizes: cleanedPrizes,
        updatedAt: nowIso,
      });
      batch.set(doc(db, 'trustPremiumAuditLogs', logId), {
        id: logId,
        actor: adminUid,
        action: 'UPDATE_DAILY_SHAKE_CONFIG',
        targetType: 'dailyShakeConfig',
        targetId: 'default',
        reason: `Daily Shake ${shakeDraft.isEnabled ? 'ON' : 'OFF'}, Limit ${limit}/day, Budget $${(budgetCents / 100).toFixed(2)}, ${cleanedPrizes.length} prizes`,
        createdAt: nowIso,
      });
      await batch.commit();
      setMsg('Daily Shake prize table, odds, limits, and daily budget saved.');
      await loadData();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to save Daily Shake settings.');
    } finally {
      setSaving(false);
    }
  };

  // 4. Authorize & Credit Cash Reward (Atomic Firestore Transaction into customerCashAccounts + transactions)
  const handleAuthorizeRewardCredit = async (
    txRow: RewardTransactionRecord,
    decision: 'credited' | 'declined'
  ) => {
    if (!requireSuperAdmin()) return;
    if (txRow.creditStatus !== 'pending_authorization') return;
    setSaving(true);
    setErr('');
    setMsg('');
    try {
      const nowIso = new Date().toISOString();
      const ledgerTxId = generateSafeFirestoreId('tx');
      const logId = generateSafeFirestoreId('tpa');
      const notifId = generateSafeFirestoreId('tpn');

      await runTransaction(db, async (tx) => {
        const rewardRef = doc(db, 'rewardTransactions', txRow.id);
        const rewardSnap = await tx.get(rewardRef);
        if (!rewardSnap.exists()) {
          throw new Error('Reward transaction no longer exists.');
        }
        const currentStatus = String(rewardSnap.data().creditStatus || '');
        if (currentStatus !== 'pending_authorization') {
          throw new Error('This reward transaction has already been processed.');
        }

        const cashRef = doc(db, 'customerCashAccounts', txRow.userId);
        const cashSnap = decision === 'credited' ? await tx.get(cashRef) : null;

        // Also update source check-in, shake, or tier reward claim doc if it exists
        const sourceCol =
          txRow.source === 'daily_checkin'
            ? 'dailyCheckIns'
            : txRow.source === 'daily_shake'
            ? 'dailyShakeEntries'
            : txRow.source === 'tier_reward'
            ? 'tierRewardClaims'
            : null;
        const sourceRef =
          sourceCol && txRow.sourceRefId ? doc(db, sourceCol, txRow.sourceRefId) : null;
        const sourceSnap = sourceRef ? await tx.get(sourceRef) : null;

        const xpAcctRef =
          decision === 'credited' && txRow.source === 'tier_reward' && txRow.rewardType === 'points_xp'
            ? doc(db, 'orbitXpAccounts', txRow.userId)
            : null;
        const xpAcctSnap = xpAcctRef ? await tx.get(xpAcctRef) : null;

        const sourceDisplayLabel =
          txRow.source === 'daily_shake'
            ? 'Daily Shake Cash Prize'
            : txRow.source === 'tier_reward'
            ? `${txRow.customerTier || 'REGULAR'} Tier Customer Reward`
            : 'Daily Check-In Cash Benefit';

        if (decision === 'credited' && txRow.cashAmountCents > 0) {
          const curCash = cashSnap?.exists()
            ? cashSnap.data()
            : {
                availableCents: 0,
                reservedCents: 0,
                totalDepositedCents: 0,
                totalWithdrawnCents: 0,
                totalFeesCents: 0,
                realizedPnlCents: 0,
              };

          tx.set(cashRef, {
            userId: txRow.userId,
            availableCents: Number(curCash.availableCents || 0) + txRow.cashAmountCents,
            reservedCents: Number(curCash.reservedCents || 0),
            totalDepositedCents: Number(curCash.totalDepositedCents || 0),
            totalWithdrawnCents: Number(curCash.totalWithdrawnCents || 0),
            totalFeesCents: Number(curCash.totalFeesCents || 0),
            realizedPnlCents: Number(curCash.realizedPnlCents || 0) + txRow.cashAmountCents,
            updatedAt: serverTimestamp(),
          });

          tx.set(doc(db, 'transactions', ledgerTxId), {
            id: ledgerTxId,
            userId: txRow.userId,
            type: 'reward_credit',
            amountCents: txRow.cashAmountCents,
            feeCents: 0,
            direction: 'credit',
            status: 'completed',
            reconciliationStatus: 'reconciled',
            reference: (txRow.transactionReference || txRow.id).slice(0, 120),
            idempotencyKey: `rew_${txRow.id}`,
            description: `${sourceDisplayLabel} Authorized by Super Admin`,
            createdAt: serverTimestamp(),
          });

          tx.set(doc(db, 'trustPremiumNotifications', notifId), {
            id: notifId,
            userId: txRow.userId,
            isBroadcast: false,
            title: txRow.source === 'tier_reward' ? `${txRow.customerTier || 'Customer'} Tier Reward Credited` : 'Cash Reward Credited',
            message: `${formatCurrency(txRow.cashAmountCents / 100)} from ${sourceDisplayLabel} has been authorized and credited to your cash balance.`,
            isRead: false,
            createdAt: nowIso,
          });
        } else if (
          decision === 'credited' &&
          txRow.source === 'tier_reward' &&
          txRow.rewardType === 'points_xp' &&
          Number(txRow.rewardValue || 0) > 0 &&
          xpAcctRef
        ) {
          const xpDelta = Math.round(Number(txRow.rewardValue || 0));
          const curXp = xpAcctSnap?.exists()
            ? xpAcctSnap.data()
            : { balanceXp: 0, lifetimeEarnedXp: 0, lifetimeRedeemedXp: 0 };
          const nextBalance = Number(curXp.balanceXp || 0) + xpDelta;
          const xpTxId = generateSafeFirestoreId('xpt');

          tx.set(xpAcctRef, {
            userId: txRow.userId,
            balanceXp: nextBalance,
            lifetimeEarnedXp: Number(curXp.lifetimeEarnedXp || 0) + xpDelta,
            lifetimeRedeemedXp: Number(curXp.lifetimeRedeemedXp || 0),
            updatedAt: serverTimestamp(),
          });
          tx.set(doc(db, 'orbitXpTransactions', xpTxId), {
            id: xpTxId,
            userId: txRow.userId,
            direction: 'credit',
            activityCode: `TIER_REWARD_${txRow.customerTier || 'REGULAR'}`,
            xpAmount: xpDelta,
            balanceAfterXp: nextBalance,
            idempotencyKey: `tier_xp_${txRow.id}`,
            description: `${sourceDisplayLabel} (${xpDelta.toLocaleString()} XP)`,
            createdAt: serverTimestamp(),
          });
          tx.set(doc(db, 'trustPremiumNotifications', notifId), {
            id: notifId,
            userId: txRow.userId,
            isBroadcast: false,
            title: `${txRow.customerTier || 'Customer'} Tier XP Reward Credited`,
            message: `${xpDelta.toLocaleString()} ORBIT XP from ${sourceDisplayLabel} has been authorized and added to your account.`,
            isRead: false,
            createdAt: nowIso,
          });
        }

        tx.update(rewardRef, {
          creditStatus: decision,
          authorizedBy: adminUid,
          adminNote:
            decision === 'credited'
              ? 'Reward credit authorized by Super Admin.'
              : 'Reward credit declined by Super Admin.',
          ...(decision === 'credited'
            ? { creditedAt: nowIso, ledgerTransactionId: ledgerTxId }
            : {}),
        });

        if (sourceRef && sourceSnap?.exists()) {
          tx.update(sourceRef, {
            creditStatus: decision,
            ...(sourceCol === 'dailyShakeEntries' || sourceCol === 'tierRewardClaims'
              ? { authorizedBy: adminUid, authorizedAt: nowIso }
              : {}),
          });
        }

        const unifiedRewardNotif = buildFirestoreNotificationDoc({
          userId: txRow.userId,
          eventType: decision === 'credited' ? 'reward_credited' : 'reward_declined',
          entityId: `${txRow.id}_${decision}`,
          title:
            decision === 'credited'
              ? txRow.rewardType === 'points_xp' && txRow.cashAmountCents === 0
                ? `${txRow.customerTier || 'Customer'} Tier XP Reward Credited`
                : txRow.source === 'tier_reward'
                  ? `${txRow.customerTier || 'Customer'} Tier Reward Credited`
                  : 'Cash Reward Credited'
              : 'Reward Claim Declined',
          message:
            decision === 'credited'
              ? txRow.rewardType === 'points_xp' && txRow.cashAmountCents === 0
                ? `${Number(txRow.rewardValue || 0).toLocaleString()} ORBIT XP from ${sourceDisplayLabel} has been authorized and credited to your account.`
                : `${formatCurrency(txRow.cashAmountCents / 100)} from ${sourceDisplayLabel} has been authorized and credited to your available cash balance.`
              : `Your reward claim (${txRow.transactionReference || txRow.id}) from ${sourceDisplayLabel} was declined during administrative review.`,
          severity: decision === 'credited' ? 'success' : 'warning',
          category: 'rewards',
          actionTab: 'trust_premium',
          relatedEntityType: 'rewardTransactions',
          relatedEntityId: txRow.id,
          transactionReference: (txRow.transactionReference || txRow.id).slice(0, 120),
          amountCents: txRow.cashAmountCents,
          currency: 'USD',
        });
        tx.set(doc(db, 'notifications', unifiedRewardNotif.docId), unifiedRewardNotif.payload);

        tx.set(doc(db, 'trustPremiumAuditLogs', logId), {
          id: logId,
          actor: adminUid,
          action: decision === 'credited' ? 'AUTHORIZE_REWARD_CASH_CREDIT' : 'DECLINE_REWARD_CASH_CREDIT',
          targetType: 'rewardTransactions',
          targetId: txRow.id,
          reason: `${decision.toUpperCase()} $${(txRow.cashAmountCents / 100).toFixed(2)} (${txRow.source}${txRow.customerTier ? ` · ${txRow.customerTier}` : ''}) for ${txRow.customerEmail || txRow.userId}`,
          createdAt: nowIso,
        });
      });

      if (txRow.customerEmail) {
        const emailDocId = buildFirestoreNotificationDoc({
          userId: txRow.userId,
          eventType: decision === 'credited' ? 'reward_credited' : 'reward_declined',
          entityId: `${txRow.id}_${decision}`,
        }).docId;
        void dispatchNotificationEmailAndLog({
          notificationId: emailDocId,
          eventId: emailDocId,
          eventType: decision === 'credited' ? 'reward_credited' : 'reward_declined',
          category: 'rewards',
          recipientUid: txRow.userId,
          recipientEmail: txRow.customerEmail,
          title:
            decision === 'credited'
              ? `${txRow.customerTier || 'Customer'} Reward Credited`
              : 'Reward Claim Declined',
          message:
            decision === 'credited'
              ? `${formatCurrency(txRow.cashAmountCents / 100)} from ${(txRow.source || 'tier rewards').replace(/_/g, ' ')} has been credited to your account.`
              : `Your reward claim (${txRow.transactionReference || txRow.id}) was declined during review.`,
          amountFormatted: formatCurrency(txRow.cashAmountCents / 100),
          reference: (txRow.transactionReference || txRow.id).slice(0, 120),
          statusLabel: decision === 'credited' ? 'Credited' : 'Declined',
          isAdminAction: true,
        });
      }

      setMsg(
        decision === 'credited'
          ? txRow.rewardType === 'points_xp' && txRow.cashAmountCents === 0
            ? `Authorized and credited ${Number(txRow.rewardValue || 0).toLocaleString()} XP to ${txRow.customerEmail || txRow.userId}.`
            : `Authorized and credited ${formatCurrency(txRow.cashAmountCents / 100)} to ${txRow.customerEmail || txRow.userId}'s cash balance.`
          : `Declined reward credit for ${txRow.customerEmail || txRow.userId}.`
      );
      await loadData();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to process reward credit authorization.');
    } finally {
      setSaving(false);
    }
  };

  // Parse draft inputs for Customer Rewards Config (all 4 tiers together)
  const parsedTierDraftValues = useMemo(() => {
    const parseUnit = (raw: string, rType: CustomerRewardType): number => {
      const n = Number(raw);
      if (!Number.isFinite(n)) return NaN;
      if (rType === 'points_xp') return Math.round(n);
      return Math.round(n * 100); // USD cents or percentage basis points
    };
    const regularRewardValue = parseUnit(tierRewardsDraft.regularInput, tierRewardsDraft.rewardType);
    const bronzeRewardValue = parseUnit(tierRewardsDraft.bronzeInput, tierRewardsDraft.rewardType);
    const silverRewardValue = parseUnit(tierRewardsDraft.silverInput, tierRewardsDraft.rewardType);
    const goldRewardValue = parseUnit(tierRewardsDraft.goldInput, tierRewardsDraft.rewardType);
    const validation = validateTierRewardsHierarchy({
      rewardType: tierRewardsDraft.rewardType,
      rewardFrequency: tierRewardsDraft.rewardFrequency,
      regularRewardValue,
      bronzeRewardValue,
      silverRewardValue,
      goldRewardValue,
    });
    return {
      regularRewardValue,
      bronzeRewardValue,
      silverRewardValue,
      goldRewardValue,
      validation,
    };
  }, [tierRewardsDraft]);

  // Save all four tier reward configurations together permanently to Firestore with ONE Save button
  const handleSaveTierRewardsConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requireSuperAdmin()) return;

    const {
      regularRewardValue,
      bronzeRewardValue,
      silverRewardValue,
      goldRewardValue,
      validation,
    } = parsedTierDraftValues;

    if (!validation.valid) {
      setErr(validation.error || 'Reward hierarchy must strictly satisfy Regular < Bronze < Silver < Gold.');
      return;
    }

    setSaving(true);
    setErr('');
    setMsg('');
    try {
      const nowIso = new Date().toISOString();
      const payload: CustomerRewardsConfigClient = {
        id: 'default',
        isEnabled: Boolean(tierRewardsDraft.isEnabled),
        rewardType: tierRewardsDraft.rewardType,
        rewardFrequency: tierRewardsDraft.rewardFrequency,
        currency: (tierRewardsDraft.currency || 'USD').trim().toUpperCase().slice(0, 12),
        timezone: (tierRewardsDraft.timezone || 'UTC').trim().slice(0, 64),
        regularRewardValue,
        bronzeRewardValue,
        silverRewardValue,
        goldRewardValue,
        regularLabel: (tierRewardsDraft.regularLabel || 'Regular Customer Reward').trim().slice(0, 120),
        bronzeLabel: (tierRewardsDraft.bronzeLabel || 'Bronze Customer Reward').trim().slice(0, 120),
        silverLabel: (tierRewardsDraft.silverLabel || 'Silver Customer Reward').trim().slice(0, 120),
        goldLabel: (tierRewardsDraft.goldLabel || 'Gold Customer Reward').trim().slice(0, 120),
        updatedBy: adminUid.slice(0, 128),
        updatedAt: nowIso,
      };

      const batch = writeBatch(db);
      batch.set(doc(db, 'customerRewardsConfig', 'default'), payload);
      const logId = generateSafeFirestoreId('tpa');
      batch.set(doc(db, 'trustPremiumAuditLogs', logId), {
        id: logId,
        actor: adminUid,
        action: 'UPDATE_CUSTOMER_TIER_REWARDS_CONFIG',
        targetType: 'customerRewardsConfig',
        targetId: 'default',
        reason: `Saved permanent 4-tier rewards (${payload.rewardType}, ${payload.rewardFrequency}): Regular ${formatTierRewardValue(payload.regularRewardValue, payload.rewardType, payload.currency)} < Bronze ${formatTierRewardValue(payload.bronzeRewardValue, payload.rewardType, payload.currency)} < Silver ${formatTierRewardValue(payload.silverRewardValue, payload.rewardType, payload.currency)} < Gold ${formatTierRewardValue(payload.goldRewardValue, payload.rewardType, payload.currency)}`,
        createdAt: nowIso,
      });
      await batch.commit();

      setMsg(
        `Saved permanent Customer Rewards Configuration to Firestore: Regular (${formatTierRewardValue(payload.regularRewardValue, payload.rewardType, payload.currency)}) < Bronze (${formatTierRewardValue(payload.bronzeRewardValue, payload.rewardType, payload.currency)}) < Silver (${formatTierRewardValue(payload.silverRewardValue, payload.rewardType, payload.currency)}) < Gold (${formatTierRewardValue(payload.goldRewardValue, payload.rewardType, payload.currency)}). Applied automatically across all customer tiers.`
      );
      await loadData();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to save Customer Rewards Configuration.');
    } finally {
      setSaving(false);
    }
  };

  // Super Admin atomic issuance of a customer's tier-based reward (automatically using saved Firestore config + customer's current tier, with duplicate prevention)
  const handleAdminIssueTierReward = async (member: MemberRow) => {
    if (!requireSuperAdmin()) return;
    setSaving(true);
    setErr('');
    setMsg('');
    try {
      const cfg = savedTierRewardsConfig;
      if (!cfg.isEnabled) {
        throw new Error('Customer tier rewards are currently paused. Enable them before issuing rewards.');
      }
      const periodKey = computeRewardPeriodKey(
        cfg.rewardFrequency,
        new Date(),
        cfg.timezone,
        cfg.rewardFrequency === 'per_qualifying_event'
          ? adminEventRefInput.trim() || `admin_${new Date().toISOString().slice(0, 10)}`
          : undefined
      );
      const claimId = buildTierRewardClaimId(member.uid, cfg.rewardFrequency, periodKey);
      const effectiveTier = member.effectiveRewardTier;
      const computed = computeTierRewardForCustomer({
        tier: effectiveTier,
        config: cfg,
        qualifyingBaseCents: member.verifiedQualifyingCents,
      });
      const rewardTxId = generateSafeFirestoreId('rtx');
      const ledgerTxId = generateSafeFirestoreId('tx');
      const notifId = generateSafeFirestoreId('tpn');
      const logId = generateSafeFirestoreId('tpa');
      const nowIso = new Date().toISOString();
      const txRef = buildTierRewardTransactionRef(effectiveTier, periodKey, member.uid);
      const formattedVal = formatTierRewardValue(computed.configuredValue, cfg.rewardType, cfg.currency);
      const freqLabel = formatRewardFrequencyLabel(cfg.rewardFrequency);
      const desc = `${computed.label} (${effectiveTier} Tier · ${freqLabel} · ${formattedVal} · Period ${periodKey} · Ref ${txRef})`.slice(0, 500);

      await runTransaction(db, async (tx) => {
        const claimRef = doc(db, 'tierRewardClaims', claimId);
        const existingClaim = await tx.get(claimRef);
        if (existingClaim.exists()) {
          throw new Error(
            `Duplicate reward prevented: ${member.customerEmail} already has a ${cfg.rewardFrequency} tier reward record for period ${periodKey}.`
          );
        }

        const cashRef = doc(db, 'customerCashAccounts', member.uid);
        const cashSnap = computed.cashAmountCents > 0 ? await tx.get(cashRef) : null;
        const xpRef = computed.xpAwarded > 0 ? doc(db, 'orbitXpAccounts', member.uid) : null;
        const xpSnap = xpRef ? await tx.get(xpRef) : null;

        const creditStatus: RewardCreditStatus =
          computed.cashAmountCents > 0 || computed.xpAwarded > 0 ? 'credited' : 'zero_reward';

        tx.set(claimRef, {
          id: claimId,
          userId: member.uid,
          customerEmail: member.customerEmail.slice(0, 254),
          customerTier: effectiveTier,
          rewardType: cfg.rewardType,
          rewardFrequency: cfg.rewardFrequency,
          configuredValue: computed.configuredValue,
          cashAmountCents: computed.cashAmountCents,
          xpAwarded: computed.xpAwarded,
          periodKey,
          transactionReference: txRef,
          rewardTxId,
          creditStatus,
          description: desc,
          serverReceiptHash: `admin_issued_${claimId}_${rewardTxId}`.slice(0, 120),
          authorizedBy: adminUid,
          authorizedAt: nowIso,
          createdAt: nowIso,
        });

        tx.set(doc(db, 'rewardTransactions', rewardTxId), {
          id: rewardTxId,
          userId: member.uid,
          customerEmail: member.customerEmail.slice(0, 254),
          source: 'tier_reward',
          sourceRefId: claimId,
          customerTier: effectiveTier,
          rewardType: cfg.rewardType,
          rewardFrequency: cfg.rewardFrequency,
          rewardValue: computed.configuredValue,
          periodKey,
          transactionReference: txRef,
          cashAmountCents: computed.cashAmountCents,
          creditStatus,
          description: desc,
          prizeLabel: `${effectiveTier} Tier · ${computed.label}`.slice(0, 160),
          authorizedBy: adminUid,
          adminNote: 'Issued and credited automatically via Customer Tier Rewards.',
          ...(creditStatus === 'credited' ? { creditedAt: nowIso, ledgerTransactionId: ledgerTxId } : {}),
          createdAt: nowIso,
        });

        if (computed.cashAmountCents > 0) {
          const curCash = cashSnap?.exists()
            ? cashSnap.data()
            : {
                availableCents: 0,
                reservedCents: 0,
                totalDepositedCents: 0,
                totalWithdrawnCents: 0,
                totalFeesCents: 0,
                realizedPnlCents: 0,
              };
          tx.set(cashRef, {
            userId: member.uid,
            availableCents: Number(curCash.availableCents || 0) + computed.cashAmountCents,
            reservedCents: Number(curCash.reservedCents || 0),
            totalDepositedCents: Number(curCash.totalDepositedCents || 0),
            totalWithdrawnCents: Number(curCash.totalWithdrawnCents || 0),
            totalFeesCents: Number(curCash.totalFeesCents || 0),
            realizedPnlCents: Number(curCash.realizedPnlCents || 0) + computed.cashAmountCents,
            updatedAt: serverTimestamp(),
          });
          tx.set(doc(db, 'transactions', ledgerTxId), {
            id: ledgerTxId,
            userId: member.uid,
            type: 'reward_credit',
            amountCents: computed.cashAmountCents,
            feeCents: 0,
            direction: 'credit',
            status: 'completed',
            reconciliationStatus: 'reconciled',
            reference: txRef.slice(0, 120),
            idempotencyKey: `tier_${claimId}`,
            description: `${effectiveTier} Tier Customer Reward (${periodKey})`,
            createdAt: serverTimestamp(),
          });
        } else if (computed.xpAwarded > 0 && xpRef) {
          const curXp = xpSnap?.exists()
            ? xpSnap.data()
            : { balanceXp: 0, lifetimeEarnedXp: 0, lifetimeRedeemedXp: 0 };
          const nextBalance = Number(curXp.balanceXp || 0) + computed.xpAwarded;
          const xpTxId = generateSafeFirestoreId('xpt');
          tx.set(xpRef, {
            userId: member.uid,
            balanceXp: nextBalance,
            lifetimeEarnedXp: Number(curXp.lifetimeEarnedXp || 0) + computed.xpAwarded,
            lifetimeRedeemedXp: Number(curXp.lifetimeRedeemedXp || 0),
            updatedAt: serverTimestamp(),
          });
          tx.set(doc(db, 'orbitXpTransactions', xpTxId), {
            id: xpTxId,
            userId: member.uid,
            direction: 'credit',
            activityCode: `TIER_REWARD_${effectiveTier}`,
            xpAmount: computed.xpAwarded,
            balanceAfterXp: nextBalance,
            idempotencyKey: `tier_xp_${claimId}`,
            description: `${effectiveTier} Tier Customer XP Reward (${periodKey})`,
            createdAt: serverTimestamp(),
          });
        }

        tx.set(doc(db, 'trustPremiumNotifications', notifId), {
          id: notifId,
          userId: member.uid,
          isBroadcast: false,
          title: `${effectiveTier} Tier Customer Reward Credited`,
          message: `Your automated ${effectiveTier} customer reward (${formattedVal}) for period ${periodKey} has been credited. Ref: ${txRef}.`,
          isRead: false,
          createdAt: nowIso,
        });

        const unifiedIssuedNotif = buildFirestoreNotificationDoc({
          userId: member.uid,
          eventType: 'reward_credited',
          entityId: claimId,
          title: `${effectiveTier} Tier Customer Reward Credited`,
          message: `Your automated ${effectiveTier} customer reward (${formattedVal}) for period ${periodKey} has been credited. Ref: ${txRef}.`,
          severity: 'success',
          category: 'rewards',
          actionTab: 'trust_premium',
          relatedEntityType: 'tierRewardClaims',
          relatedEntityId: claimId,
          transactionReference: txRef,
          amountCents: computed.cashAmountCents,
          currency: cfg.currency || 'USD',
        });
        tx.set(doc(db, 'notifications', unifiedIssuedNotif.docId), unifiedIssuedNotif.payload);

        tx.set(doc(db, 'trustPremiumAuditLogs', logId), {
          id: logId,
          actor: adminUid,
          action: 'ISSUE_CUSTOMER_TIER_REWARD',
          targetType: 'tierRewardClaims',
          targetId: claimId,
          reason: `Issued ${effectiveTier} tier reward (${formattedVal}) to ${member.customerEmail} for period ${periodKey} (Ref ${txRef})`,
          createdAt: nowIso,
        });
      });

      if (member.customerEmail) {
        const emailDocId = buildFirestoreNotificationDoc({
          userId: member.uid,
          eventType: 'reward_credited',
          entityId: claimId,
        }).docId;
        void dispatchNotificationEmailAndLog({
          notificationId: emailDocId,
          eventId: emailDocId,
          eventType: 'reward_credited',
          category: 'rewards',
          recipientUid: member.uid,
          recipientEmail: member.customerEmail,
          title: `${effectiveTier} Tier Customer Reward Credited`,
          message: `Your automated ${effectiveTier} customer reward (${formattedVal}) for period ${periodKey} has been credited. Ref: ${txRef}.`,
          amountFormatted: formattedVal,
          reference: txRef,
          statusLabel: 'Credited',
          isAdminAction: true,
        });
      }

      setMsg(
        `Credited ${effectiveTier} tier reward (${formattedVal}) to ${member.customerEmail} for period ${periodKey} (Ref ${txRef}).`
      );
      await loadData();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to issue tier reward.');
    } finally {
      setSaving(false);
    }
  };

  // Benefits Create & Edit
  const handleCreateBenefit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requireSuperAdmin()) return;
    setSaving(true);
    setErr('');
    setMsg('');
    try {
      const id = generateSafeFirestoreId('tpb');
      await setDoc(doc(db, 'trustPremiumBenefits', id), {
        id,
        tier: newBenefit.tier,
        code: `${newBenefit.tier}_${id.slice(-4).toUpperCase()}`,
        title: newBenefit.title.trim().slice(0, 200),
        description: newBenefit.description.trim().slice(0, 1000),
        benefitType: newBenefit.benefitType,
        valuePercent: Math.min(100, Math.max(0, Number(newBenefit.valuePercent || 0))),
        isEnabled: true,
        sortOrder: benefits.length + 1,
      });
      setNewBenefit({ tier: 'BRONZE', title: '', description: '', benefitType: 'custom', valuePercent: '0' });
      setMsg('Membership benefit created.');
      await loadData();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to add benefit.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveBenefitEdit = async (b: BenefitRow) => {
    if (!requireSuperAdmin() || !editBenefitDraft) return;
    setSaving(true);
    setErr('');
    setMsg('');
    try {
      await updateDoc(doc(db, 'trustPremiumBenefits', b.id), {
        tier: editBenefitDraft.tier,
        title: editBenefitDraft.title.trim().slice(0, 200),
        description: editBenefitDraft.description.trim().slice(0, 1000),
        benefitType: editBenefitDraft.benefitType,
        valuePercent: Math.min(100, Math.max(0, Number(editBenefitDraft.valuePercent || 0))),
      });
      setEditingBenefitId(null);
      setEditBenefitDraft(null);
      setMsg(`Updated benefit "${editBenefitDraft.title.trim()}".`);
      await loadData();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to update benefit.');
    } finally {
      setSaving(false);
    }
  };

  // Manual Member Tier Override (Super Admin Authority)
  const handleMemberTierAction = async (
    action: 'manual_grant' | 'clear_override' | 'suspend' | 'restore'
  ) => {
    if (!selectedMember || !requireSuperAdmin()) return;
    if (!memberReason.trim() || memberReason.trim().length < 3) {
      setErr('Enter an audit reason (3+ characters).');
      return;
    }
    setSaving(true);
    setErr('');
    setMsg('');
    try {
      const nowIso = new Date().toISOString();
      const histId = generateSafeFirestoreId('tph');
      const logId = generateSafeFirestoreId('tpa');
      const batch = writeBatch(db);

      let nextTier: TrustTier = selectedMember.currentTier;
      let nextStatus: TrustStatus = selectedMember.status;
      let isManual = selectedMember.isManualOverride;
      let manualTier = selectedMember.manualOverrideTier;

      if (action === 'manual_grant') {
        nextTier = overrideTier;
        nextStatus = 'manual_override';
        isManual = true;
        manualTier = overrideTier;
      } else if (action === 'clear_override') {
        nextTier = 'NONE';
        nextStatus = 'not_qualified';
        isManual = false;
        manualTier = null;
      } else if (action === 'suspend') {
        nextStatus = 'suspended';
      } else {
        nextStatus = nextTier === 'NONE' ? 'not_qualified' : isManual ? 'manual_override' : 'active';
      }

      batch.set(doc(db, 'trustPremiumMemberships', selectedMember.uid), {
        userId: selectedMember.uid,
        currentTier: nextTier,
        status: nextStatus,
        verifiedQualifyingCents: selectedMember.paidQualificationCents || selectedMember.verifiedQualifyingCents,
        paidQualificationCents: selectedMember.paidQualificationCents,
        isManualOverride: isManual,
        ...(manualTier ? { manualOverrideTier: manualTier } : {}),
        manualOverrideReason: memberReason.trim().slice(0, 500),
        updatedAt: nowIso,
      });

      batch.set(doc(db, 'trustPremiumHistory', histId), {
        id: histId,
        userId: selectedMember.uid,
        eventType: action.toUpperCase(),
        previousTier: selectedMember.currentTier,
        newTier: nextTier,
        previousStatus: selectedMember.status,
        newStatus: nextStatus,
        verifiedQualifyingCents: selectedMember.paidQualificationCents,
        reason: memberReason.trim().slice(0, 500),
        actor: adminUid,
        createdAt: nowIso,
      });

      batch.set(doc(db, 'trustPremiumAuditLogs', logId), {
        id: logId,
        actor: adminUid,
        action: `MEMBER_${action.toUpperCase()}`,
        targetType: 'trustPremiumMemberships',
        targetId: selectedMember.uid,
        reason: memberReason.trim().slice(0, 500),
        createdAt: nowIso,
      });

      await batch.commit();
      setMsg(`Updated membership for ${selectedMember.customerEmail}.`);
      setSelectedMember(null);
      setMemberReason('');
      await loadData();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to update membership.');
    } finally {
      setSaving(false);
    }
  };

  // Summary Metrics
  const pendingPaymentsCount = useMemo(
    () => membershipPayments.filter((p) => p.status === 'pending').length,
    [membershipPayments]
  );
  const pendingCreditsList = useMemo(
    () => rewardTransactions.filter((t) => t.creditStatus === 'pending_authorization' && t.cashAmountCents > 0),
    [rewardTransactions]
  );
  const pendingCreditsTotalCents = useMemo(
    () => pendingCreditsList.reduce((s, t) => s + t.cashAmountCents, 0),
    [pendingCreditsList]
  );
  const totalCreditedCashCents = useMemo(
    () =>
      rewardTransactions
        .filter((t) => t.creditStatus === 'credited')
        .reduce((s, t) => s + t.cashAmountCents, 0),
    [rewardTransactions]
  );
  const totalApprovedMembershipCents = useMemo(
    () =>
      membershipPayments
        .filter((p) => p.status === 'approved')
        .reduce((s, p) => s + p.amountCents, 0),
    [membershipPayments]
  );

  // Shake Probability Normalization Preview
  const shakeStats = useMemo(() => {
    const enabled = shakeDraft.prizes.filter((p) => p.isEnabled && p.probabilityWeight > 0);
    const totalWeight = enabled.reduce((s, p) => s + p.probabilityWeight, 0);
    const expectedCents =
      totalWeight > 0
        ? enabled.reduce((s, p) => s + (p.probabilityWeight / totalWeight) * p.cashAmountCents, 0)
        : 0;
    return { totalWeight, expectedCents };
  }, [shakeDraft.prizes]);

  const handleExport = (format: 'csv' | 'json') => {
    if (format === 'json') {
      downloadTextFile(
        `orbitinvest-trust-rewards-${new Date().toISOString().slice(0, 10)}.json`,
        JSON.stringify(
          {
            customerRewardsConfig: savedTierRewardsConfig,
            tierRewardClaims,
            members,
            membershipPayments,
            benefits,
            rewardTransactions,
            checkIns,
            shakeEntries,
            campaigns,
            manualRequests,
            auditLogs,
          },
          null,
          2
        ),
        'application/json'
      );
      return;
    }
    const headers = [
      'UID',
      'Email',
      'Membership Tier',
      'Effective Reward Tier',
      'Status',
      'Approved Membership Paid USD',
      'Tier Reward Credited USD',
      'Tier Reward Pending USD',
      'Check-In Credited USD',
      'Check-In Pending USD',
      'Shake Credited USD',
      'Shake Pending USD',
      'Preserved XP',
    ];
    const rows = members.map((m) =>
      [
        m.uid,
        m.customerEmail,
        m.currentTier,
        m.effectiveRewardTier,
        m.status,
        centsToDollars(m.paidQualificationCents).toFixed(2),
        centsToDollars(m.tierCashCreditedCents).toFixed(2),
        centsToDollars(m.tierCashPendingCents).toFixed(2),
        centsToDollars(m.checkInCashCreditedCents).toFixed(2),
        centsToDollars(m.checkInCashPendingCents).toFixed(2),
        centsToDollars(m.shakeCashCreditedCents).toFixed(2),
        centsToDollars(m.shakeCashPendingCents).toFixed(2),
        m.xpBalance,
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(',')
    );
    downloadTextFile(
      `orbitinvest-trust-rewards-${new Date().toISOString().slice(0, 10)}.csv`,
      [headers.join(','), ...rows].join('\n'),
      'text/csv;charset=utf-8'
    );
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="rounded-2xl border border-[#1E3158] bg-gradient-to-r from-[#0B152C] to-[#0E1E42] p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-widest text-amber-400">
            Super Admin Governance · Automated Tier Rewards &amp; Trust Premium
          </div>
          <h2 className="text-xl font-bold text-white mt-0.5 flex items-center gap-2">
            <Award className="h-5 w-5 text-amber-400" />
            Trust Premium Membership &amp; Customer Rewards Management
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            1. Paid Bronze/Silver/Gold Qualification · 2. Permanent 4-Tier Customer Rewards (Regular &lt; Bronze &lt; Silver &lt; Gold) · 3. Daily Check-In · 4. Daily Shake
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#24385E] px-3 py-2 text-xs text-slate-200 hover:bg-white/5 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
          <button
            type="button"
            onClick={() => handleExport('csv')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#24385E] px-3 py-2 text-xs text-slate-200 hover:bg-white/5 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" /> CSV
          </button>
          <button
            type="button"
            onClick={() => handleExport('json')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#24385E] px-3 py-2 text-xs text-slate-200 hover:bg-white/5 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" /> JSON
          </button>
        </div>
      </div>

      {!isSuperAdmin && (
        <div className="rounded-xl border border-amber-400/40 bg-amber-500/10 p-3.5 text-xs text-amber-200 flex items-center gap-2">
          <Lock className="h-4 w-4 text-amber-300 shrink-0" />
          Read-only view: Only the Super Admin can configure membership prices, manage customer tier rewards, approve membership payments, or authorize financial credits.
        </div>
      )}

      {msg && (
        <div className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 p-3 text-xs text-emerald-200 flex justify-between items-center">
          <span>{msg}</span>
          <button type="button" onClick={() => setMsg('')} className="cursor-pointer">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {err && (
        <div className="rounded-xl border border-rose-400/30 bg-rose-500/10 p-3 text-xs text-rose-200 flex justify-between items-center">
          <span>{err}</span>
          <button type="button" onClick={() => setErr('')} className="cursor-pointer">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* 6 Dedicated Separate Super Admin Management Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-[#1E3158] pb-3">
        {(
          [
            {
              id: 'membership_pricing',
              label: `1. Membership Qualification & Pricing${pendingPaymentsCount > 0 ? ` (${pendingPaymentsCount})` : ''}`,
              icon: CreditCard,
            },
            {
              id: 'tier_rewards',
              label: '2. Customer Rewards Config (4 Tiers)',
              icon: Sparkles,
            },
            { id: 'benefits', label: '3. Bronze, Silver & Gold Benefits', icon: ShieldCheck },
            { id: 'checkin_rewards', label: '4. Daily Check-In Cash Rewards', icon: CalendarCheck2 },
            { id: 'daily_shake', label: '5. Daily Shake Prizes & Limits', icon: Gift },
            {
              id: 'reward_history',
              label: `6. Reward History & Customer Records${pendingCreditsList.length > 0 ? ` (${pendingCreditsList.length})` : ''}`,
              icon: Coins,
            },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = subTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSubTab(item.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${
                active
                  ? 'bg-amber-400 text-[#060D1F]'
                  : 'border border-[#24385E] bg-[#0B152C] text-slate-300 hover:bg-white/5'
              }`}
            >
              <Icon className="h-3.5 w-3.5" /> {item.label}
            </button>
          );
        })}
      </div>

      {loading && (
        <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-6 text-xs text-slate-400">
          Loading Trust Premium &amp; Customer Rewards data from Firestore...
        </div>
      )}

      {/* =====================================================================
          SECTION 2: PERMANENT TIER-BASED CUSTOMER REWARDS CONFIGURATION
          (Regular < Bronze < Silver < Gold — Saved Together With One Save Button)
         ===================================================================== */}
      {!loading && subTab === 'tier_rewards' && (
        <div className="space-y-6 text-xs">
          <form
            onSubmit={handleSaveTierRewardsConfig}
            className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-6 space-y-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#1E3158] pb-4">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-widest text-amber-400">
                  Permanent Firestore Configuration · Single Source of Truth
                </div>
                <h3 className="text-base font-bold text-white mt-0.5">
                  Customer Rewards Configuration (Regular &lt; Bronze &lt; Silver &lt; Gold)
                </h3>
                <p className="text-slate-400 mt-1 max-w-3xl">
                  Configure independent rewards for all four customer categories once and save them together permanently in Firestore. Every customer&apos;s applicable reward updates automatically whenever their membership tier changes.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 rounded-lg border border-[#24385E] bg-[#060D1F] px-3.5 py-2 text-slate-200 font-semibold">
                <input
                  type="checkbox"
                  checked={tierRewardsDraft.isEnabled}
                  disabled={!isSuperAdmin}
                  onChange={(e) =>
                    setTierRewardsDraft({ ...tierRewardsDraft, isEnabled: e.target.checked })
                  }
                />
                Tier Rewards Active
              </label>
            </div>

            {/* Reward Type, Frequency & Timezone Controls */}
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-slate-400 mb-1.5 font-semibold">Reward Type</label>
                <select
                  value={tierRewardsDraft.rewardType}
                  disabled={!isSuperAdmin}
                  onChange={(e) => {
                    const nextType = e.target.value as CustomerRewardType;
                    setTierRewardsDraft((prev) => ({
                      ...prev,
                      rewardType: nextType,
                      regularInput:
                        nextType === 'points_xp' ? '100' : nextType === 'percentage_bonus' ? '1.00' : '1.00',
                      bronzeInput:
                        nextType === 'points_xp' ? '250' : nextType === 'percentage_bonus' ? '2.50' : '2.50',
                      silverInput:
                        nextType === 'points_xp' ? '500' : nextType === 'percentage_bonus' ? '5.00' : '5.00',
                      goldInput:
                        nextType === 'points_xp' ? '1000' : nextType === 'percentage_bonus' ? '10.00' : '10.00',
                    }));
                  }}
                  className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
                >
                  <option value="fixed_cash">Fixed Cash (USD)</option>
                  <option value="percentage_bonus">Percentage Bonus (%)</option>
                  <option value="points_xp">ORBIT XP Points</option>
                </select>
              </div>

              <div>
                <label className="block text-slate-400 mb-1.5 font-semibold">Reward Frequency</label>
                <select
                  value={tierRewardsDraft.rewardFrequency}
                  disabled={!isSuperAdmin}
                  onChange={(e) =>
                    setTierRewardsDraft({
                      ...tierRewardsDraft,
                      rewardFrequency: e.target.value as CustomerRewardFrequency,
                    })
                  }
                  className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
                >
                  <option value="daily">Daily</option>
                  <option value="weekly">Weekly</option>
                  <option value="monthly">Monthly</option>
                  <option value="per_qualifying_event">Per Qualifying Event</option>
                </select>
              </div>

              <div>
                <label className="block text-slate-400 mb-1.5 font-semibold">Currency</label>
                <input
                  type="text"
                  value={tierRewardsDraft.currency}
                  disabled={!isSuperAdmin}
                  onChange={(e) =>
                    setTierRewardsDraft({ ...tierRewardsDraft, currency: e.target.value.toUpperCase() })
                  }
                  maxLength={10}
                  className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 font-mono text-white"
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1.5 font-semibold">Schedule Timezone</label>
                <select
                  value={tierRewardsDraft.timezone}
                  disabled={!isSuperAdmin}
                  onChange={(e) =>
                    setTierRewardsDraft({ ...tierRewardsDraft, timezone: e.target.value })
                  }
                  className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
                >
                  <option value="UTC">UTC</option>
                  <option value="America/New_York">America/New_York (EST/EDT)</option>
                  <option value="Europe/London">Europe/London (GMT/BST)</option>
                  <option value="Asia/Dubai">Asia/Dubai (GST)</option>
                  <option value="Asia/Singapore">Asia/Singapore (SGT)</option>
                </select>
              </div>
            </div>

            {/* Live Hierarchy Enforcement Indicator */}
            <div
              className={`rounded-xl border p-3.5 flex flex-wrap items-center justify-between gap-2 ${
                parsedTierDraftValues.validation.valid
                  ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
                  : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
              }`}
            >
              <div className="flex items-center gap-2 font-semibold">
                {parsedTierDraftValues.validation.valid ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                ) : (
                  <XCircle className="h-4 w-4 text-rose-400 shrink-0" />
                )}
                <span>
                  {parsedTierDraftValues.validation.valid
                    ? 'Reward Hierarchy Verified: Regular < Bronze < Silver < Gold'
                    : parsedTierDraftValues.validation.error}
                </span>
              </div>
              <div className="font-mono text-[11px]">
                {formatTierRewardValue(parsedTierDraftValues.regularRewardValue || 0, tierRewardsDraft.rewardType, tierRewardsDraft.currency)}
                {' < '}
                {formatTierRewardValue(parsedTierDraftValues.bronzeRewardValue || 0, tierRewardsDraft.rewardType, tierRewardsDraft.currency)}
                {' < '}
                {formatTierRewardValue(parsedTierDraftValues.silverRewardValue || 0, tierRewardsDraft.rewardType, tierRewardsDraft.currency)}
                {' < '}
                {formatTierRewardValue(parsedTierDraftValues.goldRewardValue || 0, tierRewardsDraft.rewardType, tierRewardsDraft.currency)}
              </div>
            </div>

            {/* 4 Independent Tier Configuration Cards */}
            <div className="grid md:grid-cols-2 xl:grid-cols-4 gap-4">
              {(
                [
                  {
                    tier: 'REGULAR' as CustomerRewardTier,
                    title: 'Regular Customer',
                    subtitle: 'Base reward for standard accounts',
                    border: 'border-slate-500/35',
                    accent: 'text-slate-200',
                    inputKey: 'regularInput' as const,
                    labelKey: 'regularLabel' as const,
                    parsedVal: parsedTierDraftValues.regularRewardValue,
                  },
                  {
                    tier: 'BRONZE' as CustomerRewardTier,
                    title: 'Bronze Customer',
                    subtitle: 'Higher reward than Regular',
                    border: 'border-orange-500/40',
                    accent: 'text-orange-300',
                    inputKey: 'bronzeInput' as const,
                    labelKey: 'bronzeLabel' as const,
                    parsedVal: parsedTierDraftValues.bronzeRewardValue,
                  },
                  {
                    tier: 'SILVER' as CustomerRewardTier,
                    title: 'Silver Customer',
                    subtitle: 'Higher reward than Bronze',
                    border: 'border-sky-400/40',
                    accent: 'text-sky-200',
                    inputKey: 'silverInput' as const,
                    labelKey: 'silverLabel' as const,
                    parsedVal: parsedTierDraftValues.silverRewardValue,
                  },
                  {
                    tier: 'GOLD' as CustomerRewardTier,
                    title: 'Gold Customer',
                    subtitle: 'Highest reward of all four tiers',
                    border: 'border-amber-400/50',
                    accent: 'text-amber-300',
                    inputKey: 'goldInput' as const,
                    labelKey: 'goldLabel' as const,
                    parsedVal: parsedTierDraftValues.goldRewardValue,
                  },
                ] as const
              ).map((card) => (
                <div
                  key={card.tier}
                  className={`rounded-xl border ${card.border} bg-[#060D1F] p-4 space-y-3`}
                >
                  <div>
                    <div className={`text-sm font-bold ${card.accent}`}>{card.title}</div>
                    <div className="text-[11px] text-slate-400">{card.subtitle}</div>
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">
                      Reward Amount (
                      {tierRewardsDraft.rewardType === 'fixed_cash'
                        ? tierRewardsDraft.currency
                        : tierRewardsDraft.rewardType === 'percentage_bonus'
                        ? '%'
                        : 'XP'}
                      )
                    </label>
                    <input
                      type="number"
                      step={tierRewardsDraft.rewardType === 'points_xp' ? '1' : '0.01'}
                      min="0"
                      value={tierRewardsDraft[card.inputKey]}
                      disabled={!isSuperAdmin}
                      onChange={(e) =>
                        setTierRewardsDraft({
                          ...tierRewardsDraft,
                          [card.inputKey]: e.target.value,
                        })
                      }
                      className="w-full rounded-lg border border-[#24385E] bg-[#0B152C] px-3 py-2 font-mono text-white text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Display Label</label>
                    <input
                      type="text"
                      maxLength={120}
                      value={tierRewardsDraft[card.labelKey]}
                      disabled={!isSuperAdmin}
                      onChange={(e) =>
                        setTierRewardsDraft({
                          ...tierRewardsDraft,
                          [card.labelKey]: e.target.value,
                        })
                      }
                      className="w-full rounded-lg border border-[#24385E] bg-[#0B152C] px-3 py-1.5 text-white"
                    />
                  </div>
                  <div className="rounded-lg bg-[#0B152C] border border-[#1E3158] px-3 py-2 flex items-center justify-between">
                    <span className="text-slate-400">Payout</span>
                    <span className="font-mono font-bold text-emerald-300">
                      {formatTierRewardValue(
                        Number.isFinite(card.parsedVal) ? card.parsedVal : 0,
                        tierRewardsDraft.rewardType,
                        tierRewardsDraft.currency
                      )}{' '}
                      / {formatRewardFrequencyLabel(tierRewardsDraft.rewardFrequency)}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {/* Single Unified Save Button + Last Saved Metadata */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#1E3158]">
              <div className="text-[11px] text-slate-400">
                Currently saved in Firestore:{' '}
                <span className="text-slate-200 font-semibold">
                  {formatRewardTypeLabel(savedTierRewardsConfig.rewardType)} ·{' '}
                  {formatRewardFrequencyLabel(savedTierRewardsConfig.rewardFrequency)}
                </span>{' '}
                · Updated {formatDateTime(savedTierRewardsConfig.updatedAt)}
              </div>
              <button
                type="submit"
                disabled={!isSuperAdmin || saving || !parsedTierDraftValues.validation.valid}
                className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-5 py-2.5 text-xs font-bold text-[#060D1F] hover:bg-amber-300 disabled:opacity-50 cursor-pointer"
              >
                <Save className="h-4 w-4" />
                {saving ? 'Saving Configuration...' : 'Save All Four Tier Reward Configurations'}
              </button>
            </div>
          </form>

          {/* Automated Customer Tier Reward Assignment Overview */}
          <div className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <Users className="h-4 w-4 text-amber-400" />
                  Automated Customer Tier Reward Assignment ({members.length} Accounts)
                </h3>
                <p className="text-slate-400 mt-0.5">
                  Each customer&apos;s applicable reward is automatically resolved from their current membership tier and the saved Firestore configuration. Changing a customer&apos;s tier immediately updates their reward.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {savedTierRewardsConfig.rewardFrequency === 'per_qualifying_event' && (
                  <input
                    type="text"
                    value={adminEventRefInput}
                    onChange={(e) => setAdminEventRefInput(e.target.value)}
                    placeholder="Qualifying Event Ref (e.g. Q4_BONUS)"
                    className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-1.5 text-white"
                  />
                )}
                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2" />
                  <input
                    type="text"
                    value={memberSearch}
                    onChange={(e) => setMemberSearch(e.target.value)}
                    placeholder="Filter customer..."
                    className="rounded-lg border border-[#24385E] bg-[#060D1F] pl-8 pr-3 py-1.5 text-white"
                  />
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-[#0E1B36] text-slate-400">
                  <tr>
                    <th className="px-3 py-2.5">Customer</th>
                    <th className="px-3 py-2.5">Resolved Tier</th>
                    <th className="px-3 py-2.5">Auto-Assigned Reward</th>
                    <th className="px-3 py-2.5">Tier Rewards Earned (Credited / Pending)</th>
                    <th className="px-3 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E3158]">
                  {members
                    .filter((m) => {
                      const q = memberSearch.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        m.customerEmail.toLowerCase().includes(q) ||
                        m.customerName.toLowerCase().includes(q) ||
                        m.effectiveRewardTier.toLowerCase().includes(q)
                      );
                    })
                    .map((m) => {
                      const assigned = computeTierRewardForCustomer({
                        tier: m.effectiveRewardTier,
                        config: savedTierRewardsConfig,
                        qualifyingBaseCents: m.verifiedQualifyingCents,
                      });
                      const tierTone =
                        m.effectiveRewardTier === 'GOLD'
                          ? 'text-amber-300'
                          : m.effectiveRewardTier === 'SILVER'
                          ? 'text-sky-300'
                          : m.effectiveRewardTier === 'BRONZE'
                          ? 'text-orange-300'
                          : 'text-slate-300';
                      return (
                        <tr key={m.uid}>
                          <td className="px-3 py-2.5">
                            <div className="font-semibold text-white">{m.customerName}</div>
                            <div className="text-[11px] text-slate-400">{m.customerEmail}</div>
                          </td>
                          <td className="px-3 py-2.5">
                            <span className={`font-bold ${tierTone}`}>{m.effectiveRewardTier}</span>
                            <div className="text-[10px] text-slate-500">
                              {formatTrustStatusLabel(m.status)}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 font-mono font-bold text-emerald-300">
                            {formatTierRewardValue(
                              assigned.configuredValue,
                              savedTierRewardsConfig.rewardType,
                              savedTierRewardsConfig.currency
                            )}{' '}
                            <span className="text-[10px] font-normal text-slate-400">
                              ({formatRewardFrequencyLabel(savedTierRewardsConfig.rewardFrequency)})
                            </span>
                          </td>
                          <td className="px-3 py-2.5 font-mono">
                            <span className="text-emerald-300">
                              {formatCurrency(m.tierCashCreditedCents / 100)}
                            </span>
                            {' / '}
                            <span className="text-amber-300">
                              {formatCurrency(m.tierCashPendingCents / 100)}
                            </span>
                            <span className="text-slate-500 ml-1">({m.totalTierClaims}×)</span>
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            <div className="inline-flex flex-wrap justify-end gap-1.5">
                              {isSuperAdmin && (
                                <button
                                  type="button"
                                  disabled={saving || !savedTierRewardsConfig.isEnabled}
                                  onClick={() => void handleAdminIssueTierReward(m)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1.5 font-bold text-[#060D1F] hover:bg-emerald-400 disabled:opacity-40 cursor-pointer"
                                >
                                  <Coins className="h-3.5 w-3.5" /> Issue Tier Reward
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedMember(m);
                                  setOverrideTier(
                                    m.currentTier === 'GOLD'
                                      ? 'GOLD'
                                      : m.currentTier === 'SILVER'
                                      ? 'SILVER'
                                      : 'BRONZE'
                                  );
                                  setMemberReason('');
                                }}
                                className="rounded-lg border border-[#24385E] px-2.5 py-1.5 text-slate-200 hover:bg-white/5 cursor-pointer"
                              >
                                Manage Tier
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          SECTION 1: MEMBERSHIP QUALIFICATION & PRICING + PAYMENT APPROVALS
         ===================================================================== */}
      {!loading && subTab === 'membership_pricing' && (
        <div className="space-y-6 text-xs">
          <form
            onSubmit={handleSaveMembershipPricing}
            className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-6 space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E3158] pb-3">
              <div>
                <h3 className="text-base font-bold text-white">
                  Bronze, Silver &amp; Gold Qualification Payment Pricing
                </h3>
                <p className="text-slate-400 mt-0.5">
                  Each membership level requires a distinct qualification payment approved by Super Admin ($0 &lt; Bronze &lt; Silver &lt; Gold). Daily Check-Ins and Daily Shake never qualify or upgrade members.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-slate-200 font-semibold">
                <input
                  type="checkbox"
                  checked={cfgDraft.isEnabled}
                  disabled={!isSuperAdmin}
                  onChange={(e) => setCfgDraft({ ...cfgDraft, isEnabled: e.target.checked })}
                />
                Membership Program Active
              </label>
            </div>

            <div className="grid md:grid-cols-3 gap-4">
              {/* BRONZE */}
              <div className="rounded-xl border border-orange-500/30 bg-[#060D1F] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-orange-300">BRONZE LEVEL</span>
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300">
                    <input
                      type="checkbox"
                      checked={cfgDraft.bronzeEnabled}
                      disabled={!isSuperAdmin}
                      onChange={(e) => setCfgDraft({ ...cfgDraft, bronzeEnabled: e.target.checked })}
                    />
                    Enabled
                  </label>
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Required Payment ({cfgDraft.qualificationCurrency})</label>
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    value={cfgDraft.bronzeThresholdUsd}
                    disabled={!isSuperAdmin}
                    onChange={(e) => setCfgDraft({ ...cfgDraft, bronzeThresholdUsd: e.target.value })}
                    className="w-full rounded-lg border border-[#24385E] bg-[#0B152C] px-3 py-2 font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Qualification Requirement Description</label>
                  <textarea
                    rows={3}
                    maxLength={600}
                    value={cfgDraft.bronzeRequirementNote}
                    disabled={!isSuperAdmin}
                    onChange={(e) => setCfgDraft({ ...cfgDraft, bronzeRequirementNote: e.target.value })}
                    className="w-full rounded-lg border border-[#24385E] bg-[#0B152C] px-3 py-2 text-slate-200"
                  />
                </div>
              </div>

              {/* SILVER */}
              <div className="rounded-xl border border-slate-300/30 bg-[#060D1F] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-100">SILVER LEVEL</span>
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300">
                    <input
                      type="checkbox"
                      checked={cfgDraft.silverEnabled}
                      disabled={!isSuperAdmin}
                      onChange={(e) => setCfgDraft({ ...cfgDraft, silverEnabled: e.target.checked })}
                    />
                    Enabled
                  </label>
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Required Payment ({cfgDraft.qualificationCurrency})</label>
                  <input
                    type="number"
                    step="0.01"
                    min="2"
                    value={cfgDraft.silverThresholdUsd}
                    disabled={!isSuperAdmin}
                    onChange={(e) => setCfgDraft({ ...cfgDraft, silverThresholdUsd: e.target.value })}
                    className="w-full rounded-lg border border-[#24385E] bg-[#0B152C] px-3 py-2 font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Qualification Requirement Description</label>
                  <textarea
                    rows={3}
                    maxLength={600}
                    value={cfgDraft.silverRequirementNote}
                    disabled={!isSuperAdmin}
                    onChange={(e) => setCfgDraft({ ...cfgDraft, silverRequirementNote: e.target.value })}
                    className="w-full rounded-lg border border-[#24385E] bg-[#0B152C] px-3 py-2 text-slate-200"
                  />
                </div>
              </div>

              {/* GOLD */}
              <div className="rounded-xl border border-amber-400/40 bg-[#060D1F] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-amber-300">GOLD LEVEL</span>
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300">
                    <input
                      type="checkbox"
                      checked={cfgDraft.goldEnabled}
                      disabled={!isSuperAdmin}
                      onChange={(e) => setCfgDraft({ ...cfgDraft, goldEnabled: e.target.checked })}
                    />
                    Enabled
                  </label>
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Required Payment ({cfgDraft.qualificationCurrency})</label>
                  <input
                    type="number"
                    step="0.01"
                    min="3"
                    value={cfgDraft.goldThresholdUsd}
                    disabled={!isSuperAdmin}
                    onChange={(e) => setCfgDraft({ ...cfgDraft, goldThresholdUsd: e.target.value })}
                    className="w-full rounded-lg border border-[#24385E] bg-[#0B152C] px-3 py-2 font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Qualification Requirement Description</label>
                  <textarea
                    rows={3}
                    maxLength={600}
                    value={cfgDraft.goldRequirementNote}
                    disabled={!isSuperAdmin}
                    onChange={(e) => setCfgDraft({ ...cfgDraft, goldRequirementNote: e.target.value })}
                    className="w-full rounded-lg border border-[#24385E] bg-[#0B152C] px-3 py-2 text-slate-200"
                  />
                </div>
              </div>
            </div>

            <div className="grid sm:grid-cols-3 gap-4 pt-2">
              <div>
                <label className="block text-slate-400 mb-1">Currency Code</label>
                <input
                  type="text"
                  maxLength={10}
                  value={cfgDraft.qualificationCurrency}
                  disabled={!isSuperAdmin}
                  onChange={(e) => setCfgDraft({ ...cfgDraft, qualificationCurrency: e.target.value })}
                  className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Membership Validity (Days)</label>
                <input
                  type="number"
                  min={1}
                  value={cfgDraft.membershipValidityDays}
                  disabled={!isSuperAdmin}
                  onChange={(e) => setCfgDraft({ ...cfgDraft, membershipValidityDays: e.target.value })}
                  className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Grace Period (Days)</label>
                <input
                  type="number"
                  min={0}
                  value={cfgDraft.gracePeriodDays}
                  disabled={!isSuperAdmin}
                  onChange={(e) => setCfgDraft({ ...cfgDraft, gracePeriodDays: e.target.value })}
                  className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
                />
              </div>
            </div>

            {isSuperAdmin && (
              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 rounded-lg bg-amber-400 px-5 py-2.5 font-bold text-[#060D1F] hover:bg-amber-300 disabled:opacity-50 cursor-pointer"
                >
                  <Save className="h-4 w-4" />
                  {saving ? 'Saving...' : 'Save Membership Prices & Requirements'}
                </button>
              </div>
            )}
          </form>

          {/* Pending & Historical Membership Payment Approvals */}
          <div className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E3158] pb-3">
              <div>
                <h3 className="text-sm font-bold text-white">
                  Customer Membership Qualification Payment Approvals
                </h3>
                <p className="text-slate-400 mt-0.5">
                  Only Super Admin approval activates Bronze, Silver, or Gold membership tiers.
                </p>
              </div>
              <span className="font-mono text-amber-300 font-semibold">
                {pendingPaymentsCount} Pending · {formatCurrency(totalApprovedMembershipCents / 100)} Total Approved
              </span>
            </div>

            {membershipPayments.length === 0 ? (
              <p className="text-slate-400 py-6 text-center">
                No customer membership payment submissions yet.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead className="bg-[#0E1B36] text-slate-400">
                    <tr>
                      <th className="px-3 py-2.5">Customer</th>
                      <th className="px-3 py-2.5">Requested Level</th>
                      <th className="px-3 py-2.5">Payment Amount</th>
                      <th className="px-3 py-2.5">Method &amp; Ref</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="px-3 py-2.5 text-right">Super Admin Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1E3158]">
                    {membershipPayments.map((mp) => (
                      <tr key={mp.id}>
                        <td className="px-3 py-3">
                          <div className="font-semibold text-white">{mp.customerEmail}</div>
                          <div className="text-[10px] text-slate-500">{formatDateTime(mp.createdAt)}</div>
                        </td>
                        <td className="px-3 py-3 font-bold text-amber-300">{mp.requestedTier}</td>
                        <td className="px-3 py-3 font-mono font-bold text-white">
                          {formatCurrency(mp.amountCents / 100)}
                        </td>
                        <td className="px-3 py-3">
                          <div className="text-slate-200">{mp.paymentMethod.replace('_', ' ')}</div>
                          <div className="text-[11px] font-mono text-slate-400">{mp.paymentReference}</div>
                          {mp.customerNote && (
                            <div className="text-[11px] text-slate-400 italic">{mp.customerNote}</div>
                          )}
                        </td>
                        <td className="px-3 py-3">
                          <span
                            className={`font-semibold uppercase text-[11px] ${
                              mp.status === 'approved'
                                ? 'text-emerald-300'
                                : mp.status === 'rejected'
                                ? 'text-rose-300'
                                : 'text-amber-300'
                            }`}
                          >
                            {mp.status}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-right">
                          {mp.status === 'pending' && isSuperAdmin ? (
                            <div className="inline-flex gap-1.5">
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() => void handleReviewMembershipPayment(mp, 'approved')}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1.5 font-bold text-[#060D1F] hover:bg-emerald-400 cursor-pointer"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" /> Approve &amp; Activate
                              </button>
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() => void handleReviewMembershipPayment(mp, 'rejected')}
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 px-2.5 py-1.5 font-semibold text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                              >
                                <XCircle className="h-3.5 w-3.5" /> Reject
                              </button>
                            </div>
                          ) : (
                            <span className="text-slate-500 text-[11px]">
                              {mp.reviewedAt ? formatDateTime(mp.reviewedAt) : 'Processed'}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Member Directory & Manual Override Controls (Preserved) */}
          <div className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Users className="h-4 w-4 text-amber-400" />
                Active Members &amp; Super Admin Tier Overrides
              </h3>
              <div className="relative w-full sm:w-72">
                <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                  placeholder="Search customer email, name, tier..."
                  className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] pl-9 pr-3 py-2 text-xs text-white"
                />
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-[#0E1B36] text-slate-400">
                  <tr>
                    <th className="px-3 py-2.5">Customer</th>
                    <th className="px-3 py-2.5">Membership Tier</th>
                    <th className="px-3 py-2.5">Approved Payments</th>
                    <th className="px-3 py-2.5 text-right">Override</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E3158]">
                  {members
                    .filter((m) => {
                      const q = memberSearch.trim().toLowerCase();
                      return (
                        !q ||
                        m.customerEmail.toLowerCase().includes(q) ||
                        m.customerName.toLowerCase().includes(q) ||
                        m.currentTier.toLowerCase().includes(q)
                      );
                    })
                    .map((m) => (
                      <tr key={m.uid}>
                        <td className="px-3 py-2.5">
                          <div className="font-semibold text-white">{m.customerName}</div>
                          <div className="text-[11px] text-slate-400">{m.customerEmail}</div>
                        </td>
                        <td className="px-3 py-2.5">
                          <span className="font-bold text-amber-300 mr-2">{m.currentTier}</span>
                          <span className={`text-[11px] ${getTrustStatusTone(m.status)}`}>
                            ({formatTrustStatusLabel(m.status)})
                          </span>
                        </td>
                        <td className="px-3 py-2.5 font-mono text-white">
                          {formatCurrency(m.paidQualificationCents / 100)}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedMember(m);
                              setMemberReason('');
                            }}
                            className="rounded-lg bg-amber-400 px-3 py-1.5 text-[11px] font-bold text-[#060D1F] hover:bg-amber-300 cursor-pointer"
                          >
                            Manage Tier
                          </button>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          SECTION 2: BRONZE, SILVER & GOLD BENEFITS MANAGER (CREATE/EDIT/DELETE)
         ===================================================================== */}
      {!loading && subTab === 'benefits' && (
        <div className="space-y-4 text-xs">
          {isSuperAdmin && (
            <form
              onSubmit={handleCreateBenefit}
              className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-5 grid sm:grid-cols-2 lg:grid-cols-5 gap-3"
            >
              <select
                value={newBenefit.tier}
                onChange={(e) =>
                  setNewBenefit({ ...newBenefit, tier: e.target.value as 'BRONZE' | 'SILVER' | 'GOLD' })
                }
                className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
              >
                <option value="BRONZE">BRONZE</option>
                <option value="SILVER">SILVER</option>
                <option value="GOLD">GOLD</option>
              </select>
              <input
                required
                value={newBenefit.title}
                onChange={(e) => setNewBenefit({ ...newBenefit, title: e.target.value })}
                placeholder="Benefit title"
                className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
              />
              <select
                value={newBenefit.benefitType}
                onChange={(e) =>
                  setNewBenefit({ ...newBenefit, benefitType: e.target.value as BenefitRow['benefitType'] })
                }
                className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
              >
                <option value="custom">Custom Privilege</option>
                <option value="tx_fee_discount">TX Fee Discount (%)</option>
                <option value="service_fee_discount">Service Fee Discount (%)</option>
                <option value="priority_support">Priority Support</option>
                <option value="campaign_access">Campaign Access</option>
                <option value="vip_privilege">VIP Privilege</option>
              </select>
              <input
                type="number"
                min={0}
                max={100}
                value={newBenefit.valuePercent}
                onChange={(e) => setNewBenefit({ ...newBenefit, valuePercent: e.target.value })}
                placeholder="Discount %"
                className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
              />
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center justify-center gap-1 rounded-lg bg-amber-400 px-3 py-2 font-bold text-[#060D1F] hover:bg-amber-300 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" /> Add Benefit
              </button>
              <input
                required
                value={newBenefit.description}
                onChange={(e) => setNewBenefit({ ...newBenefit, description: e.target.value })}
                placeholder="Benefit description..."
                className="sm:col-span-2 lg:col-span-5 rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
              />
            </form>
          )}

          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
            {benefits.map((b) => {
              const isEditing = editingBenefitId === b.id && editBenefitDraft;
              return (
                <div
                  key={b.id}
                  className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-4 space-y-2.5"
                >
                  {isEditing ? (
                    <div className="space-y-2.5">
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={editBenefitDraft.tier}
                          onChange={(e) =>
                            setEditBenefitDraft({
                              ...editBenefitDraft,
                              tier: e.target.value as 'BRONZE' | 'SILVER' | 'GOLD',
                            })
                          }
                          className="rounded-lg border border-[#24385E] bg-[#060D1F] px-2.5 py-1.5 text-white"
                        >
                          <option value="BRONZE">BRONZE</option>
                          <option value="SILVER">SILVER</option>
                          <option value="GOLD">GOLD</option>
                        </select>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={editBenefitDraft.valuePercent}
                          onChange={(e) =>
                            setEditBenefitDraft({ ...editBenefitDraft, valuePercent: e.target.value })
                          }
                          className="rounded-lg border border-[#24385E] bg-[#060D1F] px-2.5 py-1.5 text-white"
                        />
                      </div>
                      <input
                        value={editBenefitDraft.title}
                        onChange={(e) =>
                          setEditBenefitDraft({ ...editBenefitDraft, title: e.target.value })
                        }
                        className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-2.5 py-1.5 text-white"
                      />
                      <textarea
                        rows={2}
                        value={editBenefitDraft.description}
                        onChange={(e) =>
                          setEditBenefitDraft({ ...editBenefitDraft, description: e.target.value })
                        }
                        className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-2.5 py-1.5 text-slate-200"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handleSaveBenefitEdit(b)}
                          className="rounded-lg bg-amber-400 px-3 py-1 font-bold text-[#060D1F] cursor-pointer"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingBenefitId(null);
                            setEditBenefitDraft(null);
                          }}
                          className="rounded-lg border border-[#24385E] px-3 py-1 text-slate-300 cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-amber-300">
                          {b.tier} {b.valuePercent > 0 ? `· ${b.valuePercent}%` : ''}
                        </span>
                        <span className={b.isEnabled ? 'text-emerald-300 font-semibold' : 'text-slate-500'}>
                          {b.isEnabled ? 'Active' : 'Disabled'}
                        </span>
                      </div>
                      <div className="text-sm font-bold text-white">{b.title}</div>
                      <div className="text-slate-400">{b.description}</div>
                      {isSuperAdmin && (
                        <div className="flex flex-wrap gap-2 pt-2">
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => {
                              setEditingBenefitId(b.id);
                              setEditBenefitDraft({
                                tier: b.tier,
                                title: b.title,
                                description: b.description,
                                benefitType: b.benefitType,
                                valuePercent: String(b.valuePercent),
                              });
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#24385E] px-2.5 py-1 text-slate-200 hover:bg-white/5 cursor-pointer"
                          >
                            <Edit3 className="h-3 w-3" /> Edit
                          </button>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={async () => {
                              setSaving(true);
                              setErr('');
                              setMsg('');
                              try {
                                await updateDoc(doc(db, 'trustPremiumBenefits', b.id), {
                                  isEnabled: !b.isEnabled,
                                });
                                setMsg(`Updated benefit "${b.title}".`);
                                await loadData();
                              } catch (e) {
                                setErr(e instanceof Error ? e.message : 'Unable to update benefit.');
                              } finally {
                                setSaving(false);
                              }
                            }}
                            className="rounded-lg border border-[#24385E] px-2.5 py-1 text-slate-200 hover:bg-white/5 cursor-pointer"
                          >
                            {b.isEnabled ? 'Disable' : 'Enable'}
                          </button>
                          {confirmDeleteKey === `ben:${b.id}` ? (
                            <>
                              <button
                                type="button"
                                disabled={saving}
                                onClick={async () => {
                                  setSaving(true);
                                  setErr('');
                                  setMsg('');
                                  try {
                                    await deleteDoc(doc(db, 'trustPremiumBenefits', b.id));
                                    setConfirmDeleteKey(null);
                                    setMsg(`Deleted benefit "${b.title}".`);
                                    await loadData();
                                  } catch (e) {
                                    setErr(e instanceof Error ? e.message : 'Unable to delete benefit.');
                                  } finally {
                                    setSaving(false);
                                  }
                                }}
                                className="rounded-lg bg-rose-600 px-2.5 py-1 font-bold text-white cursor-pointer"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteKey(null)}
                                className="rounded-lg border border-[#24385E] px-2 py-1 text-slate-300 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => setConfirmDeleteKey(`ben:${b.id}`)}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 px-2.5 py-1 text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" /> Delete
                            </button>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* =====================================================================
          SECTION 3: DAILY CHECK-IN CASH REWARDS (INDEPENDENT FROM MEMBERSHIP)
         ===================================================================== */}
      {!loading && subTab === 'checkin_rewards' && (
        <div className="space-y-6 text-xs">
          <form
            onSubmit={handleSaveCheckInRewards}
            className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-6 space-y-5"
          >
            <div className="border-b border-[#1E3158] pb-3">
              <h3 className="text-base font-bold text-white">
                Daily Check-In Cash Benefit Configuration
              </h3>
              <p className="text-slate-400 mt-0.5">
                Operates independently of Bronze, Silver, and Gold membership qualification. Set the cash benefit to any amount (including $0.00) or disable it entirely.
              </p>
            </div>

            <div className="flex flex-wrap gap-6">
              <label className="inline-flex items-center gap-2 text-slate-200 font-semibold">
                <input
                  type="checkbox"
                  checked={cfgDraft.checkinEnabled}
                  disabled={!isSuperAdmin}
                  onChange={(e) => setCfgDraft({ ...cfgDraft, checkinEnabled: e.target.checked })}
                />
                Enable Daily Check-In Feature
              </label>
              <label className="inline-flex items-center gap-2 text-emerald-300 font-semibold">
                <input
                  type="checkbox"
                  checked={cfgDraft.checkinCashRewardEnabled}
                  disabled={!isSuperAdmin}
                  onChange={(e) =>
                    setCfgDraft({ ...cfgDraft, checkinCashRewardEnabled: e.target.checked })
                  }
                />
                Enable Daily Cash Benefit Payout
              </label>
              <label className="inline-flex items-center gap-2 text-slate-200">
                <input
                  type="checkbox"
                  checked={cfgDraft.checkinStreakBonusEnabled}
                  disabled={!isSuperAdmin}
                  onChange={(e) =>
                    setCfgDraft({ ...cfgDraft, checkinStreakBonusEnabled: e.target.checked })
                  }
                />
                Enable Streak Milestone Cash Bonus
              </label>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-slate-400 mb-1">Daily Cash Benefit (USD — $0.00 allowed)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={cfgDraft.checkinCashRewardUsd}
                  disabled={!isSuperAdmin}
                  onChange={(e) => setCfgDraft({ ...cfgDraft, checkinCashRewardUsd: e.target.value })}
                  className="w-full rounded-lg border border-emerald-500/40 bg-[#060D1F] px-3 py-2 font-mono text-emerald-300 font-bold"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Streak Milestone Cash Bonus (USD)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={cfgDraft.checkinStreakBonusCashUsd}
                  disabled={!isSuperAdmin}
                  onChange={(e) =>
                    setCfgDraft({ ...cfgDraft, checkinStreakBonusCashUsd: e.target.value })
                  }
                  className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 font-mono text-white"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Streak Bonus Every (Days)</label>
                <input
                  type="number"
                  min={1}
                  value={cfgDraft.checkinStreakBonusEveryDays}
                  disabled={!isSuperAdmin}
                  onChange={(e) =>
                    setCfgDraft({ ...cfgDraft, checkinStreakBonusEveryDays: e.target.value })
                  }
                  className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Check-In Calendar Timezone</label>
                <input
                  type="text"
                  value={cfgDraft.checkinTimezone}
                  disabled={!isSuperAdmin}
                  onChange={(e) => setCfgDraft({ ...cfgDraft, checkinTimezone: e.target.value })}
                  className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
                />
              </div>
            </div>

            {isSuperAdmin && (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    setCfgDraft({
                      ...cfgDraft,
                      checkinCashRewardUsd: '0.00',
                      checkinStreakBonusCashUsd: '0.00',
                    })
                  }
                  className="rounded-lg border border-[#24385E] px-3.5 py-2 text-slate-300 hover:bg-white/5 cursor-pointer"
                >
                  Quick Set Cash Reward to $0.00
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-400 px-5 py-2.5 font-bold text-[#060D1F] hover:bg-emerald-300 disabled:opacity-50 cursor-pointer"
                >
                  <Save className="h-4 w-4" />
                  {saving ? 'Saving...' : 'Save Daily Check-In Cash Settings'}
                </button>
              </div>
            )}
          </form>

          {/* Daily Check-In Feed */}
          <div className="rounded-2xl border border-[#1E3158] bg-[#0B152C] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#1E3158] flex items-center justify-between">
              <h4 className="font-bold text-white">Daily Check-In Cash Reward Log ({checkIns.length})</h4>
              <span className="text-slate-400">Cash credits require Super Admin authorization in Tab 5</span>
            </div>
            <table className="w-full text-left">
              <thead className="bg-[#0E1B36] text-slate-400">
                <tr>
                  <th className="px-4 py-2.5">Customer</th>
                  <th className="px-4 py-2.5">Date</th>
                  <th className="px-4 py-2.5">Streak</th>
                  <th className="px-4 py-2.5">Cash Benefit</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Recorded</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E3158]">
                {checkIns.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                      No check-in entries yet.
                    </td>
                  </tr>
                ) : (
                  checkIns.slice(0, 50).map((c) => (
                    <tr key={c.id}>
                      <td className="px-4 py-2.5 text-white font-semibold">{c.customerEmail}</td>
                      <td className="px-4 py-2.5 font-mono text-slate-300">{c.checkinDate}</td>
                      <td className="px-4 py-2.5 font-bold text-amber-300">{c.streakCount}d</td>
                      <td className="px-4 py-2.5 font-mono text-emerald-300 font-semibold">
                        +{formatCurrency((c.cashRewardCents + c.bonusCashCents) / 100)}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={
                            c.creditStatus === 'credited'
                              ? 'text-emerald-300 font-semibold'
                              : c.creditStatus === 'pending_authorization'
                              ? 'text-amber-300 font-semibold'
                              : 'text-slate-400'
                          }
                        >
                          {c.creditStatus}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-slate-400">{formatDateTime(c.createdAt)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* =====================================================================
          SECTION 4: DAILY SHAKE PRIZES, ODDS, LIMITS & DAILY BUDGET
         ===================================================================== */}
      {!loading && subTab === 'daily_shake' && (
        <div className="space-y-6 text-xs">
          <form
            onSubmit={handleSaveDailyShake}
            className="rounded-2xl border border-amber-500/35 bg-[#0B152C] p-6 space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E3158] pb-3">
              <div>
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-amber-400" />
                  Daily Shake Cash Prize Configuration
                </h3>
                <p className="text-slate-400 mt-0.5">
                  Configure available cash prizes, winning probability weights, daily user participation limits, and the daily platform reward budget cap.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-amber-300 font-bold">
                <input
                  type="checkbox"
                  checked={shakeDraft.isEnabled}
                  disabled={!isSuperAdmin}
                  onChange={(e) => setShakeDraft({ ...shakeDraft, isEnabled: e.target.checked })}
                />
                Daily Shake Enabled
              </label>
            </div>

            <div className="grid sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-slate-400 mb-1">Daily Shakes Per Customer (1–20)</label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={shakeDraft.dailyParticipationLimitPerUser}
                  disabled={!isSuperAdmin}
                  onChange={(e) =>
                    setShakeDraft({ ...shakeDraft, dailyParticipationLimitPerUser: e.target.value })
                  }
                  className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 font-mono text-white"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Daily Platform Reward Budget Cap (USD)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={shakeDraft.dailyRewardBudgetUsd}
                  disabled={!isSuperAdmin}
                  onChange={(e) =>
                    setShakeDraft({ ...shakeDraft, dailyRewardBudgetUsd: e.target.value })
                  }
                  className="w-full rounded-lg border border-amber-500/40 bg-[#060D1F] px-3 py-2 font-mono text-amber-300 font-bold"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Reset Timezone</label>
                <input
                  type="text"
                  value={shakeDraft.timezone}
                  disabled={!isSuperAdmin}
                  onChange={(e) => setShakeDraft({ ...shakeDraft, timezone: e.target.value })}
                  className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
                />
              </div>
            </div>

            {/* Prize Pool Table */}
            <div className="space-y-3 pt-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="font-bold text-white">Prize Tiers &amp; Winning Probabilities</h4>
                  <p className="text-[11px] text-slate-400">
                    Expected average payout per shake:{' '}
                    <span className="font-mono text-emerald-300 font-semibold">
                      {formatCurrency(shakeStats.expectedCents / 100)}
                    </span>{' '}
                    · Total active weight: <span className="font-mono text-white">{shakeStats.totalWeight}</span>
                  </p>
                </div>
                {isSuperAdmin && shakeDraft.prizes.length < 20 && (
                  <button
                    type="button"
                    onClick={() =>
                      setShakeDraft({
                        ...shakeDraft,
                        prizes: [
                          ...shakeDraft.prizes,
                          {
                            id: `prize_${Date.now().toString(36)}`,
                            label: '$1.00 Bonus Cash Prize',
                            cashAmountCents: 100,
                            probabilityWeight: 10,
                            dailyWinCap: 0,
                            isEnabled: true,
                          },
                        ],
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-400/50 bg-amber-500/10 px-3 py-1.5 font-semibold text-amber-300 hover:bg-amber-500/20 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Prize Tier
                  </button>
                )}
              </div>

              <div className="space-y-2.5">
                {shakeDraft.prizes.map((prize, idx) => {
                  const pct =
                    prize.isEnabled && shakeStats.totalWeight > 0
                      ? ((prize.probabilityWeight / shakeStats.totalWeight) * 100).toFixed(1)
                      : '0.0';
                  return (
                    <div
                      key={prize.id}
                      className="rounded-xl border border-[#1E3158] bg-[#060D1F] p-3 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end"
                    >
                      <div className="sm:col-span-4">
                        <label className="block text-[10px] text-slate-400 mb-1">Prize Label</label>
                        <input
                          type="text"
                          value={prize.label}
                          disabled={!isSuperAdmin}
                          onChange={(e) => {
                            const next = [...shakeDraft.prizes];
                            next[idx] = { ...prize, label: e.target.value };
                            setShakeDraft({ ...shakeDraft, prizes: next });
                          }}
                          className="w-full rounded-lg border border-[#24385E] bg-[#0B152C] px-2.5 py-1.5 text-white"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[10px] text-slate-400 mb-1">Cash Amount ($)</label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={(prize.cashAmountCents / 100).toFixed(2)}
                          disabled={!isSuperAdmin}
                          onChange={(e) => {
                            const next = [...shakeDraft.prizes];
                            next[idx] = {
                              ...prize,
                              cashAmountCents: Math.max(0, dollarsToCents(Number(e.target.value || 0))),
                            };
                            setShakeDraft({ ...shakeDraft, prizes: next });
                          }}
                          className="w-full rounded-lg border border-[#24385E] bg-[#0B152C] px-2.5 py-1.5 font-mono text-emerald-300"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[10px] text-slate-400 mb-1">
                          Weight ({pct}%)
                        </label>
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          value={prize.probabilityWeight}
                          disabled={!isSuperAdmin}
                          onChange={(e) => {
                            const next = [...shakeDraft.prizes];
                            next[idx] = {
                              ...prize,
                              probabilityWeight: Math.max(0, Number(e.target.value || 0)),
                            };
                            setShakeDraft({ ...shakeDraft, prizes: next });
                          }}
                          className="w-full rounded-lg border border-[#24385E] bg-[#0B152C] px-2.5 py-1.5 font-mono text-amber-300"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[10px] text-slate-400 mb-1">Daily Cap (0=∞)</label>
                        <input
                          type="number"
                          min={0}
                          value={prize.dailyWinCap}
                          disabled={!isSuperAdmin}
                          onChange={(e) => {
                            const next = [...shakeDraft.prizes];
                            next[idx] = {
                              ...prize,
                              dailyWinCap: Math.max(0, Math.round(Number(e.target.value || 0))),
                            };
                            setShakeDraft({ ...shakeDraft, prizes: next });
                          }}
                          className="w-full rounded-lg border border-[#24385E] bg-[#0B152C] px-2.5 py-1.5 font-mono text-white"
                        />
                      </div>
                      <div className="sm:col-span-2 flex items-center justify-between gap-2 pb-1">
                        <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-200">
                          <input
                            type="checkbox"
                            checked={prize.isEnabled}
                            disabled={!isSuperAdmin}
                            onChange={(e) => {
                              const next = [...shakeDraft.prizes];
                              next[idx] = { ...prize, isEnabled: e.target.checked };
                              setShakeDraft({ ...shakeDraft, prizes: next });
                            }}
                          />
                          On
                        </label>
                        {isSuperAdmin && shakeDraft.prizes.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setShakeDraft({
                                ...shakeDraft,
                                prizes: shakeDraft.prizes.filter((_, i) => i !== idx),
                              })
                            }
                            className="rounded-lg border border-rose-500/35 p-1.5 text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                            title="Remove prize tier"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {isSuperAdmin && (
              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 rounded-lg bg-amber-400 px-5 py-2.5 font-bold text-[#060D1F] hover:bg-amber-300 disabled:opacity-50 cursor-pointer"
                >
                  <Save className="h-4 w-4" />
                  {saving ? 'Saving...' : 'Save Daily Shake Settings'}
                </button>
              </div>
            )}
          </form>

          {/* Daily Shake Participation Feed */}
          <div className="rounded-2xl border border-[#1E3158] bg-[#0B152C] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#1E3158]">
              <h4 className="font-bold text-white">Recent Daily Shake Draws ({shakeEntries.length})</h4>
            </div>
            <table className="w-full text-left">
              <thead className="bg-[#0E1B36] text-slate-400">
                <tr>
                  <th className="px-4 py-2.5">Customer</th>
                  <th className="px-4 py-2.5">Date &amp; Attempt</th>
                  <th className="px-4 py-2.5">Prize Won</th>
                  <th className="px-4 py-2.5">Cash Prize</th>
                  <th className="px-4 py-2.5">Credit Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E3158]">
                {shakeEntries.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                      No Daily Shake draws recorded yet.
                    </td>
                  </tr>
                ) : (
                  shakeEntries.slice(0, 50).map((s) => (
                    <tr key={s.id}>
                      <td className="px-4 py-2.5 font-semibold text-white">{s.customerEmail}</td>
                      <td className="px-4 py-2.5 font-mono text-slate-300">
                        {s.shakeDate} (#{s.attemptNumber})
                      </td>
                      <td className="px-4 py-2.5 text-slate-200">{s.prizeLabel}</td>
                      <td className="px-4 py-2.5 font-mono font-bold text-emerald-300">
                        {s.cashAmountCents > 0 ? `+${formatCurrency(s.cashAmountCents / 100)}` : '$0.00'}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={
                            s.creditStatus === 'credited'
                              ? 'text-emerald-300 font-semibold'
                              : s.creditStatus === 'pending_authorization'
                              ? 'text-amber-300 font-semibold'
                              : 'text-slate-400'
                          }
                        >
                          {s.creditStatus}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* =====================================================================
          SECTION 5: REWARD TRANSACTION HISTORY & CUSTOMER REWARD RECORDS
         ===================================================================== */}
      {!loading && subTab === 'reward_history' && (
        <div className="space-y-6 text-xs">
          {/* KPI Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl border border-amber-500/35 bg-[#0B152C] p-4">
              <div className="text-slate-400">Pending Cash Credit Authorizations</div>
              <div className="font-mono text-xl font-bold text-amber-300 mt-1">
                {formatCurrency(pendingCreditsTotalCents / 100)}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                {pendingCreditsList.length} reward{pendingCreditsList.length === 1 ? '' : 's'} awaiting Super Admin
              </div>
            </div>
            <div className="rounded-xl border border-emerald-500/35 bg-[#0B152C] p-4">
              <div className="text-slate-400">Total Cash Rewards Credited</div>
              <div className="font-mono text-xl font-bold text-emerald-300 mt-1">
                {formatCurrency(totalCreditedCashCents / 100)}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">Credited to customer cash balances</div>
            </div>
            <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-4">
              <div className="text-slate-400">Approved Membership Payments</div>
              <div className="font-mono text-xl font-bold text-white mt-1">
                {formatCurrency(totalApprovedMembershipCents / 100)}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                {membershipPayments.filter((p) => p.status === 'approved').length} approved upgrades
              </div>
            </div>
            <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-4">
              <div className="text-slate-400">Total Reward Activity</div>
              <div className="font-mono text-lg font-bold text-sky-300 mt-1">
                {tierRewardClaims.length} Tier · {checkIns.length} Check-Ins · {shakeEntries.length} Shakes
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">All historical records preserved</div>
            </div>
          </div>

          {/* Reward Transactions & Super Admin Financial Credit Authorization */}
          <div className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-white">
                  Reward Transaction Ledger &amp; Financial Credit Authorization
                </h3>
                <p className="text-slate-400 mt-0.5">
                  Audit and authorize Tier-Based Customer Rewards, Daily Check-In, and Daily Shake credits with full tier, amount, date, and transaction reference records.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <select
                  value={rewardSourceFilter}
                  onChange={(e) =>
                    setRewardSourceFilter(
                      e.target.value as 'all' | 'tier_reward' | 'daily_checkin' | 'daily_shake'
                    )
                  }
                  className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-1.5 text-white"
                >
                  <option value="all">All Sources</option>
                  <option value="tier_reward">Tier Customer Rewards</option>
                  <option value="daily_checkin">Daily Check-In</option>
                  <option value="daily_shake">Daily Shake</option>
                </select>
                <select
                  value={rewardStatusFilter}
                  onChange={(e) =>
                    setRewardStatusFilter(
                      e.target.value as 'all' | 'pending_authorization' | 'credited' | 'declined'
                    )
                  }
                  className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-1.5 text-white"
                >
                  <option value="all">All Statuses</option>
                  <option value="pending_authorization">Pending Authorization</option>
                  <option value="credited">Credited</option>
                  <option value="declined">Declined</option>
                </select>
                <input
                  type="text"
                  value={rewardSearch}
                  onChange={(e) => setRewardSearch(e.target.value)}
                  placeholder="Filter email, tier, ref..."
                  className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-1.5 text-white"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-[#0E1B36] text-slate-400">
                  <tr>
                    <th className="px-3 py-2.5">Customer &amp; Date</th>
                    <th className="px-3 py-2.5">Source / Tier</th>
                    <th className="px-3 py-2.5">Reference &amp; Description</th>
                    <th className="px-3 py-2.5">Reward Amount</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5 text-right">Authorization</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E3158]">
                  {rewardTransactions
                    .filter((t) => {
                      if (rewardSourceFilter !== 'all' && t.source !== rewardSourceFilter) return false;
                      if (rewardStatusFilter !== 'all' && t.creditStatus !== rewardStatusFilter) return false;
                      const q = rewardSearch.trim().toLowerCase();
                      if (
                        q &&
                        !(t.customerEmail || '').toLowerCase().includes(q) &&
                        !t.description.toLowerCase().includes(q) &&
                        !(t.customerTier || '').toLowerCase().includes(q) &&
                        !(t.transactionReference || '').toLowerCase().includes(q)
                      ) {
                        return false;
                      }
                      return true;
                    })
                    .slice(0, 80)
                    .map((txRow) => {
                      const canAuthorize =
                        txRow.creditStatus === 'pending_authorization' &&
                        (txRow.cashAmountCents > 0 ||
                          (txRow.rewardType === 'points_xp' && Number(txRow.rewardValue || 0) > 0)) &&
                        isSuperAdmin;
                      return (
                        <tr key={txRow.id}>
                          <td className="px-3 py-2.5">
                            <div className="font-semibold text-white">{txRow.customerEmail || txRow.userId}</div>
                            <div className="text-[10px] text-slate-500">{formatDateTime(txRow.createdAt)}</div>
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="font-mono text-[11px] text-amber-300">
                              {txRow.source === 'daily_shake'
                                ? 'DAILY SHAKE'
                                : txRow.source === 'tier_reward'
                                ? 'TIER REWARD'
                                : 'DAILY CHECK-IN'}
                            </div>
                            {txRow.customerTier && (
                              <div className="text-[10px] font-bold text-sky-300 mt-0.5">
                                {txRow.customerTier} TIER
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-slate-200 max-w-xs">
                            {txRow.transactionReference && (
                              <div className="font-mono text-[10px] text-slate-400">
                                Ref: {txRow.transactionReference}
                              </div>
                            )}
                            <div>{txRow.description}</div>
                          </td>
                          <td className="px-3 py-2.5 font-mono font-bold text-emerald-300">
                            {txRow.rewardType === 'points_xp' && txRow.cashAmountCents === 0
                              ? `+${Number(txRow.rewardValue || 0).toLocaleString()} XP`
                              : txRow.cashAmountCents > 0
                              ? `+${formatCurrency(txRow.cashAmountCents / 100)}`
                              : '$0.00'}
                          </td>
                          <td className="px-3 py-2.5">
                            <span
                              className={`font-semibold ${
                                txRow.creditStatus === 'credited'
                                  ? 'text-emerald-300'
                                  : txRow.creditStatus === 'pending_authorization'
                                  ? 'text-amber-300'
                                  : txRow.creditStatus === 'declined'
                                  ? 'text-rose-300'
                                  : 'text-slate-400'
                              }`}
                            >
                              {txRow.creditStatus}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            {canAuthorize ? (
                              <div className="inline-flex gap-1.5">
                                <button
                                  type="button"
                                  disabled={saving}
                                  onClick={() => void handleAuthorizeRewardCredit(txRow, 'credited')}
                                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1.5 font-bold text-[#060D1F] hover:bg-emerald-400 cursor-pointer"
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5" /> Authorize Credit
                                </button>
                                <button
                                  type="button"
                                  disabled={saving}
                                  onClick={() => void handleAuthorizeRewardCredit(txRow, 'declined')}
                                  className="rounded-lg border border-rose-500/40 px-2.5 py-1.5 text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                                >
                                  Decline
                                </button>
                              </div>
                            ) : (
                              <span className="text-[11px] text-slate-500">
                                {txRow.creditedAt ? formatDateTime(txRow.creditedAt) : '—'}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Per-Customer Reward Records Summary */}
          <div className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-3">
            <h3 className="text-sm font-bold text-white">Customer Reward Records Summary</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-[#0E1B36] text-slate-400">
                  <tr>
                    <th className="px-3 py-2.5">Customer</th>
                    <th className="px-3 py-2.5">Effective Tier</th>
                    <th className="px-3 py-2.5">Tier Rewards (Credited / Pending)</th>
                    <th className="px-3 py-2.5">Check-In Cash (Credited / Pending)</th>
                    <th className="px-3 py-2.5">Daily Shake Cash (Credited / Pending)</th>
                    <th className="px-3 py-2.5">Preserved XP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E3158]">
                  {members.map((m) => (
                    <tr key={m.uid}>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-white">{m.customerName}</div>
                        <div className="text-[11px] text-slate-400">{m.customerEmail}</div>
                      </td>
                      <td className="px-3 py-2.5 font-bold text-amber-300">{m.effectiveRewardTier}</td>
                      <td className="px-3 py-2.5 font-mono">
                        <span className="text-emerald-300">{formatCurrency(m.tierCashCreditedCents / 100)}</span>
                        {' / '}
                        <span className="text-amber-300">{formatCurrency(m.tierCashPendingCents / 100)}</span>
                        <span className="text-slate-500 ml-1">({m.totalTierClaims}×)</span>
                      </td>
                      <td className="px-3 py-2.5 font-mono">
                        <span className="text-emerald-300">{formatCurrency(m.checkInCashCreditedCents / 100)}</span>
                        {' / '}
                        <span className="text-amber-300">{formatCurrency(m.checkInCashPendingCents / 100)}</span>
                        <span className="text-slate-500 ml-1">({m.totalCheckins}d)</span>
                      </td>
                      <td className="px-3 py-2.5 font-mono">
                        <span className="text-emerald-300">{formatCurrency(m.shakeCashCreditedCents / 100)}</span>
                        {' / '}
                        <span className="text-amber-300">{formatCurrency(m.shakeCashPendingCents / 100)}</span>
                        <span className="text-slate-500 ml-1">({m.totalShakes}×)</span>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-sky-300">
                        {m.xpBalance.toLocaleString()} XP
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Governance Audit Log */}
          <div className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-2.5">
            <h3 className="text-sm font-bold text-white">Immutable Governance Audit Log</h3>
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {auditLogs.slice(0, 40).map((a) => (
                <div key={a.id} className="rounded-lg border border-[#1E3158] bg-[#060D1F] p-2.5 flex justify-between gap-3">
                  <div>
                    <span className="font-mono font-bold text-amber-300">{a.action}</span>
                    <p className="text-slate-300 mt-0.5">{a.reason}</p>
                  </div>
                  <span className="text-[11px] text-slate-500 shrink-0">{formatDateTime(a.createdAt)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* MEMBER TIER OVERRIDE MODAL */}
      {selectedMember && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-[#24385E] bg-[#0B152C] p-6 space-y-4 text-xs">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm font-bold text-white">{selectedMember.customerName}</div>
                <div className="text-slate-400">{selectedMember.customerEmail}</div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedMember(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div>
              <label className="block text-slate-400 mb-1">Audit Reason (Required)</label>
              <input
                type="text"
                value={memberReason}
                onChange={(e) => setMemberReason(e.target.value)}
                placeholder="Reason for Super Admin tier grant, clear, or suspension..."
                className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
              />
            </div>

            <div className="rounded-xl border border-[#1E3158] bg-[#060D1F] p-3.5 space-y-2.5">
              <div className="font-bold text-amber-300">Super Admin Tier Override</div>
              <div className="flex gap-2">
                <select
                  value={overrideTier}
                  onChange={(e) => setOverrideTier(e.target.value as 'BRONZE' | 'SILVER' | 'GOLD')}
                  className="flex-1 rounded-lg border border-[#24385E] bg-[#0B152C] px-3 py-2 text-white"
                >
                  <option value="BRONZE">BRONZE</option>
                  <option value="SILVER">SILVER</option>
                  <option value="GOLD">GOLD</option>
                </select>
                <button
                  type="button"
                  disabled={saving || !isSuperAdmin}
                  onClick={() => void handleMemberTierAction('manual_grant')}
                  className="rounded-lg bg-amber-400 px-3 py-2 font-bold text-[#060D1F] cursor-pointer"
                >
                  Grant Tier
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={saving || !isSuperAdmin}
                  onClick={() => void handleMemberTierAction('clear_override')}
                  className="rounded-lg border border-[#24385E] px-2.5 py-1.5 text-slate-200 cursor-pointer"
                >
                  Clear Override
                </button>
                <button
                  type="button"
                  disabled={saving || !isSuperAdmin}
                  onClick={() =>
                    void handleMemberTierAction(
                      selectedMember.status === 'suspended' ? 'restore' : 'suspend'
                    )
                  }
                  className="rounded-lg border border-rose-400/40 px-2.5 py-1.5 text-rose-300 cursor-pointer"
                >
                  {selectedMember.status === 'suspended' ? 'Restore Membership' : 'Suspend Membership'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
