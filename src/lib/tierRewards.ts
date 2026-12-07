import type {
  CustomerRewardFrequency,
  CustomerRewardTier,
  CustomerRewardType,
  CustomerRewardsConfigClient,
  TrustStatus,
  TrustTier,
} from '../types';

export const CUSTOMER_REWARD_TIERS: readonly CustomerRewardTier[] = [
  'REGULAR',
  'BRONZE',
  'SILVER',
  'GOLD',
] as const;

export const CUSTOMER_REWARD_TYPES: readonly CustomerRewardType[] = [
  'fixed_cash',
  'percentage_bonus',
  'points_xp',
] as const;

export const CUSTOMER_REWARD_FREQUENCIES: readonly CustomerRewardFrequency[] = [
  'daily',
  'weekly',
  'monthly',
  'per_qualifying_event',
] as const;

export const DEFAULT_CUSTOMER_REWARDS_CONFIG: CustomerRewardsConfigClient = {
  id: 'default',
  isEnabled: true,
  rewardType: 'fixed_cash',
  rewardFrequency: 'daily',
  currency: 'USD',
  timezone: 'UTC',
  // Strictly ascending hierarchy: Regular ($1.00) < Bronze ($2.50) < Silver ($5.00) < Gold ($10.00)
  regularRewardValue: 100,
  bronzeRewardValue: 250,
  silverRewardValue: 500,
  goldRewardValue: 1000,
  regularLabel: 'Regular Customer Reward',
  bronzeLabel: 'Bronze Customer Reward',
  silverLabel: 'Silver Customer Reward',
  goldLabel: 'Gold Customer Reward',
  updatedBy: 'system',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

export interface TierRewardHierarchyValidationResult {
  valid: boolean;
  error?: string;
}

export function getMaxRewardValueForType(rewardType: CustomerRewardType): number {
  switch (rewardType) {
    case 'percentage_bonus':
      return 10000; // 100.00% in basis points
    case 'points_xp':
      return 1000000; // 1,000,000 XP
    case 'fixed_cash':
    default:
      return 10000000; // $100,000.00 in cents
  }
}

/**
 * Enforces the mandatory ORBITINVEST customer reward hierarchy:
 *   0 <= Regular < Bronze < Silver < Gold
 */
export function validateTierRewardsHierarchy(config: {
  rewardType: CustomerRewardType;
  rewardFrequency: CustomerRewardFrequency;
  regularRewardValue: number;
  bronzeRewardValue: number;
  silverRewardValue: number;
  goldRewardValue: number;
}): TierRewardHierarchyValidationResult {
  if (!CUSTOMER_REWARD_TYPES.includes(config.rewardType)) {
    return { valid: false, error: 'Unsupported reward type selected.' };
  }
  if (!CUSTOMER_REWARD_FREQUENCIES.includes(config.rewardFrequency)) {
    return { valid: false, error: 'Unsupported reward frequency selected.' };
  }

  const values = [
    { key: 'Regular', value: config.regularRewardValue },
    { key: 'Bronze', value: config.bronzeRewardValue },
    { key: 'Silver', value: config.silverRewardValue },
    { key: 'Gold', value: config.goldRewardValue },
  ];

  const maxAllowed = getMaxRewardValueForType(config.rewardType);

  for (const item of values) {
    if (!Number.isFinite(item.value) || !Number.isInteger(item.value)) {
      return { valid: false, error: `${item.key} reward value must be a valid whole unit.` };
    }
    if (item.value < 0) {
      return { valid: false, error: `${item.key} reward cannot be negative.` };
    }
    if (item.value > maxAllowed) {
      return { valid: false, error: `${item.key} reward exceeds the allowed safety ceiling.` };
    }
  }

  if (!(config.regularRewardValue < config.bronzeRewardValue)) {
    return {
      valid: false,
      error: 'Bronze customer reward must be strictly higher than Regular customer reward (Regular < Bronze < Silver < Gold).',
    };
  }
  if (!(config.bronzeRewardValue < config.silverRewardValue)) {
    return {
      valid: false,
      error: 'Silver customer reward must be strictly higher than Bronze customer reward (Regular < Bronze < Silver < Gold).',
    };
  }
  if (!(config.silverRewardValue < config.goldRewardValue)) {
    return {
      valid: false,
      error: 'Gold customer reward must be strictly higher than Silver customer reward (Regular < Bronze < Silver < Gold).',
    };
  }

  return { valid: true };
}

export function normalizeCustomerRewardsConfig(
  raw: Record<string, unknown> | null | undefined,
): CustomerRewardsConfigClient {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_CUSTOMER_REWARDS_CONFIG };
  }

  const rewardType = CUSTOMER_REWARD_TYPES.includes(raw.rewardType as CustomerRewardType)
    ? (raw.rewardType as CustomerRewardType)
    : DEFAULT_CUSTOMER_REWARDS_CONFIG.rewardType;

  const rewardFrequency = CUSTOMER_REWARD_FREQUENCIES.includes(
    raw.rewardFrequency as CustomerRewardFrequency,
  )
    ? (raw.rewardFrequency as CustomerRewardFrequency)
    : DEFAULT_CUSTOMER_REWARDS_CONFIG.rewardFrequency;

  const toInt = (val: unknown, fallback: number): number => {
    const n = Number(val);
    return Number.isFinite(n) && n >= 0 ? Math.round(n) : fallback;
  };

  const regularRewardValue = toInt(
    raw.regularRewardValue,
    DEFAULT_CUSTOMER_REWARDS_CONFIG.regularRewardValue,
  );
  const bronzeRewardValue = toInt(
    raw.bronzeRewardValue,
    DEFAULT_CUSTOMER_REWARDS_CONFIG.bronzeRewardValue,
  );
  const silverRewardValue = toInt(
    raw.silverRewardValue,
    DEFAULT_CUSTOMER_REWARDS_CONFIG.silverRewardValue,
  );
  const goldRewardValue = toInt(
    raw.goldRewardValue,
    DEFAULT_CUSTOMER_REWARDS_CONFIG.goldRewardValue,
  );

  const parsed: CustomerRewardsConfigClient = {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : 'default',
    isEnabled: raw.isEnabled !== undefined ? Boolean(raw.isEnabled) : true,
    rewardType,
    rewardFrequency,
    currency: typeof raw.currency === 'string' && raw.currency.trim() ? raw.currency.trim() : 'USD',
    timezone: typeof raw.timezone === 'string' && raw.timezone.trim() ? raw.timezone.trim() : 'UTC',
    regularRewardValue,
    bronzeRewardValue,
    silverRewardValue,
    goldRewardValue,
    regularLabel:
      typeof raw.regularLabel === 'string' && raw.regularLabel.trim()
        ? raw.regularLabel.trim()
        : DEFAULT_CUSTOMER_REWARDS_CONFIG.regularLabel,
    bronzeLabel:
      typeof raw.bronzeLabel === 'string' && raw.bronzeLabel.trim()
        ? raw.bronzeLabel.trim()
        : DEFAULT_CUSTOMER_REWARDS_CONFIG.bronzeLabel,
    silverLabel:
      typeof raw.silverLabel === 'string' && raw.silverLabel.trim()
        ? raw.silverLabel.trim()
        : DEFAULT_CUSTOMER_REWARDS_CONFIG.silverLabel,
    goldLabel:
      typeof raw.goldLabel === 'string' && raw.goldLabel.trim()
        ? raw.goldLabel.trim()
        : DEFAULT_CUSTOMER_REWARDS_CONFIG.goldLabel,
    updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : 'system',
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
  };

  return parsed;
}

