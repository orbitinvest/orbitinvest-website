import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_CUSTOMER_REWARDS_CONFIG,
  buildTierRewardClaimId,
  computeRewardPeriodKey,
  computeTierRewardForCustomer,
  formatTierRewardValue,
  normalizeCustomerRewardsConfig,
  resolveEffectiveCustomerRewardTier,
  validateTierRewardsHierarchy,
} from '../src/lib/tierRewards';
import type { CustomerRewardsConfigClient } from '../src/types';

// Mock Firebase token verification & Firestore REST reads against an authoritative in-memory Firestore store
const firestoreStore = new Map<string, Record<string, unknown>>();
const tokenClaimsMap = new Map<
  string,
  { uid: string; email: string; emailVerified: boolean }
>();

vi.mock('../server/firebaseAuthVerify', async () => {
  const actual = await vi.importActual<typeof import('../server/firebaseAuthVerify')>(
    '../server/firebaseAuthVerify',
  );
  return {
    ...actual,
    verifyVerifiedCustomerIdToken: vi.fn(async (idToken: string) => {
      const claim = tokenClaimsMap.get(idToken);
      if (!claim) {
        throw new Error('Firebase ID token verification failed: invalid or expired token.');
      }
      if (!claim.emailVerified) {
        throw new Error('Your email address must be verified before completing this action.');
      }
      return claim;
    }),
    fetchFirestoreDocumentRest: vi.fn(async (col: string, docId: string) => {
      const found = firestoreStore.get(`${col}/${docId}`);
      return found ? { ...found } : null;
    }),
    fetchFirestoreDocumentRestDetailed: vi.fn(async (col: string, docId: string) => {
      const found = firestoreStore.get(`${col}/${docId}`);
      return found
        ? { exists: true, data: { ...found }, error: null }
        : { exists: false, data: null, error: null };
    }),
  };
});

import { createApiRouter } from '../server/routes';

function decodeFirestoreFields(
  fields: Record<string, Record<string, unknown>>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields || {})) {
    if ('stringValue' in v) out[k] = String(v.stringValue);
    else if ('integerValue' in v) out[k] = Number(v.integerValue);
    else if ('doubleValue' in v) out[k] = Number(v.doubleValue);
    else if ('booleanValue' in v) out[k] = Boolean(v.booleanValue);
    else if ('nullValue' in v) out[k] = null;
  }
  return out;
}

