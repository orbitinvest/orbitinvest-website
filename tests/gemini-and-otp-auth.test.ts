import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { normalizeGeminiContents } from '../server/aiService';
import { resolveOrbitInvestFromAddress } from '../server/emailService';
import { INITIAL_ADMIN_EMAIL, resolveServerAdminRole } from '../server/firebaseAuthVerify';
import { createApiRouter } from '../server/routes';
import {
  clearEmailOtpCooldownForTesting,
  createServerEmailVerificationProof,
  createStatelessOtpChallenge,
  verifyServerEmailVerificationProof,
  verifyStatelessOtpChallenge,
} from '../server/security';

async function withTestServer<T>(
  fn: (baseUrl: string, realFetch: typeof globalThis.fetch) => Promise<T>
): Promise<T> {
  const realFetch = globalThis.fetch.bind(globalThis);
  const app = express();
  app.use(express.json());
  app.use('/api', createApiRouter());

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    return await fn(baseUrl, realFetch);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe('Gemini API Multi-Turn History Normalization', () => {
  it('builds a clean single-user turn on the first message', () => {
    const contents = normalizeGeminiContents([], 'What is ORBITINVEST?');
    expect(contents).toEqual([
      { role: 'user', parts: [{ text: 'What is ORBITINVEST?' }] },
    ]);
  });

  it('strictly alternates user and model turns on the 2nd, 3rd, and subsequent messages', () => {
    const contents = normalizeGeminiContents(
      [
        { role: 'user', content: 'Hello' },
        { role: 'assistant', content: 'Hello! How can I help?' },
        { role: 'user', content: 'Tell me about Tesla plans' },
        { role: 'assistant', content: 'ORBITINVEST offers TSLA-focused plans.' },
      ],
      'What are the minimum amounts?'
    );

    expect(contents.map((c) => c.role)).toEqual(['user', 'model', 'user', 'model', 'user']);
    for (const turn of contents) {
      expect(turn.parts.length).toBeGreaterThan(0);
      expect(turn.parts[0].text.trim().length).toBeGreaterThan(0);
    }
  });

  it('recovers from orphaned user turns, leading model turns, empty parts, and ignores system role in history', () => {
    const contents = normalizeGeminiContents(
      [
        { role: 'system', content: 'Should never enter contents' },
        { role: 'assistant', content: 'Leading model greeting' },
        { role: 'user', content: '   ' },
        { role: 'user', content: 'First real question' },
        { role: 'user', content: 'Unanswered follow-up after failed call' },
      ],
      'Second message after retry'
    );

    expect(contents).toEqual([
      { role: 'user', parts: [{ text: 'Second message after retry' }] },
    ]);
  });

  it('merges consecutive same-role turns and never produces consecutive user messages before appending the new prompt', () => {
    const contents = normalizeGeminiContents(
      [
        { role: 'user', content: 'Q1 part A' },
        { role: 'user', content: 'Q1 part B' },
        { role: 'assistant', content: 'A1' },
        { role: 'model', content: 'A1 continued' },
        { role: 'user', content: 'Orphaned failed Q2' },
      ],
      'Fresh Q2'
    );

    expect(contents.map((c) => c.role)).toEqual(['user', 'model', 'user']);
    expect(contents[0].parts[0].text).toContain('Q1 part A');
    expect(contents[0].parts[0].text).toContain('Q1 part B');
    expect(contents[1].parts[0].text).toContain('A1');
    expect(contents[1].parts[0].text).toContain('A1 continued');
    expect(contents[2].parts[0].text).toBe('Fresh Q2');
  });
});

describe('ORBITINVEST Resend Email Sender & 6-Digit OTP Verification System', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    clearEmailOtpCooldownForTesting();
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it('always displays ORBITINVEST as the sender name and strips Aurelia Capital', () => {
    expect(resolveOrbitInvestFromAddress('Aurelia Capital <no-reply@orbitinvest.io>')).toBe(
      'ORBITINVEST <no-reply@orbitinvest.io>'
    );
    expect(resolveOrbitInvestFromAddress('verify@orbitinvest.com')).toBe(
      'ORBITINVEST <verify@orbitinvest.com>'
    );
    expect(resolveOrbitInvestFromAddress('')).toBe('ORBITINVEST <no-reply@orbitinvest.io>');
    expect(resolveOrbitInvestFromAddress('Aurelia Capital <team@custom.org>')).not.toMatch(/aurelia/i);
  });

  it('has removed Firebase email verification link calls from registration code', () => {
    const fbAuthSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/firebaseAuth.ts'), 'utf8');
    const authModalSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/AuthModal.tsx'), 'utf8');
    expect(fbAuthSrc).not.toContain('sendEmailVerification');
    expect(authModalSrc).not.toContain('firebaseResendEmailVerification');
    expect(authModalSrc).not.toContain('Click the verification link sent by Firebase Authentication');
  });

  it('returns HTTP 503 when Resend/SMTP is not configured rather than silently claiming sent', async () => {
    delete process.env.RESEND_API_KEY;
    delete process.env.SMTP_HOST;
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASS;

    await withTestServer(async (baseUrl, realFetch) => {
      const statusResp = await realFetch(`${baseUrl}/api/auth/status`);
      const statusBody = (await statusResp.json()) as Record<string, unknown>;
      expect(statusResp.status).toBe(200);
      expect(statusBody.registrationVerificationMethod).toBe('six_digit_otp');
      expect(statusBody.emailSenderName).toBe('ORBITINVEST');
      expect(statusBody.emailDeliveryConfigured).toBe(false);

      const sendResp = await realFetch(`${baseUrl}/api/auth/send-verification-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'test-unconfigured@example.com', fullName: 'Test Investor' }),
      });
      const sendBody = (await sendResp.json()) as Record<string, unknown>;
      expect(sendResp.status).toBe(503);
      expect(sendBody.code).toBe('email_transport_not_configured');
    });
  });

  it('completes full registration 6-digit OTP send, cooldown, attempt limit, verification, and replay protection via Resend', async () => {
    process.env.RESEND_API_KEY = 're_test_simulated_key_for_unit_test';
    process.env.EMAIL_FROM = 'Aurelia Capital <no-reply@orbitinvest.io>';

    await withTestServer(async (baseUrl, realFetch) => {
      let capturedPayload: { from?: string; to?: string[]; subject?: string; text?: string; html?: string } | null = null;
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
        if (String(url) === 'https://api.resend.com/emails') {
          capturedPayload = JSON.parse(String(init?.body || '{}'));
          return new Response(JSON.stringify({ id: 're_msg_12345' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return realFetch(url, init);
      });

      const testEmail = 'test-customer-otp@orbitinvest.test';

      // 1. Automatically send 6-digit verification code on registration
      const sendResp = await realFetch(`${baseUrl}/api/auth/send-verification-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: testEmail, fullName: 'Test Customer', language: 'en' }),
      });
      const sendBody = (await sendResp.json()) as Record<string, unknown>;

      expect(sendResp.status).toBe(200);
      expect(sendBody.sent).toBe(true);
      expect(sendBody.deliveredVia).toBe('resend');
      expect(sendBody.challengeToken).toBeTruthy();
      expect(sendBody.expiresInSeconds).toBe(900);
      expect(sendBody.resendCooldownSeconds).toBe(30);
      expect(sendBody.maxAttempts).toBe(5);
      expect(fetchSpy).toHaveBeenCalled();

      // Verify Resend email payload sender is ORBITINVEST (not Aurelia Capital) and contains 6-digit code
      expect(capturedPayload?.from).toBe('ORBITINVEST <no-reply@orbitinvest.io>');
      expect(capturedPayload?.from).not.toMatch(/aurelia/i);
      expect(capturedPayload?.html).not.toMatch(/aurelia/i);
      expect(capturedPayload?.text).not.toMatch(/aurelia/i);
      const codeMatch = String(capturedPayload?.text || '').match(/\b(\d{6})\b/);
      expect(codeMatch).not.toBeNull();
      const dispatchedCode = codeMatch![1];

      // 2. Resend cooldown prevents immediate spam resend
      const resendResp = await realFetch(`${baseUrl}/api/auth/send-verification-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: testEmail, fullName: 'Test Customer' }),
      });
      const resendBody = (await resendResp.json()) as Record<string, unknown>;
      expect(resendResp.status).toBe(429);
      expect(Number(resendBody.retryAfterSeconds)).toBeGreaterThan(0);

      // 3. Wrong code decrements remaining attempts cleanly
      const wrongCode = dispatchedCode === '000000' ? '111111' : '000000';
      const wrongResp = await realFetch(`${baseUrl}/api/auth/verify-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: testEmail,
          code: wrongCode,
          challengeToken: sendBody.challengeToken,
        }),
      });
      const wrongBody = (await wrongResp.json()) as Record<string, unknown>;
      expect(wrongResp.status).toBe(400);
      expect(wrongBody.attemptsRemaining).toBe(4);
      expect(wrongBody.locked).toBe(false);

      // 4. Correct 6-digit code verifies successfully
      const okResp = await realFetch(`${baseUrl}/api/auth/verify-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: testEmail,
          code: dispatchedCode,
          challengeToken: sendBody.challengeToken,
        }),
      });
      const okBody = (await okResp.json()) as Record<string, unknown>;
      expect(okResp.status).toBe(200);
      expect(okBody.verified).toBe(true);
      expect(okBody.verifiedToken).toBeTruthy();

      // 5. Replay of already-used code is rejected
      const replayResp = await realFetch(`${baseUrl}/api/auth/verify-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: testEmail,
          code: dispatchedCode,
          challengeToken: sendBody.challengeToken,
        }),
      });
      const replayBody = (await replayResp.json()) as Record<string, unknown>;
      expect(replayResp.status).toBe(400);
      expect(String(replayBody.error)).toMatch(/already been used/i);
    });
  });

  it('locks out OTP challenge after 5 failed verification attempts and propagates Resend delivery failures', async () => {
    const challenge = createStatelessOtpChallenge({
      email: 'lockout-test@orbitinvest.test',
      purpose: 'verification',
      ttlSeconds: 300,
    });
    const wrongCode = challenge.code === '999999' ? '888888' : '999999';

    for (let i = 1; i <= 5; i++) {
      const res = verifyStatelessOtpChallenge({
        email: 'lockout-test@orbitinvest.test',
        purpose: 'verification',
        code: wrongCode,
        challengeToken: challenge.challengeToken,
      });
      expect(res.valid).toBe(false);
      expect(res.attemptsRemaining).toBe(5 - i);
      expect(res.locked).toBe(i === 5);
    }

    // Even the real code is rejected after 5 failed attempts
    const afterLock = verifyStatelessOtpChallenge({
      email: 'lockout-test@orbitinvest.test',
      purpose: 'verification',
      code: challenge.code,
      challengeToken: challenge.challengeToken,
    });
    expect(afterLock.valid).toBe(false);
    expect(afterLock.locked).toBe(true);

    // Verify Resend error propagates as HTTP 502 instead of false 200
    process.env.RESEND_API_KEY = 're_test_invalid_domain_key';
    process.env.EMAIL_FROM = 'ORBITINVEST <no-reply@unverified-domain.test>';

    await withTestServer(async (baseUrl, realFetch) => {
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
        if (String(url) === 'https://api.resend.com/emails') {
          return new Response(
            JSON.stringify({ message: 'The unverified-domain.test domain is not verified.' }),
            { status: 403, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return realFetch(url, init);
      });

      const failResp = await realFetch(`${baseUrl}/api/auth/send-verification-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'resend-error-check@orbitinvest.test', fullName: 'Test User' }),
      });
      const failBody = (await failResp.json()) as Record<string, unknown>;
      expect(failResp.status).toBe(502);
      expect(failBody.code).toBe('email_delivery_failed');
      expect(String(failBody.error)).toContain('not verified');
    });
  });

  it('enforces server-signed HMAC OTP verification proofs and blocks forged client proofs', () => {
    const uid = 'cust_otp_uid_001';
    const email = 'investor@orbitinvest.test';
    const genuineProof = createServerEmailVerificationProof(uid, email);

    expect(genuineProof).toMatch(/^v1\.[0-9a-f]{64}$/);
    expect(verifyServerEmailVerificationProof(uid, email, genuineProof)).toBe(true);
    // Case-insensitive email matching still verifies
    expect(verifyServerEmailVerificationProof(uid, 'INVESTOR@ORBITINVEST.TEST', genuineProof)).toBe(true);
    // Forged synthetic proof matching regex MUST fail HMAC check
    expect(verifyServerEmailVerificationProof(uid, email, `v1.${'a'.repeat(64)}`)).toBe(false);
    // Proof stolen from another UID or email MUST fail
    expect(verifyServerEmailVerificationProof('other_uid', email, genuineProof)).toBe(false);
    expect(verifyServerEmailVerificationProof(uid, 'other@orbitinvest.test', genuineProof)).toBe(false);
    // Non-string / malformed values MUST fail
    expect(verifyServerEmailVerificationProof(uid, email, true)).toBe(false);
    expect(verifyServerEmailVerificationProof(uid, email, '')).toBe(false);
  });

  it('protects POST /api/public/market/sync and GET /api/auth/verification-status from unauthenticated callers', async () => {
    await withTestServer(async (baseUrl, realFetch) => {
      const syncResp = await realFetch(`${baseUrl}/api/public/market/sync`, { method: 'POST' });
      expect(syncResp.status).toBe(401);

      const statusResp = await realFetch(`${baseUrl}/api/auth/verification-status`, { method: 'GET' });
      expect(statusResp.status).toBe(401);
    });
  });

  it('requires active admins/{uid} allowlist status in resolveServerAdminRole (no email-only bypass)', async () => {
    const baseClaims = {
      uid: 'admin_test_uid',
      email: INITIAL_ADMIN_EMAIL,
      emailVerified: true,
      admin: false,
      superAdmin: false,
    };

    // 1. Revoked admin doc MUST be denied even for bootstrap email
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          fields: {
            uid: { stringValue: 'admin_test_uid' },
            email: { stringValue: INITIAL_ADMIN_EMAIL },
            role: { stringValue: 'super_admin' },
            status: { stringValue: 'revoked' },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    const revokedRes = await resolveServerAdminRole(baseClaims, 'fake.jwt.token');
    expect(revokedRes).toEqual({ isAdmin: false, isSuperAdmin: false, role: null });

    // 2. Missing admin doc (404) MUST be denied even for bootstrap email
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { message: 'Not found' } }), { status: 404 })
    );
    const missingRes = await resolveServerAdminRole(baseClaims, 'fake.jwt.token');
    expect(missingRes).toEqual({ isAdmin: false, isSuperAdmin: false, role: null });

    // 3. Active super_admin doc MUST be granted super_admin
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          fields: {
            uid: { stringValue: 'admin_test_uid' },
            email: { stringValue: INITIAL_ADMIN_EMAIL },
            role: { stringValue: 'super_admin' },
            status: { stringValue: 'active' },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    const activeRes = await resolveServerAdminRole(baseClaims, 'fake.jwt.token');
    expect(activeRes).toEqual({ isAdmin: true, isSuperAdmin: true, role: 'super_admin' });
  });

  it('registers all 3 governed assistants (orbit_ai, orbit_intelligence, orbit_admin_copilot) and enforces strict RBAC', async () => {
    await withTestServer(async (baseUrl, realFetch) => {
      const statusResp = await realFetch(`${baseUrl}/api/ai/status`);
      const statusBody = (await statusResp.json()) as {
        assistants?: Array<{ key: string }>;
      };
      expect(statusResp.status).toBe(200);
      const keys = (statusBody.assistants || []).map((a) => a.key);
      expect(keys).toEqual(['orbit_ai', 'orbit_intelligence', 'orbit_admin_copilot']);

      // Unauthenticated request to orbit_intelligence MUST be rejected with 401 or 403
      const orbitIntelUnauth = await realFetch(`${baseUrl}/api/ai/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assistantKey: 'orbit_intelligence', message: 'Summarize Tesla filings' }),
      });
      expect([401, 403]).toContain(orbitIntelUnauth.status);

      // Unauthenticated request to orbit_admin_copilot MUST be rejected with 403
      const copilotUnauthResp = await realFetch(`${baseUrl}/api/ai/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assistantKey: 'orbit_admin_copilot', message: 'Hello' }),
      });
      expect(copilotUnauthResp.status).toBe(403);

      // Sandbox mode MUST be rejected for non-Super Admin callers with 403
      const sandboxUnauthResp = await realFetch(`${baseUrl}/api/ai/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assistantKey: 'orbit_ai', message: 'Hello', sandboxMode: true }),
      });
      expect(sandboxUnauthResp.status).toBe(403);
    });
  });
});
