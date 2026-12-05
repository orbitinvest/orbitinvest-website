import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';

const PORT = Number(process.env.PORT) || Number(process.env.APP_PORT) || 3000;

interface OtpChallenge {
  email: string;
  code: string;
  purpose: 'verify' | 'reset';
  expiresAt: number;
  attemptsRemaining: number;
}

const otpChallenges = new Map<string, OtpChallenge>();
const verifiedEmails = new Set<string>();
const OTP_MAX_ATTEMPTS = 5;

function isEmailDeliveryConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY);
}

async function sendOtpEmail(
  toEmail: string,
  code: string,
  purpose: 'verify' | 'reset',
  fullName?: string
): Promise<void> {
  const resendKey = process.env.RESEND_API_KEY;
  const emailFrom = process.env.EMAIL_FROM || 'ORBITINVEST <onboarding@resend.dev>';
  if (!resendKey) {
    throw new Error('RESEND_API_KEY is not configured in Render environment variables.');
  }

  const greeting = fullName ? `Hello ${fullName},` : 'Hello,';
  const title =
    purpose === 'reset' ? 'ORBITINVEST Password Recovery Code' : 'ORBITINVEST Verification Code';
  const prompt =
    purpose === 'reset'
      ? 'Use the 6-digit recovery verification code below to confirm your password reset:'
      : 'Use the 6-digit verification code below to verify your email address:';

  const html = `
    <div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;background:#0B152C;color:#F8FAFC;border-radius:12px;">
      <h2 style="color:#F59E0B;margin-top:0;">${title}</h2>
      <p>${greeting}</p>
      <p>${prompt}</p>
      <div style="font-size:32px;font-weight:700;letter-spacing:8px;padding:16px;background:#060D1F;border:1px solid #1E3158;border-radius:8px;text-align:center;color:#FBBF24;margin:20px 0;">
        ${code}
      </div>
      <p style="font-size:12px;color:#94A3B8;">This code expires in 10 minutes. If you did not request this, please ignore this email.</p>
    </div>
  `;

  const response = await fetch('https://resend.com', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${resendKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: emailFrom,
      to: [toEmail],
      subject:
        purpose === 'reset'
          ? `${code} is your ORBITINVEST recovery code`
          : `${code} is your ORBITINVEST verification code`,
      html,
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    let detail = errText;
    try {
      const parsed = JSON.parse(errText);
      detail = parsed?.message || parsed?.error || errText;
    } catch {
      // Keep raw error text if not JSON
    }
    throw new Error(`Email delivery failed (${response.status}): ${detail}`);
  }
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, status: 'live', emailDeliveryConfigured: isEmailDeliveryConfigured() });
  });

  app.get('/api/bootstrap', (_req, res) => {
    res.json({
      emailDeliveryConfigured: isEmailDeliveryConfigured(),
      otpMaxAttempts: OTP_MAX_ATTEMPTS,
    });
  });

  app.get('/api/auth/verification-status', (req, res) => {
    const email = String(req.query?.email || '').trim().toLowerCase();
    return res.json({
      email,
      verified: Boolean(email && verifiedEmails.has(email)),
    });
  });

  app.post('/api/auth/send-verification-otp', async (req, res) => {
    try {
      const email = String(req.body?.email || '').trim().toLowerCase();
      const fullName = req.body?.fullName ? String(req.body.fullName).trim() : undefined;
      if (!email || !email.includes('@')) {
        return res.status(400).json({ error: 'A valid email address is required.' });
      }

      const code = String(crypto.randomInt(100000, 999999));
      const challengeToken = crypto.randomBytes(24).toString('hex');
      const expiresInSeconds = 600;

      otpChallenges.set(challengeToken, {
        email,
        code,
        purpose: 'verify',
        expiresAt: Date.now() + expiresInSeconds * 1000,
        attemptsRemaining: OTP_MAX_ATTEMPTS,
      });

      await sendOtpEmail(email, code, 'verify', fullName);
      return res.json({
        sent: true,
        challengeToken,
        expiresInSeconds,
        resendCooldownSeconds: 30,
        maxAttempts: OTP_MAX_ATTEMPTS,
        message: `Verification code sent to ${email}.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not send verification email.';
      console.error('[send-verification-otp]', msg);
      return res.status(500).json({ error: msg });
    }
  });

  app.post('/api/auth/verify-otp', (req, res) => {
    const challengeToken = String(req.body?.challengeToken || '').trim();
    const code = String(req.body?.code || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const record = otpChallenges.get(challengeToken);

    if (!record || record.purpose !== 'verify') {
      return res.status(400).json({
        verified: false,
        expired: true,
        error: 'No active verification code session. Click Resend 6-Digit Code.',
      });
    }
    if (email && record.email !== email) {
      return res.status(400).json({
        verified: false,
        error: 'Verification session email mismatch.',
      });
    }
    if (Date.now() > record.expiresAt) {
      otpChallenges.delete(challengeToken);
      return res.status(400).json({
        verified: false,
        expired: true,
        error: '6-digit verification code expired. Click Resend 6-Digit Code.',
      });
    }
    if (record.code !== code) {
      record.attemptsRemaining -= 1;
      if (record.attemptsRemaining <= 0) {
        otpChallenges.delete(challengeToken);
        return res.status(400).json({
          verified: false,
          locked: true,
          attemptsRemaining: 0,
          maxAttempts: OTP_MAX_ATTEMPTS,
          error: 'Maximum verification attempts exceeded. Request a new code.',
        });
      }
      return res.status(400).json({
        verified: false,
        attemptsRemaining: record.attemptsRemaining,
        maxAttempts: OTP_MAX_ATTEMPTS,
        error: `Invalid 6-digit code. ${record.attemptsRemaining} attempts remaining.`,
      });
    }

    otpChallenges.delete(challengeToken);
    verifiedEmails.add(record.email);
    return res.json({
      verified: true,
      message: 'Email verified successfully.',
    });
  });

  app.post('/api/auth/forgot-password-otp', async (req, res) => {
    try {
      const email = String(req.body?.email || '').trim().toLowerCase();
      if (!email || !email.includes('@')) {
        return res.status(400).json({ error: 'A valid email address is required.' });
      }
      const code = String(crypto.randomInt(100000, 999999));
      const challengeToken = crypto.randomBytes(24).toString('hex');
      otpChallenges.set(challengeToken, {
        email,
        code,
        purpose: 'reset',
        expiresAt: Date.now() + 600 * 1000,
        attemptsRemaining: OTP_MAX_ATTEMPTS,
      });
      await sendOtpEmail(email, code, 'reset');
      return res.json({
        challengeToken,
        message: `Recovery verification code sent to ${email}.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not send recovery email.';
      console.error('[forgot-password-otp]', msg);
      return res.status(500).json({ error: msg });
    }
  });

  app.post('/api/auth/reset-password-otp', (req, res) => {
    const challengeToken = String(req.body?.challengeToken || '').trim();
    const code = String(req.body?.code || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const record = otpChallenges.get(challengeToken);

    if (!record || record.purpose !== 'reset' || (email && record.email !== email)) {
      return res.status(400).json({ error: 'Recovery session expired. Please request a new reset.' });
    }
    if (Date.now() > record.expiresAt) {
      otpChallenges.delete(challengeToken);
      return res.status(400).json({ error: 'Recovery code expired. Please request a new reset.' });
    }
    if (record.code !== code) {
      record.attemptsRemaining -= 1;
      if (record.attemptsRemaining <= 0) {
        otpChallenges.delete(challengeToken);
        return res.status(400).json({ error: 'Maximum recovery attempts exceeded.' });
      }
      return res.status(400).json({
        error: `Invalid recovery code. ${record.attemptsRemaining} attempts remaining.`,
      });
    }
    otpChallenges.delete(challengeToken);
    return res.json({
      message: 'Recovery code verified.',
    });
  });

  const distDir = path.resolve(process.cwd(), 'dist');
  app.use(express.static(distDir));
  app.use((_req, res) => {
    const indexHtml = path.join(distDir, 'index.html');
    if (fs.existsSync(indexHtml)) {
      res.sendFile(indexHtml);
    } else {
      res.status(404).send('Build artifacts missing. Run npm run build.');
    }
  });

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`ORBITINVEST server listening on http://0.0.0.0:${PORT}`);
  });

  const shutdown = () => {
    httpServer.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  };

  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

startServer().catch((err) => {
  console.error('Failed to start ORBITINVEST server:', err);
  process.exit(1);
});
      
