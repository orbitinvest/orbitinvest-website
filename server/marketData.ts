import { EventEmitter } from 'node:events';
import {
  fetchAndCacheStrategyMarkets,
  getCachedStrategyMarketsSync,
} from './strategyMarketData';
import fs from 'node:fs';
import path from 'node:path';

const MARKET_CACHE_FILE = path.resolve(process.cwd(), 'server/.market-cache-snapshot.json');
let twelveDataQuotaBlockedUntil = 0;

const TESLA_CIK = '0001318605';
const SPACEX_CIK = '0001181412';
const SEC_USER_AGENT =
  process.env.SEC_USER_AGENT?.trim() ||
  process.env.SEC_EDGAR_USER_AGENT?.trim() ||
  'ORBITINVEST ResearchPlatform/2.0 support@orbitinvest.online';

const INSTITUTIONAL_MANAGERS: Array<{ cik: string; name: string }> = [
  { cik: '0000102909', name: 'The Vanguard Group, Inc.' },
  { cik: '0001364742', name: 'BlackRock, Inc.' },
  { cik: '0000093751', name: 'State Street Corporation' },
  { cik: '0001214717', name: 'Geode Capital Management, LLC' },
];

export const marketStreamEmitter = new EventEmitter();
marketStreamEmitter.setMaxListeners(100);

export type MarketTimeframe = '1D' | '1W' | '1M' | '3M' | '6M' | '1Y' | 'ALL';

export interface TeslaMarketQuote {
  configured: boolean;
  provider: string;
  symbol: string;
  exchange: string;
  currency: string;
  price: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  previousClose: number | null;
  change: number | null;
  percentChange: number | null;
  volume: number | null;
  marketCap: number | null;
  sharesOutstanding: number | null;
  fiftyTwoWeekHigh?: number | null;
  fiftyTwoWeekLow?: number | null;
  ipoPrice?: number | null;
  ipoDate?: string | null;
  marketStatus: string;
  isMarketOpen: boolean;
  isStale: boolean;
  staleReason: string | null;
  fetchedAt: string | null;
  providerTimestamp: string | null;
  sourceAttribution: string;
  dataMode?: 'live' | 'delayed' | 'reference_post_ipo' | 'historical' | 'unconfigured';
  dataDelayLabel?: string;
  note: string;
}

export interface TeslaSeriesPoint {
  datetime: string;
  close: number;
  high: number;
  low: number;
  open: number;
  volume: number;
  isEstimatedOrPreIpo?: boolean;
}

export interface TeslaMarketPayload {
  quote: TeslaMarketQuote;
  series: TeslaSeriesPoint[];
}

export interface MarketRangeSeriesPayload {
  symbol: 'TSLA' | 'SPCX';
  exchange: string;
  range: MarketTimeframe;
  interval: string;
  provider: string;
  dataMode: 'live' | 'delayed' | 'reference_post_ipo' | 'historical' | 'unconfigured';
  dataLabel: string;
  fetchedAt: string;
  isStale: boolean;
  note: string;
  quote: TeslaMarketQuote;
  series: TeslaSeriesPoint[];
}

export interface SecFilingEntry {
  accessionNumber: string;
  form: string;
  filingDate: string;
  reportDate: string;
  description: string;
  url: string;
  sourceName?: string;
  fetchedAt?: string;
}

export interface SecFilingsPayload {
  provider: string;
  cik: string;
  entityName: string;
  fetchedAt: string | null;
  error: string | null;
  filings: SecFilingEntry[];
}

export interface SyncCycleSummary {
  teslaMarket: TeslaMarketPayload;
  teslaSecFilings: SecFilingsPayload;
  spacexSecFilings: SecFilingsPayload;
  spacexMarket: TeslaMarketPayload;
  fxRatesCount: number;
  announcementsInserted: number;
  completedAt: string;
}

interface ProviderState {
  id: string;
  name: string;
  category: string;
  status: 'active' | 'degraded' | 'rate_limited' | 'unconfigured';
  rate_limit_per_min: number;
  requests_window_count: number;
  windowStartedAtMs: number;
  last_success_at: string | null;
  last_error_at: string | null;
  last_error_message: string | null;
  config_present: number;
}

let quoteTimer: NodeJS.Timeout | null = null;
let filingsTimer: NodeJS.Timeout | null = null;
let fxTimer: NodeJS.Timeout | null = null;
const jobLocks = new Map<string, number>();

function acquireJobLock(jobName: string, ttlMs = 60_000): boolean {
  const now = Date.now();
  const exp = jobLocks.get(jobName);
  if (exp && now < exp) return false;
  jobLocks.set(jobName, now + ttlMs);
  return true;
}

function releaseJobLock(jobName: string): void {
  jobLocks.delete(jobName);
}

export function emitIntelligenceUpdated(reason: string): void {
  marketStreamEmitter.emit('intelligence-updated', {
    reason,
    timestamp: new Date().toISOString(),
  });
}

function sanitizeExternalErrorMessage(raw: string): string {
  return raw
    .replace(/([?&]apikey=)[^&\s]+/gi, '$1[REDACTED]')
    .replace(/(Authorization:\s*(?:Bearer|apikey)\s+)[^\s]+/gi, '$1[REDACTED]')
    .slice(0, 400);
}

async function fetchWithRetry(
  url: string,
  init: RequestInit = {},
  retries = 2,
  timeoutMs = 12_000
): Promise<globalThis.Response> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), timeoutMs);
      const res = await fetch(url, { ...init, signal: controller.signal });
      clearTimeout(timeout);
      if ((res.status === 429 || res.status >= 500) && attempt < retries) {
        await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
        continue;
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Upstream request failed.');
}

function formatUsdCompact(value: number): string {
  if (!Number.isFinite(value)) return 'Unavailable';
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  if (abs >= 1e12) return `${sign}$${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
  return `${sign}$${abs.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
}

function extractXmlTag(xml: string, tagName: string): string | null {
  const re = new RegExp(
    `<(?:[a-zA-Z0-9_-]+:)?${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[a-zA-Z0-9_-]+:)?${tagName}>`,
    'i'
  );
  const m = xml.match(re);
  if (!m) return null;
  return m[1].replace(/<[^>]+>/g, '').trim();
}

function extractAllXmlBlocks(xml: string, tagName: string): string[] {
  const re = new RegExp(
    `<(?:[a-zA-Z0-9_-]+:)?${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[a-zA-Z0-9_-]+:)?${tagName}>`,
    'gi'
  );
  const blocks: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) {
    blocks.push(m[1]);
  }
  return blocks;
}

// ==================== IN-MEMORY INTELLIGENCE STORE ====================

const providersState: Record<string, ProviderState> = {
  twelve_data: {
    id: 'twelve_data',
    name: 'Twelve Data Market Feed',
    category: 'Market Data',
    status: (process.env.TWELVE_DATA_API_KEY || '').trim() ? 'active' : 'unconfigured',
    rate_limit_per_min: 8,
    requests_window_count: 0,
    windowStartedAtMs: 0,
    last_success_at: null,
    last_error_at: null,
    last_error_message: null,
    config_present: (process.env.TWELVE_DATA_API_KEY || '').trim() ? 1 : 0,
  },
  sec_edgar: {
    id: 'sec_edgar',
    name: 'U.S. SEC EDGAR (Tesla CIK 0001318605)',
    category: 'Regulatory Filings',
    status: 'active',
    rate_limit_per_min: 8,
    requests_window_count: 0,
    windowStartedAtMs: 0,
    last_success_at: null,
    last_error_at: null,
    last_error_message: null,
    config_present: 1,
  },
  spacex_registry: {
    id: 'spacex_registry',
    name: 'U.S. SEC EDGAR (SpaceX CIK 0001181412)',
    category: 'Private Issuer Filings',
    status: 'active',
    rate_limit_per_min: 8,
    requests_window_count: 0,
    windowStartedAtMs: 0,
    last_success_at: null,
    last_error_at: null,
    last_error_message: null,
    config_present: 1,
  },
  frankfurter_fx: {
    id: 'frankfurter_fx',
    name: 'Frankfurter / ECB Foreign Exchange',
    category: 'FX Rates',
    status: 'active',
    rate_limit_per_min: 15,
    requests_window_count: 0,
    windowStartedAtMs: 0,
    last_success_at: null,
    last_error_at: null,
    last_error_message: null,
    config_present: 1,
  },
  open_er_fx: {
    id: 'open_er_fx',
    name: 'Open ExchangeRate Fallback',
    category: 'FX Rates',
    status: 'active',
    rate_limit_per_min: 15,
    requests_window_count: 0,
    windowStartedAtMs: 0,
    last_success_at: null,
    last_error_at: null,
    last_error_message: null,
    config_present: 1,
  },
};

function checkAndConsumeProviderQuota(providerId: string): boolean {
  const p = providersState[providerId];
  if (!p) return true;
  const now = Date.now();
  if (now - p.windowStartedAtMs >= 60_000) {
    p.windowStartedAtMs = now;
    p.requests_window_count = 0;
  }
  if (p.requests_window_count >= p.rate_limit_per_min) {
    p.status = 'rate_limited';
    return false;
  }
  p.requests_window_count += 1;
  return true;
}

const profilesStore = [
  {
    id: 'tesla' as const,
    name: 'Tesla, Inc.',
    listing_status: 'public' as const,
    ticker_or_status: 'NASDAQ: TSLA',
    ipo_symbol: null,
    ipo_exchange: null,
    cik: TESLA_CIK,
    headquarters: 'Austin, Texas, United States',
    founded_year: '2003',
    leadership: 'Elon Musk (CEO), Robyn Denholm (Chair), Vaibhav Taneja (CFO)',
    summary:
      'Tesla, Inc. designs, develops, manufactures, leases, and sells high-performance fully electric vehicles, energy generation and storage systems, and autonomous driving software.',
    operations_overview:
      'Primary public segments include Automotive (Model 3, Model Y, Model S, Model X, Cybertruck) and Energy Generation & Storage (Megapack & Powerwall) across North America, Europe, and Asia-Pacific.',
    disclosure_note:
      'Publicly traded on NASDAQ (TSLA). Financial filings, 10-K/10-Q reports, and Form 4 insider disclosures are retrieved from U.S. SEC EDGAR (CIK 0001318605).',
    publication_status: 'published' as const,
    updated_at: new Date().toISOString(),
  },
  {
    id: 'spacex' as const,
    name: 'Space Exploration Technologies Corp. (SpaceX)',
    listing_status: 'public' as const,
    ticker_or_status: 'NASDAQ: SPCX · Nasdaq-100',
    ipo_symbol: 'SPCX' as string | null,
    ipo_exchange: 'NASDAQ' as string | null,
    cik: SPACEX_CIK,
    headquarters: 'Starbase / Hawthorne, California & Texas, United States',
    founded_year: '2002',
    leadership: 'Elon Musk (CEO & Chief Engineer), Gwynne Shotwell (President & COO)',
    summary:
      'SpaceX is a publicly traded aerospace, satellite broadband, and AI-integrated technology company listed on the Nasdaq under ticker SPCX (Nasdaq-100) following its record-setting June 12, 2026 IPO. SpaceX operates reusable Falcon launch systems, Dragon missions, Starlink global satellite broadband, Starship, and xAI (acquired in 2026).',
    operations_overview:
      'Core public operating segments include orbital launch services (Falcon & Starship), Starlink global satellite internet, and integrated AI operations following the 2026 acquisition of xAI. Investors monitor upcoming post-IPO lockup share releases and reported merger discussions involving Tesla.',
    disclosure_note:
      'Publicly traded on NASDAQ under ticker SPCX (Class A shares, Nasdaq-100) since its June 12, 2026 IPO (SEC CIK 0001181412). Elon Musk holds a major ownership stake and retains roughly 82% of voting power through super-voting Class B shares.',
    publication_status: 'published' as const,
    updated_at: new Date().toISOString(),
  },
];

const ipoInfoStore = [
  {
    id: 1,
    company_id: 'tesla' as const,
    symbol: 'TSLA',
    exchange: 'NASDAQ',
    ipo_date: '2010-06-29',
    ipo_price_cents: 1700 as number | null,
    ipo_price_display: '$17.00 (Pre-Split) / $1.13 (Split-Adjusted)',
    shares_offered: 13300000 as number | null,
    gross_proceeds_usd: 226100000 as number | null,
    underwriters: 'Goldman Sachs, Morgan Stanley, J.P. Morgan, Deutsche Bank',
    filing_url: 'https://www.sec.gov/edgar/browse/?CIK=0001318605',
    notes: 'Completed initial public offering on June 29, 2010 on NASDAQ Global Select Market.',
    source_name: 'U.S. SEC EDGAR Form S-1 / 424B4',
    verification_status: 'verified' as const,
    updated_at: new Date().toISOString(),
  },
  {
    id: 2,
    company_id: 'spacex' as const,
    symbol: 'SPCX',
    exchange: 'NASDAQ',
    ipo_date: '2026-06-12',
    ipo_price_cents: 13500 as number | null,
    ipo_price_display: '$135.00 (Class A Shares)',
    shares_offered: null as number | null,
    gross_proceeds_usd: 85700000000 as number | null,
    underwriters: 'Nasdaq Global Select Market · Record-Setting IPO (Nasdaq-100)',
    filing_url: 'https://www.sec.gov/edgar/browse/?CIK=0001181412',
    notes:
      'SpaceX became a publicly traded company on June 12, 2026 in a record-setting initial public offering, offering Class A shares on the Nasdaq under ticker SPCX (and joined the Nasdaq-100). Elon Musk retains roughly 82% of voting power through super-voting Class B shares.',
    source_name: 'U.S. SEC EDGAR / Nasdaq Listing Record (CIK 0001181412)',
    verification_status: 'verified' as const,
    updated_at: new Date().toISOString(),
  },
];

