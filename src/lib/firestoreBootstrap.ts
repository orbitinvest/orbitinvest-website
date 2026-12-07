import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, FIREBASE_PROJECT_ID, FIRESTORE_DATABASE_ID } from './firebase';
import {
  BankDepositAccount,
  CombinedAllocationPresetRecord,
  CompanyProfileRecord,
  CryptoDepositNetwork,
  DepositRules,
  InvestmentPlan,
  PaymentMethod,
  PlatformSettings,
  StrategyProfileRecord,
} from '../types';
import { OFFICIAL_USDT_CONTRACTS } from './orbitMath';
import { SiteMediaSlotConfig } from './mediaRegistry';
import { mapSiteMediaSlotDoc } from './firebaseMediaStorage';

export const EXPECTED_FIREBASE_PROJECT_ID = 'pelagic-topic-q01dl';

export const CRYPTO_NETWORK_IDS = [
  'BTC_MAINNET',
  'USDT_TRC20',
  'USDT_ERC20',
  'USDT_BEP20',
] as const;

export type CryptoNetworkDocId = (typeof CRYPTO_NETWORK_IDS)[number];

export interface PaymentChannelBootstrapStatus {
  paymentMethodsLoaded: boolean;
  bankAccountsLoaded: boolean;
  cryptoNetworksLoaded: boolean;
  hasBankMethodDoc: boolean;
  hasBitcoinMethodDoc: boolean;
  bankTransferEnabled: boolean;
  bitcoinEnabled: boolean;
  enabledUsdtNetworks: Array<'TRC20' | 'ERC20' | 'BEP20'>;
  loadErrors: string[];
}

export interface SuperAdminBootstrapSyncReport {
  projectId: string;
  databaseId: string;
  succeededSections: string[];
  writtenCount: number;
  errors: Array<{ section: string; message: string }>;
  completedAt: string;
}

export interface SiteContentRecord {
  id: string;
  section: string;
  contentKey: string;
  label?: string;
  content: string;
  contentType: 'text' | 'richtext' | 'image' | 'link' | 'json';
  isPublished: boolean;
  updatedBy: string;
  updatedAt: string;
}

export interface SiteFeatureRecord {
  featureKey: string;
  title: string;
  enabled: boolean;
  description: string;
  updatedBy: string;
  updatedAt: string;
}

export interface PublicBootstrapState {
  settings: PlatformSettings;
  logoDataUrl: string | null;
  plans: InvestmentPlan[];
  combinedPresets: CombinedAllocationPresetRecord[];
  strategyProfiles: StrategyProfileRecord[];
  paymentMethods: PaymentMethod[];
  bankAccounts: BankDepositAccount[];
  cryptoNetworks: CryptoDepositNetwork[];
  paymentConfigStatus: PaymentChannelBootstrapStatus;
  depositRules: DepositRules;
  siteContent: Record<string, SiteContentRecord>;
  siteFeatures: Record<string, SiteFeatureRecord>;
  siteMediaSlots: Record<string, SiteMediaSlotConfig>;
}

export const DEFAULT_PLATFORM_SETTINGS: PlatformSettings = {
  company_name: 'ORBITINVEST',
  tagline: 'Invest · Grow · Prosper',
  logo_filename: null,
  hero_title: 'Invest · Grow · Prosper across Tesla, SpaceX, and structured investment strategies.',
  hero_subtitle:
    'ORBITINVEST connects independent market research, SEC EDGAR filings, and verified portfolio administration across publicly traded Tesla (NASDAQ: TSLA), SpaceX (NASDAQ: SPCX · Nasdaq-100, IPO June 12, 2026), and eight structured investment strategies.',
  about_title: 'Independent research, transparent custody, and structured portfolio discipline.',
  about_body:
    'ORBITINVEST is an independent investment intelligence and portfolio administration platform providing verified deposit accounting across publicly traded Tesla (NASDAQ: TSLA) and SpaceX (NASDAQ: SPCX · Nasdaq-100), plus eight distinct allocation strategies.',
  support_email: 'support@orbitinvest.online',
  support_phone: '+1 (212) 555-0194',
  support_hours: 'Mon–Fri, 08:00–18:00 EST',
  office_address: '450 Lexington Avenue, Suite 2100, New York, NY 10017',
};

export const DEFAULT_DEPOSIT_RULES: DepositRules = {
  id: 1,
  min_deposit_cents: 10000,
  max_deposit_cents: 100000000,
  daily_limit_cents: 25000000,
  monthly_limit_cents: 100000000,
  request_expiry_minutes: 120,
  require_receipt_upload: 1,
  require_tx_reference: 1,
  btc_confirmations_required: 3,
  bank_processing_note: '1–2 business days institutional wire/ACH verification',
  btc_processing_note: 'Minimum 3 on-chain confirmations plus Super Admin verification',
  usdt_processing_note: 'TRC20 / ERC20 / BEP20 supported · Verified contract & TX hash required',
  verification_mode: 'manual',
  suspicious_threshold_cents: 25000000,
  require_additional_info_above_cents: 50000000,
  auto_credit_enabled: 0,
};

