import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Crop,
  Eye,
  EyeOff,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  Lock,
  Monitor,
  Move,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  Sliders,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useCms } from '../lib/cmsContext';
import {
  buildMediaImageStyle,
  buildMediaOverlayStyle,
  DEFAULT_MEDIA_DISPLAY_SETTINGS,
  getMediaRadiusClass,
  MEDIA_CATEGORY_LABELS,
  MEDIA_SLOT_MAP,
  MEDIA_SLOT_REGISTRY,
  MediaDisplaySettings,
  MediaFitMode,
  MediaHeightPreset,
  MediaRadiusPreset,
  MediaSlotCategory,
  MediaSlotDefinition,
  normalizeMediaDisplaySettings,
  resolveAssetDisplayUrl,
  SiteMediaAsset,
  SiteMediaSlotConfig,
} from '../lib/mediaRegistry';
import {
  deletePlatformMediaAsset,
  discardMediaSlotDraft,
  fetchAdminMediaManagerData,
  publishMediaSlot,
  resetMediaSlotToDefault,
  saveMediaSlotDraft,
  toggleMediaSlotEnabled,
  updatePlatformMediaAssetMetadata,
  uploadPlatformMediaAsset,
} from '../lib/firebaseMediaStorage';
import { FIREBASE_STORAGE_BUCKET } from '../lib/firebase';

interface AdminMediaBrandingManagerProps {
  adminUid: string;
  isSuperAdmin: boolean;
  onRefreshPlatform?: () => Promise<void> | void;
  onJumpToPublicSite?: () => void;
}

type ManagerViewTab = 'all' | MediaSlotCategory | 'library';

interface DraftEditorState {
  slotKey: string;
  enabled: boolean;
  imageUrl: string | null;
  mediaId: string | null;
  storagePath: string | null;
  altText: string;
  settings: MediaDisplaySettings;
}

function buildEditorStateFromSources(
  def: MediaSlotDefinition,
  published: SiteMediaSlotConfig | undefined,
  draft: SiteMediaSlotConfig | undefined
): DraftEditorState {
  const source = draft || published;
  return {
    slotKey: def.slotKey,
    enabled: source ? source.enabled : def.defaultEnabled,
    imageUrl: source?.imageUrl ?? null,
    mediaId: source?.mediaId ?? null,
    storagePath: source?.storagePath ?? null,
    altText: source?.altText ?? def.defaultAlt,
    settings: normalizeMediaDisplaySettings(source?.settings, def.defaultSettings),
  };
}

