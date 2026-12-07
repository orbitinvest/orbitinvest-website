import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Mock Firebase SDK layers for deterministic unit testing of upload, draft, publish, cancel, enable/disable, and delete
const firestoreStore = new Map<string, Record<string, unknown>>();
const storageObjects = new Map<string, { contentType: string; size: number }>();

vi.mock('../src/lib/firebase', () => ({
  db: { __mockDb: true },
  storage: { __mockStorage: true },
  FIREBASE_STORAGE_BUCKET: 'pelagic-topic-q01dl.firebasestorage.app',
}));

vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, name: string) => ({ name }),
  doc: (_db: unknown, col: string, id: string) => ({ path: `${col}/${id}`, col, id }),
  setDoc: async (refObj: { path: string }, data: Record<string, unknown>) => {
    firestoreStore.set(refObj.path, { ...data });
  },
  updateDoc: async (refObj: { path: string }, patch: Record<string, unknown>) => {
    const existing = firestoreStore.get(refObj.path) || {};
    firestoreStore.set(refObj.path, { ...existing, ...patch });
  },
  deleteDoc: async (refObj: { path: string }) => {
    firestoreStore.delete(refObj.path);
  },
  getDocs: async (colObj: { name: string }) => {
    const docs: Array<{ id: string; data: () => Record<string, unknown> }> = [];
    for (const [k, v] of firestoreStore.entries()) {
      if (k.startsWith(`${colObj.name}/`)) {
        docs.push({ id: k.slice(colObj.name.length + 1), data: () => ({ ...v }) });
      }
    }
    return { docs, empty: docs.length === 0 };
  },
  onSnapshot: () => () => {},
}));

vi.mock('firebase/storage', () => ({
  ref: (_storage: unknown, storagePath: string) => ({ fullPath: storagePath }),
  uploadBytesResumable: (
    storageRef: { fullPath: string },
    blob: Blob,
    metadata?: { contentType?: string }
  ) => {
    storageObjects.set(storageRef.fullPath, {
      contentType: metadata?.contentType || blob.type || 'image/png',
      size: blob.size,
    });
    return {
      snapshot: { ref: storageRef, bytesTransferred: blob.size, totalBytes: blob.size },
      cancel: () => {},
      on: (
        _evt: string,
        onNext: (snap: { bytesTransferred: number; totalBytes: number }) => void,
        _onErr: (err: Error) => void,
        onComplete: () => void
      ) => {
        onNext({ bytesTransferred: blob.size, totalBytes: blob.size });
        onComplete();
      },
    };
  },
  getDownloadURL: async (storageRef: { fullPath: string }) =>
    `https://firebasestorage.googleapis.com/v0/b/pelagic-topic-q01dl.firebasestorage.app/o/${encodeURIComponent(
      storageRef.fullPath
    )}?alt=media`,
  deleteObject: async (storageRef: { fullPath: string }) => {
    storageObjects.delete(storageRef.fullPath);
  },
}));

import {
  buildMediaImageStyle,
  buildMediaOverlayStyle,
  DEFAULT_MEDIA_DISPLAY_SETTINGS,
  isSafeMediaUrl,
  MEDIA_CATEGORY_LABELS,
  MEDIA_SLOT_MAP,
  MEDIA_SLOT_REGISTRY,
  normalizeMediaDisplaySettings,
  OFFICIAL_ORBITINVEST_LOGO_SRC,
  resolveMediaSlot,
  SiteMediaSlotConfig,
} from '../src/lib/mediaRegistry';
import {
  deletePlatformMediaAsset,
  discardMediaSlotDraft,
  fetchAdminMediaManagerData,
  publishMediaSlot,
  resetMediaSlotToDefault,
  saveMediaSlotDraft,
  toggleMediaSlotEnabled,
  uploadPlatformMediaAsset,
  validateImageUploadFile,
} from '../src/lib/firebaseMediaStorage';