export interface MembershipTierInput {
  currentTier?: TrustTier | string | null;
  current_tier?: TrustTier | string | null;
  status?: TrustStatus | string | null;
  isManualOverride?: boolean | number | null;
  is_manual_override?: boolean | number | null;
  manualOverrideTier?: TrustTier | string | null;
  manual_override_tier?: TrustTier | string | null;
}

/**
 * Resolves the authoritative CustomerRewardTier ('REGULAR' | 'BRONZE' | 'SILVER' | 'GOLD')
 * from a customer's Firestore trustPremiumMemberships document.
 * Any suspended, expired, not_qualified, missing, or 'NONE' membership maps cleanly to 'REGULAR'.
 */
export function resolveEffectiveCustomerRewardTier(
  membership: MembershipTierInput | null | undefined,
): CustomerRewardTier {
  if (!membership) return 'REGULAR';

  const status = String(membership.status || 'not_qualified').trim();
  if (status === 'suspended' || status === 'expired' || status === 'not_qualified') {
    return 'REGULAR';
  }

  const isManual = Boolean(membership.isManualOverride || membership.is_manual_override);
  const manualTier = String(
    membership.manualOverrideTier || membership.manual_override_tier || '',
  ).toUpperCase();

  if (isManual && (manualTier === 'BRONZE' || manualTier === 'SILVER' || manualTier === 'GOLD')) {
    return manualTier;
  }

  const rawTier = String(membership.currentTier || membership.current_tier || 'NONE').toUpperCase();
  if (
    (status === 'active' || status === 'grace_period' || status === 'manual_override') &&
    (rawTier === 'BRONZE' || rawTier === 'SILVER' || rawTier === 'GOLD')
  ) {
    return rawTier;
  }

  return 'REGULAR';
}

