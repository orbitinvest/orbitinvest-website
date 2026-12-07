import crypto from 'node:crypto';
import {
  fetchFirestoreDocumentRest,
  fetchFirestoreDocumentRestDetailed,
  FIREBASE_PROJECT_ID,
  FIRESTORE_DATABASE_ID,
  verifyVerifiedCustomerIdToken,
} from './firebaseAuthVerify';
import {
  formatCalendarDateInTz,
  shiftCalendarDate,
} from '../src/lib/orbitMath';
import {
  buildTierRewardClaimId,
  buildTierRewardTransactionRef,
  computeRewardPeriodKey,
  computeTierRewardForCustomer,
  formatRewardFrequencyLabel,
  formatTierRewardValue,
  normalizeCustomerRewardsConfig,
  resolveEffectiveCustomerRewardTier,
  validateTierRewardsHierarchy,
} from '../src/lib/tierRewards';
import { buildServerNotificationCommitWrite } from './notificationService';
import type {
  CustomerRewardFrequency,
  CustomerRewardTier,
  CustomerRewardType,
  DailyShakeConfigClient,
  DailyShakePrizeConfig,
} from '../src/types';

const EPHEMERAL_REWARD_HMAC_KEY = crypto.randomBytes(32).toString('hex');

function getRewardSigningSecret(): string {
  const envKey = (process.env.REWARD_SIGNING_SECRET || process.env.SESSION_SECRET || '').trim();
  return envKey || EPHEMERAL_REWARD_HMAC_KEY;
}

export function signRewardReceipt(payload: string): string {
  return crypto
    .createHmac('sha256', getRewardSigningSecret())
    .update(payload)
    .digest('hex');
}

