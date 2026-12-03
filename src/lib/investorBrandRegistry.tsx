import React, { useEffect, useState } from 'react';
import elonPortrait from '../assets/images/investor_elon_musk_1796121956048.jpg';
import gwynnePortrait from '../assets/images/investor_gwynne_shotwell_1796121956294.jpg';
import robynPortrait from '../assets/images/investor_robyn_denholm_1796121957175.jpg';
import kimbalPortrait from '../assets/images/investor_kimbal_musk_1796121957954.jpg';
import { isSafeMediaUrl } from './mediaRegistry';

export interface InvestorProfileMeta {
  key: string;
  canonicalName: string;
  shortName: string;
  ownershipClass: 'direct_insider' | 'institutional_fund';
  roleOrSector: string;
  headquarters: string;
  biography: string;
  portraitSrc?: string;
  portraitZoom?: boolean;
  brandAccent: string;
}

export const INVESTOR_PROFILE_CATALOG: Record<string, InvestorProfileMeta> = {
  elon_musk: {
    key: 'elon_musk',
    canonicalName: 'Elon Musk',
    shortName: 'Elon Musk',
    ownershipClass: 'direct_insider',
    roleOrSector: 'Founder, CEO & Chief Technologist',
    headquarters: 'Austin & Starbase, TX',
    biography:
      'Founder, Chief Executive Officer, and Chief Engineer of SpaceX (NASDAQ: SPCX), and CEO & Product Architect of Tesla, Inc. (NASDAQ: TSLA). Retains direct beneficial common stock and super-voting control across both public companies per SEC Form 4, Schedule 13D/G, and S-1/DEF 14A disclosures.',
    portraitSrc: elonPortrait,
    brandAccent: '#E5B94C',
  },
  gwynne_shotwell: {
    key: 'gwynne_shotwell',
    canonicalName: 'Gwynne Shotwell',
    shortName: 'Gwynne Shotwell',
    ownershipClass: 'direct_insider',
    roleOrSector: 'President & Chief Operating Officer, SpaceX',
    headquarters: 'Hawthorne & Starbase, TX',
    biography:
      'President and Chief Operating Officer of SpaceX, overseeing commercial launch operations, Starlink global broadband deployment, Starship commercialization, and institutional customer relations through SpaceX’s June 12, 2026 NASDAQ IPO.',
    portraitSrc: gwynnePortrait,
    portraitZoom: true,
    brandAccent: '#94A3B8',
  },
  robyn_denholm: {
    key: 'robyn_denholm',
    canonicalName: 'Robyn M. Denholm',
    shortName: 'Robyn Denholm',
    ownershipClass: 'direct_insider',
    roleOrSector: 'Chair of the Board, Tesla, Inc.',
    headquarters: 'Austin, TX / Sydney, AU',
    biography:
      'Chair of the Board of Directors of Tesla, Inc. and former CFO of Telstra and Juniper Networks. Direct common shareholdings and equity grants are publicly reported via SEC Form 4 and annual DEF 14A proxy statements.',
    portraitSrc: robynPortrait,
    brandAccent: '#94A3B8',
  },
  kimbal_musk: {
    key: 'kimbal_musk',
    canonicalName: 'Kimbal Musk',
    shortName: 'Kimbal Musk',
    ownershipClass: 'direct_insider',
    roleOrSector: 'Board Director, Tesla & SpaceX',
    headquarters: 'Boulder, CO',
    biography:
      'Long-standing member of the Boards of Directors of both Tesla, Inc. and SpaceX. Direct beneficial shareholdings and Rule 10b5-1 trading disclosures are filed with the U.S. SEC on Form 4 and DEF 14A.',
    portraitSrc: kimbalPortrait,
    brandAccent: '#94A3B8',
  },
  blackrock: {
    key: 'blackrock',
    canonicalName: 'BlackRock, Inc.',
    shortName: 'BlackRock',
    ownershipClass: 'institutional_fund',
    roleOrSector: 'Global Institutional Asset Manager',
    headquarters: 'New York, NY',
    biography:
      'World’s largest institutional asset manager overseeing iShares index funds and active institutional mandates. Holds major institutional stakes across Tesla (NASDAQ: TSLA) and post-IPO SpaceX (NASDAQ: SPCX), disclosed quarterly via SEC Form 13F and Schedule 13G.',
    brandAccent: '#F8FAFC',
  },
  vanguard: {
    key: 'vanguard',
    canonicalName: 'The Vanguard Group, Inc.',
    shortName: 'Vanguard',
    ownershipClass: 'institutional_fund',
    roleOrSector: 'Index & Mutual Fund Complex',
    headquarters: 'Malvern, PA',
    biography:
      'Largest institutional holder of Tesla common stock through broad-market index funds (VTI, VOO, QQQM equivalents) and a core institutional anchor in SpaceX following its June 2026 NASDAQ listing.',
    brandAccent: '#DC2626',
  },
  state_street: {
    key: 'state_street',
    canonicalName: 'State Street Corporation',
    shortName: 'State Street',
    ownershipClass: 'institutional_fund',
    roleOrSector: 'SPDR ETFs & Institutional Custody',
    headquarters: 'Boston, MA',
    biography:
      'Global financial institution and sponsor of the SPDR ETF suite (including SPY). Holds substantial passive institutional equity stakes across Tesla and SpaceX disclosed on quarterly SEC Form 13F-HR filings.',
    brandAccent: '#38BDF8',
  },
  fidelity: {
    key: 'fidelity',
    canonicalName: 'Fidelity Management & Research (FMR LLC)',
    shortName: 'Fidelity',
    ownershipClass: 'institutional_fund',
    roleOrSector: 'Active & Institutional Growth Funds',
    headquarters: 'Boston, MA',
    biography:
      'Leading active mutual fund and retirement asset manager. Long-time pre-IPO private investor in SpaceX and major institutional shareholder in both Tesla (TSLA) and SpaceX (SPCX) across flagship Contrafund and Growth strategies.',
    brandAccent: '#10B981',
  },
  alphabet: {
    key: 'alphabet',
    canonicalName: 'Alphabet Inc. (Google)',
    shortName: 'Alphabet',
    ownershipClass: 'institutional_fund',
    roleOrSector: 'Strategic Corporate Shareholder',
    headquarters: 'Mountain View, CA',
    biography:
      'Strategic corporate investor that co-led SpaceX’s landmark $1.0B 2015 financing round alongside Fidelity to support Starlink satellite broadband architecture. Retained a substantial post-IPO common equity stake in SpaceX (NASDAQ: SPCX).',
    brandAccent: '#60A5FA',
  },
  founders_fund: {
    key: 'founders_fund',
    canonicalName: 'Founders Fund',
    shortName: 'Founders Fund',
    ownershipClass: 'institutional_fund',
    roleOrSector: 'Venture Capital & Growth Equity',
    headquarters: 'San Francisco, CA',
    biography:
      'San Francisco venture capital firm co-founded by Peter Thiel and early SpaceX institutional backer since 2008. Maintained multi-fund conviction across SpaceX growth rounds through its June 12, 2026 NASDAQ IPO.',
    brandAccent: '#F87171',
  },
  valor_equity: {
    key: 'valor_equity',
    canonicalName: 'Valor Equity Partners',
    shortName: 'Valor Equity',
    ownershipClass: 'institutional_fund',
    roleOrSector: 'Operational Growth Equity',
    headquarters: 'Chicago, IL',
    biography:
      'Operational growth private equity firm led by Antonio Gracias and one of the earliest institutional partners to both Tesla and SpaceX, holding a notable post-IPO institutional position in SpaceX (NASDAQ: SPCX).',
    brandAccent: '#CBD5E1',
  },
  gigafund: {
    key: 'gigafund',
    canonicalName: 'Gigafund',
    shortName: 'Gigafund',
    ownershipClass: 'institutional_fund',
    roleOrSector: 'Deep-Tech Venture Capital',
    headquarters: 'Austin, TX',
    biography:
      'Venture capital firm co-founded by Luke Nosek and Stephen Oskoui focused on transformational deep-technology companies, holding a concentrated long-term institutional stake in SpaceX (NASDAQ: SPCX).',
    brandAccent: '#E5B94C',
  },
  geode: {
    key: 'geode',
    canonicalName: 'Geode Capital Management, LLC',
    shortName: 'Geode Capital',
    ownershipClass: 'institutional_fund',
    roleOrSector: 'Systematic Index Asset Manager',
    headquarters: 'Boston, MA',
    biography:
      'Quantitative index asset manager managing Fidelity-branded equity index funds and institutional mandates, holding a verified multi-billion-dollar stake in Tesla, Inc. per SEC Form 13F filings.',
    brandAccent: '#94A3B8',
  },
  sequoia: {
    key: 'sequoia',
    canonicalName: 'Sequoia Capital',
    shortName: 'Sequoia Capital',
    ownershipClass: 'institutional_fund',
    roleOrSector: 'Global Venture & Growth Capital',
    headquarters: 'Menlo Park, CA',
    biography:
      'Premier Silicon Valley venture capital partnership that backed SpaceX across late-stage growth rounds and retained an institutional post-IPO stake in SpaceX (NASDAQ: SPCX).',
    brandAccent: '#34D399',
  },
};

