import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DEFAULT_DAILY_SHAKE_PRIZES,
  normalizeDailyShakeConfig,
  selectDailyShakePrize,
  signRewardReceipt,
} from '../server/rewardsService';
import { createApiRouter } from '../server/routes';
import type { DailyShakePrizeConfig } from '../src/types';

let httpServer: http.Server;
let baseUrl = '';

async function apiJson(
  urlPath: string,
  opts: { method?: string; token?: string; body?: unknown } = {}
): Promise<{ status: number; body: any }> {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method: opts.method || 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : '{}',
  });
  let body: any = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return { status: res.status, body };
}

describe('ORBITINVEST Separated Trust Premium Membership, Daily Check-In Cash & Daily Shake Suite', () => {
  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    app.use('/api', createApiRouter());

    await new Promise<void>((resolve) => {
      httpServer = app.listen(0, '127.0.0.1', () => {
        const addr = httpServer.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    if (httpServer) {
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    }
  });

  it('1. selectDailyShakePrize respects enabled flags, daily win caps, remaining daily budget, and weighted rolls', () => {
    const prizes: DailyShakePrizeConfig[] = [
      { id: 'p_zero', label: 'No Cash Prize', cashAmountCents: 0, probabilityWeight: 50, dailyWinCap: 0, isEnabled: true },
      { id: 'p_small', label: '$1 Cash', cashAmountCents: 100, probabilityWeight: 30, dailyWinCap: 2, isEnabled: true },
      { id: 'p_big', label: '$50 Grand', cashAmountCents: 5000, probabilityWeight: 20, dailyWinCap: 1, isEnabled: true },
      { id: 'p_disabled', label: '$100 Disabled', cashAmountCents: 10000, probabilityWeight: 100, dailyWinCap: 0, isEnabled: false },
    ];

    // Disabled prize is never selected; roll 0 hits p_zero (weights: 5000, 3000, 2000)
    const first = selectDailyShakePrize({
      prizes,
      remainingBudgetCents: 50000,
      randomIntFn: () => 0,
    });
    expect(first.id).toBe('p_zero');

    // Roll inside p_small band [5000..7999]
    const second = selectDailyShakePrize({
      prizes,
      remainingBudgetCents: 50000,
      randomIntFn: () => 6000,
    });
    expect(second.id).toBe('p_small');

    // Roll inside p_big band [8000..9999]
    const third = selectDailyShakePrize({
      prizes,
      remainingBudgetCents: 50000,
      randomIntFn: () => 9500,
    });
    expect(third.id).toBe('p_big');

    // When remainingBudgetCents is below $50 (e.g. $5 = 500c), p_big is excluded
    const budgetCapped = selectDailyShakePrize({
      prizes,
      remainingBudgetCents: 500,
      randomIntFn: (max) => max - 1,
    });
    expect(budgetCapped.id).toBe('p_small');
    expect(budgetCapped.cashAmountCents).toBeLessThanOrEqual(500);

    // When p_small has reached its dailyWinCap (2), and budget is 500c, only p_zero remains
    const capReached = selectDailyShakePrize({
      prizes,
      remainingBudgetCents: 500,
      prizeWinsToday: { p_small: 2 },
      randomIntFn: (max) => max - 1,
    });
    expect(capReached.id).toBe('p_zero');
    expect(capReached.cashAmountCents).toBe(0);

    // If all prizes exceed remaining budget (e.g. only paid prizes and $0 remaining budget), returns $0 fallback
    const paidOnly: DailyShakePrizeConfig[] = [
      { id: 'only_paid', label: '$5 Prize', cashAmountCents: 500, probabilityWeight: 100, dailyWinCap: 0, isEnabled: true },
    ];
    const exhausted = selectDailyShakePrize({
      prizes: paidOnly,
      remainingBudgetCents: 0,
    });
    expect(exhausted.cashAmountCents).toBe(0);
    expect(exhausted.id).toBe('shake_budget_exhausted');
  });

  it('2. normalizeDailyShakeConfig clamps participation limits, budget, and falls back to default prizes when empty', () => {
    const normalized = normalizeDailyShakeConfig({
      isEnabled: true,
      dailyParticipationLimitPerUser: 99,
      dailyRewardBudgetCents: -500,
      timezone: 'America/New_York',
      prizes: [],
    });
    expect(normalized.dailyParticipationLimitPerUser).toBe(20);
    expect(normalized.dailyRewardBudgetCents).toBe(0);
    expect(normalized.timezone).toBe('America/New_York');
    expect(normalized.prizes.length).toBe(DEFAULT_DAILY_SHAKE_PRIZES.length);

    const minClamped = normalizeDailyShakeConfig({
      isEnabled: false,
      dailyParticipationLimitPerUser: 0,
      dailyRewardBudgetCents: 15000,
      prizes: [{ id: 'a', label: 'Test', cashAmountCents: -10, probabilityWeight: -5, dailyWinCap: -2, isEnabled: true }],
    });
    expect(minClamped.isEnabled).toBe(false);
    expect(minClamped.dailyParticipationLimitPerUser).toBe(1);
    expect(minClamped.prizes[0].cashAmountCents).toBe(0);
    expect(minClamped.prizes[0].probabilityWeight).toBe(0);
    expect(minClamped.prizes[0].dailyWinCap).toBe(0);
  });

  it('3. signRewardReceipt creates deterministic 64-hex HMAC-SHA256 receipts', () => {
    const sigA = signRewardReceipt('entry_1|uid_1|prize_1|500|1700000000');
    const sigB = signRewardReceipt('entry_1|uid_1|prize_1|500|1700000000');
    const sigC = signRewardReceipt('entry_1|uid_1|prize_1|5000|1700000000');
    expect(sigA).toMatch(/^[0-9a-f]{64}$/);
    expect(sigA).toBe(sigB);
    expect(sigA).not.toBe(sigC);
  });

  it('4. Server reward endpoints enforce Firebase Bearer authentication and reject unauthenticated or forged tokens', async () => {
    const endpoints = [
      { path: '/api/rewards/membership-payment', body: { requestedTier: 'BRONZE', amountCents: 500000, paymentMethod: 'bank_transfer', paymentReference: 'REF123' } },
      { path: '/api/rewards/daily-checkin', body: {} },
      { path: '/api/rewards/daily-shake', body: {} },
    ];

    for (const ep of endpoints) {
      const noAuth = await apiJson(ep.path, { method: 'POST', body: ep.body });
      expect(noAuth.status).toBe(401);

      const badToken = await apiJson(ep.path, {
        method: 'POST',
        token: 'forged.invalid.jwt',
        body: ep.body,
      });
      expect(badToken.status).toBe(401);
    }
  });

  it('5. firestore.rules preserves immutable history and restricts membership approvals, config, and cash credits to Super Admin', () => {
    const rulesText = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');

    // All new financial/reward collections exist
    expect(rulesText).toContain('match /membershipPayments/{paymentId}');
    expect(rulesText).toContain('match /dailyShakeConfig/{configId}');
    expect(rulesText).toContain('match /dailyShakeEntries/{entryId}');
    expect(rulesText).toContain('match /rewardTransactions/{txId}');

    // Super Admin authority on dailyShakeConfig, membershipPayments update, and rewardTransactions update
    expect(rulesText).toMatch(/match \/dailyShakeConfig\/\{configId\}[\s\S]*?isAdmin\(\) && isSuperAdmin\(\)/);
    expect(rulesText).toMatch(/match \/membershipPayments\/\{paymentId\}[\s\S]*?allow update: if isValidId\(paymentId\) && isAdmin\(\) && isSuperAdmin\(\)/);
    expect(rulesText).toMatch(/match \/rewardTransactions\/\{txId\}[\s\S]*?allow update: if isValidId\(txId\) && isAdmin\(\) && isSuperAdmin\(\)/);

    // Customers cannot self-approve membership payments or self-credit cash rewards on creation
    expect(rulesText).toContain("incoming().status == 'pending'");
    expect(rulesText).toContain("incoming().creditStatus in ['pending_authorization', 'zero_reward', 'no_prize']");

    // Existing customer reward/financial history cannot be deleted
    for (const col of ['membershipPayments', 'dailyCheckIns', 'dailyShakeEntries', 'rewardTransactions', 'trustPremiumHistory', 'transactions']) {
      const blockRegex = new RegExp(`match /${col}/\\{[^}]+\\}[\\s\\S]*?allow delete: if false;`);
      expect(rulesText).toMatch(blockRegex);
    }
  });
});
