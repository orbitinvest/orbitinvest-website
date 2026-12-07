import express, { Request, Response } from 'express';
import {
  getEmailDeliveryDiagnostics,
  isEmailDeliveryConfigured,
  sendLocalizedCustomerEmail,
  sendSecurityCodeEmail,
} from './emailService';
import {
  buildLocalizedCustomerEmail,
  CustomerEmailType,
  normalizeLanguageCode,
  SUPPORTED_LANGUAGE_CATALOG,
  translateSingleText,
  translateTextBatch,
} from './translationService';
import {
  buildCentralizedIntelligence,
  convertCurrencyAmount,
  fetchAndCacheSpaceXMarket,
  fetchAndCacheTeslaMarket,
  fetchMarketSeriesByRange,
  getCachedSpaceXMarketSync,
  getCachedTeslaMarketSync,
  getMarketFeedStatusReport,
  marketStreamEmitter,
  MarketTimeframe,
  runFullSynchronization,
} from './marketData';
import {
  fetchAndCacheStrategyMarkets,
  getCachedStrategyMarketsSync,
} from './strategyMarketData';
import {
  checkEmailOtpResendCooldown,
  createStatelessOtpChallenge,
  MAX_OTP_ATTEMPTS,
  OTP_RESEND_COOLDOWN_SECONDS,
  recordEmailOtpDispatch,
  verifyStatelessOtpChallenge,
} from './security';
import { getAiServiceStatus, OrbitAssistantKey, runGovernedAiChat } from './aiService';
import {
  bootstrapDesignatedSuperAdminFromServer,
  markUserEmailVerifiedInFirestoreRest,
  verifyAuthenticatedAdminFromServer,
  verifyCustomerEmailStatusFromServer,
  verifyFirebaseIdToken,
  verifyVerifiedCustomerIdToken,
} from './firebaseAuthVerify';
import {
  executeServerDailyCheckIn,
  executeServerDailyShake,
  executeServerMembershipPaymentSubmission,
  executeServerTierRewardClaim,
} from './rewardsService';
import {
  getServerWithdrawalAccessStatus,
  validateServerWithdrawalRequestSubmission,
} from './withdrawalGateService';
import {
  dispatchVerifiedNotificationEmail,
  getNotificationDeliveryDiagnostics,
} from './notificationService';
import { buildCleanProjectZip } from './projectExport';
import type { NotificationEventType } from '../src/types';

