import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  CheckCircle2,
  Eraser,
  Eye,
  EyeOff,
  FileText,
  Globe2,
  GripVertical,
  Image as ImageIcon,
  Layers,
  LayoutList,
  Megaphone,
  MousePointer2,
  Plus,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Tag,
  Trash2,
  Upload,
} from 'lucide-react';
import { collection, getDocs } from 'firebase/firestore';
import { db } from '../lib/firebase';
import {
  InvestmentPlan,
  SiteContentRecord,
  SiteFeatureRecord,
  StrategyProfileRecord,
} from '../types';
import {
  CMS_ALL_BLOCK_ITEMS,
  CMS_BANNER_KEYS,
  CMS_BLOCK_GROUPS,
  CMS_BLOCKS_CONFIG_KEY,
  CMS_FIELD_REGISTRY,
  CMS_LAYOUT_KEYS,
  CmsBannerConfig,
  CmsBlockCategory,
  CmsBlockControlState,
  CmsFieldDefinition,
  CmsSectionItem,
  CmsSurface,
  DEFAULT_CMS_SECTIONS,
  createDefaultBlockControlState,
  getOrderedItemsForGroup,
  isBlockVisibleInState,
  parseCmsBanner,
  parseCmsBlockControlState,
  parseCmsSections,
  reorderList,
  serializeCmsBlockControlState,
  serializeCmsSections,
} from '../lib/cmsRegistry';
import { useCms } from '../lib/cmsContext';
import { CmsCustomSectionBlock } from './CmsBlocks';
import { dedupeSiteContentByLatest } from '../lib/firestoreBootstrap';
import {
  AdminWorkspaceSnapshot,
  superAdminBulkUpsertSiteContent,
  superAdminDeleteCmsCampaign,
  superAdminDeleteCmsLesson,
  superAdminDeleteSiteContent,
  superAdminDeleteSiteFeature,
  superAdminDeleteSiteMedia,
  superAdminRestoreSiteContentRevision,
  superAdminToggleSiteFeature,
  superAdminUpdateInvestmentPlan,
  superAdminUpdateStrategyProfile,
  superAdminUploadSiteMedia,
  superAdminUpsertCmsCampaign,
  superAdminUpsertCmsLesson,
  superAdminUpsertSiteContent,
} from '../lib/firestoreAdmin';

interface SiteEditorPanelProps {
  adminUid: string;
  isSuperAdmin: boolean;
  siteContent: SiteContentRecord[];
  siteFeatures: SiteFeatureRecord[];
  siteRevisions: AdminWorkspaceSnapshot['siteRevisions'];
  siteMedia: AdminWorkspaceSnapshot['siteMedia'];
  plans?: InvestmentPlan[];
  strategyProfiles?: StrategyProfileRecord[];
  onEnableVisualEditing: () => void;
  onRefresh: () => Promise<void>;
  onRefreshPublic?: () => void;
}

type CmsStudioTab =
  | 'visibility'
  | 'sections'
  | 'copy'
  | 'renamer'
  | 'banners'
  | 'strategies_edu'
  | 'media_revisions';

interface LessonRow {
  id: string;
  code: string;
  title: string;
  category: string;
  summary: string;
  contentBody: string;
  durationMinutes: number;
  xpReward: number;
  sortOrder: number;
  isEnabled: boolean;
}

interface CampaignRow {
  id: string;
  code: string;
  title: string;
  description: string;
  category: 'campaign' | 'announcement';
  rewardType: 'xp_bonus' | 'fee_waiver' | 'badge' | 'announcement';
  rewardXp: number;
  isActive: boolean;
}

const SURFACE_LABELS: Record<'all' | CmsSurface | 'custom', string> = {
  all: 'All Platform Copy',
  global_brand: 'Brand & Feature Names',
  visitor: 'Visitor Website',
  customer: 'Customer Dashboard',
  admin: 'Super Admin Dashboard',
  custom: 'Custom Keys',
};

const BRAND_RENAME_KEYS = [
  'brand.company.name',
  'brand.company.tagline',
  'brand.trust_premium.full_name',
  'brand.trust_premium.name',
  'brand.trust_premium.short_name',
  'brand.trust_premium.tagline',
  'brand.xp.name',
  'brand.copilot.name',
];

