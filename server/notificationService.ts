import {
  fetchFirestoreDocumentRest,
  FIREBASE_PROJECT_ID,
  FIRESTORE_DATABASE_ID,
  verifyAuthenticatedAdminFromServer,
  verifyVerifiedCustomerIdToken,
} from './firebaseAuthVerify';
import {
  getEmailDeliveryDiagnostics,
  isEmailDeliveryConfigured,
  sendLocalizedCustomerEmail,
} from './emailService';
import { normalizeLanguageCode } from './translationService';
import {
  ALL_NOTIFICATION_EVENT_TYPES,
  buildDeterministicNotificationId,
  CUSTOMER_SELF_EMITTABLE_EVENT_TYPES,
  DEFAULT_NOTIFICATION_SETTINGS,
  DEFAULT_NOTIFICATION_TEMPLATE_MAP,
  isCategoryEnabledInSettings,
  mapNotificationEventToCustomerEmailType,
  sanitizeNotificationText,
} from '../src/lib/notificationCatalog';
import type {
  NotificationActionTab,
  NotificationCategory,
  NotificationDeliveryStatus,
  NotificationEventType,
  NotificationSettingsRecord,
} from '../src/types';

type FirestoreRestValue =
  | { stringValue: string }
  | { integerValue: string }
  | { booleanValue: boolean }
  | { nullValue: null };

function fsStr(v: string): FirestoreRestValue {
  return { stringValue: v };
}
function fsInt(v: number): FirestoreRestValue {
  return { integerValue: String(Math.round(v)) };
}
function fsBool(v: boolean): FirestoreRestValue {
  return { booleanValue: v };
}

function normalizeServerNotificationSettings(
  raw: Record<string, unknown> | null,
): NotificationSettingsRecord {
  if (!raw) return DEFAULT_NOTIFICATION_SETTINGS;
  return {
    id: 'default',
    inAppEnabled: raw.inAppEnabled !== false,
    emailEnabled: raw.emailEnabled !== false,
    pushEnabled: raw.pushEnabled !== false,
    maxEmailRetries: Math.min(5, Math.max(1, Math.round(Number(raw.maxEmailRetries ?? 3)))),
    financialEnabled: raw.financialEnabled !== false,
    securityEnabled: raw.securityEnabled !== false,
    rewardsEnabled: raw.rewardsEnabled !== false,
    investmentsEnabled: raw.investmentsEnabled !== false,
    supportEnabled: raw.supportEnabled !== false,
    accountEnabled: raw.accountEnabled !== false,
    announcementsEnabled: raw.announcementsEnabled !== false,
    updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : null,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null,
  };
}

/**
 * Builds an atomic Firestore REST `documents:commit` write for an idempotent
 * `notifications/{eventId}` document (`currentDocument: { exists: false }`),
 * so server-verified actions (rewards claims, membership payments, daily check-ins, etc.)
 * commit the notification in the exact same atomic transaction as the source record.
 */
