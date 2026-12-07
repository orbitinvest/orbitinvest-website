import React, { useEffect, useState } from 'react';
import elonPortrait from '../assets/images/portrait_elon_musk_1796071826272.jpg';
import gwynnePortrait from '../assets/images/portrait_gwynne_shotwell_1796071827117.jpg';
import robynPortrait from '../assets/images/portrait_robyn_denholm_1796071828141.jpg';
import kimbalPortrait from '../assets/images/portrait_kimbal_musk_1796071827436.jpg';
import { isSafeMediaUrl } from './mediaRegistry';

export interface InvestorProfileMeta {
  key: string;
  canonicalName: string;
  shortName: string;
  organization: string;
  ownershipClass: 'direct_insider' | 'institutional_fund';
  roleOrSector: string;
  headquarters: string;
  biography: string;
  historicalNote: string;
  portraitSrc?: string;
  brandAccent: string;
}

export const INVESTOR_PROFILE_CATALOG: Record<string, InvestorProfileMeta> = {
  elon_musk: {
    key: 'elon_musk',
    canonicalName: 'Elon Musk',
    shortName: 'Elon Musk',
    organization: 'Tesla, Inc. & SpaceX',
    ownershipClass: 'direct_insider',
    roleOrSector: 'Founder, CEO & Chief Technologist',
    headquarters: 'Austin & Starbase, TX',
    biography:
      'Founder, Chief Executive Officer, and Chief Engineer of SpaceX (NASDAQ: SPCX · Nasdaq-100, IPO June 12, 2026), and CEO & Product Architect of Tesla, Inc. (NASDAQ: TSLA). Holds a major ownership stake in SpaceX with roughly 82% of voting power via super-voting Class B shares while public investors trade Class A shares, alongside direct Tesla common stock disclosed on SEC Form 4 and DEF 14A filings.',
    historicalNote:
      'Founded SpaceX in 2002 and led Tesla’s Series A investment in 2004 before becoming Tesla CEO in 2008. Oversaw SpaceX’s 2026 xAI acquisition and June 12, 2026 Nasdaq IPO.',
    portraitSrc: elonPortrait,
    brandAccent: '#E5B94C',
  },
  gwynne_shotwell: {
    key: 'gwynne_shotwell',
    canonicalName: 'Gwynne Shotwell',
    shortName: 'Gwynne Shotwell',
    organization: 'SpaceX (Space Exploration Technologies Corp.)',
    ownershipClass: 'direct_insider',
    roleOrSector: 'President & Chief Operating Officer',
    headquarters: 'Hawthorne & Starbase, TX',
    biography:
      'President and Chief Operating Officer of SpaceX, responsible for day-to-day commercial launch execution, Starlink global broadband scaling, Starship customer operations, and institutional partnerships across government and commercial aerospace.',
    historicalNote:
      'Joined SpaceX in 2002 as employee #11 (VP of Business Development) and was appointed President & COO in 2008, guiding the company from early Falcon 1 development through Falcon 9 reusability and its June 2026 Nasdaq listing.',
    portraitSrc: gwynnePortrait,
    brandAccent: '#94A3B8',
  },
  robyn_denholm: {
    key: 'robyn_denholm',
    canonicalName: 'Robyn M. Denholm',
    shortName: 'Robyn Denholm',
    organization: 'Tesla, Inc. Board of Directors',
    ownershipClass: 'direct_insider',
    roleOrSector: 'Chair of the Board, Tesla, Inc.',
    headquarters: 'Austin, TX / Sydney, AU',
    biography:
      'Chair of the Board of Directors of Tesla, Inc. and former Chief Financial Officer of Telstra and Juniper Networks. Direct common shareholdings and director equity awards are publicly verified through SEC Form 4 and annual DEF 14A proxy disclosures.',
    historicalNote:
      'Joined Tesla’s Board of Directors in 2014 as an independent director and audit committee chair, and was appointed Chair of the Board in November 2018.',
    portraitSrc: robynPortrait,
    brandAccent: '#94A3B8',
  },
  kimbal_musk: {
    key: 'kimbal_musk',
    canonicalName: 'Kimbal Musk',
    shortName: 'Kimbal Musk',
    organization: 'Tesla, Inc. & SpaceX Boards of Directors',
    ownershipClass: 'direct_insider',
    roleOrSector: 'Board Director, Tesla & SpaceX',
    headquarters: 'Boulder, CO',
    biography:
      'Entrepreneur, restaurateur, and long-standing member of the Boards of Directors of both Tesla, Inc. and SpaceX. Direct Tesla common shareholdings and Rule 10b5-1 transactions are publicly disclosed via SEC Form 4 and DEF 14A filings.',
    historicalNote:
      'Has served on the Tesla Board of Directors since April 2004 and on the SpaceX Board of Directors since SpaceX’s early founding era.',
    portraitSrc: kimbalPortrait,
    brandAccent: '#94A3B8',
  },
  blackrock: {
    key: 'blackrock',
    canonicalName: 'BlackRock, Inc.',
    shortName: 'BlackRock',
    organization: 'BlackRock Institutional Asset Management',
    ownershipClass: 'institutional_fund',
    roleOrSector: 'Global Institutional Asset Manager · iShares ETFs',
    headquarters: 'New York, NY',
    biography:
      'Global institutional investment manager overseeing iShares index ETFs and institutional equity mandates. Verified quarterly SEC Form 13F-HR filings confirm BlackRock as one of the largest institutional shareholders of Tesla, Inc. (NASDAQ: TSLA).',
    historicalNote:
      'Consistent multi-year institutional holder of Tesla since Tesla’s 2010 IPO and S&P 500 inclusion in December 2020 via broad-market index and institutional portfolios.',
    brandAccent: '#F8FAFC',
  },
  vanguard: {
    key: 'vanguard',
    canonicalName: 'The Vanguard Group, Inc.',
    shortName: 'Vanguard',
    organization: 'The Vanguard Group',
    ownershipClass: 'institutional_fund',
    roleOrSector: 'Index & Mutual Fund Complex',
    headquarters: 'Malvern, PA',
    biography:
      'Largest institutional asset manager holding Tesla common stock (NASDAQ: TSLA) across Vanguard Total Stock Market, S&P 500 (VOO), and Growth index funds, verified quarterly via SEC Form 13F-HR filings.',
    historicalNote:
      'Expanded its passive Tesla index allocation substantially following Tesla’s December 2020 addition to the S&P 500 index.',
    brandAccent: '#DC2626',
  },
  state_street: {
    key: 'state_street',
    canonicalName: 'State Street Corporation',
    shortName: 'State Street',
    organization: 'State Street Global Advisors (SSGA)',
    ownershipClass: 'institutional_fund',
    roleOrSector: 'SPDR ETFs & Institutional Custody',
    headquarters: 'Boston, MA',
    biography:
      'Global institutional custodian and sponsor of the SPDR ETF suite, including the SPDR S&P 500 ETF Trust (SPY). Holds verified multi-billion-dollar Tesla common equity positions reported on quarterly SEC Form 13F-HR filings.',
    historicalNote:
      'Core S&P 500 and Nasdaq-linked institutional custodian maintaining continuous quarterly Form 13F-HR disclosures on Tesla, Inc.',
    brandAccent: '#38BDF8',
  },
  fidelity: {
    key: 'fidelity',
    canonicalName: 'Fidelity Management & Research (FMR LLC)',
    shortName: 'Fidelity',
    organization: 'Fidelity Investments (FMR LLC)',
    ownershipClass: 'institutional_fund',
    roleOrSector: 'Active Mutual Funds & Institutional Asset Manager',
    headquarters: 'Boston, MA',
    biography:
      'Major active and index investment manager holding verified Tesla (NASDAQ: TSLA) positions on SEC Form 13F-HR alongside long-standing institutional SpaceX (NASDAQ: SPCX) positions across flagship funds such as Contrafund and Blue Chip Growth.',
    historicalNote:
      'Co-led SpaceX’s landmark $1.0B financing round in January 2015 alongside Alphabet (Google) and has maintained multi-year institutional holdings across both Tesla and SpaceX.',
    brandAccent: '#10B981',
  },
  alphabet: {
    key: 'alphabet',
    canonicalName: 'Alphabet Inc. (Google)',
    shortName: 'Alphabet',
    organization: 'Alphabet Inc.',
    ownershipClass: 'institutional_fund',
    roleOrSector: 'Strategic Corporate Shareholder',
    headquarters: 'Mountain View, CA',
    biography:
      'Strategic corporate investor in SpaceX that co-led the landmark $1.0B 2015 equity financing round alongside Fidelity to support global satellite broadband infrastructure (Starlink). Exact post-IPO share count is not itemized in Form 13F.',
    historicalNote:
      'Entered SpaceX’s cap table in January 2015 at a reported $12B historical round valuation, remaining a documented long-term strategic backer through SpaceX’s June 12, 2026 Nasdaq IPO.',
    brandAccent: '#60A5FA',
  },
  founders_fund: {
    key: 'founders_fund',
    canonicalName: 'Founders Fund',
    shortName: 'Founders Fund',
    organization: 'Founders Fund Management, LLC',
    ownershipClass: 'institutional_fund',
    roleOrSector: 'Venture Capital & Growth Equity',
    headquarters: 'San Francisco, CA',
    biography:
      'San Francisco venture capital firm co-founded by Peter Thiel and the first major institutional venture investor to back SpaceX. Exact current post-IPO shareholding percentage is not publicly disclosed.',
    historicalNote:
      'First invested $20M in SpaceX in August 2008 during a pivotal pre-Falcon 1 orbit period and participated in subsequent multi-fund growth rounds ahead of the June 2026 IPO.',
    brandAccent: '#F87171',
  },
  valor_equity: {
    key: 'valor_equity',
    canonicalName: 'Valor Equity Partners',
    shortName: 'Valor Equity',
    organization: 'Valor Equity Partners',
    ownershipClass: 'institutional_fund',
    roleOrSector: 'Operational Growth Private Equity',
    headquarters: 'Chicago, IL',
    biography:
      'Operational growth equity firm led by Antonio Gracias and a long-standing institutional partner to SpaceX across multiple pre-IPO growth rounds. Exact current SpaceX shareholding count is not publicly disclosed.',
    historicalNote:
      'Historically an early operational backer of both Tesla (early private rounds, with Antonio Gracias serving on Tesla’s board until 2021) and SpaceX through its June 2026 Nasdaq listing.',
    brandAccent: '#CBD5E1',
  },
  gigafund: {
    key: 'gigafund',
    canonicalName: 'Gigafund',
    shortName: 'Gigafund',
    organization: 'Gigafund Management',
    ownershipClass: 'institutional_fund',
    roleOrSector: 'Deep-Tech Venture Capital',
    headquarters: 'Austin, TX',
    biography:
      'Concentrated deep-technology venture capital firm co-founded by Luke Nosek and Stephen Oskoui that backed SpaceX across multiple pre-IPO growth financings. Exact share count is not publicly disclosed.',
    historicalNote:
      'Founded in 2017 with a flagship multi-round conviction focus on SpaceX’s reusable launch and Starlink broadband expansion leading up to the June 2026 Nasdaq IPO.',
    brandAccent: '#E5B94C',
  },
  geode: {
    key: 'geode',
    canonicalName: 'Geode Capital Management, LLC',
    shortName: 'Geode Capital',
    organization: 'Geode Capital Management',
    ownershipClass: 'institutional_fund',
    roleOrSector: 'Systematic Index Asset Manager',
    headquarters: 'Boston, MA',
    biography:
      'Quantitative equity index asset manager serving as sub-advisor to Fidelity-branded index funds and institutional accounts. Holds a verified multi-billion-dollar stake in Tesla, Inc. disclosed on quarterly SEC Form 13F-HR filings.',
    historicalNote:
      'Established as an independent systematic asset manager in 2001; maintains continuous quarterly SEC Form 13F-HR reporting on Tesla (NASDAQ: TSLA).',
    brandAccent: '#94A3B8',
  },
  sequoia: {
    key: 'sequoia',
    canonicalName: 'Sequoia Capital',
    shortName: 'Sequoia Capital',
    organization: 'Sequoia Capital Operations, LLC',
    ownershipClass: 'institutional_fund',
    roleOrSector: 'Global Venture & Growth Capital',
    headquarters: 'Menlo Park, CA',
    biography:
      'Global Silicon Valley venture and growth capital partnership documented as a pre-IPO institutional investor in SpaceX growth rounds. Exact current SpaceX shareholdings are not publicly disclosed.',
    historicalNote:
      'Participated in late-stage SpaceX institutional financings (including reported growth allocations from 2019 onward) prior to the June 12, 2026 NASDAQ: SPCX public listing.',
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
    organization: investorName,
    ownershipClass: 'institutional_fund',
    roleOrSector: 'Institutional Shareholder',
    headquarters: 'United States',
    biography: `${investorName} is a publicly disclosed institutional or beneficial shareholder tracked via official SEC EDGAR filings and corporate ownership reports.`,
    historicalNote: 'Historical shareholding timeline is updated from verified public filings and reported corporate disclosures.',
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
  align = 'center',
}: {
  investorName: string;
  customImageUrl?: string | null;
  size?: 'sm' | 'md' | 'lg';
  align?: 'center' | 'left';
}) {
  const meta = getInvestorProfileMeta(investorName);
  const [imgErr, setImgErr] = useState(false);

  const safeCustomUrl = customImageUrl && isSafeMediaUrl(customImageUrl) ? customImageUrl : null;
  const resolvedPhoto = safeCustomUrl || meta.portraitSrc || null;
  const alignClass = align === 'center' ? 'mx-auto' : '';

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
      const frameClass =
        size === 'lg'
          ? 'h-24 w-24 rounded-xl'
          : size === 'sm'
          ? 'h-11 w-11 rounded-lg'
          : 'h-16 w-16 rounded-xl';
      return (
        <div
          className={`${frameClass} overflow-hidden border border-[#2A3142] bg-[#0B0C10] shrink-0 ${alignClass}`}
        >
          <img
            src={resolvedPhoto}
            alt={`${meta.canonicalName} — ${meta.roleOrSector}`}
            referrerPolicy="no-referrer"
            onError={() => setImgErr(true)}
            className="w-full h-full object-cover object-top"
          />
        </div>
      );
    }

    return (
      <div className={`${boxClass} rounded-lg overflow-hidden border border-[#2A3142] bg-[#0B0C10] shrink-0 ${alignClass}`}>
        <img
          src={resolvedPhoto}
          alt={meta.canonicalName}
          referrerPolicy="no-referrer"
          onError={() => setImgErr(true)}
          className="w-full h-full object-contain p-1.5"
        />
      </div>
    );
  }

  return (
    <div
      className={`${
        size === 'lg' ? 'h-20 w-44' : size === 'sm' ? 'h-11 w-28' : 'h-14 w-36'
      } rounded-lg overflow-hidden border border-[#222836] bg-[#090A0E] shrink-0 ${alignClass}`}
    >
      <InstitutionalSvgLogo investorKey={meta.key} />
    </div>
  );
}