describe('ORBITINVEST Media & Branding Manager', () => {
  beforeEach(() => {
    firestoreStore.clear();
    storageObjects.clear();
  });

  it('registers independent slots across all required platform surfaces and categories', () => {
    const keys = MEDIA_SLOT_REGISTRY.map((s) => s.slotKey);
    expect(new Set(keys).size).toBe(keys.length);

    // Every category has at least 2 independent slots
    for (const cat of Object.keys(MEDIA_CATEGORY_LABELS)) {
      const slotsInCat = MEDIA_SLOT_REGISTRY.filter((s) => s.category === cat);
      expect(slotsInCat.length).toBeGreaterThanOrEqual(2);
    }

    // Core branding & page slots exist independently
    expect(MEDIA_SLOT_MAP.logo_main).toBeDefined();
    expect(MEDIA_SLOT_MAP.logo_footer).toBeDefined();
    expect(MEDIA_SLOT_MAP.logo_customer_dashboard).toBeDefined();
    expect(MEDIA_SLOT_MAP.logo_auth_login).toBeDefined();
    expect(MEDIA_SLOT_MAP.logo_auth_signup).toBeDefined();
    expect(MEDIA_SLOT_MAP.logo_admin_portal).toBeDefined();
    expect(MEDIA_SLOT_MAP.bg_homepage_hero).toBeDefined();
    expect(MEDIA_SLOT_MAP.img_plan_tesla).toBeDefined();
    expect(MEDIA_SLOT_MAP.img_plan_spacex).toBeDefined();
    expect(MEDIA_SLOT_MAP.img_ai_drawer_banner).toBeDefined();
    expect(MEDIA_SLOT_MAP.img_trust_premium_banner).toBeDefined();
  });

  it('uses the single central official ORBITINVEST logo asset across all 6 logo slots and index.html favicon without Aurelia Capital branding', () => {
    const assetDiskPath = path.resolve(
      process.cwd(),
      'public',
      OFFICIAL_ORBITINVEST_LOGO_SRC.replace(/^\//, '')
    );
    expect(fs.existsSync(assetDiskPath)).toBe(true);

    const logoSlotKeys = [
      'logo_main',
      'logo_footer',
      'logo_customer_dashboard',
      'logo_auth_login',
      'logo_auth_signup',
      'logo_admin_portal',
    ];
    for (const key of logoSlotKeys) {
      expect(MEDIA_SLOT_MAP[key].defaultSrc).toBe(OFFICIAL_ORBITINVEST_LOGO_SRC);
      const resolved = resolveMediaSlot(key, {}, {}, false, null);
      expect(resolved.src).toBe(OFFICIAL_ORBITINVEST_LOGO_SRC);
      expect(resolved.settings.fit).toBe('contain');
      expect(resolved.settings.borderRadius).toBe('none');
    }

    const indexHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
    expect(indexHtml).toContain(`href="${OFFICIAL_ORBITINVEST_LOGO_SRC}?v=20261205"`);
    expect(indexHtml).toContain('rel="icon"');
    expect(indexHtml).toContain('rel="apple-touch-icon"');
    expect(indexHtml).not.toMatch(/aurelia/i);
  });

  it('never lets a legacy Firestore publicLogos JPEG override the official ORBITINVEST logo in OrbitInvestWordmark', async () => {
    const React = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { OrbitInvestWordmark } = await import('../src/components/BrandMarks');

    const legacyJpegDataUrl = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/LEGACY_OLD_LOGO';
    const slots = [
      'logo_main',
      'logo_footer',
      'logo_customer_dashboard',
      'logo_auth_login',
      'logo_auth_signup',
      'logo_admin_portal',
    ] as const;

    for (const slotKey of slots) {
      const html = renderToStaticMarkup(
        React.createElement(OrbitInvestWordmark, {
          slotKey,
          logoFilename: legacyJpegDataUrl,
          companyName: 'ORBITINVEST',
          size: 'md',
        })
      );
      expect(html).toContain(`src="${OFFICIAL_ORBITINVEST_LOGO_SRC}"`);
      expect(html).not.toContain('LEGACY_OLD_LOGO');
      expect(html).not.toContain('data:image/jpeg');
    }
  });

  it('validates upload file types and sizes strictly and blocks unsafe image URLs', () => {
    expect(() =>
      validateImageUploadFile({ name: 'logo.png', type: 'image/png', size: 120_000 })
    ).not.toThrow();
    expect(() =>
      validateImageUploadFile({ name: 'brand.svg', type: 'image/svg+xml', size: 14_000 })
    ).not.toThrow();
    expect(() =>
      validateImageUploadFile({ name: 'malware.exe', type: 'application/octet-stream', size: 500 })
    ).toThrow(/Unsupported image format/i);
    expect(() =>
      validateImageUploadFile({ name: 'huge.png', type: 'image/png', size: 12 * 1024 * 1024 })
    ).toThrow(/10 MB/i);

    expect(
      isSafeMediaUrl('https://firebasestorage.googleapis.com/v0/b/pelagic-topic-q01dl/o/logo.png')
    ).toBe(true);
    expect(isSafeMediaUrl('/assets/images/hero_wealth_aerospace.jpg')).toBe(true);
    expect(isSafeMediaUrl('data:image/png;base64,AAAA')).toBe(true);
    expect(isSafeMediaUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeMediaUrl('data:text/html;base64,PHNjcmlwdD4=')).toBe(false);
    expect(isSafeMediaUrl('//evil.example/x.png')).toBe(false);
  });

  it('applies positioning, sizing, cropping, zoom, opacity, and dark overlay display settings accurately', () => {
    const normalized = normalizeMediaDisplaySettings({
      fit: 'contain',
      positionX: 25,
      positionY: 80,
      zoom: 1.5,
      crop: { x: 10, y: 10, width: 80, height: 80 },
      opacity: 85,
      overlayOpacity: 60,
      borderRadius: '2xl',
      heightPreset: 'tall',
    });

    expect(normalized.fit).toBe('contain');
    expect(normalized.zoom).toBe(1.5);
    expect(normalized.crop).toEqual({ x: 10, y: 10, width: 80, height: 80 });

    const imgStyle = buildMediaImageStyle(normalized);
    expect(imgStyle.objectFit).toBe('contain');
    expect(imgStyle.opacity).toBe(0.85);
    expect(String(imgStyle.transform)).toContain('scale(');

    const overlayStyle = buildMediaOverlayStyle(normalized);
    expect(overlayStyle.backgroundColor).toBe('rgba(6, 13, 31, 0.60)');
  });

  it('uploads to Firebase Storage, saves metadata to Firestore, and deletes cleanly from both', async () => {
    const file = new File([new Uint8Array([137, 80, 78, 71, 13, 10])], 'orbit_logo.png', {
      type: 'image/png',
    });

    const progressMarks: number[] = [];
    const uploaded = await uploadPlatformMediaAsset({
      adminUid: 'YRsrSym3t7eve9BOvQkKjzRakEq2',
      file,
      title: 'ORBITINVEST Official Emblem',
      altText: 'ORBITINVEST Gold Emblem',
      category: 'logos',
      slotKey: 'logo_main',
      onProgress: (p) => progressMarks.push(p),
    });

    expect(uploaded.asset.storageProvider).toBe('firebase_storage');
    expect(uploaded.asset.storageUrl).toContain('firebasestorage.googleapis.com');
    expect(uploaded.asset.storagePath).toMatch(/^platform-media\/logo_main\//);
    expect(progressMarks[progressMarks.length - 1]).toBe(100);
    expect(storageObjects.has(uploaded.asset.storagePath!)).toBe(true);
    expect(firestoreStore.has(`siteMedia/${uploaded.asset.mediaId}`)).toBe(true);

    // Delete asset from both Firebase Storage and Firestore
    await deletePlatformMediaAsset({
      adminUid: 'YRsrSym3t7eve9BOvQkKjzRakEq2',
      asset: uploaded.asset,
    });
    expect(storageObjects.has(uploaded.asset.storagePath!)).toBe(false);
    expect(firestoreStore.has(`siteMedia/${uploaded.asset.mediaId}`)).toBe(false);
  });

  it('supports Draft -> Live Preview -> Cancel -> Publish -> Independent Slot Replacement -> Enable/Disable -> Reset', async () => {
    const adminUid = 'YRsrSym3t7eve9BOvQkKjzRakEq2';
    const customHeroUrl = 'https://firebasestorage.googleapis.com/v0/b/pelagic-topic-q01dl/o/hero.webp?alt=media';
    const customTeslaUrl = 'https://firebasestorage.googleapis.com/v0/b/pelagic-topic-q01dl/o/tesla.webp?alt=media';

    // 1. Save Draft for bg_homepage_hero — must NOT modify live published slot
    const draft = await saveMediaSlotDraft({
      adminUid,
      slotKey: 'bg_homepage_hero',
      config: {
        enabled: true,
        imageUrl: customHeroUrl,
        altText: 'Custom Orbital Hero Background',
        settings: { ...DEFAULT_MEDIA_DISPLAY_SETTINGS, overlayOpacity: 55, positionY: 35 },
      },
    });
    expect(firestoreStore.has('siteMediaDrafts/bg_homepage_hero')).toBe(true);
    expect(firestoreStore.has('siteMediaSlots/bg_homepage_hero')).toBe(false);

    // Customers (preview OFF) do NOT see the draft
    const customerBeforePublish = resolveMediaSlot(
      'bg_homepage_hero',
      {},
      { bg_homepage_hero: draft },
      false
    );
    expect(customerBeforePublish.src).toBeNull();

    // Super Admin with Live Preview ON DOES see the draft
    const adminPreview = resolveMediaSlot(
      'bg_homepage_hero',
      {},
      { bg_homepage_hero: draft },
      true
    );
    expect(adminPreview.src).toBe(customHeroUrl);
    expect(adminPreview.isPreview).toBe(true);

    // 2. Cancel draft removes draft without impacting live site
    await discardMediaSlotDraft({ adminUid, slotKey: 'bg_homepage_hero' });
    expect(firestoreStore.has('siteMediaDrafts/bg_homepage_hero')).toBe(false);

    // 3. Publish live updates siteMediaSlots immediately & clears any draft
    await saveMediaSlotDraft({
      adminUid,
      slotKey: 'img_plan_tesla',
      config: { enabled: true, imageUrl: customTeslaUrl, altText: 'Tesla Gigafactory' },
    });
    const publishedTesla = await publishMediaSlot({
      adminUid,
      slotKey: 'img_plan_tesla',
      config: { enabled: true, imageUrl: customTeslaUrl, altText: 'Tesla Gigafactory' },
    });
    expect(firestoreStore.has('siteMediaSlots/img_plan_tesla')).toBe(true);
    expect(firestoreStore.has('siteMediaDrafts/img_plan_tesla')).toBe(false);

    // Verify independent replacement: Tesla slot changed, SpaceX slot untouched!
    const publishedMap: Record<string, SiteMediaSlotConfig> = {
      img_plan_tesla: publishedTesla,
    };
    const resolvedTesla = resolveMediaSlot('img_plan_tesla', publishedMap, {}, false);
    const resolvedSpacex = resolveMediaSlot('img_plan_spacex', publishedMap, {}, false);
    expect(resolvedTesla.src).toBe(customTeslaUrl);
    expect(resolvedTesla.isCustom).toBe(true);
    expect(resolvedSpacex.src).toBe('/assets/images/plan_spacex_aerospace.jpg');
    expect(resolvedSpacex.isCustom).toBe(false);

    // 4. Disable an individual image slot independently
    const disabledTesla = await toggleMediaSlotEnabled({
      adminUid,
      slotKey: 'img_plan_tesla',
      enabled: false,
      currentConfig: publishedTesla,
    });
    const resolvedDisabled = resolveMediaSlot(
      'img_plan_tesla',
      { img_plan_tesla: disabledTesla },
      {},
      false
    );
    expect(resolvedDisabled.enabled).toBe(false);
    expect(resolvedDisabled.src).toBeNull();

    // 5. Fetch manager data reflects live slots
    const managerData = await fetchAdminMediaManagerData();
    expect(managerData.publishedSlots.img_plan_tesla?.enabled).toBe(false);

    // 6. Reset slot back to default removes override
    await resetMediaSlotToDefault({ adminUid, slotKey: 'img_plan_tesla' });
    expect(firestoreStore.has('siteMediaSlots/img_plan_tesla')).toBe(false);
  });

  it('enforces strict Super Admin-only security rules in firestore.rules and storage.rules', () => {
    const firestoreRules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    const storageRules = fs.readFileSync(path.resolve(process.cwd(), 'storage.rules'), 'utf8');

    // siteMediaSlots: public read, Super Admin only create/update/delete
    expect(firestoreRules).toMatch(
      /match \/siteMediaSlots\/\{slotKey\}[\s\S]*allow create, update: if isValidId\(slotKey\) && isAdmin\(\) && isSuperAdmin\(\) && isValidSiteMediaSlot\(incoming\(\), slotKey\);/
    );
    // siteMediaDrafts: Super Admin only read AND write (zero customer exposure!)
    expect(firestoreRules).toMatch(
      /match \/siteMediaDrafts\/\{slotKey\}[\s\S]*allow get, list: if isAdmin\(\) && isSuperAdmin\(\);/
    );
    // siteMedia: Super Admin only create/update/delete
    expect(firestoreRules).toMatch(
      /match \/siteMedia\/\{mediaId\}[\s\S]*allow create, update: if isValidId\(mediaId\) && isAdmin\(\) && isSuperAdmin\(\) && isValidSiteMedia\(incoming\(\), mediaId\);/
    );

    // storage.rules: platform-media public read, Super Admin only create/update/delete with image validation
    expect(storageRules).toContain('match /platform-media/{allPaths=**}');
    expect(storageRules).toContain('allow create, update: if isSuperAdmin() && isAllowedImageUpload();');
    expect(storageRules).toContain('allow delete: if isSuperAdmin();');
    expect(storageRules).toContain('ai-studio-eb3efc41-e0d9-4585-88c5-8ebee4e77a9a');
  });
});