export function resolveInvestorKey(investorName: string): string {
  const n = (investorName || '').toLowerCase();
  if (n.includes('elon')) return 'elon_musk';
  if (n.includes('gwynne') || n.includes('shotwell')) return 'gwynne_shotwell';
  if (n.includes('robyn') || n.includes('denholm')) return 'robyn_denholm';
  if (n.includes('kimbal')) return 'kimbal_musk';
  if (n.includes('blackrock')) return 'blackrock';
  if (n.includes('vanguard')) return 'vanguard';
  if (n.includes('state street')) return 'state_street';
  if (n.includes('fidelity') || n.includes('fmr')) return 'fidelity';
  if (n.includes('alphabet') || n.includes('google')) return 'alphabet';
  if (n.includes('founders fund')) return 'founders_fund';
  if (n.includes('valor')) return 'valor_equity';
  if (n.includes('gigafund')) return 'gigafund';
  if (n.includes('geode')) return 'geode';
  if (n.includes('sequoia')) return 'sequoia';
  return n.replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'investor';
}

export function getInvestorProfileMeta(investorName: string): InvestorProfileMeta {
  const key = resolveInvestorKey(investorName);
  if (INVESTOR_PROFILE_CATALOG[key]) {
    return INVESTOR_PROFILE_CATALOG[key];
  }
  return {
    key,
    canonicalName: investorName,
    shortName: investorName,
    ownershipClass: 'institutional_fund',
    roleOrSector: 'Institutional Shareholder',
    headquarters: 'United States',
    biography: `${investorName} is a publicly disclosed institutional or beneficial shareholder tracked via official SEC EDGAR filings and corporate ownership reports.`,
    brandAccent: '#94A3B8',
  };
}

