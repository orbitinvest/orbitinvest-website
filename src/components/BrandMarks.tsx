import React, { useEffect, useState } from 'react';
import {
  Rocket,
  Repeat,
  TrendingUp,
  Anchor,
  Zap,
  Target,
  Percent,
  Scale,
  PieChart,
  User,
} from 'lucide-react';
import { useCms } from '../lib/cmsContext';
import { isSafeMediaUrl, OFFICIAL_ORBITINVEST_LOGO_SRC } from '../lib/mediaRegistry';

export type OrbitLogoSize = 'sm' | 'md' | 'lg' | 'xl';

const LOGO_SIZE_CLASSES: Record<OrbitLogoSize, string> = {
  sm: 'h-9',
  md: 'h-10 sm:h-11',
  lg: 'h-14 sm:h-16',
  xl: 'h-24 sm:h-28',
};

export function OrbitInvestWordmark({
  slotKey = 'logo_main',
  companyName = 'ORBITINVEST',
  subtitle = 'Invest · Grow · Prosper',
  showSubtitle = false,
  size = 'md',
}: {
  /** @deprecated Legacy publicLogos override is intentionally ignored so the central official ORBITINVEST logo asset is always used. */
  logoFilename?: string | null;
  slotKey?: string;
  companyName?: string;
  subtitle?: string;
  showSubtitle?: boolean;
  size?: OrbitLogoSize;
}) {
  const cms = useCms();
  const slot = cms.getMediaSlot(slotKey);
  const resolvedSrc = slot.enabled ? slot.src || OFFICIAL_ORBITINVEST_LOGO_SRC : null;
  const [imgErr, setImgErr] = useState(false);

  useEffect(() => {
    setImgErr(false);
  }, [resolvedSrc]);

  const isRenderableUrl = Boolean(resolvedSrc && isSafeMediaUrl(resolvedSrc));
  const isOfficialAsset = resolvedSrc === OFFICIAL_ORBITINVEST_LOGO_SRC;
  const heightCls = LOGO_SIZE_CLASSES[size] || LOGO_SIZE_CLASSES.md;

  if (slot.enabled && isRenderableUrl && resolvedSrc && !imgErr) {
    return (
      <div
        className="inline-flex items-center select-none shrink-0"
        data-media-slot={slotKey}
        data-no-translate="true"
      >
        <img
          src={resolvedSrc}
          alt={slot.altText || `${companyName} — ${subtitle}`}
          width={1536}
          height={1024}
          decoding="async"
          onError={() => setImgErr(true)}
          style={isOfficialAsset ? { objectFit: 'contain' } : slot.imageStyle}
          className={`${heightCls} w-auto max-w-full block object-contain shrink-0`}
        />
        <span className="sr-only">{companyName}</span>
      </div>
    );
  }

  return (
    <div className="inline-flex items-center gap-2.5 select-none" data-media-slot={slotKey}>
      <div className="leading-tight text-start">
        <span className="font-display text-sm sm:text-base font-extrabold tracking-wide text-white block">
          {companyName}
        </span>
        {showSubtitle && (
          <span className="text-[10px] font-medium text-amber-400 tracking-wide block">
            {subtitle}
          </span>
        )}
      </div>
    </div>
  );
}

export function TeslaLogo({ className = 'h-8' }: { className?: string }) {
  return (
    <div className={`inline-flex items-center gap-2.5 ${className}`}>
      <div className="h-full aspect-square rounded-lg bg-gradient-to-br from-red-600/20 to-red-950/50 border border-red-500/40 flex items-center justify-center p-1.5">
        <svg viewBox="0 0 24 24" className="w-full h-full" aria-hidden="true">
          <path
            d="M4 5.2c4.8-1.4 11.2-1.4 16 0l-.9 1.9c-2.1-.6-4.5-.9-7.1-.9s-5 .3-7.1.9L4 5.2zm8 3.2c2.2 0 4.3.3 5.8.8l-.8 1.7c-1.4-.3-2.9-.5-4.3-.5L12 20.8l-.7-10.4c-1.4 0-2.9.2-4.3.5l-.8-1.7c1.5-.5 3.6-.8 5.8-.8z"
            fill="#EF4444"
          />
        </svg>
      </div>
      <div className="leading-tight">
        <span className="font-display text-sm font-bold text-white tracking-wide block">
          TESLA
        </span>
        <span className="font-mono text-[10px] text-emerald-300 block">NASDAQ: TSLA</span>
      </div>
    </div>
  );
}

export function SpaceXLogo({ className = 'h-8' }: { className?: string }) {
  return (
    <div className={`inline-flex items-center gap-2.5 ${className}`}>
      <div className="h-full aspect-square rounded-lg bg-gradient-to-br from-sky-500/20 to-slate-900 border border-sky-400/40 flex items-center justify-center p-1.5">
        <Rocket className="w-full h-full text-sky-300" />
      </div>
      <div className="leading-tight">
        <span className="font-display text-sm font-bold text-white tracking-wider block">
          SPACEX
        </span>
        <span className="font-mono text-[10px] text-amber-300 block">NASDAQ: SPCX</span>
      </div>
    </div>
  );
}

