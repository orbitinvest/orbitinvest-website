import React from 'react';
import { ArrowRight, CheckCircle2, Megaphone } from 'lucide-react';
import { CmsSectionItem } from '../lib/cmsRegistry';
import { useCms } from '../lib/cmsContext';
import { CmsBackgroundLayer } from './BrandMarks';

const BANNER_TONES = {
  amber: {
    wrap: 'border-amber-400/40 bg-amber-500/12 text-amber-100',
    badge: 'bg-amber-400 text-[#060D1F]',
    cta: 'bg-amber-400 hover:bg-amber-300 text-[#060D1F]',
  },
  emerald: {
    wrap: 'border-emerald-400/40 bg-emerald-500/12 text-emerald-100',
    badge: 'bg-emerald-400 text-[#060D1F]',
    cta: 'bg-emerald-400 hover:bg-emerald-300 text-[#060D1F]',
  },
  sky: {
    wrap: 'border-sky-400/40 bg-sky-500/12 text-sky-100',
    badge: 'bg-sky-400 text-[#060D1F]',
    cta: 'bg-sky-400 hover:bg-sky-300 text-[#060D1F]',
  },
  rose: {
    wrap: 'border-rose-400/40 bg-rose-500/12 text-rose-100',
    badge: 'bg-rose-400 text-[#060D1F]',
    cta: 'bg-rose-400 hover:bg-rose-300 text-[#060D1F]',
  },
} as const;

const SECTION_TONES = {
  navy: 'border-[#1E3158] bg-[#0B152C]',
  gold: 'border-amber-400/40 bg-gradient-to-br from-[#0F1B36] via-[#0B152C] to-amber-950/25',
  emerald: 'border-emerald-500/35 bg-gradient-to-br from-[#0B1B2E] via-[#0B152C] to-emerald-950/25',
  slate: 'border-slate-700/80 bg-[#081124]',
} as const;

export function CmsAnnouncementBanner({
  surface,
  compact = false,
}: {
  surface: 'visitor' | 'customer' | 'admin';
  compact?: boolean;
}) {
  const { getBanner, isBlockVisible } = useCms();
  if (!isBlockVisible('feature.announcement_banners', true)) {
    return null;
  }
  const banner = getBanner(surface);
  if (!banner.enabled || (!banner.headline.trim() && !banner.message.trim())) {
    return null;
  }

  const tone = BANNER_TONES[banner.tone] || BANNER_TONES.amber;

  const bgSlotKey =
    surface === 'visitor'
      ? 'bg_promo_banner_visitor'
      : surface === 'customer'
      ? 'bg_promo_banner_customer'
      : null;

  return (
    <div
      role="region"
      aria-label={`${surface} platform announcement`}
      className={`relative overflow-hidden border-b ${tone.wrap} ${compact ? 'rounded-xl border px-4 py-3' : 'px-4 sm:px-6 lg:px-8 py-3'}`}
    >
      {bgSlotKey && <CmsBackgroundLayer slotKey={bgSlotKey} />}
      <div
        className={`relative z-10 ${
          compact ? '' : 'max-w-7xl mx-auto'
        } flex flex-wrap items-center justify-between gap-3 text-xs`}
      >
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          {banner.badge.trim() && (
            <span
              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider shrink-0 ${tone.badge}`}
            >
              <Megaphone className="h-3 w-3" />
              {banner.badge}
            </span>
          )}
          {banner.headline.trim() && (
            <strong className="font-semibold text-white">{banner.headline}</strong>
          )}
          {banner.message.trim() && (
            <span className="text-slate-200/90 leading-relaxed">{banner.message}</span>
          )}
        </div>
        {banner.ctaLabel.trim() && banner.ctaUrl.trim() && (
          <a
            href={banner.ctaUrl}
            target={banner.ctaUrl.startsWith('http') ? '_blank' : undefined}
            rel={banner.ctaUrl.startsWith('http') ? 'noopener noreferrer' : undefined}
            className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-[11px] font-bold shrink-0 transition ${tone.cta}`}
          >
            {banner.ctaLabel}
            <ArrowRight className="h-3 w-3" />
          </a>
        )}
      </div>
    </div>
  );
}

export function CmsCustomSectionBlock({
  section,
  embedded = false,
}: {
  section: CmsSectionItem;
  embedded?: boolean;
}) {
  const { applyRenames } = useCms();
  if (!section.visible) return null;

  const toneCls = SECTION_TONES[section.styleTone || 'navy'] || SECTION_TONES.navy;
  const paragraphs = applyRenames(section.body || '')
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  const hasAnyContent =
    section.eyebrow.trim().length > 0 ||
    section.headline.trim().length > 0 ||
    section.subtitle.trim().length > 0 ||
    paragraphs.length > 0 ||
    Boolean(section.bullets && section.bullets.some((b) => b.trim().length > 0)) ||
    Boolean(section.ctaLabel?.trim() && section.ctaTarget?.trim());

  if (!hasAnyContent) return null;

  const inner = (
    <div className={`rounded-2xl border ${toneCls} p-6 sm:p-8 space-y-4 shadow-lg`}>
      {section.eyebrow.trim() && (
        <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-amber-400">
          {applyRenames(section.eyebrow)}
        </div>
      )}
      {section.headline.trim() && (
        <h2 className="font-display text-2xl sm:text-3xl font-bold text-white leading-tight">
          {applyRenames(section.headline)}
        </h2>
      )}
      {section.subtitle.trim() && (
        <p className="text-sm sm:text-base text-slate-300 max-w-3xl leading-relaxed">
          {applyRenames(section.subtitle)}
        </p>
      )}
      {paragraphs.length > 0 && (
        <div className="space-y-3 text-sm text-slate-300 leading-relaxed max-w-4xl">
          {paragraphs.map((p, idx) => (
            <p key={idx} className="whitespace-pre-line">
              {p}
            </p>
          ))}
        </div>
      )}
      {section.bullets && section.bullets.length > 0 && (
        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 text-xs text-slate-200">
          {section.bullets.map((b, idx) => (
            <li
              key={idx}
              className="flex items-start gap-2 rounded-lg border border-[#1E3158] bg-[#060D1F]/70 p-3"
            >
              <CheckCircle2 className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
              <span>{applyRenames(b)}</span>
            </li>
          ))}
        </ul>
      )}
      {section.ctaLabel?.trim() && section.ctaTarget?.trim() && (
        <div className="pt-2">
          <a
            href={section.ctaTarget}
            target={section.ctaTarget.startsWith('http') ? '_blank' : undefined}
            rel={section.ctaTarget.startsWith('http') ? 'noopener noreferrer' : undefined}
            className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 px-5 py-2.5 text-xs font-bold text-[#060D1F] transition"
          >
            {applyRenames(section.ctaLabel)}
            <ArrowRight className="h-3.5 w-3.5" />
          </a>
        </div>
      )}
    </div>
  );

  if (embedded) {
    return (
      <section id={section.id} data-cms-custom-section={section.id}>
        {inner}
      </section>
    );
  }

  return (
    <section
      id={section.id}
      data-cms-custom-section={section.id}
      className="py-12 border-t border-[#162647]"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">{inner}</div>
    </section>
  );
}