export function AdminMediaBrandingManager({
  adminUid,
  isSuperAdmin,
  onRefreshPlatform,
  onJumpToPublicSite,
}: AdminMediaBrandingManagerProps) {
  const cms = useCms();

  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [statusMessage, setStatusMessage] = useState<{
    tone: 'success' | 'info' | 'error';
    text: string;
  } | null>(null);

  const [assets, setAssets] = useState<SiteMediaAsset[]>([]);
  const [publishedSlots, setPublishedSlots] = useState<Record<string, SiteMediaSlotConfig>>({});
  const [draftSlots, setDraftSlots] = useState<Record<string, SiteMediaSlotConfig>>({});

  const [activeTab, setActiveTab] = useState<ManagerViewTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSlotKey, setSelectedSlotKey] = useState<string>(MEDIA_SLOT_REGISTRY[0].slotKey);

  const [editorState, setEditorState] = useState<DraftEditorState>(() =>
    buildEditorStateFromSources(MEDIA_SLOT_REGISTRY[0], undefined, undefined)
  );
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  // Preview & Crop tools
  const [previewViewport, setPreviewViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [previewCompareMode, setPreviewCompareMode] = useState<'draft' | 'live'>('draft');
  const [showCropOverlay, setShowCropOverlay] = useState(false);
  const [showLibraryPicker, setShowLibraryPicker] = useState(false);
  const [pendingLocalFile, setPendingLocalFile] = useState<File | null>(null);

  // Library metadata editing
  const [editingAssetId, setEditingAssetId] = useState<string | null>(null);
  const [editAssetTitle, setEditAssetTitle] = useState('');
  const [editAssetAlt, setEditAssetAlt] = useState('');
  const [editAssetCategory, setEditAssetCategory] = useState<MediaSlotCategory>('homepage');
  const [assignSlotTargetByAsset, setAssignSlotTargetByAsset] = useState<Record<string, string>>({});

  const slotFileInputRef = useRef<HTMLInputElement | null>(null);
  const libraryFileInputRef = useRef<HTMLInputElement | null>(null);
  const previewFrameRef = useRef<HTMLDivElement | null>(null);

  const selectedDef = useMemo(
    () => MEDIA_SLOT_MAP[selectedSlotKey] || MEDIA_SLOT_REGISTRY[0],
    [selectedSlotKey]
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchAdminMediaManagerData();
      setAssets(data.assets);
      setPublishedSlots(data.publishedSlots);
      setDraftSlots(data.draftSlots);
    } catch (err) {
      setStatusMessage({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to load Media & Branding Manager data.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isSuperAdmin) {
      void loadData();
    } else {
      setLoading(false);
    }
  }, [isSuperAdmin, loadData]);

  // Synchronize editor state whenever slot selection or stored records change (if not actively dirty)
  useEffect(() => {
    setEditorState(
      buildEditorStateFromSources(
        selectedDef,
        publishedSlots[selectedDef.slotKey],
        draftSlots[selectedDef.slotKey]
      )
    );
    setHasUnsavedChanges(false);
    setPendingLocalFile(null);
  }, [selectedDef, publishedSlots, draftSlots]);

  const filteredSlots = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return MEDIA_SLOT_REGISTRY.filter((slot) => {
      if (activeTab !== 'all' && activeTab !== 'library' && slot.category !== activeTab) {
        return false;
      }
      if (!q) return true;
      return (
        slot.label.toLowerCase().includes(q) ||
        slot.description.toLowerCase().includes(q) ||
        slot.slotKey.toLowerCase().includes(q) ||
        slot.surface.toLowerCase().includes(q)
      );
    });
  }, [activeTab, searchQuery]);

  const filteredAssets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return assets.filter((a) => {
      if (!q) return true;
      return (
        a.title.toLowerCase().includes(q) ||
        a.filename.toLowerCase().includes(q) ||
        a.altText.toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q)
      );
    });
  }, [assets, searchQuery]);

  const stats = useMemo(() => {
    const publishedCount = Object.values(publishedSlots).filter((s) => Boolean(s.imageUrl)).length;
    const disabledCount = Object.values(publishedSlots).filter((s) => !s.enabled).length;
    const draftCount = Object.keys(draftSlots).length;
    return {
      totalSlots: MEDIA_SLOT_REGISTRY.length,
      publishedCount,
      disabledCount,
      draftCount,
      assetCount: assets.length,
    };
  }, [publishedSlots, draftSlots, assets]);

  const updateEditor = useCallback(
    (updater: (prev: DraftEditorState) => DraftEditorState) => {
      setEditorState((prev) => {
        const next = updater(prev);
        if (cms.isPreviewMode) {
          cms.setMediaPreviewOverride(next.slotKey, {
            slotKey: next.slotKey,
            category: selectedDef.category,
            label: selectedDef.label,
            enabled: next.enabled,
            imageUrl: next.imageUrl,
            mediaId: next.mediaId,
            storagePath: next.storagePath,
            altText: next.altText,
            settings: next.settings,
            updatedBy: adminUid,
            updatedAt: new Date().toISOString(),
          });
        }
        return next;
      });
      setHasUnsavedChanges(true);
    },
    [adminUid, cms, selectedDef]
  );

  const updateSettings = useCallback(
    (patch: Partial<MediaDisplaySettings>) => {
      updateEditor((prev) => ({
        ...prev,
        settings: normalizeMediaDisplaySettings(
          {
            ...prev.settings,
            ...patch,
            crop: patch.crop ? { ...prev.settings.crop, ...patch.crop } : prev.settings.crop,
          },
          selectedDef.defaultSettings
        ),
      }));
    },
    [selectedDef, updateEditor]
  );

  const handleToggleLivePreviewMode = () => {
    const nextEnabled = !cms.isPreviewMode;
    cms.setPreviewMode(nextEnabled);
    if (nextEnabled) {
      // Inject all saved drafts + current active editor state into live site preview
      Object.entries(draftSlots).forEach(([key, cfg]) => {
        cms.setMediaPreviewOverride(key, cfg);
      });
      cms.setMediaPreviewOverride(editorState.slotKey, {
        slotKey: editorState.slotKey,
        category: selectedDef.category,
        label: selectedDef.label,
        enabled: editorState.enabled,
        imageUrl: editorState.imageUrl,
        mediaId: editorState.mediaId,
        storagePath: editorState.storagePath,
        altText: editorState.altText,
        settings: editorState.settings,
        updatedBy: adminUid,
        updatedAt: new Date().toISOString(),
      });
      setStatusMessage({
        tone: 'info',
        text: 'Live Site Preview Mode enabled. Unpublished edits are visible only to you until you click Publish Live.',
      });
    } else {
      cms.clearMediaPreviewOverrides();
      setStatusMessage({
        tone: 'info',
        text: 'Live Site Preview Mode turned off. Showing currently published customer-facing visuals.',
      });
    }
  };

  const handleUploadFileForSlot = async (file: File, applyCurrentCrop = false) => {
    setBusyAction('uploading');
    setUploadProgress(5);
    setStatusMessage(null);
    try {
      const result = await uploadPlatformMediaAsset({
        adminUid,
        file,
        title: `${selectedDef.label} (${file.name.replace(/\.[^.]+$/, '')})`.slice(0, 130),
        altText: editorState.altText || selectedDef.defaultAlt,
        category: selectedDef.category,
        slotKey: selectedDef.slotKey,
        crop: applyCurrentCrop ? editorState.settings.crop : null,
        onProgress: (pct) => setUploadProgress(pct),
      });

      setPendingLocalFile(file);
      setAssets((prev) => [result.asset, ...prev]);
      updateEditor((prev) => ({
        ...prev,
        enabled: true,
        imageUrl: result.displayUrl,
        mediaId: result.asset.mediaId,
        storagePath: result.asset.storagePath,
        settings: applyCurrentCrop
          ? { ...prev.settings, crop: { x: 0, y: 0, width: 100, height: 100 } }
          : prev.settings,
      }));

      setStatusMessage({
        tone: result.storageNotice ? 'info' : 'success',
        text:
          result.storageNotice ||
          `Uploaded "${result.asset.filename}" to Firebase Storage. Review the live preview below, then click Save Draft or Publish Live.`,
      });
    } catch (err) {
      setStatusMessage({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Image upload failed.',
      });
    } finally {
      setBusyAction(null);
      setUploadProgress(0);
    }
  };

  const handleUploadToLibraryOnly = async (file: File) => {
    setBusyAction('library_upload');
    setUploadProgress(5);
    setStatusMessage(null);
    try {
      const result = await uploadPlatformMediaAsset({
        adminUid,
        file,
        title: file.name.replace(/\.[^.]+$/, ''),
        altText: file.name.replace(/\.[^.]+$/, ''),
        category: 'homepage',
        onProgress: (pct) => setUploadProgress(pct),
      });
      setAssets((prev) => [result.asset, ...prev]);
      setStatusMessage({
        tone: result.storageNotice ? 'info' : 'success',
        text:
          result.storageNotice ||
          `Uploaded "${result.asset.title}" to Firebase Storage Media Library.`,
      });
    } catch (err) {
      setStatusMessage({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Library upload failed.',
      });
    } finally {
      setBusyAction(null);
      setUploadProgress(0);
    }
  };

  const handleSaveDraft = async () => {
    setBusyAction('saving_draft');
    setStatusMessage(null);
    try {
      const saved = await saveMediaSlotDraft({
        adminUid,
        slotKey: selectedDef.slotKey,
        config: {
          slotKey: selectedDef.slotKey,
          category: selectedDef.category,
          label: selectedDef.label,
          enabled: editorState.enabled,
          imageUrl: editorState.imageUrl,
          mediaId: editorState.mediaId,
          storagePath: editorState.storagePath,
          altText: editorState.altText,
          settings: editorState.settings,
        },
      });
      setDraftSlots((prev) => ({ ...prev, [selectedDef.slotKey]: saved }));
      setHasUnsavedChanges(false);
      setStatusMessage({
        tone: 'success',
        text: `Draft saved for "${selectedDef.label}". Live customer pages remain unchanged until you publish.`,
      });
    } catch (err) {
      setStatusMessage({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Failed to save draft.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handlePublishLive = async () => {
    setBusyAction('publishing');
    setStatusMessage(null);
    try {
      const published = await publishMediaSlot({
        adminUid,
        slotKey: selectedDef.slotKey,
        config: {
          slotKey: selectedDef.slotKey,
          category: selectedDef.category,
          label: selectedDef.label,
          enabled: editorState.enabled,
          imageUrl: editorState.imageUrl,
          mediaId: editorState.mediaId,
          storagePath: editorState.storagePath,
          altText: editorState.altText,
          settings: editorState.settings,
        },
      });
      setPublishedSlots((prev) => ({ ...prev, [selectedDef.slotKey]: published }));
      setDraftSlots((prev) => {
        const next = { ...prev };
        delete next[selectedDef.slotKey];
        return next;
      });
      cms.setMediaPreviewOverride(selectedDef.slotKey, null);
      setHasUnsavedChanges(false);
      await onRefreshPlatform?.();
      setStatusMessage({
        tone: 'success',
        text: `Published "${selectedDef.label}" live! Changes are now active immediately across the customer-facing platform.`,
      });
    } catch (err) {
      setStatusMessage({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Failed to publish media slot.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleCancelChanges = async () => {
    setBusyAction('cancelling');
    setStatusMessage(null);
    try {
      if (draftSlots[selectedDef.slotKey]) {
        await discardMediaSlotDraft({ adminUid, slotKey: selectedDef.slotKey });
        setDraftSlots((prev) => {
          const next = { ...prev };
          delete next[selectedDef.slotKey];
          return next;
        });
      }
      cms.setMediaPreviewOverride(selectedDef.slotKey, null);
      setEditorState(
        buildEditorStateFromSources(selectedDef, publishedSlots[selectedDef.slotKey], undefined)
      );
      setHasUnsavedChanges(false);
      setPendingLocalFile(null);
      setStatusMessage({
        tone: 'info',
        text: `Cancelled draft edits for "${selectedDef.label}" and restored the live published state.`,
      });
    } catch (err) {
      setStatusMessage({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to cancel draft.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleResetSlotDefault = async () => {
    setBusyAction('resetting');
    setStatusMessage(null);
    try {
      await resetMediaSlotToDefault({ adminUid, slotKey: selectedDef.slotKey });
      setPublishedSlots((prev) => {
        const next = { ...prev };
        delete next[selectedDef.slotKey];
        return next;
      });
      setDraftSlots((prev) => {
        const next = { ...prev };
        delete next[selectedDef.slotKey];
        return next;
      });
      cms.setMediaPreviewOverride(selectedDef.slotKey, null);
      setEditorState(buildEditorStateFromSources(selectedDef, undefined, undefined));
      setHasUnsavedChanges(false);
      await onRefreshPlatform?.();
      setStatusMessage({
        tone: 'success',
        text: `Reset "${selectedDef.label}" back to its default ORBITINVEST artwork.`,
      });
    } catch (err) {
      setStatusMessage({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Failed to reset slot.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleQuickToggleSlot = async (def: MediaSlotDefinition, nextEnabled: boolean) => {
    setBusyAction(`toggle_${def.slotKey}`);
    try {
      const updated = await toggleMediaSlotEnabled({
        adminUid,
        slotKey: def.slotKey,
        enabled: nextEnabled,
        currentConfig: publishedSlots[def.slotKey] || null,
      });
      setPublishedSlots((prev) => ({ ...prev, [def.slotKey]: updated }));
      if (selectedDef.slotKey === def.slotKey) {
        setEditorState((prev) => ({ ...prev, enabled: nextEnabled }));
      }
      setStatusMessage({
        tone: 'success',
        text: `${nextEnabled ? 'Enabled' : 'Disabled'} "${def.label}" live.`,
      });
    } catch (err) {
      setStatusMessage({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to toggle slot visibility.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleAssignLibraryAssetToSlot = (asset: SiteMediaAsset, targetSlotKey?: string) => {
    const displayUrl = resolveAssetDisplayUrl(asset);
    if (!displayUrl) return;
    const slotKey = targetSlotKey || selectedDef.slotKey;
    const def = MEDIA_SLOT_MAP[slotKey] || selectedDef;
    if (slotKey !== selectedDef.slotKey) {
      setSelectedSlotKey(slotKey);
      setActiveTab(def.category);
    }
    setEditorState({
      slotKey: def.slotKey,
      enabled: true,
      imageUrl: displayUrl,
      mediaId: asset.mediaId,
      storagePath: asset.storagePath,
      altText: asset.altText || def.defaultAlt,
      settings: normalizeMediaDisplaySettings(
        draftSlots[def.slotKey]?.settings || publishedSlots[def.slotKey]?.settings,
        def.defaultSettings
      ),
    });
    setHasUnsavedChanges(true);
    setShowLibraryPicker(false);
    setStatusMessage({
      tone: 'info',
      text: `Assigned "${asset.title}" to "${def.label}". Adjust positioning/display settings, then click Save Draft or Publish Live.`,
    });
  };

  const handleSaveAssetMetadata = async (mediaId: string) => {
    setBusyAction(`meta_${mediaId}`);
    try {
      await updatePlatformMediaAssetMetadata({
        adminUid,
        mediaId,
        title: editAssetTitle,
        altText: editAssetAlt,
        category: editAssetCategory,
      });
      setAssets((prev) =>
        prev.map((a) =>
          a.mediaId === mediaId
            ? {
                ...a,
                title: editAssetTitle.trim() || a.title,
                altText: editAssetAlt.trim(),
                category: editAssetCategory,
                updatedAt: new Date().toISOString(),
              }
            : a
        )
      );
      setEditingAssetId(null);
      setStatusMessage({ tone: 'success', text: 'Updated image metadata.' });
    } catch (err) {
      setStatusMessage({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Failed to update asset metadata.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteAsset = async (asset: SiteMediaAsset) => {
    setBusyAction(`del_${asset.mediaId}`);
    try {
      await deletePlatformMediaAsset({ adminUid, asset });
      setAssets((prev) => prev.filter((a) => a.mediaId !== asset.mediaId));
      // Clear if currently loaded in editor
      if (editorState.mediaId === asset.mediaId) {
        updateEditor((prev) => ({
          ...prev,
          imageUrl: null,
          mediaId: null,
          storagePath: null,
        }));
      }
      setStatusMessage({
        tone: 'success',
        text: `Deleted "${asset.title}" from Firebase Storage and Media Library.`,
      });
    } catch (err) {
      setStatusMessage({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to delete asset.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handlePreviewClickFocalPoint = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = previewFrameRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    const pctX = Math.round(Math.min(100, Math.max(0, ((e.clientX - rect.left) / rect.width) * 100)));
    const pctY = Math.round(Math.min(100, Math.max(0, ((e.clientY - rect.top) / rect.height) * 100)));
    updateSettings({ positionX: pctX, positionY: pctY });
  };

  if (!isSuperAdmin) {
    return (
      <div className="rounded-2xl border border-amber-400/40 bg-[#0B152C] p-8 text-center space-y-3">
        <div className="mx-auto h-12 w-12 rounded-xl border border-amber-400/40 bg-amber-500/15 flex items-center justify-center text-amber-300">
          <Lock className="h-6 w-6" />
        </div>
        <h3 className="font-display text-lg font-bold text-white">
          Super Admin Authorization Required
        </h3>
        <p className="text-xs text-slate-300 max-w-md mx-auto leading-relaxed">
          Media &amp; Branding Manager controls — including image upload, logo replacement, background customization, and publishing — are restricted exclusively to verified Super Administrators.
        </p>
      </div>
    );
  }

  const livePublishedSlot = publishedSlots[selectedDef.slotKey];
  const savedDraftSlot = draftSlots[selectedDef.slotKey];
  const previewSource =
    previewCompareMode === 'live'
      ? {
          enabled: livePublishedSlot ? livePublishedSlot.enabled : selectedDef.defaultEnabled,
          src: livePublishedSlot?.imageUrl || selectedDef.defaultSrc,
          settings: normalizeMediaDisplaySettings(
            livePublishedSlot?.settings,
            selectedDef.defaultSettings
          ),
          altText: livePublishedSlot?.altText || selectedDef.defaultAlt,
        }
      : {
          enabled: editorState.enabled,
          src: editorState.imageUrl || selectedDef.defaultSrc,
          settings: editorState.settings,
          altText: editorState.altText || selectedDef.defaultAlt,
        };

  return (
    <div className="space-y-6">
      {/* Top Executive Header */}
      <div className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-amber-400">
              <ImageIcon className="h-3.5 w-3.5" />
              <span>ORBITINVEST CMS · Visual Identity &amp; Media Storage</span>
            </div>
            <h2 className="font-display text-xl sm:text-2xl font-bold text-white">
              Media &amp; Branding Manager
            </h2>
            <p className="text-xs text-slate-300 max-w-3xl leading-relaxed">
              Upload, crop, position, preview, enable/disable, and publish logos, background photos, banners, and page visuals independently across the visitor website, investment pages, customer dashboard, login/signup modals, and AI sections. Images are stored in Firebase Storage (
              <span className="font-mono text-amber-300">{FIREBASE_STORAGE_BUCKET || 'default-bucket'}</span>
              ) and synced live via Firestore.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleToggleLivePreviewMode}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
                cms.isPreviewMode
                  ? 'bg-emerald-400 text-[#060D1F]'
                  : 'border border-amber-400/50 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              {cms.isPreviewMode ? 'Live Site Preview: ON' : 'Preview Drafts on Live Site'}
            </button>
            {cms.isPreviewMode && onJumpToPublicSite && (
              <button
                type="button"
                onClick={onJumpToPublicSite}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/50 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 cursor-pointer"
              >
                Open Public Site Preview →
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadData()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#24385E] bg-[#081125] px-3 py-2 text-xs font-semibold text-slate-200 hover:border-amber-400/50 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>

        {/* Metrics Row */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
          <div className="rounded-xl border border-[#1E3158] bg-[#081125] p-3.5">
            <p className="text-[11px] text-slate-400">Independent Visual Slots</p>
            <p className="font-mono text-lg font-bold text-white mt-0.5">{stats.totalSlots}</p>
          </div>
          <div className="rounded-xl border border-[#1E3158] bg-[#081125] p-3.5">
            <p className="text-[11px] text-slate-400">Published Custom Images</p>
            <p className="font-mono text-lg font-bold text-emerald-300 mt-0.5">{stats.publishedCount}</p>
          </div>
          <div className="rounded-xl border border-[#1E3158] bg-[#081125] p-3.5">
            <p className="text-[11px] text-slate-400">Unpublished Drafts</p>
            <p className="font-mono text-lg font-bold text-amber-300 mt-0.5">{stats.draftCount}</p>
          </div>
          <div className="rounded-xl border border-[#1E3158] bg-[#081125] p-3.5">
            <p className="text-[11px] text-slate-400">Uploaded Library Assets</p>
            <p className="font-mono text-lg font-bold text-sky-300 mt-0.5">{stats.assetCount}</p>
          </div>
        </div>

        {/* Status Banner */}
        {statusMessage && (
          <div
            className={`rounded-xl border px-4 py-3 text-xs flex items-center justify-between gap-3 ${
              statusMessage.tone === 'success'
                ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-200'
                : statusMessage.tone === 'error'
                ? 'border-red-500/40 bg-red-950/40 text-red-200'
                : 'border-amber-400/40 bg-amber-500/10 text-amber-100'
            }`}
          >
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{statusMessage.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setStatusMessage(null)}
              className="text-slate-300 hover:text-white cursor-pointer"
              aria-label="Dismiss message"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Category Filter Tabs + Search */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setActiveTab('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition ${
                activeTab === 'all'
                  ? 'bg-amber-400 text-[#060D1F]'
                  : 'border border-[#24385E] bg-[#081125] text-slate-300 hover:text-white'
              }`}
            >
              All Slots ({MEDIA_SLOT_REGISTRY.length})
            </button>
            {(Object.keys(MEDIA_CATEGORY_LABELS) as MediaSlotCategory[]).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveTab(cat)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition ${
                  activeTab === cat
                    ? 'bg-amber-400 text-[#060D1F]'
                    : 'border border-[#24385E] bg-[#081125] text-slate-300 hover:text-white'
                }`}
              >
                {MEDIA_CATEGORY_LABELS[cat]}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setActiveTab('library')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition ${
                activeTab === 'library'
                  ? 'bg-sky-400 text-[#060D1F]'
                  : 'border border-sky-400/40 bg-sky-500/10 text-sky-200 hover:bg-sky-500/20'
              }`}
            >
              <FolderOpen className="h-3.5 w-3.5" />
              Media Library ({assets.length})
            </button>
          </div>

          <div className="relative w-full lg:w-64">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search slots or assets..."
              className="w-full ps-8 pe-3 py-1.5 rounded-lg border border-[#24385E] bg-[#081125] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
            />
          </div>
        </div>
      </div>

      {/* MEDIA LIBRARY VIEW */}
      {activeTab === 'library' ? (
        <div className="rounded-2xl border border-[#1E3158] bg-[#0B152C] p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E3158] pb-4">
            <div>
              <h3 className="font-display text-base font-bold text-white">
                Platform Media Library
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Upload images directly from your phone or computer, edit alt text, assign any image to any platform slot, or delete unused assets.
              </p>
            </div>
            <div>
              <input
                ref={libraryFileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void handleUploadToLibraryOnly(file);
                }}
              />
              <button
                type="button"
                disabled={busyAction === 'library_upload'}
                onClick={() => libraryFileInputRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 px-4 py-2 text-xs font-extrabold text-[#060D1F] cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5" />
                {busyAction === 'library_upload'
                  ? `Uploading (${uploadProgress}%)...`
                  : 'Upload New Image from Device'}
              </button>
            </div>
          </div>

          {filteredAssets.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#24385E] bg-[#081125] p-10 text-center space-y-2">
              <ImageIcon className="h-8 w-8 text-slate-500 mx-auto" />
              <p className="text-sm font-semibold text-white">No uploaded images found</p>
              <p className="text-xs text-slate-400">
                Upload your first logo, banner, or background photo from your phone or computer.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredAssets.map((asset) => {
                const displayUrl = resolveAssetDisplayUrl(asset);
                const isEditing = editingAssetId === asset.mediaId;
                const targetSlot = assignSlotTargetByAsset[asset.mediaId] || selectedDef.slotKey;

                return (
                  <div
                    key={asset.mediaId}
                    className="rounded-xl border border-[#1E3158] bg-[#081125] overflow-hidden flex flex-col"
                  >
                    <div className="relative h-40 bg-[#050B1A] flex items-center justify-center overflow-hidden">
                      {displayUrl ? (
                        <img
                          src={displayUrl}
                          alt={asset.altText || asset.title}
                          className="w-full h-full object-contain"
                        />
                      ) : (
                        <ImageIcon className="h-8 w-8 text-slate-600" />
                      )}
                      <span
                        className={`absolute top-2 end-2 px-2 py-0.5 rounded text-[10px] font-mono font-semibold ${
                          asset.storageProvider === 'firebase_storage'
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                            : 'bg-amber-500/20 text-amber-200 border border-amber-400/40'
                        }`}
                      >
                        {asset.storageProvider === 'firebase_storage'
                          ? 'Firebase Storage'
                          : 'Firestore Library'}
                      </span>
                    </div>

                    <div className="p-3.5 space-y-3 flex-1 flex flex-col justify-between">
                      {isEditing ? (
                        <div className="space-y-2 text-xs">
                          <input
                            type="text"
                            value={editAssetTitle}
                            onChange={(e) => setEditAssetTitle(e.target.value)}
                            placeholder="Image Title"
                            className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-2.5 py-1.5 text-white"
                          />
                          <input
                            type="text"
                            value={editAssetAlt}
                            onChange={(e) => setEditAssetAlt(e.target.value)}
                            placeholder="Accessibility Alt Text"
                            className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-2.5 py-1.5 text-white"
                          />
                          <select
                            value={editAssetCategory}
                            onChange={(e) =>
                              setEditAssetCategory(e.target.value as MediaSlotCategory)
                            }
                            className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-2.5 py-1.5 text-white"
                          >
                            {(Object.keys(MEDIA_CATEGORY_LABELS) as MediaSlotCategory[]).map((c) => (
                              <option key={c} value={c}>
                                {MEDIA_CATEGORY_LABELS[c]}
                              </option>
                            ))}
                          </select>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={busyAction === `meta_${asset.mediaId}`}
                              onClick={() => void handleSaveAssetMetadata(asset.mediaId)}
                              className="flex-1 rounded-lg bg-emerald-500 text-[#060D1F] py-1.5 font-bold cursor-pointer"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingAssetId(null)}
                              className="rounded-lg border border-[#24385E] px-3 py-1.5 text-slate-300 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-1">
                          <p className="text-xs font-bold text-white truncate">{asset.title}</p>
                          <p className="text-[11px] text-slate-400 truncate">
                            {asset.filename} · {Math.max(1, Math.round(asset.sizeBytes / 1024))} KB
                            {asset.width && asset.height ? ` · ${asset.width}×${asset.height}` : ''}
                          </p>
                          {asset.altText && (
                            <p className="text-[11px] text-slate-300 truncate">Alt: {asset.altText}</p>
                          )}
                        </div>
                      )}

                      <div className="space-y-2 pt-2 border-t border-[#162647]">
                        <div className="flex items-center gap-1.5">
                          <select
                            value={targetSlot}
                            onChange={(e) =>
                              setAssignSlotTargetByAsset((prev) => ({
                                ...prev,
                                [asset.mediaId]: e.target.value,
                              }))
                            }
                            className="flex-1 min-w-0 rounded-lg border border-[#24385E] bg-[#060D1F] px-2 py-1.5 text-[11px] text-slate-200"
                          >
                            {MEDIA_SLOT_REGISTRY.map((s) => (
                              <option key={s.slotKey} value={s.slotKey}>
                                {s.label}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => handleAssignLibraryAssetToSlot(asset, targetSlot)}
                            className="rounded-lg bg-amber-400 hover:bg-amber-300 px-2.5 py-1.5 text-[11px] font-bold text-[#060D1F] shrink-0 cursor-pointer"
                          >
                            Use
                          </button>
                        </div>

                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingAssetId(asset.mediaId);
                              setEditAssetTitle(asset.title);
                              setEditAssetAlt(asset.altText);
                              setEditAssetCategory(asset.category);
                            }}
                            className="text-sky-300 hover:underline cursor-pointer"
                          >
                            Edit Details
                          </button>
                          <button
                            type="button"
                            disabled={busyAction === `del_${asset.mediaId}`}
                            onClick={() => void handleDeleteAsset(asset)}
                            className="inline-flex items-center gap-1 text-red-400 hover:text-red-300 cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" />
                            Delete
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* MASTER-DETAIL SLOT MANAGER & LIVE PREVIEW WORKBENCH */
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* LEFT: Independent Platform Slots List */}
          <div className="xl:col-span-5 rounded-2xl border border-[#1E3158] bg-[#0B152C] p-4 space-y-3 max-h-[820px] overflow-y-auto">
            <div className="flex items-center justify-between px-1 pb-2 border-b border-[#1E3158]">
              <h3 className="text-xs font-bold uppercase tracking-wider text-amber-300">
                Platform Visual Slots ({filteredSlots.length})
              </h3>
              <span className="text-[11px] text-slate-400">Independent controls</span>
            </div>

            {filteredSlots.map((slot) => {
              const pub = publishedSlots[slot.slotKey];
              const drf = draftSlots[slot.slotKey];
              const isSelected = selectedDef.slotKey === slot.slotKey;
              const isEnabled = pub ? pub.enabled : slot.defaultEnabled;
              const thumbUrl = drf?.imageUrl || pub?.imageUrl || slot.defaultSrc;

              return (
                <div
                  key={slot.slotKey}
                  className={`rounded-xl border p-3 transition ${
                    isSelected
                      ? 'border-amber-400 bg-[#101F3F] shadow-md'
                      : 'border-[#1E3158] bg-[#081125] hover:border-[#2C467A]'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <button
                      type="button"
                      onClick={() => setSelectedSlotKey(slot.slotKey)}
                      className="h-14 w-16 rounded-lg overflow-hidden border border-[#24385E] bg-[#060D1F] shrink-0 flex items-center justify-center cursor-pointer"
                    >
                      {thumbUrl ? (
                        <img
                          src={thumbUrl}
                          alt={slot.label}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <ImageIcon className="h-5 w-5 text-slate-500" />
                      )}
                    </button>

                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => setSelectedSlotKey(slot.slotKey)}
                        className="text-start w-full cursor-pointer"
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-bold text-white truncate">
                            {slot.label}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400 line-clamp-1 mt-0.5">
                          {slot.description}
                        </p>
                      </button>

                      <div className="flex flex-wrap items-center justify-between gap-2 mt-2">
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
                          <span className="px-1.5 py-0.5 rounded bg-[#060D1F] border border-[#1E3158] text-slate-300 uppercase">
                            {slot.surface}
                          </span>
                          {pub?.imageUrl ? (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/35">
                              Live Custom
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded bg-slate-700/40 text-slate-300">
                              Default
                            </span>
                          )}
                          {drf && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-400/40">
                              Draft
                            </span>
                          )}
                          {!isEnabled && (
                            <span className="px-1.5 py-0.5 rounded bg-red-500/20 text-red-300 border border-red-400/40">
                              Disabled
                            </span>
                          )}
                        </div>

                        <button
                          type="button"
                          disabled={busyAction === `toggle_${slot.slotKey}`}
                          onClick={() => void handleQuickToggleSlot(slot, !isEnabled)}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                            isEnabled
                              ? 'border border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                              : 'border border-slate-600 bg-slate-800 text-slate-300 hover:text-white'
                          }`}
                        >
                          {isEnabled ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                          {isEnabled ? 'Enabled' : 'Disabled'}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* RIGHT: Interactive Slot Editor & Live Preview Workbench */}
          <div className="xl:col-span-7 rounded-2xl border border-[#1E3158] bg-[#0B152C] p-5 sm:p-6 space-y-5">
            {/* Slot Header */}
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#1E3158] pb-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded bg-amber-500/15 border border-amber-400/35 text-amber-300">
                    {MEDIA_CATEGORY_LABELS[selectedDef.category]}
                  </span>
                  <span className="text-[10px] font-mono text-slate-400">
                    Slot ID: {selectedDef.slotKey}
                  </span>
                </div>
                <h3 className="font-display text-lg font-bold text-white mt-1">
                  {selectedDef.label}
                </h3>
                <p className="text-xs text-slate-300 mt-0.5">{selectedDef.description}</p>
                <p className="text-[11px] text-slate-400 mt-1">
                  Recommended dimensions:{' '}
                  <span className="font-mono text-slate-200">{selectedDef.recommendedSize}</span>
                </p>
              </div>

              {/* Independent Enable/Disable Switch */}
              <label className="inline-flex items-center gap-2.5 rounded-xl border border-[#24385E] bg-[#081125] px-3.5 py-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={editorState.enabled}
                  onChange={(e) =>
                    updateEditor((prev) => ({ ...prev, enabled: e.target.checked }))
                  }
                  className="h-4 w-4 accent-amber-400 cursor-pointer"
                />
                <span className="text-xs font-semibold text-white">
                  {editorState.enabled ? 'Visible / Enabled' : 'Hidden / Disabled'}
                </span>
              </label>
            </div>

            {/* Upload / Replace Controls (Phone & Computer Direct Upload) */}
            <div className="rounded-xl border border-dashed border-amber-400/40 bg-[#081125] p-4 space-y-3">
              <input
                ref={slotFileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void handleUploadFileForSlot(file, false);
                }}
              />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <p className="text-xs font-bold text-white">
                    Upload or Replace Image (Phone or Computer)
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Supports PNG, JPG, WEBP, GIF, and SVG up to 10 MB. Stored securely in Firebase Storage.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busyAction === 'uploading'}
                    onClick={() => slotFileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 px-3.5 py-2 text-xs font-extrabold text-[#060D1F] cursor-pointer"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    {busyAction === 'uploading'
                      ? `Uploading (${uploadProgress}%)...`
                      : editorState.imageUrl
                      ? 'Replace Image'
                      : 'Upload from Device'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowLibraryPicker((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#24385E] bg-[#0B152C] hover:border-amber-400/50 px-3 py-2 text-xs font-semibold text-slate-200 cursor-pointer"
                  >
                    <FolderOpen className="h-3.5 w-3.5 text-amber-300" />
                    Pick from Library
                  </button>
                  {(editorState.imageUrl || livePublishedSlot) && (
                    <button
                      type="button"
                      disabled={busyAction === 'resetting'}
                      onClick={() => void handleResetSlotDefault()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/10 hover:bg-red-500/20 px-3 py-2 text-xs font-semibold text-red-300 cursor-pointer"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Reset Default
                    </button>
                  )}
                </div>
              </div>

              {busyAction === 'uploading' && (
                <div className="space-y-1">
                  <div className="h-2 w-full rounded-full bg-[#060D1F] overflow-hidden border border-[#1E3158]">
                    <div
                      className="h-full bg-gradient-to-r from-amber-500 to-emerald-400 transition-all"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                  <p className="text-[11px] font-mono text-amber-300">
                    Uploading to Firebase Storage... {uploadProgress}%
                  </p>
                </div>
              )}

              {/* Quick Inline Media Library Picker */}
              {showLibraryPicker && (
                <div className="mt-3 pt-3 border-t border-[#1E3158] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-amber-300">
                      Select an existing asset from Media Library
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowLibraryPicker(false)}
                      className="text-slate-400 hover:text-white cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  {assets.length === 0 ? (
                    <p className="text-[11px] text-slate-400">
                      No assets uploaded yet. Click &ldquo;Upload from Device&rdquo; above to add one.
                    </p>
                  ) : (
                    <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 max-h-44 overflow-y-auto">
                      {assets.map((a) => {
                        const url = resolveAssetDisplayUrl(a);
                        return (
                          <button
                            key={a.mediaId}
                            type="button"
                            onClick={() => handleAssignLibraryAssetToSlot(a, selectedDef.slotKey)}
                            className="group rounded-lg border border-[#24385E] hover:border-amber-400 bg-[#060D1F] overflow-hidden text-start cursor-pointer"
                          >
                            <div className="h-14 w-full bg-[#050A18] flex items-center justify-center overflow-hidden">
                              {url ? (
                                <img
                                  src={url}
                                  alt={a.title}
                                  className="w-full h-full object-cover group-hover:scale-105 transition"
                                />
                              ) : (
                                <ImageIcon className="h-4 w-4 text-slate-600" />
                              )}
                            </div>
                            <p className="px-1.5 py-1 text-[10px] text-slate-300 truncate">
                              {a.title}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* INTERACTIVE LIVE PREVIEW STAGE */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-white flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                    Interactive Preview
                  </span>
                  <span className="text-[11px] text-slate-400">
                    (Click preview to set focal point)
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setPreviewCompareMode('draft')}
                    className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                      previewCompareMode === 'draft'
                        ? 'bg-amber-400 text-[#060D1F]'
                        : 'border border-[#24385E] bg-[#081125] text-slate-300'
                    }`}
                  >
                    Edited Preview
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewCompareMode('live')}
                    className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                      previewCompareMode === 'live'
                        ? 'bg-emerald-400 text-[#060D1F]'
                        : 'border border-[#24385E] bg-[#081125] text-slate-300'
                    }`}
                  >
                    Currently Live
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowCropOverlay((v) => !v)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                      showCropOverlay
                        ? 'bg-sky-400 text-[#060D1F]'
                        : 'border border-[#24385E] bg-[#081125] text-slate-300'
                    }`}
                  >
                    <Crop className="h-3 w-3" />
                    Crop Frame
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setPreviewViewport((v) => (v === 'desktop' ? 'mobile' : 'desktop'))
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#24385E] bg-[#081125] text-slate-300 hover:text-white cursor-pointer"
                  >
                    {previewViewport === 'desktop' ? (
                      <>
                        <Monitor className="h-3 w-3" /> Desktop
                      </>
                    ) : (
                      <>
                        <Smartphone className="h-3 w-3" /> Mobile
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Viewport Simulation Wrapper */}
              <div className="rounded-xl border border-[#1E3158] bg-[#050B1A] p-4 flex justify-center">
                <div
                  className={`w-full transition-all ${
                    previewViewport === 'mobile' ? 'max-w-[340px]' : 'max-w-full'
                  }`}
                >
                  {selectedDef.slotKind === 'logo' ? (
                    <div className="rounded-xl border border-[#1E3158] bg-[#071024] p-4 flex items-center justify-between">
                      <div className="inline-flex items-center gap-3">
                        {previewSource.enabled ? (
                          <div
                            ref={previewFrameRef}
                            onClick={handlePreviewClickFocalPoint}
                            className={`relative h-14 w-14 overflow-hidden border border-amber-400/50 bg-[#0B152C] cursor-crosshair flex items-center justify-center ${getMediaRadiusClass(
                              previewSource.settings.borderRadius
                            )}`}
                          >
                            {previewSource.src ? (
                              <img
                                src={previewSource.src}
                                alt={previewSource.altText}
                                style={buildMediaImageStyle(previewSource.settings)}
                                className="w-full h-full block"
                              />
                            ) : (
                              <span className="text-[10px] font-mono text-amber-300">SVG</span>
                            )}
                          </div>
                        ) : (
                          <span className="text-[11px] font-mono text-red-300 border border-red-400/40 bg-red-500/10 px-2 py-1 rounded">
                            Logo Icon Disabled
                          </span>
                        )}
                        <div>
                          <p className="font-display text-base font-extrabold text-white tracking-wide">
                            ORBITINVEST
                          </p>
                          <p className="text-[11px] text-amber-400">Invest · Grow · Prosper</p>
                        </div>
                      </div>
                      <span className="text-[10px] font-mono text-slate-400 uppercase">
                        {selectedDef.surface} header
                      </span>
                    </div>
                  ) : selectedDef.slotKind === 'avatar' ? (
                    <div className="rounded-xl border border-[#1E3158] bg-[#071024] p-5 flex items-center gap-4">
                      <div
                        ref={previewFrameRef}
                        onClick={handlePreviewClickFocalPoint}
                        className={`relative h-20 w-20 overflow-hidden border-2 border-amber-400/70 bg-[#0B152C] cursor-crosshair shrink-0 ${getMediaRadiusClass(
                          previewSource.settings.borderRadius
                        )}`}
                      >
                        {previewSource.enabled && previewSource.src ? (
                          <img
                            src={previewSource.src}
                            alt={previewSource.altText}
                            style={buildMediaImageStyle(previewSource.settings)}
                            className="w-full h-full block"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-xs text-slate-400">
                            {previewSource.enabled ? 'Default' : 'Hidden'}
                          </div>
                        )}
                      </div>
                      <div>
                        <p className="font-display text-sm font-bold text-white">
                          Welcome back, Investor
                        </p>
                        <p className="text-xs text-slate-400">
                          Verified ORBITINVEST Portfolio Dashboard Profile
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div
                      ref={previewFrameRef}
                      onClick={handlePreviewClickFocalPoint}
                      className={`relative w-full h-56 sm:h-64 overflow-hidden border border-[#24385E] bg-[#081125] cursor-crosshair select-none ${getMediaRadiusClass(
                        previewSource.settings.borderRadius
                      )}`}
                    >
                      {previewSource.enabled && previewSource.src ? (
                        <>
                          <img
                            src={previewSource.src}
                            alt={previewSource.altText}
                            style={buildMediaImageStyle(previewSource.settings)}
                            className="w-full h-full block"
                          />
                          {previewSource.settings.overlayOpacity > 0 && (
                            <div
                              className="absolute inset-0 pointer-events-none"
                              style={buildMediaOverlayStyle(previewSource.settings)}
                            />
                          )}
                        </>
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center text-center p-6 space-y-1.5">
                          <ImageIcon className="h-7 w-7 text-slate-500" />
                          <p className="text-xs font-semibold text-slate-300">
                            {previewSource.enabled
                              ? 'No custom image uploaded — upload one above to activate this slot'
                              : 'This image/banner slot is currently disabled'}
                          </p>
                        </div>
                      )}

                      {/* Sample Overlay Copy for Backgrounds & Banners */}
                      {(selectedDef.slotKind === 'background' ||
                        selectedDef.slotKind === 'banner') &&
                        previewSource.enabled && (
                          <div className="absolute inset-0 z-10 p-5 flex flex-col justify-end pointer-events-none">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
                              ORBITINVEST Live Readability Check
                            </span>
                            <p className="font-display text-base sm:text-lg font-bold text-white">
                              {selectedDef.label}
                            </p>
                            <p className="text-[11px] text-slate-200/90">
                              Adjust Dark Overlay Contrast below to ensure crisp text legibility.
                            </p>
                          </div>
                        )}

                      {/* Interactive Focal Point Crosshair */}
                      {previewCompareMode === 'draft' && previewSource.enabled && previewSource.src && (
                        <div
                          className="absolute z-20 h-5 w-5 -ms-2.5 -mt-2.5 rounded-full border-2 border-amber-400 bg-amber-400/25 pointer-events-none shadow"
                          style={{
                            left: `${editorState.settings.positionX}%`,
                            top: `${editorState.settings.positionY}%`,
                          }}
                        />
                      )}

                      {/* Optional Visual Crop Frame Guide */}
                      {showCropOverlay && previewCompareMode === 'draft' && (
                        <div
                          className="absolute z-20 border-2 border-dashed border-sky-400 bg-sky-400/10 pointer-events-none"
                          style={{
                            left: `${editorState.settings.crop.x}%`,
                            top: `${editorState.settings.crop.y}%`,
                            width: `${editorState.settings.crop.width}%`,
                            height: `${editorState.settings.crop.height}%`,
                          }}
                        >
                          <span className="absolute top-1 start-1 px-1.5 py-0.5 rounded bg-sky-500 text-[#060D1F] text-[9px] font-mono font-bold">
                            CROP {editorState.settings.crop.width}%×{editorState.settings.crop.height}%
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* POSITIONING, SIZING, CROPPING & DISPLAY SETTINGS */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              {/* Positioning & Sizing */}
              <div className="rounded-xl border border-[#1E3158] bg-[#081125] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-white flex items-center gap-1.5">
                    <Move className="h-3.5 w-3.5 text-amber-400" />
                    Positioning &amp; Sizing
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      updateSettings({
                        fit: selectedDef.defaultSettings.fit,
                        positionX: 50,
                        positionY: 50,
                        zoom: 1,
                      })
                    }
                    className="text-[11px] text-amber-300 hover:underline cursor-pointer"
                  >
                    Center
                  </button>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] text-slate-400 block">Fit Mode</label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['cover', 'contain', 'fill'] as MediaFitMode[]).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => updateSettings({ fit: mode })}
                        className={`py-1.5 rounded-lg capitalize font-semibold cursor-pointer ${
                          editorState.settings.fit === mode
                            ? 'bg-amber-400 text-[#060D1F]'
                            : 'border border-[#24385E] bg-[#060D1F] text-slate-300'
                        }`}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-400">Horizontal Position (X)</span>
                    <span className="font-mono text-amber-300">{editorState.settings.positionX}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={editorState.settings.positionX}
                    onChange={(e) => updateSettings({ positionX: Number(e.target.value) })}
                    className="w-full accent-amber-400 cursor-pointer"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-400">Vertical Position (Y)</span>
                    <span className="font-mono text-amber-300">{editorState.settings.positionY}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={editorState.settings.positionY}
                    onChange={(e) => updateSettings({ positionY: Number(e.target.value) })}
                    className="w-full accent-amber-400 cursor-pointer"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-400">Zoom / Scale</span>
                    <span className="font-mono text-amber-300">
                      {editorState.settings.zoom.toFixed(2)}×
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={2.5}
                    step={0.05}
                    value={editorState.settings.zoom}
                    onChange={(e) => updateSettings({ zoom: Number(e.target.value) })}
                    className="w-full accent-amber-400 cursor-pointer"
                  />
                </div>
              </div>

              {/* Display Settings */}
              <div className="rounded-xl border border-[#1E3158] bg-[#081125] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-white flex items-center gap-1.5">
                    <Sliders className="h-3.5 w-3.5 text-amber-400" />
                    Display &amp; Contrast Settings
                  </span>
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-400">Image Opacity</span>
                    <span className="font-mono text-amber-300">{editorState.settings.opacity}%</span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={100}
                    value={editorState.settings.opacity}
                    onChange={(e) => updateSettings({ opacity: Number(e.target.value) })}
                    className="w-full accent-amber-400 cursor-pointer"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-400">Dark Overlay Contrast</span>
                    <span className="font-mono text-amber-300">
                      {editorState.settings.overlayOpacity}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={90}
                    value={editorState.settings.overlayOpacity}
                    onChange={(e) => updateSettings({ overlayOpacity: Number(e.target.value) })}
                    className="w-full accent-amber-400 cursor-pointer"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">Corner Radius</label>
                    <select
                      value={editorState.settings.borderRadius}
                      onChange={(e) =>
                        updateSettings({ borderRadius: e.target.value as MediaRadiusPreset })
                      }
                      className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-2.5 py-1.5 text-white"
                    >
                      <option value="none">Square (None)</option>
                      <option value="md">Medium Rounded</option>
                      <option value="xl">Extra Rounded</option>
                      <option value="2xl">Large Rounded</option>
                      <option value="full">Circle / Pill</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">Banner Height</label>
                    <select
                      value={editorState.settings.heightPreset}
                      onChange={(e) =>
                        updateSettings({ heightPreset: e.target.value as MediaHeightPreset })
                      }
                      className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-2.5 py-1.5 text-white"
                    >
                      <option value="auto">Auto</option>
                      <option value="compact">Compact</option>
                      <option value="standard">Standard</option>
                      <option value="tall">Tall</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">
                    Alt Text (SEO &amp; Accessibility)
                  </label>
                  <input
                    type="text"
                    maxLength={240}
                    value={editorState.altText}
                    onChange={(e) =>
                      updateEditor((prev) => ({ ...prev, altText: e.target.value }))
                    }
                    placeholder="Describe this image..."
                    className="w-full rounded-lg border border-[#24385E] bg-[#060D1F] px-2.5 py-1.5 text-white"
                  />
                </div>
              </div>
            </div>

            {/* CROPPING PANEL */}
            <div className="rounded-xl border border-[#1E3158] bg-[#081125] p-4 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-white flex items-center gap-1.5">
                  <Crop className="h-3.5 w-3.5 text-sky-400" />
                  Cropping Controls
                </span>
                <div className="flex items-center gap-2">
                  {pendingLocalFile && (
                    <button
                      type="button"
                      disabled={busyAction === 'uploading'}
                      onClick={() => void handleUploadFileForSlot(pendingLocalFile, true)}
                      className="px-2.5 py-1 rounded-md bg-sky-400 text-[#060D1F] font-bold text-[11px] cursor-pointer"
                    >
                      Export &amp; Upload Cropped Copy
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      updateSettings({
                        crop: { ...DEFAULT_MEDIA_DISPLAY_SETTINGS.crop },
                      })
                    }
                    className="text-[11px] text-amber-300 hover:underline cursor-pointer"
                  >
                    Reset Crop
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-slate-400">Crop Left</span>
                    <span className="font-mono text-sky-300">{editorState.settings.crop.x}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={80}
                    value={editorState.settings.crop.x}
                    onChange={(e) => {
                      setShowCropOverlay(true);
                      updateSettings({
                        crop: { ...editorState.settings.crop, x: Number(e.target.value) },
                      });
                    }}
                    className="w-full accent-sky-400 cursor-pointer"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-slate-400">Crop Top</span>
                    <span className="font-mono text-sky-300">{editorState.settings.crop.y}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={80}
                    value={editorState.settings.crop.y}
                    onChange={(e) => {
                      setShowCropOverlay(true);
                      updateSettings({
                        crop: { ...editorState.settings.crop, y: Number(e.target.value) },
                      });
                    }}
                    className="w-full accent-sky-400 cursor-pointer"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-slate-400">Crop Width</span>
                    <span className="font-mono text-sky-300">{editorState.settings.crop.width}%</span>
                  </div>
                  <input
                    type="range"
                    min={15}
                    max={100}
                    value={editorState.settings.crop.width}
                    onChange={(e) => {
                      setShowCropOverlay(true);
                      updateSettings({
                        crop: { ...editorState.settings.crop, width: Number(e.target.value) },
                      });
                    }}
                    className="w-full accent-sky-400 cursor-pointer"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-slate-400">Crop Height</span>
                    <span className="font-mono text-sky-300">{editorState.settings.crop.height}%</span>
                  </div>
                  <input
                    type="range"
                    min={15}
                    max={100}
                    value={editorState.settings.crop.height}
                    onChange={(e) => {
                      setShowCropOverlay(true);
                      updateSettings({
                        crop: { ...editorState.settings.crop, height: Number(e.target.value) },
                      });
                    }}
                    className="w-full accent-sky-400 cursor-pointer"
                  />
                </div>
              </div>
            </div>

            {/* FOOTER WORKFLOW ACTIONS: SAVE / PUBLISH / CANCEL */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[#1E3158]">
              <div className="text-[11px] text-slate-400 flex items-center gap-2">
                <Layers className="h-3.5 w-3.5 text-amber-400" />
                {hasUnsavedChanges ? (
                  <span className="text-amber-300 font-semibold">
                    Unsaved local edits — Save Draft or Publish Live
                  </span>
                ) : savedDraftSlot ? (
                  <span className="text-amber-200">
                    Unpublished draft saved · Ready to Publish Live
                  </span>
                ) : livePublishedSlot ? (
                  <span className="text-emerald-300">Published live and synced across platform</span>
                ) : (
                  <span>Using default platform artwork</span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busyAction !== null || (!hasUnsavedChanges && !savedDraftSlot)}
                  onClick={() => void handleCancelChanges()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#24385E] bg-[#081125] hover:border-slate-400 disabled:opacity-45 px-3.5 py-2 text-xs font-semibold text-slate-200 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleSaveDraft()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/50 bg-amber-500/15 hover:bg-amber-500/25 disabled:opacity-45 px-3.5 py-2 text-xs font-bold text-amber-200 cursor-pointer"
                >
                  <Save className="h-3.5 w-3.5" />
                  {busyAction === 'saving_draft' ? 'Saving...' : 'Save Draft'}
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handlePublishLive()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-emerald-400 to-teal-300 hover:from-emerald-300 hover:to-teal-200 disabled:opacity-45 px-4 py-2 text-xs font-extrabold text-[#060D1F] shadow cursor-pointer"
                >
                  <Send className="h-3.5 w-3.5" />
                  {busyAction === 'publishing' ? 'Publishing...' : 'Publish Live'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