export function StrategyVisualMark({ code }: { code: string }) {
  const iconMap: Record<string, React.ComponentType<{ className?: string }>> = {
    STRAT_RECURRING: Repeat,
    STRAT_DCA: TrendingUp,
    STRAT_BUY_HOLD: Anchor,
    STRAT_LUMP_SUM: Zap,
    STRAT_MILESTONE: Target,
    STRAT_PERCENTAGE: Percent,
    STRAT_REBALANCING: Scale,
    STRAT_DIVERSIFICATION: PieChart,
  };
  const Icon = iconMap[code] || TrendingUp;
  return (
    <div className="inline-flex items-center gap-2">
      <div className="h-8 w-8 rounded-lg bg-amber-500/15 border border-amber-400/35 flex items-center justify-center text-amber-300 shrink-0">
        <Icon className="h-4 w-4" />
      </div>
      <span className="font-mono text-[11px] font-semibold text-amber-300">{code}</span>
    </div>
  );
}

export function SafeAssetImage({
  src,
  alt,
  fallbackType,
  className = '',
  slotKey,
}: {
  src: string;
  alt: string;
  fallbackType: 'hero' | 'tesla' | 'spacex' | 'about' | 'avatar';
  className?: string;
  slotKey?: string;
}) {
  const cms = useCms();
  const slot = slotKey ? cms.getMediaSlot(slotKey, src) : null;
  const effectiveSrc = slot ? slot.src : src;
  const effectiveAlt = slot?.altText || alt;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [effectiveSrc]);

  if (slot && !slot.enabled) {
    return null;
  }

  if (effectiveSrc && !failed) {
    if (slot) {
      return (
        <div
          className={`relative overflow-hidden ${className}`}
          data-media-slot={slotKey}
        >
          <img
            src={effectiveSrc}
            alt={effectiveAlt}
            onError={() => setFailed(true)}
            style={slot.imageStyle}
            className="w-full h-full block"
          />
          {fallbackType !== 'avatar' && slot.settings.overlayOpacity > 0 && (
            <div
              className="absolute inset-0 pointer-events-none"
              style={slot.overlayStyle}
            />
          )}
        </div>
      );
    }

    return (
      <img
        src={effectiveSrc}
        alt={effectiveAlt}
        onError={() => setFailed(true)}
        className={className}
      />
    );
  }

  if (fallbackType === 'avatar') {
    return (
      <div className={`${className} bg-[#101E3A] flex items-center justify-center text-amber-300`}>
        <User className="h-5 w-5" />
      </div>
    );
  }

  return (
    <div
      className={`${className} bg-gradient-to-br from-[#0E1E3F] via-[#09142B] to-[#060D1F] flex items-center justify-center p-6`}
    >
      {fallbackType === 'tesla' ? (
        <TeslaLogo className="h-12" />
      ) : fallbackType === 'spacex' ? (
        <SpaceXLogo className="h-12" />
      ) : (
        <div className="text-center space-y-2">
          <div className="mx-auto h-12 w-12 rounded-xl bg-amber-500/15 border border-amber-400/40 flex items-center justify-center">
            <Rocket className="h-6 w-6 text-amber-400" />
          </div>
          <p className="font-display text-xs font-semibold text-slate-300 tracking-wider uppercase">
            ORBITINVEST
          </p>
        </div>
      )}
    </div>
  );
}

/**
 * Full-bleed background image + dark readability overlay managed by Super Admin Media & Branding Manager.
 * Renders nothing when disabled or when no custom background photo is published.
 */
export function CmsBackgroundLayer({
  slotKey,
  className = '',
}: {
  slotKey: string;
  className?: string;
}) {
  const cms = useCms();
  const slot = cms.getMediaSlot(slotKey);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [slot.src]);

  if (!slot.enabled || !slot.src || failed) {
    return null;
  }

  return (
    <div
      className={`absolute inset-0 overflow-hidden pointer-events-none ${className}`}
      aria-hidden="true"
      data-media-slot={slotKey}
    >
      <img
        src={slot.src}
        alt=""
        onError={() => setFailed(true)}
        style={slot.imageStyle}
        className="w-full h-full block"
      />
      <div className="absolute inset-0" style={slot.overlayStyle} />
    </div>
  );
}

/**
 * Optional promotional/section banner image controlled independently via Media & Branding Manager.
 * Only renders when Super Admin has uploaded a custom banner and kept the slot enabled.
 */
export function CmsOptionalBanner({
  slotKey,
  className = '',
}: {
  slotKey: string;
  className?: string;
}) {
  const cms = useCms();
  const slot = cms.getMediaSlot(slotKey);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [slot.src]);

  if (!slot.enabled || !slot.src || failed) {
    return null;
  }

  const heightCls =
    slot.settings.heightPreset === 'compact'
      ? 'h-28 sm:h-36'
      : slot.settings.heightPreset === 'tall'
      ? 'h-56 sm:h-72'
      : slot.settings.heightPreset === 'auto'
      ? 'h-44 sm:h-52'
      : 'h-40 sm:h-52';

  return (
    <div
      className={`relative overflow-hidden border border-[#1E3158] bg-[#0B152C] ${slot.radiusClass} ${heightCls} ${className}`}
      data-media-slot={slotKey}
    >
      <img
        src={slot.src}
        alt={slot.altText}
        onError={() => setFailed(true)}
        style={slot.imageStyle}
        className="w-full h-full block"
      />
      {slot.settings.overlayOpacity > 0 && (
        <div className="absolute inset-0 pointer-events-none" style={slot.overlayStyle} />
      )}
    </div>
  );
}
