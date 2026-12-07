import type React from 'react';

export type MediaSlotCategory =
  | 'logos'
  | 'backgrounds'
  | 'homepage'
  | 'investments'
  | 'dashboard'
  | 'ai_sections'
  | 'promotions';

export type MediaFitMode = 'cover' | 'contain' | 'fill';
export type MediaRadiusPreset = 'none' | 'md' | 'xl' | '2xl' | 'full';
export type MediaHeightPreset = 'auto' | 'compact' | 'standard' | 'tall';

export interface MediaCropRect {
  /** Left offset percentage (0–90) */
  x: number;
  /** Top offset percentage (0–90) */
  y: number;
  /** Width percentage (10–100) */
  width: number;
  /** Height percentage (10–100) */
  height: number;
}

export interface MediaDisplaySettings {
  fit: MediaFitMode;
  /** Focal point horizontal percentage (0–100) */
  positionX: number;
  /** Focal point vertical percentage (0–100) */
  positionY: number;
  /** Visual zoom multiplier (1.0–2.5) */
  zoom: number;
  /** Non-destructive crop metadata (0–100%) */
  crop: MediaCropRect;
  /** Image opacity percentage (10–100) */
  opacity: number;
  /** Dark scrim overlay strength over backgrounds/banners (0–90) */
  overlayOpacity: number;
  /** Corner radius preset */
  borderRadius: MediaRadiusPreset;
  /** Optional height preset */
  heightPreset: MediaHeightPreset;
}

export interface SiteMediaAsset {
  mediaId: string;
  title: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  storageProvider: 'firebase_storage' | 'firestore_fallback';
  storageUrl: string | null;
  storagePath: string | null;
  dataBase64: string | null;
  category: MediaSlotCategory;
  altText: string;
  width?: number | null;
  height?: number | null;
  uploadedBy: string;
  createdAt: string;
  updatedAt?: string;
}

export interface SiteMediaSlotConfig {
  slotKey: string;
  category: MediaSlotCategory;
  label: string;
  enabled: boolean;
  imageUrl: string | null;
  mediaId: string | null;
  storagePath: string | null;
  altText: string;
  settings: MediaDisplaySettings;
  updatedBy: string;
  updatedAt: string;
  publishedAt?: string | null;
}

export interface MediaSlotDefinition {
  slotKey: string;
  category: MediaSlotCategory;
  label: string;
  description: string;
  surface: 'visitor' | 'customer' | 'auth' | 'admin' | 'ai';
  slotKind: 'logo' | 'image' | 'background' | 'banner' | 'avatar';
  defaultSrc: string | null;
  defaultAlt: string;
  defaultEnabled: boolean;
  recommendedSize: string;
  defaultSettings: MediaDisplaySettings;
}

export interface ResolvedMediaSlot {
  slotKey: string;
  definition: MediaSlotDefinition | null;
  enabled: boolean;
  src: string | null;
  isCustom: boolean;
  isPreview: boolean;
  altText: string;
  settings: MediaDisplaySettings;
  imageStyle: React.CSSProperties;
  overlayStyle: React.CSSProperties;
  radiusClass: string;
}

export const DEFAULT_MEDIA_DISPLAY_SETTINGS: MediaDisplaySettings = {
  fit: 'cover',
  positionX: 50,
  positionY: 50,
  zoom: 1,
  crop: { x: 0, y: 0, width: 100, height: 100 },
  opacity: 100,
  overlayOpacity: 45,
  borderRadius: 'xl',
  heightPreset: 'standard',
};

export const MEDIA_CATEGORY_LABELS: Record<MediaSlotCategory, string> = {
  logos: 'Logos & Branding',
  backgrounds: 'Backgrounds & Banners',
  homepage: 'Homepage',
  investments: 'Investment Pages',
  dashboard: 'Customer Dashboard',
  ai_sections: 'AI Sections',
  promotions: 'Promotional Sections',
};

