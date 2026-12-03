import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  deleteObject,
  getDownloadURL,
  ref,
  uploadBytesResumable,
} from 'firebase/storage';
import { db, storage } from './firebase';
import {
  blobToRawBase64,
  isSafeMediaUrl,
  MEDIA_SLOT_MAP,
  MediaCropRect,
  MediaDisplaySettings,
  MediaSlotCategory,
  normalizeMediaDisplaySettings,
  processImageFileWithCanvas,
  SiteMediaAsset,
  SiteMediaSlotConfig,
} from './mediaRegistry';

export const ALLOWED_MEDIA_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/svg+xml',
] as const;

export const MAX_STORAGE_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB in Firebase Storage
export const MAX_FIRESTORE_FALLBACK_BYTES = 480_000; // <= 480 KB raw bytes (~640 KB base64)

function safeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '_');
}

function sanitizeFilename(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 140);
  return cleaned || `image_${Date.now()}.jpg`;
}

export function validateImageUploadFile(file: { type?: string; size?: number; name?: string }): void {
  const mime = (file.type || '').toLowerCase();
  if (!ALLOWED_MEDIA_MIME_TYPES.includes(mime as (typeof ALLOWED_MEDIA_MIME_TYPES)[number])) {
    throw new Error(
      `Unsupported image format (${mime || 'unknown'}). Please upload PNG, JPEG, WEBP, GIF, or SVG.`
    );
  }
  const size = Number(file.size || 0);
  if (!Number.isFinite(size) || size <= 0) {
    throw new Error('Selected image file is empty.');
  }
  if (size > MAX_STORAGE_IMAGE_BYTES) {
    throw new Error('Image exceeds the 10 MB maximum upload limit.');
  }
}

export function mapSiteMediaDoc(id: string, data: Record<string, unknown>): SiteMediaAsset {
  const mimeType = String(data.mimeType || 'image/jpeg');
  const storageUrl = typeof data.storageUrl === 'string' && isSafeMediaUrl(data.storageUrl) ? data.storageUrl : null;
  const dataBase64 = typeof data.dataBase64 === 'string' && data.dataBase64.length > 0 ? data.dataBase64 : null;
  const storageProvider: 'firebase_storage' | 'firestore_fallback' =
    data.storageProvider === 'firebase_storage' || (storageUrl && !dataBase64)
      ? 'firebase_storage'
      : 'firestore_fallback';

  return {
    mediaId: String(data.mediaId || id),
    title: String(data.title || data.filename || id),
    filename: String(data.filename || id),
    mimeType,
    sizeBytes: Number(data.sizeBytes || 0),
    storageProvider,
    storageUrl,
    storagePath: typeof data.storagePath === 'string' ? data.storagePath : null,
    dataBase64,
    category: (typeof data.category === 'string' ? data.category : 'homepage') as MediaSlotCategory,
    altText: String(data.altText || ''),
    width: typeof data.width === 'number' ? data.width : null,
    height: typeof data.height === 'number' ? data.height : null,
    uploadedBy: String(data.uploadedBy || 'super_admin'),
    createdAt: String(data.createdAt || ''),
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
  };
}

export function mapSiteMediaSlotDoc(slotKey: string, data: Record<string, unknown>): SiteMediaSlotConfig {
  const def = MEDIA_SLOT_MAP[slotKey];
  const rawSettings = (data.settings && typeof data.settings === 'object'
    ? data.settings
    : {}) as Partial<MediaDisplaySettings>;

  return {
    slotKey: String(data.slotKey || slotKey),
    category: (typeof data.category === 'string'
      ? data.category
      : def?.category || 'homepage') as MediaSlotCategory,
    label: String(data.label || def?.label || slotKey),
    enabled: data.enabled !== false,
    imageUrl: typeof data.imageUrl === 'string' && isSafeMediaUrl(data.imageUrl) ? data.imageUrl : null,
    mediaId: typeof data.mediaId === 'string' ? data.mediaId : null,
    storagePath: typeof data.storagePath === 'string' ? data.storagePath : null,
    altText: String(data.altText || def?.defaultAlt || ''),
    settings: normalizeMediaDisplaySettings(rawSettings, def?.defaultSettings),
    updatedBy: String(data.updatedBy || ''),
    updatedAt: String(data.updatedAt || ''),
    publishedAt: typeof data.publishedAt === 'string' ? data.publishedAt : null,
  };
}

