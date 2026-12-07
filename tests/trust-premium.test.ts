import http from 'node:http';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  determineQualifiedTierFromCents,
  formatCalendarDateInTz,
  getSecondsUntilNextCalendarDay,
  shiftCalendarDate,
} from '../src/lib/orbitMath';
import {
  createStatelessOtpChallenge,
  verifyStatelessOtpChallenge,
} from '../server/security';
import { createApiRouter } from '../server/routes';

let httpServer: http.Server;
let baseUrl = '';

async function apiJson(
  urlPath: string,
  opts: { method?: string; token?: string; body?: unknown } = {}
): Promise<{ status: number; body: any; rawText: string }> {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method: opts.method || 'GET',
    headers: {
      ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const rawText = await res.text();
  let parsed: any = null;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    parsed = null;
  }
  return { status: res.status, body: parsed, rawText };
}

describe('ORBITINVEST TRUST PREMIUM, ORBIT XP Calendar, Stateless OTP & Public API Suite', () => {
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

  it('1. Trust Premium tier qualification strictly honors Bronze ($5k), Silver ($25k), Gold ($100k) and feature switches', () => {
    const cfg = {
      isEnabled: true,
      bronzeEnabled: true,
      silverEnabled: true,
      goldEnabled: true,
      bronzeThresholdCents: 500_000,
      silverThresholdCents: 2_500_000,
      goldThresholdCents: 10_000_000,
    };

    expect(determineQualifiedTierFromCents(0, cfg)).toBe('NONE');
    expect(determineQualifiedTierFromCents(499_999, cfg)).toBe('NONE');
    expect(determineQualifiedTierFromCents(500_000, cfg)).toBe('BRONZE');
    expect(determineQualifiedTierFromCents(2_500_000, cfg)).toBe('SILVER');
    expect(determineQualifiedTierFromCents(10_000_000, cfg)).toBe('GOLD');

    // Disabled Trust Premium returns NONE regardless of balance
    expect(determineQualifiedTierFromCents(50_000_000, { ...cfg, isEnabled: false })).toBe('NONE');
    // Disabled Silver falls back to Bronze
    expect(determineQualifiedTierFromCents(3_000_000, { ...cfg, silverEnabled: false })).toBe('BRONZE');
  });

  it('2. Daily Check-in calendar date & timezone shifting compute exact rollover seconds', () => {
    const utcNow = new Date('2026-10-04T16:00:00Z');
    expect(formatCalendarDateInTz(utcNow, 'America/New_York')).toBe('2026-10-04');
    expect(formatCalendarDateInTz(utcNow, 'Asia/Tokyo')).toBe('2026-10-05');

    expect(shiftCalendarDate('2026-10-05', -1)).toBe('2026-10-04');
    expect(shiftCalendarDate('2026-10-31', 1)).toBe('2026-11-01');

    const secsLeft = getSecondsUntilNextCalendarDay(new Date('2026-10-04T23:55:00Z'), 'UTC');
    expect(secsLeft).toBeGreaterThanOrEqual(299);
    expect(secsLeft).toBeLessThanOrEqual(301);
  });

  it('3. Stateless 6-digit Email OTP enforces verification, wrong-code rejection, and single-use consumption', async () => {
    const challenge = createStatelessOtpChallenge({
      email: 'investor@orbitinvest.online',
      purpose: 'verification',
      ttlSeconds: 600,
    });
    expect(challenge.code).toMatch(/^\d{6}$/);
    expect(challenge.challengeToken.length).toBeGreaterThan(20);

    // Wrong code fails via API
    const badRes = await apiJson('/api/auth/verify-otp', {
      method: 'POST',
      body: {
        email: 'investor@orbitinvest.online',
        code: '000000',
        challengeToken: challenge.challengeToken,
      },
    });
    if (challenge.code !== '000000') {
      expect(badRes.status).toBe(400);
    }

    // Valid code succeeds once and returns verified proof token
    const goodRes = await apiJson('/api/auth/verify-otp', {
      method: 'POST',
      body: {
        email: 'investor@orbitinvest.online',
        code: challenge.code,
        challengeToken: challenge.challengeToken,
      },
    });
    expect(goodRes.status).toBe(200);
    expect(goodRes.body.verified).toBe(true);
    expect(typeof goodRes.body.verifiedToken).toBe('string');

    // Replay of same challenge fails cleanly
    const replay = verifyStatelessOtpChallenge({
      email: 'investor@orbitinvest.online',
      purpose: 'verification',
      code: challenge.code,
      challengeToken: challenge.challengeToken,
    });
    expect(replay.valid).toBe(false);
    expect(replay.error).toMatch(/already been used/i);
  });

  it('4. Express auth status, AI status, and FX conversion endpoints respond cleanly', async () => {
    const authStatus = await apiJson('/api/auth/status');
    expect(authStatus.status).toBe(200);
    expect(authStatus.body.firebaseAuthEnabled).toBe(true);
    expect(authStatus.body.otpChallengeSupported).toBe(true);

    const aiStatus = await apiJson('/api/ai/status');
    expect(aiStatus.status).toBe(200);
    expect(typeof aiStatus.body.configured).toBe('boolean');

    const fxRates = await apiJson('/api/public/fx/rates');
    expect(fxRates.status).toBe(200);
    expect(Array.isArray(fxRates.body.rates)).toBe(true);

    const fx = await apiJson('/api/public/fx/convert?amount=100&from=USD&to=USD');
    expect(fx.status).toBe(200);
    expect(fx.body.convertedAmount).toBe(100);
  });
});
