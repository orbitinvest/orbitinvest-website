import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
} from 'firebase/firestore';
import { auth, db } from './firebase';
import type { LanguageCode } from '../types';

export type TranslationChannel = 'support' | 'notification' | 'email';
export type TranslationStatusClient =
  | 'translated'
  | 'skipped_same_language'
  | 'cached'
  | 'dictionary'
  | 'fallback_original';

export type CustomerEmailTypeClient =
  | 'verification'
  | 'password_reset'
  | 'deposit_submitted'
  | 'deposit_approved'
  | 'deposit_rejected'
  | 'deposit_reversed'
  | 'withdrawal_update'
  | 'investment_notification'
  | 'support_reply';

export interface LanguageSettingsDoc {
  id: string;
  defaultLanguage: LanguageCode;
  enabledLanguages: LanguageCode[];
  autoTranslatePlatform: boolean;
  autoTranslateSupport: boolean;
  autoTranslateEmails: boolean;
  autoTranslateNotifications: boolean;
  updatedBy?: string;
  updatedAt: string;
}

export interface TranslationLogDoc {
  id: string;
  channel: TranslationChannel;
  recipientUid?: string;
  recipientEmail?: string;
  referenceId?: string;
  sourceLanguage: string;
  targetLanguage: LanguageCode;
  originalSubject?: string;
  translatedSubject?: string;
  originalText: string;
  translatedText: string;
  provider: string;
  status: TranslationStatusClient;
  financialIntegrityVerified: boolean;
  emailDelivered?: boolean;
  createdBy?: string;
  createdAt: string;
}

export const ALL_LANGUAGE_CODES: LanguageCode[] = [
  'en',
  'es',
  'fr',
  'de',
  'pt',
  'ru',
  'it',
  'nl',
  'pl',
  'uk',
  'zh-CN',
  'hi',
  'bn',
  'ur',
  'ja',
  'id',
  'vi',
  'ko',
  'th',
  'tr',
  'ar',
  'fa',
  'he',
  'sw',
  'am',
  'ta',
  'ms',
];

const LEGACY_EXCLUDED_CODES = new Set(['ha', 'yo', 'ig']);

export const DEFAULT_LANGUAGE_SETTINGS: LanguageSettingsDoc = {
  id: 'default',
  defaultLanguage: 'en',
  enabledLanguages: [...ALL_LANGUAGE_CODES],
  autoTranslatePlatform: true,
  autoTranslateSupport: true,
  autoTranslateEmails: true,
  autoTranslateNotifications: true,
  updatedAt: new Date(0).toISOString(),
};

function sanitizeLanguageCodeList(raw: unknown): LanguageCode[] {
  if (!Array.isArray(raw)) return [...ALL_LANGUAGE_CODES];
  // If a legacy pre-expansion settings document still references excluded codes,
  // automatically upgrade the enabled set to all 27 approved languages.
  const hasLegacyExcluded = raw.some((c) => typeof c === 'string' && LEGACY_EXCLUDED_CODES.has(c));
  if (hasLegacyExcluded) {
    return [...ALL_LANGUAGE_CODES];
  }
  const valid = new Set<LanguageCode>(ALL_LANGUAGE_CODES);
  const filtered = raw.filter((c): c is LanguageCode => typeof c === 'string' && valid.has(c as LanguageCode));
  if (!filtered.includes('en')) {
    filtered.unshift('en');
  }
  return Array.from(new Set(filtered));
}

function mapLanguageSettingsDoc(raw: Record<string, unknown> | undefined): LanguageSettingsDoc {
  if (!raw) return DEFAULT_LANGUAGE_SETTINGS;
  const enabledLanguages = sanitizeLanguageCodeList(raw.enabledLanguages);
  const rawDefault = typeof raw.defaultLanguage === 'string' ? (raw.defaultLanguage as LanguageCode) : 'en';
  const defaultLanguage: LanguageCode = enabledLanguages.includes(rawDefault) ? rawDefault : 'en';
  return {
    id: String(raw.id || 'default'),
    defaultLanguage,
    enabledLanguages,
    autoTranslatePlatform: raw.autoTranslatePlatform !== false,
    autoTranslateSupport: raw.autoTranslateSupport !== false,
    autoTranslateEmails: raw.autoTranslateEmails !== false,
    autoTranslateNotifications: raw.autoTranslateNotifications !== false,
    updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : undefined,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
  };
}