function extractBearer(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice(7).trim();
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

const otpIpWindow = new Map<string, { count: number; resetAt: number }>();
const translateIpWindow = new Map<string, { count: number; resetAt: number }>();
const MARKET_SYNC_COOLDOWN_MS = 30_000;
let lastForcedMarketSyncAtMs = 0;
let inFlightMarketSync: Promise<Awaited<ReturnType<typeof runFullSynchronization>>> | null = null;

function checkOtpRateLimit(ip: string): boolean {
  const now = Date.now();
  if (otpIpWindow.size > 1000) {
    for (const [k, v] of otpIpWindow.entries()) {
      if (now > v.resetAt) otpIpWindow.delete(k);
    }
  }
  const cur = otpIpWindow.get(ip);
  if (!cur || now > cur.resetAt) {
    otpIpWindow.set(ip, { count: 1, resetAt: now + 15 * 60_000 });
    return true;
  }
  if (cur.count >= 12) return false;
  cur.count += 1;
  return true;
}

function checkTranslateRateLimit(ip: string): boolean {
  const now = Date.now();
  if (translateIpWindow.size > 2000) {
    for (const [k, v] of translateIpWindow.entries()) {
      if (now > v.resetAt) translateIpWindow.delete(k);
    }
  }
  const cur = translateIpWindow.get(ip);
  if (!cur || now > cur.resetAt) {
    translateIpWindow.set(ip, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (cur.count >= 60) return false;
  cur.count += 1;
  return true;
}

export function createApiRouter(): express.Router {
  const router = express.Router();

  // ==================== HEALTH ====================
  router.get('/health', (_req: Request, res: Response) => {
    const ai = getAiServiceStatus();
    res.json({
      ok: true,
      status: 'ok',
      service: 'ORBITINVEST API',
      architecture: 'firebase_firestore_stateless_api',
      emailDeliveryConfigured: isEmailDeliveryConfigured(),
      geminiConfigured: ai.configured,
      twelveDataConfigured: Boolean(process.env.TWELVE_DATA_API_KEY?.trim()),
      timestamp: new Date().toISOString(),
    });
  });

  // ==================== PUBLIC INTELLIGENCE & MARKET DATA ====================
  router.get('/public/intelligence', (_req: Request, res: Response) => {
    res.json(buildCentralizedIntelligence(false));
  });

  router.get('/public/market/tesla', async (_req: Request, res: Response) => {
    const cached = getCachedTeslaMarketSync();
    if (cached.quote.configured && !cached.quote.fetchedAt) {
      const refreshed = await fetchAndCacheTeslaMarket(false);
      res.json(refreshed);
      return;
    }
    res.json(cached);
  });

  router.get('/public/market/spacex', async (_req: Request, res: Response) => {
    const cached = getCachedSpaceXMarketSync();
    if (!cached.quote.fetchedAt) {
      const refreshed = await fetchAndCacheSpaceXMarket(false);
      res.json(refreshed);
      return;
    }
    res.json(cached);
  });

  router.get('/public/market/strategies', async (req: Request, res: Response) => {
    const force = String(req.query.refresh || '').trim() === '1';
    const cached = getCachedStrategyMarketsSync();
    const hasAnyLive = Object.values(cached).some((r) => r.status === 'live' && r.series.length > 0);
    if (!hasAnyLive || force) {
      const fresh = await fetchAndCacheStrategyMarkets(force);
      res.json({ ok: true, strategyMarkets: fresh, fetchedAt: new Date().toISOString() });
      return;
    }
    res.json({ ok: true, strategyMarkets: cached, fetchedAt: new Date().toISOString() });
  });

  router.get('/public/market/series', async (req: Request, res: Response) => {
    const rawSymbol = String(req.query.symbol || '').trim().toUpperCase();
    const rawRange = String(req.query.range || '1Y').trim().toUpperCase();
    if (rawSymbol !== 'TSLA' && rawSymbol !== 'SPCX') {
      res.status(400).json({ error: 'Unsupported symbol. Allowed values: TSLA, SPCX.' });
      return;
    }
    const allowedRanges: MarketTimeframe[] = ['1D', '1W', '1M', '3M', '6M', '1Y', 'ALL'];
    if (!allowedRanges.includes(rawRange as MarketTimeframe)) {
      res.status(400).json({ error: 'Unsupported range. Allowed values: 1D, 1W, 1M, 3M, 6M, 1Y, ALL.' });
      return;
    }
    try {
      const data = await fetchMarketSeriesByRange(rawSymbol, rawRange as MarketTimeframe);
      res.json(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to retrieve market time series.',
      });
    }
  });

  router.get('/public/market/status', (_req: Request, res: Response) => {
    res.json(getMarketFeedStatusReport());
  });

  router.post('/public/market/sync', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const bearer = extractBearer(req);
    if (!bearer) {
      res.status(401).json({
        error: 'Administrator authentication is required to trigger a manual market synchronization.',
      });
      return;
    }

    try {
      const adminCheck = await verifyAuthenticatedAdminFromServer(bearer);
      if (!adminCheck.isAuthorizedAdmin) {
        res.status(403).json({
          error: 'Only an active ORBITINVEST administrator can force an upstream market feed synchronization.',
        });
        return;
      }
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unable to verify administrator session.',
      });
      return;
    }

    const nowMs = Date.now();
    const elapsedMs = nowMs - lastForcedMarketSyncAtMs;
    if (!inFlightMarketSync && elapsedMs < MARKET_SYNC_COOLDOWN_MS) {
      const retryAfterSeconds = Math.max(1, Math.ceil((MARKET_SYNC_COOLDOWN_MS - elapsedMs) / 1000));
      res.setHeader('Retry-After', String(retryAfterSeconds));
      res.status(429).json({
        error: `Market feed was synchronized recently. Please wait ${retryAfterSeconds}s before forcing another upstream refresh.`,
        retryAfterSeconds,
      });
      return;
    }

    try {
      if (!inFlightMarketSync) {
        lastForcedMarketSyncAtMs = nowMs;
        inFlightMarketSync = runFullSynchronization(true).finally(() => {
          inFlightMarketSync = null;
        });
      }
      const summary = await inFlightMarketSync;
      res.json({ ok: true, summary, intelligence: buildCentralizedIntelligence(false) });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to synchronize external market feeds.',
      });
    }
  });

  router.get('/public/market/stream', (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const onUpdate = (payload: unknown) => {
      res.write(
        `event: intelligence\ndata: ${JSON.stringify({
          meta: payload,
          intelligence: buildCentralizedIntelligence(false),
        })}\n\n`
      );
    };

    marketStreamEmitter.on('intelligence-updated', onUpdate);
    const heartbeat = setInterval(() => {
      res.write(`: heartbeat ${Date.now()}\n\n`);
    }, 25_000);

    req.on('close', () => {
      clearInterval(heartbeat);
      marketStreamEmitter.off('intelligence-updated', onUpdate);
      res.end();
    });
  });

  router.get('/public/fx/rates', (_req: Request, res: Response) => {
    const intel = buildCentralizedIntelligence(false);
    res.json({
      rates: intel.currencyRates,
      history: intel.currencyRateHistory,
      syncedAt: intel.syncedAt,
    });
  });

  router.get('/public/fx/convert', (req: Request, res: Response) => {
    try {
      const amount = Number(req.query.amount ?? 1);
      const from = String(req.query.from ?? 'USD');
      const to = String(req.query.to ?? 'EUR');
      res.json(convertCurrencyAmount(amount, from, to));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'FX conversion failed.' });
    }
  });

  // ==================== STATELESS EMAIL OTP & AUTH STATUS ====================
  router.get('/auth/status', (_req: Request, res: Response) => {
    const diag = getEmailDeliveryDiagnostics();
    res.json({
      firebaseAuthEnabled: true,
      emailDeliveryConfigured: diag.configured,
      emailProvider: diag.provider,
      emailSenderName: diag.senderName,
      otpChallengeSupported: true,
      registrationVerificationMethod: 'six_digit_otp',
      otpExpirySeconds: 900,
      otpMaxAttempts: MAX_OTP_ATTEMPTS,
      otpResendCooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
    });
  });

  router.get('/auth/verification-status', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const bearer = extractBearer(req);
    if (!bearer) {
      res.status(401).json({ error: 'Authentication Bearer token is required.' });
      return;
    }
    try {
      const status = await verifyCustomerEmailStatusFromServer(bearer);
      res.json(status);
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unable to verify session email status.',
      });
    }
  });

  router.get('/auth/admin-verify', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const bearer = extractBearer(req);
    if (!bearer) {
      res.status(401).json({ error: 'Authentication Bearer token is required.' });
      return;
    }
    try {
      const verification = await verifyAuthenticatedAdminFromServer(bearer);
      res.json(verification);
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unable to verify Firebase session token.',
      });
    }
  });

  router.post('/auth/admin-bootstrap', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const bearer = extractBearer(req);
    if (!bearer) {
      res.status(401).json({ error: 'Authentication Bearer token is required.' });
      return;
    }
    try {
      const verification = await bootstrapDesignatedSuperAdminFromServer(bearer);
      res.json(verification);
    } catch (err) {
      const status =
        typeof (err as { statusCode?: number })?.statusCode === 'number'
          ? (err as { statusCode: number }).statusCode
          : 400;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Unable to activate Super Admin allowlist.',
      });
    }
  });

  router.post('/auth/send-verification-otp', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const ip = req.ip || 'unknown';
    if (!checkOtpRateLimit(ip)) {
      res.status(429).json({ error: 'Too many verification code requests. Please wait a few minutes.' });
      return;
    }

    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Enter a valid email address.' });
      return;
    }

    // Verify Firebase session token matches this email when called from AuthModal
    const bearer = extractBearer(req);
    if (bearer) {
      try {
        const claims = await verifyFirebaseIdToken(bearer, { allowUnverifiedEmail: true });
        if (claims.email !== email) {
          res.status(403).json({ error: 'Email mismatch with active session.' });
          return;
        }
      } catch (err) {
        res.status(401).json({ error: err instanceof Error ? err.message : 'Invalid session.' });
        return;
      }
    }

    const cooldown = checkEmailOtpResendCooldown(email);
    if (!cooldown.allowed) {
      res.status(429).json({
        error: cooldown.reason || 'Please wait before requesting another verification code.',
        retryAfterSeconds: cooldown.retryAfterSeconds,
      });
      return;
    }

    if (!isEmailDeliveryConfigured()) {
      res.status(503).json({
        error:
          'ORBITINVEST email delivery (Resend) is not configured on the server. Add RESEND_API_KEY and a verified EMAIL_FROM address in Settings > Secrets, then retry.',
        code: 'email_transport_not_configured',
      });
      return;
    }

    const { code, challengeToken, expiresInSeconds } = createStatelessOtpChallenge({
      email,
      purpose: 'verification',
      ttlSeconds: 900,
    });

    try {
      const language = normalizeLanguageCode(req.body?.language);
      const fullName = String(req.body?.fullName || 'Investor').trim().slice(0, 120) || 'Investor';
      const emailResult = await sendSecurityCodeEmail({
        to: email,
        fullName,
        purpose: 'verification',
        code,
        language,
      });

      if (!emailResult.sent) {
        res.status(502).json({
          error:
            emailResult.reason && emailResult.reason !== 'email_transport_not_configured'
              ? `Unable to deliver verification email via Resend: ${emailResult.reason}`
              : 'Unable to deliver verification email. Please verify your Resend API key and sender domain.',
          code: 'email_delivery_failed',
        });
        return;
      }

      recordEmailOtpDispatch(email);
      res.json({
        sent: true,
        deliveredVia: emailResult.deliveredVia,
        email,
        language: emailResult.language,
        challengeToken,
        expiresInSeconds,
        resendCooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
        maxAttempts: MAX_OTP_ATTEMPTS,
        message: 'A 6-digit verification code has been sent to your email address.',
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to send 6-digit verification email.',
      });
    }
  });

  router.post('/auth/verify-otp', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const ip = req.ip || 'unknown';
    if (!checkOtpRateLimit(ip)) {
      res.status(429).json({ error: 'Too many verification attempts. Please wait a few minutes.' });
      return;
    }
    const email = String(req.body?.email || '').trim().toLowerCase();
    const code = String(req.body?.code || '').trim();
    const challengeToken = String(req.body?.challengeToken || '').trim();

    if (!isValidEmail(email) || !challengeToken) {
      res.status(400).json({ error: 'Email and active verification session are required.' });
      return;
    }

    // If a Firebase Bearer token is attached, verify the session before consuming the OTP
    const bearer = extractBearer(req);
    let sessionClaims: Awaited<ReturnType<typeof verifyFirebaseIdToken>> | null = null;
    if (bearer) {
      try {
        sessionClaims = await verifyFirebaseIdToken(bearer, { allowUnverifiedEmail: true });
        if (sessionClaims.email !== email) {
          res.status(403).json({ error: 'Email mismatch with active Firebase session.' });
          return;
        }
      } catch (err) {
        res.status(401).json({
          error: err instanceof Error ? err.message : 'Invalid or expired Firebase session.',
        });
        return;
      }
    }

    const result = verifyStatelessOtpChallenge({
      email,
      purpose: 'verification',
      code,
      challengeToken,
    });

    if (!result.valid) {
      res.status(400).json({
        error: result.error || 'Verification failed.',
        attemptsRemaining: result.attemptsRemaining,
        maxAttempts: result.maxAttempts ?? MAX_OTP_ATTEMPTS,
        expired: Boolean(result.expired),
        locked: Boolean(result.locked),
      });
      return;
    }

    let firestoreSynced = false;
    if (bearer && sessionClaims) {
      const syncRes = await markUserEmailVerifiedInFirestoreRest({
        idToken: bearer,
        uid: sessionClaims.uid,
        email: sessionClaims.email,
        fullName:
          typeof req.body?.fullName === 'string' && req.body.fullName.trim()
            ? req.body.fullName.trim()
            : sessionClaims.name,
        phone: typeof req.body?.phone === 'string' ? req.body.phone.trim() : '',
        preferredLanguage: normalizeLanguageCode(req.body?.language),
      });
      if (!syncRes.synced) {
        res.status(502).json({
          error: `Your 6-digit code matched, but we could not finalize your verified account profile (${syncRes.error || 'Firestore write failed'}). Please retry.`,
        });
        return;
      }
      firestoreSynced = true;
    }

    res.json({
      verified: true,
      firestoreSynced,
      verifiedToken: result.verifiedToken,
      message: 'Your email has been verified with ORBITINVEST.',
    });
  });

  router.post('/auth/forgot-password-otp', async (req: Request, res: Response) => {
    const ip = req.ip || 'unknown';
    if (!checkOtpRateLimit(ip)) {
      res.status(429).json({ error: 'Too many recovery requests. Please wait a few minutes.' });
      return;
    }

    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Enter a valid email address.' });
      return;
    }

    if (!isEmailDeliveryConfigured()) {
      res.status(503).json({
        error:
          'Outbound 6-digit recovery OTP email is not configured on the server yet. Use the Firebase Password Reset Link option instead.',
        fallbackMode: 'firebase_reset_link',
      });
      return;
    }

    const { code, challengeToken, expiresInSeconds } = createStatelessOtpChallenge({
      email,
      purpose: 'password_reset',
      ttlSeconds: 900,
    });

    try {
      const language = normalizeLanguageCode(req.body?.language);
      const fullName = String(req.body?.fullName || 'Investor').trim().slice(0, 120) || 'Investor';
      const emailResult = await sendSecurityCodeEmail({
        to: email,
        fullName,
        purpose: 'password_reset',
        code,
        language,
      });
      res.json({
        sent: emailResult.sent,
        language: emailResult.language,
        challengeToken,
        expiresInSeconds,
        message: 'A 6-digit recovery verification code has been dispatched if the email is valid.',
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to send recovery email.',
      });
    }
  });

  router.post('/auth/reset-password-verify', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const ip = req.ip || 'unknown';
    if (!checkOtpRateLimit(ip)) {
      res.status(429).json({ error: 'Too many recovery verification attempts. Please wait a few minutes.' });
      return;
    }
    const email = String(req.body?.email || '').trim().toLowerCase();
    const code = String(req.body?.code || '').trim();
    const challengeToken = String(req.body?.challengeToken || '').trim();

    if (!isValidEmail(email) || !challengeToken) {
      res.status(400).json({ error: 'Email and challenge token are required.' });
      return;
    }

    const result = verifyStatelessOtpChallenge({
      email,
      purpose: 'password_reset',
      code,
      challengeToken,
    });

    if (!result.valid) {
      res.status(400).json({ error: result.error || 'Verification failed.' });
      return;
    }

    res.json({
      verified: true,
      verifiedToken: result.verifiedToken,
      message: 'Recovery code verified. Proceed with Firebase password reset confirmation.',
    });
  });

  // ==================== SUPER ADMIN COPILOT GATEWAY (SERVER-SIDE GEMINI) ====================
  router.get('/ai/status', (_req: Request, res: Response) => {
    res.json(getAiServiceStatus());
  });

  router.post('/ai/chat', async (req: Request, res: Response) => {
    const rawKey = String(req.body?.assistantKey || '').trim();
    if (rawKey !== 'orbit_ai' && rawKey !== 'orbit_intelligence' && rawKey !== 'orbit_admin_copilot') {
      res.status(400).json({ error: 'Unsupported assistant key.' });
      return;
    }

    try {
      const result = await runGovernedAiChat({
        assistantKey: rawKey as OrbitAssistantKey,
        message: String(req.body?.message || ''),
        history: Array.isArray(req.body?.history) ? req.body.history : [],
        mode: req.body?.mode === 'sandbox' || req.body?.sandboxMode === true ? 'sandbox' : 'live',
        draftOverride:
          req.body?.draftOverride && typeof req.body.draftOverride === 'object'
            ? req.body.draftOverride
            : undefined,
        clientContext:
          req.body?.clientContext && typeof req.body.clientContext === 'object'
            ? req.body.clientContext
            : undefined,
        bearerToken: extractBearer(req),
        clientIp: req.ip || 'unknown',
      });
      res.json(result);
    } catch (err) {
      const status = (err as Error & { status?: number }).status || 400;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Unable to generate assistant response.',
      });
    }
  });

  // ==================== MULTILINGUAL TRANSLATION & LOCALIZED EMAILS ====================
  router.get('/translate/languages', (_req: Request, res: Response) => {
    const ai = getAiServiceStatus();
    res.json({
      languages: SUPPORTED_LANGUAGE_CATALOG,
      translationServiceConfigured: ai.configured,
      emailDeliveryConfigured: isEmailDeliveryConfigured(),
    });
  });

  router.post('/translate/text', async (req: Request, res: Response) => {
    const ip = req.ip || 'unknown';
    if (!checkTranslateRateLimit(ip)) {
      res.status(429).json({ error: 'Translation rate limit exceeded. Please retry shortly.' });
      return;
    }

    const targetLanguage = normalizeLanguageCode(req.body?.targetLanguage);
    const sourceLanguage =
      req.body?.sourceLanguage && req.body.sourceLanguage !== 'auto'
        ? normalizeLanguageCode(req.body.sourceLanguage)
        : 'auto';
    const context = ['ui', 'support', 'notification', 'email', 'financial'].includes(
      String(req.body?.context)
    )
      ? (req.body.context as 'ui' | 'support' | 'notification' | 'email' | 'financial')
      : 'ui';

    const rawTexts: unknown[] = Array.isArray(req.body?.texts)
      ? req.body.texts
      : typeof req.body?.text === 'string'
        ? [req.body.text]
        : [];

    if (rawTexts.length === 0) {
      res.status(400).json({ error: 'Provide text or texts array to translate.' });
      return;
    }
    if (rawTexts.length > 30) {
      res.status(400).json({ error: 'Maximum 30 texts per translation batch.' });
      return;
    }

    const sanitizedTexts = rawTexts.map((item) =>
      typeof item === 'string' ? item.slice(0, 3500) : ''
    );

    try {
      const results = await translateTextBatch({
        texts: sanitizedTexts,
        targetLanguage,
        sourceLanguage,
        context,
      });
      res.json({
        targetLanguage,
        results,
        translations: results.map((r) => r.translatedText),
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Translation request failed.',
      });
    }
  });

  router.post('/translate/support-reply', async (req: Request, res: Response) => {
    const bearer = extractBearer(req);
    if (!bearer) {
      res.status(401).json({ error: 'Administrator authentication token is required.' });
      return;
    }
    try {
      const adminCheck = await verifyAuthenticatedAdminFromServer(bearer);
      if (!adminCheck.isAuthorizedAdmin) {
        res.status(403).json({ error: 'Active administrator privileges required.' });
        return;
      }
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Invalid administrator token.',
      });
      return;
    }

    const text = String(req.body?.text || '').trim().slice(0, 3500);
    if (!text) {
      res.status(400).json({ error: 'Support reply message is required.' });
      return;
    }
    const targetLanguage = normalizeLanguageCode(req.body?.targetLanguage);

    try {
      const result = await translateSingleText({
        text,
        targetLanguage,
        sourceLanguage: 'auto',
        context: 'support',
      });
      res.json(result);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Support reply translation failed.',
      });
    }
  });

  const VALID_CUSTOMER_EMAIL_TYPES = new Set<CustomerEmailType>([
    'deposit_submitted',
    'deposit_approved',
    'deposit_rejected',
    'deposit_reversed',
    'withdrawal_update',
    'investment_notification',
    'support_reply',
  ]);

  router.post('/emails/send-customer-notification', async (req: Request, res: Response) => {
    const bearer = extractBearer(req);
    if (!bearer) {
      res.status(401).json({ error: 'Authentication Bearer token is required.' });
      return;
    }

    const to = String(req.body?.to || '').trim().toLowerCase();
    const type = String(req.body?.type || '') as CustomerEmailType;
    if (!isValidEmail(to)) {
      res.status(400).json({ error: 'Valid recipient email address is required.' });
      return;
    }
    if (!VALID_CUSTOMER_EMAIL_TYPES.has(type)) {
      res.status(400).json({ error: 'Unsupported customer email notification type.' });
      return;
    }

    try {
      if (type === 'deposit_submitted') {
        const claims = await verifyVerifiedCustomerIdToken(bearer);
        if (claims.email !== to) {
          const adminCheck = await verifyAuthenticatedAdminFromServer(bearer).catch(() => null);
          if (!adminCheck?.isAuthorizedAdmin) {
            res.status(403).json({ error: 'Recipient mismatch with authenticated user.' });
            return;
          }
        }
      } else {
        const adminCheck = await verifyAuthenticatedAdminFromServer(bearer);
        if (!adminCheck.isAuthorizedAdmin) {
          res.status(403).json({ error: 'Active administrator privileges required to dispatch customer emails.' });
          return;
        }
      }
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unable to verify session token.',
      });
      return;
    }

    try {
      const result = await sendLocalizedCustomerEmail({
        to,
        recipientName: typeof req.body?.recipientName === 'string' ? req.body.recipientName.slice(0, 120) : undefined,
        type,
        language: normalizeLanguageCode(req.body?.language),
        amountFormatted: typeof req.body?.amountFormatted === 'string' ? req.body.amountFormatted.slice(0, 64) : undefined,
        reference: typeof req.body?.reference === 'string' ? req.body.reference.slice(0, 120) : undefined,
        statusLabel: typeof req.body?.statusLabel === 'string' ? req.body.statusLabel.slice(0, 80) : undefined,
        dateFormatted: typeof req.body?.dateFormatted === 'string' ? req.body.dateFormatted.slice(0, 64) : undefined,
        customSubject: typeof req.body?.customSubject === 'string' ? req.body.customSubject.slice(0, 200) : undefined,
        customMessage: typeof req.body?.customMessage === 'string' ? req.body.customMessage.slice(0, 2500) : undefined,
      });
      res.json(result);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to send localized customer email.',
      });
    }
  });

  router.post('/emails/preview-localized', async (req: Request, res: Response) => {
    const bearer = extractBearer(req);
    if (!bearer) {
      res.status(401).json({ error: 'Super Admin authentication token is required.' });
      return;
    }
    try {
      const adminCheck = await verifyAuthenticatedAdminFromServer(bearer);
      if (!adminCheck.isSuperAdmin) {
        res.status(403).json({ error: 'Super Admin privileges required.' });
        return;
      }
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Invalid Super Admin session token.',
      });
      return;
    }

    const type = String(req.body?.type || 'deposit_approved') as CustomerEmailType;
    const validPreviewTypes = new Set<CustomerEmailType>([
      'verification',
      'password_reset',
      'deposit_submitted',
      'deposit_approved',
      'deposit_rejected',
      'deposit_reversed',
      'withdrawal_update',
      'investment_notification',
      'support_reply',
    ]);
    if (!validPreviewTypes.has(type)) {
      res.status(400).json({ error: 'Unsupported email template type.' });
      return;
    }

    try {
      const preview = await buildLocalizedCustomerEmail({
        type,
        language: normalizeLanguageCode(req.body?.language),
        recipientName: typeof req.body?.recipientName === 'string' ? req.body.recipientName.slice(0, 120) : 'Alex Mercer',
        code: typeof req.body?.code === 'string' ? req.body.code.slice(0, 12) : type === 'verification' || type === 'password_reset' ? '482913' : undefined,
        amountFormatted: typeof req.body?.amountFormatted === 'string' ? req.body.amountFormatted.slice(0, 64) : undefined,
        reference: typeof req.body?.reference === 'string' ? req.body.reference.slice(0, 120) : undefined,
        statusLabel: typeof req.body?.statusLabel === 'string' ? req.body.statusLabel.slice(0, 80) : undefined,
        dateFormatted: typeof req.body?.dateFormatted === 'string' ? req.body.dateFormatted.slice(0, 64) : undefined,
        customSubject: typeof req.body?.customSubject === 'string' ? req.body.customSubject.slice(0, 200) : undefined,
        customMessage: typeof req.body?.customMessage === 'string' ? req.body.customMessage.slice(0, 2500) : undefined,
      });
      res.json(preview);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to preview localized email.',
      });
    }
  });

  // ==================== SERVER-VALIDATED TRUST PREMIUM & DAILY REWARDS ====================
  router.post('/rewards/membership-payment', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const bearer = extractBearer(req);
    if (!bearer) {
      res.status(401).json({ error: 'Authentication Bearer token is required.' });
      return;
    }
    try {
      const result = await executeServerMembershipPaymentSubmission({
        idToken: bearer,
        requestedTier: String(req.body?.requestedTier || ''),
        amountCents: Number(req.body?.amountCents),
        paymentMethod: String(req.body?.paymentMethod || ''),
        paymentReference: String(req.body?.paymentReference || ''),
        customerNote: typeof req.body?.customerNote === 'string' ? req.body.customerNote : undefined,
      });
      res.status(201).json(result);
    } catch (err) {
      const status =
        typeof (err as { statusCode?: number })?.statusCode === 'number'
          ? (err as { statusCode: number }).statusCode
          : 400;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Unable to submit membership qualification payment.',
      });
    }
  });

  router.post('/rewards/daily-checkin', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const bearer = extractBearer(req);
    if (!bearer) {
      res.status(401).json({ error: 'Authentication Bearer token is required.' });
      return;
    }
    try {
      const result = await executeServerDailyCheckIn({ idToken: bearer });
      res.status(201).json(result);
    } catch (err) {
      const status =
        typeof (err as { statusCode?: number })?.statusCode === 'number'
          ? (err as { statusCode: number }).statusCode
          : 400;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Unable to complete server-verified daily check-in.',
      });
    }
  });

  router.post('/rewards/daily-shake', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const bearer = extractBearer(req);
    if (!bearer) {
      res.status(401).json({ error: 'Authentication Bearer token is required.' });
      return;
    }
    try {
      const result = await executeServerDailyShake({ idToken: bearer });
      res.status(201).json(result);
    } catch (err) {
      const status =
        typeof (err as { statusCode?: number })?.statusCode === 'number'
          ? (err as { statusCode: number }).statusCode
          : 400;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Unable to execute Daily Shake.',
      });
    }
  });

  router.post('/rewards/tier-reward', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const bearer = extractBearer(req);
    if (!bearer) {
      res.status(401).json({ error: 'Authentication Bearer token is required.' });
      return;
    }
    try {
      const result = await executeServerTierRewardClaim({
        idToken: bearer,
        qualifyingEventRef:
          typeof req.body?.qualifyingEventRef === 'string'
            ? req.body.qualifyingEventRef
            : undefined,
      });
      res.status(201).json(result);
    } catch (err) {
      const status =
        typeof (err as { statusCode?: number })?.statusCode === 'number'
          ? (err as { statusCode: number }).statusCode
          : 400;
      res.status(status).json({
        error:
          err instanceof Error
            ? err.message
            : 'Unable to process automated tier reward claim.',
      });
    }
  });

  // ==================== TRUSTED WITHDRAWAL ELIGIBILITY & ACCESS GATE ====================
  router.get('/withdrawals/access-status', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const bearer = extractBearer(req);
    if (!bearer) {
      res.status(401).json({ error: 'Authentication Bearer token is required.' });
      return;
    }
    try {
      const status = await getServerWithdrawalAccessStatus(bearer);
      res.json(status);
    } catch (err) {
      const code =
        typeof (err as { statusCode?: number })?.statusCode === 'number'
          ? (err as { statusCode: number }).statusCode
          : 401;
      res.status(code).json({
        error: err instanceof Error ? err.message : 'Unable to verify withdrawal access eligibility.',
      });
    }
  });

  router.post('/withdrawals/validate-request', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const bearer = extractBearer(req);
    if (!bearer) {
      res.status(401).json({ error: 'Authentication Bearer token is required.' });
      return;
    }
    const eligibleInvestmentId =
      typeof req.body?.eligibleInvestmentId === 'string'
        ? req.body.eligibleInvestmentId.trim().slice(0, 128)
        : '';
    if (!eligibleInvestmentId) {
      res.status(400).json({ error: 'An eligible matured investment ID is required.' });
      return;
    }
    try {
      const status = await validateServerWithdrawalRequestSubmission({
        idToken: bearer,
        eligibleInvestmentId,
      });
      res.json({ ok: true, ...status });
    } catch (err) {
      const code =
        typeof (err as { statusCode?: number })?.statusCode === 'number'
          ? (err as { statusCode: number }).statusCode
          : 403;
      const gateStatus = (err as { gateStatus?: string })?.gateStatus;
      const withdrawalEligibilityStatus =
        (err as { withdrawalEligibilityStatus?: string })?.withdrawalEligibilityStatus || gateStatus;
      res.status(code).json({
        error: err instanceof Error ? err.message : 'Withdrawal request is not authorized.',
        ...(gateStatus ? { gateStatus } : {}),
        ...(withdrawalEligibilityStatus ? { withdrawalEligibilityStatus } : {}),
      });
    }
  });

  // ==================== CENTRALIZED NOTIFICATION EMAIL DISPATCH & DIAGNOSTICS ====================
  router.post('/notifications/dispatch-email', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const bearer = extractBearer(req);
    if (!bearer) {
      res.status(401).json({ error: 'Authentication Bearer token is required.' });
      return;
    }
    const recipientEmail = String(req.body?.recipientEmail || '').trim().toLowerCase();
    const eventType = String(req.body?.eventType || '').trim() as NotificationEventType;
    const title = String(req.body?.title || '').trim();
    const message = String(req.body?.message || '').trim();

    if (!isValidEmail(recipientEmail) || !eventType || !title || !message) {
      res.status(400).json({
        error: 'recipientEmail, eventType, title, and message are required.',
      });
      return;
    }

    try {
      const outcome = await dispatchVerifiedNotificationEmail({
        idToken: bearer,
        recipientEmail,
        recipientUid:
          typeof req.body?.recipientUid === 'string'
            ? req.body.recipientUid.trim().slice(0, 128)
            : undefined,
        recipientName:
          typeof req.body?.recipientName === 'string'
            ? req.body.recipientName.trim().slice(0, 120)
            : undefined,
        eventType,
        title: title.slice(0, 200),
        message: message.slice(0, 2000),
        amountFormatted:
          typeof req.body?.amountFormatted === 'string'
            ? req.body.amountFormatted.slice(0, 64)
            : undefined,
        reference:
          typeof req.body?.reference === 'string'
            ? req.body.reference.slice(0, 120)
            : undefined,
        statusLabel:
          typeof req.body?.statusLabel === 'string'
            ? req.body.statusLabel.slice(0, 80)
            : undefined,
        language: normalizeLanguageCode(req.body?.language),
      });
      res.json(outcome);
    } catch (err) {
      const code =
        typeof (err as { statusCode?: number })?.statusCode === 'number'
          ? (err as { statusCode: number }).statusCode
          : 400;
      res.status(code).json({
        error: err instanceof Error ? err.message : 'Unable to dispatch notification email.',
      });
    }
  });

  router.get('/notifications/delivery-diagnostics', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const bearer = extractBearer(req);
    if (!bearer) {
      res.status(401).json({ error: 'Administrator authentication is required.' });
      return;
    }
    try {
      const adminCheck = await verifyAuthenticatedAdminFromServer(bearer);
      if (!adminCheck.isAuthorizedAdmin) {
        res.status(403).json({ error: 'Active administrator privileges required.' });
        return;
      }
      res.json(getNotificationDeliveryDiagnostics());
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unable to verify administrator session.',
      });
    }
  });

  // ==================== SUPER ADMIN GITHUB RELEASE ZIP EXPORT ====================
  router.get('/admin/export-github-zip', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const bearer = extractBearer(req);
    if (!bearer) {
      res.status(401).json({ error: 'Super Admin authentication is required to export the deployment archive.' });
      return;
    }
    try {
      const adminCheck = await verifyAuthenticatedAdminFromServer(bearer);
      if (!adminCheck.isAuthorizedAdmin) {
        res.status(403).json({ error: 'Active Super Admin privileges required.' });
        return;
      }
      const exported = buildCleanProjectZip(process.cwd());
      if (exported.missingRequired.length > 0) {
        res.status(500).json({
          error: `Export integrity check failed; missing required files: ${exported.missingRequired.join(', ')}`,
        });
        return;
      }
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="orbitinvest-github-production.zip"'
      );
      res.setHeader('X-Export-File-Count', String(exported.fileCount));
      res.send(exported.zipBuffer);
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unable to export GitHub deployment ZIP.',
      });
    }
  });

  return router;
}