async function writeMediaAuditLog(params: {
  adminUid: string;
  action: string;
  targetType: 'siteMedia' | 'siteMediaSlots' | 'siteMediaDrafts';
  targetId: string;
  summary: string;
}): Promise<void> {
  const logId = safeId('audit_media');
  await setDoc(doc(db, 'auditLogs', logId), {
    id: logId,
    actor: params.adminUid,
    actorRole: 'super_admin',
    action: params.action,
    targetType: params.targetType,
    targetId: params.targetId,
    details: { summary: params.summary },
    createdAt: new Date().toISOString(),
  }).catch(() => {
    // Non-blocking audit write
  });
}

async function uploadBlobToFirebaseStorage(params: {
  storagePath: string;
  blob: Blob;
  mimeType: string;
  onProgress?: (pct: number) => void;
}): Promise<string> {
  const storageRef = ref(storage, params.storagePath);
  return new Promise<string>((resolve, reject) => {
    const task = uploadBytesResumable(storageRef, params.blob, {
      contentType: params.mimeType,
      cacheControl: 'public, max-age=31536000',
    });

    // Guard against hanging Storage connections when bucket isn't provisioned yet
    const timeoutId = setTimeout(() => {
      try {
        task.cancel();
      } catch {
        // ignore
      }
      reject(new Error('Firebase Storage upload timed out.'));
    }, 25_000);

    task.on(
      'state_changed',
      (snapshot) => {
        if (snapshot.totalBytes > 0 && params.onProgress) {
          const pct = Math.min(99, Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100));
          params.onProgress(pct);
        }
      },
      (err) => {
        clearTimeout(timeoutId);
        reject(err);
      },
      async () => {
        clearTimeout(timeoutId);
        try {
          const downloadUrl = await getDownloadURL(task.snapshot.ref);
          params.onProgress?.(100);
          resolve(downloadUrl);
        } catch (err) {
          reject(err);
        }
      }
    );
  });
}

/**
 * Upload an image directly from phone or computer to Firebase Storage (primary)
 * and register its metadata in Firestore `siteMedia/{mediaId}`.
 * If Firebase Storage is not yet activated/authorized in the GCP project,
 * automatically falls back to canvas-compressed Firestore storage so uploads never block operations.
 */
