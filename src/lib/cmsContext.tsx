import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { SiteContentRecord, SiteFeatureRecord } from '../types';
import {
  applyGlobalFeatureRenames,
  CMS_ALL_BLOCK_ITEMS,
  CMS_BANNER_KEYS,
  CMS_BLOCK_ITEM_MAP,
  CMS_BLOCKS_CONFIG_KEY,
  CMS_FIELD_MAP,
  CMS_LAYOUT_KEYS,
  CmsBannerConfig,
  CmsBlockControlState,
  CmsSectionItem,
  createDefaultBlockControlState,
  getOrderedItemsForGroup,
  isBlockVisibleInState,
  parseCmsBanner,
  parseCmsBlockControlState,
  parseCmsSections,
  resolveSiteContentValue,
} from './cmsRegistry';
import {
  ResolvedMediaSlot,
  resolveMediaSlot,
  SiteMediaSlotConfig,
} from './mediaRegistry';

export interface CmsContextValue {
  siteContent: Record<string, SiteContentRecord>;
  siteFeatures: Record<string, SiteFeatureRecord>;
  mediaSlots: Record<string, SiteMediaSlotConfig>;
  isPreviewMode: boolean;
  previewOverrides: Record<string, string>;
  mediaPreviewOverrides: Record<string, SiteMediaSlotConfig>;
  blockControls: CmsBlockControlState;
  setPreviewMode: (enabled: boolean) => void;
  setPreviewOverride: (key: string, value: string) => void;
  clearPreviewOverrides: () => void;
  setMediaPreviewOverride: (slotKey: string, config: SiteMediaSlotConfig | null) => void;
  clearMediaPreviewOverrides: () => void;
  /** Resolve a CMS key with live Firestore override + optional draft preview + global brand rename propagation. Returns '' when intentionally cleared. */
  getText: (key: string, fallback?: string) => string;
  /** Returns resolved text or null when empty/cleared — use for zero-trace rendering */
  getVisibleText: (key: string, fallback?: string) => string | null;
  /** True when Super Admin explicitly cleared this content key to remove it completely */
  isContentCleared: (key: string) => boolean;
  /** Returns only explicit CMS override (or preview override), or null if untouched */
  getExplicitOverride: (key: string) => string | null;
  /** Apply global feature renames (e.g., ORBIT TRUST PREMIUM -> ORBIT PREMIUM) to any text string */
  applyRenames: (text: string) => string;
  /** Ordered built-in + custom sections for a surface */
  getSections: (surface: 'visitor' | 'customer' | 'admin') => CmsSectionItem[];
  /** Check whether a built-in section is currently visible */
  isBuiltinSectionVisible: (surface: 'visitor' | 'customer' | 'admin', builtinKey: string) => boolean;
  /** Granular ON/OFF visibility check for any section card, feature, tab, chart, or test item */
  isBlockVisible: (blockId: string, defaultVisible?: boolean) => boolean;
  /** Sort a list of cards/items according to Super Admin's saved drag-and-drop position order */
  getOrderedBlocks: <T extends { id: string }>(groupId: string, items: T[]) => T[];
  /** Active announcement / promotional banner for a surface */
  getBanner: (surface: 'visitor' | 'customer' | 'admin') => CmsBannerConfig;
  /** Feature flag lookup */
  isFeatureEnabled: (featureKey: string, defaultEnabled?: boolean) => boolean;
  /** Resolve an independent platform image, logo, background, or banner slot */
  getMediaSlot: (slotKey: string, fallbackSrcOverride?: string | null) => ResolvedMediaSlot;
}

const defaultLookup = (key: string, fallback?: string): string => {
  const def = CMS_FIELD_MAP[key];
  return fallback ?? def?.defaultValue ?? '';
};

const DEFAULT_BLOCK_STATE = createDefaultBlockControlState();

