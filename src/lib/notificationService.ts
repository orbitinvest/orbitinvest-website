import {
  collection,
  doc,
  DocumentData,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from './firebase';
import {
  buildDeterministicNotificationId,
  DEFAULT_CUSTOMER_NOTIFICATION_PREFERENCES,
  DEFAULT_NOTIFICATION_SETTINGS,
  DEFAULT_NOTIFICATION_TEMPLATE_MAP,
  DEFAULT_NOTIFICATION_TEMPLATES,
  inferNotificationActionTab,
  inferNotificationCategory,
  renderNotificationTemplate,
  sanitizeNotificationText,
} from './notificationCatalog';
import type {
  CustomerNotificationPreferences,
  CustomerRewardTier,
  LanguageCode,
  NotificationActionTab,
  NotificationCategory,
  NotificationDeliveryLogRecord,
  NotificationDeliveryStatus,
  NotificationEventType,
  NotificationRecord,
  NotificationSettingsRecord,
  NotificationTargetTier,
  NotificationTemplateRecord,
} from '../types';

function tsToIso(value: unknown): string {
  if (!value) return new Date().toISOString();
  if (typeof value === 'string') return value;
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (typeof (value as { toDate?: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  return new Date().toISOString();
}

function stableNumericId(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h % 2_000_000_000) || 1;
}

export function mapFirestoreDocToNotificationRecord(
  docId: string,
  d: DocumentData,
  sourceCollection: 'notifications' | 'trustPremiumNotifications' = 'notifications',
): NotificationRecord {
  const eventType = (typeof d.eventType === 'string' ? d.eventType : null) as
    | NotificationEventType
    | null;
  const rawTitle = String(d.title || 'ORBITINVEST Update');
  const rawMessage = String(d.message || '');

  const base: NotificationRecord = {
    id: stableNumericId(docId),
    docId,
    sourceCollection,
    user_id: d.userId ? stableNumericId(String(d.userId)) : null,
    user_uid: typeof d.userId === 'string' ? d.userId : null,
    is_broadcast: d.isBroadcast === true,
    title: rawTitle,
    message: rawMessage,
    original_title: typeof d.originalTitle === 'string' ? d.originalTitle : null,
    original_message: typeof d.originalMessage === 'string' ? d.originalMessage : null,
    target_language: (typeof d.targetLanguage === 'string' ? d.targetLanguage : null) as
      | LanguageCode
      | null,
    translation_status: typeof d.translationStatus === 'string' ? d.translationStatus : null,
    severity: (['info', 'success', 'warning', 'error'].includes(String(d.severity))
      ? String(d.severity)
      : 'info') as 'info' | 'success' | 'warning' | 'error',
    is_read: d.isRead ? 1 : 0,
    created_at: tsToIso(d.createdAt),
    read_at: d.readAt ? tsToIso(d.readAt) : null,
    event_id: typeof d.eventId === 'string' ? d.eventId : docId,
    event_type: eventType,
    category: (typeof d.category === 'string' ? d.category : null) as NotificationCategory | null,
    target_tier: (typeof d.targetTier === 'string' ? d.targetTier : null) as
      | NotificationTargetTier
      | null,
    action_tab: (typeof d.actionTab === 'string' ? d.actionTab : null) as
      | NotificationActionTab
      | null,
    related_entity_type: typeof d.relatedEntityType === 'string' ? d.relatedEntityType : null,
    related_entity_id: typeof d.relatedEntityId === 'string' ? d.relatedEntityId : null,
    transaction_reference:
      typeof d.transactionReference === 'string' ? d.transactionReference : null,
    amount_cents: typeof d.amountCents === 'number' ? d.amountCents : null,
    currency: typeof d.currency === 'string' ? d.currency : null,
    in_app_status: (typeof d.inAppStatus === 'string' ? d.inAppStatus : 'delivered') as
      | NotificationDeliveryStatus
      | null,
    email_status: (typeof d.emailStatus === 'string' ? d.emailStatus : null) as
      | NotificationDeliveryStatus
      | null,
    push_status: (typeof d.pushStatus === 'string' ? d.pushStatus : null) as
      | NotificationDeliveryStatus
      | null,
  };

  if (!base.category) {
    base.category = inferNotificationCategory(base);
  }
  if (!base.action_tab) {
    base.action_tab = inferNotificationActionTab(base);
  }
  return base;
}

export interface BuildNotificationDocInput {
  userId?: string | null;
  isBroadcast?: boolean;
  eventType: NotificationEventType;
  entityId: string;
  title?: string;
  message?: string;
  variables?: Record<string, string | number | null | undefined>;
  originalTitle?: string | null;
  originalMessage?: string | null;
  targetLanguage?: LanguageCode | null;
  translationStatus?: string | null;
  translationProvider?: string | null;
  financialIntegrityVerified?: boolean;
  severity?: 'info' | 'success' | 'warning' | 'error';
  category?: NotificationCategory;
  targetTier?: NotificationTargetTier;
  actionTab?: NotificationActionTab;
  relatedEntityType?: string;
  relatedEntityId?: string;
  transactionReference?: string;
  amountCents?: number;
  currency?: string;
  emailStatus?: NotificationDeliveryStatus;
  pushStatus?: NotificationDeliveryStatus;
}

/**
 * Builds a standardized, Firestore-rule-compliant notification document with a
 * deterministic document ID (`eventId`) so atomic transactions/batches never emit
 * duplicate notifications for the same underlying event.
 */
export function buildFirestoreNotificationDoc(input: BuildNotificationDocInput): {
  docId: string;
  payload: Record<string, unknown>;
} {
  const tpl = DEFAULT_NOTIFICATION_TEMPLATE_MAP[input.eventType];
  const docId = buildDeterministicNotificationId(
    input.eventType,
    input.entityId,
    input.isBroadcast ? null : input.userId || null,
  );
  const title = sanitizeNotificationText(
    input.title ||
      (tpl ? renderNotificationTemplate(tpl.titleTemplate, input.variables || {}, 195) : 'ORBITINVEST Update'),
    195,
  );
  const message = sanitizeNotificationText(
    input.message ||
      (tpl ? renderNotificationTemplate(tpl.messageTemplate, input.variables || {}, 1950) : ''),
    1950,
  );

  const payload: Record<string, unknown> = {
    id: docId,
    eventId: docId,
    eventType: input.eventType,
    category: input.category || tpl?.category || 'account',
    actionTab: input.actionTab || tpl?.actionTab || 'overview',
    userId: input.isBroadcast ? null : input.userId || null,
    isBroadcast: Boolean(input.isBroadcast),
    title,
    message,
    severity: input.severity || tpl?.severity || 'info',
    isRead: false,
    inAppStatus: 'delivered',
    emailStatus: input.emailStatus || 'pending',
    pushStatus: input.pushStatus || 'skipped',
    createdAt: serverTimestamp(),
  };

  if (input.targetTier) {
    payload.targetTier = input.targetTier;
  }
  if (input.originalTitle) {
    payload.originalTitle = sanitizeNotificationText(input.originalTitle, 195);
  }
  if (input.originalMessage) {
    payload.originalMessage = sanitizeNotificationText(input.originalMessage, 1950);
  }
  if (input.targetLanguage) {
    payload.targetLanguage = input.targetLanguage;
  }
  if (input.translationStatus) {
    payload.translationStatus = input.translationStatus.slice(0, 40);
  }
  if (input.translationProvider) {
    payload.translationProvider = input.translationProvider.slice(0, 64);
  }
  if (typeof input.financialIntegrityVerified === 'boolean') {
    payload.financialIntegrityVerified = input.financialIntegrityVerified;
  }
  if (input.relatedEntityType) {
    payload.relatedEntityType = input.relatedEntityType.slice(0, 64);
  }
  if (input.relatedEntityId) {
    payload.relatedEntityId = input.relatedEntityId.slice(0, 128);
  }
  if (input.transactionReference) {
    payload.transactionReference = input.transactionReference.slice(0, 128);
  }
  if (
    typeof input.amountCents === 'number' &&
    Number.isFinite(input.amountCents) &&
    input.amountCents >= 0
  ) {
    payload.amountCents = Math.round(input.amountCents);
  }
  if (input.currency) {
    payload.currency = input.currency.slice(0, 12);
  }

  return { docId, payload };
}

export interface EmailDispatchOutcome {
  status: NotificationDeliveryStatus;
  deliveredVia: 'resend' | 'smtp' | 'none';
  attempts: number;
  reason?: string;
}

/**
 * Calls the server-verified `/api/notifications/dispatch-email` route with the current
 * Firebase ID token and logs the honest delivery result to `notificationDeliveryLogs`
 * (and updates `notifications/{docId}.emailStatus` when called by an admin).
 */
export async function dispatchNotificationEmailAndLog(params: {
  notificationId: string;
  eventId?: string;
  eventType: NotificationEventType;
  category?: NotificationCategory;
  recipientUid?: string | null;
  recipientEmail?: string | null;
  recipientName?: string | null;
  title: string;
  message: string;
  amountFormatted?: string;
  reference?: string;
  statusLabel?: string;
  language?: LanguageCode;
  isAdminAction?: boolean;
}): Promise<EmailDispatchOutcome> {
  const currentUser = auth.currentUser;
  const email = (params.recipientEmail || '').trim().toLowerCase();
  if (!currentUser || !email) {
    return {
      status: 'skipped',
      deliveredVia: 'none',
      attempts: 0,
      reason: !currentUser ? 'no_active_session' : 'missing_recipient_email',
    };
  }

  let outcome: EmailDispatchOutcome = {
    status: 'failed',
    deliveredVia: 'none',
    attempts: 1,
    reason: 'request_not_completed',
  };

  try {
    const idToken = await currentUser.getIdToken();
    const res = await fetch('/api/notifications/dispatch-email', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        recipientEmail: email,
        recipientUid: params.recipientUid || undefined,
        recipientName: params.recipientName || undefined,
        eventType: params.eventType,
        title: params.title,
        message: params.message,
        amountFormatted: params.amountFormatted,
        reference: params.reference,
        statusLabel: params.statusLabel,
        language: params.language || 'en',
      }),
    });

    if (res.ok) {
      const json = (await res.json()) as {
        status?: NotificationDeliveryStatus;
        deliveredVia?: 'resend' | 'smtp' | 'none';
        attempts?: number;
        reason?: string;
      };
      outcome = {
        status: json.status || 'failed',
        deliveredVia: json.deliveredVia || 'none',
        attempts: typeof json.attempts === 'number' ? json.attempts : 1,
        reason: json.reason,
      };
    } else {
      const errJson = (await res.json().catch(() => ({}))) as { error?: string };
      outcome = {
        status: 'failed',
        deliveredVia: 'none',
        attempts: 1,
        reason: errJson.error || `HTTP ${res.status}`,
      };
    }
  } catch (err) {
    outcome = {
      status: 'failed',
      deliveredVia: 'none',
      attempts: 1,
      reason: err instanceof Error ? err.message : 'Network error',
    };
  }

  const category =
    params.category || DEFAULT_NOTIFICATION_TEMPLATE_MAP[params.eventType]?.category || 'account';

  // Record truthful delivery log in Firestore (non-blocking)
  try {
    const logId = `dlog_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    await setDoc(doc(db, 'notificationDeliveryLogs', logId), {
      id: logId,
      notificationId: params.notificationId.slice(0, 128),
      eventId: (params.eventId || params.notificationId).slice(0, 140),
      userId: params.recipientUid || currentUser.uid,
      recipientEmail: email.slice(0, 254),
      eventType: params.eventType,
      category,
      channel: 'email',
      provider: outcome.deliveredVia,
      status: outcome.status,
      attempts: Math.max(0, Math.round(outcome.attempts)),
      errorReason: outcome.reason ? String(outcome.reason).slice(0, 400) : null,
      titleSnapshot: sanitizeNotificationText(params.title, 195),
      messageSnapshot: sanitizeNotificationText(params.message, 500),
      language: params.language || 'en',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking audit log write
  }

  // Update emailStatus on the notification record when called by an active admin
  if (params.isAdminAction && params.notificationId) {
    try {
      await updateDoc(doc(db, 'notifications', params.notificationId), {
        emailStatus: outcome.status,
      });
    } catch {
      // Non-blocking status sync
    }
  }

  return outcome;
}

/**
 * Idempotent standalone notification creator (for post-commit customer receipt / security events).
 * Checks for existing `notifications/{docId}` before writing so duplicates are strictly prevented.
 */
export async function emitIdempotentNotification(
  input: BuildNotificationDocInput & {
    recipientEmail?: string | null;
    recipientName?: string | null;
    amountFormatted?: string;
    statusLabel?: string;
    sendEmail?: boolean;
    isAdminAction?: boolean;
  },
): Promise<{
  created: boolean;
  docId: string;
  emailOutcome?: EmailDispatchOutcome;
}> {
  const { docId, payload } = buildFirestoreNotificationDoc(input);
  const ref = doc(db, 'notifications', docId);
  const existing = await getDoc(ref).catch(() => null);
  if (existing && existing.exists()) {
    return { created: false, docId };
  }

  await setDoc(ref, payload);

  let emailOutcome: EmailDispatchOutcome | undefined;
  if (input.sendEmail !== false && input.recipientEmail) {
    emailOutcome = await dispatchNotificationEmailAndLog({
      notificationId: docId,
      eventId: docId,
      eventType: input.eventType,
      category: payload.category as NotificationCategory,
      recipientUid: input.userId || null,
      recipientEmail: input.recipientEmail,
      recipientName: input.recipientName || null,
      title: String(payload.title || ''),
      message: String(payload.message || ''),
      amountFormatted: input.amountFormatted,
      reference: input.transactionReference,
      statusLabel: input.statusLabel,
      language: input.targetLanguage || 'en',
      isAdminAction: input.isAdminAction,
    });
  }

  return { created: true, docId, emailOutcome };
}

/**
 * Optional Browser Push Notification trigger (Web Notification API).
 * Silently no-ops if unsupported or permission not granted.
 */
export function triggerBrowserPushNotification(notif: NotificationRecord): boolean {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (window.Notification.permission !== 'granted') return false;
  try {
    new window.Notification(`ORBITINVEST — ${notif.title}`, {
      body: notif.message.slice(0, 180),
      icon: '/orbitinvest-logo.png',
      tag: notif.event_id || notif.docId || String(notif.id),
    });
    return true;
  } catch {
    return false;
  }
}

export async function requestBrowserPushPermission(): Promise<
  'granted' | 'denied' | 'default' | 'unsupported'
> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    const result = await window.Notification.requestPermission();
    return result;
  } catch {
    return 'denied';
  }
}

/**
 * Real-time Firestore subscription combining:
 *  1) Customer personal notifications (`notifications` where `userId == uid`)
 *  2) Platform announcements (`notifications` where `isBroadcast == true`, filtered by customer's tier if `targetTier` is specified)
 *  3) Legacy/bridge Trust Premium notifications (`trustPremiumNotifications` where `userId == uid`), deduplicated by `eventId` / title+timestamp.
 *
 * Returns a single `unsubscribe()` cleanup function.
 */
export function subscribeToCustomerNotifications(params: {
  uid: string;
  customerTier?: CustomerRewardTier | null;
  onUpdate: (notifications: NotificationRecord[]) => void;
  onNewUnread?: (newItem: NotificationRecord) => void;
  onError?: (err: Error) => void;
}): () => void {
  const { uid, onUpdate, onNewUnread, onError } = params;
  const normalizedTier = (params.customerTier || 'REGULAR').toUpperCase();

  let personalDocs: NotificationRecord[] = [];
  let broadcastDocs: NotificationRecord[] = [];
  let legacyTrustDocs: NotificationRecord[] = [];
  let initialized = false;
  const seenIds = new Set<string>();

  const emitMerged = () => {
    const mergedMap = new Map<string, NotificationRecord>();

    const addItem = (item: NotificationRecord) => {
      // Filter targeted broadcasts by customer tier
      if (item.is_broadcast && item.target_tier && item.target_tier !== 'ALL') {
        if (item.target_tier.toUpperCase() !== normalizedTier) {
          return;
        }
      }
      const key = item.event_id || item.docId || String(item.id);
      const existing = mergedMap.get(key);
      // Prefer unified `notifications` collection over legacy `trustPremiumNotifications`
      if (!existing || existing.sourceCollection === 'trustPremiumNotifications') {
        mergedMap.set(key, item);
      }
    };

    for (const item of personalDocs) addItem(item);
    for (const item of broadcastDocs) addItem(item);
    for (const item of legacyTrustDocs) addItem(item);

    const sorted = Array.from(mergedMap.values()).sort(
      (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at),
    );

    if (initialized && onNewUnread) {
      for (const item of sorted) {
        const key = item.event_id || item.docId || String(item.id);
        if (!seenIds.has(key) && !item.is_read) {
          onNewUnread(item);
        }
      }
    }

    for (const item of sorted) {
      seenIds.add(item.event_id || item.docId || String(item.id));
    }
    initialized = true;
    onUpdate(sorted);
  };

  const unsubPersonal = onSnapshot(
    query(collection(db, 'notifications'), where('userId', '==', uid)),
    (snap) => {
      personalDocs = snap.docs.map((d) =>
        mapFirestoreDocToNotificationRecord(d.id, d.data(), 'notifications'),
      );
      emitMerged();
    },
    (err) => {
      if (onError) onError(err);
    },
  );

  const unsubBroadcast = onSnapshot(
    query(collection(db, 'notifications'), where('isBroadcast', '==', true)),
    (snap) => {
      broadcastDocs = snap.docs.map((d) =>
        mapFirestoreDocToNotificationRecord(d.id, d.data(), 'notifications'),
      );
      emitMerged();
    },
    (err) => {
      if (onError) onError(err);
    },
  );

  const unsubTrustLegacy = onSnapshot(
    query(collection(db, 'trustPremiumNotifications'), where('userId', '==', uid)),
    (snap) => {
      legacyTrustDocs = snap.docs.map((d) =>
        mapFirestoreDocToNotificationRecord(d.id, d.data(), 'trustPremiumNotifications'),
      );
      emitMerged();
    },
    () => {
      // Optional backward-compat stream; ignore permission errors if empty
    },
  );

  return () => {
    unsubPersonal();
    unsubBroadcast();
    unsubTrustLegacy();
  };
}

export async function markNotificationReadInFirestore(
  notif: NotificationRecord,
): Promise<void> {
  if (!notif.docId || notif.is_broadcast) return;
  const col = notif.sourceCollection || 'notifications';
  if (col === 'trustPremiumNotifications') {
    await updateDoc(doc(db, 'trustPremiumNotifications', notif.docId), {
      isRead: true,
    });
    return;
  }
  await updateDoc(doc(db, 'notifications', notif.docId), {
    isRead: true,
    readAt: new Date().toISOString(),
  });
}

export async function markAllNotificationsReadInFirestore(
  items: NotificationRecord[],
): Promise<void> {
  const unreadPersonal = items.filter((n) => !n.is_read && !n.is_broadcast && n.docId);
  if (unreadPersonal.length === 0) return;

  const nowIso = new Date().toISOString();
  // Firestore batches support up to 500 operations; chunk safely at 400
  for (let i = 0; i < unreadPersonal.length; i += 400) {
    const chunk = unreadPersonal.slice(i, i + 400);
    const batch = writeBatch(db);
    for (const item of chunk) {
      if (!item.docId) continue;
      if (item.sourceCollection === 'trustPremiumNotifications') {
        batch.update(doc(db, 'trustPremiumNotifications', item.docId), { isRead: true });
      } else {
        batch.update(doc(db, 'notifications', item.docId), {
          isRead: true,
          readAt: nowIso,
        });
      }
    }
    await batch.commit();
  }
}

// ==================== CUSTOMER NOTIFICATION PREFERENCES ====================

export async function fetchCustomerNotificationPreferences(
  uid: string,
): Promise<CustomerNotificationPreferences> {
  try {
    const snap = await getDoc(doc(db, 'notificationPreferences', uid));
    if (snap.exists()) {
      const d = snap.data();
      return {
        userId: uid,
        inAppEnabled: d.inAppEnabled !== false,
        emailEnabled: d.emailEnabled !== false,
        pushEnabled: d.pushEnabled === true,
        financialAlerts: d.financialAlerts !== false,
        securityAlerts: d.securityAlerts !== false,
        rewardAlerts: d.rewardAlerts !== false,
        marketingAnnouncements: d.marketingAnnouncements !== false,
        updatedAt: d.updatedAt ? tsToIso(d.updatedAt) : null,
      };
    }
  } catch {
    // Return defaults on first load
  }
  return {
    userId: uid,
    ...DEFAULT_CUSTOMER_NOTIFICATION_PREFERENCES,
  };
}

export async function saveCustomerNotificationPreferences(
  uid: string,
  prefs: Omit<CustomerNotificationPreferences, 'userId' | 'updatedAt'>,
): Promise<CustomerNotificationPreferences> {
  const payload = {
    userId: uid,
    inAppEnabled: Boolean(prefs.inAppEnabled),
    emailEnabled: Boolean(prefs.emailEnabled),
    pushEnabled: Boolean(prefs.pushEnabled),
    financialAlerts: Boolean(prefs.financialAlerts),
    securityAlerts: true, // Security alerts remain enabled for customer protection
    rewardAlerts: Boolean(prefs.rewardAlerts),
    marketingAnnouncements: Boolean(prefs.marketingAnnouncements),
    updatedAt: serverTimestamp(),
  };
  await setDoc(doc(db, 'notificationPreferences', uid), payload);
  return {
    ...payload,
    updatedAt: new Date().toISOString(),
  };
}

// ==================== SUPER ADMIN NOTIFICATION CENTRE SERVICES ====================

export async function fetchNotificationSettings(): Promise<NotificationSettingsRecord> {
  try {
    const snap = await getDoc(doc(db, 'notificationSettings', 'default'));
    if (snap.exists()) {
      const d = snap.data();
      return {
        id: 'default',
        inAppEnabled: d.inAppEnabled !== false,
        emailEnabled: d.emailEnabled !== false,
        pushEnabled: d.pushEnabled !== false,
        maxEmailRetries: Math.min(5, Math.max(1, Math.round(Number(d.maxEmailRetries ?? 3)))),
        financialEnabled: d.financialEnabled !== false,
        securityEnabled: d.securityEnabled !== false,
        rewardsEnabled: d.rewardsEnabled !== false,
        investmentsEnabled: d.investmentsEnabled !== false,
        supportEnabled: d.supportEnabled !== false,
        accountEnabled: d.accountEnabled !== false,
        announcementsEnabled: d.announcementsEnabled !== false,
        updatedBy: typeof d.updatedBy === 'string' ? d.updatedBy : null,
        updatedAt: d.updatedAt ? tsToIso(d.updatedAt) : null,
      };
    }
  } catch {
    // Fall back to defaults
  }
  return { ...DEFAULT_NOTIFICATION_SETTINGS };
}

export async function saveNotificationSettings(
  settings: Omit<NotificationSettingsRecord, 'id' | 'updatedAt' | 'updatedBy'>,
  actorEmail: string,
): Promise<NotificationSettingsRecord> {
  const payload = {
    id: 'default',
    inAppEnabled: Boolean(settings.inAppEnabled),
    emailEnabled: Boolean(settings.emailEnabled),
    pushEnabled: Boolean(settings.pushEnabled),
    maxEmailRetries: Math.min(5, Math.max(1, Math.round(Number(settings.maxEmailRetries || 3)))),
    financialEnabled: Boolean(settings.financialEnabled),
    securityEnabled: Boolean(settings.securityEnabled),
    rewardsEnabled: Boolean(settings.rewardsEnabled),
    investmentsEnabled: Boolean(settings.investmentsEnabled),
    supportEnabled: Boolean(settings.supportEnabled),
    accountEnabled: Boolean(settings.accountEnabled),
    announcementsEnabled: Boolean(settings.announcementsEnabled),
    updatedBy: actorEmail.slice(0, 128),
    updatedAt: serverTimestamp(),
  };
  await setDoc(doc(db, 'notificationSettings', 'default'), payload);
  return {
    ...payload,
    updatedAt: new Date().toISOString(),
  };
}

export async function fetchNotificationTemplates(): Promise<NotificationTemplateRecord[]> {
  const map = new Map<string, NotificationTemplateRecord>();
  for (const tpl of DEFAULT_NOTIFICATION_TEMPLATES) {
    map.set(tpl.id, { ...tpl });
  }
  try {
    const snap = await getDocs(collection(db, 'notificationTemplates'));
    for (const d of snap.docs) {
      const data = d.data();
      const base = map.get(d.id);
      if (base) {
        map.set(d.id, {
          ...base,
          label: typeof data.label === 'string' ? data.label : base.label,
          category: (data.category as NotificationCategory) || base.category,
          severity: (data.severity as NotificationTemplateRecord['severity']) || base.severity,
          titleTemplate:
            typeof data.titleTemplate === 'string' ? data.titleTemplate : base.titleTemplate,
          messageTemplate:
            typeof data.messageTemplate === 'string' ? data.messageTemplate : base.messageTemplate,
          actionTab: (data.actionTab as NotificationActionTab) || base.actionTab,
          inAppEnabled: data.inAppEnabled !== false,
          emailEnabled: data.emailEnabled !== false,
          pushEnabled: data.pushEnabled === true,
          isEnabled: data.isEnabled !== false,
          updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : null,
          updatedAt: data.updatedAt ? tsToIso(data.updatedAt) : null,
        });
      }
    }
  } catch {
    // Use default catalog
  }
  return Array.from(map.values());
}

export async function saveNotificationTemplate(
  tpl: NotificationTemplateRecord,
  actorEmail: string,
): Promise<NotificationTemplateRecord> {
  const payload = {
    id: tpl.id,
    eventType: tpl.eventType,
    label: sanitizeNotificationText(tpl.label, 120),
    category: tpl.category,
    severity: tpl.severity,
    titleTemplate: sanitizeNotificationText(tpl.titleTemplate, 195),
    messageTemplate: sanitizeNotificationText(tpl.messageTemplate, 1950),
    actionTab: tpl.actionTab,
    inAppEnabled: Boolean(tpl.inAppEnabled),
    emailEnabled: Boolean(tpl.emailEnabled),
    pushEnabled: Boolean(tpl.pushEnabled),
    isEnabled: Boolean(tpl.isEnabled),
    updatedBy: actorEmail.slice(0, 128),
    updatedAt: serverTimestamp(),
  };
  await setDoc(doc(db, 'notificationTemplates', tpl.id), payload);
  return {
    ...tpl,
    titleTemplate: payload.titleTemplate,
    messageTemplate: payload.messageTemplate,
    updatedBy: payload.updatedBy,
    updatedAt: new Date().toISOString(),
  };
}

export async function fetchAdminNotificationHistory(
  maxRows = 120,
): Promise<NotificationRecord[]> {
  const snap = await getDocs(
    query(collection(db, 'notifications'), orderBy('createdAt', 'desc'), limit(maxRows)),
  );
  return snap.docs.map((d) =>
    mapFirestoreDocToNotificationRecord(d.id, d.data(), 'notifications'),
  );
}

export async function fetchNotificationDeliveryLogs(
  maxRows = 120,
): Promise<NotificationDeliveryLogRecord[]> {
  const snap = await getDocs(
    query(
      collection(db, 'notificationDeliveryLogs'),
      orderBy('createdAt', 'desc'),
      limit(maxRows),
    ),
  );
  return snap.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      notificationId: String(data.notificationId || ''),
      eventId: typeof data.eventId === 'string' ? data.eventId : null,
      userId: typeof data.userId === 'string' ? data.userId : null,
      recipientEmail: typeof data.recipientEmail === 'string' ? data.recipientEmail : null,
      eventType: String(data.eventType || 'platform_announcement'),
      category: (data.category as NotificationCategory) || 'account',
      channel: (data.channel as 'in_app' | 'email' | 'push') || 'email',
      provider: (data.provider as NotificationDeliveryLogRecord['provider']) || 'none',
      status: (data.status as NotificationDeliveryStatus) || 'failed',
      attempts: Number(data.attempts || 0),
      errorReason: typeof data.errorReason === 'string' ? data.errorReason : null,
      titleSnapshot: typeof data.titleSnapshot === 'string' ? data.titleSnapshot : null,
      messageSnapshot: typeof data.messageSnapshot === 'string' ? data.messageSnapshot : null,
      language: (typeof data.language === 'string' ? data.language : 'en') as LanguageCode,
      createdAt: tsToIso(data.createdAt),
      updatedAt: data.updatedAt ? tsToIso(data.updatedAt) : null,
    };
  });
}

export async function sendTargetedPlatformAnnouncement(params: {
  actorEmail: string;
  targetMode: 'all' | 'tier' | 'user';
  targetTier?: NotificationTargetTier;
  targetUserUid?: string;
  targetUserEmail?: string;
  targetUserName?: string;
  targetUserLanguage?: LanguageCode;
  title: string;
  message: string;
  severity: 'info' | 'success' | 'warning' | 'error';
  category: NotificationCategory;
  actionTab: NotificationActionTab;
  sendEmail: boolean;
  recipientsForEmail?: Array<{
    uid: string;
    email: string;
    fullName: string;
    language?: LanguageCode;
  }>;
}): Promise<{
  notificationId: string;
  inAppDelivered: boolean;
  emailSummary: {
    attempted: number;
    delivered: number;
    failed: number;
    notConfigured: number;
    skipped: number;
  };
}> {
  const uniqueSuffix = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const isBroadcast = params.targetMode !== 'user';
  const targetTier: NotificationTargetTier =
    params.targetMode === 'tier' && params.targetTier ? params.targetTier : 'ALL';

  const { docId, payload } = buildFirestoreNotificationDoc({
    userId: isBroadcast ? null : params.targetUserUid || null,
    isBroadcast,
    eventType: 'platform_announcement',
    entityId: `ann_${uniqueSuffix}`,
    title: params.title,
    message: params.message,
    severity: params.severity,
    category: params.category,
    targetTier: isBroadcast ? targetTier : undefined,
    actionTab: params.actionTab,
    relatedEntityType: 'announcement',
    relatedEntityId: uniqueSuffix,
    emailStatus: params.sendEmail ? 'pending' : 'skipped',
  });

  await setDoc(doc(db, 'notifications', docId), payload);

  const emailSummary = {
    attempted: 0,
    delivered: 0,
    failed: 0,
    notConfigured: 0,
    skipped: 0,
  };

  if (params.sendEmail) {
    const emailTargets =
      params.targetMode === 'user' && params.targetUserEmail && params.targetUserUid
        ? [
            {
              uid: params.targetUserUid,
              email: params.targetUserEmail,
              fullName: params.targetUserName || 'Investor',
              language: params.targetUserLanguage || 'en',
            },
          ]
        : (params.recipientsForEmail || []).slice(0, 50);

    for (const recipient of emailTargets) {
      emailSummary.attempted += 1;
      const outcome = await dispatchNotificationEmailAndLog({
        notificationId: docId,
        eventId: docId,
        eventType: 'platform_announcement',
        category: params.category,
        recipientUid: recipient.uid,
        recipientEmail: recipient.email,
        recipientName: recipient.fullName,
        title: String(payload.title),
        message: String(payload.message),
        language: recipient.language || 'en',
        isAdminAction: params.targetMode === 'user',
      });
      if (outcome.status === 'delivered') emailSummary.delivered += 1;
      else if (outcome.status === 'not_configured') emailSummary.notConfigured += 1;
      else if (outcome.status === 'skipped') emailSummary.skipped += 1;
      else emailSummary.failed += 1;
    }

    const overallStatus: NotificationDeliveryStatus =
      emailSummary.delivered > 0
        ? 'delivered'
        : emailSummary.notConfigured > 0
          ? 'not_configured'
          : emailSummary.failed > 0
            ? 'failed'
            : 'skipped';
    try {
      await updateDoc(doc(db, 'notifications', docId), { emailStatus: overallStatus });
    } catch {
      // Non-blocking
    }
  }

  return {
    notificationId: docId,
    inAppDelivered: true,
    emailSummary,
  };
}

export async function retryFailedNotificationEmailLog(
  log: NotificationDeliveryLogRecord,
): Promise<EmailDispatchOutcome> {
  if (!log.recipientEmail) {
    return {
      status: 'failed',
      deliveredVia: 'none',
      attempts: 0,
      reason: 'Missing recipient email address on delivery log.',
    };
  }
  const outcome = await dispatchNotificationEmailAndLog({
    notificationId: log.notificationId,
    eventId: log.eventId || log.notificationId,
    eventType: (log.eventType as NotificationEventType) || 'platform_announcement',
    category: log.category,
    recipientUid: log.userId,
    recipientEmail: log.recipientEmail,
    title: log.titleSnapshot || 'ORBITINVEST Account Notification',
    message:
      log.messageSnapshot ||
      'Please sign in to your ORBITINVEST dashboard to review your latest account update.',
    language: log.language || 'en',
    isAdminAction: true,
  });

  try {
    await updateDoc(doc(db, 'notificationDeliveryLogs', log.id), {
      status: outcome.status,
      provider: outcome.deliveredVia,
      attempts: log.attempts + outcome.attempts,
      errorReason: outcome.reason ? outcome.reason.slice(0, 400) : null,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking
  }
  return outcome;
}