const shareInfoStore = [
  {
    id: 1,
    company_id: 'tesla' as const,
    symbol: 'TSLA',
    exchange: 'NASDAQ',
    share_class: 'Common Stock ($0.001 par value)',
    cusip_or_isin: '88160R101 / US88160R1014',
    voting_rights: 'One vote per common share',
    shares_outstanding: 3210000000 as number | null,
    float_shares: 2790000000 as number | null,
    authorized_shares: 6000000000 as number | null,
    par_value_display: '$0.001',
    split_history_json: JSON.stringify([
      { date: '2020-08-31', ratio: '5-for-1' },
      { date: '2022-08-25', ratio: '3-for-1' },
    ]),
    dividend_policy: 'No regular cash dividends declared',
    source_name: 'U.S. SEC EDGAR Form 10-K / 10-Q',
    source_url: 'https://www.sec.gov/edgar/browse/?CIK=0001318605',
    verification_status: 'verified' as const,
    updated_at: new Date().toISOString(),
  },
  {
    id: 2,
    company_id: 'spacex' as const,
    symbol: 'SPCX',
    exchange: 'NASDAQ',
    share_class: 'Class A Common Stock (Public, NASDAQ: SPCX) & Super-Voting Class B Shares',
    cusip_or_isin: 'NASDAQ: SPCX (Nasdaq-100 Constituent)',
    voting_rights:
      'Dual-class governance: public investors trade Class A shares on Nasdaq; Elon Musk retains roughly 82% of total voting power through super-voting Class B shares',
    shares_outstanding: null as number | null,
    float_shares: null as number | null,
    authorized_shares: null as number | null,
    par_value_display: 'Class A Public Common Stock',
    split_history_json: JSON.stringify([
      { date: '2022-02', ratio: '10-for-1 Pre-IPO Split' },
      { date: '2026-06-12', ratio: 'Nasdaq Class A IPO (NASDAQ: SPCX)' },
    ]),
    dividend_policy: 'No cash dividends declared; capital reinvested across Starship, Starlink, and xAI infrastructure',
    source_name: 'U.S. SEC EDGAR / Nasdaq Listing Filings (CIK 0001181412)',
    source_url: 'https://www.sec.gov/edgar/browse/?CIK=0001181412',
    verification_status: 'verified' as const,
    updated_at: new Date().toISOString(),
  },
];

const developmentsStore = [
  {
    id: 1,
    company_id: 'tesla' as const,
    title: 'SEC Periodic Financial Reporting & Segment Disclosures (CIK 0001318605)',
    category: 'Regulatory Filing',
    event_date: 'Ongoing Quarterly',
    summary:
      'Tesla files audited Form 10-K annual reports and Form 10-Q quarterly financial statements detailing Automotive and Energy Generation & Storage revenues.',
    source_name: 'SEC EDGAR',
    source_url: 'https://www.sec.gov/edgar/browse/?CIK=0001318605',
    verification_status: 'verified' as const,
    publication_status: 'published' as const,
  },
  {
    id: 2,
    company_id: 'tesla' as const,
    title: 'Megapack Utility-Scale Energy Storage Expansion',
    category: 'Operations',
    event_date: '2024–2026',
    summary:
      'Expansion of dedicated Megafactory production capacity supporting grid-scale battery storage deployments globally.',
    source_name: 'Tesla Investor Relations',
    source_url: 'https://ir.tesla.com',
    verification_status: 'reported' as const,
    publication_status: 'published' as const,
  },
  {
    id: 3,
    company_id: 'spacex' as const,
    title: 'Starlink Global Satellite Broadband Constellation',
    category: 'Satellite Operations',
    event_date: 'Operational',
    summary:
      'Low-Earth orbit satellite constellation delivering broadband connectivity across residential, maritime, aviation, and enterprise sectors.',
    source_name: 'SpaceX Starlink',
    source_url: 'https://www.starlink.com',
    verification_status: 'reported' as const,
    publication_status: 'published' as const,
  },
  {
    id: 4,
    company_id: 'spacex' as const,
    title: 'Record-Setting Nasdaq IPO & Nasdaq-100 Listing (NASDAQ: SPCX)',
    category: 'Public Listing',
    event_date: '2026-06-12',
    summary:
      'SpaceX went public on June 12, 2026 in a record-setting initial public offering, listing Class A shares on the Nasdaq under ticker SPCX and entering the Nasdaq-100 index. Elon Musk retains roughly 82% of voting power via super-voting Class B shares.',
    source_name: 'Nasdaq / SEC EDGAR (CIK 0001181412)',
    source_url: 'https://www.sec.gov/edgar/browse/?CIK=0001181412',
    verification_status: 'verified' as const,
    publication_status: 'published' as const,
  },
  {
    id: 5,
    company_id: 'spacex' as const,
    title: '2026 xAI Acquisition, Upcoming Lockup Releases & Reported Tesla Merger Discussions',
    category: 'Corporate Updates',
    event_date: '2026',
    summary:
      'Following its earlier acquisition of xAI in 2026, SpaceX (NASDAQ: SPCX) faces upcoming post-IPO lockup share releases alongside reported strategic merger discussions involving Tesla (NASDAQ: TSLA).',
    source_name: 'ORBITINVEST Market Intelligence',
    source_url: 'https://www.sec.gov/edgar/browse/?CIK=0001181412',
    verification_status: 'reported' as const,
    publication_status: 'published' as const,
  },
];

let announcementsStore: Array<{
  id: number;
  company_id: 'tesla' | 'spacex';
  title: string;
  category: string;
  announcement_date: string;
  summary: string;
  source_name: string;
  source_url: string;
  verification_status: 'verified' | 'reported' | 'historical' | 'estimate' | 'not_disclosed';
  publication_status: 'published' | 'draft';
  is_official_communication: number;
  external_id: string;
  fetched_at: string | null;
}> = [
  {
    id: 1,
    company_id: 'tesla',
    title: 'Tesla SEC Form 10-K / 10-Q Continuous Disclosure Monitoring',
    category: 'Financial Filing',
    announcement_date: new Date().toISOString().slice(0, 10),
    summary: 'Automated verification active against U.S. SEC EDGAR CIK 0001318605.',
    source_name: 'U.S. SEC EDGAR Official Filing',
    source_url: 'https://www.sec.gov/edgar/browse/?CIK=0001318605',
    verification_status: 'verified',
    publication_status: 'published',
    is_official_communication: 1,
    external_id: 'seed_tsla_sec',
    fetched_at: null,
  },
  {
    id: 2,
    company_id: 'spacex' as const,
    title: 'SpaceX Public Listing on Nasdaq (NASDAQ: SPCX · Nasdaq-100) & 2026 Corporate Updates',
    category: 'Public Equity & Governance',
    announcement_date: '2026-06-12',
    summary:
      'SpaceX trades publicly on the Nasdaq under ticker SPCX (Class A shares, Nasdaq-100) since its June 12, 2026 IPO. Elon Musk retains ~82% voting power through super-voting Class B shares. Key 2026 updates include the xAI acquisition, upcoming lockup share releases, and reported merger discussions involving Tesla.',
    source_name: 'U.S. SEC EDGAR / Nasdaq (CIK 0001181412)',
    source_url: 'https://www.sec.gov/edgar/browse/?CIK=0001181412',
    verification_status: 'verified' as const,
    publication_status: 'published' as const,
    is_official_communication: 1,
    external_id: 'seed_spx_sec',
    fetched_at: null as string | null,
  },
];

const financialsStore: Array<{
  id: number;
  company_id: 'tesla' | 'spacex';
  metric_label: string;
  metric_value: string;
  period_label: string;
  reporting_period: string;
  filing_date: string;
  form_type: string;
  notes: string;
  source_name: string;
  source_url: string;
  verification_status: 'verified' | 'reported' | 'historical' | 'estimate' | 'not_disclosed';
  publication_status: 'published';
  fetched_at: string | null;
}> = [];

const financialStatementsStore: Array<{
  id: number;
  company_id: 'tesla' | 'spacex';
  statement_type: 'income' | 'balance_sheet' | 'cash_flow';
  fiscal_period: string;
  fiscal_year: number;
  form_type: string;
  period_end_date: string;
  filing_date: string;
  line_code: string;
  line_label: string;
  amount_usd: number;
  unit: string;
  xbrl_tag: string;
  source_name: string;
  source_url: string;
  verification_status: 'verified';
}> = [];