export async function loadLanguageSettings(): Promise<LanguageSettingsDoc> {
  try {
    const snap = await getDoc(doc(db, 'languageSettings', 'default'));
    if (!snap.exists()) return DEFAULT_LANGUAGE_SETTINGS;
    return mapLanguageSettingsDoc(snap.data() as Record<string, unknown>);
  } catch {
    return DEFAULT_LANGUAGE_SETTINGS;
  }
}

export function subscribeLanguageSettings(
  onUpdate: (settings: LanguageSettingsDoc) => void
): () => void {
  try {
    return onSnapshot(
      doc(db, 'languageSettings', 'default'),
      (snap) => {
        if (snap.exists()) {
          onUpdate(mapLanguageSettingsDoc(snap.data() as Record<string, unknown>));
        } else {
          onUpdate(DEFAULT_LANGUAGE_SETTINGS);
        }
      },
      () => {
        // Non-fatal fallback to defaults if offline
      }
    );
  } catch {
    return () => {};
  }
}

export async function superAdminSaveLanguageSettings(params: {
  adminUid: string;
  defaultLanguage: LanguageCode;
  enabledLanguages: LanguageCode[];
  autoTranslatePlatform: boolean;
  autoTranslateSupport: boolean;
  autoTranslateEmails: boolean;
  autoTranslateNotifications: boolean;
}): Promise<LanguageSettingsDoc> {
  const enabled = sanitizeLanguageCodeList(params.enabledLanguages);
  const safeDefault: LanguageCode = enabled.includes(params.defaultLanguage)
    ? params.defaultLanguage
    : 'en';
  const payload: LanguageSettingsDoc = {
    id: 'default',
    defaultLanguage: safeDefault,
    enabledLanguages: enabled,
    autoTranslatePlatform: Boolean(params.autoTranslatePlatform),
    autoTranslateSupport: Boolean(params.autoTranslateSupport),
    autoTranslateEmails: Boolean(params.autoTranslateEmails),
    autoTranslateNotifications: Boolean(params.autoTranslateNotifications),
    updatedBy: params.adminUid,
    updatedAt: new Date().toISOString(),
  };
  await setDoc(doc(db, 'languageSettings', 'default'), payload);
  return payload;
}

