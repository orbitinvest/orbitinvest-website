import crypto from 'node:crypto';
import path from 'node:path';
import jwt from 'jsonwebtoken';

export function isProductionMode(): boolean {
  return process.env.NODE_ENV === 'production';
}

let cachedEphemeralSecret: string | null = null;

export function resolveAppSecret(): string {
  const envSecret = (process.env.APP_SECRET || process.env.JWT_SECRET || '').trim();
  if (isProductionMode()) {
    if (envSecret.length >= 32) {
      return envSecret;
    }
    // Fail safe or use ephemeral per-instance secret if unset in preview prod container
    if (!cachedEphemeralSecret) {
      cachedEphemeralSecret = crypto.randomBytes(32).toString('hex');
    }
    return cachedEphemeralSecret;
  }

  if (envSecret.length >= 16) {
    return envSecret;
  }

  if (!cachedEphemeralSecret) {
    cachedEphemeralSecret = crypto.randomBytes(32).toString('hex');
  }
  return cachedEphemeralSecret;
}

export function validateProductionSecurityEnvironment(): void {
  if (!isProductionMode()) return;
  const envSecret = (process.env.APP_SECRET || process.env.JWT_SECRET || '').trim();
  if (!envSecret) {
    console.warn(
      'Security notice: APP_SECRET is not configured in production. Set a persistent 32+ character APP_SECRET so OTP verification proofs remain valid across restarts.'
    );
  } else if (envSecret.length < 32) {
    console.warn('Security notice: APP_SECRET should be at least 32 characters in production.');
  }
}