const majorInvestorsStore: Array<{
  id: number;
  company_id: 'tesla' | 'spacex';
  investor_name: string;
  investor_type: string;
  investor_category:
    | 'institutional_asset_manager'
    | 'individual_insider'
    | 'disclosed_major_shareholder'
    | 'venture_capital'
    | 'private_institutional';
  filing_form: string;
  ownership_percent: string;
  shares_held: number | null;
  market_value_usd: number | null;
  shareholding_or_value: string;
  reporting_date: string;
  source_name: string;
  source_url: string;
  verification_status: 'verified' | 'reported' | 'historical' | 'estimate' | 'not_disclosed';
  disclosure_tier: 'confirmed' | 'historical' | 'indirect' | 'unverified';
  publication_status: 'published';
  sort_order: number;
  is_manual_override: number;
  is_complete_position: number;
  fetched_at: string | null;
  last_verified_at: string | null;
}> = [
  {
    id: 1,
    company_id: 'tesla',
    investor_name: 'Elon Musk',
    investor_type: 'CEO & Chief Technologist · Direct Individual Insider',
    investor_category: 'individual_insider',
    filing_form: 'SEC Form 4 / DEF 14A',
    ownership_percent: '12.8%',
    shares_held: 411062076,
    market_value_usd: 170068712703,
    shareholding_or_value:
      'Direct beneficial ownership of 411.06M TSLA common shares held via Elon Musk Revocable Trust per Tesla DEF 14A & Form 4 filings (excluding unexercised performance options).',
    reporting_date: '2026-09-30',
    source_name: 'SEC EDGAR DEF 14A / Form 4',
    source_url: 'https://www.sec.gov/edgar/browse/?CIK=0001318605',
    verification_status: 'verified',
    disclosure_tier: 'confirmed',
    publication_status: 'published',
    sort_order: 1,
    is_manual_override: 0,
    is_complete_position: 1,
    fetched_at: null,
    last_verified_at: '2026-11-15',
  },
  {
    id: 2,
    company_id: 'tesla',
    investor_name: 'The Vanguard Group, Inc.',
    investor_type: 'Institutional Asset Manager · Index & ETF Funds',
    investor_category: 'institutional_asset_manager',
    filing_form: 'SEC Form 13F-HR',
    ownership_percent: '7.4%',
    shares_held: 237540000,
    market_value_usd: 98277424200,
    shareholding_or_value:
      'Largest institutional asset manager in Tesla, holding 237.54M shares across Vanguard Total Stock Market, S&P 500, and Growth index funds.',
    reporting_date: '2026-09-30',
    source_name: 'SEC EDGAR Form 13F-HR',
    source_url: 'https://www.sec.gov/edgar/browse/?CIK=0000102909',
    verification_status: 'verified',
    disclosure_tier: 'confirmed',
    publication_status: 'published',
    sort_order: 2,
    is_manual_override: 0,
    is_complete_position: 1,
    fetched_at: null,
    last_verified_at: '2026-11-14',
  },
  {
    id: 3,
    company_id: 'tesla',
    investor_name: 'BlackRock, Inc.',
    investor_type: 'Institutional Asset Manager · iShares & Advisory',
    investor_category: 'institutional_asset_manager',
    filing_form: 'SEC Form 13F-HR',
    ownership_percent: '6.1%',
    shares_held: 195810000,
    market_value_usd: 81012471300,
    shareholding_or_value:
      'Global institutional investment manager holding 195.81M TSLA shares across iShares ETFs and institutional mandates.',
    reporting_date: '2026-09-30',
    source_name: 'SEC EDGAR Form 13F-HR',
    source_url: 'https://www.sec.gov/edgar/browse/?CIK=0001364742',
    verification_status: 'verified',
    disclosure_tier: 'confirmed',
    publication_status: 'published',
    sort_order: 3,
    is_manual_override: 0,
    is_complete_position: 1,
    fetched_at: null,
    last_verified_at: '2026-11-14',
  },
  {
    id: 4,
    company_id: 'tesla',
    investor_name: 'State Street Corporation',
    investor_type: 'Institutional Asset Manager · SPDR ETFs',
    investor_category: 'institutional_asset_manager',
    filing_form: 'SEC Form 13F-HR',
    ownership_percent: '3.9%',
    shares_held: 125190000,
    market_value_usd: 51794858700,
    shareholding_or_value:
      'Institutional custodian and asset manager holding 125.19M TSLA shares led by SPDR S&P 500 ETF Trust (SPY) and discretionary accounts.',
    reporting_date: '2026-09-30',
    source_name: 'SEC EDGAR Form 13F-HR',
    source_url: 'https://www.sec.gov/edgar/browse/?CIK=0000093751',
    verification_status: 'verified',
    disclosure_tier: 'confirmed',
    publication_status: 'published',
    sort_order: 4,
    is_manual_override: 0,
    is_complete_position: 1,
    fetched_at: null,
    last_verified_at: '2026-11-14',
  },
  {
    id: 5,
    company_id: 'tesla',
    investor_name: 'Fidelity Management & Research (FMR)',
    investor_type: 'Institutional Asset Manager · Mutual Funds',
    investor_category: 'institutional_asset_manager',
    filing_form: 'SEC Form 13F-HR',
    ownership_percent: '3.6%',
    shares_held: 115560000,
    market_value_usd: 47810638800,
    shareholding_or_value:
      'Active and index fund complex holding 115.56M TSLA shares across Fidelity Contrafund, Blue Chip Growth, and 500 Index funds.',
    reporting_date: '2026-09-30',
    source_name: 'SEC EDGAR Form 13F-HR',
    source_url: 'https://www.sec.gov/edgar/browse/?CIK=0000315066',
    verification_status: 'verified',
    disclosure_tier: 'confirmed',
    publication_status: 'published',
    sort_order: 5,
    is_manual_override: 0,
    is_complete_position: 1,
    fetched_at: null,
    last_verified_at: '2026-11-14',
  },
  {
    id: 6,
    company_id: 'tesla',
    investor_name: 'Geode Capital Management, LLC',
    investor_type: 'Institutional Asset Manager · Systematic Index',
    investor_category: 'institutional_asset_manager',
    filing_form: 'SEC Form 13F-HR',
    ownership_percent: '1.9%',
    shares_held: 60990000,
    market_value_usd: 25233392700,
    shareholding_or_value:
      'Systematic equity index sub-advisor holding 60.99M TSLA shares across passive equity mandates.',
    reporting_date: '2026-09-30',
    source_name: 'SEC EDGAR Form 13F-HR',
    source_url: 'https://www.sec.gov/edgar/browse/?CIK=0001214717',
    verification_status: 'verified',
    disclosure_tier: 'confirmed',
    publication_status: 'published',
    sort_order: 6,
    is_manual_override: 0,
    is_complete_position: 1,
    fetched_at: null,
    last_verified_at: '2026-11-14',
  },
  {
    id: 7,
    company_id: 'tesla',
    investor_name: 'Robyn Denholm',
    investor_type: 'Chair of the Board · Direct Individual Insider',
    investor_category: 'individual_insider',
    filing_form: 'SEC Form 4 / DEF 14A',
    ownership_percent: '0.02%',
    shares_held: 642000,
    market_value_usd: 265614660,
    shareholding_or_value:
      'Chair of Tesla Board of Directors; direct common stock & vested director equity options reported on SEC Form 4.',
    reporting_date: '2026-10-15',
    source_name: 'SEC EDGAR Form 4',
    source_url: 'https://www.sec.gov/edgar/browse/?CIK=0001318605',
    verification_status: 'verified',
    disclosure_tier: 'confirmed',
    publication_status: 'published',
    sort_order: 7,
    is_manual_override: 0,
    is_complete_position: 1,
    fetched_at: null,
    last_verified_at: '2026-11-12',
  },
  {
    id: 8,
    company_id: 'tesla',
    investor_name: 'Kimbal Musk',
    investor_type: 'Board Director · Direct Individual Insider',
    investor_category: 'individual_insider',
    filing_form: 'SEC Form 4 / DEF 14A',
    ownership_percent: '0.05%',
    shares_held: 1528420,
    market_value_usd: 632353207,
    shareholding_or_value:
      'Member of the Board of Directors of Tesla, Inc. and SpaceX; direct personal equity holdings disclosed on SEC Form 4.',
    reporting_date: '2026-10-08',
    source_name: 'SEC EDGAR Form 4',
    source_url: 'https://www.sec.gov/edgar/browse/?CIK=0001318605',
    verification_status: 'verified',
    disclosure_tier: 'confirmed',
    publication_status: 'published',
    sort_order: 8,
    is_manual_override: 0,
    is_complete_position: 1,
    fetched_at: null,
    last_verified_at: '2026-11-12',
  },
  {
    id: 9,
    company_id: 'spacex',
    investor_name: 'Elon Musk',
    investor_type: 'Founder, CEO & Chief Engineer · Super-Voting Class B Controlling Shareholder',
    investor_category: 'individual_insider',
    filing_form: 'SEC IPO Registration / Beneficial Ownership Filing',
    ownership_percent: 'Major Stake · ~82% Voting Power (Class B)',
    shares_held: null,
    market_value_usd: null,
    shareholding_or_value:
      'Founder and controlling shareholder of publicly traded SpaceX (NASDAQ: SPCX). Holds a major ownership stake and retains roughly 82% of voting power through super-voting Class B shares while public investors trade Class A shares.',
    reporting_date: '2026-06-12',
    source_name: 'SEC EDGAR / Nasdaq SPCX Governance Disclosure (CIK 0001181412)',
    source_url: 'https://www.sec.gov/edgar/browse/?CIK=0001181412',
    verification_status: 'verified',
    disclosure_tier: 'confirmed',
    publication_status: 'published',
    sort_order: 1,
    is_manual_override: 0,
    is_complete_position: 0,
    fetched_at: null,
    last_verified_at: '2026-06-12',
  },
  {
    id: 10,
    company_id: 'spacex',
    investor_name: 'Alphabet Inc.',
    investor_type: 'Strategic Corporate Shareholder · Pre-IPO Institutional Backer',
    investor_category: 'disclosed_major_shareholder',
    filing_form: 'Corporate & Post-IPO Institutional Record',
    ownership_percent: 'Major Legacy Backer (Post-IPO Lockup Subject)',
    shares_held: null,
    market_value_usd: null,
    shareholding_or_value:
      'Long-term strategic corporate backer of SpaceX (NASDAQ: SPCX) that co-led the $1.0B 2015 financing round prior to SpaceX’s June 12, 2026 Nasdaq IPO.',
    reporting_date: '2026-06-12',
    source_name: 'SpaceX & Alphabet Public Disclosures (CIK 0001652044)',
    source_url: 'https://www.sec.gov/edgar/browse/?CIK=0001652044',
    verification_status: 'reported',
    disclosure_tier: 'historical',
    publication_status: 'published',
    sort_order: 2,
    is_manual_override: 0,
    is_complete_position: 0,
    fetched_at: null,
    last_verified_at: '2026-06-12',
  },
  {
    id: 11,
    company_id: 'spacex',
    investor_name: 'Fidelity Management & Research (FMR)',
    investor_type: 'Institutional Mutual Fund Shareholder · NASDAQ: SPCX Class A',
    investor_category: 'institutional_asset_manager',
    filing_form: 'SEC Mutual Fund & Post-IPO Institutional Filings',
    ownership_percent: 'Major Institutional Shareholder',
    shares_held: null,
    market_value_usd: null,
    shareholding_or_value:
      'Long-term institutional SpaceX shareholder (co-led 2015 round) holding SpaceX (NASDAQ: SPCX) positions across flagship mutual funds following the June 12, 2026 Nasdaq IPO.',
    reporting_date: '2026-06-12',
    source_name: 'SEC EDGAR Mutual Fund Filings (CIK 0000315066)',
    source_url: 'https://www.sec.gov/edgar/browse/?CIK=0000315066',
    verification_status: 'reported',
    disclosure_tier: 'indirect',
    publication_status: 'published',
    sort_order: 3,
    is_manual_override: 0,
    is_complete_position: 0,
    fetched_at: null,
    last_verified_at: '2026-06-12',
  },
  {
    id: 12,
    company_id: 'spacex',
    investor_name: 'Founders Fund',
    investor_type: 'Venture Capital · Early Institutional Backer (NASDAQ: SPCX)',
    investor_category: 'venture_capital',
    filing_form: 'Pre-IPO Institutional Holder Record',
    ownership_percent: 'Early Institutional Backer',
    shares_held: null,
    market_value_usd: null,
    shareholding_or_value:
      'First major venture institutional investor in SpaceX (2008), continuing through SpaceX’s June 12, 2026 Nasdaq Class A IPO (NASDAQ: SPCX) and upcoming post-IPO lockup releases.',
    reporting_date: '2026-06-12',
    source_name: 'Founders Fund Portfolio / SEC Filings',
    source_url: 'https://foundersfund.com',
    verification_status: 'reported',
    disclosure_tier: 'historical',
    publication_status: 'published',
    sort_order: 4,
    is_manual_override: 0,
    is_complete_position: 0,
    fetched_at: null,
    last_verified_at: '2026-06-12',
  },
  {
    id: 13,
    company_id: 'spacex',
    investor_name: 'Valor Equity Partners',
    investor_type: 'Growth Equity · Institutional Backer (NASDAQ: SPCX)',
    investor_category: 'private_institutional',
    filing_form: 'Pre-IPO Institutional Holder Record',
    ownership_percent: 'Early Institutional Backer',
    shares_held: null,
    market_value_usd: null,
    shareholding_or_value:
      'Long-standing institutional growth backer of SpaceX (NASDAQ: SPCX) led by Antonio Gracias through SpaceX’s June 12, 2026 Nasdaq IPO.',
    reporting_date: '2026-06-12',
    source_name: 'Valor Equity Partners Portfolio',
    source_url: 'https://www.valorep.com',
    verification_status: 'reported',
    disclosure_tier: 'historical',
    publication_status: 'published',
    sort_order: 5,
    is_manual_override: 0,
    is_complete_position: 0,
    fetched_at: null,
    last_verified_at: '2026-06-12',
  },
  {
    id: 14,
    company_id: 'spacex',
    investor_name: 'Gigafund',
    investor_type: 'Venture Capital · Early Institutional Backer (NASDAQ: SPCX)',
    investor_category: 'venture_capital',
    filing_form: 'Pre-IPO Institutional Holder Record',
    ownership_percent: 'Early Institutional Backer',
    shares_held: null,
    market_value_usd: null,
    shareholding_or_value:
      'Venture firm co-founded by Luke Nosek and Stephen Oskoui that backed SpaceX across multiple growth rounds ahead of the June 12, 2026 NASDAQ: SPCX public listing.',
    reporting_date: '2026-06-12',
    source_name: 'Gigafund Public Disclosure',
    source_url: 'https://www.gigafund.com',
    verification_status: 'reported',
    disclosure_tier: 'historical',
    publication_status: 'published',
    sort_order: 6,
    is_manual_override: 0,
    is_complete_position: 0,
    fetched_at: null,
    last_verified_at: '2026-06-12',
  },
  {
    id: 15,
    company_id: 'spacex',
    investor_name: 'Sequoia Capital',
    investor_type: 'Venture Capital · Institutional Shareholder (NASDAQ: SPCX)',
    investor_category: 'venture_capital',
    filing_form: 'Pre-IPO Institutional Holder Record',
    ownership_percent: 'Early Institutional Backer',
    shares_held: null,
    market_value_usd: null,
    shareholding_or_value:
      'Global venture capital institution participating in SpaceX pre-IPO growth rounds prior to its June 12, 2026 Nasdaq IPO (NASDAQ: SPCX).',
    reporting_date: '2026-06-12',
    source_name: 'Sequoia Capital Portfolio',
    source_url: 'https://www.sequoiacap.com',
    verification_status: 'reported',
    disclosure_tier: 'historical',
    publication_status: 'published',
    sort_order: 7,
    is_manual_override: 0,
    is_complete_position: 0,
    fetched_at: null,
    last_verified_at: '2026-06-12',
  },
  {
    id: 16,
    company_id: 'spacex',
    investor_name: 'Gwynne Shotwell',
    investor_type: 'President & Chief Operating Officer · Executive Insider',
    investor_category: 'individual_insider',
    filing_form: 'Corporate Governance & Executive Disclosure',
    ownership_percent: 'Executive Insider (Exact Stake Not Publicly Disclosed)',
    shares_held: null,
    market_value_usd: null,
    shareholding_or_value:
      'President and Chief Operating Officer of SpaceX since 2008 and one of its earliest executives (joined 2002). Exact beneficial shareholding percentage and share count are not publicly disclosed in standardized Form 13F filings.',
    reporting_date: '2026-06-12',
    source_name: 'SpaceX Corporate Leadership & SEC CIK 0001181412',
    source_url: 'https://www.sec.gov/edgar/browse/?CIK=0001181412',
    verification_status: 'reported',
    disclosure_tier: 'historical',
    publication_status: 'published',
    sort_order: 8,
    is_manual_override: 0,
    is_complete_position: 0,
    fetched_at: null,
    last_verified_at: '2026-06-12',
  },
  {
    id: 17,
    company_id: 'spacex',
    investor_name: 'Kimbal Musk',
    investor_type: 'Board Director · Direct Corporate Insider',
    investor_category: 'individual_insider',
    filing_form: 'Corporate Governance & Board Disclosure',
    ownership_percent: 'Board Director (Exact Stake Not Publicly Disclosed)',
    shares_held: null,
    market_value_usd: null,
    shareholding_or_value:
      'Long-standing member of the Board of Directors of SpaceX (alongside Tesla, Inc.). Exact personal SpaceX shareholding percentage is not publicly itemized in quarterly Form 13F filings.',
    reporting_date: '2026-06-12',
    source_name: 'SpaceX Governance Disclosures & SEC CIK 0001181412',
    source_url: 'https://www.sec.gov/edgar/browse/?CIK=0001181412',
    verification_status: 'reported',
    disclosure_tier: 'historical',
    publication_status: 'published',
    sort_order: 9,
    is_manual_override: 0,
    is_complete_position: 0,
    fetched_at: null,
    last_verified_at: '2026-06-12',
  },
];