export const DEFAULT_DAILY_SHAKE_PRIZES: DailyShakePrizeConfig[] = [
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

export const DEFAULT_DAILY_SHAKE_CONFIG: DailyShakeConfigClient = {
  isEnabled: true,
  dailyParticipationLimitPerUser: 1,
  dailyRewardBudgetCents: 25000, // $250.00/day default platform cap
  timezone: 'UTC',
  prizes: DEFAULT_DAILY_SHAKE_PRIZES,
  updatedAt: new Date(0).toISOString(),
};

// Track daily platform-wide awarded cents and per-prize wins in server memory (keyed by YYYY-MM-DD)
const dailyShakeBudgetLedger = new Map<
  string,
  { awardedCents: number; prizeWins: Record<string, number> }
>();

function getDailyBudgetBucket(dateKey: string): {
  awardedCents: number;
  prizeWins: Record<string, number>;
} {
  if (dailyShakeBudgetLedger.size > 14) {
    for (const key of dailyShakeBudgetLedger.keys()) {
      if (key !== dateKey) dailyShakeBudgetLedger.delete(key);
    }
  }
  let bucket = dailyShakeBudgetLedger.get(dateKey);
  if (!bucket) {
    bucket = { awardedCents: 0, prizeWins: {} };
    dailyShakeBudgetLedger.set(dateKey, bucket);
  }
  return bucket;
}

export function normalizeDailyShakeConfig(raw: Record<string, unknown> | null): DailyShakeConfigClient {
  if (!raw) return DEFAULT_DAILY_SHAKE_CONFIG;
  const rawPrizes = Array.isArray(raw.prizes) ? raw.prizes : [];
  const prizes: DailyShakePrizeConfig[] = rawPrizes
    .map((p, idx) => {
      const obj = (p && typeof p === 'object' ? p : {}) as Record<string, unknown>;
      return {
        id: String(obj.id || `prize_${idx + 1}`).slice(0, 64),
        label: String(obj.label || `Prize ${idx + 1}`).slice(0, 160),
        cashAmountCents: Math.max(0, Math.round(Number(obj.cashAmountCents ?? 0))),
        probabilityWeight: Math.max(0, Number(obj.probabilityWeight ?? 0)),
        dailyWinCap: Math.max(0, Math.round(Number(obj.dailyWinCap ?? 0))),
        isEnabled: obj.isEnabled !== false,
      };
    })
    .slice(0, 20);

  return {
    isEnabled: raw.isEnabled !== false,
    dailyParticipationLimitPerUser: Math.min(
      20,
      Math.max(1, Math.round(Number(raw.dailyParticipationLimitPerUser ?? 1)))
    ),
    dailyRewardBudgetCents: Math.max(0, Math.round(Number(raw.dailyRewardBudgetCents ?? 25000))),
    timezone: String(raw.timezone || 'UTC').slice(0, 64),
    prizes: prizes.length > 0 ? prizes : DEFAULT_DAILY_SHAKE_PRIZES,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
  };
}

/**
 * Cryptographically fair weighted selection respecting prize enabled flags,
 * per-prize daily win caps, and remaining platform daily reward budget.
 */
export function selectDailyShakePrize(params: {
  prizes: DailyShakePrizeConfig[];
  remainingBudgetCents: number;
  prizeWinsToday?: Record<string, number>;
  randomIntFn?: (maxExclusive: number) => number;
}): DailyShakePrizeConfig {
  const { prizes, remainingBudgetCents, prizeWinsToday = {} } = params;
  const rng = params.randomIntFn ?? ((max: number) => crypto.randomInt(0, max));

  const eligible = prizes.filter((p) => {
    if (!p.isEnabled) return false;
    if (p.probabilityWeight <= 0) return false;
    if (p.cashAmountCents > remainingBudgetCents) return false;
    if (p.dailyWinCap > 0 && (prizeWinsToday[p.id] || 0) >= p.dailyWinCap) return false;
    return true;
  });

  if (eligible.length === 0) {
    return {
      id: 'shake_budget_exhausted',
      label: 'No Cash Prize (Daily Budget Reached)',
      cashAmountCents: 0,
      probabilityWeight: 100,
      dailyWinCap: 0,
      isEnabled: true,
    };
  }

  // Scale weights to integer basis points so fractional weights work cleanly with crypto.randomInt
  const scaled = eligible.map((p) => ({
    prize: p,
    weightInt: Math.max(1, Math.round(p.probabilityWeight * 100)),
  }));
  const totalWeight = scaled.reduce((s, item) => s + item.weightInt, 0);
  const roll = rng(totalWeight);

  let cursor = 0;
  for (const item of scaled) {
    cursor += item.weightInt;
    if (roll < cursor) {
      return item.prize;
    }
  }
  return scaled[scaled.length - 1].prize;
}

type FirestoreValue =
  | { stringValue: string }
  | { integerValue: string }
  | { booleanValue: boolean }
  | { nullValue: null };

function fsStr(v: string): FirestoreValue {
  return { stringValue: v };
}
function fsInt(v: number): FirestoreValue {
  return { integerValue: String(Math.round(v)) };
}

async function commitFirestoreWritesRest(
  idToken: string,
  writes: Array<Record<string, unknown>>
): Promise<void> {
  const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/${FIRESTORE_DATABASE_ID}/documents:commit`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ writes }),
  });

  if (!res.ok) {
    let errText = `Firestore commit failed (HTTP ${res.status}).`;
    try {
      const json = (await res.json()) as { error?: { message?: string } };
      if (json?.error?.message) errText = json.error.message;
    } catch {
      // ignore
    }
    const err = new Error(errText);
    (err as { statusCode?: number }).statusCode = res.status === 409 ? 409 : res.status === 403 ? 403 : 400;
    throw err;
  }
}

function docName(collectionName: string, docId: string): string {
  return `projects/${FIREBASE_PROJECT_ID}/databases/${FIRESTORE_DATABASE_ID}/documents/${collectionName}/${encodeURIComponent(docId)}`;
}

function safeId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
}

async function requireVerifiedToken(idToken: string) {
  try {
    return await verifyVerifiedCustomerIdToken(idToken);
  } catch (err) {
    const authErr = new Error(err instanceof Error ? err.message : 'Invalid or expired Firebase authentication token.');
    (authErr as { statusCode?: number }).statusCode = 401;
    throw authErr;
  }
}

/**
 * 1. SERVER-VALIDATED MEMBERSHIP QUALIFICATION PAYMENT SUBMISSION
 * Validates requested tier is enabled and submitted amount strictly matches
 * Super Admin configured tier price. Writes pending record only — never activates membership.
 */
export async function executeServerMembershipPaymentSubmission(params: {
  idToken: string;
  requestedTier: string;
  amountCents: number;
  paymentMethod: string;
  paymentReference: string;
  customerNote?: string;
}): Promise<{
  paymentId: string;
  requestedTier: 'BRONZE' | 'SILVER' | 'GOLD';
  amountCents: number;
  currency: string;
  status: 'pending';
}> {
  const claims = await requireVerifiedToken(params.idToken);
  const tier = String(params.requestedTier || '').trim().toUpperCase();
  if (tier !== 'BRONZE' && tier !== 'SILVER' && tier !== 'GOLD') {
    const err = new Error('Requested tier must be BRONZE, SILVER, or GOLD.');
    (err as { statusCode?: number }).statusCode = 400;
    throw err;
  }

  const allowedMethods = new Set(['bank_transfer', 'bitcoin', 'usdt', 'account_balance']);
  const method = String(params.paymentMethod || '').trim().toLowerCase();
  if (!allowedMethods.has(method)) {
    const err = new Error('Invalid payment method selected.');
    (err as { statusCode?: number }).statusCode = 400;
    throw err;
  }

  const cleanRef = String(params.paymentReference || '').trim();
  if (cleanRef.length < 2 || cleanRef.length > 160) {
    const err = new Error('Provide a valid payment transaction reference (2–160 characters).');
    (err as { statusCode?: number }).statusCode = 400;
    throw err;
  }

  const cfgDoc = await fetchFirestoreDocumentRest('trustPremiumConfig', 'default', params.idToken);
  if (cfgDoc && cfgDoc.isEnabled === false) {
    const err = new Error('Trust Premium membership applications are currently paused by platform administration.');
    (err as { statusCode?: number }).statusCode = 403;
    throw err;
  }

  const tierEnabled =
    tier === 'BRONZE'
      ? cfgDoc?.bronzeEnabled !== false
      : tier === 'SILVER'
        ? cfgDoc?.silverEnabled !== false
        : cfgDoc?.goldEnabled !== false;
  if (!tierEnabled) {
    const err = new Error(`${tier} membership tier is currently disabled by platform administration.`);
    (err as { statusCode?: number }).statusCode = 403;
    throw err;
  }

  const requiredCents =
    tier === 'BRONZE'
      ? Math.round(Number(cfgDoc?.bronzeThresholdCents ?? 500000))
      : tier === 'SILVER'
        ? Math.round(Number(cfgDoc?.silverThresholdCents ?? 2500000))
        : Math.round(Number(cfgDoc?.goldThresholdCents ?? 10000000));

  const submittedCents = Math.round(Number(params.amountCents));
  if (!Number.isFinite(submittedCents) || submittedCents !== requiredCents) {
    const err = new Error(
      `Payment amount mismatch. ${tier} membership requires exactly $${(requiredCents / 100).toFixed(2)}.`
    );
    (err as { statusCode?: number }).statusCode = 400;
    throw err;
  }

  const currency = String(cfgDoc?.qualificationCurrency || 'USD').trim().toUpperCase().slice(0, 10) || 'USD';
  const paymentId = safeId('mpmt');
  const cleanNote = typeof params.customerNote === 'string' ? params.customerNote.trim().slice(0, 600) : '';

  const fields: Record<string, FirestoreValue> = {
    id: fsStr(paymentId),
    userId: fsStr(claims.uid),
    customerEmail: fsStr(claims.email.slice(0, 254)),
    requestedTier: fsStr(tier),
    amountCents: fsInt(requiredCents),
    currency: fsStr(currency),
    paymentMethod: fsStr(method),
    paymentReference: fsStr(cleanRef),
    status: fsStr('pending'),
  };
  if (cleanNote) {
    fields.customerNote = fsStr(cleanNote);
  }

  const membershipNotif = buildServerNotificationCommitWrite({
    userId: claims.uid,
    eventType: 'membership_payment_submitted',
    relatedEntityType: 'membershipPayments',
    relatedEntityId: paymentId,
    title: `${tier} Membership Payment Submitted`,
    message: `Your Trust Premium ${tier} qualification payment ($${(requiredCents / 100).toFixed(2)}, Ref: ${cleanRef}) has been received and is pending Super Admin verification.`,
    severity: 'info',
    category: 'rewards',
    actionTab: 'trust_premium',
    transactionReference: cleanRef,
    amountCents: requiredCents,
    currency,
  });

  await commitFirestoreWritesRest(params.idToken, [
    {
      update: {
        name: docName('membershipPayments', paymentId),
        fields,
      },
      currentDocument: { exists: false },
      updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
    },
    membershipNotif.write,
  ]);

  return {
    paymentId,
    requestedTier: tier,
    amountCents: requiredCents,
    currency,
    status: 'pending',
  };
}

/**
 * 2. SERVER-VALIDATED INDEPENDENT DAILY CHECK-IN CASH BENEFIT
 * Computes server calendar day & streak, applies Super Admin's cash reward config
 * (including $0 or disabled), NEVER modifies membership tiers, and records an
 * immutable pending-authorization reward transaction when cash > 0.
 */
export async function executeServerDailyCheckIn(params: {
  idToken: string;
}): Promise<{
  checkInId: string;
  rewardTxId: string;
  checkinDate: string;
  timezone: string;
  streakCount: number;
  cashRewardCents: number;
  bonusCashCents: number;
  totalCashCents: number;
  xpAwarded: number;
  bonusXp: number;
  creditStatus: 'pending_authorization' | 'zero_reward';
}> {
  const claims = await requireVerifiedToken(params.idToken);
  const cfgDoc = await fetchFirestoreDocumentRest('trustPremiumConfig', 'default', params.idToken);

  if (cfgDoc && cfgDoc.checkinEnabled === false) {
    const err = new Error('Daily check-in is currently disabled by platform administration.');
    (err as { statusCode?: number }).statusCode = 403;
    throw err;
  }

  const tz = String(cfgDoc?.checkinTimezone || 'UTC').trim() || 'UTC';
  const todayDate = formatCalendarDateInTz(new Date(), tz);
  const checkInId = `${claims.uid}_${todayDate}`;

  // Verify user hasn't already checked in today
  const existingToday = await fetchFirestoreDocumentRestDetailed('dailyCheckIns', checkInId, params.idToken);
  if (existingToday.exists) {
    const err = new Error(`You have already completed your daily check-in for ${todayDate}.`);
    (err as { statusCode?: number }).statusCode = 409;
    throw err;
  }

  // Compute streak authoritatively from yesterday's doc
  const yesterdayDate = shiftCalendarDate(todayDate, -1);
  const yesterdayId = `${claims.uid}_${yesterdayDate}`;
  const yesterdayDoc = await fetchFirestoreDocumentRest('dailyCheckIns', yesterdayId, params.idToken).catch(
    () => null
  );
  const prevStreak = yesterdayDoc ? Math.max(0, Math.round(Number(yesterdayDoc.streakCount || 0))) : 0;
  const streakCount = prevStreak + 1;

  const cashRewardEnabled = cfgDoc ? cfgDoc.checkinCashRewardEnabled !== false : true;
  const baseCashCents = cashRewardEnabled
    ? Math.max(0, Math.min(1000000, Math.round(Number(cfgDoc?.checkinCashRewardCents ?? 50))))
    : 0;

  const streakBonusEnabled = cfgDoc ? cfgDoc.checkinStreakBonusEnabled !== false : true;
  const everyDays = Math.max(1, Math.round(Number(cfgDoc?.checkinStreakBonusEveryDays ?? 7)));
  const hitStreakMilestone = streakBonusEnabled && streakCount % everyDays === 0;

  const bonusCashCents =
    cashRewardEnabled && hitStreakMilestone
      ? Math.max(0, Math.min(1000000, Math.round(Number(cfgDoc?.checkinStreakBonusCashCents ?? 0))))
      : 0;

  const totalCashCents = baseCashCents + bonusCashCents;
  const xpAwarded = Math.max(0, Math.round(Number(cfgDoc?.checkinDailyXp ?? 0)));
  const bonusXp = hitStreakMilestone ? Math.max(0, Math.round(Number(cfgDoc?.checkinStreakBonusXp ?? 0))) : 0;

  const creditStatus: 'pending_authorization' | 'zero_reward' =
    totalCashCents > 0 ? 'pending_authorization' : 'zero_reward';
  const rewardTxId = safeId('rtx');

  const checkInFields: Record<string, FirestoreValue> = {
    id: fsStr(checkInId),
    userId: fsStr(claims.uid),
    checkinDate: fsStr(todayDate),
    timezone: fsStr(tz),
    streakCount: fsInt(streakCount),
    xpAwarded: fsInt(xpAwarded),
    bonusXp: fsInt(bonusXp),
    cashRewardCents: fsInt(baseCashCents),
    bonusCashCents: fsInt(bonusCashCents),
    creditStatus: fsStr(creditStatus),
    rewardTxId: fsStr(rewardTxId),
  };

  const description =
    totalCashCents > 0
      ? `Daily Check-In Cash Benefit (${todayDate}, Streak ${streakCount}d)${
          bonusCashCents > 0 ? ` incl. +$${(bonusCashCents / 100).toFixed(2)} streak bonus` : ''
        }`
      : `Daily Check-In Attendance Recorded (${todayDate}, Streak ${streakCount}d · $0.00 cash reward)`;

  const rewardTxFields: Record<string, FirestoreValue> = {
    id: fsStr(rewardTxId),
    userId: fsStr(claims.uid),
    customerEmail: fsStr(claims.email.slice(0, 254)),
    source: fsStr('daily_checkin'),
    sourceRefId: fsStr(checkInId),
    cashAmountCents: fsInt(totalCashCents),
    creditStatus: fsStr(creditStatus),
    description: fsStr(description.slice(0, 500)),
    streakCount: fsInt(streakCount),
  };

  const checkInNotif = buildServerNotificationCommitWrite({
    userId: claims.uid,
    eventType: 'reward_claimed',
    relatedEntityType: 'dailyCheckIns',
    relatedEntityId: checkInId,
    title: totalCashCents > 0 ? 'Daily Check-In Reward Recorded' : 'Daily Check-In Completed',
    message:
      totalCashCents > 0
        ? `Day ${streakCount} check-in verified (${todayDate}). $${(totalCashCents / 100).toFixed(2)} cash reward queued for authorization.`
        : `Day ${streakCount} attendance verified (${todayDate}). Keep your streak active!`,
    severity: 'info',
    category: 'rewards',
    actionTab: 'trust_premium',
    transactionReference: rewardTxId,
    amountCents: totalCashCents,
    currency: 'USD',
  });

  await commitFirestoreWritesRest(params.idToken, [
    {
      update: {
        name: docName('dailyCheckIns', checkInId),
        fields: checkInFields,
      },
      currentDocument: { exists: false },
      updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
    },
    {
      update: {
        name: docName('rewardTransactions', rewardTxId),
        fields: rewardTxFields,
      },
      currentDocument: { exists: false },
      updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
    },
    checkInNotif.write,
  ]);

  return {
    checkInId,
    rewardTxId,
    checkinDate: todayDate,
    timezone: tz,
    streakCount,
    cashRewardCents: baseCashCents,
    bonusCashCents,
    totalCashCents,
    xpAwarded,
    bonusXp,
    creditStatus,
  };
}

/**
 * 3. SERVER-VALIDATED INDEPENDENT DAILY SHAKE CASH PRIZE DRAW
 * Enforces Super Admin's ON/OFF switch, per-user daily participation limits,
 * platform daily reward budget, and cryptographically fair server RNG.
 * NEVER modifies membership status or directly credits customerCashAccounts.
 */
export async function executeServerDailyShake(params: {
  idToken: string;
}): Promise<{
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
  const claims = await requireVerifiedToken(params.idToken);
  const rawShakeCfg = await fetchFirestoreDocumentRest('dailyShakeConfig', 'default', params.idToken);
  const cfg = normalizeDailyShakeConfig(rawShakeCfg);

  if (!cfg.isEnabled) {
    const err = new Error('Daily Shake rewards are currently disabled by platform administration.');
    (err as { statusCode?: number }).statusCode = 403;
    throw err;
  }

  const todayDate = formatCalendarDateInTz(new Date(), cfg.timezone);

  // Determine how many attempts this user has already used today by probing deterministic attempt doc IDs
  let attemptNumber = 0;
  for (let i = 1; i <= cfg.dailyParticipationLimitPerUser; i++) {
    const candidateId = `${claims.uid}_${todayDate}_${i}`;
    const probe = await fetchFirestoreDocumentRestDetailed('dailyShakeEntries', candidateId, params.idToken);
    if (!probe.exists) {
      attemptNumber = i;
      break;
    }
  }

  if (attemptNumber === 0) {
    const err = new Error(
      `Daily Shake limit reached (${cfg.dailyParticipationLimitPerUser} per day). Return tomorrow for your next shake.`
    );
    (err as { statusCode?: number }).statusCode = 429;
    throw err;
  }

  const budgetBucket = getDailyBudgetBucket(todayDate);
  const remainingBudgetCents = Math.max(0, cfg.dailyRewardBudgetCents - budgetBucket.awardedCents);

  const selectedPrize = selectDailyShakePrize({
    prizes: cfg.prizes,
    remainingBudgetCents,
    prizeWinsToday: budgetBucket.prizeWins,
  });

  const cashAmountCents = Math.max(0, Math.min(remainingBudgetCents, selectedPrize.cashAmountCents));
  const creditStatus: 'pending_authorization' | 'no_prize' =
    cashAmountCents > 0 ? 'pending_authorization' : 'no_prize';

  const entryId = `${claims.uid}_${todayDate}_${attemptNumber}`;
  const rewardTxId = safeId('rtx');
  const receiptHash = signRewardReceipt(
    `${entryId}|${claims.uid}|${selectedPrize.id}|${cashAmountCents}|${Date.now()}`
  );

  const entryFields: Record<string, FirestoreValue> = {
    id: fsStr(entryId),
    userId: fsStr(claims.uid),
    customerEmail: fsStr(claims.email.slice(0, 254)),
    shakeDate: fsStr(todayDate),
    attemptNumber: fsInt(attemptNumber),
    prizeId: fsStr(selectedPrize.id.slice(0, 64)),
    prizeLabel: fsStr(selectedPrize.label.slice(0, 160)),
    cashAmountCents: fsInt(cashAmountCents),
    creditStatus: fsStr(creditStatus),
    rewardTxId: fsStr(rewardTxId),
    serverReceiptHash: fsStr(receiptHash),
  };

  const txDesc =
    cashAmountCents > 0
      ? `Daily Shake Prize Won: ${selectedPrize.label} (${todayDate} · Shake #${attemptNumber})`
      : `Daily Shake Participation (${todayDate} · Shake #${attemptNumber} · ${selectedPrize.label})`;

  const rewardTxFields: Record<string, FirestoreValue> = {
    id: fsStr(rewardTxId),
    userId: fsStr(claims.uid),
    customerEmail: fsStr(claims.email.slice(0, 254)),
    source: fsStr('daily_shake'),
    sourceRefId: fsStr(entryId),
    cashAmountCents: fsInt(cashAmountCents),
    creditStatus: fsStr(creditStatus),
    description: fsStr(txDesc.slice(0, 500)),
    prizeLabel: fsStr(selectedPrize.label.slice(0, 160)),
  };

  const shakeNotif = buildServerNotificationCommitWrite({
    userId: claims.uid,
    eventType: 'reward_claimed',
    relatedEntityType: 'dailyShakeEntries',
    relatedEntityId: entryId,
    title: cashAmountCents > 0 ? `Daily Shake Prize Won — $${(cashAmountCents / 100).toFixed(2)}` : 'Daily Shake Result Recorded',
    message:
      cashAmountCents > 0
        ? `You won ${selectedPrize.label} ($${(cashAmountCents / 100).toFixed(2)}) on ${todayDate}. Queued for Super Admin authorization.`
        : `Daily Shake completed (${todayDate} · ${selectedPrize.label}). Return tomorrow for another chance.`,
    severity: cashAmountCents > 0 ? 'success' : 'info',
    category: 'rewards',
    actionTab: 'trust_premium',
    transactionReference: rewardTxId,
    amountCents: cashAmountCents,
    currency: 'USD',
  });

  await commitFirestoreWritesRest(params.idToken, [
    {
      update: {
        name: docName('dailyShakeEntries', entryId),
        fields: entryFields,
      },
      currentDocument: { exists: false },
      updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
    },
    {
      update: {
        name: docName('rewardTransactions', rewardTxId),
        fields: rewardTxFields,
      },
      currentDocument: { exists: false },
      updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
    },
    shakeNotif.write,
  ]);

  // Update in-memory budget tracker only after Firestore commit succeeds
  budgetBucket.awardedCents += cashAmountCents;
  budgetBucket.prizeWins[selectedPrize.id] = (budgetBucket.prizeWins[selectedPrize.id] || 0) + 1;

  return {
    entryId,
    rewardTxId,
    shakeDate: todayDate,
    attemptNumber,
    shakesRemainingToday: Math.max(0, cfg.dailyParticipationLimitPerUser - attemptNumber),
    prizeId: selectedPrize.id,
    prizeLabel: selectedPrize.label,
    cashAmountCents,
    creditStatus,
  };
}

/**
 * 4. Server-Verified Automated Tier-Based Customer Reward Claim
 *    - Reads permanent Super Admin configuration from Firestore `customerRewardsConfig/default`
 *    - Resolves the customer's authoritative tier (REGULAR | BRONZE | SILVER | GOLD) from `trustPremiumMemberships/{uid}`
 *    - Strictly ignores any client-supplied amount or tier
 *    - Enforces deterministic period/event idempotency (`tierRewardClaims/{uid}_{frequency}_{periodKey}`)
 *      with `currentDocument: { exists: false }` to prevent duplicate payouts
 *    - Atomically creates immutable `tierRewardClaims` and `rewardTransactions` records
 */
export async function executeServerTierRewardClaim(params: {
  idToken: string;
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
  const claims = await requireVerifiedToken(params.idToken);

  const [rawCfg, rawMembership] = await Promise.all([
    fetchFirestoreDocumentRest('customerRewardsConfig', 'default', params.idToken),
    fetchFirestoreDocumentRest('trustPremiumMemberships', claims.uid, params.idToken),
  ]);

  const cfg = normalizeCustomerRewardsConfig(rawCfg);

  if (!cfg.isEnabled) {
    const err = new Error('Customer tier rewards are currently paused by platform administration.');
    (err as { statusCode?: number }).statusCode = 403;
    throw err;
  }

  const hierarchyCheck = validateTierRewardsHierarchy(cfg);
  if (!hierarchyCheck.valid) {
    const err = new Error(hierarchyCheck.error || 'Customer rewards configuration failed hierarchy validation.');
    (err as { statusCode?: number }).statusCode = 500;
    throw err;
  }

  const effectiveTier = resolveEffectiveCustomerRewardTier(rawMembership);
  const verifiedQualifyingCents = Math.max(
    0,
    Math.round(Number(rawMembership?.verifiedQualifyingCents || 0)),
  );

  const computed = computeTierRewardForCustomer({
    tier: effectiveTier,
    config: cfg,
    qualifyingBaseCents: verifiedQualifyingCents,
  });

  if (cfg.rewardFrequency === 'per_qualifying_event' && !params.qualifyingEventRef?.trim()) {
    const err = new Error('A qualifying event reference is required for per-event tier rewards.');
    (err as { statusCode?: number }).statusCode = 400;
    throw err;
  }

  const now = new Date();
  const periodKey = computeRewardPeriodKey(
    cfg.rewardFrequency,
    now,
    cfg.timezone,
    params.qualifyingEventRef,
  );
  const claimId = buildTierRewardClaimId(claims.uid, cfg.rewardFrequency, periodKey);

  // Duplicate payout prevention probe
  const existingProbe = await fetchFirestoreDocumentRestDetailed(
    'tierRewardClaims',
    claimId,
    params.idToken,
  );
  if (existingProbe.exists) {
    const err = new Error(
      `Your ${effectiveTier} customer reward for period ${periodKey} has already been claimed. Duplicate payouts are not permitted.`,
    );
    (err as { statusCode?: number }).statusCode = 409;
    throw err;
  }

  const rewardTxId = safeId('rtx');
  const transactionReference = buildTierRewardTransactionRef(effectiveTier, periodKey, claims.uid);
  const hasPayableReward = computed.cashAmountCents > 0 || computed.xpAwarded > 0;
  const creditStatus: 'pending_authorization' | 'zero_reward' = hasPayableReward
    ? 'pending_authorization'
    : 'zero_reward';

  const formattedVal = formatTierRewardValue(computed.configuredValue, cfg.rewardType, cfg.currency);
  const freqLabel = formatRewardFrequencyLabel(cfg.rewardFrequency);
  const description =
    `${computed.label} (${effectiveTier} Tier · ${freqLabel} · ${formattedVal} · Period ${periodKey} · Ref ${transactionReference})`.slice(
      0,
      500,
    );

  const receiptHash = signRewardReceipt(
    `${claimId}|${claims.uid}|${effectiveTier}|${cfg.rewardType}|${computed.configuredValue}|${computed.cashAmountCents}|${computed.xpAwarded}|${periodKey}`,
  );

  const claimFields: Record<string, FirestoreValue> = {
    id: fsStr(claimId),
    userId: fsStr(claims.uid),
    customerEmail: fsStr(claims.email.slice(0, 254)),
    customerTier: fsStr(effectiveTier),
    rewardType: fsStr(cfg.rewardType),
    rewardFrequency: fsStr(cfg.rewardFrequency),
    configuredValue: fsInt(computed.configuredValue),
    cashAmountCents: fsInt(computed.cashAmountCents),
    xpAwarded: fsInt(computed.xpAwarded),
    periodKey: fsStr(periodKey.slice(0, 64)),
    transactionReference: fsStr(transactionReference.slice(0, 128)),
    rewardTxId: fsStr(rewardTxId),
    creditStatus: fsStr(creditStatus),
    description: fsStr(description),
    serverReceiptHash: fsStr(receiptHash),
  };

  const rewardTxFields: Record<string, FirestoreValue> = {
    id: fsStr(rewardTxId),
    userId: fsStr(claims.uid),
    customerEmail: fsStr(claims.email.slice(0, 254)),
    source: fsStr('tier_reward'),
    sourceRefId: fsStr(claimId),
    customerTier: fsStr(effectiveTier),
    rewardType: fsStr(cfg.rewardType),
    rewardFrequency: fsStr(cfg.rewardFrequency),
    rewardValue: fsInt(computed.configuredValue),
    periodKey: fsStr(periodKey.slice(0, 64)),
    transactionReference: fsStr(transactionReference.slice(0, 128)),
    cashAmountCents: fsInt(computed.cashAmountCents),
    creditStatus: fsStr(creditStatus),
    description: fsStr(description),
    prizeLabel: fsStr(`${effectiveTier} Tier · ${computed.label}`.slice(0, 160)),
  };

  const tierRewardNotif = buildServerNotificationCommitWrite({
    userId: claims.uid,
    eventType: 'reward_claimed',
    relatedEntityType: 'tierRewardClaims',
    relatedEntityId: claimId,
    title: `${effectiveTier} Tier Reward Claimed — ${formattedVal}`,
    message: `Your ${effectiveTier} customer reward (${formattedVal} · ${freqLabel} · Period ${periodKey} · Ref ${transactionReference}) has been recorded and queued for authorization.`,
    severity: 'info',
    category: 'rewards',
    actionTab: 'trust_premium',
    transactionReference,
    amountCents: computed.cashAmountCents,
    currency: cfg.currency,
  });

  await commitFirestoreWritesRest(params.idToken, [
    {
      update: {
        name: docName('tierRewardClaims', claimId),
        fields: claimFields,
      },
      currentDocument: { exists: false },
      updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
    },
    {
      update: {
        name: docName('rewardTransactions', rewardTxId),
        fields: rewardTxFields,
      },
      currentDocument: { exists: false },
      updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
    },
    tierRewardNotif.write,
  ]);

  return {
    claimId,
    rewardTxId,
    customerTier: effectiveTier,
    rewardType: cfg.rewardType,
    rewardFrequency: cfg.rewardFrequency,
    configuredValue: computed.configuredValue,
    cashAmountCents: computed.cashAmountCents,
    xpAwarded: computed.xpAwarded,
    periodKey,
    transactionReference,
    creditStatus,
    label: computed.label,
    description,
  };
}