function InstitutionalSvgLogo({ investorKey }: { investorKey: string }) {
  switch (investorKey) {
    case 'blackrock':
      return (
        <svg viewBox="0 0 140 52" className="w-full h-full" aria-label="BlackRock">
          <rect width="140" height="52" rx="8" fill="#0A0B0E" />
          <text
            x="70"
            y="31"
            textAnchor="middle"
            fill="#F8FAFC"
            fontFamily="Inter, system-ui, sans-serif"
            fontWeight="800"
            fontSize="18"
            letterSpacing="-0.5"
          >
            BlackRock
          </text>
          <rect x="26" y="38" width="88" height="1.5" fill="#D4AF37" opacity="0.55" />
        </svg>
      );

    case 'vanguard':
      return (
        <svg viewBox="0 0 140 52" className="w-full h-full" aria-label="Vanguard">
          <rect width="140" height="52" rx="8" fill="#12090B" />
          <text
            x="70"
            y="32"
            textAnchor="middle"
            fill="#DC2626"
            fontFamily="Georgia, Times, serif"
            fontWeight="700"
            fontSize="20"
            letterSpacing="0.4"
          >
            Vanguard
          </text>
        </svg>
      );

    case 'state_street':
      return (
        <svg viewBox="0 0 140 52" className="w-full h-full" aria-label="State Street">
          <rect width="140" height="52" rx="8" fill="#08101A" />
          <g transform="translate(56, 5)">
            <path d="M14 2 L14 23 M14 4 L23 11 L14 14 Z M14 7 L6 13 L14 16 Z" fill="#38BDF8" stroke="#38BDF8" strokeWidth="1.2" />
            <path d="M4 23 Q14 27 24 23 L21 26 L7 26 Z" fill="#0284C7" />
          </g>
          <text
            x="70"
            y="43"
            textAnchor="middle"
            fill="#E2E8F0"
            fontFamily="Inter, system-ui, sans-serif"
            fontWeight="700"
            fontSize="10"
            letterSpacing="1.4"
          >
            STATE STREET
          </text>
        </svg>
      );

    case 'fidelity':
      return (
        <svg viewBox="0 0 140 52" className="w-full h-full" aria-label="Fidelity">
          <rect width="140" height="52" rx="8" fill="#07120E" />
          <circle cx="32" cy="26" r="12" fill="#10B981" fillOpacity="0.2" stroke="#10B981" strokeWidth="1.4" />
          <path d="M32 16 L38 32 L26 32 Z" fill="#34D399" />
          <circle cx="32" cy="22" r="2.2" fill="#ECFDF5" />
          <text
            x="84"
            y="31"
            textAnchor="middle"
            fill="#F8FAFC"
            fontFamily="Georgia, serif"
            fontWeight="700"
            fontSize="17"
            fontStyle="italic"
          >
            Fidelity
          </text>
        </svg>
      );

    case 'alphabet':
      return (
        <svg viewBox="0 0 140 52" className="w-full h-full" aria-label="Alphabet">
          <rect width="140" height="52" rx="8" fill="#0B0D12" />
          <g transform="translate(18, 12)">
            <path d="M23.5 14.3c0-.9-.1-1.7-.2-2.5H14v4.8h5.3c-.2 1.4-1 2.6-2.2 3.4v2.8h3.6c2.1-1.9 3.3-4.8 3.3-8.5z" fill="#4285F4" />
            <path d="M14 24c3 0 5.5-1 7.3-2.7l-3.6-2.8c-1 .7-2.2 1.1-3.7 1.1-2.8 0-5.2-1.9-6.1-4.5H4.2v2.9C6 21.6 9.7 24 14 24z" fill="#34A853" />
            <path d="M7.9 15.1c-.2-.7-.4-1.4-.4-2.1s.1-1.4.4-2.1V8H4.2C3.4 9.5 3 11.2 3 13s.4 3.5 1.2 5l3.7-2.9z" fill="#FBBC05" />
            <path d="M14 6.4c1.6 0 3.1.6 4.2 1.6l3.2-3.2C19.5 3.1 17 2 14 2 9.7 2 6 4.4 4.2 8l3.7 2.9c.9-2.6 3.3-4.5 6.1-4.5z" fill="#EA4335" />
          </g>
          <text
            x="88"
            y="31"
            textAnchor="middle"
            fill="#F1F5F9"
            fontFamily="Inter, system-ui, sans-serif"
            fontWeight="600"
            fontSize="15"
            letterSpacing="0.2"
          >
            Alphabet
          </text>
        </svg>
      );

    case 'founders_fund':
      return (
        <svg viewBox="0 0 140 52" className="w-full h-full" aria-label="Founders Fund">
          <rect width="140" height="52" rx="8" fill="#0B0C10" />
          <rect x="57" y="7" width="26" height="4" rx="1" fill="#EF4444" />
          <rect x="57" y="13" width="26" height="4" rx="1" fill="#94A3B8" />
          <rect x="57" y="19" width="26" height="4" rx="1" fill="#38BDF8" />
          <text
            x="70"
            y="40"
            textAnchor="middle"
            fill="#F8FAFC"
            fontFamily="Inter, system-ui, sans-serif"
            fontWeight="700"
            fontSize="10.5"
            letterSpacing="1.2"
          >
            FOUNDERS FUND
          </text>
        </svg>
      );

    case 'valor_equity':
      return (
        <svg viewBox="0 0 140 52" className="w-full h-full" aria-label="Valor Equity Partners">
          <rect width="140" height="52" rx="8" fill="#0A0C12" />
          <path d="M56 10 L65 26 L70 17 L75 26 L84 10" fill="none" stroke="#E2E8F0" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          <text
            x="70"
            y="42"
            textAnchor="middle"
            fill="#E2E8F0"
            fontFamily="Inter, system-ui, sans-serif"
            fontWeight="700"
            fontSize="11"
            letterSpacing="2.4"
          >
            VALOR
          </text>
        </svg>
      );

    case 'gigafund':
      return (
        <svg viewBox="0 0 140 52" className="w-full h-full" aria-label="Gigafund">
          <rect width="140" height="52" rx="8" fill="#0C0B08" />
          <circle cx="30" cy="26" r="10" fill="none" stroke="#D4AF37" strokeWidth="2" />
          <path d="M30 26 H38 V32" fill="none" stroke="#D4AF37" strokeWidth="2" />
          <text
            x="84"
            y="30"
            textAnchor="middle"
            fill="#F8FAFC"
            fontFamily="Inter, system-ui, sans-serif"
            fontWeight="700"
            fontSize="13.5"
            letterSpacing="1.4"
          >
            GIGAFUND
          </text>
        </svg>
      );

    case 'geode':
      return (
        <svg viewBox="0 0 140 52" className="w-full h-full" aria-label="Geode Capital">
          <rect width="140" height="52" rx="8" fill="#0B0E14" />
          <polygon points="28,15 38,21 38,31 28,37 18,31 18,21" fill="none" stroke="#94A3B8" strokeWidth="1.8" />
          <polygon points="28,20 33,23 33,29 28,32 23,29 23,23" fill="#CBD5E1" fillOpacity="0.28" />
          <text
            x="84"
            y="30"
            textAnchor="middle"
            fill="#F1F5F9"
            fontFamily="Inter, system-ui, sans-serif"
            fontWeight="700"
            fontSize="13"
            letterSpacing="1.4"
          >
            GEODE
          </text>
        </svg>
      );

    case 'sequoia':
      return (
        <svg viewBox="0 0 140 52" className="w-full h-full" aria-label="Sequoia Capital">
          <rect width="140" height="52" rx="8" fill="#07110D" />
          <path d="M28 14 L35 28 H21 Z M28 21 L36 35 H20 Z" fill="#10B981" />
          <text
            x="84"
            y="30"
            textAnchor="middle"
            fill="#ECFDF5"
            fontFamily="Inter, system-ui, sans-serif"
            fontWeight="700"
            fontSize="13"
            letterSpacing="1.8"
          >
            SEQUOIA
          </text>
        </svg>
      );

    default:
      return (
        <svg viewBox="0 0 140 52" className="w-full h-full" aria-label="Institutional Investor">
          <rect width="140" height="52" rx="8" fill="#0D0F14" />
          <text
            x="70"
            y="31"
            textAnchor="middle"
            fill="#CBD5E1"
            fontFamily="Inter, system-ui, sans-serif"
            fontWeight="700"
            fontSize="13"
            letterSpacing="1"
          >
            INSTITUTIONAL
          </text>
        </svg>
      );
  }
}