export async function uploadPlatformMediaAsset(params: {
  adminUid: string;
  file: File;
  title?: string;
  altText?: string;
  category: MediaSlotCategory;
  slotKey?: string;
  crop?: MediaCropRect | null;
  onProgress?: (pct: number) => void;
}): Promise<{
  asset: SiteMediaAsset;
  displayUrl: string;
  storageNotice: string | null;
}> {
  validateImageUploadFile(params.file);

  const mediaId = safeId('media');
  const safeName = sanitizeFilename(params.file.name);
  const folder = params.slotKey ? params.slotKey.replace(/[^a-zA-Z0-9_-]/g, '_') : params.category;
  const storagePath = `platform-media/${folder}/${mediaId}_${safeName}`;
  const nowIso = new Date().toISOString();

  let uploadBlob: Blob = params.file;
  let width: number | null = null;
  let height: number | null = null;
  let mimeType = params.file.type || 'image/jpeg';

  // Apply crop or oversized resize cleanly when running in browser
  if (typeof document !== 'undefined' && mimeType !== 'image/svg+xml' && mimeType !== 'image/gif') {
    const hasCustomCrop = Boolean(
      params.crop &&
        (params.crop.x > 0 || params.crop.y > 0 || params.crop.width < 100 || params.crop.height < 100)
    );
    if (hasCustomCrop || params.file.size > 3 * 1024 * 1024) {
      const processed = await processImageFileWithCanvas({
        file: params.file,
        crop: hasCustomCrop ? params.crop : null,
        maxDimensionPx: 2200,
        quality: 0.9,
      });
      uploadBlob = processed.blob;
      width = processed.width || null;
      height = processed.height || null;
      mimeType = processed.mimeType;
    }
  }

  let storageUrl: string | null = null;
  let storageProvider: 'firebase_storage' | 'firestore_fallback' = 'firebase_storage';
  let dataBase64: string | null = null;
  let finalSizeBytes = uploadBlob.size;
  let storageNotice: string | null = null;

  try {
    params.onProgress?.(10);
    storageUrl = await uploadBlobToFirebaseStorage({
      storagePath,
      blob: uploadBlob,
      mimeType,
      onProgress: params.onProgress,
    });
  } catch (storageErr) {
    // Graceful Firestore fallback if Storage bucket or Storage rules are not yet enabled in GCP
    const errMsg = storageErr instanceof Error ? storageErr.message : String(storageErr);
    storageProvider = 'firestore_fallback';
    storageUrl = null;
    storageNotice = `Firebase Storage returned "${errMsg}". Saved optimized copy securely to Firestore Media Library instead.`;

    let fallbackBlob = uploadBlob;
    let fallbackMime = mimeType;
    if (
      typeof document !== 'undefined' &&
      fallbackMime !== 'image/svg+xml' &&
      fallbackBlob.size > MAX_FIRESTORE_FALLBACK_BYTES
    ) {
      for (const [maxDim, qual] of [
        [1400, 0.82],
        [1100, 0.74],
        [860, 0.65],
        [640, 0.58],
      ] as const) {
        const compressed = await processImageFileWithCanvas({
          file: params.file,
          crop: params.crop || null,
          maxDimensionPx: maxDim,
          quality: qual,
          targetMimeType: 'image/webp',
        });
        fallbackBlob = compressed.blob;
        fallbackMime = compressed.mimeType;
        width = compressed.width || width;
        height = compressed.height || height;
        if (fallbackBlob.size <= MAX_FIRESTORE_FALLBACK_BYTES) break;
      }
    }

    if (fallbackBlob.size > MAX_FIRESTORE_FALLBACK_BYTES) {
      throw new Error(
        `Firebase Storage is unavailable (${errMsg}) and image remains too large (${Math.round(
          fallbackBlob.size / 1024
        )} KB) for Firestore fallback (max 480 KB). Please enable Firebase Storage rules or upload a smaller image.`
      );
    }

    // Firestore siteMedia fallback allows png/jpeg/webp
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(fallbackMime)) {
      throw new Error(
        `Firebase Storage upload failed (${errMsg}). Firestore fallback supports PNG, JPEG, and WEBP only.`
      );
    }

    mimeType = fallbackMime;
    finalSizeBytes = fallbackBlob.size;
    dataBase64 = await blobToRawBase64(fallbackBlob);
    params.onProgress?.(100);
  }

  const title = (params.title || params.file.name.replace(/\.[^.]+$/, '')).trim().slice(0, 140) || safeName;
  const altText = (params.altText || title).trim().slice(0, 240);

  const docPayload: Record<string, unknown> = {
    mediaId,
    title,
    filename: safeName,
    mimeType,
    sizeBytes: finalSizeBytes,
    storageProvider,
    category: params.category,
    altText,
    uploadedBy: params.adminUid,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  if (storageProvider === 'firebase_storage' && storageUrl) {
    docPayload.storageUrl = storageUrl;
    docPayload.storagePath = storagePath;
  } else if (dataBase64) {
    docPayload.dataBase64 = dataBase64;
  }

  if (typeof width === 'number' && width > 0) docPayload.width = width;
  if (typeof height === 'number' && height > 0) docPayload.height = height;

  await setDoc(doc(db, 'siteMedia', mediaId), docPayload);

  await writeMediaAuditLog({
    adminUid: params.adminUid,
    action: 'media_asset_uploaded',
    targetType: 'siteMedia',
    targetId: mediaId,
    summary: `Uploaded "${title}" (${mimeType}, ${Math.round(finalSizeBytes / 1024)} KB) via ${storageProvider}`,
  });

  const asset: SiteMediaAsset = {
    mediaId,
    title,
    filename: safeName,
    mimeType,
    sizeBytes: finalSizeBytes,
    storageProvider,
    storageUrl,
    storagePath: storageProvider === 'firebase_storage' ? storagePath : null,
    dataBase64,
    category: params.category,
    altText,
    width,
    height,
    uploadedBy: params.adminUid,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const displayUrl =
    storageUrl || (dataBase64 ? `data:${mimeType};base64,${dataBase64}` : '');

  return { asset, displayUrl, storageNotice };
}

export async function updatePlatformMediaAssetMetadata(params: {
  adminUid: string;
  mediaId: string;
  title: string;
  altText: string;
  category: MediaSlotCategory;
}): Promise<void> {
  const nowIso = new Date().toISOString();
  await updateDoc(doc(db, 'siteMedia', params.mediaId), {
    title: params.title.trim().slice(0, 140),
    altText: params.altText.trim().slice(0, 240),
    category: params.category,
    updatedAt: nowIso,
  });

  await writeMediaAuditLog({
    adminUid: params.adminUid,
    action: 'media_asset_updated',
    targetType: 'siteMedia',
    targetId: params.mediaId,
    summary: `Updated media metadata for ${params.mediaId}`,
  });
}

export async function deletePlatformMediaAsset(params: {
  adminUid: string;
  asset: SiteMediaAsset;
}): Promise<void> {
  if (params.asset.storageProvider === 'firebase_storage' && params.asset.storagePath) {
    try {
      await deleteObject(ref(storage, params.asset.storagePath));
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code !== 'storage/object-not-found') {
        console.warn('[ORBITINVEST] Storage delete warning:', err);
      }
    }
  }

  await deleteDoc(doc(db, 'siteMedia', params.asset.mediaId));

  await writeMediaAuditLog({
    adminUid: params.adminUid,
    action: 'media_asset_deleted',
    targetType: 'siteMedia',
    targetId: params.asset.mediaId,
    summary: `Deleted media asset "${params.asset.title}"`,
  });
}