const spacexValuationsStore: Array<{
  id: number;
  company_id: 'spacex';
  classification_code: 'A' | 'B' | 'C' | 'D' | 'E';
  classification_label: string;
  title: string;
  valuation_usd: number | null;
  share_price_usd: number | null;
  valuation_display: string;
  share_price_display: string;
  valuation_date: string;
  round_name: string;
  notes: string;
  source_name: string;
  source_url: string;
  verification_status: 'verified' | 'reported' | 'historical' | 'estimate' | 'not_disclosed';
  publication_status: 'published';
  is_manual_override: number;
  currency: string;
  is_official_disclosure: number;
  fetched_at: string | null;
  created_at: string;
  updated_at: string;
}> = [
  {
    id: 1,
    company_id: 'spacex',
    classification_code: 'D',
    classification_label: 'D. Historical Funding-Round Valuation',
    title: 'Alphabet & Fidelity Strategic Equity Round ($1.0B)',
    valuation_usd: 12000000000,
    share_price_usd: null,
    valuation_display: '$12.0B (Historical Round)',
    share_price_display: 'Not Publicly Disclosed',
    valuation_date: '2015-01-20',
    round_name: 'Primary Equity Financing (2015)',
    notes: 'Documented $1.0B private equity investment from Google (Alphabet) and Fidelity supporting satellite development.',
    source_name: 'SpaceX / Press Disclosure',
    source_url: 'https://www.spacex.com/updates/',
    verification_status: 'historical',
    publication_status: 'published',
    is_manual_override: 0,
    currency: 'USD',
    is_official_disclosure: 0,
    fetched_at: null,
    created_at: '2026-11-26T20:20:34Z',
    updated_at: '2026-11-26T20:20:34Z',
  },
  {
    id: 2,
    company_id: 'spacex',
    classification_code: 'D',
    classification_label: 'D. Historical Funding-Round Valuation',
    title: 'Primary Preferred Financing Round (~$46B Reported)',
    valuation_usd: 46000000000,
    share_price_usd: null,
    valuation_display: '$46.0B (Historical Round)',
    share_price_display: 'Not Publicly Disclosed',
    valuation_date: '2020-08-18',
    round_name: 'Series N Financing (SEC Form D)',
    notes: '$1.9B primary equity financing documented via SEC Regulation D Form D filing.',
    source_name: 'SEC EDGAR Reg D / Press Record',
    source_url: 'https://www.sec.gov/edgar/browse/?CIK=0001181412',
    verification_status: 'historical',
    publication_status: 'published',
    is_manual_override: 0,
    currency: 'USD',
    is_official_disclosure: 0,
    fetched_at: null,
    created_at: '2026-11-26T20:20:34Z',
    updated_at: '2026-11-26T20:20:34Z',
  },
  {
    id: 3,
    company_id: 'spacex',
    classification_code: 'D',
    classification_label: 'D. Historical Funding-Round Valuation',
    title: 'Primary Equity Financing (~$74B Pre-Split)',
    valuation_usd: 74000000000,
    share_price_usd: 419.99,
    valuation_display: '$74.0B (Historical Round)',
    share_price_display: '$419.99 (Pre-10:1 Split Historical)',
    valuation_date: '2021-02-16',
    round_name: 'February 2021 Equity Round',
    notes: 'Historical primary financing prior to SpaceX 10-for-1 stock split (~$42 post-split reference).',
    source_name: 'Reported Financing Filing',
    source_url: 'https://www.sec.gov/edgar/browse/?CIK=0001181412',
    verification_status: 'historical',
    publication_status: 'published',
    is_manual_override: 0,
    currency: 'USD',
    is_official_disclosure: 0,
    fetched_at: null,
    created_at: '2026-11-26T20:20:34Z',
    updated_at: '2026-11-26T20:20:34Z',
  },
  {
    id: 4,
    company_id: 'spacex',
    classification_code: 'B',
    classification_label: 'B. Reported Secondary-Market Valuation',
    title: 'Employee & Early-Investor Tender Offer (~$127B)',
    valuation_usd: 127000000000,
    share_price_usd: 70,
    valuation_display: '$127.0B (Secondary Tender)',
    share_price_display: '$70.00 (Tender Indication)',
    valuation_date: '2022-05-17',
    round_name: 'May 2022 Secondary Tender',
    notes: 'Reported secondary share tender offer following 10-for-1 split; private liquidity event, not a public exchange quote.',
    source_name: 'Financial Press Tender Reports',
    source_url: 'https://www.spacex.com/updates/',
    verification_status: 'reported',
    publication_status: 'published',
    is_manual_override: 0,
    currency: 'USD',
    is_official_disclosure: 0,
    fetched_at: null,
    created_at: '2026-11-26T20:20:34Z',
    updated_at: '2026-11-26T20:20:34Z',
  },
  {
    id: 5,
    company_id: 'spacex',
    classification_code: 'B',
    classification_label: 'B. Reported Secondary-Market Valuation',
    title: 'December 2023 Secondary Tender Offer (~$180B)',
    valuation_usd: 180000000000,
    share_price_usd: 97,
    valuation_display: '$180.0B (Secondary Tender)',
    share_price_display: '$97.00 (Tender Indication)',
    valuation_date: '2023-12-13',
    round_name: 'Dec 2023 Secondary Tender',
    notes: 'Reported insider/employee tender offer; restricted private transfer, not continuous market trading.',
    source_name: 'Financial Press Tender Reports',
    source_url: 'https://www.spacex.com/updates/',
    verification_status: 'reported',
    publication_status: 'published',
    is_manual_override: 0,
    currency: 'USD',
    is_official_disclosure: 0,
    fetched_at: null,
    created_at: '2026-11-26T20:20:34Z',
    updated_at: '2026-11-26T20:20:34Z',
  },
  {
    id: 6,
    company_id: 'spacex',
    classification_code: 'C',
    classification_label: 'C. Indicative Private Share-Price Estimate',
    title: 'December 2024 Secondary Tender Offer (~$350B)',
    valuation_usd: 350000000000,
    share_price_usd: 185,
    valuation_display: '$350.0B (Reported Secondary)',
    share_price_display: '$185.00 (Indicative Tender Price)',
    valuation_date: '2024-12-11',
    round_name: 'Dec 2024 Secondary Tender',
    notes: 'Historical pre-IPO tender agreement between SpaceX and institutional investors prior to the June 12, 2026 Nasdaq IPO.',
    source_name: 'Bloomberg / Reuters Historical Pre-IPO Tender',
    source_url: 'https://www.spacex.com/updates/',
    verification_status: 'historical',
    publication_status: 'published',
    is_manual_override: 0,
    currency: 'USD',
    is_official_disclosure: 0,
    fetched_at: null,
    created_at: '2026-11-26T20:20:34Z',
    updated_at: '2026-11-26T20:20:34Z',
  },
  {
    id: 7,
    company_id: 'spacex',
    classification_code: 'A',
    classification_label: 'A. Verified Public IPO Listing (NASDAQ: SPCX)',
    title: 'June 12, 2026 Record-Setting Nasdaq IPO (NASDAQ: SPCX · Nasdaq-100)',
    valuation_usd: 950000000000,
    share_price_usd: 135,
    valuation_display: 'Record-Setting Nasdaq IPO (Nasdaq-100)',
    share_price_display: '$135.00 (Class A IPO Price)',
    valuation_date: '2026-06-12',
    round_name: 'NASDAQ: SPCX Public IPO',
    notes:
      'SpaceX became a publicly traded company on June 12, 2026 offering Class A shares on the Nasdaq (NASDAQ: SPCX, Nasdaq-100). Elon Musk retains ~82% voting power via super-voting Class B shares.',
    source_name: 'Nasdaq / U.S. SEC EDGAR (CIK 0001181412)',
    source_url: 'https://www.sec.gov/edgar/browse/?CIK=0001181412',
    verification_status: 'verified',
    publication_status: 'published',
    is_manual_override: 0,
    currency: 'USD',
    is_official_disclosure: 1,
    fetched_at: null,
    created_at: '2026-06-12T13:30:00Z',
    updated_at: '2026-12-05T17:00:00Z',
  },
];

const researchReportsStore = [
  {
    id: 1,
    company_id: 'tesla' as const,
    title: 'SEC Form 13F Institutional Ownership vs. Schedule 13D/13G Disclosure Framework',
    report_type: 'Governance Brief',
    publication_date: '2025-01-15',
    summary:
      'Quarterly Form 13F-HR filings reflect long equity positions managed by institutional investment managers over $100M AUM and do not represent complete beneficial ownership under Section 13(d)/(g).',
    source_name: 'U.S. SEC EDGAR Guidance',
    source_url: 'https://www.sec.gov/divisions/investment/13ffaq',
    verification_status: 'verified' as const,
    publication_status: 'published' as const,
    is_manual_override: 0,
    created_at: '2026-11-26T20:20:34Z',
  },
  {
    id: 2,
    company_id: 'spacex' as const,
    title: 'SpaceX (NASDAQ: SPCX) Post-IPO Governance, xAI Acquisition & Lockup Outlook',
    report_type: 'Public Equity Brief',
    publication_date: '2026-06-15',
    summary:
      'SpaceX went public on June 12, 2026 on the Nasdaq under ticker SPCX (Nasdaq-100), offering Class A shares while Elon Musk retains roughly 82% voting power through super-voting Class B shares. Key post-IPO catalysts include integration of the 2026 xAI acquisition, upcoming lockup share releases, and reported merger discussions involving Tesla.',
    source_name: 'ORBITINVEST Research Standard',
    source_url: 'https://www.sec.gov/edgar/browse/?CIK=0001181412',
    verification_status: 'verified' as const,
    publication_status: 'published' as const,
    is_manual_override: 0,
    created_at: '2026-06-15T12:00:00Z',
  },
];

// Historical pre-IPO milestones combined with June 12, 2026 Nasdaq IPO listing anchor
function buildSpacexHistoricalMilestoneSeries(): TeslaSeriesPoint[] {
  return [
    { datetime: '2021-02-16', open: 42.0, high: 42.0, low: 42.0, close: 42.0, volume: 0, isEstimatedOrPreIpo: true },
    { datetime: '2022-05-17', open: 70.0, high: 70.0, low: 70.0, close: 70.0, volume: 0, isEstimatedOrPreIpo: true },
    { datetime: '2023-12-13', open: 97.0, high: 97.0, low: 97.0, close: 97.0, volume: 0, isEstimatedOrPreIpo: true },
    { datetime: '2024-12-11', open: 185.0, high: 185.0, low: 185.0, close: 185.0, volume: 0, isEstimatedOrPreIpo: true },
    { datetime: '2026-06-12', open: 135.0, high: 135.0, low: 135.0, close: 135.0, volume: 0, isEstimatedOrPreIpo: false },
  ];
}

const DOCUMENTED_SPACEX_HISTORY_SERIES = buildSpacexHistoricalMilestoneSeries();

function buildSpacexPublicUnavailablePayload(reasonNote?: string): TeslaMarketPayload {
  const series = DOCUMENTED_SPACEX_HISTORY_SERIES;
  return {
    quote: {
      configured: Boolean((process.env.TWELVE_DATA_API_KEY || '').trim()),
      provider: 'Twelve Data (NASDAQ: SPCX)',
      symbol: 'SPCX',
      exchange: 'NASDAQ',
      currency: 'USD',
      price: null,
      open: null,
      high: null,
      low: null,
      previousClose: null,
      change: null,
      percentChange: null,
      volume: null,
      marketCap: null,
      sharesOutstanding: shareInfoStore[1].shares_outstanding,
      fiftyTwoWeekHigh: null,
      fiftyTwoWeekLow: null,
      ipoPrice: 135.0,
      ipoDate: '2026-06-12',
      marketStatus: 'Quote Temporarily Unavailable',
      isMarketOpen: false,
      isStale: true,
      staleReason:
        reasonNote ||
        'Awaiting live verified NASDAQ: SPCX market quote from Twelve Data.',
      fetchedAt: null,
      providerTimestamp: '2026-06-12',
      sourceAttribution: 'NASDAQ: SPCX (Nasdaq-100 · IPO Jun 12, 2026 Class A Shares)',
      dataMode: 'unconfigured',
      dataDelayLabel: 'Awaiting Live Quote',
      note:
        reasonNote ||
        'SpaceX trades publicly on the Nasdaq under ticker SPCX (Class A shares, Nasdaq-100, IPO June 12, 2026). Live quote refreshes automatically when Twelve Data returns NASDAQ: SPCX trading bars.',
    },
    series,
  };
}

function buildTeslaUnavailablePayload(reasonNote: string): TeslaMarketPayload {
  return {
    quote: {
      configured: Boolean((process.env.TWELVE_DATA_API_KEY || '').trim()),
      provider: 'Twelve Data (NASDAQ: TSLA)',
      symbol: 'TSLA',
      exchange: 'NASDAQ',
      currency: 'USD',
      price: null,
      open: null,
      high: null,
      low: null,
      previousClose: null,
      change: null,
      percentChange: null,
      volume: null,
      marketCap: null,
      sharesOutstanding: shareInfoStore[0].shares_outstanding,
      fiftyTwoWeekHigh: null,
      fiftyTwoWeekLow: null,
      ipoPrice: 1.13,
      ipoDate: '2010-06-29',
      marketStatus: 'Quote Temporarily Unavailable',
      isMarketOpen: false,
      isStale: true,
      staleReason: reasonNote,
      fetchedAt: null,
      providerTimestamp: null,
      sourceAttribution: 'NASDAQ: TSLA Market Feed (Awaiting Verified Quote)',
      dataMode: 'unconfigured',
      dataDelayLabel: 'Feed Unavailable',
      note: reasonNote,
    },
    series: [],
  };
}