export async function writeTranslationLog(params: {
  channel: TranslationChannel;
  recipientUid?: string;
  recipientEmail?: string;
  referenceId?: string;
  sourceLanguage: string;
  targetLanguage: LanguageCode;
  originalSubject?: string;
  translatedSubject?: string;
  originalText: string;
  translatedText: string;
  provider: string;
  status: TranslationStatusClient;
  financialIntegrityVerified: boolean;
  emailDelivered?: boolean;
  createdBy?: string;
}): Promise<void> {
  try {
    const id = `trl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    const record: Record<string, unknown> = {
      id,
      channel: params.channel,
      sourceLanguage: (params.sourceLanguage || 'en').slice(0, 16),
      targetLanguage: params.targetLanguage,
      originalText: params.originalText.slice(0, 3500) || '(empty)',
      translatedText: params.translatedText.slice(0, 3500) || '(empty)',
      provider: params.provider.slice(0, 64) || 'fallback',
      status: params.status,
      financialIntegrityVerified: Boolean(params.financialIntegrityVerified),
      createdAt: new Date().toISOString(),
    };
    if (params.recipientUid) record.recipientUid = params.recipientUid.slice(0, 128);
    if (params.recipientEmail) record.recipientEmail = params.recipientEmail.slice(0, 254);
    if (params.referenceId) record.referenceId = params.referenceId.slice(0, 128);
    if (params.originalSubject) record.originalSubject = params.originalSubject.slice(0, 240);
    if (params.translatedSubject) record.translatedSubject = params.translatedSubject.slice(0, 240);
    if (typeof params.emailDelivered === 'boolean') record.emailDelivered = params.emailDelivered;
    if (params.createdBy) record.createdBy = params.createdBy.slice(0, 128);

    await setDoc(doc(db, 'translationLogs', id), record);
  } catch (err) {
    console.warn('Translation log write skipped:', err instanceof Error ? err.message : err);
  }
}

export async function loadTranslationLogs(maxItems = 120): Promise<TranslationLogDoc[]> {
  const q = query(
    collection(db, 'translationLogs'),
    orderBy('createdAt', 'desc'),
    limit(Math.min(250, Math.max(10, maxItems)))
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => {
    const data = d.data();
    return {
      id: String(data.id || d.id),
      channel: (data.channel || 'support') as TranslationChannel,
      recipientUid: typeof data.recipientUid === 'string' ? data.recipientUid : undefined,
      recipientEmail: typeof data.recipientEmail === 'string' ? data.recipientEmail : undefined,
      referenceId: typeof data.referenceId === 'string' ? data.referenceId : undefined,
      sourceLanguage: String(data.sourceLanguage || 'en'),
      targetLanguage: (data.targetLanguage || 'en') as LanguageCode,
      originalSubject: typeof data.originalSubject === 'string' ? data.originalSubject : undefined,
      translatedSubject: typeof data.translatedSubject === 'string' ? data.translatedSubject : undefined,
      originalText: String(data.originalText || ''),
      translatedText: String(data.translatedText || ''),
      provider: String(data.provider || 'unknown'),
      status: (data.status || 'fallback_original') as TranslationStatusClient,
      financialIntegrityVerified: data.financialIntegrityVerified !== false,
      emailDelivered: typeof data.emailDelivered === 'boolean' ? data.emailDelivered : undefined,
      createdBy: typeof data.createdBy === 'string' ? data.createdBy : undefined,
      createdAt: String(data.createdAt || ''),
    };
  });
}

// ==================== CLIENT-SIDE DYNAMIC TRANSLATION CACHE & BATCHER ====================

const memoryCache = new Map<string, string>();
const STORAGE_PREFIX = 'orbitinvest_tr_v1_';
const MAX_LOCAL_CACHE_KEYS = 500;

function readStorageCache(lang: LanguageCode): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${lang}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function writeStorageCacheEntries(lang: LanguageCode, entries: Array<[string, string]>): void {
  if (typeof window === 'undefined' || entries.length === 0) return;
  try {
    const current = readStorageCache(lang);
    for (const [orig, trans] of entries) {
      current[orig] = trans;
    }
    const keys = Object.keys(current);
    if (keys.length > MAX_LOCAL_CACHE_KEYS) {
      const toRemove = keys.slice(0, keys.length - MAX_LOCAL_CACHE_KEYS);
      for (const k of toRemove) delete current[k];
    }
    window.localStorage.setItem(`${STORAGE_PREFIX}${lang}`, JSON.stringify(current));
  } catch {
    // ignore quota errors cleanly
  }
}

export function getCachedClientTranslation(text: string, targetLanguage: LanguageCode): string | null {
  if (!text || targetLanguage === 'en') return text;
  const memKey = `${targetLanguage}::${text}`;
  const memHit = memoryCache.get(memKey);
  if (memHit) return memHit;
  const localMap = readStorageCache(targetLanguage);
  if (typeof localMap[text] === 'string' && localMap[text]) {
    memoryCache.set(memKey, localMap[text]);
    return localMap[text];
  }
  return null;
}

interface PendingBatchItem {
  text: string;
  context: 'ui' | 'support' | 'notification' | 'email' | 'financial';
  resolve: (value: string) => void;
}

const pendingQueues = new Map<LanguageCode, PendingBatchItem[]>();
const pendingTimers = new Map<LanguageCode, ReturnType<typeof setTimeout>>();

async function flushQueueForLanguage(targetLanguage: LanguageCode): Promise<void> {
  const items = pendingQueues.get(targetLanguage) || [];
  pendingQueues.delete(targetLanguage);
  pendingTimers.delete(targetLanguage);
  if (items.length === 0) return;

  // Deduplicate texts while preserving resolvers
  const uniqueTexts: string[] = [];
  const resolversByText = new Map<string, Array<(val: string) => void>>();

  for (const item of items) {
    const cached = getCachedClientTranslation(item.text, targetLanguage);
    if (cached !== null) {
      item.resolve(cached);
      continue;
    }
    const existing = resolversByText.get(item.text);
    if (existing) {
      existing.push(item.resolve);
    } else {
      uniqueTexts.push(item.text);
      resolversByText.set(item.text, [item.resolve]);
    }
  }

  if (uniqueTexts.length === 0) return;

  const CHUNK_SIZE = 25;
  for (let start = 0; start < uniqueTexts.length; start += CHUNK_SIZE) {
    const chunk = uniqueTexts.slice(start, start + CHUNK_SIZE);
    try {
      const resp = await fetch('/api/translate/text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          texts: chunk,
          targetLanguage,
          sourceLanguage: 'auto',
          context: items[0]?.context || 'ui',
        }),
      });
      if (!resp.ok) {
        for (const orig of chunk) {
          for (const res of resolversByText.get(orig) || []) res(orig);
        }
        continue;
      }
      const data = (await resp.json()) as { translations?: string[]; results?: Array<{ translatedText: string; status: string }> };
      const storagePairs: Array<[string, string]> = [];

      for (let i = 0; i < chunk.length; i += 1) {
        const orig = chunk[i];
        const translated =
          typeof data.translations?.[i] === 'string' && data.translations[i].trim()
            ? data.translations[i]
            : orig;
        const status = data.results?.[i]?.status || 'translated';
        if (status !== 'fallback_original') {
          memoryCache.set(`${targetLanguage}::${orig}`, translated);
          storagePairs.push([orig, translated]);
        }
        for (const res of resolversByText.get(orig) || []) res(translated);
      }
      writeStorageCacheEntries(targetLanguage, storagePairs);
    } catch {
      for (const orig of chunk) {
        for (const res of resolversByText.get(orig) || []) res(orig);
      }
    }
  }
}

export function requestDynamicTranslation(
  text: string,
  targetLanguage: LanguageCode,
  context: 'ui' | 'support' | 'notification' | 'email' | 'financial' = 'ui'
): Promise<string> {
  const clean = (text || '').trim();
  if (!clean || targetLanguage === 'en') {
    return Promise.resolve(text);
  }
  const cached = getCachedClientTranslation(text, targetLanguage);
  if (cached !== null) {
    return Promise.resolve(cached);
  }

  return new Promise<string>((resolve) => {
    const queue = pendingQueues.get(targetLanguage) || [];
    queue.push({ text, context, resolve });
    pendingQueues.set(targetLanguage, queue);

    if (!pendingTimers.has(targetLanguage)) {
      const timer = setTimeout(() => {
        void flushQueueForLanguage(targetLanguage);
      }, 45);
      pendingTimers.set(targetLanguage, timer);
    }
  });
}

export async function translateTextsServerDirect(params: {
  texts: string[];
  targetLanguage: LanguageCode;
  sourceLanguage?: LanguageCode | 'auto';
  context?: 'ui' | 'support' | 'notification' | 'email' | 'financial';
}): Promise<
  Array<{
    originalText: string;
    translatedText: string;
    provider: string;
    status: TranslationStatusClient;
    financialIntegrityVerified: boolean;
  }>
> {
  if (params.texts.length === 0) return [];
  if (params.targetLanguage === 'en' && params.sourceLanguage === 'en') {
    return params.texts.map((t) => ({
      originalText: t,
      translatedText: t,
      provider: 'identity',
      status: 'skipped_same_language',
      financialIntegrityVerified: true,
    }));
  }

  try {
    const resp = await fetch('/api/translate/text', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        texts: params.texts,
        targetLanguage: params.targetLanguage,
        sourceLanguage: params.sourceLanguage || 'auto',
        context: params.context || 'notification',
      }),
    });
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}`);
    }
    const data = (await resp.json()) as {
      results?: Array<{
        originalText: string;
        translatedText: string;
        provider: string;
        status: TranslationStatusClient;
        financialIntegrityVerified: boolean;
      }>;
    };
    if (Array.isArray(data.results) && data.results.length === params.texts.length) {
      return data.results;
    }
  } catch {
    // Graceful fallback below
  }

  return params.texts.map((t) => ({
    originalText: t,
    translatedText: t,
    provider: 'fallback',
    status: 'fallback_original',
    financialIntegrityVerified: true,
  }));
}

