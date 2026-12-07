import nodemailer from 'nodemailer';
import {
  buildLocalizedCustomerEmail,
  CustomerEmailType,
  normalizeLanguageCode,
  SupportedLanguageCode,
  TranslationStatus,
} from './translationService.js';

export interface EmailSendResult {
  sent: boolean;
  deliveredVia: 'resend' | 'smtp' | 'none';
  attempts: number;
  language: SupportedLanguageCode;
  originalSubject: string;
  translatedSubject: string;
  originalBody: string;
  translatedBody: string;
  translationStatus: TranslationStatus;
  financialIntegrityVerified: boolean;
  reason?: string;
}

export const ORBITINVEST_SENDER_NAME = 'ORBITINVEST';
const DEFAULT_SENDER_EMAIL = 'no-reply@orbitinvest.io';

/**
 * Normalizes any EMAIL_FROM / SMTP_USER value so the outbound sender display name
 * is ALWAYS "ORBITINVEST" (never a legacy name such as "Aurelia Capital").
 */
export function resolveOrbitInvestFromAddress(rawFrom?: string | null): string {
  const candidate =
    (rawFrom ?? process.env.EMAIL_FROM ?? process.env.SMTP_USER ?? '').trim();

  if (!candidate) {
    return `${ORBITINVEST_SENDER_NAME} <${DEFAULT_SENDER_EMAIL}>`;
  }

  // Extract angle-bracket email if present, e.g. "Aurelia Capital <noreply@domain.com>" -> "noreply@domain.com"
  const angleMatch = candidate.match(/<([^<>\s@]+@[^<>\s@]+\.[^<>\s@]+)>/);
  if (angleMatch && angleMatch[1]) {
    return `${ORBITINVEST_SENDER_NAME} <${angleMatch[1].trim()}>`;
  }

  // Handle plain email address, e.g. "noreply@domain.com"
  const plainMatch = candidate.match(/([^\s<>@]+@[^\s<>@]+\.[^\s<>@]+)/);
  if (plainMatch && plainMatch[1]) {
    return `${ORBITINVEST_SENDER_NAME} <${plainMatch[1].trim()}>`;
  }

  return `${ORBITINVEST_SENDER_NAME} <${DEFAULT_SENDER_EMAIL}>`;
}

export function isEmailDeliveryConfigured(): boolean {
  const hasResend = Boolean(process.env.RESEND_API_KEY?.trim());
  const hasSmtp = Boolean(
    process.env.SMTP_HOST?.trim() &&
      process.env.SMTP_USER?.trim() &&
      process.env.SMTP_PASS?.trim()
  );
  return hasResend || hasSmtp;
}

export function getEmailDeliveryDiagnostics(): {
  configured: boolean;
  provider: 'resend' | 'smtp' | 'none';
  senderName: string;
  fromHeader: string;
  hasResendKey: boolean;
  hasEmailFromEnv: boolean;
  hasSmtp: boolean;
} {
  const hasResendKey = Boolean(process.env.RESEND_API_KEY?.trim());
  const hasSmtp = Boolean(
    process.env.SMTP_HOST?.trim() &&
      process.env.SMTP_USER?.trim() &&
      process.env.SMTP_PASS?.trim()
  );
  return {
    configured: hasResendKey || hasSmtp,
    provider: hasResendKey ? 'resend' : hasSmtp ? 'smtp' : 'none',
    senderName: ORBITINVEST_SENDER_NAME,
    fromHeader: resolveOrbitInvestFromAddress(),
    hasResendKey,
    hasEmailFromEnv: Boolean(process.env.EMAIL_FROM?.trim()),
    hasSmtp,
  };
}