export function generateSixDigitCode(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export type OtpChallengePurpose = 'verification' | 'password_reset';

interface OtpChallengeJwt {
  typ: 'oi_otp_challenge';
  nonce: string;
  email: string;
  purpose: OtpChallengePurpose;
  digest: string;
}

interface OtpProofJwt {
  typ: 'oi_otp_verified';
  nonce: string;
  email: string;
  purpose: OtpChallengePurpose;
}

interface NonceAttemptState {
  attempts: number;
  expiresAtMs: number;
  consumed: boolean;
}

export const MAX_OTP_ATTEMPTS = 5;
export const OTP_RESEND_COOLDOWN_SECONDS = 30;
const MAX_OTP_SENDS_PER_EMAIL_PER_HOUR = 8;

const otpNonceMap = new Map<string, NonceAttemptState>();
const emailOtpResendMap = new Map<
  string,
  { lastSentAtMs: number; hourlyTimestamps: number[] }
>();

export function checkEmailOtpResendCooldown(
  email: string,
  cooldownSeconds = OTP_RESEND_COOLDOWN_SECONDS
): { allowed: boolean; retryAfterSeconds: number; reason?: string } {
  const normalized = email.trim().toLowerCase();
  const nowMs = Date.now();
  const entry = emailOtpResendMap.get(normalized);
  if (!entry) {
    return { allowed: true, retryAfterSeconds: 0 };
  }

  const recentHour = entry.hourlyTimestamps.filter((t) => nowMs - t < 3_600_000);
  entry.hourlyTimestamps = recentHour;

  if (recentHour.length >= MAX_OTP_SENDS_PER_EMAIL_PER_HOUR) {
    const oldest = recentHour[0] || nowMs;
    const retryAfterSeconds = Math.max(1, Math.ceil((3_600_000 - (nowMs - oldest)) / 1000));
    return {
      allowed: false,
      retryAfterSeconds,
      reason: 'Too many verification codes sent to this email address. Please wait before requesting another code.',
    };
  }

  const elapsedMs = nowMs - entry.lastSentAtMs;
  const cooldownMs = cooldownSeconds * 1000;
  if (elapsedMs < cooldownMs) {
    const retryAfterSeconds = Math.max(1, Math.ceil((cooldownMs - elapsedMs) / 1000));
    return {
      allowed: false,
      retryAfterSeconds,
      reason: `Please wait ${retryAfterSeconds}s before requesting a new verification code.`,
    };
  }

  return { allowed: true, retryAfterSeconds: 0 };
}

export function recordEmailOtpDispatch(email: string): void {
  const normalized = email.trim().toLowerCase();
  const nowMs = Date.now();
  const existing = emailOtpResendMap.get(normalized);
  const recentHour = (existing?.hourlyTimestamps || []).filter((t) => nowMs - t < 3_600_000);
  recentHour.push(nowMs);
  emailOtpResendMap.set(normalized, {
    lastSentAtMs: nowMs,
    hourlyTimestamps: recentHour,
  });
}

export function clearEmailOtpCooldownForTesting(email?: string): void {
  if (email) {
    emailOtpResendMap.delete(email.trim().toLowerCase());
  } else {
    emailOtpResendMap.clear();
  }
}

function pruneOtpMap(nowMs: number): void {
  if (otpNonceMap.size < 200) return;
  for (const [key, state] of otpNonceMap.entries()) {
    if (nowMs > state.expiresAtMs + 60_000) {
      otpNonceMap.delete(key);
    }
  }
}

function computeOtpDigest(email: string, purpose: OtpChallengePurpose, code: string, nonce: string): string {
  const normalizedEmail = email.trim().toLowerCase();
  const normalizedCode = code.replace(/\D/g, '');
  return crypto
    .createHmac('sha256', resolveAppSecret())
    .update(`${nonce}|${normalizedEmail}|${purpose}|${normalizedCode}`)
    .digest('hex');
}

export function createStatelessOtpChallenge(params: {
  email: string;
  purpose: OtpChallengePurpose;
  ttlSeconds?: number;
}): { code: string; challengeToken: string; expiresInSeconds: number } {
  const ttlSeconds = Math.max(60, Math.min(1800, params.ttlSeconds ?? 900));
  const code = generateSixDigitCode();
  const nonce = crypto.randomUUID();
  const normalizedEmail = params.email.trim().toLowerCase();
  const digest = computeOtpDigest(normalizedEmail, params.purpose, code, nonce);

  const nowMs = Date.now();
  pruneOtpMap(nowMs);
  otpNonceMap.set(nonce, {
    attempts: 0,
    expiresAtMs: nowMs + ttlSeconds * 1000,
    consumed: false,
  });

  const payload: OtpChallengeJwt = {
    typ: 'oi_otp_challenge',
    nonce,
    email: normalizedEmail,
    purpose: params.purpose,
    digest,
  };

  const challengeToken = jwt.sign(payload, resolveAppSecret(), {
    expiresIn: ttlSeconds,
  });

  return {
    code,
    challengeToken,
    expiresInSeconds: ttlSeconds,
  };
}

export function verifyStatelessOtpChallenge(params: {
  email: string;
  purpose: OtpChallengePurpose;
  code: string;
  challengeToken: string;
}): {
  valid: boolean;
  verifiedToken?: string;
  error?: string;
  attemptsRemaining?: number;
  maxAttempts?: number;
  expired?: boolean;
  locked?: boolean;
} {
  const normalizedEmail = params.email.trim().toLowerCase();
  const cleanCode = params.code.replace(/\D/g, '');
  if (!/^\d{6}$/.test(cleanCode)) {
    return {
      valid: false,
      error: 'Please enter a valid 6-digit verification code.',
      maxAttempts: MAX_OTP_ATTEMPTS,
    };
  }

  let decoded: OtpChallengeJwt;
  try {
    decoded = jwt.verify(params.challengeToken, resolveAppSecret()) as OtpChallengeJwt;
  } catch (err) {
    const isExpired = err instanceof Error && err.name === 'TokenExpiredError';
    return {
      valid: false,
      expired: isExpired,
      error: isExpired
        ? 'Your 6-digit verification code has expired. Please request a new code.'
        : 'Verification session is invalid or expired. Please request a new 6-digit code.',
      maxAttempts: MAX_OTP_ATTEMPTS,
    };
  }

  if (
    !decoded ||
    decoded.typ !== 'oi_otp_challenge' ||
    decoded.email !== normalizedEmail ||
    decoded.purpose !== params.purpose ||
    !decoded.nonce ||
    !decoded.digest
  ) {
    return {
      valid: false,
      error: 'Verification challenge does not match this account.',
      maxAttempts: MAX_OTP_ATTEMPTS,
    };
  }

  const state = otpNonceMap.get(decoded.nonce);
  if (state?.consumed) {
    return {
      valid: false,
      error: 'This verification code has already been used. Please request a new one.',
      attemptsRemaining: 0,
      maxAttempts: MAX_OTP_ATTEMPTS,
    };
  }
  if (state && state.attempts >= MAX_OTP_ATTEMPTS) {
    return {
      valid: false,
      locked: true,
      attemptsRemaining: 0,
      maxAttempts: MAX_OTP_ATTEMPTS,
      error: 'Maximum verification attempts exceeded. Please request a new 6-digit code.',
    };
  }

  const actualHex = computeOtpDigest(normalizedEmail, params.purpose, cleanCode, decoded.nonce);
  const actualBuf = Buffer.from(actualHex, 'hex');
  const expectedBuf = Buffer.from(decoded.digest, 'hex');

  const matches =
    actualBuf.length === expectedBuf.length && crypto.timingSafeEqual(actualBuf, expectedBuf);

  if (!matches) {
    let nextAttempts = 1;
    if (state) {
      state.attempts += 1;
      nextAttempts = state.attempts;
    } else {
      otpNonceMap.set(decoded.nonce, {
        attempts: 1,
        expiresAtMs: Date.now() + 900_000,
        consumed: false,
      });
    }
    const attemptsRemaining = Math.max(0, MAX_OTP_ATTEMPTS - nextAttempts);
    return {
      valid: false,
      attemptsRemaining,
      maxAttempts: MAX_OTP_ATTEMPTS,
      locked: attemptsRemaining === 0,
      error:
        attemptsRemaining > 0
          ? `Incorrect 6-digit verification code. ${attemptsRemaining} attempt${attemptsRemaining === 1 ? '' : 's'} remaining.`
          : 'Maximum verification attempts exceeded. Please request a new 6-digit code.',
    };
  }

  if (state) {
    state.consumed = true;
  } else {
    otpNonceMap.set(decoded.nonce, {
      attempts: 1,
      expiresAtMs: Date.now() + 900_000,
      consumed: true,
    });
  }

  const proofPayload: OtpProofJwt = {
    typ: 'oi_otp_verified',
    nonce: decoded.nonce,
    email: normalizedEmail,
    purpose: params.purpose,
  };
  const verifiedToken = jwt.sign(proofPayload, resolveAppSecret(), { expiresIn: '15m' });
  return { valid: true, verifiedToken, attemptsRemaining: MAX_OTP_ATTEMPTS, maxAttempts: MAX_OTP_ATTEMPTS };
}

export const EMAIL_OTP_PROOF_REGEX = /^v1\.[0-9a-f]{64}$/;

/**
 * Generates a server-signed HMAC-SHA256 verification attestation bound to (uid, email).
 * Because APP_SECRET only exists on the server, neither browsers nor client SDKs can forge this proof.
 */
export function createServerEmailVerificationProof(uid: string, email: string): string {
  const normalizedUid = uid.trim();
  const normalizedEmail = email.trim().toLowerCase();
  const digest = crypto
    .createHmac('sha256', resolveAppSecret())
    .update(`orbit_email_otp_verified_v1|${normalizedUid}|${normalizedEmail}`)
    .digest('hex');
  return `v1.${digest}`;
}

/**
 * Verifies a persisted `emailVerificationProof` against the server-only HMAC-SHA256 secret
 * using constant-time comparison. Rejects forged, malformed, or cross-account proofs.
 */
export function verifyServerEmailVerificationProof(
  uid: string,
  email: string,
  proof: unknown
): boolean {
  if (typeof proof !== 'string' || !EMAIL_OTP_PROOF_REGEX.test(proof)) {
    return false;
  }
  const normalizedUid = uid.trim();
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedUid || !normalizedEmail) {
    return false;
  }
  const expected = createServerEmailVerificationProof(normalizedUid, normalizedEmail);
  const actualBuf = Buffer.from(proof, 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');
  return actualBuf.length === expectedBuf.length && crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function verifyMagicBytes(buffer: Buffer, mimetype: string): boolean {
  if (buffer.length < 4) return false;
  if (mimetype === 'image/png') {
    return buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  }
  if (mimetype === 'image/jpeg' || mimetype === 'image/jpg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimetype === 'image/webp') {
    return (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  if (mimetype === 'application/pdf') {
    return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  }
  return false;
}

export function resolveSafePath(baseDir: string, filename: string): string | null {
  if (!filename || typeof filename !== 'string') return null;
  const cleanName = path.basename(filename);
  if (cleanName !== filename) return null;
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, cleanName);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    return null;
  }
  return resolvedTarget;
}