async function getActiveBearerToken(): Promise<string | null> {
  try {
    const user = auth.currentUser;
    if (!user) return null;
    return await user.getIdToken();
  } catch {
    return null;
  }
}

export async function translateSupportReplyViaServer(params: {
  text: string;
  targetLanguage: LanguageCode;
}): Promise<{
  originalText: string;
  translatedText: string;
  sourceLanguage: string;
  targetLanguage: LanguageCode;
  provider: string;
  status: TranslationStatusClient;
  financialIntegrityVerified: boolean;
}> {
  const originalText = params.text.trim();
  if (!originalText) {
    return {
      originalText: '',
      translatedText: '',
      sourceLanguage: 'en',
      targetLanguage: params.targetLanguage,
      provider: 'identity',
      status: 'skipped_same_language',
      financialIntegrityVerified: true,
    };
  }
  try {
    const token = await getActiveBearerToken();
    if (!token) throw new Error('Missing admin auth token');
    const resp = await fetch('/api/translate/support-reply', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        text: originalText,
        targetLanguage: params.targetLanguage,
      }),
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    return await resp.json();
  } catch {
    return {
      originalText,
      translatedText: originalText,
      sourceLanguage: 'en',
      targetLanguage: params.targetLanguage,
      provider: 'fallback',
      status: 'fallback_original',
      financialIntegrityVerified: true,
    };
  }
}