export function buildServerNotificationCommitWrite(params: {
  userId: string;
  eventType: NotificationEventType;
  relatedEntityType: string;
  relatedEntityId: string;
  title: string;
  message: string;
  severity?: 'info' | 'success' | 'warning' | 'error';
  category?: NotificationCategory;
  actionTab?: NotificationActionTab;
  transactionReference?: string;
  amountCents?: number;
  currency?: string;
  emailStatus?: NotificationDeliveryStatus;
  pushStatus?: NotificationDeliveryStatus;
}): {
  eventId: string;
  write: Record<string, unknown>;
} {
  const tpl = DEFAULT_NOTIFICATION_TEMPLATE_MAP[params.eventType];
  const eventId = buildDeterministicNotificationId(
    params.eventType,
    params.relatedEntityId,
    params.userId,
  );
  const title = sanitizeNotificationText(params.title, 195);
  const message = sanitizeNotificationText(params.message, 1950);
  const category = params.category || tpl?.category || 'account';
  const severity = params.severity || tpl?.severity || 'info';
  const actionTab = params.actionTab || tpl?.actionTab || 'overview';

  const fields: Record<string, FirestoreRestValue> = {
    id: fsStr(eventId),
    eventId: fsStr(eventId),
    userId: fsStr(params.userId),
    isBroadcast: fsBool(false),
    eventType: fsStr(params.eventType),
    category: fsStr(category),
    actionTab: fsStr(actionTab),
    relatedEntityType: fsStr(params.relatedEntityType.slice(0, 64)),
    relatedEntityId: fsStr(params.relatedEntityId.slice(0, 128)),
    title: fsStr(title),
    message: fsStr(message),
    severity: fsStr(severity),
    isRead: fsBool(false),
    inAppStatus: fsStr('delivered'),
    emailStatus: fsStr(params.emailStatus || 'pending'),
    pushStatus: fsStr(params.pushStatus || 'skipped'),
  };

  if (params.transactionReference) {
    fields.transactionReference = fsStr(params.transactionReference.slice(0, 128));
  }
  if (typeof params.amountCents === 'number' && Number.isFinite(params.amountCents) && params.amountCents >= 0) {
    fields.amountCents = fsInt(params.amountCents);
  }
  if (params.currency) {
    fields.currency = fsStr(params.currency.slice(0, 12));
  }

  const name = `projects/${FIREBASE_PROJECT_ID}/databases/${FIRESTORE_DATABASE_ID}/documents/notifications/${encodeURIComponent(eventId)}`;

  return {
    eventId,
    write: {
      update: { name, fields },
      currentDocument: { exists: false },
      updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
    },
  };
}

export interface ServerNotificationEmailDispatchResult {
  status: NotificationDeliveryStatus;
  deliveredVia: 'resend' | 'smtp' | 'none';
  attempts: number;
  reason?: string;
  language: string;
  timestamp: string;
}

/**
 * Server-verified notification email dispatch with honest status reporting and bounded retry.
 * - Never claims `delivered` when Resend/SMTP fails or is unconfigured.
 * - Enforces global `notificationSettings/default` and customer `notificationPreferences/{uid}` toggles.
 * - Restricts authoritative/financial approval email dispatch to active Super Admins / Admins,
 *   while allowing verified customers to dispatch only their own receipt/security emails.
 */