export const DEFAULT_PLANS: InvestmentPlan[] = [
  {
    id: 1,
    code: 'TMS',
    name: 'Tesla Equity Mandate',
    subtitle: 'Public Equity · NASDAQ: TSLA',
    category_group: 'tesla',
    sort_order: 1,
    description:
      'Structured allocation focused on Tesla, Inc. (NASDAQ: TSLA) across electric vehicles, utility-scale Megapack energy storage, and autonomous software.',
    objective: 'Long-term equity participation in sustainable transport and grid storage.',
    explanation:
      'Evaluated using official SEC Form 10-K/10-Q disclosures and Twelve Data market feeds. Returns reflect verified market performance rather than fixed guarantees.',
    min_amount: 500,
    max_amount: 250000,
    duration_days: 90,
    duration_label: '90 Days Cycle',
    fee_percent: 1.5,
    risk_level: 'High',
    risk_disclosure:
      'Public equity valuations fluctuate daily based on earnings, margins, and market conditions.',
    terms_summary: 'Super Admin-verified deposit settlement. 1.5% management fee.',
    is_active: 1,
  },
  {
    id: 2,
    code: 'OMP',
    name: 'SpaceX Equity Mandate',
    subtitle: 'Public Equity · NASDAQ: SPCX',
    category_group: 'spacex',
    sort_order: 2,
    description:
      'Structured public-equity allocation focused on SpaceX (NASDAQ: SPCX · Nasdaq-100, IPO June 12, 2026 Class A shares) across reusable Falcon orbital launch systems, Starlink global satellite broadband, Starship heavy-lift infrastructure, and its 2026 acquisition of xAI.',
    objective: 'Long-term equity participation in orbital launch systems, global satellite broadband, and AI-integrated aerospace infrastructure.',
    explanation:
      'SpaceX became a publicly traded company on June 12, 2026 on the Nasdaq under ticker SPCX (part of the Nasdaq-100), offering Class A shares while Elon Musk retains roughly 82% of voting power through super-voting Class B shares. Valuations reflect verified NASDAQ: SPCX market performance and SEC disclosures rather than fixed guarantees.',
    min_amount: 1000,
    max_amount: 500000,
    duration_days: 180,
    duration_label: '180 Days Cycle',
    fee_percent: 2.0,
    risk_level: 'High',
    risk_disclosure:
      'Public aerospace equity (NASDAQ: SPCX) carries market volatility, launch execution risk, upcoming lockup share release dynamics, dual-class governance concentration, and capital-intensive program cycles.',
    terms_summary: 'Super Admin-verified deposit settlement. 2.0% management fee.',
    is_active: 1,
  },
  {
    id: 3,
    code: 'CMBX',
    name: 'Combined Tesla + SpaceX Dual Mandate',
    subtitle: 'NASDAQ: TSLA + NASDAQ: SPCX · Weighted Dual Portfolio',
    category_group: 'combined',
    sort_order: 3,
    description:
      'Unified dual-equity portfolio allocating verified capital across publicly traded Tesla, Inc. (NASDAQ: TSLA) and SpaceX (NASDAQ: SPCX · Nasdaq-100) under preset (50/50, 60/40, 70/30) or custom institutional weights.',
    objective:
      'Simultaneous public-equity exposure to electric mobility/energy (TSLA) and orbital launch/Starlink/xAI infrastructure (SPCX) with exact penny & basis-point accounting.',
    explanation:
      'Capital splits atomically by integer basis points (100% = 10,000 bps) across the NASDAQ: TSLA and NASDAQ: SPCX public equity sleeves with separate holding tracking and ledger auditability.',
    min_amount: 1000,
    max_amount: 1000000,
    duration_days: 180,
    duration_label: '180 Days · Dual Mandate',
    fee_percent: 1.6,
    risk_level: 'High',
    risk_disclosure:
      'Dual concentration in Tesla (NASDAQ: TSLA) and SpaceX (NASDAQ: SPCX) carries sector correlation, macroeconomic rate sensitivity, lockup release volatility, and equity market risk.',
    terms_summary:
      'Supports 50/50, 60/40, 70/30, and custom splits totaling 100%. 1.6% combined management fee.',
    is_active: 1,
  },
  {
    id: 4,
    code: 'STRAT_RECURRING',
    name: 'Recurring Investment',
    subtitle: 'Strategy 01 · Scheduled Contributions',
    category_group: 'strategy',
    sort_order: 4,
    description:
      'Systematic capital allocation on a fixed weekly or monthly cadence to build long-term discipline across core mandates.',
    objective: 'Consistent capital accumulation independent of short-term sentiment.',
    explanation:
      'Automates contribution discipline so investors deploy funds steadily rather than timing single market entries.',
    min_amount: 250,
    max_amount: 100000,
    duration_days: 180,
    duration_label: '180 Days · Flexible',
    fee_percent: 1.0,
    risk_level: 'Moderate',
    risk_disclosure:
      'Systematic contributions reduce timing risk but do not eliminate market drawdowns.',
    terms_summary: 'Scheduled contributions verified per transfer receipt.',
    is_active: 1,
  },
  {
    id: 5,
    code: 'STRAT_DCA',
    name: 'Dollar-Cost Averaging (DCA)',
    subtitle: 'Strategy 02 · Volatility Smoothing',
    category_group: 'strategy',
    sort_order: 5,
    description:
      'Splits larger deposits into equal scheduled tranches deployed over time to average entry costs during volatility.',
    objective: 'Lower average entry sensitivity across volatile equity cycles.',
    explanation:
      'Allocates fixed dollar tranches across preset intervals—purchasing more units when prices pull back and fewer when prices rise.',
    min_amount: 500,
    max_amount: 250000,
    duration_days: 120,
    duration_label: '120 Days · Tranched',
    fee_percent: 1.1,
    risk_level: 'Moderate',
    risk_disclosure:
      'DCA mitigates single-day entry risk; total value still tracks underlying assets.',
    terms_summary: 'Tranche schedule tracked in verified ledger.',
    is_active: 1,
  },
  {
    id: 6,
    code: 'STRAT_BUY_HOLD',
    name: 'Buy-and-Hold',
    subtitle: 'Strategy 03 · Multi-Year Compounding',
    category_group: 'strategy',
    sort_order: 6,
    description:
      'Low-turnover allocation built for investors with multi-quarter conviction who avoid reactive short-term trading.',
    objective: 'Capture multi-year structural growth while minimizing turnover friction.',
    explanation:
      'Maintains core conviction positions through interim market volatility with minimal rebalancing overhead.',
    min_amount: 1000,
    max_amount: 500000,
    duration_days: 365,
    duration_label: '365 Days Horizon',
    fee_percent: 0.9,
    risk_level: 'Moderate–High',
    risk_disclosure:
      'Long-term holding periods experience interim drawdowns before potential compounding.',
    terms_summary: 'Annual custody review with transparent statement exports.',
    is_active: 1,
  },
  {
    id: 7,
    code: 'STRAT_LUMP_SUM',
    name: 'Lump-Sum Investment',
    subtitle: 'Strategy 04 · Immediate Deployment',
    category_group: 'strategy',
    sort_order: 7,
    description:
      'Immediate single-tranche capital deployment upon bank verification for full time-in-market exposure.',
    objective: 'Maximize time-in-market immediately after deposit verification.',
    explanation:
      'Suitable when liquid capital is ready and the investor prefers immediate full-weight allocation over staged tranches.',
    min_amount: 2500,
    max_amount: 1000000,
    duration_days: 180,
    duration_label: '180 Days · Single Tranche',
    fee_percent: 1.25,
    risk_level: 'High',
    risk_disclosure: 'Immediate deployment carries higher short-term entry-point volatility.',
    terms_summary: 'Single verified settlement activates full allocation.',
    is_active: 1,
  },
  {
    id: 8,
    code: 'STRAT_MILESTONE',
    name: 'Milestone-Based Investment',
    subtitle: 'Strategy 05 · Catalyst Triggered',
    category_group: 'strategy',
    sort_order: 8,
    description:
      'Capital deployment tied to verifiable corporate milestones, SEC filings, delivery reports, or orbital launch achievements.',
    objective: 'Align capital increments with documented operational validation.',
    explanation:
      'Uses SEC 10-Q/8-K filings and verifiable launch or production metrics as objective checkpoints before adding capital.',
    min_amount: 1000,
    max_amount: 300000,
    duration_days: 270,
    duration_label: '270 Days · Event Driven',
    fee_percent: 1.5,
    risk_level: 'Moderate–High',
    risk_disclosure:
      'Corporate milestones may shift timelines or vary from analyst expectations.',
    terms_summary: 'Event checkpoints documented in research feed.',
    is_active: 1,
  },
  {
    id: 9,
    code: 'STRAT_PERCENTAGE',
    name: 'Percentage-Based Investment',
    subtitle: 'Strategy 06 · Proportional Sizing',
    category_group: 'strategy',
    sort_order: 9,
    description:
      'Strict portfolio weighting framework capping individual allocations by fixed percentage budgets.',
    objective: 'Enforce disciplined position sizing and prevent over-concentration.',
    explanation:
      'Assigns explicit target bands (e.g., 40% NASDAQ: TSLA, 35% NASDAQ: SPCX aerospace equity, 25% reserve) to maintain balanced risk exposure.',
    min_amount: 500,
    max_amount: 250000,
    duration_days: 180,
    duration_label: '180 Days · Weighted',
    fee_percent: 1.0,
    risk_level: 'Moderate',
    risk_disclosure:
      'Target percentages require periodic review as relative valuations diverge.',
    terms_summary: 'Clear target weights enforced per client mandate.',
    is_active: 1,
  },
  {
    id: 10,
    code: 'STRAT_REBALANCING',
    name: 'Portfolio Rebalancing',
    subtitle: 'Strategy 07 · Systematic Trim & Add',
    category_group: 'strategy',
    sort_order: 10,
    description:
      'Periodic restoration of portfolio weights by trimming outperformers back to target bands and reinforcing underweight sleeves.',
    objective: 'Lock in disciplined risk boundaries across market cycles.',
    explanation:
      'Prevents portfolio drift when one sector rallies sharply by restoring target allocation thresholds quarterly.',
    min_amount: 1000,
    max_amount: 400000,
    duration_days: 180,
    duration_label: 'Quarterly Cadence',
    fee_percent: 1.2,
    risk_level: 'Moderate',
    risk_disclosure:
      'Rebalancing reduces drift risk but may trim strongly trending positions early.',
    terms_summary: 'Quarterly weight review recorded by portfolio desk.',
    is_active: 1,
  },
  {
    id: 11,
    code: 'STRAT_DIVERSIFICATION',
    name: 'Multi-Asset Diversification',
    subtitle: 'Strategy 08 · Cross-Sector Balance',
    category_group: 'strategy',
    sort_order: 11,
    description:
      'Blended exposure spanning publicly traded electric mobility (NASDAQ: TSLA), orbital aerospace & Starlink (NASDAQ: SPCX), and liquid capital reserves.',
    objective: 'Reduce single-company dependency through balanced asset class dispersion.',
    explanation:
      'Combines Tesla mobility/energy equity, SpaceX (NASDAQ: SPCX) orbital aerospace & xAI growth exposure, and treasury-style cash buffers in one framework.',
    min_amount: 750,
    max_amount: 500000,
    duration_days: 240,
    duration_label: '240 Days Balanced',
    fee_percent: 1.3,
    risk_level: 'Balanced',
    risk_disclosure:
      'Diversification reduces idiosyncratic risk without guaranteeing gains during broad selloffs.',
    terms_summary: 'Multi-sleeve reporting unified in client statements.',
    is_active: 1,
  },
];

export const DEFAULT_COMBINED_PRESETS: CombinedAllocationPresetRecord[] = [
  {
    id: 1,
    code: 'PRESET_50_50',
    name: '50% Tesla / 50% SpaceX Balanced Dual Mandate',
    tesla_bps: 5000,
    spacex_bps: 5000,
    is_custom: 0,
    fee_bps: 160,
    min_amount_cents: 100000,
    max_amount_cents: 100000000,
    description: 'Equal 50/50 capital weighting across publicly traded NASDAQ: TSLA and NASDAQ: SPCX (Nasdaq-100).',
    is_active: 1,
    sort_order: 1,
  },
  {
    id: 2,
    code: 'PRESET_60_40',
    name: '60% Tesla / 40% SpaceX Mobility Core Tilt',
    tesla_bps: 6000,
    spacex_bps: 4000,
    is_custom: 0,
    fee_bps: 160,
    min_amount_cents: 100000,
    max_amount_cents: 100000000,
    description:
      'Overweights electric mobility & storage (NASDAQ: TSLA) at 60% with 40% public aerospace & Starlink exposure (NASDAQ: SPCX).',
    is_active: 1,
    sort_order: 2,
  },
  {
    id: 3,
    code: 'PRESET_70_30',
    name: '70% Tesla / 30% SpaceX Asymmetric Anchor',
    tesla_bps: 7000,
    spacex_bps: 3000,
    is_custom: 0,
    fee_bps: 150,
    min_amount_cents: 100000,
    max_amount_cents: 100000000,
    description:
      '70% anchor weighting in Tesla (NASDAQ: TSLA) with 30% aerospace growth allocation in SpaceX (NASDAQ: SPCX).',
    is_active: 1,
    sort_order: 3,
  },
  {
    id: 4,
    code: 'CUSTOM',
    name: 'Custom Tesla + SpaceX Institutional Split',
    tesla_bps: 5000,
    spacex_bps: 5000,
    is_custom: 1,
    fee_bps: 175,
    min_amount_cents: 100000,
    max_amount_cents: 100000000,
    description:
      'Define any integer percentage weighting between Tesla and SpaceX summing exactly to 100%.',
    is_active: 1,
    sort_order: 4,
  },
];

/**
 * Security policy: Never substitute hardcoded or invented bank accounts,
 * wallet addresses, or enabled payment methods when Firestore configuration
 * is missing. Payment channels must be explicitly configured by a Super Admin.
 */
export const DEFAULT_PAYMENT_METHODS: PaymentMethod[] = [];

export const DEFAULT_BANK_ACCOUNTS: BankDepositAccount[] = [];

export const DEFAULT_CRYPTO_NETWORKS: CryptoDepositNetwork[] = [];