export async function dispatchLocalizedCustomerEmail(params: {
  to: string;
  recipientName?: string;
  recipientUid?: string;
  referenceId?: string;
  type: CustomerEmailTypeClient;
  language: LanguageCode;
  amountFormatted?: string;
  reference?: string;
  statusLabel?: string;
  dateFormatted?: string;
  customSubject?: string;
  customMessage?: string;
  createdBy?: string;
}): Promise<{
  sent: boolean;
  language: LanguageCode;
  originalSubject: string;
  translatedSubject: string;
  translationStatus: TranslationStatusClient;
  financialIntegrityVerified: boolean;
  reason?: string;
} | null> {
  if (!params.to || !params.to.includes('@')) return null;
  try {
    const token = await getActiveBearerToken();
    if (!token) return null;
    const resp = await fetch('/api/emails/send-customer-notification', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        to: params.to,
        recipientName: params.recipientName,
        type: params.type,
        language: params.language,
        amountFormatted: params.amountFormatted,
        reference: params.reference,
        statusLabel: params.statusLabel,
        dateFormatted: params.dateFormatted,
        customSubject: params.customSubject,
        customMessage: params.customMessage,
      }),
    });
    if (!resp.ok) return null;
    const data = await resp.json();

    // Record email audit log if triggered by admin
    if (params.createdBy) {
      void writeTranslationLog({
        channel: 'email',
        recipientUid: params.recipientUid,
        recipientEmail: params.to,
        referenceId: params.referenceId || params.reference,
        sourceLanguage: 'en',
        targetLanguage: data.language || params.language,
        originalSubject: data.originalSubject,
        translatedSubject: data.translatedSubject,
        originalText: data.originalBody || params.customMessage || data.originalSubject || params.type,
        translatedText: data.translatedBody || params.customMessage || data.translatedSubject || params.type,
        provider: data.deliveredVia && data.deliveredVia !== 'none' ? `email:${data.deliveredVia}` : 'localized_template',
        status: data.translationStatus || 'dictionary',
        financialIntegrityVerified: data.financialIntegrityVerified !== false,
        emailDelivered: Boolean(data.sent),
        createdBy: params.createdBy,
      });
    }

    return data;
  } catch {
    return null;
  }
}

export async function previewLocalizedEmailViaServer(params: {
  type: CustomerEmailTypeClient;
  language: LanguageCode;
  recipientName?: string;
  code?: string;
  amountFormatted?: string;
  reference?: string;
  statusLabel?: string;
  dateFormatted?: string;
  customSubject?: string;
  customMessage?: string;
}): Promise<{
  language: LanguageCode;
  rtl: boolean;
  originalSubject: string;
  translatedSubject: string;
  originalBody: string;
  translatedBody: string;
  html: string;
  translationStatus: TranslationStatusClient;
  provider: string;
  financialIntegrityVerified: boolean;
}> {
  const token = await getActiveBearerToken();
  if (!token) {
    throw new Error('Super Admin authentication is required to preview localized emails.');
  }
  const resp = await fetch('/api/emails/preview-localized', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(params),
  });
  const data = await resp.json();
  if (!resp.ok) {
    throw new Error(data?.error || 'Unable to generate localized email preview.');
  }
  return data;
}