export function getConfiguredValueForTier(
  config: CustomerRewardsConfigClient,
  tier: CustomerRewardTier,
): number {
  switch (tier) {
    case 'GOLD':
      return config.goldRewardValue;
    case 'SILVER':
      return config.silverRewardValue;
    case 'BRONZE':
      return config.bronzeRewardValue;
    case 'REGULAR':
    default:
      return config.regularRewardValue;
  }
}

export function getConfiguredLabelForTier(
  config: CustomerRewardsConfigClient,
  tier: CustomerRewardTier,
): string {
  switch (tier) {
    case 'GOLD':
      return config.goldLabel || 'Gold Customer Reward';
    case 'SILVER':
      return config.silverLabel || 'Silver Customer Reward';
    case 'BRONZE':
      return config.bronzeLabel || 'Bronze Customer Reward';
    case 'REGULAR':
    default:
      return config.regularLabel || 'Regular Customer Reward';
  }
}

export interface ComputedTierReward {
  tier: CustomerRewardTier;
  rewardType: CustomerRewardType;
  rewardFrequency: CustomerRewardFrequency;
  configuredValue: number;
  cashAmountCents: number;
  xpAwarded: number;
  label: string;
}

/**
 * Computes the exact reward payout from the saved Firestore CustomerRewardsConfig
 * and the customer's resolved tier.
 */
export function computeTierRewardForCustomer(params: {
  tier: CustomerRewardTier;
  config: CustomerRewardsConfigClient;
  qualifyingBaseCents?: number;
}): ComputedTierReward {
  const { tier, config } = params;
  const configuredValue = getConfiguredValueForTier(config, tier);
  const label = getConfiguredLabelForTier(config, tier);

  if (config.rewardType === 'fixed_cash') {
    return {
      tier,
      rewardType: config.rewardType,
      rewardFrequency: config.rewardFrequency,
      configuredValue,
      cashAmountCents: configuredValue,
      xpAwarded: 0,
      label,
    };
  }

  if (config.rewardType === 'percentage_bonus') {
    const baseCents = Math.max(0, Math.round(Number(params.qualifyingBaseCents || 0)));
    // configuredValue is in basis points (100 = 1.00%)
    const cashAmountCents = Math.round((baseCents * configuredValue) / 10000);
    return {
      tier,
      rewardType: config.rewardType,
      rewardFrequency: config.rewardFrequency,
      configuredValue,
      cashAmountCents,
      xpAwarded: 0,
      label,
    };
  }

  // points_xp
  return {
    tier,
    rewardType: config.rewardType,
    rewardFrequency: config.rewardFrequency,
    configuredValue,
    cashAmountCents: 0,
    xpAwarded: configuredValue,
    label,
  };
}

