import React from 'react';
import { TrustStatus, TrustTier } from '../types';

export function formatTrustTierLabel(tier: TrustTier): string {
  switch (tier) {
    case 'BRONZE':
      return 'Bronze · Standard Member';
    case 'SILVER':
      return 'Silver · Premium Member';
    case 'GOLD':
      return 'Gold · Elite Member';
    default:
      return 'Unqualified · Entry';
  }
}

export function formatTrustTierShort(tier: TrustTier): string {
  switch (tier) {
    case 'BRONZE':
      return 'BRONZE';
    case 'SILVER':
      return 'SILVER';
    case 'GOLD':
      return 'GOLD';
    default:
      return 'STANDARD';
  }
}

export function formatTrustStatusLabel(status: TrustStatus): string {
  switch (status) {
    case 'active':
      return 'Active · Verified';
    case 'manual_override':
      return 'Active · Admin Grant';
    case 'grace_period':
      return 'Grace Period Active';
    case 'expired':
      return 'Expired';
    case 'suspended':
      return 'Suspended';
    default:
      return 'Not Qualified';
  }
}

export function getTrustStatusTone(status: TrustStatus): string {
  switch (status) {
    case 'active':
    case 'manual_override':
      return 'text-emerald-300';
    case 'grace_period':
      return 'text-amber-300';
    case 'suspended':
    case 'expired':
      return 'text-red-300';
    default:
      return 'text-slate-400';
  }
}

export function getTierAccentClasses(tier: TrustTier) {
  switch (tier) {
    case 'GOLD':
      return {
        border: 'border-amber-400/50',
        title: 'text-amber-300',
        bar: 'bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-300',
        surface: 'bg-[#0C1732]',
      };
    case 'SILVER':
      return {
        border: 'border-slate-300/45',
        title: 'text-slate-100',
        bar: 'bg-gradient-to-r from-slate-400 via-slate-200 to-slate-300',
        surface: 'bg-[#0B152C]',
      };
    case 'BRONZE':
      return {
        border: 'border-orange-400/45',
        title: 'text-orange-300',
        bar: 'bg-gradient-to-r from-orange-600 via-amber-500 to-orange-400',
        surface: 'bg-[#0B152C]',
      };
    default:
      return {
        border: 'border-[#1E3158]',
        title: 'text-slate-300',
        bar: 'bg-gradient-to-r from-sky-500 to-amber-400',
        surface: 'bg-[#0B152C]',
      };
  }
}

export function TrustTierEmblem({
  tier,
  size = 44,
}: {
  tier: TrustTier;
  size?: number;
}) {
  const palette =
    tier === 'GOLD'
      ? { c1: '#FDE68A', c2: '#F59E0B', c3: '#B45309', ring: '#FBBF24' }
      : tier === 'SILVER'
      ? { c1: '#F8FAFC', c2: '#CBD5E1', c3: '#64748B', ring: '#E2E8F0' }
      : tier === 'BRONZE'
      ? { c1: '#FDBA74', c2: '#EA580C', c3: '#9A3412', ring: '#FB923C' }
      : { c1: '#475569', c2: '#334155', c3: '#1E293B', ring: '#475569' };

  const gradId = `tp-grad-${tier.toLowerCase()}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      className="shrink-0"
      aria-label={`${formatTrustTierShort(tier)} Trust Premium Emblem`}
    >
      <defs>
        <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={palette.c1} />
          <stop offset="52%" stopColor={palette.c2} />
          <stop offset="100%" stopColor={palette.c3} />
        </linearGradient>
      </defs>
      <polygon
        points="24,3 42,13.5 42,34.5 24,45 6,34.5 6,13.5"
        fill="#060D1F"
        stroke={`url(#${gradId})`}
        strokeWidth="2.2"
      />
      <polygon
        points="24,8 37.5,16 37.5,32 24,40 10.5,32 10.5,16"
        fill="none"
        stroke={palette.ring}
        strokeOpacity="0.35"
        strokeWidth="1"
      />
      {tier === 'GOLD' && (
        <path
          d="M15 29 L18 19 L24 23.5 L30 19 L33 29 Z M16 31.5 H32"
          fill={`url(#${gradId})`}
          stroke={`url(#${gradId})`}
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
      )}
      {tier === 'SILVER' && (
        <path
          d="M24 14 L31.5 24 L24 34 L16.5 24 Z"
          fill={`url(#${gradId})`}
        />
      )}
      {tier === 'BRONZE' && (
        <path
          d="M24 14.5 L30.5 18.5 V25.5 C30.5 29.5 24 33.5 24 33.5 C24 33.5 17.5 29.5 17.5 25.5 V18.5 Z"
          fill={`url(#${gradId})`}
        />
      )}
      {tier === 'NONE' && (
        <circle cx="24" cy="24" r="6" fill="none" stroke="#64748B" strokeWidth="2" />
      )}
    </svg>
  );
}
