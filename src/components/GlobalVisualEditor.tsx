import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Globe2,
  LayoutDashboard,
  MousePointer2,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { SiteContentRecord } from '../types';
import { useCms } from '../lib/cmsContext';
import { CMS_FIELD_MAP } from '../lib/cmsRegistry';
import {
  superAdminDeleteSiteContent,
  superAdminToggleSiteFeature,
  superAdminUpsertSiteContent,
} from '../lib/firestoreAdmin';

export function getSiteText(
  siteContent: Record<string, SiteContentRecord>,
  key: string,
  fallback: string
): string {
  const item = siteContent[key];
  if (item && item.isPublished && typeof item.content === 'string') {
    return item.content.trim() === '' ? '' : item.content;
  }
  return fallback;
}

interface EditTarget {
  contentKey: string;
  section: string;
  label: string;
  currentText: string;
  element?: Element | null;
}

export function GlobalVisualEditor({
  adminUid,
  activeView,
  onNavigateView,
  onSaved,
  onClose,
}: {
  adminUid: string;
  activeView?: 'home' | 'customer' | 'admin';
  onNavigateView?: (view: 'home' | 'customer' | 'admin') => void;
  onSaved: () => Promise<void>;
  onClose: () => void;
}) {
  const { siteContent, isPreviewMode, setPreviewMode, setPreviewOverride } = useCms();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(
    'Click any headline, subtitle, paragraph, button, or menu label to edit live. Shift-click a section to hide or restore it.'
  );
  const [editTarget, setEditTarget] = useState<EditTarget | null>(null);
  const [draftText, setDraftText] = useState('');
  const [modalError, setModalError] = useState('');
  const [hoverInfo, setHoverInfo] = useState<{ key: string; rect: DOMRect } | null>(null);

  const deriveKeyFromElement = (el: Element): { key: string; section: string; label: string } => {
    const explicitKey = el.getAttribute('data-cms-key');
    if (explicitKey) {
      const def = CMS_FIELD_MAP[explicitKey];
      return {
        key: explicitKey,
        section: def?.surface || explicitKey.split('.')[0] || 'visitor',
        label: def?.label || explicitKey,
      };
    }
    const sectionEl = el.closest('section[id]');
    const secId = sectionEl?.getAttribute('id') || activeView || 'visitor';
    const snippet = (el.textContent || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .slice(0, 32);
    const derived = `${secId}.${el.tagName.toLowerCase()}.${snippet || 'copy'}`;
    return {
      key: derived,
      section: secId,
      label: derived,
    };
  };

  const handleMouseOver = useCallback(
    (event: MouseEvent) => {
      if (editTarget) return;
      const target = event.target;
      if (!(target instanceof Element) || target.closest('[data-global-editor-ui]')) {
        setHoverInfo(null);
        return;
      }
      const candidate =
        (target.closest('[data-cms-key]') as HTMLElement | null) ||
        (target.closest('h1,h2,h3,h4,p,a,button,li') as HTMLElement | null);
      if (!candidate || (candidate.children.length > 1 && !candidate.hasAttribute('data-cms-key'))) {
        setHoverInfo(null);
        return;
      }
      const { key } = deriveKeyFromElement(candidate);
      setHoverInfo({ key, rect: candidate.getBoundingClientRect() });
    },
    [editTarget, activeView]
  );

  const handleDocumentClick = useCallback(
    (event: MouseEvent) => {
      if (editTarget) return;
      const target = event.target;
      if (!(target instanceof Element) || target.closest('[data-global-editor-ui]')) {
        return;
      }

      if (event.shiftKey) {
        const sectionEl = target.closest('section[id]') as HTMLElement | null;
        if (!sectionEl) return;
        event.preventDefault();
        event.stopPropagation();
        const featureKey = `section_${sectionEl.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
        const currentlyHidden = sectionEl.style.display === 'none';
        setBusy(true);
        void superAdminToggleSiteFeature({
          adminUid,
          featureKey,
          title: `Section: ${sectionEl.id}`,
          description: 'Visual editor section visibility override',
          enabled: currentlyHidden,
        })
          .then(async () => {
            sectionEl.style.display = currentlyHidden ? '' : 'none';
            setNotice(
              currentlyHidden
                ? `Restored section "${sectionEl.id}".`
                : `Hidden section "${sectionEl.id}".`
            );
            await onSaved();
          })
          .catch((err) => {
            setNotice(err instanceof Error ? err.message : 'Unable to toggle section.');
          })
          .finally(() => setBusy(false));
        return;
      }

      const textCandidate =
        (target.closest('[data-cms-key]') as HTMLElement | null) ||
        (target.closest('h1,h2,h3,h4,p,span,a,button,li') as HTMLElement | null);
      if (!textCandidate) return;
      if (!textCandidate.hasAttribute('data-cms-key') && textCandidate.children.length > 1) return;
      const current = (textCandidate.textContent || '').trim();
      if (!current) return;

      event.preventDefault();
      event.stopPropagation();
      const { key, section, label } = deriveKeyFromElement(textCandidate);
      setEditTarget({
        contentKey: key,
        section,
        label,
        currentText: current,
        element: textCandidate,
      });
      setDraftText(current);
      setHoverInfo(null);
    },
    [adminUid, editTarget, onSaved, activeView]
  );

  useEffect(() => {
    document.addEventListener('click', handleDocumentClick, true);
    document.addEventListener('mouseover', handleMouseOver, true);
    return () => {
      document.removeEventListener('click', handleDocumentClick, true);
      document.removeEventListener('mouseover', handleMouseOver, true);
    };
  }, [handleDocumentClick, handleMouseOver]);

  const commitEdit = async (publishLive: boolean, overrideValue?: string) => {
    if (!editTarget) return;
    const textToSave = overrideValue !== undefined ? overrideValue : draftText;
    setBusy(true);
    setModalError('');
    try {
      const existing = siteContent[editTarget.contentKey];
      await superAdminUpsertSiteContent({
        adminUid,
        contentId: existing?.id,
        section: editTarget.section,
        contentKey: editTarget.contentKey,
        label: editTarget.label,
        content: textToSave,
        contentType: 'text',
        isPublished: publishLive,
        reason:
          textToSave.trim() === ''
            ? 'Super Admin visual editor content removal'
            : publishLive
              ? 'Super Admin visual editor live publish'
              : 'Super Admin visual editor draft save',
      });
      if (!publishLive) {
        setPreviewOverride(editTarget.contentKey, textToSave);
        setPreviewMode(true);
      }
      setNotice(
        textToSave.trim() === ''
          ? `Deleted "${editTarget.contentKey}" from live display.`
          : publishLive
            ? `Published "${editTarget.contentKey}" live across ORBITINVEST.`
            : `Saved draft for "${editTarget.contentKey}" (visible in Draft Preview Mode only).`
      );
      setEditTarget(null);
      await onSaved();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save content.';
      setModalError(msg);
      setNotice(msg);
    } finally {
      setBusy(false);
    }
  };

  const deleteOverrideRecord = async () => {
    if (!editTarget) return;
    const existing = siteContent[editTarget.contentKey];
    if (!existing) return;
    setBusy(true);
    setModalError('');
    try {
      await superAdminDeleteSiteContent(existing.id);
      setNotice(`Restored "${editTarget.contentKey}" by deleting custom Firestore override.`);
      setEditTarget(null);
      await onSaved();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to delete override.';
      setModalError(msg);
      setNotice(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {hoverInfo && !editTarget && (
        <div
          data-global-editor-ui
          className="pointer-events-none fixed z-[9996] rounded border-2 border-amber-400/90 bg-amber-400/5 transition-all duration-75"
          style={{
            top: Math.max(0, hoverInfo.rect.top - 2),
            left: Math.max(0, hoverInfo.rect.left - 2),
            width: hoverInfo.rect.width + 4,
            height: hoverInfo.rect.height + 4,
          }}
        >
          <span className="absolute -top-5 left-0 rounded bg-amber-400 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#060D1F] shadow">
            {hoverInfo.key}
          </span>
        </div>
      )}

      <div
        data-global-editor-ui
        className="fixed inset-x-0 top-0 z-[9998] border-b border-amber-400/50 bg-[#060D1F]/95 px-4 py-2.5 text-white shadow-xl backdrop-blur"
      >
        <div className="mx-auto flex flex-wrap max-w-7xl items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <MousePointer2 className="h-4 w-4 shrink-0 text-amber-400" />
            <div className="min-w-0">
              <div className="text-xs font-bold text-amber-300 tracking-wide flex items-center gap-2">
                <span>GLOBAL VISUAL CMS EDITOR (SUPER ADMIN)</span>
                {isPreviewMode && (
                  <span className="rounded bg-sky-500/20 border border-sky-400/40 px-1.5 py-0.5 text-[10px] text-sky-200">
                    DRAFT PREVIEW ON
                  </span>
                )}
              </div>
              <div className="truncate text-[11px] text-slate-300 max-w-xl">
                {busy ? 'Saving changes to Firestore…' : notice}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onNavigateView && (
              <div className="inline-flex rounded-lg border border-[#24385E] bg-[#0B152C] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => onNavigateView('home')}
                  className={`inline-flex items-center gap-1 rounded px-2.5 py-1 font-semibold cursor-pointer ${
                    activeView === 'home' ? 'bg-amber-400 text-[#060D1F]' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <Globe2 className="h-3 w-3" /> Visitor Site
                </button>
                <button
                  type="button"
                  onClick={() => onNavigateView('customer')}
                  className={`inline-flex items-center gap-1 rounded px-2.5 py-1 font-semibold cursor-pointer ${
                    activeView === 'customer' ? 'bg-amber-400 text-[#060D1F]' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <LayoutDashboard className="h-3 w-3" /> Customer
                </button>
                <button
                  type="button"
                  onClick={() => onNavigateView('admin')}
                  className={`inline-flex items-center gap-1 rounded px-2.5 py-1 font-semibold cursor-pointer ${
                    activeView === 'admin' ? 'bg-amber-400 text-[#060D1F]' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <ShieldCheck className="h-3 w-3" /> Super Admin
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => setPreviewMode(!isPreviewMode)}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer ${
                isPreviewMode
                  ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                  : 'border-[#24385E] bg-[#0B152C] text-slate-300 hover:text-white'
              }`}
            >
              {isPreviewMode ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
              {isPreviewMode ? 'Previewing Drafts' : 'Live View'}
            </button>

            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1 rounded-lg border border-amber-400/40 bg-[#0B152C] px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-[#102042] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
              Exit Editor
            </button>
          </div>
        </div>
      </div>

      {editTarget && (
        <div
          data-global-editor-ui
          className="fixed inset-0 z-[9999] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-lg rounded-2xl border border-amber-500/40 bg-[#0B152C] p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#1E3158] pb-3">
              <div>
                <span className="text-[10px] font-mono uppercase tracking-wider text-amber-400">
                  Global Visual CMS Editor
                </span>
                <h3 className="font-display text-base font-bold text-white">
                  {editTarget.label}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="text-xs space-y-1.5">
              <label className="block text-slate-400">Content Key (Firestore)</label>
              <input
                type="text"
                value={editTarget.contentKey}
                onChange={(e) =>
                  setEditTarget((prev) => (prev ? { ...prev, contentKey: e.target.value } : null))
                }
                className="w-full px-3 py-2 rounded-lg border border-[#24385E] bg-[#060D1F] font-mono text-amber-300"
              />
            </div>

            <div className="text-xs space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-slate-400">
                  Custom Wording (Clear completely to remove from platform with zero trace)
                </label>
                <button
                  type="button"
                  onClick={() => setDraftText('')}
                  className="text-[11px] font-semibold text-rose-300 hover:text-rose-200 cursor-pointer"
                >
                  Clear Text Completely
                </button>
              </div>
              <textarea
                rows={4}
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                placeholder="Leave blank and publish to completely remove this element with zero empty space or trace."
                className="w-full px-3 py-2 rounded-lg border border-[#24385E] bg-[#060D1F] text-sm text-white focus:outline-none focus:ring-2 focus:ring-amber-400"
              />
            </div>

            {modalError && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
                {modalError}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void commitEdit(true, '')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-rose-500/40 bg-rose-500/15 text-rose-200 text-xs font-bold hover:bg-rose-500/25 cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete Live
                </button>
                {siteContent[editTarget.contentKey] && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void deleteOverrideRecord()}
                    className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-[#24385E] text-slate-300 hover:text-white text-xs cursor-pointer disabled:opacity-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Restore Default
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => { setEditTarget(null); setModalError(''); }}
                  className="px-3.5 py-2 rounded-lg border border-[#24385E] text-xs font-semibold text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void commitEdit(false)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-sky-400/40 bg-sky-500/15 text-sky-200 text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  Save Draft
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void commitEdit(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-gradient-to-r from-amber-500 to-yellow-400 text-[#060D1F] text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {draftText.trim() === '' ? 'Delete & Publish Live' : 'Save & Publish Live'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