export const OFFICIAL_ORBITINVEST_LOGO_SRC =
  '/assets/aistudio/file_00000000167c8210828eaf2ed1ab5c8a_e3d10431.png';

export const MEDIA_SLOT_REGISTRY: MediaSlotDefinition[] = [
  // 1. LOGOS & BRANDING
  {
    slotKey: 'logo_main',
    category: 'logos',
    label: 'Main Website Header Logo',
    description: 'Primary ORBITINVEST brand logo rendered in the top visitor homepage navigation bar.',
    surface: 'visitor',
    slotKind: 'logo',
    defaultSrc: OFFICIAL_ORBITINVEST_LOGO_SRC,
    defaultAlt: 'ORBITINVEST — Invest · Grow · Prosper',
    defaultEnabled: true,
    recommendedSize: '1536 × 1024 px (3:2 PNG)',
    defaultSettings: {
      ...DEFAULT_MEDIA_DISPLAY_SETTINGS,
      fit: 'contain',
      overlayOpacity: 0,
      borderRadius: 'none',
    },
  },
  {
    slotKey: 'logo_footer',
    category: 'logos',
    label: 'Website Footer Logo',
    description: 'Brand logo shown in the visitor website footer. Independent from the header logo.',
    surface: 'visitor',
    slotKind: 'logo',
    defaultSrc: OFFICIAL_ORBITINVEST_LOGO_SRC,
    defaultAlt: 'ORBITINVEST — Invest · Grow · Prosper',
    defaultEnabled: true,
    recommendedSize: '1536 × 1024 px (3:2 PNG)',
    defaultSettings: {
      ...DEFAULT_MEDIA_DISPLAY_SETTINGS,
      fit: 'contain',
      overlayOpacity: 0,
      borderRadius: 'none',
    },
  },
  {
    slotKey: 'logo_customer_dashboard',
    category: 'logos',
    label: 'Customer Dashboard Logo',
    description: 'Logo displayed in the authenticated investor dashboard sidebar and mobile top bar.',
    surface: 'customer',
    slotKind: 'logo',
    defaultSrc: OFFICIAL_ORBITINVEST_LOGO_SRC,
    defaultAlt: 'ORBITINVEST — Invest · Grow · Prosper',
    defaultEnabled: true,
    recommendedSize: '1536 × 1024 px (3:2 PNG)',
    defaultSettings: {
      ...DEFAULT_MEDIA_DISPLAY_SETTINGS,
      fit: 'contain',
      overlayOpacity: 0,
      borderRadius: 'none',
    },
  },
  {
    slotKey: 'logo_auth_login',
    category: 'logos',
    label: 'Login Modal Logo',
    description: 'Branding emblem displayed at the top of the Investor Sign-In modal.',
    surface: 'auth',
    slotKind: 'logo',
    defaultSrc: OFFICIAL_ORBITINVEST_LOGO_SRC,
    defaultAlt: 'ORBITINVEST — Invest · Grow · Prosper',
    defaultEnabled: true,
    recommendedSize: '1536 × 1024 px (3:2 PNG)',
    defaultSettings: {
      ...DEFAULT_MEDIA_DISPLAY_SETTINGS,
      fit: 'contain',
      overlayOpacity: 0,
      borderRadius: 'none',
    },
  },
  {
    slotKey: 'logo_auth_signup',
    category: 'logos',
    label: 'Sign-Up Modal Logo',
    description: 'Branding emblem displayed at the top of the Create Account / Registration modal.',
    surface: 'auth',
    slotKind: 'logo',
    defaultSrc: OFFICIAL_ORBITINVEST_LOGO_SRC,
    defaultAlt: 'ORBITINVEST — Invest · Grow · Prosper',
    defaultEnabled: true,
    recommendedSize: '1536 × 1024 px (3:2 PNG)',
    defaultSettings: {
      ...DEFAULT_MEDIA_DISPLAY_SETTINGS,
      fit: 'contain',
      overlayOpacity: 0,
      borderRadius: 'none',
    },
  },
  {
    slotKey: 'logo_admin_portal',
    category: 'logos',
    label: 'Super Admin Portal Logo',
    description: 'Branding logo shown on the Administrator Security Gate and Admin Portal header.',
    surface: 'admin',
    slotKind: 'logo',
    defaultSrc: OFFICIAL_ORBITINVEST_LOGO_SRC,
    defaultAlt: 'ORBITINVEST — Invest · Grow · Prosper',
    defaultEnabled: true,
    recommendedSize: '1536 × 1024 px (3:2 PNG)',
    defaultSettings: {
      ...DEFAULT_MEDIA_DISPLAY_SETTINGS,
      fit: 'contain',
      overlayOpacity: 0,
      borderRadius: 'none',
    },
  },

  // 2. BACKGROUNDS & BANNERS
  {
    slotKey: 'bg_homepage_hero',
    category: 'backgrounds',
    label: 'Homepage Hero Background Photo',
    description: 'Full-bleed atmospheric background image behind the main homepage hero headline and CTA.',
    surface: 'visitor',
    slotKind: 'background',
    defaultSrc: null,
    defaultAlt: 'ORBITINVEST Homepage Hero Background',
    defaultEnabled: true,
    recommendedSize: '1920 × 1080 px (JPG/WEBP)',
    defaultSettings: {
      ...DEFAULT_MEDIA_DISPLAY_SETTINGS,
      fit: 'cover',
      opacity: 35,
      overlayOpacity: 65,
      borderRadius: 'none',
    },
  },
  {
    slotKey: 'bg_investments_section',
    category: 'backgrounds',
    label: 'Investment Mandates Section Background',
    description: 'Background photo behind the Tesla, SpaceX, Combined & Strategies showcase section.',
    surface: 'visitor',
    slotKind: 'background',
    defaultSrc: null,
    defaultAlt: 'Investment Mandates Background',
    defaultEnabled: true,
    recommendedSize: '1920 × 900 px (JPG/WEBP)',
    defaultSettings: {
      ...DEFAULT_MEDIA_DISPLAY_SETTINGS,
      fit: 'cover',
      opacity: 25,
      overlayOpacity: 75,
      borderRadius: 'none',
    },
  },
  {
    slotKey: 'bg_customer_dashboard',
    category: 'backgrounds',
    label: 'Customer Dashboard Header Background',
    description: 'Background banner photo behind the investor dashboard welcome & summary strip.',
    surface: 'customer',
    slotKind: 'background',
    defaultSrc: null,
    defaultAlt: 'Customer Dashboard Header Background',
    defaultEnabled: true,
    recommendedSize: '1600 × 450 px (JPG/WEBP)',
    defaultSettings: {
      ...DEFAULT_MEDIA_DISPLAY_SETTINGS,
      fit: 'cover',
      opacity: 30,
      overlayOpacity: 70,
      borderRadius: 'xl',
    },
  },
  {
    slotKey: 'bg_auth_modal',
    category: 'backgrounds',
    label: 'Login & Sign-Up Header Banner',
    description: 'Optional background banner photo behind the Sign-In / Registration modal header.',
    surface: 'auth',
    slotKind: 'background',
    defaultSrc: null,
    defaultAlt: 'Authentication Header Banner',
    defaultEnabled: true,
    recommendedSize: '900 × 300 px (JPG/WEBP)',
    defaultSettings: {
      ...DEFAULT_MEDIA_DISPLAY_SETTINGS,
      fit: 'cover',
      opacity: 35,
      overlayOpacity: 65,
      borderRadius: 'none',
    },
  },

  // 3. HOMEPAGE IMAGES
  {
    slotKey: 'img_homepage_hero_card',
    category: 'homepage',
    label: 'Homepage Hero Showcase Card Image',
    description: 'Featured visual inside the right-hand portfolio & institutional wealth card on the homepage.',
    surface: 'visitor',
    slotKind: 'image',
    defaultSrc: '/assets/images/hero_wealth_aerospace.jpg',
    defaultAlt: 'ORBITINVEST Aerospace and EV Portfolio Intelligence',
    defaultEnabled: true,
    recommendedSize: '1200 × 800 px (JPG/WEBP)',
    defaultSettings: {
      ...DEFAULT_MEDIA_DISPLAY_SETTINGS,
      fit: 'cover',
      opacity: 100,
      overlayOpacity: 35,
      borderRadius: 'xl',
    },
  },
  {
    slotKey: 'img_homepage_about',
    category: 'homepage',
    label: 'Homepage About & Custody Feature Image',
    description: 'Institutional custody and transparent administration visual in the About ORBITINVEST section.',
    surface: 'visitor',
    slotKind: 'image',
    defaultSrc: '/assets/images/about_institutional.jpg',
    defaultAlt: 'ORBITINVEST Institutional Custody and Administration',
    defaultEnabled: true,
    recommendedSize: '1200 × 800 px (JPG/WEBP)',
    defaultSettings: {
      ...DEFAULT_MEDIA_DISPLAY_SETTINGS,
      fit: 'cover',
      opacity: 100,
      overlayOpacity: 25,
      borderRadius: 'xl',
    },
  },

  // 4. INVESTMENT PAGES
  {
    slotKey: 'img_plan_tesla',
    category: 'investments',
    label: 'Tesla (NASDAQ: TSLA) Mandate Image',
    description: 'Header image displayed on the Tesla Equity Mandate investment card.',
    surface: 'visitor',
    slotKind: 'image',
    defaultSrc: '/assets/images/plan_tesla_mobility.jpg',
    defaultAlt: 'Tesla Electric Mobility and Energy Mandate',
    defaultEnabled: true,
    recommendedSize: '1200 × 700 px (JPG/WEBP)',
    defaultSettings: {
      ...DEFAULT_MEDIA_DISPLAY_SETTINGS,
      fit: 'cover',
      opacity: 100,
      overlayOpacity: 40,
      borderRadius: 'none',
    },
  },
  {
    slotKey: 'img_plan_spacex',
    category: 'investments',
    label: 'SpaceX (NASDAQ: SPCX) Mandate Image',
    description: 'Header image displayed on the SpaceX Orbital Mandate investment card.',
    surface: 'visitor',
    slotKind: 'image',
    defaultSrc: '/assets/images/plan_spacex_aerospace.jpg',
    defaultAlt: 'SpaceX (NASDAQ: SPCX) Aerospace Equity Mandate',
    defaultEnabled: true,
    recommendedSize: '1200 × 700 px (JPG/WEBP)',
    defaultSettings: {
      ...DEFAULT_MEDIA_DISPLAY_SETTINGS,
      fit: 'cover',
      opacity: 100,
      overlayOpacity: 40,
      borderRadius: 'none',
    },
  },
  {
    slotKey: 'img_plan_combined',
    category: 'investments',
    label: 'Combined Tesla + SpaceX Portfolio Banner',
    description: 'Optional visual banner header for the Combined Dual Equity Mandate section.',
    surface: 'visitor',
    slotKind: 'banner',
    defaultSrc: null,
    defaultAlt: 'Combined Tesla and SpaceX Dual Equity Mandate',
    defaultEnabled: true,
    recommendedSize: '1400 × 420 px (JPG/WEBP)',
    defaultSettings: {
      ...DEFAULT_MEDIA_DISPLAY_SETTINGS,
      fit: 'cover',
      opacity: 90,
      overlayOpacity: 50,
      borderRadius: 'xl',
    },
  },
  {
    slotKey: 'img_plan_strategies',
    category: 'investments',
    label: '8 Investment Strategies Header Banner',
    description: 'Optional feature banner displayed above the 8 structured investment strategies.',
    surface: 'visitor',
    slotKind: 'banner',
    defaultSrc: null,
    defaultAlt: 'Structured Investment Strategies Showcase',
    defaultEnabled: true,
    recommendedSize: '1400 × 420 px (JPG/WEBP)',
    defaultSettings: {
      ...DEFAULT_MEDIA_DISPLAY_SETTINGS,
      fit: 'cover',
      opacity: 90,
      overlayOpacity: 50,
      borderRadius: 'xl',
    },
  },

  // 5. CUSTOMER DASHBOARD
  {
    slotKey: 'img_customer_sidebar_card',
    category: 'dashboard',
    label: 'Dashboard Sidebar Research Card Image',
    description: 'Visual thumbnail inside the left-hand sidebar research promo card of the Customer Dashboard.',
    surface: 'customer',
    slotKind: 'image',
    defaultSrc: '/assets/images/plan_spacex_aerospace.jpg',
    defaultAlt: 'ORBITINVEST Aerospace and EV Research Desk',
    defaultEnabled: true,
    recommendedSize: '800 × 450 px (JPG/WEBP)',
    defaultSettings: {
      ...DEFAULT_MEDIA_DISPLAY_SETTINGS,
      fit: 'cover',
      opacity: 100,
      overlayOpacity: 35,
      borderRadius: 'md',
    },
  },
  {
    slotKey: 'img_customer_avatar',
    category: 'dashboard',
    label: 'Default Investor Profile Avatar',
    description: 'Optional custom avatar slot for the Customer Dashboard (disabled by default with no stock portrait).',
    surface: 'customer',
    slotKind: 'avatar',
    defaultSrc: null,
    defaultAlt: 'Investor Profile',
    defaultEnabled: false,
    recommendedSize: '400 × 400 px (JPG/PNG/WEBP)',
    defaultSettings: {
      ...DEFAULT_MEDIA_DISPLAY_SETTINGS,
      fit: 'cover',
      opacity: 100,
      overlayOpacity: 0,
      borderRadius: 'full',
    },
  },
  {
    slotKey: 'img_customer_strategy_spotlight',
    category: 'dashboard',
    label: 'Dashboard Strategy Spotlight Image',
    description: 'Featured visual inside the Strategy Allocation spotlight panel in the Customer Dashboard.',
    surface: 'customer',
    slotKind: 'image',
    defaultSrc: '/assets/images/plan_tesla_mobility.jpg',
    defaultAlt: 'ORBITINVEST Strategy Allocation Spotlight',
    defaultEnabled: true,
    recommendedSize: '1000 × 560 px (JPG/WEBP)',
    defaultSettings: {
      ...DEFAULT_MEDIA_DISPLAY_SETTINGS,
      fit: 'cover',
      opacity: 100,
      overlayOpacity: 30,
      borderRadius: 'xl',
    },
  },

  // 6. ADMIN COPILOT & RESEARCH BANNERS
  {
    slotKey: 'img_ai_drawer_banner',
    category: 'ai_sections',
    label: 'ORBIT Admin Copilot Header Banner',
    description: 'Custom background artwork behind the internal Super Admin Copilot drawer header.',
    surface: 'ai',
    slotKind: 'background',
    defaultSrc: null,
    defaultAlt: 'ORBIT Admin Copilot Header',
    defaultEnabled: true,
    recommendedSize: '1000 × 320 px (JPG/WEBP)',
    defaultSettings: {
      ...DEFAULT_MEDIA_DISPLAY_SETTINGS,
      fit: 'cover',
      opacity: 40,
      overlayOpacity: 65,
      borderRadius: 'none',
    },
  },
  {
    slotKey: 'img_ai_intelligence_banner',
    category: 'ai_sections',
    label: 'Market Intelligence & SEC Research Banner',
    description: 'Visual banner shown above the Live Tesla & SpaceX Market Intelligence Hub.',
    surface: 'visitor',
    slotKind: 'banner',
    defaultSrc: null,
    defaultAlt: 'ORBITINVEST Market Intelligence Hub Banner',
    defaultEnabled: true,
    recommendedSize: '1600 × 420 px (JPG/WEBP)',
    defaultSettings: {
      ...DEFAULT_MEDIA_DISPLAY_SETTINGS,
      fit: 'cover',
      opacity: 85,
      overlayOpacity: 55,
      borderRadius: 'xl',
    },
  },

  // 7. PROMOTIONAL SECTIONS
  {
    slotKey: 'bg_promo_banner_visitor',
    category: 'promotions',
    label: 'Visitor Promotional Announcement Background',
    description: 'Background photo for the top Visitor Website promotional announcement banner.',
    surface: 'visitor',
    slotKind: 'background',
    defaultSrc: null,
    defaultAlt: 'Visitor Promotional Banner Background',
    defaultEnabled: true,
    recommendedSize: '1600 × 260 px (JPG/WEBP)',
    defaultSettings: {
      ...DEFAULT_MEDIA_DISPLAY_SETTINGS,
      fit: 'cover',
      opacity: 45,
      overlayOpacity: 60,
      borderRadius: 'xl',
    },
  },
  {
    slotKey: 'bg_promo_banner_customer',
    category: 'promotions',
    label: 'Customer Dashboard Promotional Banner Background',
    description: 'Background photo for the Customer Dashboard promotional announcement banner.',
    surface: 'customer',
    slotKind: 'background',
    defaultSrc: null,
    defaultAlt: 'Customer Promotional Banner Background',
    defaultEnabled: true,
    recommendedSize: '1600 × 260 px (JPG/WEBP)',
    defaultSettings: {
      ...DEFAULT_MEDIA_DISPLAY_SETTINGS,
      fit: 'cover',
      opacity: 45,
      overlayOpacity: 60,
      borderRadius: 'xl',
    },
  },
  {
    slotKey: 'img_trust_premium_banner',
    category: 'promotions',
    label: 'Trust Premium Loyalty Hero Background',
    description: 'Custom background artwork behind the ORBITINVEST Trust Premium & ORBIT XP membership overview banner.',
    surface: 'customer',
    slotKind: 'background',
    defaultSrc: null,
    defaultAlt: 'Trust Premium Membership Banner',
    defaultEnabled: true,
    recommendedSize: '1600 × 460 px (JPG/WEBP)',
    defaultSettings: {
      ...DEFAULT_MEDIA_DISPLAY_SETTINGS,
      fit: 'cover',
      opacity: 35,
      overlayOpacity: 65,
      borderRadius: 'xl',
    },
  },
];