describe('ORBITINVEST Permanent Tier-Based Customer Rewards Management System', () => {
  let server: http.Server;
  let baseUrl = '';
  const originalFetch = globalThis.fetch;

  async function postTierReward(
    token: string | null,
    payload: Record<string, unknown> = {},
  ): Promise<{ status: number; body: Record<string, unknown> }> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await originalFetch(`${baseUrl}/api/rewards/tier-reward`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { status: res.status, body };
  }

  beforeEach(async () => {
    firestoreStore.clear();
    tokenClaimsMap.clear();

    // Seed verified users for all four tiers
    tokenClaimsMap.set('tok-regular', {
      uid: 'user_regular_1',
      email: 'regular@orbitinvest.test',
      emailVerified: true,
    });
    tokenClaimsMap.set('tok-bronze', {
      uid: 'user_bronze_1',
      email: 'bronze@orbitinvest.test',
      emailVerified: true,
    });
    tokenClaimsMap.set('tok-silver', {
      uid: 'user_silver_1',
      email: 'silver@orbitinvest.test',
      emailVerified: true,
    });
    tokenClaimsMap.set('tok-gold', {
      uid: 'user_gold_1',
      email: 'gold@orbitinvest.test',
      emailVerified: true,
    });
    tokenClaimsMap.set('tok-unverified', {
      uid: 'user_unverified',
      email: 'unverified@orbitinvest.test',
      emailVerified: false,
    });

    // Seed permanent Super Admin Customer Rewards Config in Firestore
    firestoreStore.set('customerRewardsConfig/default', {
      ...DEFAULT_CUSTOMER_REWARDS_CONFIG,
      regularRewardValue: 150, // $1.50
      bronzeRewardValue: 400, // $4.00
      silverRewardValue: 850, // $8.50
      goldRewardValue: 2000, // $20.00
      updatedBy: 'super_admin_uid',
      updatedAt: '2026-12-06T00:00:00.000Z',
    });

    // Seed memberships: Regular (no membership doc or NONE), Bronze, Silver, Gold
    firestoreStore.set('trustPremiumMemberships/user_bronze_1', {
      userId: 'user_bronze_1',
      currentTier: 'BRONZE',
      status: 'active',
      verifiedQualifyingCents: 25000,
    });
    firestoreStore.set('trustPremiumMemberships/user_silver_1', {
      userId: 'user_silver_1',
      currentTier: 'SILVER',
      status: 'active',
      verifiedQualifyingCents: 100000,
    });
    firestoreStore.set('trustPremiumMemberships/user_gold_1', {
      userId: 'user_gold_1',
      currentTier: 'GOLD',
      status: 'active',
      verifiedQualifyingCents: 500000,
    });

    // Intercept Firestore REST documents:commit and apply writes atomically to firestoreStore
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('documents:commit') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body || '{}')) as {
          writes?: Array<{
            update?: { name: string; fields: Record<string, Record<string, unknown>> };
            currentDocument?: { exists?: boolean };
          }>;
        };
        const writes = body.writes || [];
        // Pre-validate exists:false preconditions
        for (const w of writes) {
          if (w.update && w.currentDocument?.exists === false) {
            const parts = w.update.name.split('/documents/')[1];
            if (firestoreStore.has(parts)) {
              return new Response(
                JSON.stringify({
                  error: { code: 409, status: 'ALREADY_EXISTS', message: 'Document already exists' },
                }),
                { status: 409, headers: { 'Content-Type': 'application/json' } },
              );
            }
          }
        }
        // Apply all writes
        for (const w of writes) {
          if (w.update) {
            const key = w.update.name.split('/documents/')[1];
            const decoded = decodeFirestoreFields(w.update.fields);
            decoded.createdAt = new Date().toISOString();
            firestoreStore.set(key, decoded);
          }
        }
        return new Response(JSON.stringify({ writeResults: writes.map(() => ({})) }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return originalFetch(input, init);
    }) as typeof fetch;

    const app = express();
    app.use(express.json());
    app.use('/api', createApiRouter());
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        const port = typeof addr === 'object' && addr ? addr.port : 0;
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  afterEach(async () => {
    globalThis.fetch = originalFetch;
    vi.clearAllMocks();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('1. Enforces strict reward hierarchy Regular < Bronze < Silver < Gold', () => {
    expect(
      validateTierRewardsHierarchy({
        rewardType: 'fixed_cash',
        rewardFrequency: 'daily',
        regularRewardValue: 100,
        bronzeRewardValue: 250,
        silverRewardValue: 500,
        goldRewardValue: 1000,
      }).valid,
    ).toBe(true);

    // Rejects equal Bronze == Regular
    expect(
      validateTierRewardsHierarchy({
        rewardType: 'fixed_cash',
        rewardFrequency: 'daily',
        regularRewardValue: 250,
        bronzeRewardValue: 250,
        silverRewardValue: 500,
        goldRewardValue: 1000,
      }).valid,
    ).toBe(false);

    // Rejects Bronze > Silver
    expect(
      validateTierRewardsHierarchy({
        rewardType: 'fixed_cash',
        rewardFrequency: 'daily',
        regularRewardValue: 100,
        bronzeRewardValue: 600,
        silverRewardValue: 500,
        goldRewardValue: 1000,
      }).valid,
    ).toBe(false);

    // Rejects Silver >= Gold
    expect(
      validateTierRewardsHierarchy({
        rewardType: 'fixed_cash',
        rewardFrequency: 'daily',
        regularRewardValue: 100,
        bronzeRewardValue: 250,
        silverRewardValue: 1000,
        goldRewardValue: 1000,
      }).valid,
    ).toBe(false);

    // Rejects negative Regular value
    expect(
      validateTierRewardsHierarchy({
        rewardType: 'fixed_cash',
        rewardFrequency: 'daily',
        regularRewardValue: -50,
        bronzeRewardValue: 250,
        silverRewardValue: 500,
        goldRewardValue: 1000,
      }).valid,
    ).toBe(false);
  });

  it('2. Assigns each of the four customer categories its exact independent configured reward', async () => {
    const resRegular = await postTierReward('tok-regular');
    expect(resRegular.status).toBe(201);
    expect(resRegular.body.customerTier).toBe('REGULAR');
    expect(resRegular.body.cashAmountCents).toBe(150);

    const resBronze = await postTierReward('tok-bronze');
    expect(resBronze.status).toBe(201);
    expect(resBronze.body.customerTier).toBe('BRONZE');
    expect(resBronze.body.cashAmountCents).toBe(400);

    const resSilver = await postTierReward('tok-silver');
    expect(resSilver.status).toBe(201);
    expect(resSilver.body.customerTier).toBe('SILVER');
    expect(resSilver.body.cashAmountCents).toBe(850);

    const resGold = await postTierReward('tok-gold');
    expect(resGold.status).toBe(201);
    expect(resGold.body.customerTier).toBe('GOLD');
    expect(resGold.body.cashAmountCents).toBe(2000);

    // Strictly ascending payout check: Regular < Bronze < Silver < Gold
    expect(Number(resRegular.body.cashAmountCents)).toBeLessThan(
      Number(resBronze.body.cashAmountCents),
    );
    expect(Number(resBronze.body.cashAmountCents)).toBeLessThan(
      Number(resSilver.body.cashAmountCents),
    );
    expect(Number(resSilver.body.cashAmountCents)).toBeLessThan(
      Number(resGold.body.cashAmountCents),
    );

    // Verify rewardTransaction history records tier, amount, date, and transaction reference
    const goldTx = firestoreStore.get(`rewardTransactions/${String(resGold.body.rewardTxId)}`);
    expect(goldTx).toBeDefined();
    expect(goldTx?.source).toBe('tier_reward');
    expect(goldTx?.customerTier).toBe('GOLD');
    expect(goldTx?.cashAmountCents).toBe(2000);
    expect(String(goldTx?.transactionReference)).toMatch(/^TRW-GOLD-/);
    expect(typeof goldTx?.createdAt).toBe('string');
  });

  it('3. Persists Super Admin saved reward configuration permanently across fresh reads without reset', async () => {
    const updatedCfg: CustomerRewardsConfigClient = {
      ...DEFAULT_CUSTOMER_REWARDS_CONFIG,
      rewardType: 'fixed_cash',
      rewardFrequency: 'weekly',
      regularRewardValue: 200, // $2.00
      bronzeRewardValue: 500, // $5.00
      silverRewardValue: 1200, // $12.00
      goldRewardValue: 3000, // $30.00
      updatedBy: 'super_admin_uid',
      updatedAt: '2026-12-06T02:00:00.000Z',
    };
    firestoreStore.set(
      'customerRewardsConfig/default',
      updatedCfg as unknown as Record<string, unknown>,
    );

    // Simulate fresh session read after refresh/logout
    const parsedFresh = normalizeCustomerRewardsConfig(
      firestoreStore.get('customerRewardsConfig/default'),
    );
    expect(parsedFresh.regularRewardValue).toBe(200);
    expect(parsedFresh.bronzeRewardValue).toBe(500);
    expect(parsedFresh.silverRewardValue).toBe(1200);
    expect(parsedFresh.goldRewardValue).toBe(3000);
    expect(parsedFresh.rewardFrequency).toBe('weekly');

    // Claiming uses the exact newly saved weekly config immediately
    const res = await postTierReward('tok-silver');
    expect(res.status).toBe(201);
    expect(res.body.rewardFrequency).toBe('weekly');
    expect(res.body.cashAmountCents).toBe(1200);

    // Verify firestoreBootstrap never overwrites existing customerRewardsConfig/default
    const bootstrapSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/lib/firestoreBootstrap.ts'),
      'utf8',
    );
    expect(bootstrapSrc).toContain("doc(db, 'customerRewardsConfig', 'default')");
    expect(bootstrapSrc).toContain('if (!tierRewardsCfgSnap.exists())');
  });

  it('4. Automatically updates customer reward when membership tier changes (upgrade, manual override, expiration)', async () => {
    firestoreStore.set('customerRewardsConfig/default', {
      ...DEFAULT_CUSTOMER_REWARDS_CONFIG,
      rewardType: 'fixed_cash',
      rewardFrequency: 'per_qualifying_event',
      regularRewardValue: 100,
      bronzeRewardValue: 300,
      silverRewardValue: 700,
      goldRewardValue: 1500,
    });

    // Step A: Starts as REGULAR
    const r1 = await postTierReward('tok-regular', { qualifyingEventRef: 'EVENT_STEP_1' });
    expect(r1.status).toBe(201);
    expect(r1.body.customerTier).toBe('REGULAR');
    expect(r1.body.cashAmountCents).toBe(100);

    // Step B: Upgraded to BRONZE
    firestoreStore.set('trustPremiumMemberships/user_regular_1', {
      userId: 'user_regular_1',
      currentTier: 'BRONZE',
      status: 'active',
    });
    const r2 = await postTierReward('tok-regular', { qualifyingEventRef: 'EVENT_STEP_2' });
    expect(r2.status).toBe(201);
    expect(r2.body.customerTier).toBe('BRONZE');
    expect(r2.body.cashAmountCents).toBe(300);

    // Step C: Upgraded via Super Admin manual override to GOLD
    firestoreStore.set('trustPremiumMemberships/user_regular_1', {
      userId: 'user_regular_1',
      currentTier: 'BRONZE',
      status: 'manual_override',
      isManualOverride: true,
      manualOverrideTier: 'GOLD',
    });
    const r3 = await postTierReward('tok-regular', { qualifyingEventRef: 'EVENT_STEP_3' });
    expect(r3.status).toBe(201);
    expect(r3.body.customerTier).toBe('GOLD');
    expect(r3.body.cashAmountCents).toBe(1500);

    // Step D: Membership expires -> automatically falls back to REGULAR
    firestoreStore.set('trustPremiumMemberships/user_regular_1', {
      userId: 'user_regular_1',
      currentTier: 'GOLD',
      status: 'expired',
    });
    expect(
      resolveEffectiveCustomerRewardTier(
        firestoreStore.get('trustPremiumMemberships/user_regular_1'),
      ),
    ).toBe('REGULAR');
    const r4 = await postTierReward('tok-regular', { qualifyingEventRef: 'EVENT_STEP_4' });
    expect(r4.status).toBe(201);
    expect(r4.body.customerTier).toBe('REGULAR');
    expect(r4.body.cashAmountCents).toBe(100);
  });

  it('5. Prevents duplicate reward payouts for the same qualifying period or event', async () => {
    const first = await postTierReward('tok-gold');
    expect(first.status).toBe(201);

    // Second attempt for the same period must be rejected with HTTP 409
    const duplicate = await postTierReward('tok-gold');
    expect(duplicate.status).toBe(409);
    expect(String(duplicate.body.error).toLowerCase()).toContain('already been claimed');

    // Only one claim and one rewardTransaction exist for user_gold_1
    const goldClaims = Array.from(firestoreStore.entries()).filter(
      ([k, v]) => k.startsWith('tierRewardClaims/') && v.userId === 'user_gold_1',
    );
    const goldTxs = Array.from(firestoreStore.entries()).filter(
      ([k, v]) => k.startsWith('rewardTransactions/') && v.userId === 'user_gold_1',
    );
    expect(goldClaims).toHaveLength(1);
    expect(goldTxs).toHaveLength(1);

    // Verify deterministic claim ID format
    const expectedPeriod = computeRewardPeriodKey('daily', new Date(), 'UTC');
    expect(first.body.claimId).toBe(buildTierRewardClaimId('user_gold_1', 'daily', expectedPeriod));
  });

  it('6. Blocks customer tampering and enforces server-side calculation + hardened Firestore security rules', async () => {
    // Rejects missing auth token
    const noAuth = await postTierReward(null);
    expect(noAuth.status).toBe(401);

    // Rejects forged token
    const forged = await postTierReward('forged-token');
    expect(forged.status).toBe(401);

    // Rejects unverified email user
    const unverified = await postTierReward('tok-unverified');
    expect(unverified.status).toBe(401);

    // Regular customer sends spoofed GOLD tier and spoofed $99,999 amount -> server strictly ignores them
    const tamperAttempt = await postTierReward('tok-regular', {
      customerTier: 'GOLD',
      cashAmountCents: 9999900,
      configuredValue: 9999900,
      creditStatus: 'credited',
    });
    expect(tamperAttempt.status).toBe(201);
    expect(tamperAttempt.body.customerTier).toBe('REGULAR');
    expect(tamperAttempt.body.cashAmountCents).toBe(150);
    expect(tamperAttempt.body.creditStatus).toBe('pending_authorization');

    // Static Firestore Security Rules Audit
    const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    // 1. customerRewardsConfig writes restricted exclusively to Super Admin, no deletes
    expect(rules).toContain('match /customerRewardsConfig/{configId}');
    expect(rules).toContain(
      'allow create, update: if isValidId(configId) && isAdmin() && isSuperAdmin() && isValidCustomerRewardsConfig(incoming(), configId);',
    );
    // 2. Hierarchy Regular < Bronze < Silver < Gold strictly enforced in Firestore Rules
    expect(rules).toContain('data.regularRewardValue < data.bronzeRewardValue');
    expect(rules).toContain('data.bronzeRewardValue < data.silverRewardValue');
    expect(rules).toContain('data.silverRewardValue < data.goldRewardValue');
    // 3. tierRewardClaims enforces deterministic ID, authoritative tier, config amount matching, no self-crediting, no deletes
    expect(rules).toContain('match /tierRewardClaims/{claimId}');
    expect(rules).toContain(
      "claimId == request.auth.uid + '_' + incoming().rewardFrequency + '_' + incoming().periodKey",
    );
    expect(rules).toContain(
      'incoming().customerTier == authoritativeCustomerRewardTier(request.auth.uid)',
    );
    expect(rules).toContain('tierConfigMatchesClaim(incoming())');
    expect(rules).toContain('tierConfigMatchesRewardTx(incoming())');
  });

  it('7. Supports Fixed Cash, Percentage Bonus, and ORBIT XP reward calculation & formatting', () => {
    const pctCfg: CustomerRewardsConfigClient = {
      ...DEFAULT_CUSTOMER_REWARDS_CONFIG,
      rewardType: 'percentage_bonus',
      rewardFrequency: 'monthly',
      regularRewardValue: 100, // 1.00%
      bronzeRewardValue: 250, // 2.50%
      silverRewardValue: 500, // 5.00%
      goldRewardValue: 1000, // 10.00%
    };
    const goldPct = computeTierRewardForCustomer({
      tier: 'GOLD',
      config: pctCfg,
      qualifyingBaseCents: 100000, // $1,000.00
    });
    expect(goldPct.cashAmountCents).toBe(10000); // $100.00
    expect(formatTierRewardValue(pctCfg.goldRewardValue, 'percentage_bonus')).toBe('10.00%');

    const xpCfg: CustomerRewardsConfigClient = {
      ...DEFAULT_CUSTOMER_REWARDS_CONFIG,
      rewardType: 'points_xp',
      rewardFrequency: 'daily',
      regularRewardValue: 50,
      bronzeRewardValue: 150,
      silverRewardValue: 350,
      goldRewardValue: 750,
    };
    const silverXp = computeTierRewardForCustomer({
      tier: 'SILVER',
      config: xpCfg,
    });
    expect(silverXp.xpAwarded).toBe(350);
    expect(silverXp.cashAmountCents).toBe(0);
    expect(formatTierRewardValue(xpCfg.silverRewardValue, 'points_xp')).toBe('350 XP');
  });
});