function getDatePartsInTimezone(date: Date, timezone: string): {
  year: number;
  month: number;
  day: number;
} {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone || 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const parts = formatter.formatToParts(date);
    const year = Number(parts.find((p) => p.type === 'year')?.value || date.getUTCFullYear());
    const month = Number(parts.find((p) => p.type === 'month')?.value || date.getUTCMonth() + 1);
    const day = Number(parts.find((p) => p.type === 'day')?.value || date.getUTCDate());
    return { year, month, day };
  } catch {
    return {
      year: date.getUTCFullYear(),
      month: date.getUTCMonth() + 1,
      day: date.getUTCDate(),
    };
  }
}

function computeIsoWeekKey(year: number, month: number, day: number): string {
  const utc = new Date(Date.UTC(year, month - 1, day));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function sanitizeQualifyingEventRef(rawRef: string | undefined | null): string {
  const cleaned = String(rawRef || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 48);
  return cleaned;
}

/**
 * Generates a deterministic period key for idempotency / duplicate reward prevention.
 */
export function computeRewardPeriodKey(
  frequency: CustomerRewardFrequency,
  date: Date = new Date(),
  timezone: string = 'UTC',
  qualifyingEventRef?: string | null,
): string {
  const { year, month, day } = getDatePartsInTimezone(date, timezone);
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');

  switch (frequency) {
    case 'daily':
      return `${year}-${mm}-${dd}`;
    case 'weekly':
      return computeIsoWeekKey(year, month, day);
    case 'monthly':
      return `${year}-${mm}`;
    case 'per_qualifying_event': {
      const sanitized = sanitizeQualifyingEventRef(qualifyingEventRef);
      if (sanitized) return `evt_${sanitized}`;
      return `evt_${year}-${mm}-${dd}`;
    }
    default:
      return `${year}-${mm}-${dd}`;
  }
}

/**
 * Deterministic Firestore document ID for tierRewardClaims/{claimId} to guarantee
 * mathematical duplicate payout prevention per user + frequency + period/event.
 */
export function buildTierRewardClaimId(
  uid: string,
  frequency: CustomerRewardFrequency,
  periodKey: string,
): string {
  return `${uid}_${frequency}_${periodKey}`;
}

export function buildTierRewardTransactionRef(
  tier: CustomerRewardTier,
  periodKey: string,
  uid: string,
): string {
  const safeUid = uid.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8).toUpperCase() || 'USR';
  const safePeriod = periodKey.replace(/[^a-zA-Z0-9_-]/g, '').toUpperCase().slice(0, 24);
  return `TRW-${tier}-${safePeriod}-${safeUid}`;
}

export function formatTierRewardValue(
  value: number,
  rewardType: CustomerRewardType,
  currency: string = 'USD',
): string {
  const safe = Number.isFinite(value) ? value : 0;
  if (rewardType === 'percentage_bonus') {
    return `${(safe / 100).toFixed(2)}%`;
  }
  if (rewardType === 'points_xp') {
    return `${Math.round(safe).toLocaleString()} XP`;
  }
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: currency || 'USD',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(safe / 100);
  } catch {
    return `$${(safe / 100).toFixed(2)}`;
  }
}

export function formatRewardFrequencyLabel(frequency: CustomerRewardFrequency): string {
  switch (frequency) {
    case 'daily':
      return 'Daily';
    case 'weekly':
      return 'Weekly';
    case 'monthly':
      return 'Monthly';
    case 'per_qualifying_event':
      return 'Per Qualifying Event';
    default:
      return 'Daily';
  }
}

export function formatRewardTypeLabel(rewardType: CustomerRewardType): string {
  switch (rewardType) {
    case 'fixed_cash':
      return 'Fixed Cash (USD)';
    case 'percentage_bonus':
      return 'Percentage Bonus (%)';
    case 'points_xp':
      return 'ORBIT XP Points';
    default:
      return 'Fixed Cash (USD)';
  }
}