const CmsContext = createContext<CmsContextValue>({
  siteContent: {},
  siteFeatures: {},
  mediaSlots: {},
  isPreviewMode: false,
  previewOverrides: {},
  mediaPreviewOverrides: {},
  blockControls: DEFAULT_BLOCK_STATE,
  setPreviewMode: () => {},
  setPreviewOverride: () => {},
  clearPreviewOverrides: () => {},
  setMediaPreviewOverride: () => {},
  clearMediaPreviewOverrides: () => {},
  getText: defaultLookup,
  getVisibleText: (key, fallback) => {
    const val = defaultLookup(key, fallback);
    return val.trim() ? val : null;
  },
  isContentCleared: () => false,
  getExplicitOverride: () => null,
  applyRenames: (text) => text,
  getSections: (surface) => parseCmsSections(surface, null),
  isBuiltinSectionVisible: () => true,
  isBlockVisible: (blockId, defaultVisible = true) =>
    isBlockVisibleInState(blockId, DEFAULT_BLOCK_STATE, defaultVisible),
  getOrderedBlocks: (_groupId, items) => items,
  getBanner: (surface) => parseCmsBanner(surface, null),
  isFeatureEnabled: (_key, defaultEnabled = true) => defaultEnabled,
  getMediaSlot: (slotKey, fallbackSrcOverride) =>
    resolveMediaSlot(slotKey, {}, {}, false, fallbackSrcOverride),
});