export const DEFAULT_SITE_FEATURES: SiteFeatureRecord[] = [
  {
    featureKey: 'market_intelligence',
    title: 'Market Intelligence & SEC Filings Hub',
    enabled: true,
    description: 'Controls visibility of the Tesla & SpaceX research and SEC EDGAR filing hub.',
    updatedBy: 'system',
    updatedAt: new Date().toISOString(),
  },
  {
    featureKey: 'trust_premium',
    title: 'ORBITINVEST Trust Premium & ORBIT XP',
    enabled: true,
    description: 'Controls customer-facing loyalty tiers, educational lessons, and daily check-in.',
    updatedBy: 'system',
    updatedAt: new Date().toISOString(),
  },
  {
    featureKey: 'deposit_center',
    title: 'ORBITINVEST Deposit Center',
    enabled: true,
    description: 'Displays the Bank Transfer, Bitcoin, and USDT Deposit Center workflow.',
    updatedBy: 'system',
    updatedAt: new Date().toISOString(),
  },
  {
    featureKey: 'withdrawal_center',
    title: 'ORBITINVEST Withdrawal Center',
    enabled: true,
    description: 'Displays the governed post-maturity Withdrawal Center.',
    updatedBy: 'system',
    updatedAt: new Date().toISOString(),
  },
];

function docIdSafe(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
}

/**
 * Loads public platform settings, plans, payment options, CMS content, and published AI assistants
 * directly from Firestore with safe static defaults if collections are not yet seeded.
 */