function buildSlotWritePayload(params: {
  adminUid: string;
  slotKey: string;
  config: Partial<SiteMediaSlotConfig>;
  isPublished: boolean;
}): Record<string, unknown> {
  const def = MEDIA_SLOT_MAP[params.slotKey];
  const nowIso = new Date().toISOString();
  const normalizedSettings = normalizeMediaDisplaySettings(
    params.config.settings,
    def?.defaultSettings
  );
  const imageUrl =
    params.config.imageUrl && isSafeMediaUrl(params.config.imageUrl)
      ? params.config.imageUrl
      : null;

  const payload: Record<string, unknown> = {
    slotKey: params.slotKey,
    category: params.config.category || def?.category || 'homepage',
    label: (params.config.label || def?.label || params.slotKey).slice(0, 140),
    enabled: params.config.enabled !== false,
    imageUrl,
    mediaId: params.config.mediaId || null,
    storagePath: params.config.storagePath || null,
    altText: (params.config.altText ?? def?.defaultAlt ?? '').slice(0, 240),
    settings: normalizedSettings,
    updatedBy: params.adminUid,
    updatedAt: nowIso,
  };

  if (params.isPublished) {
    payload.publishedAt = nowIso;
  }

  return payload;
}

/**
 * Save an unpublished Super Admin draft for a media slot (stored in Super Admin-only `siteMediaDrafts`).
 * Customers never read drafts.
 */
export async function saveMediaSlotDraft(params: {
  adminUid: string;
  slotKey: string;
  config: Partial<SiteMediaSlotConfig>;
}): Promise<SiteMediaSlotConfig> {
  const payload = buildSlotWritePayload({
    adminUid: params.adminUid,
    slotKey: params.slotKey,
    config: params.config,
    isPublished: false,
  });

  await setDoc(doc(db, 'siteMediaDrafts', params.slotKey), payload);

  await writeMediaAuditLog({
    adminUid: params.adminUid,
    action: 'media_slot_draft_saved',
    targetType: 'siteMediaDrafts',
    targetId: params.slotKey,
    summary: `Saved draft changes for media slot "${params.slotKey}"`,
  });

  return mapSiteMediaSlotDoc(params.slotKey, payload);
}

/**
 * Cancel / discard unpublished draft changes for a media slot.
 */
export async function discardMediaSlotDraft(params: {
  adminUid: string;
  slotKey: string;
}): Promise<void> {
  await deleteDoc(doc(db, 'siteMediaDrafts', params.slotKey)).catch(() => {
    // Ignore if draft doc did not exist
  });

  await writeMediaAuditLog({
    adminUid: params.adminUid,
    action: 'media_slot_draft_discarded',
    targetType: 'siteMediaDrafts',
    targetId: params.slotKey,
    summary: `Discarded unpublished draft for media slot "${params.slotKey}"`,
  });
}

/**
 * Publish a media slot live to Firestore `siteMediaSlots/{slotKey}` so every customer/visitor sees it immediately,
 * and remove any pending draft in `siteMediaDrafts/{slotKey}`.
 */