export function CmsProvider({
  siteContent,
  siteFeatures,
  mediaSlots = {},
  children,
}: {
  siteContent: Record<string, SiteContentRecord>;
  siteFeatures: Record<string, SiteFeatureRecord>;
  mediaSlots?: Record<string, SiteMediaSlotConfig>;
  children: React.ReactNode;
}) {
  const [isPreviewMode, setPreviewMode] = useState(false);
  const [previewOverrides, setPreviewOverrides] = useState<Record<string, string>>({});
  const [mediaPreviewOverrides, setMediaPreviewOverrides] = useState<
    Record<string, SiteMediaSlotConfig>
  >({});

  const setPreviewOverride = useCallback((key: string, value: string) => {
    setPreviewOverrides((prev) => ({ ...prev, [key]: value }));
  }, []);

  const clearPreviewOverrides = useCallback(() => {
    setPreviewOverrides({});
    setMediaPreviewOverrides({});
    setPreviewMode(false);
  }, []);

  const setMediaPreviewOverride = useCallback(
    (slotKey: string, config: SiteMediaSlotConfig | null) => {
      setMediaPreviewOverrides((prev) => {
        if (!config) {
          const next = { ...prev };
          delete next[slotKey];
          return next;
        }
        return { ...prev, [slotKey]: config };
      });
    },
    []
  );

  const clearMediaPreviewOverrides = useCallback(() => {
    setMediaPreviewOverrides({});
  }, []);

  const getExplicitOverride = useCallback(
    (key: string): string | null =>
      resolveSiteContentValue(key, siteContent, previewOverrides, isPreviewMode),
    [siteContent, previewOverrides, isPreviewMode]
  );

  const blockControls = useMemo<CmsBlockControlState>(() => {
    const raw = getExplicitOverride(CMS_BLOCKS_CONFIG_KEY);
    return parseCmsBlockControlState(raw);
  }, [getExplicitOverride]);

  const applyRenames = useCallback(
    (text: string): string => applyGlobalFeatureRenames(text, getExplicitOverride),
    [getExplicitOverride]
  );

  const getText = useCallback(
    (key: string, fallback?: string): string => {
      const explicit = getExplicitOverride(key);
      if (explicit !== null) {
        if (explicit === '') return '';
        if (key.startsWith('brand.')) return explicit;
        return applyRenames(explicit);
      }
      const base = fallback ?? CMS_FIELD_MAP[key]?.defaultValue ?? '';
      if (!base.trim()) return '';
      if (key.startsWith('brand.')) return base;
      return applyRenames(base);
    },
    [getExplicitOverride, applyRenames]
  );

  const getVisibleText = useCallback(
    (key: string, fallback?: string): string | null => {
      const resolved = getText(key, fallback);
      return resolved.trim() ? resolved : null;
    },
    [getText]
  );

  const isContentCleared = useCallback(
    (key: string): boolean => getExplicitOverride(key) === '',
    [getExplicitOverride]
  );

  const getSections = useCallback(
    (surface: 'visitor' | 'customer' | 'admin'): CmsSectionItem[] => {
      const layoutKey = CMS_LAYOUT_KEYS[surface];
      const raw = getExplicitOverride(layoutKey);
      return parseCmsSections(surface, raw);
    },
    [getExplicitOverride]
  );

  const isBuiltinSectionVisible = useCallback(
    (surface: 'visitor' | 'customer' | 'admin', builtinKey: string): boolean => {
      const sections = getSections(surface);
      const found = sections.find((s) => s.kind === 'builtin' && s.builtinKey === builtinKey);
      return found ? found.visible : true;
    },
    [getSections]
  );

  const isFeatureEnabled = useCallback(
    (featureKey: string, defaultEnabled = true): boolean => {
      const rec = siteFeatures[featureKey];
      return rec ? rec.enabled : defaultEnabled;
    },
    [siteFeatures]
  );

  const isBlockVisible = useCallback(
    (blockId: string, defaultVisible?: boolean): boolean => {
      const def = CMS_BLOCK_ITEM_MAP[blockId];
      if (def?.linkedFeatureKey) {
        const linkedRec = siteFeatures[def.linkedFeatureKey];
        if (linkedRec && linkedRec.enabled === false) {
          return false;
        }
        const masterBlock = CMS_ALL_BLOCK_ITEMS.find(
          (item) =>
            item.groupId === 'platform_features_and_tests' &&
            item.linkedFeatureKey === def.linkedFeatureKey
        );
        if (masterBlock && masterBlock.id !== blockId) {
          const masterVisible = isBlockVisibleInState(
            masterBlock.id,
            blockControls,
            masterBlock.defaultVisible
          );
          if (!masterVisible) {
            return false;
          }
          // Core customer funding tabs (Deposit & Withdraw) follow their enabled master feature
          // so a stale tab-level desync can never lock customers out while Deposit/Withdrawal Center is ON.
          if (
            (def.linkedFeatureKey === 'deposit_center' ||
              def.linkedFeatureKey === 'withdrawal_center') &&
            linkedRec?.enabled !== false
          ) {
            return true;
          }
        }
      }
      return isBlockVisibleInState(blockId, blockControls, defaultVisible);
    },
    [blockControls, siteFeatures]
  );

  const getOrderedBlocks = useCallback(
    <T extends { id: string }>(groupId: string, items: T[]): T[] =>
      getOrderedItemsForGroup(groupId, items, blockControls),
    [blockControls]
  );

  const getBanner = useCallback(
    (surface: 'visitor' | 'customer' | 'admin'): CmsBannerConfig => {
      const raw = getExplicitOverride(CMS_BANNER_KEYS[surface]);
      const parsed = parseCmsBanner(surface, raw);
      return {
        ...parsed,
        badge: applyRenames(parsed.badge),
        headline: applyRenames(parsed.headline),
        message: applyRenames(parsed.message),
        ctaLabel: applyRenames(parsed.ctaLabel),
      };
    },
    [getExplicitOverride, applyRenames]
  );

  const getMediaSlot = useCallback(
    (slotKey: string, fallbackSrcOverride?: string | null): ResolvedMediaSlot =>
      resolveMediaSlot(
        slotKey,
        mediaSlots,
        mediaPreviewOverrides,
        isPreviewMode,
        fallbackSrcOverride
      ),
    [mediaSlots, mediaPreviewOverrides, isPreviewMode]
  );

  const value = useMemo<CmsContextValue>(
    () => ({
      siteContent,
      siteFeatures,
      mediaSlots,
      isPreviewMode,
      previewOverrides,
      mediaPreviewOverrides,
      blockControls,
      setPreviewMode,
      setPreviewOverride,
      clearPreviewOverrides,
      setMediaPreviewOverride,
      clearMediaPreviewOverrides,
      getText,
      getVisibleText,
      isContentCleared,
      getExplicitOverride,
      applyRenames,
      getSections,
      isBuiltinSectionVisible,
      isBlockVisible,
      getOrderedBlocks,
      getBanner,
      isFeatureEnabled,
      getMediaSlot,
    }),
    [
      siteContent,
      siteFeatures,
      mediaSlots,
      isPreviewMode,
      previewOverrides,
      mediaPreviewOverrides,
      blockControls,
      setPreviewOverride,
      clearPreviewOverrides,
      setMediaPreviewOverride,
      clearMediaPreviewOverrides,
      getText,
      getVisibleText,
      isContentCleared,
      getExplicitOverride,
      applyRenames,
      getSections,
      isBuiltinSectionVisible,
      isBlockVisible,
      getOrderedBlocks,
      getBanner,
      isFeatureEnabled,
      getMediaSlot,
    ]
  );

  return <CmsContext.Provider value={value}>{children}</CmsContext.Provider>;
}

export function useCms(): CmsContextValue {
  return useContext(CmsContext);
}