export const MEDIA_SLOT_MAP: Record<string, MediaSlotDefinition> = Object.fromEntries(
  MEDIA_SLOT_REGISTRY.map((slot) => [slot.slotKey, slot])
);

export function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

export function isSafeMediaUrl(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/')) return !trimmed.startsWith('//');
  if (trimmed.startsWith('data:image/')) {
    return /^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);base64,/i.test(trimmed);
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function normalizeMediaDisplaySettings(
  raw?: Partial<MediaDisplaySettings> | null,
  base: MediaDisplaySettings = DEFAULT_MEDIA_DISPLAY_SETTINGS
): MediaDisplaySettings {
  const src = raw || {};
  const fit: MediaFitMode =
    src.fit === 'contain' || src.fit === 'fill' || src.fit === 'cover' ? src.fit : base.fit;
  const borderRadius: MediaRadiusPreset =
    src.borderRadius === 'none' ||
    src.borderRadius === 'md' ||
    src.borderRadius === 'xl' ||
    src.borderRadius === '2xl' ||
    src.borderRadius === 'full'
      ? src.borderRadius
      : base.borderRadius;
  const heightPreset: MediaHeightPreset =
    src.heightPreset === 'auto' ||
    src.heightPreset === 'compact' ||
    src.heightPreset === 'standard' ||
    src.heightPreset === 'tall'
      ? src.heightPreset
      : base.heightPreset;

  const cropX = clampNumber(src.crop?.x, 0, 90, base.crop.x);
  const cropY = clampNumber(src.crop?.y, 0, 90, base.crop.y);
  const cropWidth = clampNumber(src.crop?.width, 10, 100 - cropX, Math.min(base.crop.width, 100 - cropX));
  const cropHeight = clampNumber(src.crop?.height, 10, 100 - cropY, Math.min(base.crop.height, 100 - cropY));

  return {
    fit,
    positionX: clampNumber(src.positionX, 0, 100, base.positionX),
    positionY: clampNumber(src.positionY, 0, 100, base.positionY),
    zoom: Number(clampNumber(src.zoom, 1, 2.5, base.zoom).toFixed(2)),
    crop: {
      x: Number(cropX.toFixed(1)),
      y: Number(cropY.toFixed(1)),
      width: Number(cropWidth.toFixed(1)),
      height: Number(cropHeight.toFixed(1)),
    },
    opacity: Math.round(clampNumber(src.opacity, 10, 100, base.opacity)),
    overlayOpacity: Math.round(clampNumber(src.overlayOpacity, 0, 90, base.overlayOpacity)),
    borderRadius,
    heightPreset,
  };
}

export function getMediaRadiusClass(preset: MediaRadiusPreset): string {
  switch (preset) {
    case 'none':
      return 'rounded-none';
    case 'md':
      return 'rounded-lg';
    case 'xl':
      return 'rounded-xl';
    case '2xl':
      return 'rounded-2xl';
    case 'full':
      return 'rounded-full';
    default:
      return 'rounded-xl';
  }
}

export function buildMediaImageStyle(settings: MediaDisplaySettings): React.CSSProperties {
  const safe = normalizeMediaDisplaySettings(settings);
  const hasCrop =
    safe.crop.x > 0 || safe.crop.y > 0 || safe.crop.width < 100 || safe.crop.height < 100;
  const cropZoom = hasCrop
    ? Math.min(2.8, Math.max(100 / Math.max(10, safe.crop.width), 100 / Math.max(10, safe.crop.height)))
    : 1;
  const effectiveZoom = Number((safe.zoom * cropZoom).toFixed(3));
  const posX = hasCrop ? clampNumber(safe.crop.x + safe.crop.width / 2, 0, 100, safe.positionX) : safe.positionX;
  const posY = hasCrop ? clampNumber(safe.crop.y + safe.crop.height / 2, 0, 100, safe.positionY) : safe.positionY;

  return {
    objectFit: safe.fit,
    objectPosition: `${posX}% ${posY}%`,
    opacity: safe.opacity / 100,
    transform: effectiveZoom !== 1 ? `scale(${effectiveZoom})` : undefined,
    transformOrigin: `${posX}% ${posY}%`,
  };
}

export function buildMediaOverlayStyle(settings: MediaDisplaySettings): React.CSSProperties {
  const safe = normalizeMediaDisplaySettings(settings);
  return {
    backgroundColor: `rgba(6, 13, 31, ${(safe.overlayOpacity / 100).toFixed(2)})`,
  };
}

export function resolveMediaSlot(
  slotKey: string,
  publishedSlots: Record<string, SiteMediaSlotConfig>,
  previewOverrides: Record<string, SiteMediaSlotConfig>,
  isPreviewMode: boolean,
  fallbackSrcOverride?: string | null
): ResolvedMediaSlot {
  const def = MEDIA_SLOT_MAP[slotKey] || null;
  const previewConfig = isPreviewMode ? previewOverrides[slotKey] : undefined;
  const publishedConfig = publishedSlots[slotKey];
  const activeConfig = previewConfig || publishedConfig;

  const baseSettings = def?.defaultSettings || DEFAULT_MEDIA_DISPLAY_SETTINGS;
  const settings = normalizeMediaDisplaySettings(activeConfig?.settings, baseSettings);

  const enabled = activeConfig ? Boolean(activeConfig.enabled) : def ? def.defaultEnabled : true;
  const customUrl = activeConfig?.imageUrl && isSafeMediaUrl(activeConfig.imageUrl) ? activeConfig.imageUrl : null;
  const defaultSrc =
    fallbackSrcOverride && isSafeMediaUrl(fallbackSrcOverride)
      ? fallbackSrcOverride
      : def?.defaultSrc || null;

  const src = enabled ? customUrl || defaultSrc : null;
  const altText = activeConfig?.altText?.trim() || def?.defaultAlt || 'ORBITINVEST Visual';

  return {
    slotKey,
    definition: def,
    enabled,
    src,
    isCustom: Boolean(customUrl),
    isPreview: Boolean(previewConfig),
    altText,
    settings,
    imageStyle: buildMediaImageStyle(settings),
    overlayStyle: buildMediaOverlayStyle(settings),
    radiusClass: getMediaRadiusClass(settings.borderRadius),
  };
}

export function resolveAssetDisplayUrl(asset: Pick<SiteMediaAsset, 'storageUrl' | 'dataBase64' | 'mimeType'>): string | null {
  if (asset.storageUrl && isSafeMediaUrl(asset.storageUrl)) {
    return asset.storageUrl;
  }
  if (asset.dataBase64) {
    if (asset.dataBase64.startsWith('data:image/')) {
      return isSafeMediaUrl(asset.dataBase64) ? asset.dataBase64 : null;
    }
    const safeMime = asset.mimeType || 'image/jpeg';
    return `data:${safeMime};base64,${asset.dataBase64}`;
  }
  return null;
}

/**
 * Browser-side HTML5 Canvas image cropper and optional size optimizer.
 * Works directly on phone and desktop file uploads.
 */
export async function processImageFileWithCanvas(params: {
  file: File;
  crop?: MediaCropRect | null;
  maxDimensionPx?: number;
  quality?: number;
  targetMimeType?: 'image/webp' | 'image/jpeg' | 'image/png';
}): Promise<{
  blob: Blob;
  width: number;
  height: number;
  mimeType: string;
}> {
  const { file, crop, maxDimensionPx = 2200, quality = 0.88 } = params;
  // Pass SVGs and GIFs through untouched so vector crispness / animation is preserved
  if (file.type === 'image/svg+xml' || file.type === 'image/gif') {
    return {
      blob: file,
      width: 0,
      height: 0,
      mimeType: file.type,
    };
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode selected image file.'));
      el.src = objectUrl;
    });

    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;

    const sx = crop ? Math.round((clampNumber(crop.x, 0, 90, 0) / 100) * natW) : 0;
    const sy = crop ? Math.round((clampNumber(crop.y, 0, 90, 0) / 100) * natH) : 0;
    const sw = crop
      ? Math.max(1, Math.round((clampNumber(crop.width, 10, 100, 100) / 100) * natW))
      : natW;
    const sh = crop
      ? Math.max(1, Math.round((clampNumber(crop.height, 10, 100, 100) / 100) * natH))
      : natH;

    const clampedSw = Math.min(sw, natW - sx);
    const clampedSh = Math.min(sh, natH - sy);

    let outW = clampedSw;
    let outH = clampedSh;
    if (outW > maxDimensionPx || outH > maxDimensionPx) {
      const ratio = Math.min(maxDimensionPx / outW, maxDimensionPx / outH);
      outW = Math.max(1, Math.round(outW * ratio));
      outH = Math.max(1, Math.round(outH * ratio));
    }

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { blob: file, width: natW, height: natH, mimeType: file.type || 'image/jpeg' };
    }
    ctx.drawImage(img, sx, sy, clampedSw, clampedSh, 0, 0, outW, outH);

    const outMime =
      params.targetMimeType ||
      (file.type === 'image/png' ? 'image/png' : file.type === 'image/webp' ? 'image/webp' : 'image/jpeg');

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (result) => {
          if (result) resolve(result);
          else reject(new Error('Image export failed in browser canvas.'));
        },
        outMime,
        outMime === 'image/png' ? undefined : quality
      );
    });

    return {
      blob,
      width: outW,
      height: outH,
      mimeType: outMime,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function blobToRawBase64(blob: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to encode image bytes.'));
    reader.readAsDataURL(blob);
  });
}