export function SiteEditorPanel({
  adminUid,
  isSuperAdmin,
  siteContent,
  siteFeatures,
  siteRevisions,
  siteMedia,
  plans = [],
  strategyProfiles = [],
  onEnableVisualEditing,
  onRefresh,
  onRefreshPublic,
}: SiteEditorPanelProps) {
  const { isPreviewMode, setPreviewMode, setPreviewOverride, clearPreviewOverrides, applyRenames } =
    useCms();

  const [studioTab, setStudioTab] = useState<CmsStudioTab>('visibility');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);

  const contentByKey = useMemo(() => dedupeSiteContentByLatest(siteContent), [siteContent]);

  // ==================== TAB 1: ALL COPY & LABELS ====================
  const [searchQuery, setSearchQuery] = useState('');
  const [surfaceFilter, setSurfaceFilter] = useState<'all' | CmsSurface | 'custom'>('all');
  const [selectedKey, setSelectedKey] = useState<string>('homepage.hero.title');
  const [draftValue, setDraftValue] = useState<string>('');
  const [draftLabel, setDraftLabel] = useState<string>('');
  const [draftSection, setDraftSection] = useState<string>('visitor');
  const [draftReason, setDraftReason] = useState<string>('Super Admin Global CMS update');
  const [showNewKeyForm, setShowNewKeyForm] = useState(false);
  const [newKeyInput, setNewKeyInput] = useState('');
  const [newKeyLabel, setNewKeyLabel] = useState('');
  const [newKeySurface, setNewKeySurface] = useState<CmsSurface>('visitor');
  const [newKeyValue, setNewKeyValue] = useState('');

  const combinedCopyEntries = useMemo(() => {
    const knownKeys = new Set(CMS_FIELD_REGISTRY.map((f) => f.key));
    const entries: Array<CmsFieldDefinition & { isCustom?: boolean }> = CMS_FIELD_REGISTRY.map(
      (f) => ({ ...f })
    );
    for (const row of siteContent) {
      if (
        !knownKeys.has(row.contentKey) &&
        !row.contentKey.startsWith('cms.layout.') &&
        !row.contentKey.startsWith('cms.banner.') &&
        !row.contentKey.startsWith('cms.blocks.')
      ) {
        entries.push({
          key: row.contentKey,
          surface:
            row.section === 'visitor' ||
            row.section === 'customer' ||
            row.section === 'admin' ||
            row.section === 'global_brand'
              ? row.section
              : 'visitor',
          group: 'Custom CMS Keys',
          label: row.label || row.contentKey,
          description: `Custom Firestore key (${row.section})`,
          defaultValue: '',
          multiline: row.content.length > 80,
          isCustom: true,
        });
      }
    }
    return entries;
  }, [siteContent]);

  const filteredCopyEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return combinedCopyEntries.filter((item) => {
      if (surfaceFilter === 'custom') {
        if (!item.isCustom) return false;
      } else if (surfaceFilter !== 'all' && item.surface !== surfaceFilter) {
        return false;
      }
      if (!q) return true;
      const stored = contentByKey[item.key]?.content || '';
      return (
        item.key.toLowerCase().includes(q) ||
        item.label.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.defaultValue.toLowerCase().includes(q) ||
        stored.toLowerCase().includes(q)
      );
    });
  }, [combinedCopyEntries, surfaceFilter, searchQuery, contentByKey]);

  const selectedDef = useMemo(
    () => combinedCopyEntries.find((e) => e.key === selectedKey) || combinedCopyEntries[0],
    [combinedCopyEntries, selectedKey]
  );

  useEffect(() => {
    if (!selectedDef) return;
    const existing = contentByKey[selectedDef.key];
    setDraftValue(existing ? existing.content : selectedDef.defaultValue);
    setDraftLabel(existing?.label || selectedDef.label);
    setDraftSection(existing?.section || selectedDef.surface);
  }, [selectedDef, contentByKey]);

  const handleSaveCopyItem = async (publishLive: boolean, overrideValue?: string) => {
    if (!isSuperAdmin || !selectedDef) {
      setError('Only Super Administrators may save or publish CMS content.');
      return;
    }
    const nextValue = overrideValue !== undefined ? overrideValue : draftValue;
    const isCleared = nextValue.trim() === '';
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await superAdminUpsertSiteContent({
        adminUid,
        contentId: contentByKey[selectedDef.key]?.id,
        section: draftSection || selectedDef.surface,
        contentKey: selectedDef.key,
        label: draftLabel || selectedDef.label,
        content: isCleared ? '' : nextValue,
        contentType: nextValue.includes('\n') ? 'richtext' : 'text',
        isPublished: publishLive,
        reason:
          draftReason ||
          (isCleared
            ? publishLive
              ? 'Removed content completely via Global CMS (zero-trace)'
              : 'Cleared draft content via Global CMS'
            : publishLive
              ? 'Published via Global CMS'
              : 'Saved draft via Global CMS'),
      });
      if (!publishLive) {
        setPreviewOverride(selectedDef.key, isCleared ? '' : nextValue);
        setPreviewMode(true);
      }
      setMessage(
        isCleared
          ? publishLive
            ? `Removed "${selectedDef.label}" completely from the customer-facing platform with zero visible trace.`
            : `Cleared "${selectedDef.label}" in Draft Preview Mode (zero visible trace).`
          : publishLive
            ? `Published "${selectedDef.label}" live across ORBITINVEST.`
            : `Saved draft for "${selectedDef.label}" (Draft Preview Mode enabled).`
      );
      await onRefresh();
      onRefreshPublic?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save CMS content.');
    } finally {
      setBusy(false);
    }
  };

  const handleResetCopyItem = async (key: string) => {
    if (!isSuperAdmin) return;
    const existing = contentByKey[key];
    if (!existing) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await superAdminDeleteSiteContent(existing.id);
      setMessage(`Deleted override / restored "${key}" cleanly.`);
      await onRefresh();
      onRefreshPublic?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete or reset key.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateCustomKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin || !newKeyInput.trim()) return;
    const cleanKey = newKeyInput.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '_');
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await superAdminUpsertSiteContent({
        adminUid,
        section: newKeySurface,
        contentKey: cleanKey,
        label: newKeyLabel.trim() || cleanKey,
        content: newKeyValue,
        contentType: newKeyValue.includes('\n') ? 'richtext' : 'text',
        isPublished: true,
        reason: 'Created custom Global CMS key',
      });
      setSelectedKey(cleanKey);
      setNewKeyInput('');
      setNewKeyLabel('');
      setNewKeyValue('');
      setShowNewKeyForm(false);
      setMessage(`Created and published custom CMS key "${cleanKey}".`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create custom CMS key.');
    } finally {
      setBusy(false);
    }
  };

  // ==================== TAB 2: GLOBAL FEATURE & BRAND RENAMER ====================
  const [brandDrafts, setBrandDrafts] = useState<Record<string, string>>({});

  useEffect(() => {
    const next: Record<string, string> = {};
    for (const key of BRAND_RENAME_KEYS) {
      const def = CMS_FIELD_REGISTRY.find((f) => f.key === key);
      next[key] = contentByKey[key] !== undefined ? contentByKey[key].content : (def?.defaultValue || '');
    }
    setBrandDrafts(next);
  }, [contentByKey]);

  const handleSaveBrandRenames = async (publishLive: boolean) => {
    if (!isSuperAdmin) {
      setError('Only Super Administrators may publish feature renames.');
      return;
    }
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const items = BRAND_RENAME_KEYS.map((key) => {
        const def = CMS_FIELD_REGISTRY.find((f) => f.key === key);
        const val = (
          brandDrafts[key] !== undefined ? brandDrafts[key] : (def?.defaultValue || '')
        ).trim();
        return {
          contentId: contentByKey[key]?.id,
          section: 'global_brand',
          contentKey: key,
          label: def?.label || key,
          content: val,
          contentType: 'text' as const,
          isPublished: publishLive,
        };
      });
      await superAdminBulkUpsertSiteContent({
        adminUid,
        items,
        reason: publishLive
          ? 'Global feature & brand rename published'
          : 'Global feature & brand rename saved as draft',
      });
      if (!publishLive) {
        items.forEach((it) => setPreviewOverride(it.contentKey, it.content));
        setPreviewMode(true);
      }
      setMessage(
        publishLive
          ? `Published ${items.length} global feature & brand names live across Visitor, Customer, and Super Admin surfaces.`
          : `Saved ${items.length} feature & brand names as drafts (Draft Preview Mode enabled).`
      );
      await onRefresh();
      onRefreshPublic?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save feature renames.');
    } finally {
      setBusy(false);
    }
  };

  // ==================== GRANULAR ON/OFF VISIBILITY & BLOCK ORDER STATE ====================
  const [blockDraft, setBlockDraft] = useState<CmsBlockControlState>(() =>
    createDefaultBlockControlState()
  );
  const [visibilityCategory, setVisibilityCategory] = useState<'all' | CmsBlockCategory>('all');
  const [visibilitySearch, setVisibilitySearch] = useState('');
  const [selectedNestedGroupId, setSelectedNestedGroupId] = useState<string>('opportunities_categories');
  const [dragBlockState, setDragBlockState] = useState<{
    groupId: string;
    fromIndex: number;
  } | null>(null);
  const [dragOverBlockState, setDragOverBlockState] = useState<{
    groupId: string;
    overIndex: number;
  } | null>(null);

  const featureByKey = useMemo(() => {
    const map: Record<string, SiteFeatureRecord> = {};
    for (const f of siteFeatures) {
      map[f.featureKey] = f;
    }
    return map;
  }, [siteFeatures]);

  useEffect(() => {
    const parsed = parseCmsBlockControlState(contentByKey[CMS_BLOCKS_CONFIG_KEY]?.content || null);
    const mergedVisibility = { ...parsed.visibility };
    for (const item of CMS_ALL_BLOCK_ITEMS) {
      if (item.linkedFeatureKey && featureByKey[item.linkedFeatureKey] !== undefined) {
        const featEnabled = featureByKey[item.linkedFeatureKey].enabled !== false;
        if (!featEnabled && mergedVisibility[item.id] !== false) {
          mergedVisibility[item.id] = false;
        } else if (
          featEnabled &&
          (item.linkedFeatureKey === 'deposit_center' ||
            item.linkedFeatureKey === 'withdrawal_center')
        ) {
          const masterItem = CMS_ALL_BLOCK_ITEMS.find(
            (c) =>
              c.groupId === 'platform_features_and_tests' &&
              c.linkedFeatureKey === item.linkedFeatureKey
          );
          const masterOn = masterItem
            ? isBlockVisibleInState(masterItem.id, parsed, masterItem.defaultVisible)
            : true;
          if (masterOn) {
            mergedVisibility[item.id] = true;
          }
        }
      }
    }
    setBlockDraft({ visibility: mergedVisibility, orders: parsed.orders });
  }, [contentByKey, featureByKey]);

  const toggleBlockVisibility = (blockId: string) => {
    setBlockDraft((prev) => {
      const current = isBlockVisibleInState(blockId, prev);
      const nextVal = !current;
      const nextVisibility = {
        ...prev.visibility,
        [blockId]: nextVal,
      };
      const targetDef = CMS_ALL_BLOCK_ITEMS.find((item) => item.id === blockId);
      if (targetDef?.linkedFeatureKey) {
        for (const peer of CMS_ALL_BLOCK_ITEMS) {
          if (peer.linkedFeatureKey === targetDef.linkedFeatureKey) {
            nextVisibility[peer.id] = nextVal;
          }
        }
      }
      return {
        ...prev,
        visibility: nextVisibility,
      };
    });
  };

  const moveBlockInGroup = (groupId: string, fromIndex: number, toIndex: number) => {
    const group = CMS_BLOCK_GROUPS.find((g) => g.groupId === groupId);
    if (!group || !group.reorderable) return;
    setBlockDraft((prev) => {
      const currentOrder =
        prev.orders[groupId] && prev.orders[groupId].length > 0
          ? prev.orders[groupId]
          : group.items.map((i) => i.id);
      const nextOrder = reorderList(currentOrder, fromIndex, toIndex);
      return {
        ...prev,
        orders: {
          ...prev.orders,
          [groupId]: nextOrder,
        },
      };
    });
  };

  const syncLinkedFeatureFlags = async (state: CmsBlockControlState) => {
    const featureUpdates: Array<{ key: string; title: string; description: string; enabled: boolean }> = [];
    const seenFeatureKeys = new Set<string>();
    for (const item of CMS_ALL_BLOCK_ITEMS) {
      if (!item.linkedFeatureKey || seenFeatureKeys.has(item.linkedFeatureKey)) continue;
      // Prefer master platform_features_and_tests switch if it shares a linkedFeatureKey with a tab
      const masterItem =
        CMS_ALL_BLOCK_ITEMS.find(
          (candidate) =>
            candidate.groupId === 'platform_features_and_tests' &&
            candidate.linkedFeatureKey === item.linkedFeatureKey
        ) || item;
      seenFeatureKeys.add(item.linkedFeatureKey);
      const desired = isBlockVisibleInState(masterItem.id, state, masterItem.defaultVisible);
      const existing = featureByKey[item.linkedFeatureKey];
      if (!existing || existing.enabled !== desired) {
        featureUpdates.push({
          key: item.linkedFeatureKey,
          title: existing?.title || masterItem.label,
          description: existing?.description || masterItem.description,
          enabled: desired,
        });
      }
    }
    for (const upd of featureUpdates) {
      await superAdminToggleSiteFeature({
        adminUid,
        featureKey: upd.key,
        title: upd.title,
        description: upd.description,
        enabled: upd.enabled,
      });
    }
  };

  const handleSaveBlockControls = async (publishLive: boolean) => {
    if (!isSuperAdmin) {
      setError('Only Super Administrators may save or publish visibility controls.');
      return;
    }
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const serialized = serializeCmsBlockControlState(blockDraft);
      await superAdminUpsertSiteContent({
        adminUid,
        contentId: contentByKey[CMS_BLOCKS_CONFIG_KEY]?.id,
        section: 'global_brand',
        contentKey: CMS_BLOCKS_CONFIG_KEY,
        label: 'Platform ON/OFF Visibility & Card Order Controls',
        content: serialized,
        contentType: 'json',
        isPublished: publishLive,
        reason: publishLive
          ? 'Published ON/OFF visibility switches & card ordering live'
          : 'Saved draft ON/OFF visibility switches & card ordering',
      });
      if (publishLive) {
        await syncLinkedFeatureFlags(blockDraft);
      } else {
        setPreviewOverride(CMS_BLOCKS_CONFIG_KEY, serialized);
        setPreviewMode(true);
      }
      setMessage(
        publishLive
          ? 'Published all ON/OFF visibility switches and block positions permanently to Firestore.'
          : 'Saved visibility switches as Draft Preview (Preview Mode enabled).'
      );
      await onRefresh();
      onRefreshPublic?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save visibility controls.');
    } finally {
      setBusy(false);
    }
  };

  const blockVisibilityStats = useMemo(() => {
    let onCount = 0;
    let offCount = 0;
    for (const item of CMS_ALL_BLOCK_ITEMS) {
      if (isBlockVisibleInState(item.id, blockDraft, item.defaultVisible)) {
        onCount += 1;
      } else {
        offCount += 1;
      }
    }
    return { total: CMS_ALL_BLOCK_ITEMS.length, onCount, offCount };
  }, [blockDraft]);

  const filteredBlockGroups = useMemo(() => {
    const q = visibilitySearch.trim().toLowerCase();
    return CMS_BLOCK_GROUPS.filter(
      (g) => visibilityCategory === 'all' || g.category === visibilityCategory
    )
      .map((g) => {
        const orderedItems = getOrderedItemsForGroup(g.groupId, g.items, blockDraft);
        const matchingItems = !q
          ? orderedItems
          : orderedItems.filter(
              (it) =>
                it.label.toLowerCase().includes(q) ||
                it.description.toLowerCase().includes(q) ||
                it.id.toLowerCase().includes(q) ||
                g.title.toLowerCase().includes(q)
            );
        return { ...g, items: matchingItems };
      })
      .filter((g) => g.items.length > 0);
  }, [visibilityCategory, visibilitySearch, blockDraft]);

  // ==================== TAB 3: SECTIONS & LAYOUT BUILDER (DRAG & DROP) ====================
  const [layoutSurface, setLayoutSurface] = useState<'visitor' | 'customer' | 'admin'>('visitor');
  const [sectionsDraft, setSectionsDraft] = useState<CmsSectionItem[]>([]);
  const [editingSectionId, setEditingSectionId] = useState<string | null>(null);
  const [bulletsText, setBulletsText] = useState('');
  const [dragSectionIndex, setDragSectionIndex] = useState<number | null>(null);
  const [dragOverSectionIndex, setDragOverSectionIndex] = useState<number | null>(null);

  useEffect(() => {
    const layoutKey = CMS_LAYOUT_KEYS[layoutSurface];
    const raw = contentByKey[layoutKey]?.content || null;
    const parsed = parseCmsSections(layoutSurface, raw);
    setSectionsDraft(parsed);
    setEditingSectionId((prev) =>
      prev && parsed.some((s) => s.id === prev) ? prev : parsed[0]?.id || null
    );
  }, [layoutSurface, contentByKey]);

  const activeSection = useMemo(
    () => sectionsDraft.find((s) => s.id === editingSectionId) || null,
    [sectionsDraft, editingSectionId]
  );

  const matchingNestedGroups = useMemo(() => {
    if (!activeSection || activeSection.kind !== 'builtin' || !activeSection.builtinKey) {
      return [];
    }
    return CMS_BLOCK_GROUPS.filter((g) => g.parentBuiltinKey === activeSection.builtinKey);
  }, [activeSection]);

  useEffect(() => {
    if (matchingNestedGroups.length > 0) {
      setSelectedNestedGroupId(matchingNestedGroups[0].groupId);
    }
  }, [matchingNestedGroups]);

  useEffect(() => {
    setBulletsText((activeSection?.bullets || []).join('\n'));
  }, [activeSection?.id]);

  const updateActiveSection = (patch: Partial<CmsSectionItem>) => {
    if (!editingSectionId) return;
    setSectionsDraft((prev) =>
      prev.map((s) => (s.id === editingSectionId ? { ...s, ...patch } : s))
    );
  };

  const reorderSectionTo = (fromIndex: number, toIndex: number) => {
    if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0) return;
    setSectionsDraft((prev) =>
      reorderList(prev, fromIndex, toIndex).map((s, idx) => ({ ...s, order: idx }))
    );
  };

  const moveSection = (index: number, delta: -1 | 1) => {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= sectionsDraft.length) return;
    reorderSectionTo(index, nextIdx);
  };

  const toggleSectionVisibility = (id: string) => {
    setSectionsDraft((prev) =>
      prev.map((s) => (s.id === id ? { ...s, visible: !s.visible } : s))
    );
  };

  const resetSurfaceOrderToDefault = () => {
    const defaults = DEFAULT_CMS_SECTIONS[layoutSurface];
    const customSecs = sectionsDraft.filter((s) => s.kind === 'custom');
    const merged = [
      ...defaults.map((def) => {
        const existing = sectionsDraft.find((s) => s.builtinKey === def.builtinKey);
        return existing ? { ...existing, visible: true } : { ...def };
      }),
      ...customSecs,
    ].map((s, idx) => ({ ...s, order: idx }));
    setSectionsDraft(merged);
    setMessage(`Reset ${layoutSurface} section order to default (click Publish Layout Live to save).`);
  };

  const addCustomSection = () => {
    const newId = `custom_${layoutSurface}_${Date.now().toString(36)}`;
    const newSec: CmsSectionItem = {
      id: newId,
      surface: layoutSurface,
      kind: 'custom',
      order: sectionsDraft.length,
      visible: true,
      eyebrow: 'FEATURED ANNOUNCEMENT',
      headline: 'New Custom Platform Section',
      subtitle: 'Write your own subtitle and supporting narrative directly below.',
      body: 'Add your custom business strategy note, investor education briefing, or promotional message here.',
      bullets: ['Key highlight one', 'Key highlight two'],
      ctaLabel: 'Learn More',
      ctaTarget: '#opportunities',
      styleTone: 'gold',
    };
    setSectionsDraft((prev) => [...prev, newSec]);
    setEditingSectionId(newId);
    setBulletsText((newSec.bullets || []).join('\n'));
  };

  const deleteCustomSection = async (id: string) => {
    const nextSections = sectionsDraft
      .filter((s) => !(s.id === id && s.kind === 'custom'))
      .map((s, idx) => ({ ...s, order: idx }));
    setSectionsDraft(nextSections);
    if (editingSectionId === id) {
      setEditingSectionId(nextSections[0]?.id || null);
    }
    if (!isSuperAdmin) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const layoutKey = CMS_LAYOUT_KEYS[layoutSurface];
      await superAdminUpsertSiteContent({
        adminUid,
        contentId: contentByKey[layoutKey]?.id,
        section: layoutSurface,
        contentKey: layoutKey,
        label: `Section Layout (${layoutSurface})`,
        content: serializeCmsSections(nextSections),
        contentType: 'json',
        isPublished: true,
        reason: `Deleted custom section "${id}" from ${layoutSurface}`,
      });
      setMessage(`Permanently deleted custom section from ${layoutSurface} layout.`);
      await onRefresh();
      onRefreshPublic?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to persist section deletion.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveLayout = async (publishLive: boolean) => {
    if (!isSuperAdmin) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const serializedLayout = serializeCmsSections(sectionsDraft);
      const serializedBlocks = serializeCmsBlockControlState(blockDraft);
      const layoutKey = CMS_LAYOUT_KEYS[layoutSurface];
      await superAdminBulkUpsertSiteContent({
        adminUid,
        items: [
          {
            contentId: contentByKey[layoutKey]?.id,
            section: layoutSurface,
            contentKey: layoutKey,
            label: `Section Layout (${layoutSurface})`,
            content: serializedLayout,
            contentType: 'json',
            isPublished: publishLive,
          },
          {
            contentId: contentByKey[CMS_BLOCKS_CONFIG_KEY]?.id,
            section: 'global_brand',
            contentKey: CMS_BLOCKS_CONFIG_KEY,
            label: 'Platform ON/OFF Visibility & Card Order Controls',
            content: serializedBlocks,
            contentType: 'json',
            isPublished: publishLive,
          },
        ],
        reason: publishLive
          ? `Published ${layoutSurface} drag-and-drop layout & nested block positions`
          : `Saved draft ${layoutSurface} layout & block positions`,
      });
      if (publishLive) {
        await syncLinkedFeatureFlags(blockDraft);
      } else {
        setPreviewOverride(layoutKey, serializedLayout);
        setPreviewOverride(CMS_BLOCKS_CONFIG_KEY, serializedBlocks);
        setPreviewMode(true);
      }
      setMessage(
        publishLive
          ? `Permanently saved & published ${layoutSurface} section positions, nested card order, and visibility switches live.`
          : `Saved ${layoutSurface} layout & block order as draft (Draft Preview Mode enabled).`
      );
      await onRefresh();
      onRefreshPublic?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save section layout.');
    } finally {
      setBusy(false);
    }
  };

  // ==================== TAB 4: BANNERS & ANNOUNCEMENTS ====================
  const [bannerSurface, setBannerSurface] = useState<'visitor' | 'customer' | 'admin'>('visitor');
  const [bannerDraft, setBannerDraft] = useState<CmsBannerConfig>(() =>
    parseCmsBanner('visitor', null)
  );

  useEffect(() => {
    const key = CMS_BANNER_KEYS[bannerSurface];
    setBannerDraft(parseCmsBanner(bannerSurface, contentByKey[key]?.content || null));
  }, [bannerSurface, contentByKey]);

  const handleSaveBanner = async (publishLive: boolean) => {
    if (!isSuperAdmin) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const key = CMS_BANNER_KEYS[bannerSurface];
      const serialized = JSON.stringify(bannerDraft);
      await superAdminUpsertSiteContent({
        adminUid,
        contentId: contentByKey[key]?.id,
        section: bannerSurface,
        contentKey: key,
        label: `Announcement Banner (${bannerSurface})`,
        content: serialized,
        contentType: 'json',
        isPublished: publishLive,
        reason: publishLive
          ? `Published ${bannerSurface} announcement banner`
          : `Saved draft ${bannerSurface} announcement banner`,
      });
      if (!publishLive) {
        setPreviewOverride(key, serialized);
        setPreviewMode(true);
      }
      setMessage(
        publishLive
          ? `Published ${bannerSurface} banner (${bannerDraft.enabled ? 'VISIBLE' : 'HIDDEN'}).`
          : `Saved ${bannerSurface} banner draft (Draft Preview Mode enabled).`
      );
      await onRefresh();
      onRefreshPublic?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save banner.');
    } finally {
      setBusy(false);
    }
  };

  // ==================== TAB 5: STRATEGIES, EDUCATIONAL CONTENT & CAMPAIGNS ====================
  const [selectedPlanCode, setSelectedPlanCode] = useState<string>(plans[0]?.code || 'TMS');
  const [planDraft, setPlanDraft] = useState<InvestmentPlan | null>(null);
  const [stratDraft, setStratDraft] = useState<StrategyProfileRecord | null>(null);

  const [lessons, setLessons] = useState<LessonRow[]>([]);
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [loadingEdu, setLoadingEdu] = useState(false);

  const [lessonForm, setLessonForm] = useState<LessonRow>({
    id: '',
    code: '',
    title: '',
    category: 'Market Education',
    summary: '',
    contentBody: '',
    durationMinutes: 5,
    xpReward: 50,
    sortOrder: 0,
    isEnabled: true,
  });

  const [campaignForm, setCampaignForm] = useState<CampaignRow>({
    id: '',
    code: '',
    title: '',
    description: '',
    category: 'announcement',
    rewardType: 'announcement',
    rewardXp: 0,
    isActive: true,
  });

  useEffect(() => {
    const foundPlan = plans.find((p) => p.code === selectedPlanCode) || plans[0] || null;
    setPlanDraft(foundPlan ? { ...foundPlan } : null);
    const foundStrat = strategyProfiles.find((s) => s.plan_code === selectedPlanCode) || null;
    setStratDraft(foundStrat ? { ...foundStrat } : null);
  }, [selectedPlanCode, plans, strategyProfiles]);

  const loadEducationalContent = useCallback(async () => {
    setLoadingEdu(true);
    try {
      const [lessSnap, campSnap] = await Promise.all([
        getDocs(collection(db, 'trustPremiumLessons')).catch(() => null),
        getDocs(collection(db, 'trustPremiumCampaigns')).catch(() => null),
      ]);
      setLessons(
        (lessSnap?.docs || [])
          .map((d) => {
            const x = d.data();
            return {
              id: d.id,
              code: String(x.code || d.id),
              title: String(x.title || ''),
              category: String(x.category || 'Education'),
              summary: String(x.summary || ''),
              contentBody: String(x.contentBody || ''),
              durationMinutes: Number(x.durationMinutes || 5),
              xpReward: Number(x.xpReward || 0),
              sortOrder: Number(x.sortOrder || 0),
              isEnabled: x.isEnabled !== false,
            };
          })
          .sort((a, b) => a.sortOrder - b.sortOrder)
      );
      setCampaigns(
        (campSnap?.docs || []).map((d) => {
          const x = d.data();
          return {
            id: d.id,
            code: String(x.code || d.id),
            title: String(x.title || ''),
            description: String(x.description || ''),
            category: x.category === 'campaign' ? 'campaign' : 'announcement',
            rewardType:
              x.rewardType === 'xp_bonus' || x.rewardType === 'fee_waiver' || x.rewardType === 'badge'
                ? x.rewardType
                : 'announcement',
            rewardXp: Number(x.rewardXp || 0),
            isActive: x.isActive !== false,
          };
        })
      );
    } finally {
      setLoadingEdu(false);
    }
  }, []);

  useEffect(() => {
    if (studioTab === 'strategies_edu') {
      void loadEducationalContent();
    }
  }, [studioTab, loadEducationalContent]);

  const handleSavePlanCopy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin || !planDraft) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await superAdminUpdateInvestmentPlan(planDraft);
      if (stratDraft) {
        await superAdminUpdateStrategyProfile(stratDraft);
      }
      setMessage(`Published updated strategy & plan wording for "${planDraft.name}" (${planDraft.code}).`);
      await onRefresh();
      onRefreshPublic?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update plan wording.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveLesson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin || !lessonForm.title.trim()) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await superAdminUpsertCmsLesson({
        id: lessonForm.id || undefined,
        code: lessonForm.code || lessonForm.title.slice(0, 24),
        title: lessonForm.title,
        category: lessonForm.category,
        summary: lessonForm.summary,
        contentBody: lessonForm.contentBody,
        durationMinutes: lessonForm.durationMinutes,
        xpReward: lessonForm.xpReward,
        sortOrder: lessonForm.sortOrder,
        isEnabled: lessonForm.isEnabled,
      });
      setMessage(`Published educational briefing "${lessonForm.title}" to Firestore.`);
      setLessonForm({
        id: '',
        code: '',
        title: '',
        category: 'Market Education',
        summary: '',
        contentBody: '',
        durationMinutes: 5,
        xpReward: 50,
        sortOrder: lessons.length,
        isEnabled: true,
      });
      await loadEducationalContent();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save educational briefing.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteLesson = async (id: string) => {
    if (!isSuperAdmin) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await superAdminDeleteCmsLesson(id);
      setMessage(`Deleted educational briefing "${id}".`);
      await loadEducationalContent();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete briefing.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin || !campaignForm.title.trim()) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await superAdminUpsertCmsCampaign({
        id: campaignForm.id || undefined,
        code: campaignForm.code || campaignForm.title.slice(0, 24),
        title: campaignForm.title,
        description: campaignForm.description,
        category: campaignForm.category,
        rewardType: campaignForm.rewardType,
        rewardXp: campaignForm.rewardXp,
        isActive: campaignForm.isActive,
      });
      setMessage(`Published promotional message "${campaignForm.title}" to Firestore.`);
      setCampaignForm({
        id: '',
        code: '',
        title: '',
        description: '',
        category: 'announcement',
        rewardType: 'announcement',
        rewardXp: 0,
        isActive: true,
      });
      await loadEducationalContent();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save promotional campaign.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteCampaign = async (id: string) => {
    if (!isSuperAdmin) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await superAdminDeleteCmsCampaign(id);
      setMessage(`Deleted promotional message "${id}".`);
      await loadEducationalContent();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete promotional message.');
    } finally {
      setBusy(false);
    }
  };

  // ==================== TAB 6: FEATURE FLAGS, MEDIA & REVISIONS ====================
  const [newFeatureKey, setNewFeatureKey] = useState('');
  const [newFeatureTitle, setNewFeatureTitle] = useState('');
  const [newFeatureDesc, setNewFeatureDesc] = useState('');

  const handleToggleFeature = async (f: SiteFeatureRecord) => {
    if (!isSuperAdmin) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const nextEnabled = !f.enabled;
      await superAdminToggleSiteFeature({
        adminUid,
        featureKey: f.featureKey,
        title: f.title,
        description: f.description,
        enabled: nextEnabled,
      });

      // Keep linked ON/OFF block switches synchronized with siteFeatures in Firestore
      const linkedBlocks = CMS_ALL_BLOCK_ITEMS.filter(
        (item) => item.linkedFeatureKey === f.featureKey
      );
      if (linkedBlocks.length > 0) {
        const nextVisibility = { ...blockDraft.visibility };
        for (const blk of linkedBlocks) {
          nextVisibility[blk.id] = nextEnabled;
        }
        const syncedState: CmsBlockControlState = {
          visibility: nextVisibility,
          orders: blockDraft.orders,
        };
        setBlockDraft(syncedState);
        await superAdminUpsertSiteContent({
          adminUid,
          contentId: contentByKey[CMS_BLOCKS_CONFIG_KEY]?.id,
          section: 'global_brand',
          contentKey: CMS_BLOCKS_CONFIG_KEY,
          label: 'Platform ON/OFF Visibility & Card Order Controls',
          content: serializeCmsBlockControlState(syncedState),
          contentType: 'json',
          isPublished: true,
          reason: `Synced visibility switches for feature ${f.featureKey} (${nextEnabled ? 'ON' : 'OFF'})`,
        });
      }

      setMessage(`Feature "${f.title}" is now ${nextEnabled ? 'ENABLED' : 'DISABLED'}.`);
      await onRefresh();
      onRefreshPublic?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to toggle feature.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddFeature = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin || !newFeatureKey.trim()) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await superAdminToggleSiteFeature({
        adminUid,
        featureKey: newFeatureKey.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_'),
        title: newFeatureTitle.trim() || newFeatureKey.trim(),
        description: newFeatureDesc.trim() || 'Super Admin feature switch',
        enabled: true,
      });
      setNewFeatureKey('');
      setNewFeatureTitle('');
      setNewFeatureDesc('');
      setMessage('Feature switch added to Firestore.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to register feature flag.');
    } finally {
      setBusy(false);
    }
  };

  const handleUploadMedia = async (file?: File) => {
    if (!file || !isSuperAdmin) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const res = await superAdminUploadSiteMedia({ adminUid, file });
      setMessage(`Uploaded "${file.name}" (${res.mediaId}) to Firestore Media Library.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Media upload failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRestore = async (rev: AdminWorkspaceSnapshot['siteRevisions'][number]) => {
    if (!isSuperAdmin) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await superAdminRestoreSiteContentRevision({
        adminUid,
        contentId: rev.contentId,
        snapshot: rev.snapshot,
      });
      setMessage(`Restored revision for ${rev.contentId}.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Restore failed.');
    } finally {
      setBusy(false);
    }
  };

  const studioTabs: Array<{ id: CmsStudioTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'visibility', label: 'ON/OFF Switches', icon: SlidersHorizontal },
    { id: 'sections', label: 'Layout & Drag-and-Drop', icon: LayoutList },
    { id: 'copy', label: 'All Copy & Labels', icon: FileText },
    { id: 'renamer', label: 'Feature & Brand Renamer', icon: Tag },
    { id: 'banners', label: 'Banners & Announcements', icon: Megaphone },
    { id: 'strategies_edu', label: 'Strategies, Education & Promos', icon: BookOpen },
    { id: 'media_revisions', label: 'Media, Flags & History', icon: Layers },
  ];

  return (
    <div className="space-y-5">
      {/* Executive Header */}
      <div className="rounded-xl border border-amber-500/35 bg-[#0B152C] p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <span className="text-[11px] font-bold uppercase tracking-widest text-amber-400">
            ORBITINVEST Advanced Content &amp; Layout Control Centre
          </span>
          <h2 className="font-display text-xl font-bold text-white">
            ON/OFF Visibility Switches, Drag-and-Drop Positioning &amp; Global Copy CMS
          </h2>
          <p className="text-xs text-slate-400 max-w-3xl">
            Independently switch every feature, section, card, test item, and module ON or OFF without deleting options, drag-and-drop sections and cards into any position, or clear any text completely with zero visible trace on customer-facing views. All changes persist permanently in Firestore for Super Admin only.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => (isPreviewMode ? clearPreviewOverrides() : setPreviewMode(true))}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border text-xs font-bold cursor-pointer ${
              isPreviewMode
                ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                : 'border-[#24385E] bg-[#060D1F] text-slate-300 hover:text-white'
            }`}
          >
            {isPreviewMode ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            {isPreviewMode ? 'Exit Draft Preview' : 'Draft Preview Mode'}
          </button>

          <button
            type="button"
            onClick={onEnableVisualEditing}
            disabled={!isSuperAdmin}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 disabled:opacity-50 text-[#060D1F] text-xs font-bold cursor-pointer"
          >
            <MousePointer2 className="h-4 w-4" />
            Launch Visual Click-to-Edit
          </button>
        </div>
      </div>

      {!isSuperAdmin && (
        <div className="p-3.5 rounded-lg border border-amber-500/40 bg-amber-500/10 text-xs text-amber-200 flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          Read-only view: Only verified Super Administrators may edit or publish Global CMS changes.
        </div>
      )}

      {error && (
        <div role="alert" className="p-3 rounded-lg border border-red-500/40 bg-red-950/50 text-xs text-red-200">
          {error}
        </div>
      )}
      {message && (
        <div role="status" className="p-3 rounded-lg border border-emerald-500/40 bg-emerald-950/50 text-xs text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{message}</span>
        </div>
      )}

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2 border-b border-[#1E3158] pb-3">
        {studioTabs.map((t) => {
          const Icon = t.icon;
          const active = studioTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setStudioTab(t.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${
                active
                  ? 'bg-amber-400 text-[#060D1F] font-bold'
                  : 'border border-[#24385E] bg-[#0B152C] text-slate-300 hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* ==================== 0. GRANULAR ON/OFF VISIBILITY SWITCHES ==================== */}
      {studioTab === 'visibility' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[240px]">
                <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={visibilitySearch}
                  onChange={(e) => setVisibilitySearch(e.target.value)}
                  placeholder="Filter any section, feature, card, strategy, chart, tab, or test item..."
                  className="w-full pl-9 pr-3 py-2 rounded-lg border border-[#24385E] bg-[#060D1F] text-xs text-white focus:outline-none focus:border-amber-400"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-[11px] font-mono tabular-nums text-slate-300">
                  <span className="text-emerald-300 font-bold">{blockVisibilityStats.onCount} ON</span>
                  <span className="text-slate-600 mx-1.5">·</span>
                  <span className="text-rose-300 font-bold">{blockVisibilityStats.offCount} OFF</span>
                  <span className="text-slate-500 ml-1.5">/ {blockVisibilityStats.total}</span>
                </span>
                <button
                  type="button"
                  disabled={busy || !isSuperAdmin}
                  onClick={() => {
                    setBlockDraft(createDefaultBlockControlState());
                    setMessage(
                      'Loaded default ON/OFF switches into draft. Click Publish All Switches Live to persist.'
                    );
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-xs font-semibold text-slate-300 hover:text-white cursor-pointer disabled:opacity-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset Defaults
                </button>
                <button
                  type="button"
                  disabled={busy || !isSuperAdmin}
                  onClick={() => void handleSaveBlockControls(false)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/40 bg-sky-500/15 px-3 py-2 text-xs font-bold text-sky-200 hover:bg-sky-500/25 cursor-pointer disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  Save Draft &amp; Preview
                </button>
                <button
                  type="button"
                  disabled={busy || !isSuperAdmin}
                  onClick={() => void handleSaveBlockControls(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 px-4 py-2 text-xs font-bold text-[#060D1F] cursor-pointer disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Publish All Switches Live
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'All Platform Switches' },
                  { id: 'visitor', label: 'Visitor Website' },
                  { id: 'investments', label: 'Investments & Strategies' },
                  { id: 'market', label: 'Market Centre' },
                  { id: 'customer', label: 'Customer Dashboard' },
                  { id: 'features_tests', label: 'Features & Test Items' },
                ] as const
              ).map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setVisibilityCategory(cat.id)}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer transition ${
                    visibilityCategory === cat.id
                      ? 'bg-amber-400 text-[#060D1F] font-bold'
                      : 'border border-[#24385E] bg-[#060D1F] text-slate-300 hover:text-white'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
              <span className="ms-auto text-[11px] text-slate-400">
                Switching any item OFF preserves all other options intact (never deleted).
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {filteredBlockGroups.map((group) => {
              const groupOn = group.items.filter((it) =>
                isBlockVisibleInState(it.id, blockDraft, it.defaultVisible)
              ).length;
              return (
                <div
                  key={group.groupId}
                  className="rounded-xl border border-[#1E3158] bg-[#0B152C] overflow-hidden flex flex-col"
                >
                  <div className="px-4 py-3 border-b border-[#1E3158] bg-[#060D1F] flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white flex items-center gap-2">
                        <span>{group.title}</span>
                        {group.reorderable && (
                          <span className="text-[10px] font-mono uppercase tracking-wider text-amber-300/80">
                            Drag-to-Order
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-400 mt-0.5">{group.description}</p>
                    </div>
                    <span className="text-[11px] font-mono tabular-nums text-slate-300 shrink-0">
                      {groupOn}/{group.items.length} ON
                    </span>
                  </div>

                  <div className="divide-y divide-[#162647]">
                    {group.items.map((item, idx) => {
                      const isOn = isBlockVisibleInState(item.id, blockDraft, item.defaultVisible);
                      const isDropTarget =
                        dragOverBlockState?.groupId === group.groupId &&
                        dragOverBlockState?.overIndex === idx;
                      const canReorder =
                        group.reorderable && isSuperAdmin && visibilitySearch.trim() === '';
                      return (
                        <div
                          key={item.id}
                          draggable={canReorder}
                          onDragStart={(e) => {
                            if (!canReorder) return;
                            e.dataTransfer.effectAllowed = 'move';
                            setDragBlockState({ groupId: group.groupId, fromIndex: idx });
                          }}
                          onDragOver={(e) => {
                            if (!canReorder || dragBlockState?.groupId !== group.groupId) return;
                            e.preventDefault();
                            if (dragOverBlockState?.overIndex !== idx) {
                              setDragOverBlockState({ groupId: group.groupId, overIndex: idx });
                            }
                          }}
                          onDrop={(e) => {
                            if (!canReorder || dragBlockState?.groupId !== group.groupId) return;
                            e.preventDefault();
                            moveBlockInGroup(group.groupId, dragBlockState.fromIndex, idx);
                            setDragBlockState(null);
                            setDragOverBlockState(null);
                          }}
                          onDragEnd={() => {
                            setDragBlockState(null);
                            setDragOverBlockState(null);
                          }}
                          className={`px-4 py-2.5 flex items-center justify-between gap-3 transition ${
                            isDropTarget
                              ? 'bg-amber-400/15 ring-1 ring-inset ring-amber-400'
                              : isOn
                                ? 'bg-[#0B152C] hover:bg-[#0F1D3A]'
                                : 'bg-[#060D1F]/80 opacity-75 hover:opacity-100'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            {canReorder && (
                              <span
                                title="Drag to reorder"
                                className="text-slate-500 hover:text-amber-300 cursor-grab active:cursor-grabbing shrink-0"
                              >
                                <GripVertical className="h-3.5 w-3.5" />
                              </span>
                            )}
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span
                                  className={`text-xs font-semibold truncate ${
                                    isOn ? 'text-white' : 'text-slate-400 line-through'
                                  }`}
                                >
                                  {item.label}
                                </span>
                                {item.linkedFeatureKey && (
                                  <span className="font-mono text-[9px] text-amber-300/80 border border-amber-400/25 rounded px-1 py-0.5 shrink-0">
                                    {item.linkedFeatureKey}
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-slate-400 truncate mt-0.5">
                                {item.description}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {canReorder && (
                              <div className="flex items-center gap-0.5 mr-1">
                                <button
                                  type="button"
                                  aria-label={`Move ${item.label} up`}
                                  disabled={idx === 0}
                                  onClick={() => moveBlockInGroup(group.groupId, idx, idx - 1)}
                                  className="p-1 rounded border border-[#24385E] text-slate-400 hover:text-white disabled:opacity-25 cursor-pointer"
                                >
                                  <ArrowUp className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Move ${item.label} down`}
                                  disabled={idx === group.items.length - 1}
                                  onClick={() => moveBlockInGroup(group.groupId, idx, idx + 1)}
                                  className="p-1 rounded border border-[#24385E] text-slate-400 hover:text-white disabled:opacity-25 cursor-pointer"
                                >
                                  <ArrowDown className="h-3 w-3" />
                                </button>
                              </div>
                            )}
                            <button
                              type="button"
                              role="switch"
                              aria-checked={isOn}
                              aria-label={`Toggle ${item.label}`}
                              disabled={!isSuperAdmin}
                              onClick={() => toggleBlockVisibility(item.id)}
                              className={`relative inline-flex h-6 w-12 items-center rounded-full border transition cursor-pointer disabled:opacity-50 ${
                                isOn
                                  ? 'border-emerald-400/60 bg-emerald-500/30 justify-end pr-1'
                                  : 'border-slate-600 bg-slate-800 justify-start pl-1'
                              }`}
                            >
                              <span
                                className={`inline-block h-4 w-4 rounded-full transition ${
                                  isOn ? 'bg-emerald-300' : 'bg-slate-400'
                                }`}
                              />
                            </button>
                            <span
                              className={`w-7 text-[10px] font-bold font-mono text-right ${
                                isOn ? 'text-emerald-300' : 'text-slate-500'
                              }`}
                            >
                              {isOn ? 'ON' : 'OFF'}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {filteredBlockGroups.length === 0 && (
            <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-8 text-center text-xs text-slate-400">
              No visibility controls matched &ldquo;{visibilitySearch}&rdquo;.
            </div>
          )}
        </div>
      )}

      {/* ==================== 1. ALL COPY & LABELS ==================== */}
      {studioTab === 'copy' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-[240px]">
                <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search any headline, paragraph, label, button, menu, or key (e.g. Trust Premium, Hero, Deposit)..."
                  className="w-full pl-9 pr-3 py-2 rounded-lg border border-[#24385E] bg-[#060D1F] text-xs text-white focus:outline-none focus:border-amber-400"
                />
              </div>
              <button
                type="button"
                disabled={!isSuperAdmin}
                onClick={() => setShowNewKeyForm((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 cursor-pointer disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Custom Text Key
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(Object.keys(SURFACE_LABELS) as Array<'all' | CmsSurface | 'custom'>).map((surf) => (
                <button
                  key={surf}
                  type="button"
                  onClick={() => setSurfaceFilter(surf)}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer ${
                    surfaceFilter === surf
                      ? 'bg-amber-400 text-[#060D1F]'
                      : 'border border-[#24385E] bg-[#060D1F] text-slate-300 hover:text-white'
                  }`}
                >
                  {SURFACE_LABELS[surf]}
                </button>
              ))}
              <span className="ms-auto text-[11px] text-slate-400 self-center">
                {filteredCopyEntries.length} editable entries
              </span>
            </div>

            {showNewKeyForm && (
              <form
                onSubmit={handleCreateCustomKey}
                className="rounded-lg border border-amber-400/30 bg-[#060D1F] p-4 grid grid-cols-1 md:grid-cols-4 gap-3 text-xs"
              >
                <input
                  type="text"
                  required
                  value={newKeyInput}
                  onChange={(e) => setNewKeyInput(e.target.value)}
                  placeholder="e.g. visitor.promo.headline"
                  className="px-3 py-2 rounded-lg border border-[#24385E] bg-[#0B152C] font-mono text-white"
                />
                <input
                  type="text"
                  value={newKeyLabel}
                  onChange={(e) => setNewKeyLabel(e.target.value)}
                  placeholder="Human label"
                  className="px-3 py-2 rounded-lg border border-[#24385E] bg-[#0B152C] text-white"
                />
                <select
                  value={newKeySurface}
                  onChange={(e) => setNewKeySurface(e.target.value as CmsSurface)}
                  className="px-3 py-2 rounded-lg border border-[#24385E] bg-[#0B152C] text-white"
                >
                  <option value="visitor">Visitor Website</option>
                  <option value="customer">Customer Dashboard</option>
                  <option value="admin">Super Admin Dashboard</option>
                  <option value="global_brand">Brand &amp; Feature Names</option>
                </select>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-3 py-2 rounded-lg bg-amber-400 text-[#060D1F] font-bold cursor-pointer"
                >
                  Create &amp; Publish Key
                </button>
                <textarea
                  rows={2}
                  required
                  value={newKeyValue}
                  onChange={(e) => setNewKeyValue(e.target.value)}
                  placeholder="Enter your custom text content..."
                  className="md:col-span-4 px-3 py-2 rounded-lg border border-[#24385E] bg-[#0B152C] text-white"
                />
              </form>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Searchable Directory */}
            <div className="lg:col-span-5 rounded-xl border border-[#1E3158] bg-[#0B152C] overflow-hidden flex flex-col max-h-[640px]">
              <div className="px-4 py-3 border-b border-[#1E3158] bg-[#060D1F] text-xs font-bold text-slate-300 flex items-center justify-between">
                <span>Platform Text Catalog</span>
                <span className="text-[11px] font-normal text-slate-400">Click any item to edit</span>
              </div>
              <div className="divide-y divide-[#162647] overflow-y-auto flex-1">
                {filteredCopyEntries.map((item) => {
                  const rec = contentByKey[item.key];
                  const active = selectedDef?.key === item.key;
                  const isRemoved = Boolean(rec && rec.isPublished && rec.content.trim() === '');
                  const statusLabel = !rec
                    ? 'Default'
                    : isRemoved
                      ? 'Removed'
                      : rec.isPublished
                        ? 'Published'
                        : 'Draft';
                  const statusCls = !rec
                    ? 'bg-slate-800 text-slate-400'
                    : isRemoved
                      ? 'bg-rose-500/15 text-rose-300'
                      : rec.isPublished
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : 'bg-sky-500/15 text-sky-300';

                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setSelectedKey(item.key)}
                      className={`w-full text-start px-4 py-3 transition cursor-pointer ${
                        active
                          ? 'bg-amber-400/12 border-l-2 border-amber-400'
                          : 'hover:bg-[#0F1D3A]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-white truncate">{item.label}</span>
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${statusCls}`}>
                          {statusLabel}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 mt-0.5 text-[10px] text-slate-400">
                        <span className="font-mono text-amber-300/90 truncate">{item.key}</span>
                        <span>·</span>
                        <span className="truncate">{item.group}</span>
                      </div>
                      <p
                        className={`text-[11px] mt-1 line-clamp-1 ${
                          isRemoved ? 'text-rose-300/80 italic' : 'text-slate-300'
                        }`}
                      >
                        {isRemoved
                          ? 'Cleared — completely hidden on customer views (zero trace)'
                          : rec
                            ? rec.content
                            : item.defaultValue}
                      </p>
                    </button>
                  );
                })}
                {filteredCopyEntries.length === 0 && (
                  <div className="p-6 text-center text-xs text-slate-400">
                    No matching CMS entries found for &ldquo;{searchQuery}&rdquo;.
                  </div>
                )}
              </div>
            </div>

            {/* Central Editor + Live Preview */}
            <div className="lg:col-span-7 rounded-xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-4">
              {selectedDef ? (
                <>
                  <div className="border-b border-[#1E3158] pb-3 flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="text-[10px] font-mono uppercase tracking-wider text-amber-400">
                        {SURFACE_LABELS[selectedDef.surface]} · {selectedDef.group}
                      </div>
                      <h3 className="font-display text-base font-bold text-white mt-0.5">
                        {selectedDef.label}
                      </h3>
                      <p className="text-[11px] text-slate-400 mt-0.5">{selectedDef.description}</p>
                    </div>
                    <code className="rounded bg-[#060D1F] border border-[#24385E] px-2 py-1 font-mono text-[10px] text-amber-300">
                      {selectedDef.key}
                    </code>
                  </div>

                  <div className="space-y-3 text-xs">
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <label className="block text-slate-400">
                          Custom Text / Copy (Leave empty &amp; publish to remove completely with zero trace)
                        </label>
                        {isSuperAdmin && draftValue.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setDraftValue('')}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-300 hover:text-rose-200 cursor-pointer"
                          >
                            <Eraser className="h-3 w-3" />
                            Clear Text Completely
                          </button>
                        )}
                      </div>
                      <textarea
                        rows={selectedDef.multiline ? 6 : 3}
                        value={draftValue}
                        onChange={(e) => setDraftValue(e.target.value)}
                        placeholder="Leave blank and click Remove & Publish Live to hide completely from customers..."
                        className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2.5 text-sm text-white focus:outline-none focus:border-amber-400"
                      />
                    </div>

                    <div>
                      <label className="block text-slate-400 mb-1">Audit Note (Optional)</label>
                      <input
                        type="text"
                        value={draftReason}
                        onChange={(e) => setDraftReason(e.target.value)}
                        className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-xs text-white"
                      />
                    </div>
                  </div>

                  {/* Live Preview Card */}
                  <div
                    className={`rounded-lg border p-4 space-y-1.5 ${
                      draftValue.trim() === ''
                        ? 'border-rose-500/35 bg-rose-950/20'
                        : 'border-sky-500/30 bg-[#060D1F]'
                    }`}
                  >
                    <div
                      className={`text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5 ${
                        draftValue.trim() === '' ? 'text-rose-300' : 'text-sky-300'
                      }`}
                    >
                      {draftValue.trim() === '' ? (
                        <>
                          <EyeOff className="h-3.5 w-3.5" /> Zero-Trace Complete Removal Preview (Admin Notice Only)
                        </>
                      ) : (
                        <>
                          <Eye className="h-3.5 w-3.5" /> Live Rendered Preview
                        </>
                      )}
                    </div>
                    {draftValue.trim() === '' ? (
                      <p className="text-xs text-rose-200/90 leading-relaxed">
                        Publishing empty text removes this headline, description, or label completely from customer-facing views — no blank space, empty card, placeholder text, previous copy, or removal notice will appear.
                      </p>
                    ) : (
                      <p className="text-sm text-white whitespace-pre-line leading-relaxed">
                        {selectedDef.key.startsWith('brand.') ? draftValue : applyRenames(draftValue)}
                      </p>
                    )}
                    {selectedDef.defaultValue && (
                      <div className="pt-2 border-t border-[#162647] text-[11px] text-slate-500">
                        Original default: <span className="text-slate-400">{selectedDef.defaultValue}</span>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex flex-wrap gap-2">
                      {contentByKey[selectedDef.key] && isSuperAdmin && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleResetCopyItem(selectedDef.key)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-500/40 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/5 cursor-pointer disabled:opacity-50"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Restore Default
                        </button>
                      )}
                      {isSuperAdmin && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setDraftValue('');
                            void handleSaveCopyItem(true, '');
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/20 cursor-pointer disabled:opacity-50"
                        >
                          <Eraser className="h-3.5 w-3.5" />
                          Clear &amp; Hide Live
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setPreviewOverride(selectedDef.key, draftValue.trim() === '' ? '' : draftValue);
                          setPreviewMode(true);
                          setMessage(
                            draftValue.trim() === ''
                              ? `Previewing complete removal of "${selectedDef.label}" in Draft Preview Mode.`
                              : `Loaded "${selectedDef.label}" into live Draft Preview Mode. Switch to Visitor or Customer view to preview before publishing.`
                          );
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/40 bg-sky-500/15 px-3 py-2 text-xs font-semibold text-sky-200 hover:bg-sky-500/25 cursor-pointer"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Preview Live
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busy || !isSuperAdmin}
                        onClick={() => void handleSaveCopyItem(false)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#24385E] bg-[#060D1F] px-3.5 py-2 text-xs font-bold text-slate-200 hover:bg-white/5 cursor-pointer disabled:opacity-50"
                      >
                        <Save className="h-3.5 w-3.5" />
                        Save Draft
                      </button>
                      <button
                        type="button"
                        disabled={busy || !isSuperAdmin}
                        onClick={() => void handleSaveCopyItem(true)}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold cursor-pointer disabled:opacity-50 ${
                          draftValue.trim() === ''
                            ? 'bg-rose-500 hover:bg-rose-400 text-white'
                            : 'bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 text-[#060D1F]'
                        }`}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {draftValue.trim() === '' ? 'Remove & Publish Live' : 'Publish Live'}
                      </button>
                    </div>
                  </div>
                </>
              ) : null}
            </div>
          </div>
        </div>
      )}

      {/* ==================== 2. FEATURE & BRAND RENAMER ==================== */}
      {studioTab === 'renamer' && (
        <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-5">
          <div className="border-b border-[#1E3158] pb-3 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
                <Tag className="h-4 w-4 text-amber-400" />
                Global Feature &amp; Section Renamer
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Rename any major feature once (for example, change &ldquo;ORBIT TRUST PREMIUM&rdquo; to &ldquo;ORBIT PREMIUM&rdquo;) and publish it across the Visitor Website, Customer Dashboard, and Super Admin Dashboard automatically.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy || !isSuperAdmin}
                onClick={() => void handleSaveBrandRenames(false)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/40 bg-sky-500/15 px-3.5 py-2 text-xs font-bold text-sky-200 cursor-pointer disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                Save Draft &amp; Preview
              </button>
              <button
                type="button"
                disabled={busy || !isSuperAdmin}
                onClick={() => void handleSaveBrandRenames(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 px-4 py-2 text-xs font-bold text-[#060D1F] cursor-pointer disabled:opacity-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Publish All Renames Live
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            {BRAND_RENAME_KEYS.map((key) => {
              const def = CMS_FIELD_REGISTRY.find((f) => f.key === key);
              if (!def) return null;
              return (
                <div key={key} className="rounded-lg border border-[#1E3158] bg-[#060D1F] p-3.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="font-semibold text-white">{def.label}</label>
                    <code className="font-mono text-[10px] text-amber-300">{key}</code>
                  </div>
                  <p className="text-[11px] text-slate-400">{def.description}</p>
                  <input
                    type="text"
                    value={brandDrafts[key] ?? def.defaultValue}
                    onChange={(e) =>
                      setBrandDrafts((prev) => ({ ...prev, [key]: e.target.value }))
                    }
                    className="w-full rounded-lg border border-[#24385E] bg-[#0B152C] px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-400"
                  />
                </div>
              );
            })}
          </div>

          <div className="rounded-lg border border-amber-400/30 bg-[#060D1F] p-4 space-y-2 text-xs">
            <div className="font-bold text-amber-300 flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5" />
              Live Feature Naming Preview
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-[11px]">
              <div className="rounded border border-[#1E3158] bg-[#0B152C] p-3">
                <div className="text-slate-400">Customer Sidebar Menu</div>
                <div className="text-white font-bold mt-1">
                  {brandDrafts['brand.trust_premium.short_name'] || 'Trust Premium'}
                </div>
              </div>
              <div className="rounded border border-[#1E3158] bg-[#0B152C] p-3">
                <div className="text-slate-400">Dashboard Membership Card</div>
                <div className="text-amber-300 font-bold mt-1">
                  {brandDrafts['brand.trust_premium.full_name'] || 'ORBITINVEST TRUST PREMIUM'}
                </div>
                <div className="text-slate-400 mt-0.5">
                  {brandDrafts['brand.trust_premium.tagline'] || 'Your Loyalty. Your Status. Your Rewards.'}
                </div>
              </div>
              <div className="rounded border border-[#1E3158] bg-[#0B152C] p-3">
                <div className="text-slate-400">Super Admin Tab &amp; Points</div>
                <div className="text-white font-bold mt-1">
                  {brandDrafts['brand.trust_premium.short_name'] || 'Trust Premium'} &amp;{' '}
                  {brandDrafts['brand.xp.name'] || 'ORBIT XP'}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== 3. SECTIONS & DRAG-AND-DROP LAYOUT BUILDER ==================== */}
      {studioTab === 'sections' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {(['visitor', 'customer', 'admin'] as const).map((surf) => (
                <button
                  key={surf}
                  type="button"
                  onClick={() => setLayoutSurface(surf)}
                  className={`px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer ${
                    layoutSurface === surf
                      ? 'bg-amber-400 text-[#060D1F]'
                      : 'border border-[#24385E] bg-[#060D1F] text-slate-300 hover:text-white'
                  }`}
                >
                  {surf === 'visitor'
                    ? 'Visitor Website Sections'
                    : surf === 'customer'
                      ? 'Customer Dashboard Sections'
                      : 'Super Admin Sections'}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy || !isSuperAdmin}
                onClick={resetSurfaceOrderToDefault}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-xs font-semibold text-slate-300 hover:text-white cursor-pointer disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Order
              </button>
              <button
                type="button"
                disabled={!isSuperAdmin}
                onClick={addCustomSection}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-3 py-2 text-xs font-bold text-emerald-200 hover:bg-emerald-500/25 cursor-pointer disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                Create New Section
              </button>
              <button
                type="button"
                disabled={busy || !isSuperAdmin}
                onClick={() => void handleSaveLayout(false)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/40 bg-sky-500/15 px-3 py-2 text-xs font-bold text-sky-200 cursor-pointer disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                Save Draft
              </button>
              <button
                type="button"
                disabled={busy || !isSuperAdmin}
                onClick={() => void handleSaveLayout(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 px-4 py-2 text-xs font-bold text-[#060D1F] cursor-pointer disabled:opacity-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Publish Layout &amp; Positions Live
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Drag-and-Drop Ordered Section List */}
            <div className="lg:col-span-5 rounded-xl border border-[#1E3158] bg-[#0B152C] p-4 space-y-2">
              <div className="pb-2 border-b border-[#1E3158] flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-200">
                  Drag Sections Up/Down ({sectionsDraft.length})
                </span>
                <span className="text-[10px] text-amber-300 font-medium">
                  Drag handle or arrows
                </span>
              </div>
              {sectionsDraft.map((sec, idx) => {
                const isDropTarget = dragOverSectionIndex === idx && dragSectionIndex !== idx;
                return (
                  <div
                    key={sec.id}
                    draggable={isSuperAdmin}
                    onDragStart={(e) => {
                      if (!isSuperAdmin) return;
                      e.dataTransfer.effectAllowed = 'move';
                      setDragSectionIndex(idx);
                    }}
                    onDragOver={(e) => {
                      if (!isSuperAdmin || dragSectionIndex === null) return;
                      e.preventDefault();
                      if (dragOverSectionIndex !== idx) {
                        setDragOverSectionIndex(idx);
                      }
                    }}
                    onDrop={(e) => {
                      if (!isSuperAdmin || dragSectionIndex === null) return;
                      e.preventDefault();
                      reorderSectionTo(dragSectionIndex, idx);
                      setDragSectionIndex(null);
                      setDragOverSectionIndex(null);
                    }}
                    onDragEnd={() => {
                      setDragSectionIndex(null);
                      setDragOverSectionIndex(null);
                    }}
                    onClick={() => setEditingSectionId(sec.id)}
                    className={`rounded-lg border p-3 flex items-center justify-between gap-2 cursor-pointer transition ${
                      isDropTarget
                        ? 'border-amber-400 bg-amber-400/20 ring-1 ring-amber-400'
                        : editingSectionId === sec.id
                          ? 'border-amber-400/80 bg-amber-400/10'
                          : 'border-[#1E3158] bg-[#060D1F] hover:border-[#2E4878]'
                    } ${!sec.visible ? 'opacity-70' : ''}`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        title="Drag section to reposition"
                        className="text-slate-500 hover:text-amber-300 cursor-grab active:cursor-grabbing shrink-0"
                      >
                        <GripVertical className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                            #{idx + 1}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                              sec.kind === 'custom'
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : 'bg-sky-500/15 text-sky-300'
                            }`}
                          >
                            {sec.kind === 'custom' ? 'Custom' : 'Built-In'}
                          </span>
                          {!sec.visible && (
                            <span className="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-300 text-[9px] font-bold uppercase">
                              OFF
                            </span>
                          )}
                        </div>
                        <div className="text-xs font-bold text-white truncate mt-1">
                          {sec.headline || sec.builtinKey || sec.id}
                        </div>
                      </div>
                    </div>
                    <div
                      className="flex items-center gap-1 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        aria-label="Move up"
                        disabled={idx === 0 || !isSuperAdmin}
                        onClick={() => moveSection(idx, -1)}
                        className="p-1.5 rounded border border-[#24385E] text-slate-300 hover:text-white disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        aria-label="Move down"
                        disabled={idx === sectionsDraft.length - 1 || !isSuperAdmin}
                        onClick={() => moveSection(idx, 1)}
                        className="p-1.5 rounded border border-[#24385E] text-slate-300 hover:text-white disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={sec.visible}
                        aria-label={sec.visible ? 'Turn section OFF' : 'Turn section ON'}
                        disabled={!isSuperAdmin}
                        onClick={() => toggleSectionVisibility(sec.id)}
                        className={`relative inline-flex h-5 w-10 items-center rounded-full border transition cursor-pointer disabled:opacity-50 ${
                          sec.visible
                            ? 'border-emerald-400/60 bg-emerald-500/30 justify-end pr-0.5'
                            : 'border-slate-600 bg-slate-800 justify-start pl-0.5'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 rounded-full ${
                            sec.visible ? 'bg-emerald-300' : 'bg-slate-400'
                          }`}
                        />
                      </button>
                      {sec.kind === 'custom' && (
                        <button
                          type="button"
                          aria-label="Delete custom section"
                          disabled={!isSuperAdmin}
                          onClick={() => deleteCustomSection(sec.id)}
                          className="p-1.5 rounded border border-rose-500/40 text-rose-300 hover:bg-rose-500/15 cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Section Detail Editor + Nested Cards Drag-and-Drop Controller */}
            <div className="lg:col-span-7 rounded-xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-4">
              {activeSection ? (
                <>
                  <div className="flex items-center justify-between border-b border-[#1E3158] pb-3 gap-3">
                    <div>
                      <span className="text-[10px] font-mono uppercase text-amber-400">
                        {activeSection.kind === 'custom'
                          ? 'Custom CMS Section Editor'
                          : `Built-In Section (${activeSection.builtinKey})`}
                      </span>
                      <h3 className="font-display text-base font-bold text-white">
                        {activeSection.headline || activeSection.id}
                      </h3>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[11px] font-semibold text-slate-300">
                        {activeSection.visible ? 'Visible (ON)' : 'Hidden (OFF)'}
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={activeSection.visible}
                        disabled={!isSuperAdmin}
                        onClick={() => updateActiveSection({ visible: !activeSection.visible })}
                        className={`relative inline-flex h-6 w-12 items-center rounded-full border transition cursor-pointer disabled:opacity-50 ${
                          activeSection.visible
                            ? 'border-emerald-400/60 bg-emerald-500/30 justify-end pr-1'
                            : 'border-slate-600 bg-slate-800 justify-start pl-1'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 rounded-full ${
                            activeSection.visible ? 'bg-emerald-300' : 'bg-slate-400'
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  {activeSection.kind === 'builtin' ? (
                    <div className="space-y-4 text-xs">
                      <div className="rounded-lg border border-[#1E3158] bg-[#060D1F] p-3.5 space-y-2">
                        <label className="block text-slate-400">Section Display Reference Title</label>
                        <input
                          type="text"
                          value={activeSection.headline}
                          onChange={(e) => updateActiveSection({ headline: e.target.value })}
                          className="w-full rounded-lg border border-[#24385E] bg-[#0B152C] px-3 py-2 text-white"
                        />
                      </div>

                      {/* Nested Cards & Content Blocks Drag-and-Drop Controller */}
                      {(() => {
                        const surfaceGroups = CMS_BLOCK_GROUPS.filter(
                          (g) =>
                            g.reorderable &&
                            (layoutSurface === 'visitor'
                              ? g.surface === 'visitor'
                              : layoutSurface === 'customer'
                                ? g.surface === 'customer'
                                : true)
                        );
                        const activeGroup =
                          CMS_BLOCK_GROUPS.find((g) => g.groupId === selectedNestedGroupId) ||
                          matchingNestedGroups[0] ||
                          surfaceGroups[0] ||
                          null;

                        if (!activeGroup) {
                          return (
                            <p className="text-slate-400 leading-relaxed">
                              Drag this section in the left column to reposition it, or toggle its ON/OFF switch above. Edit its wording in <strong>All Copy &amp; Labels</strong>.
                            </p>
                          );
                        }

                        const orderedGroupItems = getOrderedItemsForGroup(
                          activeGroup.groupId,
                          activeGroup.items,
                          blockDraft
                        );

                        return (
                          <div className="rounded-xl border border-amber-400/25 bg-[#060D1F] p-4 space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E3158] pb-2.5">
                              <div>
                                <div className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
                                  Nested Cards &amp; Content Blocks (Drag-and-Drop + ON/OFF)
                                </div>
                                <p className="text-[11px] text-slate-400 mt-0.5">
                                  {activeGroup.description}
                                </p>
                              </div>
                              <select
                                value={activeGroup.groupId}
                                onChange={(e) => setSelectedNestedGroupId(e.target.value)}
                                className="rounded-lg border border-[#24385E] bg-[#0B152C] px-2.5 py-1.5 text-[11px] font-semibold text-white"
                              >
                                {surfaceGroups.map((g) => (
                                  <option key={g.groupId} value={g.groupId}>
                                    {g.title}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div className="space-y-1.5 max-h-[380px] overflow-y-auto pr-1">
                              {orderedGroupItems.map((item, idx) => {
                                const isOn = isBlockVisibleInState(
                                  item.id,
                                  blockDraft,
                                  item.defaultVisible
                                );
                                const isDropTarget =
                                  dragOverBlockState?.groupId === activeGroup.groupId &&
                                  dragOverBlockState?.overIndex === idx;
                                return (
                                  <div
                                    key={item.id}
                                    draggable={isSuperAdmin}
                                    onDragStart={(e) => {
                                      if (!isSuperAdmin) return;
                                      e.dataTransfer.effectAllowed = 'move';
                                      setDragBlockState({
                                        groupId: activeGroup.groupId,
                                        fromIndex: idx,
                                      });
                                    }}
                                    onDragOver={(e) => {
                                      if (
                                        !isSuperAdmin ||
                                        dragBlockState?.groupId !== activeGroup.groupId
                                      )
                                        return;
                                      e.preventDefault();
                                      if (dragOverBlockState?.overIndex !== idx) {
                                        setDragOverBlockState({
                                          groupId: activeGroup.groupId,
                                          overIndex: idx,
                                        });
                                      }
                                    }}
                                    onDrop={(e) => {
                                      if (
                                        !isSuperAdmin ||
                                        dragBlockState?.groupId !== activeGroup.groupId
                                      )
                                        return;
                                      e.preventDefault();
                                      moveBlockInGroup(
                                        activeGroup.groupId,
                                        dragBlockState.fromIndex,
                                        idx
                                      );
                                      setDragBlockState(null);
                                      setDragOverBlockState(null);
                                    }}
                                    onDragEnd={() => {
                                      setDragBlockState(null);
                                      setDragOverBlockState(null);
                                    }}
                                    className={`rounded-lg border px-3 py-2 flex items-center justify-between gap-2 transition ${
                                      isDropTarget
                                        ? 'border-amber-400 bg-amber-400/15 ring-1 ring-amber-400'
                                        : isOn
                                          ? 'border-[#1E3158] bg-[#0B152C]'
                                          : 'border-[#162647] bg-[#081022] opacity-70'
                                    }`}
                                  >
                                    <div className="flex items-center gap-2 min-w-0">
                                      <GripVertical className="h-3.5 w-3.5 text-slate-500 hover:text-amber-300 cursor-grab active:cursor-grabbing shrink-0" />
                                      <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                                        #{idx + 1}
                                      </span>
                                      <span
                                        className={`text-xs font-semibold truncate ${
                                          isOn ? 'text-white' : 'text-slate-400 line-through'
                                        }`}
                                      >
                                        {item.label}
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-1 shrink-0">
                                      <button
                                        type="button"
                                        aria-label={`Move ${item.label} up`}
                                        disabled={idx === 0 || !isSuperAdmin}
                                        onClick={() =>
                                          moveBlockInGroup(activeGroup.groupId, idx, idx - 1)
                                        }
                                        className="p-1 rounded border border-[#24385E] text-slate-300 hover:text-white disabled:opacity-25 cursor-pointer"
                                      >
                                        <ArrowUp className="h-3 w-3" />
                                      </button>
                                      <button
                                        type="button"
                                        aria-label={`Move ${item.label} down`}
                                        disabled={idx === orderedGroupItems.length - 1 || !isSuperAdmin}
                                        onClick={() =>
                                          moveBlockInGroup(activeGroup.groupId, idx, idx + 1)
                                        }
                                        className="p-1 rounded border border-[#24385E] text-slate-300 hover:text-white disabled:opacity-25 cursor-pointer"
                                      >
                                        <ArrowDown className="h-3 w-3" />
                                      </button>
                                      <button
                                        type="button"
                                        role="switch"
                                        aria-checked={isOn}
                                        aria-label={`Toggle ${item.label}`}
                                        disabled={!isSuperAdmin}
                                        onClick={() => toggleBlockVisibility(item.id)}
                                        className={`relative inline-flex h-5 w-10 items-center rounded-full border transition cursor-pointer disabled:opacity-50 ${
                                          isOn
                                            ? 'border-emerald-400/60 bg-emerald-500/30 justify-end pr-0.5'
                                            : 'border-slate-600 bg-slate-800 justify-start pl-0.5'
                                        }`}
                                      >
                                        <span
                                          className={`inline-block h-3.5 w-3.5 rounded-full ${
                                            isOn ? 'bg-emerald-300' : 'bg-slate-400'
                                          }`}
                                        />
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  ) : (
                    <div className="space-y-3 text-xs">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-slate-400 mb-1">Eyebrow / Kicker</label>
                          <input
                            type="text"
                            value={activeSection.eyebrow}
                            onChange={(e) => updateActiveSection({ eyebrow: e.target.value })}
                            className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-slate-400 mb-1">Visual Tone</label>
                          <select
                            value={activeSection.styleTone || 'navy'}
                            onChange={(e) =>
                              updateActiveSection({
                                styleTone: e.target.value as CmsSectionItem['styleTone'],
                              })
                            }
                            className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
                          >
                            <option value="navy">Executive Navy</option>
                            <option value="gold">Gold Highlight</option>
                            <option value="emerald">Emerald Growth</option>
                            <option value="slate">Deep Slate</option>
                          </select>
                        </div>
                      </div>
                      <div>
                        <label className="block text-slate-400 mb-1">Section Headline</label>
                        <input
                          type="text"
                          value={activeSection.headline}
                          onChange={(e) => updateActiveSection({ headline: e.target.value })}
                          className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white font-semibold"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-400 mb-1">Subtitle Underneath Headline</label>
                        <textarea
                          rows={2}
                          value={activeSection.subtitle}
                          onChange={(e) => updateActiveSection({ subtitle: e.target.value })}
                          className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-400 mb-1">
                          Full Body Content (Separate paragraphs with a blank line)
                        </label>
                        <textarea
                          rows={5}
                          value={activeSection.body}
                          onChange={(e) => updateActiveSection({ body: e.target.value })}
                          className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-400 mb-1">
                          Bullet Points (One per line — optional)
                        </label>
                        <textarea
                          rows={3}
                          value={bulletsText}
                          onChange={(e) => {
                            setBulletsText(e.target.value);
                            updateActiveSection({
                              bullets: e.target.value
                                .split('\n')
                                .map((l) => l.trim())
                                .filter(Boolean),
                            });
                          }}
                          className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
                        />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-slate-400 mb-1">CTA Button Text (Optional)</label>
                          <input
                            type="text"
                            value={activeSection.ctaLabel || ''}
                            onChange={(e) => updateActiveSection({ ctaLabel: e.target.value })}
                            placeholder="e.g. Open Portfolio"
                            className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-slate-400 mb-1">CTA Link / Anchor</label>
                          <input
                            type="text"
                            value={activeSection.ctaTarget || ''}
                            onChange={(e) => updateActiveSection({ ctaTarget: e.target.value })}
                            placeholder="#opportunities or https://..."
                            className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white font-mono"
                          />
                        </div>
                      </div>

                      <div className="pt-2 space-y-2">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-sky-300">
                          Live Section Preview
                        </div>
                        <CmsCustomSectionBlock section={{ ...activeSection, visible: true }} embedded />
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <p className="text-xs text-slate-400">Select a section to configure.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== 4. BANNERS & ANNOUNCEMENTS ==================== */}
      {studioTab === 'banners' && (
        <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E3158] pb-3">
            <div className="flex flex-wrap gap-2">
              {(['visitor', 'customer', 'admin'] as const).map((surf) => (
                <button
                  key={surf}
                  type="button"
                  onClick={() => setBannerSurface(surf)}
                  className={`px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer ${
                    bannerSurface === surf
                      ? 'bg-amber-400 text-[#060D1F]'
                      : 'border border-[#24385E] bg-[#060D1F] text-slate-300'
                  }`}
                >
                  {surf === 'visitor'
                    ? 'Visitor Website Banner'
                    : surf === 'customer'
                      ? 'Customer Dashboard Banner'
                      : 'Super Admin Banner'}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy || !isSuperAdmin}
                onClick={() => void handleSaveBanner(false)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/40 bg-sky-500/15 px-3.5 py-2 text-xs font-bold text-sky-200 cursor-pointer disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                Save Draft
              </button>
              <button
                type="button"
                disabled={busy || !isSuperAdmin}
                onClick={() => void handleSaveBanner(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-amber-500 to-yellow-400 px-4 py-2 text-xs font-bold text-[#060D1F] cursor-pointer disabled:opacity-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Publish Banner Live
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <label className="inline-flex items-center gap-2 rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2.5 text-white cursor-pointer">
              <input
                type="checkbox"
                checked={bannerDraft.enabled}
                onChange={(e) => setBannerDraft((p) => ({ ...p, enabled: e.target.checked }))}
                className="accent-amber-400"
              />
              Enable Banner on {bannerSurface}
            </label>
            <div>
              <label className="block text-slate-400 mb-1">Badge Label</label>
              <input
                type="text"
                value={bannerDraft.badge}
                onChange={(e) => setBannerDraft((p) => ({ ...p, badge: e.target.value }))}
                className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Banner Accent Tone</label>
              <select
                value={bannerDraft.tone}
                onChange={(e) =>
                  setBannerDraft((p) => ({
                    ...p,
                    tone: e.target.value as CmsBannerConfig['tone'],
                  }))
                }
                className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
              >
                <option value="amber">Gold / Amber</option>
                <option value="emerald">Emerald / Success</option>
                <option value="sky">Executive Blue</option>
                <option value="rose">Important Alert</option>
              </select>
            </div>
            <div className="md:col-span-3">
              <label className="block text-slate-400 mb-1">Banner Headline</label>
              <input
                type="text"
                value={bannerDraft.headline}
                onChange={(e) => setBannerDraft((p) => ({ ...p, headline: e.target.value }))}
                className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white font-semibold"
              />
            </div>
            <div className="md:col-span-3">
              <label className="block text-slate-400 mb-1">Banner Message</label>
              <textarea
                rows={3}
                value={bannerDraft.message}
                onChange={(e) => setBannerDraft((p) => ({ ...p, message: e.target.value }))}
                className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">CTA Button Label (Optional)</label>
              <input
                type="text"
                value={bannerDraft.ctaLabel}
                onChange={(e) => setBannerDraft((p) => ({ ...p, ctaLabel: e.target.value }))}
                className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-slate-400 mb-1">CTA Link / Section Anchor</label>
              <input
                type="text"
                value={bannerDraft.ctaUrl}
                onChange={(e) => setBannerDraft((p) => ({ ...p, ctaUrl: e.target.value }))}
                placeholder="#opportunities or https://..."
                className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white font-mono"
              />
            </div>
          </div>

          <div className="rounded-xl border border-amber-400/35 bg-amber-500/10 p-4 text-xs space-y-1">
            <div className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
              Live Banner Preview ({bannerDraft.enabled ? 'ENABLED' : 'CURRENTLY HIDDEN'})
            </div>
            <div className="flex flex-wrap items-center gap-2 text-white">
              {bannerDraft.badge && (
                <span className="rounded bg-amber-400 px-2 py-0.5 text-[10px] font-extrabold text-[#060D1F]">
                  {bannerDraft.badge}
                </span>
              )}
              <strong>{bannerDraft.headline}</strong>
              <span className="text-slate-200">{bannerDraft.message}</span>
            </div>
          </div>
        </div>
      )}

      {/* ==================== 5. STRATEGIES, EDUCATIONAL CONTENT & PROMOS ==================== */}
      {studioTab === 'strategies_edu' && (
        <div className="space-y-6">
          {/* Business Strategies & Investment Plan Copy Editor */}
          <form
            onSubmit={handleSavePlanCopy}
            className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E3158] pb-3">
              <div>
                <h3 className="font-display text-base font-bold text-white">
                  Business Strategies &amp; Investment Plan Copy Editor
                </h3>
                <p className="text-xs text-slate-400">
                  Rewrite the headline, subtitle, description, objective, full explanation, and risk disclosures of any Tesla, SpaceX, Combined, or Strategy plan without altering financial math or customer positions.
                </p>
              </div>
              <select
                value={selectedPlanCode}
                onChange={(e) => setSelectedPlanCode(e.target.value)}
                className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-xs font-semibold text-white"
              >
                {plans.map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.code} — {p.name}
                  </option>
                ))}
              </select>
            </div>

            {planDraft ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block text-slate-400 mb-1">Plan / Strategy Headline</label>
                  <input
                    type="text"
                    required
                    value={planDraft.name}
                    onChange={(e) => setPlanDraft({ ...planDraft, name: e.target.value })}
                    className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Subtitle</label>
                  <input
                    type="text"
                    value={planDraft.subtitle}
                    onChange={(e) => setPlanDraft({ ...planDraft, subtitle: e.target.value })}
                    className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-slate-400 mb-1">Short Summary Description</label>
                  <textarea
                    rows={2}
                    value={planDraft.description}
                    onChange={(e) => setPlanDraft({ ...planDraft, description: e.target.value })}
                    className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Strategy Objective</label>
                  <textarea
                    rows={3}
                    value={planDraft.objective}
                    onChange={(e) => setPlanDraft({ ...planDraft, objective: e.target.value })}
                    className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Full Investor Explanation</label>
                  <textarea
                    rows={3}
                    value={planDraft.explanation}
                    onChange={(e) => setPlanDraft({ ...planDraft, explanation: e.target.value })}
                    className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Risk Disclosure</label>
                  <textarea
                    rows={2}
                    value={planDraft.risk_disclosure}
                    onChange={(e) => setPlanDraft({ ...planDraft, risk_disclosure: e.target.value })}
                    className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Terms Summary</label>
                  <textarea
                    rows={2}
                    value={planDraft.terms_summary}
                    onChange={(e) => setPlanDraft({ ...planDraft, terms_summary: e.target.value })}
                    className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
                  />
                </div>
                {stratDraft && (
                  <>
                    <div>
                      <label className="block text-slate-400 mb-1">Strategy Profile Summary</label>
                      <textarea
                        rows={2}
                        value={stratDraft.objective_summary}
                        onChange={(e) =>
                          setStratDraft({ ...stratDraft, objective_summary: e.target.value })
                        }
                        className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1">Benchmark &amp; Governance Note</label>
                      <textarea
                        rows={2}
                        value={stratDraft.benchmark_note}
                        onChange={(e) =>
                          setStratDraft({ ...stratDraft, benchmark_note: e.target.value })
                        }
                        className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
                      />
                    </div>
                  </>
                )}
                <div className="md:col-span-2 flex justify-end">
                  <button
                    type="submit"
                    disabled={busy || !isSuperAdmin}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-amber-500 to-yellow-400 px-4 py-2 text-xs font-bold text-[#060D1F] cursor-pointer disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Publish Strategy &amp; Plan Copy
                  </button>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-400">No investment plans loaded yet.</p>
            )}
          </form>

          {/* Educational Briefings Editor */}
          <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-4">
            <div className="border-b border-[#1E3158] pb-3 flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-white">
                  Educational Content &amp; Investor Briefings
                </h3>
                <p className="text-xs text-slate-400">
                  Author, edit, show/hide, or delete your own educational articles in Firestore — completely independent of AI wording.
                </p>
              </div>
              {loadingEdu && <span className="text-xs text-amber-300">Loading...</span>}
            </div>

            <form onSubmit={handleSaveLesson} className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
              <input
                type="text"
                required
                value={lessonForm.title}
                onChange={(e) => setLessonForm({ ...lessonForm, title: e.target.value })}
                placeholder="Briefing headline"
                className="md:col-span-2 rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
              />
              <input
                type="text"
                value={lessonForm.category}
                onChange={(e) => setLessonForm({ ...lessonForm, category: e.target.value })}
                placeholder="Category (e.g. Risk Management)"
                className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
              />
              <label className="inline-flex items-center gap-2 rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={lessonForm.isEnabled}
                  onChange={(e) => setLessonForm({ ...lessonForm, isEnabled: e.target.checked })}
                  className="accent-amber-400"
                />
                Published Visible
              </label>
              <input
                type="text"
                value={lessonForm.summary}
                onChange={(e) => setLessonForm({ ...lessonForm, summary: e.target.value })}
                placeholder="Short summary underneath headline"
                className="md:col-span-4 rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
              />
              <textarea
                rows={4}
                required
                value={lessonForm.contentBody}
                onChange={(e) => setLessonForm({ ...lessonForm, contentBody: e.target.value })}
                placeholder="Write the full educational briefing text here..."
                className="md:col-span-4 rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
              />
              <div className="md:col-span-4 flex justify-end gap-2">
                {lessonForm.id && (
                  <button
                    type="button"
                    onClick={() =>
                      setLessonForm({
                        id: '',
                        code: '',
                        title: '',
                        category: 'Market Education',
                        summary: '',
                        contentBody: '',
                        durationMinutes: 5,
                        xpReward: 50,
                        sortOrder: lessons.length,
                        isEnabled: true,
                      })
                    }
                    className="rounded-lg border border-[#24385E] px-3 py-2 text-slate-300 cursor-pointer"
                  >
                    Cancel Edit
                  </button>
                )}
                <button
                  type="submit"
                  disabled={busy || !isSuperAdmin}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-4 py-2 font-bold text-[#060D1F] cursor-pointer disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  {lessonForm.id ? 'Update Briefing' : 'Publish New Briefing'}
                </button>
              </div>
            </form>

            <div className="space-y-2">
              {lessons.map((l) => (
                <div
                  key={l.id}
                  className="rounded-lg border border-[#1E3158] bg-[#060D1F] p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-white">{l.title}</div>
                    <div className="text-[11px] text-slate-400 truncate max-w-2xl">
                      {l.category} · {l.isEnabled ? 'Published' : 'Hidden'} · {l.summary}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setLessonForm(l)}
                      className="text-amber-300 hover:underline cursor-pointer"
                    >
                      Edit
                    </button>
                    {isSuperAdmin && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteLesson(l.id)}
                        className="text-rose-400 hover:text-rose-300 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Promotional Messages & Member Campaigns */}
          <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-4">
            <div className="border-b border-[#1E3158] pb-3">
              <h3 className="font-display text-base font-bold text-white">
                Promotional Messages &amp; Member Campaigns
              </h3>
              <p className="text-xs text-slate-400">
                Create, edit, publish, or delete member promotional campaigns and official announcements.
              </p>
            </div>

            <form onSubmit={handleSaveCampaign} className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
              <input
                type="text"
                required
                value={campaignForm.title}
                onChange={(e) => setCampaignForm({ ...campaignForm, title: e.target.value })}
                placeholder="Promotional headline"
                className="md:col-span-2 rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
              />
              <select
                value={campaignForm.category}
                onChange={(e) =>
                  setCampaignForm({
                    ...campaignForm,
                    category: e.target.value === 'campaign' ? 'campaign' : 'announcement',
                  })
                }
                className="rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
              >
                <option value="announcement">Announcement</option>
                <option value="campaign">Promotional Campaign</option>
              </select>
              <label className="inline-flex items-center gap-2 rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={campaignForm.isActive}
                  onChange={(e) => setCampaignForm({ ...campaignForm, isActive: e.target.checked })}
                  className="accent-amber-400"
                />
                Active Live
              </label>
              <textarea
                rows={3}
                required
                value={campaignForm.description}
                onChange={(e) => setCampaignForm({ ...campaignForm, description: e.target.value })}
                placeholder="Write promotional message or campaign details..."
                className="md:col-span-4 rounded-lg border border-[#24385E] bg-[#060D1F] px-3 py-2 text-white"
              />
              <div className="md:col-span-4 flex justify-end gap-2">
                {campaignForm.id && (
                  <button
                    type="button"
                    onClick={() =>
                      setCampaignForm({
                        id: '',
                        code: '',
                        title: '',
                        description: '',
                        category: 'announcement',
                        rewardType: 'announcement',
                        rewardXp: 0,
                        isActive: true,
                      })
                    }
                    className="rounded-lg border border-[#24385E] px-3 py-2 text-slate-300 cursor-pointer"
                  >
                    Cancel Edit
                  </button>
                )}
                <button
                  type="submit"
                  disabled={busy || !isSuperAdmin}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-4 py-2 font-bold text-[#060D1F] cursor-pointer disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  {campaignForm.id ? 'Update Message' : 'Publish Promotional Message'}
                </button>
              </div>
            </form>

            <div className="space-y-2">
              {campaigns.map((c) => (
                <div
                  key={c.id}
                  className="rounded-lg border border-[#1E3158] bg-[#060D1F] p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-white">{c.title}</div>
                    <div className="text-[11px] text-slate-400 truncate max-w-2xl">
                      {c.category} · {c.isActive ? 'Active' : 'Hidden'} · {c.description}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setCampaignForm(c)}
                      className="text-amber-300 hover:underline cursor-pointer"
                    >
                      Edit
                    </button>
                    {isSuperAdmin && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteCampaign(c.id)}
                        className="text-rose-400 hover:text-rose-300 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ==================== 6. SWITCHES, MEDIA & REVISIONS ==================== */}
      {studioTab === 'media_revisions' && (
        <div className="space-y-6">
          {/* Feature Flags */}
          <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Globe2 className="h-4 w-4 text-amber-400" />
              <h3 className="font-display text-sm font-bold text-white">Presentation Feature Switches</h3>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {siteFeatures.map((f) => {
                const delKey = `feat:${f.featureKey}`;
                return (
                  <div
                    key={f.featureKey}
                    className="flex items-center justify-between gap-3 rounded-lg border border-[#1E3158] bg-[#060D1F] p-3.5"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-white">{f.title}</p>
                      <p className="font-mono text-[10px] text-amber-300">{f.featureKey}</p>
                      <p className="text-[11px] text-slate-400 mt-0.5">{f.description}</p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={busy || !isSuperAdmin}
                        onClick={() => void handleToggleFeature(f)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                          f.enabled
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                            : 'bg-slate-800 text-slate-300 border border-slate-600'
                        }`}
                      >
                        {f.enabled ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                        {f.enabled ? 'ON' : 'OFF'}
                      </button>
                      {isSuperAdmin && (
                        confirmDeleteKey === delKey ? (
                          <>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={async () => {
                                setBusy(true);
                                setError('');
                                setMessage('');
                                try {
                                  await superAdminDeleteSiteFeature(f.featureKey);
                                  setConfirmDeleteKey(null);
                                  setMessage(`Deleted feature switch "${f.featureKey}".`);
                                  await onRefresh();
                                  onRefreshPublic?.();
                                } catch (err) {
                                  setError(err instanceof Error ? err.message : 'Unable to delete feature switch.');
                                } finally {
                                  setBusy(false);
                                }
                              }}
                              className="px-2 py-1.5 rounded-lg bg-rose-600 text-[11px] font-bold text-white cursor-pointer"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteKey(null)}
                              className="px-2 py-1.5 rounded-lg border border-[#24385E] text-[11px] text-slate-300 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirmDeleteKey(delKey)}
                            title="Delete feature switch"
                            className="p-1.5 rounded-lg border border-rose-500/35 text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {isSuperAdmin && (
              <form
                onSubmit={handleAddFeature}
                className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-2 border-t border-[#162647] text-xs"
              >
                <input
                  type="text"
                  value={newFeatureKey}
                  onChange={(e) => setNewFeatureKey(e.target.value)}
                  placeholder="feature_key"
                  className="px-3 py-2 rounded-lg border border-[#24385E] bg-[#060D1F] font-mono text-white"
                />
                <input
                  type="text"
                  value={newFeatureTitle}
                  onChange={(e) => setNewFeatureTitle(e.target.value)}
                  placeholder="Display title"
                  className="px-3 py-2 rounded-lg border border-[#24385E] bg-[#060D1F] text-white"
                />
                <input
                  type="text"
                  value={newFeatureDesc}
                  onChange={(e) => setNewFeatureDesc(e.target.value)}
                  placeholder="Short description"
                  className="px-3 py-2 rounded-lg border border-[#24385E] bg-[#060D1F] text-white"
                />
                <button
                  type="submit"
                  disabled={busy || !newFeatureKey.trim()}
                  className="px-3 py-2 rounded-lg border border-amber-400/40 bg-amber-500/15 text-amber-200 font-semibold cursor-pointer"
                >
                  + Add Feature Switch
                </button>
              </form>
            )}
          </div>

          {/* Firestore Media Library */}
          <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <ImageIcon className="h-4 w-4 text-amber-400" />
                <h3 className="font-display text-sm font-bold text-white">Firestore Media Library</h3>
              </div>
              {isSuperAdmin && (
                <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#060D1F] text-xs font-bold cursor-pointer">
                  <Upload className="h-3.5 w-3.5" />
                  Upload Image (PNG/JPG/WEBP ≤ 540 KB)
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    disabled={busy}
                    onChange={(e) => {
                      void handleUploadMedia(e.target.files?.[0]);
                      e.currentTarget.value = '';
                    }}
                  />
                </label>
              )}
            </div>

            {siteMedia.length === 0 ? (
              <p className="text-xs text-slate-400">No custom CMS images uploaded yet.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {siteMedia.map((m) => {
                  const src = `data:${m.mimeType};base64,${m.dataBase64}`;
                  const delKey = `media:${m.mediaId}`;
                  return (
                    <div
                      key={m.mediaId}
                      className="rounded-lg border border-[#1E3158] bg-[#060D1F] overflow-hidden"
                    >
                      <img src={src} alt={m.altText || m.filename} className="h-32 w-full object-cover" />
                      <div className="p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="text-white truncate flex-1">{m.filename}</span>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => void navigator.clipboard?.writeText(src)}
                            className="text-amber-300 hover:underline cursor-pointer"
                          >
                            Copy URL
                          </button>
                          {isSuperAdmin && (
                            confirmDeleteKey === delKey ? (
                              <>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={async () => {
                                    setBusy(true);
                                    setError('');
                                    setMessage('');
                                    try {
                                      await superAdminDeleteSiteMedia(m.mediaId);
                                      setConfirmDeleteKey(null);
                                      setMessage(`Deleted image "${m.filename}" from Firestore Media Library.`);
                                      await onRefresh();
                                      onRefreshPublic?.();
                                    } catch (err) {
                                      setError(err instanceof Error ? err.message : 'Unable to delete media.');
                                    } finally {
                                      setBusy(false);
                                    }
                                  }}
                                  className="rounded bg-rose-600 px-2 py-0.5 text-[11px] font-bold text-white cursor-pointer"
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteKey(null)}
                                  className="text-slate-400 hover:text-white cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => setConfirmDeleteKey(delKey)}
                                className="inline-flex items-center gap-1 text-rose-400 hover:text-rose-300 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" /> Delete
                              </button>
                            )
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Revision History & Rollback */}
          <div className="rounded-xl border border-[#1E3158] bg-[#0B152C] p-5 space-y-3">
            <h3 className="font-display text-sm font-bold text-white">
              CMS Audit History &amp; One-Click Revision Rollback
            </h3>
            {siteRevisions.length === 0 ? (
              <p className="text-xs text-slate-400">No CMS revisions recorded yet.</p>
            ) : (
              <div className="space-y-1.5 max-h-64 overflow-y-auto">
                {siteRevisions.slice(0, 25).map((rev) => (
                  <div
                    key={rev.id}
                    className="flex flex-wrap items-center justify-between gap-2 text-[11px] border-t border-[#162647] pt-2"
                  >
                    <div className="min-w-0">
                      <span className="font-mono text-amber-300">{rev.contentId}</span>
                      <span className="text-slate-500 ms-2">{rev.reason}</span>
                      <div className="text-slate-300 truncate max-w-2xl mt-0.5">
                        {String(rev.snapshot?.content || '')}
                      </div>
                    </div>
                    {isSuperAdmin && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleRestore(rev)}
                        className="inline-flex items-center gap-1 text-sky-300 hover:underline cursor-pointer shrink-0"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Restore
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      {/* FLOATING STATUS TOAST FOR SITE EDITOR */}
      {(message || error) && (
        <div className="fixed bottom-4 left-4 z-[60] max-w-md space-y-2">
          {message && (
            <div className="flex items-start gap-2.5 rounded-xl border border-emerald-400/50 bg-[#071A15]/95 px-4 py-3 text-xs text-emerald-100 shadow-2xl backdrop-blur">
              <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
              <span className="flex-1">{message}</span>
              <button type="button" onClick={() => setMessage('')} className="text-emerald-300 hover:text-white cursor-pointer">
                ✕
              </button>
            </div>
          )}
          {error && (
            <div className="flex items-start gap-2.5 rounded-xl border border-rose-400/50 bg-[#1F0911]/95 px-4 py-3 text-xs text-rose-100 shadow-2xl backdrop-blur">
              <ShieldAlert className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
              <span className="flex-1">{error}</span>
              <button type="button" onClick={() => setError('')} className="text-rose-300 hover:text-white cursor-pointer">
                ✕
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