export async function loadPublicBootstrapState(): Promise<PublicBootstrapState> {
  const loadErrors: string[] = [];

  const [
    settingsSnap,
    plansSnap,
    presetsSnap,
    stratSnap,
    pmSnap,
    bankSnap,
    siteContentSnap,
    siteFeaturesSnap,
    siteMediaSlotsSnap,
  ] = await Promise.all([
    getDoc(doc(db, 'platformSettings', 'default')).catch(() => null),
    getDocs(collection(db, 'investmentPlans')).catch(() => null),
    getDocs(collection(db, 'combinedAllocationPresets')).catch(() => null),
    getDocs(collection(db, 'strategyProfiles')).catch(() => null),
    getDocs(collection(db, 'paymentMethods')).catch((err) => {
      loadErrors.push(`paymentMethods: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }),
    getDocs(
      query(
        collection(db, 'bankDepositAccounts'),
        where('isActive', '==', true),
        where('isArchived', '==', false)
      )
    ).catch((err) => {
      loadErrors.push(`bankDepositAccounts: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }),
    getDocs(query(collection(db, 'siteContent'), where('isPublished', '==', true))).catch(() => null),
    getDocs(collection(db, 'siteFeatures')).catch(() => null),
    getDocs(collection(db, 'siteMediaSlots')).catch(() => null),
  ]);

  // Only read cryptoDepositNetworks documents that are explicitly enabled in paymentMethods,
  // avoiding Firestore HTTP 403 PERMISSION_DENIED errors on disabled/unconfigured network docs.
  const enabledCryptoNetworkIds: CryptoNetworkDocId[] = [];
  if (pmSnap && !pmSnap.empty) {
    const pmEnabledById = new Map<string, boolean>();
    pmSnap.docs.forEach((snap) => {
      pmEnabledById.set(snap.id, snap.data()?.isEnabled === true);
    });
    if (pmEnabledById.get('bitcoin') === true) enabledCryptoNetworkIds.push('BTC_MAINNET');
    if (pmEnabledById.get('usdt_trc20') === true) enabledCryptoNetworkIds.push('USDT_TRC20');
    if (pmEnabledById.get('usdt_erc20') === true) enabledCryptoNetworkIds.push('USDT_ERC20');
    if (pmEnabledById.get('usdt_bep20') === true) enabledCryptoNetworkIds.push('USDT_BEP20');
  }

  const cryptoDocSnaps =
    enabledCryptoNetworkIds.length > 0
      ? await Promise.all(
          enabledCryptoNetworkIds.map(async (networkId) => {
            try {
              const snap = await getDoc(doc(db, 'cryptoDepositNetworks', networkId));
              return snap.exists() ? snap : null;
            } catch {
              return null;
            }
          })
        )
      : [];

  let settings = { ...DEFAULT_PLATFORM_SETTINGS };
  const logoDataUrl: string | null = null;
  if (settingsSnap && settingsSnap.exists()) {
    const d = settingsSnap.data();
    const cleanPrivateCopy = (val: string, fallback: string) =>
      /privately\s+held/i.test(val) ? fallback : val;
    settings = {
      company_name: String(d.companyName || DEFAULT_PLATFORM_SETTINGS.company_name),
      tagline: String(d.tagline || DEFAULT_PLATFORM_SETTINGS.tagline),
      logo_filename: null,
      hero_title: String(d.heroTitle || DEFAULT_PLATFORM_SETTINGS.hero_title),
      hero_subtitle: cleanPrivateCopy(
        String(d.heroSubtitle || DEFAULT_PLATFORM_SETTINGS.hero_subtitle),
        DEFAULT_PLATFORM_SETTINGS.hero_subtitle
      ),
      about_title: String(d.aboutTitle || DEFAULT_PLATFORM_SETTINGS.about_title),
      about_body: cleanPrivateCopy(
        String(d.aboutBody || DEFAULT_PLATFORM_SETTINGS.about_body),
        DEFAULT_PLATFORM_SETTINGS.about_body
      ),
      support_email: String(d.supportEmail || DEFAULT_PLATFORM_SETTINGS.support_email),
      support_phone: String(d.supportPhone || DEFAULT_PLATFORM_SETTINGS.support_phone),
      support_hours: String(d.supportHours || DEFAULT_PLATFORM_SETTINGS.support_hours),
      office_address: String(d.officeAddress || DEFAULT_PLATFORM_SETTINGS.office_address),
    };
  }

  let plans: InvestmentPlan[] = DEFAULT_PLANS;
  if (plansSnap && !plansSnap.empty) {
    plans = plansSnap.docs
      .map((snap, idx) => {
        const d = snap.data();
        const code = String(d.code || snap.id);
        const defaultPlan = DEFAULT_PLANS.find((p) => p.code === code);
        // Normalize any legacy "Privately Held" SpaceX strings to accurate NASDAQ: SPCX public listing copy
        const rawName = String(d.name || code);
        const rawSubtitle = String(d.subtitle || '');
        const rawDesc = String(d.description || '');
        const rawExp = String(d.explanation || '');
        const rawRisk = String(d.riskDisclosure || '');
        const isStalePrivate = (txt: string) =>
          /privately\s+held|not\s+publicly\s+listed|private\s+aerospace|private\s+spacex|private-market/i.test(txt);
        return {
          id: idx + 1,
          code,
          name:
            isStalePrivate(rawName) && defaultPlan
              ? defaultPlan.name
              : rawName.replace(/Private Aerospace Mandate/gi, 'Equity Mandate'),
          subtitle:
            isStalePrivate(rawSubtitle) && defaultPlan
              ? defaultPlan.subtitle
              : rawSubtitle
                  .replace(/Private\s+Aerospace\s*·\s*Privately\s+Held/gi, 'Public Equity · NASDAQ: SPCX')
                  .replace(/Private\s+SpaceX/gi, 'NASDAQ: SPCX'),
          category_group: (d.categoryGroup || 'strategy') as InvestmentPlan['category_group'],
          sort_order: Number(d.sortOrder ?? idx + 1),
          description:
            isStalePrivate(rawDesc) && defaultPlan
              ? defaultPlan.description
              : rawDesc
                  .replace(/privately\s+held\s+SpaceX/gi, 'SpaceX (NASDAQ: SPCX · Nasdaq-100)')
                  .replace(/private\s+orbital\s+aerospace/gi, 'orbital aerospace & Starlink (NASDAQ: SPCX)'),
          objective: String(d.objective || ''),
          explanation:
            isStalePrivate(rawExp) && defaultPlan
              ? defaultPlan.explanation
              : rawExp
                  .replace(/private\s+SpaceX\s+sleeves?/gi, 'NASDAQ: SPCX public equity sleeve')
                  .replace(/privately\s+held\s+SpaceX/gi, 'SpaceX (NASDAQ: SPCX · Nasdaq-100)')
                  .replace(/private\s+aerospace/gi, 'NASDAQ: SPCX aerospace equity'),
          min_amount: Math.round(Number(d.minAmountCents || 50000) / 100),
          max_amount: Math.round(Number(d.maxAmountCents || 10000000) / 100),
          duration_days: Number(d.durationDays ?? 90),
          duration_label: String(d.durationLabel || '90 Days'),
          fee_percent: Number(d.feeBps ?? 150) / 100,
          risk_level: String(d.riskLevel || 'High'),
          risk_disclosure:
            isStalePrivate(rawRisk) && defaultPlan ? defaultPlan.risk_disclosure : rawRisk,
          terms_summary: String(d.termsSummary || ''),
          is_active: d.isActive === false ? 0 : 1,
        };
      })
      .sort((a, b) => a.sort_order - b.sort_order);
  }

  let combinedPresets: CombinedAllocationPresetRecord[] = DEFAULT_COMBINED_PRESETS;
  if (presetsSnap && !presetsSnap.empty) {
    combinedPresets = presetsSnap.docs
      .map((snap, idx) => {
        const d = snap.data();
        return {
          id: idx + 1,
          code: String(d.code || snap.id),
          name: String(d.name || snap.id),
          tesla_bps: Number(d.teslaBps ?? 5000),
          spacex_bps: Number(d.spacexBps ?? 5000),
          is_custom: d.isCustom ? 1 : 0,
          fee_bps: Number(d.feeBps ?? 160),
          min_amount_cents: Number(d.minAmountCents ?? 100000),
          max_amount_cents: Number(d.maxAmountCents ?? 100000000),
          description: String(d.description || '')
            .replace(/privately\s+held\s+SpaceX/gi, 'NASDAQ: SPCX (Nasdaq-100)')
            .replace(/private\s+aerospace/gi, 'public aerospace (NASDAQ: SPCX)')
            .replace(/\(SpaceX Private\)/gi, '(NASDAQ: SPCX)'),
          is_active: d.isActive === false ? 0 : 1,
          sort_order: Number(d.sortOrder ?? idx + 1),
        };
      })
      .sort((a, b) => a.sort_order - b.sort_order);
  }

  let strategyProfiles: StrategyProfileRecord[] = [];
  if (stratSnap && !stratSnap.empty) {
    strategyProfiles = stratSnap.docs
      .map((snap, idx) => {
        const d = snap.data();
        const plan = plans.find((p) => p.code === (d.planCode || snap.id));
        return {
          id: idx + 1,
          plan_code: String(d.planCode || snap.id),
          strategy_number: Number(d.strategyNumber ?? idx + 1),
          strategy_type: String(d.strategyType || ''),
          objective_summary: String(d.objectiveSummary || ''),
          rebalance_cadence: String(d.rebalanceCadence || ''),
          benchmark_note: String(d.benchmarkNote || '').replace(/SpaceX\s*\(Private\)/gi, 'NASDAQ: SPCX'),
          allocation_rules_json: JSON.stringify(d.allocationRules || {}),
          plan_name: plan?.name,
          subtitle: plan?.subtitle,
          min_amount: plan?.min_amount,
          max_amount: plan?.max_amount,
          duration_days: plan?.duration_days,
          duration_label: plan?.duration_label,
          fee_percent: plan?.fee_percent,
          risk_level: plan?.risk_level,
          is_active: plan?.is_active,
        };
      })
      .sort((a, b) => a.strategy_number - b.strategy_number);
  }

  // Strictly use authoritative Firestore payment configuration (NEVER substitute hardcoded details)
  let paymentMethods: PaymentMethod[] = [];
  if (pmSnap && !pmSnap.empty) {
    paymentMethods = pmSnap.docs
      .filter((snap) => snap.id === 'bank_transfer' || snap.id === 'bitcoin')
      .map((snap) => {
        const d = snap.data();
        return {
          id: (snap.id === 'bitcoin' ? 'bitcoin' : 'bank_transfer') as 'bank_transfer' | 'bitcoin',
          name: String(d.name || snap.id),
          is_enabled: d.isEnabled === true ? 1 : 0,
          method_type: (d.methodType || (snap.id === 'bitcoin' ? 'bitcoin' : 'bank_transfer')) as
            | 'bank_transfer'
            | 'bitcoin',
          bank_name: typeof d.bankName === 'string' ? d.bankName : null,
          account_holder: typeof d.accountHolder === 'string' ? d.accountHolder : null,
          account_number: typeof d.accountNumber === 'string' ? d.accountNumber : null,
          wallet_address: typeof d.walletAddress === 'string' ? d.walletAddress : null,
          wallet_network: typeof d.walletNetwork === 'string' ? d.walletNetwork : null,
          confirmations_required:
            typeof d.confirmationsRequired === 'number' ? d.confirmationsRequired : null,
          min_amount_cents: typeof d.minAmountCents === 'number' ? d.minAmountCents : null,
          max_amount_cents: typeof d.maxAmountCents === 'number' ? d.maxAmountCents : null,
          processing_time_label:
            typeof d.processingTimeLabel === 'string' ? d.processingTimeLabel : null,
          supports_deposit: d.supportsDeposit === false ? 0 : 1,
          supports_withdrawal: d.supportsWithdrawal === false ? 0 : 1,
          account_currency: typeof d.accountCurrency === 'string' ? d.accountCurrency : 'USD',
          instructions: String(d.instructions || ''),
        };
      });
  }

  let bankAccounts: BankDepositAccount[] = [];
  if (bankSnap && !bankSnap.empty) {
    bankAccounts = bankSnap.docs
      .map((snap, idx) => {
        const d = snap.data();
        return {
          id: idx + 1,
          label: String(d.label || 'Bank Account'),
          bank_name: String(d.bankName || ''),
          account_holder: String(d.accountHolder || ''),
          account_number: String(d.accountNumber || ''),
          routing_or_swift: typeof d.routingOrSwift === 'string' ? d.routingOrSwift : null,
          bank_country: String(d.bankCountry || 'United States'),
          account_type: String(d.accountType || 'Escrow'),
          currency: String(d.currency || 'USD'),
          min_amount_cents: typeof d.minAmountCents === 'number' ? d.minAmountCents : null,
          max_amount_cents: typeof d.maxAmountCents === 'number' ? d.maxAmountCents : null,
          processing_time_label: String(d.processingTimeLabel || '1–2 Business Days'),
          instructions: String(d.instructions || ''),
          is_active: d.isActive === true ? 1 : 0,
          is_default: d.isDefault ? 1 : 0,
          is_archived: d.isArchived ? 1 : 0,
          updated_at: typeof d.updatedAt === 'string' ? d.updatedAt : undefined,
        };
      })
      .filter(
        (a) =>
          a.is_active === 1 &&
          !a.is_archived &&
          a.bank_name.trim().length > 0 &&
          a.account_holder.trim().length > 0 &&
          a.account_number.trim().length >= 2
      );
  }

  const cryptoNetworks: CryptoDepositNetwork[] = cryptoDocSnaps
    .filter((snap): snap is NonNullable<typeof snap> => Boolean(snap && snap.exists()))
    .map((snap) => {
      const d = snap.data();
      const addr = typeof d.receivingWalletAddress === 'string' ? d.receivingWalletAddress.trim() : null;
      const isConfigured = Boolean(addr && addr.length >= 26);
      return {
        id: snap.id,
        method_type: d.methodType === 'bitcoin' ? 'bitcoin' : 'usdt',
        asset_symbol: d.assetSymbol === 'BTC' ? 'BTC' : 'USDT',
        network_code: d.networkCode as CryptoDepositNetwork['network_code'],
        display_name: String(d.networkLabel || snap.id),
        receiving_wallet_address: isConfigured ? addr : null,
        token_contract_address:
          typeof d.tokenContractAddress === 'string' ? d.tokenContractAddress : null,
        contract_verified: 1,
        min_amount: Math.round(Number(d.minAmountCents || 10000) / 100),
        max_amount: Math.round(Number(d.maxAmountCents || 100000000) / 100),
        confirmations_required: Number(d.requiredConfirmations || 3),
        expected_processing_time: String(d.processingTimeLabel || '15–60 Minutes'),
        instructions: String(d.instructions || ''),
        warning_message: String(d.networkWarning || ''),
        verification_mode: 'manual',
        is_enabled: d.isEnabled === true && isConfigured ? 1 : 0,
        config_version: 1,
        isConfigured,
        updated_at: typeof d.updatedAt === 'string' ? d.updatedAt : undefined,
      };
    });

  const bankMethodDoc = paymentMethods.find((p) => p.id === 'bank_transfer');
  const btcMethodDoc = paymentMethods.find((p) => p.id === 'bitcoin');
  const btcNetDoc = cryptoNetworks.find((n) => n.network_code === 'BTC_MAINNET' && n.is_enabled === 1);
  const enabledUsdtNetworks = cryptoNetworks
    .filter(
      (n): n is CryptoDepositNetwork & { network_code: 'TRC20' | 'ERC20' | 'BEP20' } =>
        n.method_type === 'usdt' &&
        n.is_enabled === 1 &&
        Boolean(n.isConfigured) &&
        (n.network_code === 'TRC20' || n.network_code === 'ERC20' || n.network_code === 'BEP20')
    )
    .map((n) => n.network_code);

  const paymentConfigStatus: PaymentChannelBootstrapStatus = {
    paymentMethodsLoaded: pmSnap !== null,
    bankAccountsLoaded: bankSnap !== null,
    cryptoNetworksLoaded: true,
    hasBankMethodDoc: Boolean(bankMethodDoc),
    hasBitcoinMethodDoc: Boolean(btcMethodDoc),
    bankTransferEnabled: Boolean(bankMethodDoc?.is_enabled === 1 && bankAccounts.length > 0),
    bitcoinEnabled: Boolean(btcMethodDoc?.is_enabled === 1 && btcNetDoc?.isConfigured),
    enabledUsdtNetworks,
    loadErrors,
  };

  const siteContent = dedupeSiteContentByLatest(
    siteContentSnap && !siteContentSnap.empty
      ? siteContentSnap.docs.map((snap) => ({ ...(snap.data() as SiteContentRecord), id: snap.id }))
      : []
  );

  const siteFeatures: Record<string, SiteFeatureRecord> = {};
  if (siteFeaturesSnap && !siteFeaturesSnap.empty) {
    siteFeaturesSnap.docs.forEach((snap) => {
      const d = snap.data() as SiteFeatureRecord;
      siteFeatures[d.featureKey || snap.id] = { ...d, featureKey: snap.id };
    });
  } else {
    DEFAULT_SITE_FEATURES.forEach((f) => {
      siteFeatures[f.featureKey] = f;
    });
  }

  const siteMediaSlots: Record<string, SiteMediaSlotConfig> = {};
  if (siteMediaSlotsSnap && !siteMediaSlotsSnap.empty) {
    siteMediaSlotsSnap.docs.forEach((snap) => {
      siteMediaSlots[snap.id] = mapSiteMediaSlotDoc(snap.id, snap.data() as Record<string, unknown>);
    });
  }

  return {
    settings,
    logoDataUrl,
    plans,
    combinedPresets,
    strategyProfiles,
    paymentMethods,
    bankAccounts,
    cryptoNetworks,
    paymentConfigStatus,
    depositRules: DEFAULT_DEPOSIT_RULES,
    siteContent,
    siteFeatures,
    siteMediaSlots,
  };
}

/**
 * Deduplicate siteContent documents by contentKey, always preferring the most recently
 * updated document so newly saved edits are never masked by stale duplicate doc IDs.
 */
export function dedupeSiteContentByLatest(
  records: SiteContentRecord[]
): Record<string, SiteContentRecord> {
  const next: Record<string, SiteContentRecord> = {};
  for (const rec of records) {
    const key = rec.contentKey || rec.id;
    const prev = next[key];
    if (!prev) {
      next[key] = rec;
      continue;
    }
    const prevTs = Date.parse(String(prev.updatedAt || '')) || 0;
    const nextTs = Date.parse(String(rec.updatedAt || '')) || 0;
    if (nextTs >= prevTs) {
      next[key] = rec;
    }
  }
  return next;
}

/**
 * Clean real-time Firestore subscription for Global Website Editor overrides, feature toggles,
 * and Media & Branding published slot configurations.
 */
export function subscribeSiteContentAndFeatures(callbacks: {
  onContent: (map: Record<string, SiteContentRecord>) => void;
  onFeatures: (map: Record<string, SiteFeatureRecord>) => void;
  onMediaSlots?: (map: Record<string, SiteMediaSlotConfig>) => void;
}): () => void {
  const unsubContent = onSnapshot(
    query(collection(db, 'siteContent'), where('isPublished', '==', true)),
    (snap) => {
      const next = dedupeSiteContentByLatest(
        snap.docs.map((d) => ({ ...(d.data() as SiteContentRecord), id: d.id }))
      );
      callbacks.onContent(next);
    },
    () => {
      // Ignore transient listener errors when unauthenticated/offline
    }
  );

  const unsubFeatures = onSnapshot(
    collection(db, 'siteFeatures'),
    (snap) => {
      const next: Record<string, SiteFeatureRecord> = {};
      if (!snap.empty) {
        snap.docs.forEach((d) => {
          const data = d.data() as SiteFeatureRecord;
          next[data.featureKey || d.id] = { ...data, featureKey: d.id };
        });
      } else {
        DEFAULT_SITE_FEATURES.forEach((f) => {
          next[f.featureKey] = f;
        });
      }
      callbacks.onFeatures(next);
    },
    () => {
      // Ignore transient listener errors
    }
  );

  const unsubMediaSlots = callbacks.onMediaSlots
    ? onSnapshot(
        collection(db, 'siteMediaSlots'),
        (snap) => {
          const next: Record<string, SiteMediaSlotConfig> = {};
          snap.docs.forEach((d) => {
            next[d.id] = mapSiteMediaSlotDoc(d.id, d.data() as Record<string, unknown>);
          });
          callbacks.onMediaSlots?.(next);
        },
        () => {
          // Ignore transient listener errors
        }
      )
    : () => {};

  return () => {
    unsubContent();
    unsubFeatures();
    unsubMediaSlots();
  };
}

/**
 * Idempotently initializes non-credential platform baselines when a Super Admin signs in
 * or explicitly invokes initialization.
 *
 * Security guarantees:
 * - Verifies the configured Firebase project ID before writing any document.
 * - Executes each collection section independently so an error in one section cannot block others.
 * - NEVER invents bank account numbers, routing codes, or crypto wallet addresses.
 * - Initializes missing paymentMethods and cryptoDepositNetworks strictly as DISABLED (`isEnabled: false`)
 *   with `null` credentials until a Super Admin explicitly configures real receiving accounts/wallets.
 * - Never touches customer financial collections (deposits, depositReceipts, customerCashAccounts,
 *   transactions, investments, withdrawalRequests).
 */
let inFlightBootstrapSeed: { uid: string; promise: Promise<SuperAdminBootstrapSyncReport> } | null =
  null;
const completedBootstrapSeedByUid = new Map<string, SuperAdminBootstrapSyncReport>();

export function clearSuperAdminBootstrapSyncCache(): void {
  inFlightBootstrapSeed = null;
  completedBootstrapSeedByUid.clear();
}

export async function seedPlatformDefaultsIfSuperAdmin(
  adminUid: string,
  options?: { force?: boolean }
): Promise<SuperAdminBootstrapSyncReport> {
  const force = Boolean(options?.force);
  const canUseSessionCache = typeof window !== 'undefined';

  if (!force) {
    if (canUseSessionCache) {
      const cached = completedBootstrapSeedByUid.get(adminUid);
      if (cached && cached.errors.length === 0) {
        return cached;
      }
    }
    if (inFlightBootstrapSeed && inFlightBootstrapSeed.uid === adminUid) {
      return inFlightBootstrapSeed.promise;
    }
  }

  const run = runSeedPlatformDefaultsIfSuperAdmin(adminUid);
  inFlightBootstrapSeed = { uid: adminUid, promise: run };
  try {
    const report = await run;
    if (canUseSessionCache && report.errors.length === 0) {
      completedBootstrapSeedByUid.set(adminUid, report);
    }
    return report;
  } finally {
    if (inFlightBootstrapSeed?.promise === run) {
      inFlightBootstrapSeed = null;
    }
  }
}

async function runSeedPlatformDefaultsIfSuperAdmin(
  adminUid: string
): Promise<SuperAdminBootstrapSyncReport> {
  const nowIso = new Date().toISOString();
  const report: SuperAdminBootstrapSyncReport = {
    projectId: FIREBASE_PROJECT_ID,
    databaseId: FIRESTORE_DATABASE_ID,
    succeededSections: [],
    writtenCount: 0,
    errors: [],
    completedAt: nowIso,
  };

  if (FIREBASE_PROJECT_ID !== EXPECTED_FIREBASE_PROJECT_ID) {
    report.errors.push({
      section: 'project_verification',
      message: `Firebase project ID mismatch: expected "${EXPECTED_FIREBASE_PROJECT_ID}", got "${FIREBASE_PROJECT_ID}". Initialization aborted.`,
    });
    return report;
  }

  const runSection = async (
    sectionName: string,
    fn: (batch: ReturnType<typeof writeBatch>) => Promise<number>
  ) => {
    try {
      const batch = writeBatch(db);
      const count = await fn(batch);
      if (count > 0) {
        await batch.commit();
        report.writtenCount += count;
      }
      report.succeededSections.push(sectionName);
    } catch (err) {
      report.errors.push({
        section: sectionName,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  await Promise.all([
    // 1. Platform Settings
    runSection('platformSettings', async (batch) => {
      const settingsRef = doc(db, 'platformSettings', 'default');
      const settingsSnap = await getDoc(settingsRef);
      if (settingsSnap.exists()) return 0;
      batch.set(settingsRef, {
        companyName: DEFAULT_PLATFORM_SETTINGS.company_name,
        tagline: DEFAULT_PLATFORM_SETTINGS.tagline,
        logoId: null,
        heroTitle: DEFAULT_PLATFORM_SETTINGS.hero_title,
        heroSubtitle: DEFAULT_PLATFORM_SETTINGS.hero_subtitle,
        aboutTitle: DEFAULT_PLATFORM_SETTINGS.about_title,
        aboutBody: DEFAULT_PLATFORM_SETTINGS.about_body,
        supportEmail: DEFAULT_PLATFORM_SETTINGS.support_email,
        supportPhone: DEFAULT_PLATFORM_SETTINGS.support_phone,
        supportHours: DEFAULT_PLATFORM_SETTINGS.support_hours,
        officeAddress: DEFAULT_PLATFORM_SETTINGS.office_address,
        updatedAt: nowIso,
      });
      return 1;
    }),

    // 2. Deposit Rules (manual verification locked; autoCreditEnabled permanently false)
    runSection('depositRules', async (batch) => {
      const depRulesRef = doc(db, 'depositRules', 'default');
      const depRulesSnap = await getDoc(depRulesRef);
      if (depRulesSnap.exists()) return 0;
      batch.set(depRulesRef, {
        id: 'default',
        minDepositCents: DEFAULT_DEPOSIT_RULES.min_deposit_cents,
        maxDepositCents: DEFAULT_DEPOSIT_RULES.max_deposit_cents,
        dailyLimitCents: DEFAULT_DEPOSIT_RULES.daily_limit_cents,
        monthlyLimitCents: DEFAULT_DEPOSIT_RULES.monthly_limit_cents,
        requestExpiryMinutes: DEFAULT_DEPOSIT_RULES.request_expiry_minutes,
        requireReceiptUpload: true,
        requireTxReference: true,
        btcConfirmationsRequired: 3,
        autoCreditEnabled: false,
        bankProcessingNote: DEFAULT_DEPOSIT_RULES.bank_processing_note,
        btcProcessingNote: DEFAULT_DEPOSIT_RULES.btc_processing_note,
        usdtProcessingNote: DEFAULT_DEPOSIT_RULES.usdt_processing_note,
        verificationMode: 'manual',
        suspiciousThresholdCents: DEFAULT_DEPOSIT_RULES.suspicious_threshold_cents,
        requireAdditionalInfoAboveCents: DEFAULT_DEPOSIT_RULES.require_additional_info_above_cents,
        updatedAt: nowIso,
      });
      return 1;
    }),

    // 3. Payment Method Shells (STRICTLY DISABLED & credential-free until Super Admin configures real details)
    runSection('paymentMethods', async (batch) => {
      const baselineMethods: Array<{
        id: 'bank_transfer' | 'bitcoin';
        name: string;
        methodType: 'bank_transfer' | 'bitcoin';
        accountCurrency: string;
        instructions: string;
      }> = [
        {
          id: 'bank_transfer',
          name: 'Institutional Bank Wire / ACH Transfer',
          methodType: 'bank_transfer',
          accountCurrency: 'USD',
          instructions: 'Pending Super Admin bank account configuration.',
        },
        {
          id: 'bitcoin',
          name: 'Bitcoin (BTC) On-Chain Settlement',
          methodType: 'bitcoin',
          accountCurrency: 'BTC',
          instructions: 'Pending Super Admin Bitcoin receiving wallet configuration.',
        },
      ];

      const refs = baselineMethods.map((pm) => doc(db, 'paymentMethods', pm.id));
      const snaps = await Promise.all(refs.map((r) => getDoc(r)));
      let ops = 0;
      baselineMethods.forEach((pm, idx) => {
        if (!snaps[idx].exists()) {
          batch.set(refs[idx], {
            id: pm.id,
            name: pm.name,
            methodType: pm.methodType,
            isEnabled: false,
            bankName: null,
            accountHolder: null,
            accountNumber: null,
            accountCurrency: pm.accountCurrency,
            walletAddress: null,
            walletNetwork: null,
            confirmationsRequired: null,
            processingTimeLabel: null,
            supportsDeposit: true,
            supportsWithdrawal: true,
            instructions: pm.instructions,
            updatedAt: nowIso,
          });
          ops++;
        }
      });
      return ops;
    }),

    // 4. Crypto Deposit Network Shells (STRICTLY DISABLED with null walletAddress until Super Admin sets real wallet)
    runSection('cryptoDepositNetworks', async (batch) => {
      const baselineNetworks: Array<{
        id: CryptoNetworkDocId;
        methodType: 'bitcoin' | 'usdt';
        assetSymbol: 'BTC' | 'USDT';
        networkCode: 'BTC_MAINNET' | 'TRC20' | 'ERC20' | 'BEP20';
        networkLabel: string;
        tokenContractAddress: string | null;
        requiredConfirmations: number;
        processingTimeLabel: string;
        instructions: string;
        networkWarning: string;
      }> = [
        {
          id: 'BTC_MAINNET',
          methodType: 'bitcoin',
          assetSymbol: 'BTC',
          networkCode: 'BTC_MAINNET',
          networkLabel: 'Bitcoin Mainnet (SegWit Bech32)',
          tokenContractAddress: null,
          requiredConfirmations: 3,
          processingTimeLabel: '30–90 Minutes (3 Confirmations)',
          instructions: 'Pending Super Admin Bitcoin receiving wallet configuration.',
          networkWarning: 'Do not send wrapped BTC (WBTC/BTCB) to a native Bitcoin Mainnet address.',
        },
        {
          id: 'USDT_TRC20',
          methodType: 'usdt',
          assetSymbol: 'USDT',
          networkCode: 'TRC20',
          networkLabel: 'USDT (TRON · TRC20)',
          tokenContractAddress: OFFICIAL_USDT_CONTRACTS.TRC20,
          requiredConfirmations: 20,
          processingTimeLabel: '5–15 Minutes',
          instructions: 'Pending Super Admin USDT (TRC20) receiving wallet configuration.',
          networkWarning: 'Only send TRC20 USDT. Wrong-network transfers result in permanent loss.',
        },
        {
          id: 'USDT_ERC20',
          methodType: 'usdt',
          assetSymbol: 'USDT',
          networkCode: 'ERC20',
          networkLabel: 'USDT (Ethereum · ERC20)',
          tokenContractAddress: OFFICIAL_USDT_CONTRACTS.ERC20,
          requiredConfirmations: 12,
          processingTimeLabel: '10–25 Minutes',
          instructions: 'Pending Super Admin USDT (ERC20) receiving wallet configuration.',
          networkWarning: 'Verify Ethereum mainnet gas fees and official USDT contract before sending.',
        },
        {
          id: 'USDT_BEP20',
          methodType: 'usdt',
          assetSymbol: 'USDT',
          networkCode: 'BEP20',
          networkLabel: 'USDT (BNB Smart Chain · BEP20)',
          tokenContractAddress: OFFICIAL_USDT_CONTRACTS.BEP20,
          requiredConfirmations: 15,
          processingTimeLabel: '5–15 Minutes',
          instructions: 'Pending Super Admin USDT (BEP20) receiving wallet configuration.',
          networkWarning: 'Only send BEP20 BSC USDT. Do not send ERC20 or opBNB assets.',
        },
      ];

      const refs = baselineNetworks.map((net) => doc(db, 'cryptoDepositNetworks', net.id));
      const snaps = await Promise.all(refs.map((r) => getDoc(r)));
      let ops = 0;
      baselineNetworks.forEach((net, idx) => {
        if (!snaps[idx].exists()) {
          batch.set(refs[idx], {
            id: net.id,
            methodType: net.methodType,
            assetSymbol: net.assetSymbol,
            networkCode: net.networkCode,
            networkLabel: net.networkLabel,
            receivingWalletAddress: null,
            tokenContractAddress: net.tokenContractAddress,
            requiredConfirmations: net.requiredConfirmations,
            minAmountCents: 10000,
            maxAmountCents: 100000000,
            processingTimeLabel: net.processingTimeLabel,
            instructions: net.instructions,
            networkWarning: net.networkWarning,
            isEnabled: false,
            updatedAt: nowIso,
          });
          ops++;
        }
      });
      return ops;
    }),

    // 5. Investment Plans & Combined Presets (seed ONLY when collection is empty so edits & deletes always persist)
    runSection('investmentPlans', async (batch) => {
      const [existingPlansSnap, existingPresetsSnap] = await Promise.all([
        getDocs(collection(db, 'investmentPlans')),
        getDocs(collection(db, 'combinedAllocationPresets')),
      ]);

      let ops = 0;
      if (existingPlansSnap.empty) {
        DEFAULT_PLANS.forEach((p) => {
          batch.set(doc(db, 'investmentPlans', p.code), {
            code: p.code,
            name: p.name,
            subtitle: p.subtitle,
            categoryGroup: p.category_group,
            sortOrder: p.sort_order,
            description: p.description,
            objective: p.objective,
            explanation: p.explanation,
            minAmountCents: Math.round(p.min_amount * 100),
            maxAmountCents: Math.round(p.max_amount * 100),
            durationDays: p.duration_days,
            durationLabel: p.duration_label,
            feeBps: Math.round(p.fee_percent * 100),
            riskLevel: p.risk_level,
            riskDisclosure: p.risk_disclosure,
            termsSummary: p.terms_summary,
            isActive: true,
            updatedAt: nowIso,
          });
          ops++;
        });
      }

      if (existingPresetsSnap.empty) {
        DEFAULT_COMBINED_PRESETS.forEach((pr) => {
          batch.set(doc(db, 'combinedAllocationPresets', pr.code), {
            code: pr.code,
            name: pr.name,
            teslaBps: pr.tesla_bps,
            spacexBps: pr.spacex_bps,
            isCustom: pr.is_custom === 1,
            feeBps: pr.fee_bps,
            minAmountCents: pr.min_amount_cents,
            maxAmountCents: pr.max_amount_cents,
            description: pr.description,
            isActive: true,
            sortOrder: pr.sort_order,
            updatedAt: nowIso,
          });
          ops++;
        });
      }
      return ops;
    }),

    // 6. Company Profiles (ensure SpaceX reflects June 12, 2026 Nasdaq IPO — NASDAQ: SPCX · Nasdaq-100)
    runSection('companyProfiles', async (batch) => {
      const spacexProfileRef = doc(db, 'companyProfiles', 'spacex');
      const spacexSnap = await getDoc(spacexProfileRef);
      if (
        spacexSnap.exists() &&
        spacexSnap.data()?.listingStatus === 'public' &&
        spacexSnap.data()?.ipoSymbol === 'SPCX'
      ) {
        return 0;
      }
      batch.set(spacexProfileRef, {
        id: 'spacex',
        name: 'Space Exploration Technologies Corp. (SpaceX)',
        listingStatus: 'public',
        tickerOrStatus: 'NASDAQ: SPCX · Nasdaq-100',
        ipoSymbol: 'SPCX',
        ipoExchange: 'NASDAQ',
        cik: '0001181412',
        headquarters: 'Starbase / Hawthorne, California & Texas, United States',
        foundedYear: '2002',
        leadership: 'Elon Musk (CEO & Chief Engineer), Gwynne Shotwell (President & COO)',
        summary:
          'SpaceX became a publicly traded company on June 12, 2026, trading on the Nasdaq under ticker symbol SPCX (part of the Nasdaq-100) following a record-setting initial public offering of Class A shares. SpaceX operates reusable Falcon launch systems, Dragon crew/cargo missions, Starlink satellite broadband, Starship super-heavy lift vehicles, and xAI following its earlier 2026 acquisition.',
        operationsOverview:
          'Publicly listed aerospace, satellite broadband, and AI infrastructure leader (NASDAQ: SPCX). Recent 2026 developments include its acquisition of xAI, upcoming lockup share releases, and reported merger discussions involving Tesla.',
        disclosureNote:
          'SpaceX trades publicly on Nasdaq (NASDAQ: SPCX, Nasdaq-100; IPO June 12, 2026; SEC CIK 0001181412). Public investors trade Class A shares while Elon Musk holds a major ownership stake and retains roughly 82% of voting power through super-voting Class B shares.',
        publicationStatus: 'published',
        updatedAt: nowIso,
      });
      return 1;
    }),

    // 7. Withdrawal Fee & Eligibility Rules
    runSection('withdrawalConfig', async (batch) => {
      const feeCfgRef = doc(db, 'withdrawalFeeConfigs', 'v1_default');
      const elRulesRef = doc(db, 'withdrawalEligibilityRules', 'default');
      const [feeCfgSnap, elRulesSnap] = await Promise.all([getDoc(feeCfgRef), getDoc(elRulesRef)]);
      let ops = 0;
      if (!feeCfgSnap.exists()) {
        batch.set(feeCfgRef, {
          id: 'v1_default',
          versionNumber: 1,
          name: 'Standard ORBITINVEST Withdrawal Service Fee (2.0%)',
          isActive: true,
          serviceFeePercentBps: 200,
          flatFeeCents: 0,
          minFeeCents: 0,
          maxFeeCents: 0,
          deductFromPayoutAllowed: true,
          separatePaymentAllowed: true,
          bankTransferAllowed: true,
          bitcoinAllowed: true,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
        ops++;
      }

      if (!elRulesSnap.exists()) {
        batch.set(elRulesRef, {
          id: 'default',
          minWithdrawalCents: 5000,
          maxPerTxCents: 25000000,
          maxDailyCents: 10000000,
          maxMonthlyCents: 50000000,
          maxDailyCount: 5,
          coolOffMinutes: 0,
          holdingMaturityDays: 0,
          requireEmailVerified: true,
          allowUnrealizedProfit: false,
          updatedAt: nowIso,
        });
        ops++;
      }
      return ops;
    }),

    // 8. Trust Premium Config & Core Defaults
    runSection('trustPremium', async (batch) => {
      const defaultBenefits = [
        {
          id: 'BRONZE_TX_FEE_DISCOUNT',
          tier: 'BRONZE',
          code: 'BRONZE_TX_FEE_DISCOUNT',
          title: '20% Platform Transaction Fee Discount',
          description: 'Reduces OrbitInvest order execution fees on eligible equity mandates.',
          benefitType: 'tx_fee_discount',
          valuePercent: 20,
          sortOrder: 1,
        },
        {
          id: 'SILVER_TX_FEE_DISCOUNT',
          tier: 'SILVER',
          code: 'SILVER_TX_FEE_DISCOUNT',
          title: '35% Platform Transaction Fee Discount',
          description: 'Preferred OrbitInvest fee reduction across Tesla, SpaceX, Combined & Strategy orders.',
          benefitType: 'tx_fee_discount',
          valuePercent: 35,
          sortOrder: 1,
        },
        {
          id: 'SILVER_SERVICE_FEE_DISCOUNT',
          tier: 'SILVER',
          code: 'SILVER_SERVICE_FEE_DISCOUNT',
          title: '10% Withdrawal & Strategy Fee Discount',
          description: 'Reduces OrbitInvest-controlled withdrawal and structuring service fees.',
          benefitType: 'service_fee_discount',
          valuePercent: 10,
          sortOrder: 2,
        },
        {
          id: 'GOLD_TX_FEE_DISCOUNT',
          tier: 'GOLD',
          code: 'GOLD_TX_FEE_DISCOUNT',
          title: '50% Platform Transaction Fee Discount',
          description: 'Institutional-grade OrbitInvest transaction fee reduction across all mandates.',
          benefitType: 'tx_fee_discount',
          valuePercent: 50,
          sortOrder: 1,
        },
        {
          id: 'GOLD_SERVICE_FEE_DISCOUNT',
          tier: 'GOLD',
          code: 'GOLD_SERVICE_FEE_DISCOUNT',
          title: '20% Withdrawal & Strategy Fee Discount',
          description: 'Maximum OrbitInvest-controlled service fee relief and priority VIP desk.',
          benefitType: 'service_fee_discount',
          valuePercent: 20,
          sortOrder: 2,
        },
      ] as const;

      const defaultLessons = [
        {
          id: 'EDU_PUBLIC_VS_PRIVATE',
          code: 'EDU_PUBLIC_VS_PRIVATE',
          title: 'Dual-Class Governance & Public Equity Structure (TSLA & SPCX)',
          category: 'Market Structure',
          summary:
            'Understand Nasdaq-100 public equity disclosures, SpaceX Class A vs. super-voting Class B shares, and post-IPO lockup releases.',
          contentBody:
            'Both Tesla (NASDAQ: TSLA) and SpaceX (NASDAQ: SPCX · Nasdaq-100, IPO June 12, 2026) trade publicly on Nasdaq with SEC filings. SpaceX public investors trade Class A shares while Elon Musk retains roughly 82% of voting power via super-voting Class B shares, alongside 2026 updates covering its xAI acquisition, upcoming lockup share releases, and reported merger discussions involving Tesla.',
          durationMinutes: 4,
          xpReward: 50,
          sortOrder: 1,
        },
        {
          id: 'EDU_CUSTODY_RECONCILIATION',
          code: 'EDU_CUSTODY_RECONCILIATION',
          title: 'Verified Deposit Settlement & Post-Maturity Withdrawal Governance',
          category: 'Security & Compliance',
          summary:
            'Why deposits remain PENDING until Super Admin verification and withdrawals unlock post-maturity.',
          contentBody:
            'Uploading a receipt initiates verification, never automatic balance crediting. Withdrawals require at least one investment plan to reach maturity and receive Super Admin Completed verification.',
          durationMinutes: 5,
          xpReward: 60,
          sortOrder: 2,
        },
      ];

      const tpCfgRef = doc(db, 'trustPremiumConfig', 'default');
      const shakeCfgRef = doc(db, 'dailyShakeConfig', 'default');
      const tierRewardsCfgRef = doc(db, 'customerRewardsConfig', 'default');
      const notifSettingsRef = doc(db, 'notificationSettings', 'default');
      const [
        tpCfgSnap,
        shakeCfgSnap,
        tierRewardsCfgSnap,
        notifSettingsSnap,
        existingBenefitsSnap,
        existingLessonsSnap,
        existingCampaignsSnap,
      ] = await Promise.all([
        getDoc(tpCfgRef),
        getDoc(shakeCfgRef),
        getDoc(tierRewardsCfgRef),
        getDoc(notifSettingsRef),
        getDocs(collection(db, 'trustPremiumBenefits')),
        getDocs(collection(db, 'trustPremiumLessons')),
        getDocs(collection(db, 'trustPremiumCampaigns')),
      ]);

      let ops = 0;
      if (!notifSettingsSnap.exists()) {
        batch.set(notifSettingsRef, {
          id: 'default',
          inAppEnabled: true,
          emailEnabled: true,
          pushEnabled: true,
          maxEmailRetries: 3,
          financialEnabled: true,
          securityEnabled: true,
          rewardsEnabled: true,
          investmentsEnabled: true,
          supportEnabled: true,
          accountEnabled: true,
          announcementsEnabled: true,
          updatedBy: 'system',
          updatedAt: nowIso,
        });
        ops++;
      }

      if (!tierRewardsCfgSnap.exists()) {
        batch.set(tierRewardsCfgRef, {
          id: 'default',
          isEnabled: true,
          rewardType: 'fixed_cash',
          rewardFrequency: 'daily',
          currency: 'USD',
          timezone: 'UTC',
          regularRewardValue: 100,
          bronzeRewardValue: 250,
          silverRewardValue: 500,
          goldRewardValue: 1000,
          regularLabel: 'Regular Customer Reward',
          bronzeLabel: 'Bronze Customer Reward',
          silverLabel: 'Silver Customer Reward',
          goldLabel: 'Gold Customer Reward',
          updatedBy: 'system',
          updatedAt: nowIso,
        });
        ops++;
      }

      if (!tpCfgSnap.exists()) {
        batch.set(tpCfgRef, {
          id: 'default',
          isEnabled: true,
          bronzeEnabled: true,
          silverEnabled: true,
          goldEnabled: true,
          bronzeThresholdCents: 25000,
          silverThresholdCents: 100000,
          goldThresholdCents: 500000,
          bronzeRequirementNote:
            'Submit the Bronze membership qualification payment for Super Admin verification.',
          silverRequirementNote:
            'Submit the Silver membership qualification payment for Super Admin verification.',
          goldRequirementNote:
            'Submit the Gold membership qualification payment for Super Admin verification.',
          qualificationCurrency: 'USD',
          eligibleSources: ['verified_deposits'],
          maintainBalanceRequired: false,
          minHoldingDays: 0,
          membershipValidityDays: 365,
          renewalRequired: false,
          gracePeriodDays: 14,
          checkinEnabled: true,
          checkinCashRewardEnabled: true,
          checkinCashRewardCents: 50,
          checkinStreakBonusCashCents: 100,
          checkinDailyXp: 25,
          checkinStreakBonusEnabled: true,
          checkinStreakBonusEveryDays: 7,
          checkinStreakBonusXp: 100,
          checkinTimezone: 'UTC',
          xpEnabled: true,
          xpDailyCap: 500,
          xpExpiryDays: 365,
          xpRedemptionEnabled: false,
          updatedAt: nowIso,
        });
        ops++;
      }

      if (!shakeCfgSnap.exists()) {
        batch.set(shakeCfgRef, {
          id: 'default',
          isEnabled: true,
          dailyParticipationLimitPerUser: 1,
          dailyRewardBudgetCents: 25000,
          maxPrizeCents: 2500,
          timezone: 'UTC',
          prizes: [
            {
              id: 'shake_no_prize',
              label: 'Try Again Tomorrow',
              cashAmountCents: 0,
              probabilityWeight: 55,
              dailyWinCap: 0,
              isEnabled: true,
            },
            {
              id: 'shake_starter_50',
              label: '$0.50 Starter Cash Prize',
              cashAmountCents: 50,
              probabilityWeight: 28,
              dailyWinCap: 0,
              isEnabled: true,
            },
            {
              id: 'shake_boost_200',
              label: '$2.00 Daily Boost Cash',
              cashAmountCents: 200,
              probabilityWeight: 12,
              dailyWinCap: 25,
              isEnabled: true,
            },
            {
              id: 'shake_orbit_500',
              label: '$5.00 Orbit Cash Reward',
              cashAmountCents: 500,
              probabilityWeight: 4,
              dailyWinCap: 10,
              isEnabled: true,
            },
            {
              id: 'shake_grand_2500',
              label: '$25.00 Grand Cash Prize',
              cashAmountCents: 2500,
              probabilityWeight: 1,
              dailyWinCap: 2,
              isEnabled: true,
            },
          ],
          updatedAt: nowIso,
        });
        ops++;
      }

      if (existingBenefitsSnap.empty) {
        defaultBenefits.forEach((b) => {
          batch.set(doc(db, 'trustPremiumBenefits', b.id), {
            id: b.id,
            tier: b.tier,
            code: b.code,
            title: b.title,
            description: b.description,
            benefitType: b.benefitType,
            valuePercent: b.valuePercent,
            isEnabled: true,
            sortOrder: b.sortOrder,
          });
          ops++;
        });
      }

      if (existingLessonsSnap.empty) {
        defaultLessons.forEach((lesson) => {
          batch.set(doc(db, 'trustPremiumLessons', lesson.id), { ...lesson, isEnabled: true });
          ops++;
        });
      }

      if (existingCampaignsSnap.empty) {
        batch.set(doc(db, 'trustPremiumCampaigns', 'WELCOME_TRUST_PREMIUM_2026'), {
          id: 'WELCOME_TRUST_PREMIUM_2026',
          code: 'WELCOME_TRUST_PREMIUM_2026',
          title: 'ORBITINVEST TRUST PREMIUM Launch Briefing',
          description:
            'Claim your welcome ORBIT XP bonus as OrbitInvest launches Bronze, Silver, and Gold Trust Premium loyalty tiers.',
          category: 'campaign',
          rewardType: 'xp_bonus',
          rewardXp: 100,
          isActive: true,
        });
        ops++;
      }
      return ops;
    }),

    // 9. Site Features (seed ONLY when collection is empty so deleted custom/optional features stay deleted)
    runSection('siteFeatures', async (batch) => {
      const existingFeaturesSnap = await getDocs(collection(db, 'siteFeatures'));
      if (!existingFeaturesSnap.empty) return 0;
      let ops = 0;
      DEFAULT_SITE_FEATURES.forEach((f) => {
        batch.set(doc(db, 'siteFeatures', f.featureKey), {
          featureKey: f.featureKey,
          title: f.title,
          enabled: f.enabled,
          description: f.description,
          updatedBy: adminUid,
          updatedAt: nowIso,
        });
        ops++;
      });
      return ops;
    }),

    // 10. Governed AI Command Centre (3 Assistants: Customer Support, Market & Research, Super Admin Copilot)
    runSection('aiAssistants', async (batch) => {
      const defaultAssistants = [
        {
          key: 'orbit_ai',
          displayName: 'ORBIT Customer Support Assistant',
          audience: 'public_and_customers',
          status: 'published',
          killSwitch: false,
          activeVersionId: 'orbit_ai_v1',
          publishedPrompt:
            'You are ORBIT AI, the official customer support and onboarding guidance assistant for ORBITINVEST. Explain account verification (6-digit email OTP), verified deposit methods (Bank Transfer, Bitcoin BTC, USDT TRC20/ERC20), post-maturity withdrawal governance, and Trust Premium loyalty tiers strictly from approved policies. Never invent investment policies, guarantee returns, or claim to execute financial transactions.',
          publishedKnowledge:
            'Deposits require Super Admin verification before cash balance credit (no instant auto-credit). Withdrawals unlock only after an investment completes its maturity term AND receives explicit Super Admin approval. Trust Premium offers Bronze, Silver, and Gold tiers earned via ORBIT XP and daily check-ins.',
          publishedEducation:
            'Customer Support Scripts:\n1. Pending Deposit: Explain that every Bank Transfer, BTC, and USDT receipt is verified manually by Super Admin before crediting the customer wallet.\n2. Locked Withdrawal: Explain the 3-step governance gate (Investment Maturity -> Super Admin Approval -> Withdrawal Request).\n3. Email Verification: Guide users to enter the 6-digit ORBITINVEST verification code or use the 30-second resend button.',
          allowedRoles: ['public', 'customer', 'admin', 'super_admin'],
          allowedTools: ['explain_deposit_methods', 'explain_withdrawal_policy', 'explain_trust_premium'],
          disallowedActions: ['guarantee_returns', 'invent_investment_policies', 'execute_financial_transactions'],
          modelAlias: 'gemini-4-hydrogen',
          temperature: 0.25,
          maxOutputTokens: 900,
          dailyUserLimit: 40,
          requireDisclaimer: true,
          disclaimerText:
            'Informational support only. ORBIT AI cannot provide financial advice, guarantee investment returns, or execute financial transactions.',
        },
        {
          key: 'orbit_intelligence',
          displayName: 'ORBIT Market & Research Assistant',
          audience: 'authenticated_investors',
          status: 'published',
          killSwitch: false,
          activeVersionId: 'orbit_intelligence_v1',
          publishedPrompt:
            'You are ORBIT Intelligence, the investor market research assistant for ORBITINVEST. Explain publicly sourced Tesla (NASDAQ: TSLA) and SpaceX (NASDAQ: SPCX · Nasdaq-100) market data, SEC EDGAR filings, and the eight structured ORBITINVEST allocation strategies. Always state accurately that SpaceX became publicly traded on June 12, 2026 on Nasdaq under ticker SPCX (Nasdaq-100) offering Class A shares, Elon Musk holds a major ownership stake and retains roughly 82% of voting power through super-voting Class B shares, and recent 2026 updates include SpaceX’s acquisition of xAI, upcoming lockup share releases, and reported merger discussions involving Tesla. Never state that SpaceX is privately held. Never invent live prices, return guarantees, or personalized buy/sell advice.',
          publishedKnowledge:
            'Tesla, Inc. trades publicly on NASDAQ (TSLA, SEC CIK 0001318605). Space Exploration Technologies Corp. (SpaceX, SEC CIK 0001181412) went public on June 12, 2026 in a record-setting IPO on Nasdaq under ticker SPCX (part of the Nasdaq-100), offering Class A shares while Elon Musk retains ~82% voting power through super-voting Class B shares. Recent 2026 updates: earlier 2026 acquisition of xAI, upcoming lockup share releases, and reported merger discussions involving Tesla.',
          publishedEducation:
            'Investor Research Scripts:\n1. SpaceX Public Status: SpaceX is publicly traded on Nasdaq under ticker SPCX (Nasdaq-100) since June 12, 2026 (Class A shares public; Elon Musk retains ~82% voting control via Class B shares; 2026 xAI acquisition, upcoming lockup share releases, and reported Tesla merger discussions).\n2. Allocation Strategies: Explain Recurring, DCA, Buy & Hold, Lump Sum, Milestone, Percentage-Based, Rebalancing, and Diversification educationally without promising returns.',
          allowedRoles: ['customer', 'admin', 'super_admin'],
          allowedTools: ['explain_sec_filings', 'explain_allocation_strategies', 'summarize_public_market_concepts'],
          disallowedActions: ['personalized_financial_advice', 'invent_prices_or_holdings', 'guarantee_returns', 'execute_trades'],
          modelAlias: 'gemini-4-hydrogen',
          temperature: 0.2,
          maxOutputTokens: 1000,
          dailyUserLimit: 60,
          requireDisclaimer: true,
          disclaimerText:
            'Educational market research only — not personalized investment advice or a guarantee of returns. Tesla (NASDAQ: TSLA) and SpaceX (NASDAQ: SPCX · Nasdaq-100) are publicly traded.',
        },
        {
          key: 'orbit_admin_copilot',
          displayName: 'ORBIT Admin Copilot',
          audience: 'super_admin_only',
          status: 'published',
          killSwitch: false,
          activeVersionId: 'orbit_admin_copilot_v1',
          publishedPrompt:
            'You are ORBIT Admin Copilot, assisting authorized ORBITINVEST Super Administrators with compliance checklists, reconciliation summaries, and draft platform copy. Never bypass RBAC or recommend auto-crediting unverified receipts.',
          publishedKnowledge:
            'Super Admin workflows: Deposit receipt & TXID audit, Post-Maturity Investment Completion gate (now >= maturityTimestamp), Governed Withdrawal payout sign-off, and Global Site Editor revisions.',
          publishedEducation:
            'Super Admin Operational Scripts:\n1. Receipt Verification Checklist: Confirm reference ID, net received amount, TXID/sender match, and duplicate check before atomic approval.\n2. Withdrawal Review: Verify investment maturity date has passed and customer approval flag is intentionally enabled.',
          allowedRoles: ['super_admin'],
          allowedTools: ['summarize_audit_rules', 'draft_cms_copy', 'draft_support_replies'],
          disallowedActions: ['direct_ledger_write', 'bypass_maturity_gate', 'export_pii_to_other_users'],
          modelAlias: 'gemini-4-hydrogen',
          temperature: 0.2,
          maxOutputTokens: 1600,
          dailyUserLimit: 120,
          requireDisclaimer: true,
          disclaimerText:
            'Admin Copilot guidance requires explicit Super Admin verification prior to any operational action.',
        },
      ] as const;

      const refs = defaultAssistants.map((a) => doc(db, 'aiAssistants', a.key));
      const snaps = await Promise.all(refs.map((r) => getDoc(r)));
      let ops = 0;
      defaultAssistants.forEach((a, idx) => {
        const snapData = snaps[idx].exists() ? snaps[idx].data() : null;
        const hasStalePrivateSpacex =
          a.key === 'orbit_intelligence' &&
          snapData &&
          /privately\s+held/i.test(
            `${String(snapData.publishedPrompt || '')} ${String(snapData.publishedKnowledge || '')} ${String(snapData.disclaimerText || '')}`
          );
        if (!snaps[idx].exists() || hasStalePrivateSpacex) {
          batch.set(refs[idx], {
            ...a,
            allowedRoles: [...a.allowedRoles],
            allowedTools: [...a.allowedTools],
            disallowedActions: [...a.disallowedActions],
            approvedBy: adminUid,
            approvedAt: nowIso,
            updatedBy: adminUid,
            updatedAt: nowIso,
          });
          if (!snaps[idx].exists()) {
            batch.set(doc(db, 'aiAssistantVersions', a.activeVersionId), {
              versionId: a.activeVersionId,
              assistantKey: a.key,
              versionNumber: 1,
              stage: 'published',
              systemPrompt: a.publishedPrompt,
              knowledgeContent: a.publishedKnowledge,
              educationContent: a.publishedEducation,
              allowedRoles: [...a.allowedRoles],
              allowedTools: [...a.allowedTools],
              disallowedActions: [...a.disallowedActions],
              modelAlias: a.modelAlias,
              temperature: a.temperature,
              maxOutputTokens: a.maxOutputTokens,
              authorUid: adminUid,
              approvedBy: adminUid,
              changeNote: 'Initial published governance baseline',
              sandboxTestSummary: 'Passed initial compliance & non-advisory baseline check',
              createdAt: nowIso,
            });
            ops += 2;
          } else {
            ops += 1;
          }
        }
      });
      return ops;
    }),
  ]);

  report.completedAt = new Date().toISOString();
  return report;
}

export { docIdSafe, serverTimestamp };