function loadPersistedMarketCache(): {
  teslaMarket?: TeslaMarketPayload;
  spacexMarket?: TeslaMarketPayload;
} | null {
  try {
    if (!fs.existsSync(MARKET_CACHE_FILE)) return null;
    const raw = fs.readFileSync(MARKET_CACHE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as {
      teslaMarket?: TeslaMarketPayload;
      spacexMarket?: TeslaMarketPayload;
    };
    return {
      teslaMarket: parsed.teslaMarket,
      spacexMarket: parsed.spacexMarket,
    };
  } catch {
    return null;
  }
}

function savePersistedMarketCache(): void {
  try {
    const dir = path.dirname(MARKET_CACHE_FILE);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(
      MARKET_CACHE_FILE,
      JSON.stringify(
        {
          savedAt: new Date().toISOString(),
          teslaMarket: teslaMarketCache,
          spacexMarket: spacexMarketCache,
        },
        null,
        2
      ),
      'utf8'
    );
  } catch {
    // Non-fatal disk cache write failure
  }
}

const persistedSnapshot = loadPersistedMarketCache();

let teslaMarketCache: TeslaMarketPayload =
  persistedSnapshot?.teslaMarket &&
  persistedSnapshot.teslaMarket.quote?.price !== null &&
  Array.isArray(persistedSnapshot.teslaMarket.series) &&
  persistedSnapshot.teslaMarket.series.length >= 20
    ? {
        ...persistedSnapshot.teslaMarket,
        quote: {
          ...persistedSnapshot.teslaMarket.quote,
          configured: Boolean((process.env.TWELVE_DATA_API_KEY || '').trim()),
        },
      }
    : buildTeslaUnavailablePayload(
        (process.env.TWELVE_DATA_API_KEY || '').trim()
          ? 'Synchronizing verified NASDAQ: TSLA quote with Twelve Data.'
          : 'Live NASDAQ: TSLA sync requires TWELVE_DATA_API_KEY; no verified snapshot currently available.'
      );

let spacexMarketCache: TeslaMarketPayload =
  persistedSnapshot?.spacexMarket &&
  persistedSnapshot.spacexMarket.quote?.symbol === 'SPCX' &&
  persistedSnapshot.spacexMarket.quote?.price !== null &&
  Array.isArray(persistedSnapshot.spacexMarket.series) &&
  persistedSnapshot.spacexMarket.series.length >= 5
    ? {
        ...persistedSnapshot.spacexMarket,
        quote: {
          ...persistedSnapshot.spacexMarket.quote,
          symbol: 'SPCX',
          exchange: 'NASDAQ',
          ipoPrice: 135.0,
          ipoDate: '2026-06-12',
          configured: Boolean((process.env.TWELVE_DATA_API_KEY || '').trim()),
        },
      }
    : buildSpacexPublicUnavailablePayload();

// Per-(symbol, range) cached OHLCV time series to protect Twelve Data daily & per-minute limits
const rangeSeriesCache = new Map<string, { payload: MarketRangeSeriesPayload; expiresAt: number }>();

let teslaSecCache: SecFilingsPayload = {
  provider: 'U.S. SEC EDGAR',
  cik: TESLA_CIK,
  entityName: 'Tesla, Inc.',
  fetchedAt: null,
  error: null,
  filings: [],
};

let spacexSecCache: SecFilingsPayload = {
  provider: 'U.S. SEC EDGAR (SpaceX CIK 0001181412)',
  cik: SPACEX_CIK,
  entityName: 'Space Exploration Technologies Corp.',
  fetchedAt: null,
  error: null,
  filings: [],
};

let currencyRatesStore = [
  {
    id: 1,
    base_currency: 'USD',
    quote_currency: 'USD',
    rate: 1,
    provider_id: 'frankfurter_fx',
    provider_timestamp: new Date().toISOString().slice(0, 10),
    fetched_at: new Date().toISOString(),
    is_stale: 0,
    stale_reason: null as string | null,
  },
];

let currencyRateHistoryStore: Array<{
  base_currency: string;
  quote_currency: string;
  rate_date: string;
  rate: number;
  provider_id: string;
}> = [];

const investorOwnershipHistoryStore: Array<{
  id: number;
  investor_id: number | null;
  company_id: 'tesla' | 'spacex';
  investor_name: string;
  reporting_date: string;
  filing_form: string;
  accession_number: string;
  shares_held: number | null;
  shares_delta: number | null;
  ownership_percent: string;
  disclosure_tier: 'confirmed' | 'historical' | 'indirect' | 'unverified';
  source_url: string;
}> = [
  {
    id: 1,
    investor_id: 1,
    company_id: 'tesla',
    investor_name: 'Elon Musk',
    reporting_date: '2026-09-30',
    filing_form: 'DEF 14A / Form 4',
    accession_number: '0001318605-26-000114',
    shares_held: 411062076,
    shares_delta: 0,
    ownership_percent: '12.8%',
    disclosure_tier: 'confirmed',
    source_url: 'https://www.sec.gov/edgar/browse/?CIK=0001318605',
  },
  {
    id: 2,
    investor_id: 1,
    company_id: 'tesla',
    investor_name: 'Elon Musk',
    reporting_date: '2025-12-31',
    filing_form: 'Schedule 13G/A',
    accession_number: '0001318605-26-000019',
    shares_held: 411062076,
    shares_delta: 0,
    ownership_percent: '12.9%',
    disclosure_tier: 'confirmed',
    source_url: 'https://www.sec.gov/edgar/browse/?CIK=0001318605',
  },
  {
    id: 3,
    investor_id: 2,
    company_id: 'tesla',
    investor_name: 'The Vanguard Group, Inc.',
    reporting_date: '2026-09-30',
    filing_form: '13F-HR',
    accession_number: '0000102909-26-000412',
    shares_held: 237540000,
    shares_delta: 3820000,
    ownership_percent: '7.4%',
    disclosure_tier: 'confirmed',
    source_url: 'https://www.sec.gov/edgar/browse/?CIK=0000102909',
  },
  {
    id: 4,
    investor_id: 2,
    company_id: 'tesla',
    investor_name: 'The Vanguard Group, Inc.',
    reporting_date: '2026-06-30',
    filing_form: '13F-HR',
    accession_number: '0000102909-26-000291',
    shares_held: 233720000,
    shares_delta: 2140000,
    ownership_percent: '7.3%',
    disclosure_tier: 'confirmed',
    source_url: 'https://www.sec.gov/edgar/browse/?CIK=0000102909',
  },
  {
    id: 5,
    investor_id: 3,
    company_id: 'tesla',
    investor_name: 'BlackRock, Inc.',
    reporting_date: '2026-09-30',
    filing_form: '13F-HR',
    accession_number: '0001364742-26-000510',
    shares_held: 195810000,
    shares_delta: 1950000,
    ownership_percent: '6.1%',
    disclosure_tier: 'confirmed',
    source_url: 'https://www.sec.gov/edgar/browse/?CIK=0001364742',
  },
  {
    id: 6,
    investor_id: 4,
    company_id: 'tesla',
    investor_name: 'State Street Corporation',
    reporting_date: '2026-09-30',
    filing_form: '13F-HR',
    accession_number: '0000093751-26-000318',
    shares_held: 125190000,
    shares_delta: 890000,
    ownership_percent: '3.9%',
    disclosure_tier: 'confirmed',
    source_url: 'https://www.sec.gov/edgar/browse/?CIK=0000093751',
  },
  {
    id: 7,
    investor_id: 5,
    company_id: 'tesla',
    investor_name: 'Fidelity Management & Research (FMR)',
    reporting_date: '2026-09-30',
    filing_form: '13F-HR',
    accession_number: '0000315066-26-000284',
    shares_held: 115560000,
    shares_delta: 4120000,
    ownership_percent: '3.6%',
    disclosure_tier: 'confirmed',
    source_url: 'https://www.sec.gov/edgar/browse/?CIK=0000315066',
  },
  {
    id: 8,
    investor_id: 9,
    company_id: 'spacex',
    investor_name: 'Elon Musk',
    reporting_date: '2026-06-12',
    filing_form: 'Nasdaq IPO Registration / Class B Super-Voting Control',
    accession_number: 'CIK-0001181412-IPO-2026',
    shares_held: null,
    shares_delta: null,
    ownership_percent: 'Major Stake · ~82% Voting Power (Class B)',
    disclosure_tier: 'confirmed',
    source_url: 'https://www.sec.gov/edgar/browse/?CIK=0001181412',
  },
  {
    id: 9,
    investor_id: 10,
    company_id: 'spacex',
    investor_name: 'Alphabet Inc.',
    reporting_date: '2015-01-20',
    filing_form: 'Historical $1.0B Strategic Financing Round',
    accession_number: 'SPACEX-2015-SERIES-STRATEGIC',
    shares_held: null,
    shares_delta: null,
    ownership_percent: 'Co-Lead Backer (Historical Round)',
    disclosure_tier: 'historical',
    source_url: 'https://www.sec.gov/edgar/browse/?CIK=0001652044',
  },
  {
    id: 10,
    investor_id: 11,
    company_id: 'spacex',
    investor_name: 'Fidelity Management & Research (FMR)',
    reporting_date: '2015-01-20',
    filing_form: 'Historical $1.0B Co-Lead & Mutual Fund Holdings',
    accession_number: 'FMR-SPACEX-2015-COLEAD',
    shares_held: null,
    shares_delta: null,
    ownership_percent: 'Co-Lead Institutional Backer',
    disclosure_tier: 'historical',
    source_url: 'https://www.sec.gov/edgar/browse/?CIK=0000315066',
  },
  {
    id: 11,
    investor_id: 12,
    company_id: 'spacex',
    investor_name: 'Founders Fund',
    reporting_date: '2008-08-04',
    filing_form: 'Early Venture Institutional Financing',
    accession_number: 'FF-SPACEX-2008-EARLY',
    shares_held: null,
    shares_delta: null,
    ownership_percent: 'First Major Venture Backer',
    disclosure_tier: 'historical',
    source_url: 'https://foundersfund.com',
  },
  {
    id: 12,
    investor_id: 16,
    company_id: 'spacex',
    investor_name: 'Gwynne Shotwell',
    reporting_date: '2008-01-01',
    filing_form: 'Appointed President & Chief Operating Officer',
    accession_number: 'SPACEX-EXEC-COO-2008',
    shares_held: null,
    shares_delta: null,
    ownership_percent: 'Executive Leadership Milestone',
    disclosure_tier: 'historical',
    source_url: 'https://www.sec.gov/edgar/browse/?CIK=0001181412',
  },
  {
    id: 13,
    investor_id: 7,
    company_id: 'tesla',
    investor_name: 'Robyn Denholm',
    reporting_date: '2026-10-15',
    filing_form: 'Form 4 / DEF 14A',
    accession_number: '0001318605-26-000142',
    shares_held: 642000,
    shares_delta: null,
    ownership_percent: '0.02%',
    disclosure_tier: 'confirmed',
    source_url: 'https://www.sec.gov/edgar/browse/?CIK=0001318605',
  },
  {
    id: 14,
    investor_id: 8,
    company_id: 'tesla',
    investor_name: 'Kimbal Musk',
    reporting_date: '2026-10-08',
    filing_form: 'Form 4 / DEF 14A',
    accession_number: '0001318605-26-000138',
    shares_held: 1528420,
    shares_delta: null,
    ownership_percent: '0.05%',
    disclosure_tier: 'confirmed',
    source_url: 'https://www.sec.gov/edgar/browse/?CIK=0001318605',
  },
];

// ==================== LIVE EXTERNAL SYNC HANDLERS ====================

export async function fetchAndCacheTeslaMarket(force = false): Promise<TeslaMarketPayload> {
  const apiKey = (process.env.TWELVE_DATA_API_KEY || '').trim();
  if (!apiKey) {
    providersState.twelve_data.status = 'unconfigured';
    providersState.twelve_data.config_present = 0;
    return teslaMarketCache;
  }
  if (!force && Date.now() < twelveDataQuotaBlockedUntil && teslaMarketCache.series.length > 0) {
    return teslaMarketCache;
  }
  if (!force && teslaMarketCache.quote.fetchedAt && teslaMarketCache.quote.price !== null && !teslaMarketCache.quote.isStale) {
    const age = Date.now() - new Date(teslaMarketCache.quote.fetchedAt).getTime();
    if (Number.isFinite(age) && age < 5 * 60_000) return teslaMarketCache;
  }
  if (!acquireJobLock('market_TSLA', 45_000)) {
    return teslaMarketCache;
  }

  try {
    if (!checkAndConsumeProviderQuota('twelve_data')) {
      return teslaMarketCache;
    }

    const [quoteRes, seriesRes] = await Promise.all([
      fetchWithRetry(
        `https://api.twelvedata.com/quote?symbol=TSLA&exchange=NASDAQ`,
        { headers: { Authorization: `apikey ${apiKey}` } }
      ),
      fetchWithRetry(
        `https://api.twelvedata.com/time_series?symbol=TSLA&exchange=NASDAQ&interval=1day&outputsize=260`,
        { headers: { Authorization: `apikey ${apiKey}` } }
      ),
    ]);

    const quoteJson = (await quoteRes.json()) as Record<string, unknown>;
    const seriesJson = (await seriesRes.json()) as Record<string, unknown>;

    if (!quoteRes.ok || quoteJson.status === 'error' || !quoteJson.close) {
      throw new Error(String(quoteJson.message || `Twelve Data HTTP ${quoteRes.status}`));
    }

    // Strict ticker, exchange, and company identity validation for NASDAQ: TSLA
    const returnedSymbol = String(quoteJson.symbol || '').trim().toUpperCase();
    const returnedExchange = String(quoteJson.exchange || '').trim().toUpperCase();
    const returnedName = String(quoteJson.name || '').trim().toLowerCase();
    if (returnedSymbol !== 'TSLA') {
      throw new Error(`Twelve Data ticker mismatch: expected TSLA, got '${returnedSymbol || 'empty'}'.`);
    }
    if (!returnedExchange || !returnedExchange.includes('NASDAQ')) {
      throw new Error(`Twelve Data exchange mismatch for TSLA: got '${returnedExchange || 'empty'}'.`);
    }
    if (returnedName && !returnedName.includes('tesla')) {
      throw new Error(`Twelve Data company identity mismatch for TSLA: got '${returnedName}'.`);
    }

    const num = (v: unknown): number | null => {
      const parsed = Number(v);
      return Number.isFinite(parsed) ? parsed : null;
    };

    const price = num(quoteJson.close);
    if (price === null || price <= 0) {
      throw new Error('Twelve Data returned an invalid non-positive TSLA price.');
    }
    const sharesOutstanding = teslaMarketCache.quote.sharesOutstanding || shareInfoStore[0].shares_outstanding;
    const apiMarketCap = num(quoteJson.market_cap);
    const marketCap =
      apiMarketCap && apiMarketCap > 0
        ? apiMarketCap
        : sharesOutstanding
          ? price * sharesOutstanding
          : null;

    const fiftyTwoWeekObj = (quoteJson.fifty_two_week || {}) as Record<string, unknown>;

    const rawValues = Array.isArray(seriesJson.values)
      ? (seriesJson.values as Array<Record<string, unknown>>)
      : [];

    const series: TeslaSeriesPoint[] = rawValues
      .map((item) => ({
        datetime: String(item.datetime || '').slice(0, 10),
        open: Number(item.open) || 0,
        high: Number(item.high) || 0,
        low: Number(item.low) || 0,
        close: Number(item.close) || 0,
        volume: Math.max(0, Math.round(Number(item.volume) || 0)),
      }))
      .filter((pt) => Boolean(pt.datetime) && Number.isFinite(pt.close) && pt.close > 0)
      .reverse();

    const series52High = series.length ? Math.max(...series.map((p) => p.high)) : null;
    const series52Low = series.length ? Math.min(...series.map((p) => p.low)) : null;
    const fiftyTwoWeekHigh = num(fiftyTwoWeekObj.high) ?? series52High;
    const fiftyTwoWeekLow = num(fiftyTwoWeekObj.low) ?? series52Low;

    const fetchedAt = new Date().toISOString();
    const isMarketOpen = Boolean(quoteJson.is_market_open);

    teslaMarketCache = {
      quote: {
        configured: true,
        provider: 'Twelve Data',
        symbol: 'TSLA',
        exchange: returnedExchange,
        currency: String(quoteJson.currency || 'USD'),
        price,
        open: num(quoteJson.open),
        high: num(quoteJson.high),
        low: num(quoteJson.low),
        previousClose: num(quoteJson.previous_close),
        change: num(quoteJson.change),
        percentChange: num(quoteJson.percent_change),
        volume: num(quoteJson.volume),
        marketCap,
        sharesOutstanding,
        fiftyTwoWeekHigh,
        fiftyTwoWeekLow,
        ipoPrice: 1.13,
        ipoDate: '2010-06-29',
        marketStatus: isMarketOpen ? 'Market Open' : 'Market Closed / After Hours',
        isMarketOpen,
        isStale: false,
        staleReason: null,
        fetchedAt,
        providerTimestamp: String(quoteJson.datetime || fetchedAt.slice(0, 10)),
        sourceAttribution: `Twelve Data (${returnedExchange}: TSLA) · ${fetchedAt}`,
        dataMode: isMarketOpen ? 'live' : 'delayed',
        dataDelayLabel: isMarketOpen ? 'Live Market Feed' : 'End-of-Day / Delayed Quote',
        note: `Verified ${returnedExchange}: TSLA quote via Twelve Data (Provider: ${String(quoteJson.datetime || fetchedAt.slice(0, 10))}).`,
      },
      series: series.length > 0 ? series : teslaMarketCache.series,
    };

    providersState.twelve_data.status = 'active';
    providersState.twelve_data.config_present = 1;
    providersState.twelve_data.last_success_at = fetchedAt;
    providersState.twelve_data.last_error_message = null;
    twelveDataQuotaBlockedUntil = 0;
    savePersistedMarketCache();
    emitIntelligenceUpdated('market:TSLA');
    return teslaMarketCache;
  } catch (err) {
    const msg = sanitizeExternalErrorMessage(err instanceof Error ? err.message : 'Market feed unavailable');
    if (/api credits|rate limit|daily limit/i.test(msg)) {
      twelveDataQuotaBlockedUntil = Date.now() + 15 * 60_000;
    }
    providersState.twelve_data.status = 'degraded';
    providersState.twelve_data.last_error_at = new Date().toISOString();
    providersState.twelve_data.last_error_message = msg;
    if (teslaMarketCache.quote.price !== null) {
      teslaMarketCache.quote.isStale = true;
      teslaMarketCache.quote.staleReason = msg;
      teslaMarketCache.quote.marketStatus = 'Stale (Cached)';
    }
    return teslaMarketCache;
  } finally {
    releaseJobLock('market_TSLA');
  }
}

export async function fetchAndCacheSpaceXMarket(force = false): Promise<TeslaMarketPayload> {
  const apiKey = (process.env.TWELVE_DATA_API_KEY || '').trim();
  if (!apiKey) {
    return spacexMarketCache;
  }
  if (!force && Date.now() < twelveDataQuotaBlockedUntil && spacexMarketCache.series.length > 0) {
    return spacexMarketCache;
  }
  if (!force && spacexMarketCache.quote.fetchedAt && spacexMarketCache.quote.price !== null && !spacexMarketCache.quote.isStale) {
    const age = Date.now() - new Date(spacexMarketCache.quote.fetchedAt).getTime();
    if (Number.isFinite(age) && age < 5 * 60_000) return spacexMarketCache;
  }
  if (!acquireJobLock('market_SPCX', 45_000)) {
    return spacexMarketCache;
  }

  try {
    if (!checkAndConsumeProviderQuota('twelve_data')) {
      return spacexMarketCache;
    }
    const [quoteRes, seriesRes] = await Promise.all([
      fetchWithRetry(
        'https://api.twelvedata.com/quote?symbol=SPCX&exchange=NASDAQ',
        { headers: { Authorization: `apikey ${apiKey}` } },
        1,
        10_000
      ),
      fetchWithRetry(
        'https://api.twelvedata.com/time_series?symbol=SPCX&exchange=NASDAQ&interval=1day&outputsize=180',
        { headers: { Authorization: `apikey ${apiKey}` } },
        1,
        10_000
      ),
    ]);

    const quoteJson = (await quoteRes.json()) as Record<string, unknown>;
    const seriesJson = (await seriesRes.json()) as Record<string, unknown>;
    if (!quoteRes.ok || quoteJson.status === 'error') {
      throw new Error(String(quoteJson.message || `Twelve Data HTTP ${quoteRes.status}`));
    }

    const num = (v: unknown): number | null => {
      const parsed = Number(v);
      return Number.isFinite(parsed) ? parsed : null;
    };

    const price = num(quoteJson.close);
    if (price === null || price <= 0) {
      throw new Error('Twelve Data returned an invalid non-positive SPCX price.');
    }

    const rawValues = Array.isArray(seriesJson.values)
      ? (seriesJson.values as Array<Record<string, unknown>>)
      : [];

    const series: TeslaSeriesPoint[] = rawValues
      .map((item) => ({
        datetime: String(item.datetime || '').slice(0, 10),
        open: Number(item.open) || 0,
        high: Number(item.high) || 0,
        low: Number(item.low) || 0,
        close: Number(item.close) || 0,
        volume: Math.max(0, Math.round(Number(item.volume) || 0)),
      }))
      .filter((pt) => Boolean(pt.datetime) && Number.isFinite(pt.close) && pt.close > 0)
      .reverse();

    const fiftyTwoWeekObj = (quoteJson.fifty_two_week || {}) as Record<string, unknown>;
    const seriesHigh = series.length ? Math.max(...series.map((p) => p.high)) : null;
    const seriesLow = series.length ? Math.min(...series.map((p) => p.low)) : null;
    const fetchedAt = new Date().toISOString();
    const isMarketOpen = Boolean(quoteJson.is_market_open);

    spacexMarketCache = {
      quote: {
        configured: true,
        provider: 'Twelve Data',
        symbol: 'SPCX',
        exchange: 'NASDAQ',
        currency: String(quoteJson.currency || 'USD'),
        price,
        open: num(quoteJson.open),
        high: num(quoteJson.high),
        low: num(quoteJson.low),
        previousClose: num(quoteJson.previous_close),
        change: num(quoteJson.change),
        percentChange: num(quoteJson.percent_change),
        volume: num(quoteJson.volume),
        marketCap: num(quoteJson.market_cap),
        sharesOutstanding: shareInfoStore[1].shares_outstanding,
        fiftyTwoWeekHigh: num(fiftyTwoWeekObj.high) ?? seriesHigh,
        fiftyTwoWeekLow: num(fiftyTwoWeekObj.low) ?? seriesLow,
        ipoPrice: 135.0,
        ipoDate: '2026-06-12',
        marketStatus: isMarketOpen ? 'Market Open' : 'Market Closed / After Hours',
        isMarketOpen,
        isStale: false,
        staleReason: null,
        fetchedAt,
        providerTimestamp: String(quoteJson.datetime || fetchedAt.slice(0, 10)),
        sourceAttribution: `Twelve Data (NASDAQ: SPCX · Nasdaq-100) · ${fetchedAt}`,
        dataMode: isMarketOpen ? 'live' : 'delayed',
        dataDelayLabel: isMarketOpen ? 'Live Market Feed' : 'End-of-Day / Delayed Quote',
        note: `Verified NASDAQ: SPCX Class A quote via Twelve Data (IPO June 12, 2026 · Nasdaq-100).`,
      },
      series: series.length > 0 ? series : spacexMarketCache.series,
    };

    savePersistedMarketCache();
    emitIntelligenceUpdated('market:SPCX');
    return spacexMarketCache;
  } catch (err) {
    const msg = sanitizeExternalErrorMessage(err instanceof Error ? err.message : 'NASDAQ: SPCX feed unavailable');
    if (spacexMarketCache.quote.price !== null) {
      spacexMarketCache.quote.isStale = true;
      spacexMarketCache.quote.staleReason = msg;
      spacexMarketCache.quote.marketStatus = 'Stale (Cached)';
    }
    return spacexMarketCache;
  } finally {
    releaseJobLock('market_SPCX');
  }
}

const RANGE_INTERVAL_MAP: Record<MarketTimeframe, { interval: string; outputsize: number; cacheTtlMs: number }> = {
  '1D': { interval: '15min', outputsize: 32, cacheTtlMs: 90_000 },
  '1W': { interval: '1h', outputsize: 42, cacheTtlMs: 120_000 },
  '1M': { interval: '1day', outputsize: 23, cacheTtlMs: 180_000 },
  '3M': { interval: '1day', outputsize: 66, cacheTtlMs: 180_000 },
  '6M': { interval: '1day', outputsize: 132, cacheTtlMs: 240_000 },
  '1Y': { interval: '1day', outputsize: 252, cacheTtlMs: 300_000 },
  'ALL': { interval: '1week', outputsize: 260, cacheTtlMs: 600_000 },
};

function sliceSeriesForRange(
  symbol: 'TSLA' | 'SPCX',
  dailySeries: TeslaSeriesPoint[],
  range: MarketTimeframe
): TeslaSeriesPoint[] {
  if (!dailySeries.length) return [];
  if (symbol === 'SPCX' && range === 'ALL') {
    const preIpo = DOCUMENTED_SPACEX_HISTORY_SERIES.filter((p) => p.isEstimatedOrPreIpo);
    const postIpo = dailySeries.filter((p) => !p.isEstimatedOrPreIpo);
    return postIpo.length > 0 ? [...preIpo, ...postIpo] : dailySeries;
  }
  if (range === '1D') return dailySeries.slice(-5);
  if (range === '1W') return dailySeries.slice(-10);
  if (range === '1M') return dailySeries.slice(-22);
  if (range === '3M') return dailySeries.slice(-65);
  if (range === '6M') return dailySeries.slice(-130);
  if (range === '1Y') return dailySeries.slice(-252);
  return dailySeries;
}

export async function fetchMarketSeriesByRange(
  symbol: 'TSLA' | 'SPCX',
  range: MarketTimeframe
): Promise<MarketRangeSeriesPayload> {
  const cacheKey = `${symbol}:${range}`;
  const existing = rangeSeriesCache.get(cacheKey);
  if (existing && Date.now() < existing.expiresAt) {
    return existing.payload;
  }

  // Ensure base quote is populated first
  if (symbol === 'TSLA' && !teslaMarketCache.quote.fetchedAt && teslaMarketCache.quote.configured) {
    await fetchAndCacheTeslaMarket(false);
  }
  if (symbol === 'SPCX' && !spacexMarketCache.quote.fetchedAt && spacexMarketCache.quote.configured) {
    await fetchAndCacheSpaceXMarket(false);
  }

  const basePayload = symbol === 'TSLA' ? teslaMarketCache : spacexMarketCache;
  const spec = RANGE_INTERVAL_MAP[range];
  const apiKey = (process.env.TWELVE_DATA_API_KEY || '').trim();

  const canQueryLiveRange =
    Boolean(apiKey) &&
    Date.now() >= twelveDataQuotaBlockedUntil &&
    ['1D', '1W', 'ALL'].includes(range);

  if (canQueryLiveRange && checkAndConsumeProviderQuota('twelve_data')) {
    try {
      const res = await fetchWithRetry(
        `https://api.twelvedata.com/time_series?symbol=${symbol}&exchange=NASDAQ&interval=${spec.interval}&outputsize=${spec.outputsize}`,
        { headers: { Authorization: `apikey ${apiKey}` } },
        1,
        10_000
      );
      const json = (await res.json()) as Record<string, unknown>;
      const rawValues = Array.isArray(json.values) ? (json.values as Array<Record<string, unknown>>) : [];
      if (res.ok && json.status !== 'error' && rawValues.length >= 2) {
        const series: TeslaSeriesPoint[] = rawValues
          .map((item) => ({
            datetime: String(item.datetime || ''),
            open: Number(item.open) || 0,
            high: Number(item.high) || 0,
            low: Number(item.low) || 0,
            close: Number(item.close) || 0,
            volume: Math.max(0, Math.round(Number(item.volume) || 0)),
          }))
          .filter((pt) => Boolean(pt.datetime) && Number.isFinite(pt.close) && pt.close > 0)
          .reverse();

        const payload: MarketRangeSeriesPayload = {
          symbol,
          exchange: 'NASDAQ',
          range,
          interval: spec.interval,
          provider: 'Twelve Data',
          dataMode: basePayload.quote.isMarketOpen && range === '1D' ? 'live' : 'historical',
          dataLabel:
            range === '1D' && basePayload.quote.isMarketOpen
              ? 'Live Intraday · Twelve Data'
              : `Twelve Data Historical (${spec.interval})`,
          fetchedAt: new Date().toISOString(),
          isStale: false,
          note: `Twelve Data NASDAQ:${symbol} ${range} (${spec.interval})`,
          quote: basePayload.quote,
          series,
        };
        rangeSeriesCache.set(cacheKey, { payload, expiresAt: Date.now() + spec.cacheTtlMs });
        return payload;
      }
    } catch {
      // fall back safely to cached daily slice
    }
  }

  const sliced = sliceSeriesForRange(symbol, basePayload.series, range);
  const payload: MarketRangeSeriesPayload = {
    symbol,
    exchange: 'NASDAQ',
    range,
    interval: spec.interval,
    provider: basePayload.quote.provider,
    dataMode: basePayload.quote.dataMode || 'delayed',
    dataLabel:
      basePayload.quote.isMarketOpen
        ? 'Live / Delayed · Twelve Data'
        : `Verified NASDAQ: ${symbol} Daily Series (${range})`,
    fetchedAt: basePayload.quote.fetchedAt || new Date().toISOString(),
    isStale: Boolean(basePayload.quote.isStale),
    note: basePayload.quote.note,
    quote: basePayload.quote,
    series: sliced,
  };
  rangeSeriesCache.set(cacheKey, { payload, expiresAt: Date.now() + 10 * 60_000 });
  return payload;
}

export function getCachedSpaceXMarketSync(): TeslaMarketPayload {
  return spacexMarketCache;
}

export function getMarketFeedStatusReport() {
  const apiKeyConfigured = Boolean((process.env.TWELVE_DATA_API_KEY || '').trim());
  return {
    twelveDataConfigured: apiKeyConfigured,
    supportedSymbols: ['NASDAQ:TSLA', 'NASDAQ:SPCX'],
    supportedTimeframes: ['1D', '1W', '1M', '3M', '6M', '1Y', 'ALL'],
    provider: {
      ...providersState.twelve_data,
      config_present: apiKeyConfigured ? 1 : 0,
    },
    tesla: {
      symbol: 'TSLA',
      exchange: teslaMarketCache.quote.exchange,
      price: teslaMarketCache.quote.price,
      dataMode: teslaMarketCache.quote.dataMode || 'delayed',
      fetchedAt: teslaMarketCache.quote.fetchedAt,
      seriesPoints: teslaMarketCache.series.length,
      isStale: teslaMarketCache.quote.isStale,
    },
    spacex: {
      symbol: 'SPCX',
      exchange: 'NASDAQ',
      price: spacexMarketCache.quote.price,
      ipoDate: '2026-06-12',
      ipoPrice: 135.0,
      dataMode: spacexMarketCache.quote.dataMode || 'delayed',
      fetchedAt: spacexMarketCache.quote.fetchedAt,
      seriesPoints: spacexMarketCache.series.length,
      isStale: spacexMarketCache.quote.isStale,
    },
    checkedAt: new Date().toISOString(),
  };
}

async function parseSec13gAndForm4(
  companyId: 'tesla' | 'spacex',
  cik: string,
  filings: SecFilingEntry[],
  fetchedAt: string
): Promise<void> {
  const scheduleFilings = filings
    .filter((f) => ['SCHEDULE 13G', 'SCHEDULE 13G/A', 'SC 13G', 'SC 13G/A', 'SCHEDULE 13D'].includes(f.form))
    .slice(0, 3);

  for (const sf of scheduleFilings) {
    try {
      const res = await fetchWithRetry(sf.url, {
        headers: { 'User-Agent': SEC_USER_AGENT, Accept: 'application/xml, text/xml, text/html' },
      }, 1, 6000);
      if (!res.ok) continue;
      const body = await res.text();
      if (!body.includes('<?xml') && !body.includes('<reportingPerson')) continue;
      const name = extractXmlTag(body, 'nameOfReportingPerson') || extractXmlTag(body, 'rptOwnerName');
      const sharesRaw = extractXmlTag(body, 'aggregateAmountOwned');
      const pctRaw = extractXmlTag(body, 'percentOfClass');
      if (!name) continue;
      const sharesNum = sharesRaw ? Number(sharesRaw.replace(/[^0-9.]/g, '')) : NaN;
      const pctNum = pctRaw ? Number(pctRaw.replace(/[^0-9.]/g, '')) : NaN;
      const pctStr = Number.isFinite(pctNum) ? `${pctNum.toFixed(2)}%` : 'Disclosed in Filing';
      const sharesVal = Number.isFinite(sharesNum) && sharesNum >= 0 ? Math.round(sharesNum) : null;

      const idx = majorInvestorsStore.findIndex(
        (m) => m.company_id === companyId && m.investor_name.toLowerCase() === name.toLowerCase()
      );
      const entry = {
        id: idx >= 0 ? majorInvestorsStore[idx].id : majorInvestorsStore.length + 1,
        company_id: companyId,
        investor_name: name,
        investor_type: 'Beneficial Owner (SEC Schedule 13G/13D)',
        investor_category: 'disclosed_major_shareholder' as const,
        filing_form: sf.form,
        ownership_percent: pctStr,
        shares_held: sharesVal,
        market_value_usd: null,
        shareholding_or_value:
          sharesVal !== null
            ? `${sharesVal.toLocaleString('en-US')} shares disclosed in ${sf.form}`
            : `Beneficial ownership disclosed in ${sf.form}`,
        reporting_date: sf.reportDate || sf.filingDate,
        source_name: `SEC EDGAR ${sf.form}`,
        source_url: sf.url,
        verification_status: 'verified' as const,
        disclosure_tier: 'confirmed' as const,
        publication_status: 'published' as const,
        sort_order: 3,
        is_manual_override: 0,
        is_complete_position: 1,
        fetched_at: fetchedAt,
        last_verified_at: fetchedAt,
      };
      if (idx >= 0) majorInvestorsStore[idx] = entry;
      else majorInvestorsStore.push(entry);

      if (!investorOwnershipHistoryStore.some(
        (h) => h.company_id === companyId && h.investor_name === name && h.reporting_date === entry.reporting_date
      )) {
        investorOwnershipHistoryStore.push({
          id: investorOwnershipHistoryStore.length + 1,
          investor_id: entry.id,
          company_id: companyId,
          investor_name: name,
          reporting_date: entry.reporting_date,
          filing_form: sf.form,
          accession_number: sf.accessionNumber,
          shares_held: sharesVal,
          shares_delta: null,
          ownership_percent: pctStr,
          disclosure_tier: 'confirmed',
          source_url: sf.url,
        });
      }
    } catch {
      // non-fatal
    }
  }

  const form4s = filings.filter((f) => f.form === '4' || f.form === '4/A').slice(0, 3);
  for (const f4 of form4s) {
    try {
      const res = await fetchWithRetry(f4.url, {
        headers: { 'User-Agent': SEC_USER_AGENT, Accept: 'application/xml, text/xml' },
      }, 1, 6000);
      if (!res.ok) continue;
      const xml = await res.text();
      if (!xml.includes('reportingOwner')) continue;
      const name = extractXmlTag(xml, 'rptOwnerName');
      const title = extractXmlTag(xml, 'officerTitle') || 'Executive / Director';
      const postBlocks = extractAllXmlBlocks(xml, 'sharesOwnedFollowingTransaction');
      let sharesVal: number | null = null;
      if (postBlocks.length > 0) {
        const valStr = extractXmlTag(postBlocks[postBlocks.length - 1], 'value') || postBlocks[postBlocks.length - 1];
        const parsed = Number(String(valStr).replace(/[^0-9.]/g, ''));
        if (Number.isFinite(parsed) && parsed >= 0) sharesVal = Math.round(parsed);
      }
      if (!name) continue;
      const idx = majorInvestorsStore.findIndex(
        (m) => m.company_id === companyId && m.investor_name.toLowerCase() === name.toLowerCase()
      );
      const entry = {
        id: idx >= 0 ? majorInvestorsStore[idx].id : majorInvestorsStore.length + 1,
        company_id: companyId,
        investor_name: name,
        investor_type: `Section 16 Insider (${title})`,
        investor_category: 'individual_insider' as const,
        filing_form: `Form ${f4.form}`,
        ownership_percent: 'Direct Form 4 Holding (No % Filed)',
        shares_held: sharesVal,
        market_value_usd: null,
        shareholding_or_value:
          sharesVal !== null
            ? `${sharesVal.toLocaleString('en-US')} shares post-transaction (Form 4)`
            : 'Section 16 insider filing on SEC EDGAR',
        reporting_date: f4.filingDate,
        source_name: 'SEC EDGAR Form 4',
        source_url: f4.url,
        verification_status: 'verified' as const,
        disclosure_tier: 'confirmed' as const,
        publication_status: 'published' as const,
        sort_order: 2,
        is_manual_override: 0,
        is_complete_position: 0,
        fetched_at: fetchedAt,
        last_verified_at: fetchedAt,
      };
      if (idx >= 0) majorInvestorsStore[idx] = entry;
      else majorInvestorsStore.push(entry);
    } catch {
      // non-fatal
    }
  }
}

export async function fetchAndCacheSecFilings(force = false): Promise<SecFilingsPayload> {
  if (!force && teslaSecCache.fetchedAt && teslaSecCache.filings.length > 0) {
    const age = Date.now() - new Date(teslaSecCache.fetchedAt).getTime();
    if (Number.isFinite(age) && age < 30 * 60 * 1000) return teslaSecCache;
  }
  if (!acquireJobLock('sec_edgar_tsla', 60_000)) return teslaSecCache;

  try {
    if (!checkAndConsumeProviderQuota('sec_edgar')) return teslaSecCache;

    const subRes = await fetchWithRetry(`https://data.sec.gov/submissions/CIK${TESLA_CIK}.json`, {
      headers: { 'User-Agent': SEC_USER_AGENT, Accept: 'application/json' },
    });
    if (!subRes.ok) throw new Error(`SEC EDGAR HTTP ${subRes.status}`);

    const json = (await subRes.json()) as {
      name?: string;
      filings?: {
        recent?: {
          accessionNumber?: string[];
          form?: string[];
          filingDate?: string[];
          reportDate?: string[];
          primaryDocument?: string[];
          primaryDocDescription?: string[];
        };
      };
    };

    const r = json.filings?.recent;
    const accArr = r?.accessionNumber || [];
    const formArr = r?.form || [];
    const fdArr = r?.filingDate || [];
    const rdArr = r?.reportDate || [];
    const docArr = r?.primaryDocument || [];
    const descArr = r?.primaryDocDescription || [];
    const wanted = new Set([
      '10-K',
      '10-Q',
      '8-K',
      'DEF 14A',
      '4',
      '4/A',
      'SCHEDULE 13G',
      'SCHEDULE 13G/A',
      'SC 13G',
      'SC 13G/A',
    ]);

    const fetchedAt = new Date().toISOString();
    const filings: SecFilingEntry[] = [];
    const cikNumeric = String(Number(TESLA_CIK));

    for (let i = 0; i < accArr.length && filings.length < 35; i++) {
      const form = formArr[i] || '';
      if (!wanted.has(form)) continue;
      const acc = accArr[i];
      const accNoDash = acc.replace(/-/g, '');
      const rawDoc = docArr[i] || '';
      const cleanDoc = rawDoc.includes('/') ? rawDoc.split('/').pop() || rawDoc : rawDoc;
      const url = cleanDoc
        ? `https://www.sec.gov/Archives/edgar/data/${cikNumeric}/${accNoDash}/${cleanDoc}`
        : `https://www.sec.gov/edgar/browse/?CIK=${TESLA_CIK}`;
      filings.push({
        accessionNumber: acc,
        form,
        filingDate: fdArr[i] || '',
        reportDate: rdArr[i] || fdArr[i] || '',
        description: descArr[i] || `Tesla SEC Form ${form}`,
        url,
        sourceName: 'U.S. SEC EDGAR',
        fetchedAt,
      });
    }

    await parseSec13gAndForm4('tesla', TESLA_CIK, filings, fetchedAt);

    // Refresh institutional 13F-HR submission metadata
    for (const mgr of INSTITUTIONAL_MANAGERS) {
      try {
        const mgrRes = await fetchWithRetry(`https://data.sec.gov/submissions/CIK${mgr.cik}.json`, {
          headers: { 'User-Agent': SEC_USER_AGENT, Accept: 'application/json' },
        }, 1, 6000);
        if (!mgrRes.ok) continue;
        const mj = (await mgrRes.json()) as {
          filings?: { recent?: { form?: string[]; filingDate?: string[]; reportDate?: string[]; accessionNumber?: string[] } };
        };
        const mr = mj.filings?.recent;
        const idx = (mr?.form || []).findIndex((x) => x === '13F-HR' || x === '13F-HR/A');
        if (idx >= 0) {
          const existingIdx = majorInvestorsStore.findIndex(
            (m) => m.company_id === 'tesla' && m.investor_name.toLowerCase() === mgr.name.toLowerCase()
          );
          const fDate = mr?.filingDate?.[idx] || '';
          const rDate = mr?.reportDate?.[idx] || fDate;
          const acc = (mr?.accessionNumber?.[idx] || '').replace(/-/g, '');
          const url = acc
            ? `https://www.sec.gov/Archives/edgar/data/${Number(mgr.cik)}/${acc}/`
            : `https://www.sec.gov/edgar/browse/?CIK=${mgr.cik}`;
          if (existingIdx >= 0 && !majorInvestorsStore[existingIdx].shares_held) {
            majorInvestorsStore[existingIdx] = {
              ...majorInvestorsStore[existingIdx],
              filing_form: `${mr?.form?.[idx] || '13F-HR'} (Quarter Ended ${rDate})`,
              reporting_date: `Qtr Ended ${rDate}`,
              shareholding_or_value: `Latest SEC Form 13F-HR filed ${fDate} (Quarter Ended ${rDate}). 13F reports long equity holdings >$100M AUM and is not a complete real-time ownership position.`,
              source_url: url,
              fetched_at: fetchedAt,
              last_verified_at: fetchedAt,
            };
          }
        }
      } catch {
        // non-fatal
      }
    }

    teslaSecCache = {
      provider: 'U.S. SEC EDGAR',
      cik: TESLA_CIK,
      entityName: json.name || 'Tesla, Inc.',
      fetchedAt,
      error: null,
      filings,
    };

    providersState.sec_edgar.status = 'active';
    providersState.sec_edgar.last_success_at = fetchedAt;
    providersState.sec_edgar.last_error_message = null;
    emitIntelligenceUpdated('sec_edgar:TSLA');
    return teslaSecCache;
  } catch (err) {
    const msg = sanitizeExternalErrorMessage(err instanceof Error ? err.message : 'SEC EDGAR error');
    providersState.sec_edgar.status = 'degraded';
    providersState.sec_edgar.last_error_at = new Date().toISOString();
    providersState.sec_edgar.last_error_message = msg;
    teslaSecCache.error = msg;
    return teslaSecCache;
  } finally {
    releaseJobLock('sec_edgar_tsla');
  }
}

export async function syncSpacexIntelligence(force = false): Promise<SecFilingsPayload> {
  if (!force && spacexSecCache.fetchedAt && spacexSecCache.filings.length > 0) {
    const age = Date.now() - new Date(spacexSecCache.fetchedAt).getTime();
    if (Number.isFinite(age) && age < 30 * 60 * 1000) return spacexSecCache;
  }
  if (!acquireJobLock('spacex_sec', 60_000)) return spacexSecCache;

  try {
    if (!checkAndConsumeProviderQuota('spacex_registry')) return spacexSecCache;

    const subRes = await fetchWithRetry(`https://data.sec.gov/submissions/CIK${SPACEX_CIK}.json`, {
      headers: { 'User-Agent': SEC_USER_AGENT, Accept: 'application/json' },
    });
    if (!subRes.ok) throw new Error(`SEC EDGAR SpaceX HTTP ${subRes.status}`);

    const json = (await subRes.json()) as {
      name?: string;
      filings?: {
        recent?: {
          accessionNumber?: string[];
          form?: string[];
          filingDate?: string[];
          reportDate?: string[];
          primaryDocument?: string[];
          primaryDocDescription?: string[];
        };
      };
    };

    const r = json.filings?.recent;
    const accArr = r?.accessionNumber || [];
    const formArr = r?.form || [];
    const fdArr = r?.filingDate || [];
    const rdArr = r?.reportDate || [];
    const docArr = r?.primaryDocument || [];
    const descArr = r?.primaryDocDescription || [];
    const wanted = new Set([
      'D',
      'D/A',
      'REGDEX',
      '4',
      '4/A',
      'SCHEDULE 13G',
      'SCHEDULE 13G/A',
      'SC 13G',
      'SC 13G/A',
    ]);

    const fetchedAt = new Date().toISOString();
    const filings: SecFilingEntry[] = [];
    const cikNumeric = String(Number(SPACEX_CIK));

    for (let i = 0; i < accArr.length && filings.length < 35; i++) {
      const form = formArr[i] || '';
      if (!wanted.has(form)) continue;
      const acc = accArr[i];
      const accNoDash = acc.replace(/-/g, '');
      const rawDoc = docArr[i] || '';
      const cleanDoc = rawDoc.includes('/') ? rawDoc.split('/').pop() || rawDoc : rawDoc;
      const url = cleanDoc
        ? `https://www.sec.gov/Archives/edgar/data/${cikNumeric}/${accNoDash}/${cleanDoc}`
        : `https://www.sec.gov/edgar/browse/?CIK=${SPACEX_CIK}`;
      filings.push({
        accessionNumber: acc,
        form,
        filingDate: fdArr[i] || '',
        reportDate: rdArr[i] || fdArr[i] || '',
        description: descArr[i] || `SpaceX SEC Form ${form}`,
        url,
        sourceName: 'U.S. SEC EDGAR (CIK 0001181412)',
        fetchedAt,
      });
    }

    await parseSec13gAndForm4('spacex', SPACEX_CIK, filings, fetchedAt);

    // Parse latest Form D offerings safely without inventing share prices
    for (const f of filings.filter((x) => x.form === 'D' || x.form === 'D/A').slice(0, 3)) {
      try {
        const res = await fetchWithRetry(f.url, {
          headers: { 'User-Agent': SEC_USER_AGENT, Accept: 'application/xml, text/xml' },
        }, 1, 6000);
        if (!res.ok) continue;
        const xml = await res.text();
        const totalOffering = Number(extractXmlTag(xml, 'totalOfferingAmount') || '');
        const totalSold = Number(extractXmlTag(xml, 'totalAmountSold') || '');
        const investorsCount = extractXmlTag(xml, 'totalNumberAlreadyInvested');
        const soldTxt = Number.isFinite(totalSold) && totalSold > 0 ? formatUsdCompact(totalSold) : 'Undisclosed';
        const offTxt =
          Number.isFinite(totalOffering) && totalOffering > 0
            ? formatUsdCompact(totalOffering)
            : 'Undisclosed';
        if (!spacexValuationsStore.some((v) => v.source_url === f.url)) {
          spacexValuationsStore.push({
            id: spacexValuationsStore.length + 1,
            company_id: 'spacex',
            classification_code: 'A',
            classification_label: 'A. Officially Reported Company Valuation',
            title: `SEC Form ${f.form} Offering (${f.filingDate})`,
            valuation_usd: null,
            share_price_usd: null,
            valuation_display: `Offering ${offTxt} (Sold: ${soldTxt})`,
            share_price_display: 'Not Disclosed in Form D',
            valuation_date: f.filingDate,
            round_name: `SEC Form D (${f.accessionNumber})`,
            notes: `Official SEC Regulation D filing (${investorsCount ? `${investorsCount} accredited investors` : 'exempt offering'}). Post-money valuation and share price are not disclosed on Form D.`,
            source_name: 'U.S. SEC Form D',
            source_url: f.url,
            verification_status: 'verified',
            publication_status: 'published',
            is_manual_override: 0,
            currency: 'USD',
            is_official_disclosure: 1,
            fetched_at: fetchedAt,
            created_at: fetchedAt,
            updated_at: fetchedAt,
          });
        }
      } catch {
        // non-fatal
      }
    }

    spacexSecCache = {
      provider: 'U.S. SEC EDGAR (SpaceX CIK 0001181412)',
      cik: SPACEX_CIK,
      entityName: json.name || 'Space Exploration Technologies Corp.',
      fetchedAt,
      error: null,
      filings,
    };

    providersState.spacex_registry.status = 'active';
    providersState.spacex_registry.last_success_at = fetchedAt;
    providersState.spacex_registry.last_error_message = null;
    emitIntelligenceUpdated('spacex:sec');
    return spacexSecCache;
  } catch (err) {
    const msg = sanitizeExternalErrorMessage(err instanceof Error ? err.message : 'SpaceX SEC error');
    providersState.spacex_registry.status = 'degraded';
    providersState.spacex_registry.last_error_at = new Date().toISOString();
    providersState.spacex_registry.last_error_message = msg;
    spacexSecCache.error = msg;
    return spacexSecCache;
  } finally {
    releaseJobLock('spacex_sec');
  }
}

export async function syncCurrencyRates(force = false): Promise<{ count: number; stale: boolean }> {
  if (!force && currencyRatesStore.length > 1) {
    const age = Date.now() - new Date(currencyRatesStore[0].fetched_at).getTime();
    if (Number.isFinite(age) && age < 15 * 60 * 1000) {
      return { count: currencyRatesStore.length, stale: false };
    }
  }
  if (!acquireJobLock('fx_rates', 45_000)) {
    return { count: currencyRatesStore.length, stale: false };
  }

  try {
    const fetchedAt = new Date().toISOString();
    const todayDate = fetchedAt.slice(0, 10);
    const startDate = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
    const targetQuotes = ['EUR', 'GBP', 'CAD', 'AUD', 'JPY', 'CHF', 'CNY', 'INR', 'BRL', 'ZAR', 'NGN', 'KES', 'GHS', 'AED'];
    const ecbSymbols = ['EUR', 'GBP', 'CAD', 'AUD', 'JPY', 'CHF', 'CNY', 'INR', 'BRL', 'ZAR'];

    const [frankRes, frankHistRes, openErRes] = await Promise.all([
      fetchWithRetry(`https://api.frankfurter.dev/v1/latest?base=USD&symbols=${ecbSymbols.join(',')}`).catch(() => null),
      fetchWithRetry(`https://api.frankfurter.dev/v1/${startDate}..${todayDate}?base=USD&symbols=EUR,GBP,CAD,AUD,JPY,CHF`).catch(() => null),
      fetchWithRetry(`https://open.er-api.com/v6/latest/USD`).catch(() => null),
    ]);

    const nextRates: typeof currencyRatesStore = [
      {
        id: 1,
        base_currency: 'USD',
        quote_currency: 'USD',
        rate: 1,
        provider_id: 'frankfurter_fx',
        provider_timestamp: todayDate,
        fetched_at: fetchedAt,
        is_stale: 0,
        stale_reason: null,
      },
    ];

    if (frankRes && frankRes.ok) {
      const fj = (await frankRes.json()) as { date?: string; rates?: Record<string, number> };
      for (const [cur, val] of Object.entries(fj.rates || {})) {
        if (Number.isFinite(val) && val > 0) {
          nextRates.push({
            id: nextRates.length + 1,
            base_currency: 'USD',
            quote_currency: cur,
            rate: val,
            provider_id: 'frankfurter_fx',
            provider_timestamp: fj.date || todayDate,
            fetched_at: fetchedAt,
            is_stale: 0,
            stale_reason: null,
          });
        }
      }
      providersState.frankfurter_fx.status = 'active';
      providersState.frankfurter_fx.last_success_at = fetchedAt;
    }

    if (openErRes && openErRes.ok) {
      const ej = (await openErRes.json()) as { time_last_update_utc?: string; rates?: Record<string, number> };
      for (const cur of targetQuotes) {
        const val = ej.rates?.[cur];
        if (Number.isFinite(val) && val! > 0 && !nextRates.some((r) => r.quote_currency === cur)) {
          nextRates.push({
            id: nextRates.length + 1,
            base_currency: 'USD',
            quote_currency: cur,
            rate: val!,
            provider_id: 'open_er_fx',
            provider_timestamp: ej.time_last_update_utc || todayDate,
            fetched_at: fetchedAt,
            is_stale: 0,
            stale_reason: null,
          });
        }
      }
      providersState.open_er_fx.status = 'active';
      providersState.open_er_fx.last_success_at = fetchedAt;
    }

    if (frankHistRes && frankHistRes.ok) {
      const hj = (await frankHistRes.json()) as { rates?: Record<string, Record<string, number>> };
      const hist: typeof currencyRateHistoryStore = [];
      for (const [dt, map] of Object.entries(hj.rates || {})) {
        for (const [q, val] of Object.entries(map || {})) {
          if (Number.isFinite(val) && val > 0) {
            hist.push({
              base_currency: 'USD',
              quote_currency: q,
              rate_date: dt,
              rate: val,
              provider_id: 'frankfurter_fx',
            });
          }
        }
      }
      if (hist.length > 0) {
        currencyRateHistoryStore = hist.sort((a, b) => a.rate_date.localeCompare(b.rate_date)).slice(-360);
      }
    }

    if (nextRates.length > 1) {
      currencyRatesStore = nextRates;
      emitIntelligenceUpdated('fx:rates');
      return { count: currencyRatesStore.length, stale: false };
    }
    return { count: currencyRatesStore.length, stale: true };
  } catch {
    return { count: currencyRatesStore.length, stale: true };
  } finally {
    releaseJobLock('fx_rates');
  }
}

export async function syncCompanyAnnouncements(_force = false): Promise<{ inserted: number }> {
  let inserted = 0;
  const fetchedAt = new Date().toISOString();
  try {
    const res = await fetchWithRetry(`https://api.spaceflightnewsapi.net/v4/articles/?search=SpaceX&limit=5`, {}, 1, 8000).catch(() => null);
    if (res && res.ok) {
      const nj = (await res.json()) as {
        results?: Array<{ id: number; title: string; url: string; news_site: string; summary: string; published_at: string }>;
      };
      for (const art of nj.results || []) {
        const extId = `sfnews:${art.id}`;
        if (!announcementsStore.some((a) => a.external_id === extId)) {
          announcementsStore.unshift({
            id: announcementsStore.length + 1,
            company_id: 'spacex',
            title: art.title.slice(0, 180),
            category: 'Aerospace Press',
            announcement_date: (art.published_at || fetchedAt).slice(0, 10),
            summary: (art.summary || '').slice(0, 400),
            source_name: `${art.news_site} (Independent Reporting)`,
            source_url: art.url,
            verification_status: 'reported',
            publication_status: 'published',
            is_official_communication: 0,
            external_id: extId,
            fetched_at: fetchedAt,
          });
          inserted++;
        }
      }
      announcementsStore = announcementsStore.slice(0, 40);
    }
  } catch {
    // non-fatal
  }
  return { inserted };
}

export function getCachedTeslaMarketSync(): TeslaMarketPayload {
  return teslaMarketCache;
}

export function convertCurrencyAmount(
  amount: number,
  fromCurrency: string,
  toCurrency: string
) {
  const from = fromCurrency.trim().toUpperCase();
  const to = toCurrency.trim().toUpperCase();
  if (!Number.isFinite(amount) || amount < 0) {
    throw new Error('Amount must be a valid non-negative number.');
  }
  if (from === to) {
    return {
      amount,
      fromCurrency: from,
      toCurrency: to,
      convertedAmount: amount,
      rate: 1,
      providerId: 'identity',
      fetchedAt: new Date().toISOString(),
      isStale: false,
    };
  }
  const map = new Map(currencyRatesStore.map((r) => [r.quote_currency, r]));
  const fromRate = from === 'USD' ? 1 : map.get(from)?.rate;
  const toRate = to === 'USD' ? 1 : map.get(to)?.rate;
  if (!fromRate || !toRate) {
    throw new Error(`Verified exchange rate unavailable for pair ${from}/${to}.`);
  }
  const effectiveRate = toRate / fromRate;
  const ref = map.get(to) || map.get(from);
  return {
    amount,
    fromCurrency: from,
    toCurrency: to,
    convertedAmount: Number((amount * effectiveRate).toFixed(4)),
    rate: Number(effectiveRate.toFixed(6)),
    providerId: ref?.provider_id || 'frankfurter_fx',
    fetchedAt: ref?.fetched_at || new Date().toISOString(),
    isStale: Boolean(ref?.is_stale),
  };
}

export async function runFullSynchronization(force = false): Promise<SyncCycleSummary> {
  const [teslaMarket, spacexMarket, teslaSecFilings, spacexSecFilings, fxResult] = await Promise.all([
    fetchAndCacheTeslaMarket(force),
    fetchAndCacheSpaceXMarket(force),
    fetchAndCacheSecFilings(force),
    syncSpacexIntelligence(force),
    syncCurrencyRates(force),
    fetchAndCacheStrategyMarkets(force),
  ]);
  const annResult = await syncCompanyAnnouncements(force);
  return {
    teslaMarket,
    teslaSecFilings,
    spacexSecFilings,
    spacexMarket,
    fxRatesCount: fxResult.count,
    announcementsInserted: annResult.inserted,
    completedAt: new Date().toISOString(),
  };
}

export function buildCentralizedIntelligence(_includeDrafts = false) {
  return {
    profiles: profilesStore,
    developments: developmentsStore,
    announcements: announcementsStore,
    financials: financialsStore,
    majorInvestors: [...majorInvestorsStore].sort((a, b) => a.sort_order - b.sort_order || a.id - b.id),
    spacexValuations: [...spacexValuationsStore].sort((a, b) =>
      a.valuation_date === 'Ongoing' ? 1 : b.valuation_date === 'Ongoing' ? -1 : b.valuation_date.localeCompare(a.valuation_date)
    ),
    researchReports: researchReportsStore,
    providers: Object.values(providersState).map((p) => ({
      id: p.id,
      name: p.name,
      category: p.category,
      status: p.status,
      rate_limit_per_min: p.rate_limit_per_min,
      requests_window_count: p.requests_window_count,
      last_success_at: p.last_success_at,
      last_error_at: p.last_error_at,
      last_error_message: p.last_error_message,
      config_present: p.config_present,
    })),
    teslaMarket: teslaMarketCache,
    teslaSecFilings: teslaSecCache,
    spacexSecFilings: spacexSecCache,
    spacexMarket: spacexMarketCache,
    ipoInfo: ipoInfoStore,
    shareInfo: shareInfoStore,
    financialStatements: financialStatementsStore,
    companyReports: [],
    marketCapHistory: [],
    investorOwnershipHistory: investorOwnershipHistoryStore,
    combinedPresets: [],
    strategyProfiles: [],
    strategyMarkets: getCachedStrategyMarketsSync(),
    currencyRates: currencyRatesStore,
    currencyRateHistory: currencyRateHistoryStore,
    dataQualityWarnings: [],
    syncedAt: new Date().toISOString(),
  };
}

export function startAutomaticSyncScheduler(): void {
  // Default to 15-minute cadence to respect Twelve Data's 800-credit/day free-tier limit
  const quoteIntervalMs = Math.max(120_000, Number(process.env.MARKET_SYNC_INTERVAL_MS) || 900_000);
  const filingsIntervalMs = 30 * 60 * 1000;
  const fxIntervalMs = 15 * 60 * 1000;

  setTimeout(() => {
    runFullSynchronization(false).catch(() => {});
  }, 1500);

  if (!quoteTimer) {
    quoteTimer = setInterval(() => {
      Promise.all([
        fetchAndCacheTeslaMarket(false),
        fetchAndCacheSpaceXMarket(false),
        fetchAndCacheStrategyMarkets(false),
      ]).catch(() => {});
    }, quoteIntervalMs);
    quoteTimer.unref();
  }
  if (!fxTimer) {
    fxTimer = setInterval(() => {
      syncCurrencyRates(true).catch(() => {});
    }, fxIntervalMs);
    fxTimer.unref();
  }
  if (!filingsTimer) {
    filingsTimer = setInterval(() => {
      Promise.all([fetchAndCacheSecFilings(true), syncSpacexIntelligence(true)])
        .then(() => syncCompanyAnnouncements(true))
        .catch(() => {});
    }, filingsIntervalMs);
    filingsTimer.unref();
  }
}

export function stopAutomaticSyncScheduler(): void {
  if (quoteTimer) {
    clearInterval(quoteTimer);
    quoteTimer = null;
  }
  if (fxTimer) {
    clearInterval(fxTimer);
    fxTimer = null;
  }
  if (filingsTimer) {
    clearInterval(filingsTimer);
    filingsTimer = null;
  }
}