export function InvestorAvatarMark({
  investorName,
  customImageUrl,
  size = 'md',
}: {
  investorName: string;
  customImageUrl?: string | null;
  size?: 'sm' | 'md' | 'lg';
}) {
  const meta = getInvestorProfileMeta(investorName);
  const [imgErr, setImgErr] = useState(false);

  const safeCustomUrl = customImageUrl && isSafeMediaUrl(customImageUrl) ? customImageUrl : null;
  const resolvedPhoto = safeCustomUrl || meta.portraitSrc || null;

  useEffect(() => {
    setImgErr(false);
  }, [resolvedPhoto]);

  const boxClass =
    size === 'lg'
      ? 'h-20 w-20'
      : size === 'sm'
      ? 'h-12 w-12'
      : 'h-14 w-full max-w-[144px]';

  if (resolvedPhoto && !imgErr) {
    if (meta.ownershipClass === 'direct_insider' || size === 'lg' || size === 'sm') {
      const circleClass =
        size === 'lg' ? 'h-20 w-20 rounded-xl' : size === 'sm' ? 'h-11 w-11 rounded-lg' : 'h-14 w-14 rounded-xl';
      return (
        <div
          className={`${circleClass} overflow-hidden border border-[#262A36] bg-[#0B0C10] shrink-0 mx-auto`}
        >
          <img
            src={resolvedPhoto}
            alt={meta.canonicalName}
            onError={() => setImgErr(true)}
            className={`w-full h-full object-cover object-top ${
              !safeCustomUrl && meta.portraitZoom ? 'scale-125' : ''
            }`}
          />
        </div>
      );
    }

    return (
      <div className={`${boxClass} rounded-lg overflow-hidden border border-[#262A36] bg-[#0B0C10] mx-auto`}>
        <img
          src={resolvedPhoto}
          alt={meta.canonicalName}
          onError={() => setImgErr(true)}
          className="w-full h-full object-contain p-1.5"
        />
      </div>
    );
  }

  return (
    <div
      className={`${
        size === 'lg' ? 'h-20 w-44' : size === 'sm' ? 'h-11 w-28' : 'h-14 w-full max-w-[144px]'
      } rounded-lg overflow-hidden border border-[#222632] bg-[#090A0E] mx-auto`}
    >
      <InstitutionalSvgLogo investorKey={meta.key} />
    </div>
  );
}