export async function dispatchVerifiedNotificationEmail(params: {
  idToken: string;
  recipientEmail: string;
  recipientUid?: string;
  recipientName?: string;
  eventType: NotificationEventType;
  title: string;
  message: string;
  amountFormatted?: string;
  reference?: string;
  statusLabel?: string;
  language?: string;
  maxAttemptsOverride?: number;
  baseDelayMs?: number;
}): Promise<ServerNotificationEmailDispatchResult> {
  const nowIso = new Date().toISOString();
  const normalizedTo = String(params.recipientEmail || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedTo)) {
    const err = new Error('Valid recipient email address is required.');
    (err as { statusCode?: number }).statusCode = 400;
    throw err;
  }

  if (!ALL_NOTIFICATION_EVENT_TYPES.includes(params.eventType)) {
    const err = new Error(`Unsupported notification eventType: ${params.eventType}`);
    (err as { statusCode?: number }).statusCode = 400;
    throw err;
  }

  const isCustomerSelfEmittable = CUSTOMER_SELF_EMITTABLE_EVENT_TYPES.includes(params.eventType);

  let callerUid = '';
  let isAdminCaller = false;
  try {
    const adminCheck = await verifyAuthenticatedAdminFromServer(params.idToken);
    if (adminCheck.isAuthorizedAdmin) {
      isAdminCaller = true;
      callerUid = adminCheck.uid;
    }
  } catch {
    // Fall through to customer check
  }

  if (!isAdminCaller) {
    if (!isCustomerSelfEmittable) {
      const err = new Error(
        'Administrator privileges are required to dispatch authoritative financial notification emails.',
      );
      (err as { statusCode?: number }).statusCode = 403;
      throw err;
    }
    const claims = await verifyVerifiedCustomerIdToken(params.idToken);
    callerUid = claims.uid;
    if (claims.email !== normalizedTo) {
      const err = new Error('Customers may only dispatch notification emails to their own registered email address.');
      (err as { statusCode?: number }).statusCode = 403;
      throw err;
    }
  }

  const tpl = DEFAULT_NOTIFICATION_TEMPLATE_MAP[params.eventType];
  const category = tpl?.category || 'account';

  // Read global notification settings (best-effort)
  const rawSettings = await fetchFirestoreDocumentRest(
    'notificationSettings',
    'default',
    params.idToken,
  ).catch(() => null);
  const settings = normalizeServerNotificationSettings(rawSettings);

  if (!settings.emailEnabled || !isCategoryEnabledInSettings(category, settings)) {
    return {
      status: 'skipped',
      deliveredVia: 'none',
      attempts: 0,
      reason: !settings.emailEnabled
        ? 'global_email_notifications_disabled'
        : `category_${category}_disabled`,
      language: normalizeLanguageCode(params.language),
      timestamp: nowIso,
    };
  }

  // Respect per-customer preference (except mandatory security alerts)
  const targetUid = (params.recipientUid || (!isAdminCaller ? callerUid : '')).trim();
  if (targetUid && category !== 'security') {
    const rawPrefs = await fetchFirestoreDocumentRest(
      'notificationPreferences',
      targetUid,
      params.idToken,
    ).catch(() => null);
    if (rawPrefs) {
      if (rawPrefs.emailEnabled === false) {
        return {
          status: 'skipped',
          deliveredVia: 'none',
          attempts: 0,
          reason: 'customer_email_preference_disabled',
          language: normalizeLanguageCode(params.language),
          timestamp: nowIso,
        };
      }
      if (category === 'announcement' && rawPrefs.marketingAnnouncements === false) {
        return {
          status: 'skipped',
          deliveredVia: 'none',
          attempts: 0,
          reason: 'customer_announcement_preference_disabled',
          language: normalizeLanguageCode(params.language),
          timestamp: nowIso,
        };
      }
      if (category === 'rewards' && rawPrefs.rewardAlerts === false) {
        return {
          status: 'skipped',
          deliveredVia: 'none',
          attempts: 0,
          reason: 'customer_reward_preference_disabled',
          language: normalizeLanguageCode(params.language),
          timestamp: nowIso,
        };
      }
    }
  }

  if (!isEmailDeliveryConfigured()) {
    return {
      status: 'not_configured',
      deliveredVia: 'none',
      attempts: 0,
      reason: 'email_transport_not_configured',
      language: normalizeLanguageCode(params.language),
      timestamp: nowIso,
    };
  }

  const sanitizedTitle = sanitizeNotificationText(params.title, 195);
  const sanitizedMessage = sanitizeNotificationText(params.message, 1950);
  const emailType = mapNotificationEventToCustomerEmailType(params.eventType);
  const maxAttempts = params.maxAttemptsOverride ?? settings.maxEmailRetries;

  const result = await sendLocalizedCustomerEmail({
    to: normalizedTo,
    recipientName: params.recipientName?.slice(0, 120),
    type: emailType,
    language: normalizeLanguageCode(params.language),
    amountFormatted: params.amountFormatted?.slice(0, 64),
    reference: params.reference?.slice(0, 120),
    statusLabel: params.statusLabel?.slice(0, 80),
    customSubject: sanitizedTitle,
    customMessage: sanitizedMessage,
    maxAttempts,
    baseDelayMs: params.baseDelayMs,
  });

  if (result.sent) {
    return {
      status: 'delivered',
      deliveredVia: result.deliveredVia,
      attempts: result.attempts,
      language: result.language,
      timestamp: new Date().toISOString(),
    };
  }

  return {
    status:
      result.reason === 'email_transport_not_configured' ? 'not_configured' : 'failed',
    deliveredVia: 'none',
    attempts: result.attempts,
    reason: result.reason || 'email_delivery_failed',
    language: result.language,
    timestamp: new Date().toISOString(),
  };
}

export function getNotificationDeliveryDiagnostics() {
  const email = getEmailDeliveryDiagnostics();
  return {
    email,
    inApp: {
      configured: true,
      provider: 'firestore_realtime_onSnapshot',
    },
    push: {
      configured: true,
      provider: 'browser_web_notifications_api',
    },
    checkedAt: new Date().toISOString(),
  };
}