export async function publishMediaSlot(params: {
  adminUid: string;
  slotKey: string;
  config: Partial<SiteMediaSlotConfig>;
}): Promise<SiteMediaSlotConfig> {
  const payload = buildSlotWritePayload({
    adminUid: params.adminUid,
    slotKey: params.slotKey,
    config: params.config,
    isPublished: true,
  });

  await setDoc(doc(db, 'siteMediaSlots', params.slotKey), payload);
  await deleteDoc(doc(db, 'siteMediaDrafts', params.slotKey)).catch(() => {
    // Draft may not have been saved prior to direct publish
  });

  await writeMediaAuditLog({
    adminUid: params.adminUid,
    action: 'media_slot_published',
    targetType: 'siteMediaSlots',
    targetId: params.slotKey,
    summary: `Published media slot "${params.slotKey}" (enabled=${String(payload.enabled)})`,
  });

  return mapSiteMediaSlotDoc(params.slotKey, payload);
}

/**
 * Toggle enable/disable on an individual published image or banner slot immediately.
 */
export async function toggleMediaSlotEnabled(params: {
  adminUid: string;
  slotKey: string;
  enabled: boolean;
  currentConfig?: SiteMediaSlotConfig | null;
}): Promise<SiteMediaSlotConfig> {
  const merged: Partial<SiteMediaSlotConfig> = {
    ...(params.currentConfig || {}),
    slotKey: params.slotKey,
    enabled: params.enabled,
  };
  return publishMediaSlot({
    adminUid: params.adminUid,
    slotKey: params.slotKey,
    config: merged,
  });
}

/**
 * Reset an individual media slot back to its default artwork (removes custom override & draft).
 */
export async function resetMediaSlotToDefault(params: {
  adminUid: string;
  slotKey: string;
}): Promise<void> {
  await Promise.all([
    deleteDoc(doc(db, 'siteMediaSlots', params.slotKey)).catch(() => {}),
    deleteDoc(doc(db, 'siteMediaDrafts', params.slotKey)).catch(() => {}),
  ]);

  await writeMediaAuditLog({
    adminUid: params.adminUid,
    action: 'media_slot_reset_default',
    targetType: 'siteMediaSlots',
    targetId: params.slotKey,
    summary: `Reset media slot "${params.slotKey}" back to default`,
  });
}

/**
 * Load all media assets, published slot overrides, and Super Admin drafts for the Media & Branding Manager.
 */
export async function fetchAdminMediaManagerData(): Promise<{
  assets: SiteMediaAsset[];
  publishedSlots: Record<string, SiteMediaSlotConfig>;
  draftSlots: Record<string, SiteMediaSlotConfig>;
}> {
  const [assetsSnap, slotsSnap, draftsSnap] = await Promise.all([
    getDocs(collection(db, 'siteMedia')).catch(() => null),
    getDocs(collection(db, 'siteMediaSlots')).catch(() => null),
    getDocs(collection(db, 'siteMediaDrafts')).catch(() => null),
  ]);

  const assets = (assetsSnap?.docs || [])
    .map((d) => mapSiteMediaDoc(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

  const publishedSlots: Record<string, SiteMediaSlotConfig> = {};
  (slotsSnap?.docs || []).forEach((d) => {
    publishedSlots[d.id] = mapSiteMediaSlotDoc(d.id, d.data() as Record<string, unknown>);
  });

  const draftSlots: Record<string, SiteMediaSlotConfig> = {};
  (draftsSnap?.docs || []).forEach((d) => {
    draftSlots[d.id] = mapSiteMediaSlotDoc(d.id, d.data() as Record<string, unknown>);
  });

  return { assets, publishedSlots, draftSlots };
}

/**
 * Real-time public subscription to published media slot settings (`siteMediaSlots`).
 * Updates every customer and visitor view immediately upon Super Admin publish.
 */
export function subscribePublishedMediaSlots(
  onSlots: (map: Record<string, SiteMediaSlotConfig>) => void
): () => void {
  return onSnapshot(
    collection(db, 'siteMediaSlots'),
    (snap) => {
      const next: Record<string, SiteMediaSlotConfig> = {};
      snap.docs.forEach((d) => {
        next[d.id] = mapSiteMediaSlotDoc(d.id, d.data() as Record<string, unknown>);
      });
      onSlots(next);
    },
    () => {
      // Ignore transient offline listener errors
    }
  );
}