function waitMs(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableHttpStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

export async function dispatchRawEmailWithRetry(params: {
  to: string;
  subject: string;
  text: string;
  html: string;
  maxAttempts?: number;
  baseDelayMs?: number;
}): Promise<{
  sent: boolean;
  deliveredVia: 'resend' | 'smtp' | 'none';
  attempts: number;
  reason?: string;
}> {
  const from = resolveOrbitInvestFromAddress();
  const maxAttempts = Math.min(5, Math.max(1, Math.round(params.maxAttempts ?? 3)));
  const baseDelayMs = Math.max(0, Math.round(params.baseDelayMs ?? 350));
  let totalAttempts = 0;
  let resendFailureReason: string | undefined;

  const resendKey = process.env.RESEND_API_KEY?.trim();
  if (resendKey) {
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      totalAttempts += 1;
      try {
        const resp = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resendKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from,
            to: [params.to],
            subject: params.subject,
            text: params.text,
            html: params.html,
          }),
        });
        if (resp.ok) {
          return { sent: true, deliveredVia: 'resend', attempts: totalAttempts };
        }
        const errText = await resp.text();
        let parsedMsg = errText.slice(0, 220);
        try {
          const errJson = JSON.parse(errText) as { message?: string; name?: string };
          if (errJson?.message) {
            parsedMsg = errJson.message.slice(0, 220);
          }
        } catch {
          // Keep raw truncated text
        }
        resendFailureReason = `Resend API error (${resp.status}): ${parsedMsg}`;
        console.error('[Email] Resend delivery failed:', resp.status, parsedMsg);

        if (!isRetryableHttpStatus(resp.status) || attempt >= maxAttempts) {
          break;
        }
        await waitMs(baseDelayMs * attempt);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Network error contacting Resend';
        resendFailureReason = `Resend request failed: ${msg}`;
        console.error('[Email] Resend request error:', msg);
        if (attempt >= maxAttempts) {
          break;
        }
        await waitMs(baseDelayMs * attempt);
      }
    }
  }

  if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      totalAttempts += 1;
      try {
        const transporter = nodemailer.createTransport({
          host: process.env.SMTP_HOST,
          port: Number(process.env.SMTP_PORT || 587),
          secure: Number(process.env.SMTP_PORT || 587) === 465,
          auth: {
            user: process.env.SMTP_USER,
            pass: process.env.SMTP_PASS,
          },
        });
        await transporter.sendMail({
          from,
          to: params.to,
          subject: params.subject,
          text: params.text,
          html: params.html,
        });
        return { sent: true, deliveredVia: 'smtp', attempts: totalAttempts };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'SMTP error';
        console.error('[Email] SMTP delivery failed:', msg);
        if (attempt >= maxAttempts) {
          return {
            sent: false,
            deliveredVia: 'none',
            attempts: totalAttempts,
            reason: resendFailureReason || `SMTP delivery failed: ${msg}`,
          };
        }
        await waitMs(baseDelayMs * attempt);
      }
    }
  }

  return {
    sent: false,
    deliveredVia: 'none',
    attempts: totalAttempts,
    reason: resendFailureReason || 'email_transport_not_configured',
  };
}

export async function sendSecurityCodeEmail(params: {
  to: string;
  fullName: string;
  code: string;
  purpose: 'verification' | 'password_reset';
  language?: string;
}): Promise<EmailSendResult> {
  const language = normalizeLanguageCode(params.language);
  const built = await buildLocalizedCustomerEmail({
    type: params.purpose,
    language,
    recipientName: params.fullName,
    code: params.code,
  });

  const dispatch = await dispatchRawEmailWithRetry({
    to: params.to,
    subject: built.translatedSubject,
    text: built.translatedBody,
    html: built.html,
  });

  return {
    ...dispatch,
    language: built.language,
    originalSubject: built.originalSubject,
    translatedSubject: built.translatedSubject,
    originalBody: built.originalBody,
    translatedBody: built.translatedBody,
    translationStatus: built.translationStatus,
    financialIntegrityVerified: built.financialIntegrityVerified,
  };
}

export async function sendLocalizedCustomerEmail(params: {
  to: string;
  recipientName?: string;
  type: CustomerEmailType;
  language?: string;
  code?: string;
  amountFormatted?: string;
  reference?: string;
  statusLabel?: string;
  dateFormatted?: string;
  customSubject?: string;
  customMessage?: string;
  maxAttempts?: number;
  baseDelayMs?: number;
}): Promise<EmailSendResult> {
  const language = normalizeLanguageCode(params.language);
  const built = await buildLocalizedCustomerEmail({
    type: params.type,
    language,
    recipientName: params.recipientName,
    code: params.code,
    amountFormatted: params.amountFormatted,
    reference: params.reference,
    statusLabel: params.statusLabel,
    dateFormatted: params.dateFormatted,
    customSubject: params.customSubject,
    customMessage: params.customMessage,
  });

  const dispatch = await dispatchRawEmailWithRetry({
    to: params.to,
    subject: built.translatedSubject,
    text: built.translatedBody,
    html: built.html,
    maxAttempts: params.maxAttempts,
    baseDelayMs: params.baseDelayMs,
  });

  return {
    ...dispatch,
    language: built.language,
    originalSubject: built.originalSubject,
    translatedSubject: built.translatedSubject,
    originalBody: built.originalBody,
    translatedBody: built.translatedBody,
    translationStatus: built.translationStatus,
    financialIntegrityVerified: built.financialIntegrityVerified,
  };
}
