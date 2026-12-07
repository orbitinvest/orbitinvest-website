import { SiteContentRecord } from '../types';

export type CmsSurface = 'global_brand' | 'visitor' | 'customer' | 'admin';

export interface CmsFieldDefinition {
  key: string;
  surface: CmsSurface;
  group: string;
  label: string;
  description: string;
  defaultValue: string;
  multiline?: boolean;
}

export interface CmsSectionItem {
  id: string;
  surface: 'visitor' | 'customer' | 'admin';
  kind: 'builtin' | 'custom';
  builtinKey?: string;
  order: number;
  visible: boolean;
  eyebrow: string;
  headline: string;
  subtitle: string;
  body: string;
  bullets?: string[];
  ctaLabel?: string;
  ctaTarget?: string;
  styleTone?: 'navy' | 'gold' | 'emerald' | 'slate';
}

export interface CmsBannerConfig {
  enabled: boolean;
  badge: string;
  headline: string;
  message: string;
  ctaLabel: string;
  ctaUrl: string;
  tone: 'amber' | 'emerald' | 'sky' | 'rose';
}

export const CMS_LAYOUT_KEYS: Record<'visitor' | 'customer' | 'admin', string> = {
  visitor: 'cms.layout.visitor',
  customer: 'cms.layout.customer',
  admin: 'cms.layout.admin',
};

export const CMS_BLOCKS_CONFIG_KEY = 'cms.blocks.config';

export const CMS_BANNER_KEYS: Record<'visitor' | 'customer' | 'admin', string> = {
  visitor: 'cms.banner.visitor',
  customer: 'cms.banner.customer',
  admin: 'cms.banner.admin',
};

export const DEFAULT_CMS_BANNERS: Record<'visitor' | 'customer' | 'admin', CmsBannerConfig> = {
  visitor: {
    enabled: false,
    badge: 'ANNOUNCEMENT',
    headline: 'ORBITINVEST Platform Update',
    message: 'Explore verified Tesla (TSLA), SpaceX, and structured multi-strategy portfolios.',
    ctaLabel: 'Explore Opportunities',
    ctaUrl: '#opportunities',
    tone: 'amber',
  },
  customer: {
    enabled: false,
    badge: 'MEMBER NOTICE',
    headline: 'Important Investor Announcement',
    message: 'Review your active positions, verified deposits, and ORBIT TRUST PREMIUM privileges.',
    ctaLabel: 'View Portfolio',
    ctaUrl: '#dashboard',
    tone: 'emerald',
  },
  admin: {
    enabled: false,
    badge: 'ADMIN BRIEFING',
    headline: 'Super Admin Operational Notice',
    message: 'All deposit verifications, withdrawal approvals, and CMS publications are audited in Firestore.',
    ctaLabel: '',
    ctaUrl: '',
    tone: 'sky',
  },
};

export const DEFAULT_CMS_SECTIONS: Record<'visitor' | 'customer' | 'admin', CmsSectionItem[]> = {
  visitor: [
    {
      id: 'visitor_hero',
      surface: 'visitor',
      kind: 'builtin',
      builtinKey: 'hero',
      order: 0,
      visible: true,
      eyebrow: 'Institutional Aerospace & Mobility Platform',
      headline: 'Intelligence-Driven Investing. A Clearer View of Global Markets.',
      subtitle:
        'Explore financial intelligence, market developments and investment opportunities through a unified digital platform designed to support informed financial decision-making.',
      body: '',
      styleTone: 'navy',
    },
    {
      id: 'visitor_mandate_strip',
      surface: 'visitor',
      kind: 'builtin',
      builtinKey: 'mandate_strip',
      order: 1,
      visible: true,
      eyebrow: 'Trust & Custody Proof Strip',
      headline: 'Mandate Proof & Minimum Capital Strip',
      subtitle: 'Four institutional trust pillars beneath the hero banner.',
      body: '',
      styleTone: 'navy',
    },
    {
      id: 'visitor_opportunities',
      surface: 'visitor',
      kind: 'builtin',
      builtinKey: 'opportunities',
      order: 2,
      visible: true,
      eyebrow: 'Investment Categories',
      headline: 'Structured Opportunities Across Tesla, SpaceX & 8 Core Strategies',
      subtitle:
        'Every plan publishes transparent minimum amounts, fee schedules, custody rules, and risk disclosures before commitment.',
      body: '',
      styleTone: 'navy',
    },
    {
      id: 'visitor_intelligence',
      surface: 'visitor',
      kind: 'builtin',
      builtinKey: 'intelligence',
      order: 3,
      visible: true,
      eyebrow: 'Live Market & SEC Filings',
      headline: 'Tesla & SpaceX Research Intelligence Hub',
      subtitle:
        'Track publicly traded Tesla (TSLA) quotes, SpaceX (SPCX) quotes, SEC EDGAR filings, and 8 interactive strategy charts.',
      body: '',
      styleTone: 'navy',
    },
    {
      id: 'visitor_investors',
      surface: 'visitor',
      kind: 'builtin',
      builtinKey: 'investors',
      order: 4,
      visible: true,
      eyebrow: 'Institutional Ownership & Capital',
      headline: 'Major Institutional & Private Market Participants',
      subtitle: 'Reported ownership disclosures and verified institutional backers across mobility and aerospace.',
      body: '',
      styleTone: 'navy',
    },
    {
      id: 'visitor_how_it_works',
      surface: 'visitor',
      kind: 'builtin',
      builtinKey: 'how_it_works',
      order: 5,
      visible: true,
      eyebrow: 'Onboarding & Custody Workflow',
      headline: 'How ORBITINVEST Operates',
      subtitle: 'Four auditable steps from verified account registration to active portfolio reporting.',
      body: '',
      styleTone: 'navy',
    },
    {
      id: 'visitor_about',
      surface: 'visitor',
      kind: 'builtin',
      builtinKey: 'about',
      order: 6,
      visible: true,
      eyebrow: 'About ORBITINVEST',
      headline: 'Independent research, transparent custody, and structured portfolio discipline.',
      subtitle:
        'ORBITINVEST is an independent investment intelligence and portfolio administration platform providing verified deposit accounting across publicly traded Tesla (NASDAQ: TSLA) and SpaceX (NASDAQ: SPCX, IPO June 12, 2026), and eight distinct allocation strategies.',
      body: '',
      styleTone: 'navy',
    },
    {
      id: 'visitor_support',
      surface: 'visitor',
      kind: 'builtin',
      builtinKey: 'support',
      order: 7,
      visible: true,
      eyebrow: 'Investor Support Desk',
      headline: 'Speak Directly With Our Investor Operations Team',
      subtitle: 'Submit verified inquiries regarding custody, deposits, withdrawals, or portfolio allocation.',
      body: '',
      styleTone: 'navy',
    },
    {
      id: 'visitor_footer',
      surface: 'visitor',
      kind: 'builtin',
      builtinKey: 'footer',
      order: 8,
      visible: true,
      eyebrow: 'Site Footer',
      headline: 'Institutional Footer & Risk Disclosures',
      subtitle: 'Footer navigation links, copyright notice, and legal risk disclosures.',
      body: '',
      styleTone: 'slate',
    },
  ],
  customer: [
    {
      id: 'customer_kpis',
      surface: 'customer',
      kind: 'builtin',
      builtinKey: 'kpis',
      order: 0,
      visible: true,
      eyebrow: 'Portfolio Summary',
      headline: 'Verified Account Balances & Capital Overview',
      subtitle: 'Live reconciled balances synchronized directly from Firestore.',
      body: '',
      styleTone: 'navy',
    },
    {
      id: 'customer_performance_allocation',
      surface: 'customer',
      kind: 'builtin',
      builtinKey: 'performance_allocation',
      order: 1,
      visible: true,
      eyebrow: 'Analytics & Allocation',
      headline: 'Portfolio Performance Chart & Asset Allocation Donut',
      subtitle: 'Ledger-verified performance curve paired with live category allocation breakdown.',
      body: '',
      styleTone: 'navy',
    },
    {
      id: 'customer_investments_quick_actions',
      surface: 'customer',
      kind: 'builtin',
      builtinKey: 'investments_quick_actions',
      order: 2,
      visible: true,
      eyebrow: 'Holdings & Controls',
      headline: 'My Investments Grid & Quick Actions Panel',
      subtitle: 'Category balance tiles for Tesla, SpaceX, Combined, and Strategies plus quick funding actions.',
      body: '',
      styleTone: 'navy',
    },
    {
      id: 'customer_trust_card',
      surface: 'customer',
      kind: 'builtin',
      builtinKey: 'trust_premium_card',
      order: 3,
      visible: true,
      eyebrow: 'Loyalty & Tier Privileges',
      headline: 'ORBITINVEST TRUST PREMIUM',
      subtitle: 'Your Loyalty. Your Status. Your Rewards.',
      body: '',
      styleTone: 'gold',
    },
    {
      id: 'customer_daily_checkin',
      surface: 'customer',
      kind: 'builtin',
      builtinKey: 'daily_checkin',
      order: 4,
      visible: true,
      eyebrow: 'Daily Check-In Cash Benefit',
      headline: 'Daily Check-In Cash Rewards',
      subtitle: 'Check in daily for an independent Super Admin-configured cash benefit.',
      body: '',
      styleTone: 'emerald',
    },
    {
      id: 'customer_daily_shake',
      surface: 'customer',
      kind: 'builtin',
      builtinKey: 'daily_shake',
      order: 5,
      visible: false,
      eyebrow: 'Daily Shake Cash Prize',
      headline: 'Daily Shake Cash Prize Draw',
      subtitle: 'Shake daily for a server-verified chance to win cash prizes.',
      body: '',
      styleTone: 'gold',
    },
    {
      id: 'customer_activity',
      surface: 'customer',
      kind: 'builtin',
      builtinKey: 'recent_activity',
      order: 6,
      visible: true,
      eyebrow: 'Positions & Ledger Activity',
      headline: 'Recent Transactions, Strategy Spotlight & Quick Plans',
      subtitle: 'Monitor recent transactions, highlighted strategies, and quick investment links.',
      body: '',
      styleTone: 'navy',
    },
  ],
  admin: [
    {
      id: 'admin_overview_header',
      surface: 'admin',
      kind: 'builtin',
      builtinKey: 'overview_header',
      order: 0,
      visible: true,
      eyebrow: 'Super Admin Console',
      headline: 'Executive Financial Overview',
      subtitle:
        'Real-time authoritative Firestore ledgers across deposits, active & completed investments, cash, and payouts.',
      body: '',
      styleTone: 'navy',
    },
  ],
};

export const CMS_FIELD_REGISTRY: CmsFieldDefinition[] = [
  // ==================== GLOBAL BRAND & FEATURE RENAMING ====================
  {
    key: 'brand.company.name',
    surface: 'global_brand',
    group: 'Brand Identity & Feature Names',
    label: 'Platform Brand Name',
    description: 'Primary platform brand name displayed in headers, auth modals, and footers.',
    defaultValue: 'ORBITINVEST',
  },
  {
    key: 'brand.company.tagline',
    surface: 'global_brand',
    group: 'Brand Identity & Feature Names',
    label: 'Brand Tagline',
    description: 'Short tagline displayed under brand wordmarks and summaries.',
    defaultValue: 'Invest · Grow · Prosper',
  },
  {
    key: 'brand.trust_premium.full_name',
    surface: 'global_brand',
    group: 'Brand Identity & Feature Names',
    label: 'Loyalty Program Full Name (e.g. ORBITINVEST TRUST PREMIUM → ORBIT PREMIUM)',
    description: 'Renames "ORBITINVEST TRUST PREMIUM" everywhere across visitor, customer, and admin views.',
    defaultValue: 'ORBITINVEST TRUST PREMIUM',
  },
  {
    key: 'brand.trust_premium.name',
    surface: 'global_brand',
    group: 'Brand Identity & Feature Names',
    label: 'Loyalty Program Brand Name (e.g. ORBIT TRUST PREMIUM → ORBIT PREMIUM)',
    description: 'Renames "ORBIT TRUST PREMIUM" across cards, banners, headings, and descriptions.',
    defaultValue: 'ORBIT TRUST PREMIUM',
  },
  {
    key: 'brand.trust_premium.short_name',
    surface: 'global_brand',
    group: 'Brand Identity & Feature Names',
    label: 'Loyalty Program Menu / Short Label (e.g. Trust Premium → ORBIT PREMIUM)',
    description: 'Renames "Trust Premium" in customer sidebar menus, buttons, badges, and Super Admin tabs.',
    defaultValue: 'Trust Premium',
  },
  {
    key: 'brand.trust_premium.tagline',
    surface: 'global_brand',
    group: 'Brand Identity & Feature Names',
    label: 'Loyalty Program Subtitle / Tagline',
    description: 'Subtitle underneath the loyalty membership heading.',
    defaultValue: 'Your Loyalty. Your Status. Your Rewards.',
  },
  {
    key: 'brand.xp.name',
    surface: 'global_brand',
    group: 'Brand Identity & Feature Names',
    label: 'Rewards Points Name (e.g. ORBIT XP)',
    description: 'Renames ORBIT XP across check-ins, educational briefings, campaigns, and badges.',
    defaultValue: 'ORBIT XP',
  },
  {
    key: 'brand.copilot.name',
    surface: 'global_brand',
    group: 'Brand Identity & Feature Names',
    label: 'Super Admin Copilot Button Label',
    description: 'Label for the Super Admin copilot button.',
    defaultValue: 'ORBIT Admin Copilot',
  },

  // ==================== VISITOR WEBSITE: NAVIGATION & BUTTONS ====================
  {
    key: 'visitor.nav.overview',
    surface: 'visitor',
    group: 'Navigation & Header Buttons',
    label: 'Nav Link: Overview',
    description: 'Top navigation bar link to Overview.',
    defaultValue: 'Overview',
  },
  {
    key: 'visitor.nav.opportunities',
    surface: 'visitor',
    group: 'Navigation & Header Buttons',
    label: 'Nav Link: Opportunities',
    description: 'Top navigation bar link to Investment Opportunities.',
    defaultValue: 'Opportunities',
  },
  {
    key: 'visitor.nav.intelligence',
    surface: 'visitor',
    group: 'Navigation & Header Buttons',
    label: 'Nav Link: Intelligence',
    description: 'Top navigation bar link to Market Intelligence.',
    defaultValue: 'Intelligence',
  },
  {
    key: 'visitor.nav.investors',
    surface: 'visitor',
    group: 'Navigation & Header Buttons',
    label: 'Nav Link: Major Investors',
    description: 'Top navigation bar link to Major Investors.',
    defaultValue: 'Investors',
  },
  {
    key: 'visitor.nav.how_it_works',
    surface: 'visitor',
    group: 'Navigation & Header Buttons',
    label: 'Nav Link: How It Works',
    description: 'Top navigation bar link to How It Works.',
    defaultValue: 'How It Works',
  },
  {
    key: 'visitor.nav.about',
    surface: 'visitor',
    group: 'Navigation & Header Buttons',
    label: 'Nav Link: About',
    description: 'Top navigation bar link to About ORBITINVEST.',
    defaultValue: 'About',
  },
  {
    key: 'visitor.nav.support',
    surface: 'visitor',
    group: 'Navigation & Header Buttons',
    label: 'Nav Link: Support',
    description: 'Top navigation bar link to Investor Support.',
    defaultValue: 'Support',
  },
  {
    key: 'visitor.header.sign_in',
    surface: 'visitor',
    group: 'Navigation & Header Buttons',
    label: 'Header Button: Sign In',
    description: 'Button text for returning investors.',
    defaultValue: 'Sign In',
  },
  {
    key: 'visitor.header.create_account',
    surface: 'visitor',
    group: 'Navigation & Header Buttons',
    label: 'Header Button: Open Account',
    description: 'Primary registration button in top bar.',
    defaultValue: 'Create Account',
  },
  {
    key: 'visitor.header.dashboard_cta',
    surface: 'visitor',
    group: 'Navigation & Header Buttons',
    label: 'Header Button: Investor Dashboard',
    description: 'Shown to authenticated investors in the top navigation bar.',
    defaultValue: 'Investor Dashboard',
  },
  {
    key: 'visitor.header.admin_cta',
    surface: 'visitor',
    group: 'Navigation & Header Buttons',
    label: 'Header Button: Admin Console',
    description: 'Label for the Admin Portal button on the visitor site.',
    defaultValue: 'Admin Console',
  },

  // ==================== VISITOR WEBSITE: HERO SECTION ====================
  {
    key: 'visitor.hero.eyebrow',
    surface: 'visitor',
    group: 'Hero Section',
    label: 'Hero Eyebrow / Top Tag',
    description: 'Small uppercase eyebrow shown above the main homepage headline.',
    defaultValue: 'ORBITINVEST · INDEPENDENT MARKET INTELLIGENCE & PORTFOLIO ADMINISTRATION',
  },
  {
    key: 'homepage.hero.title',
    surface: 'visitor',
    group: 'Hero Section',
    label: 'Hero Main Headline',
    description: 'Primary H1 headline on the visitor landing page.',
    defaultValue: 'Intelligence-Driven Investing. A Clearer View of Global Markets.',
    multiline: true,
  },
  {
    key: 'homepage.hero.subtitle',
    surface: 'visitor',
    group: 'Hero Section',
    label: 'Hero Subtitle / Description',
    description: 'Supporting paragraph directly underneath the main hero headline.',
    defaultValue:
      'Explore financial intelligence, market developments and investment opportunities through a unified digital platform designed to support informed financial decision-making.',
    multiline: true,
  },
  {
    key: 'visitor.hero.cta_primary',
    surface: 'visitor',
    group: 'Hero Section',
    label: 'Hero Primary Button',
    description: 'Primary call-to-action button in the hero banner.',
    defaultValue: 'Start Investing Today',
  },
  {
    key: 'visitor.hero.cta_secondary',
    surface: 'visitor',
    group: 'Hero Section',
    label: 'Hero Secondary Button',
    description: 'Secondary button in the hero banner.',
    defaultValue: 'Explore Opportunities',
  },
  {
    key: 'visitor.hero.highlight_1_title',
    surface: 'visitor',
    group: 'Hero Section',
    label: 'Hero Pillar 1 Title',
    description: 'First institutional trust highlight under the hero.',
    defaultValue: 'Dual Public Equity Architecture (TSLA & SPCX)',
  },
  {
    key: 'visitor.hero.highlight_1_body',
    surface: 'visitor',
    group: 'Hero Section',
    label: 'Hero Pillar 1 Text',
    description: 'Description underneath Hero Pillar 1.',
    defaultValue: 'Transparent institutional research and accounting across publicly traded Tesla (NASDAQ: TSLA) and SpaceX (NASDAQ: SPCX · Nasdaq-100).',
    multiline: true,
  },
  {
    key: 'visitor.hero.highlight_2_title',
    surface: 'visitor',
    group: 'Hero Section',
    label: 'Hero Pillar 2 Title',
    description: 'Second institutional trust highlight under the hero.',
    defaultValue: 'Verified Deposit Custody',
  },
  {
    key: 'visitor.hero.highlight_2_body',
    surface: 'visitor',
    group: 'Hero Section',
    label: 'Hero Pillar 2 Text',
    description: 'Description underneath Hero Pillar 2.',
    defaultValue: 'Every bank transfer, Bitcoin, and USDT deposit is receipt-verified before ledger credit.',
    multiline: true,
  },
  {
    key: 'visitor.hero.highlight_3_title',
    surface: 'visitor',
    group: 'Hero Section',
    label: 'Hero Pillar 3 Title',
    description: 'Third institutional trust highlight under the hero.',
    defaultValue: 'Eight Structured Strategies',
  },
  {
    key: 'visitor.hero.highlight_3_body',
    surface: 'visitor',
    group: 'Hero Section',
    label: 'Hero Pillar 3 Text',
    description: 'Description underneath Hero Pillar 3.',
    defaultValue: 'Disciplined capital allocation models with published fee schedules and risk disclosures.',
    multiline: true,
  },

  // ==================== VISITOR WEBSITE: OPPORTUNITIES & STRATEGIES ====================
  {
    key: 'visitor.opportunities.eyebrow',
    surface: 'visitor',
    group: 'Investment Opportunities & Strategies',
    label: 'Opportunities Section Eyebrow',
    description: 'Label above the Tesla & SpaceX Investments heading.',
    defaultValue: 'Tesla & SpaceX Investments',
  },
  {
    key: 'visitor.opportunities.title',
    surface: 'visitor',
    group: 'Investment Opportunities & Strategies',
    label: 'Opportunities Section Headline',
    description: 'Main heading for the Tesla & SpaceX Equity Mandates section.',
    defaultValue: 'Tesla & SpaceX Equity Mandates',
  },
  {
    key: 'visitor.opportunities.subtitle',
    surface: 'visitor',
    group: 'Investment Opportunities & Strategies',
    label: 'Opportunities Section Subtitle',
    description: 'Explanatory paragraph underneath the Tesla & SpaceX Equity Mandates headline.',
    defaultValue:
      'Direct participation in Tesla (NASDAQ: TSLA) and SpaceX (NASDAQ: SPCX) equity with transparent mandate terms, clear fee structure, and explicit risk disclosures. Enter your preferred capital amount and proceed directly to verified deposit submission.',
    multiline: true,
  },
  {
    key: 'visitor.opportunities.cat1_title',
    surface: 'visitor',
    group: 'Investment Opportunities & Strategies',
    label: 'Category 01 Title (Tesla)',
    description: 'Heading for Category 01 Tesla Equity section.',
    defaultValue: '01 · Tesla Public Equity Access (NASDAQ: TSLA)',
  },
  {
    key: 'visitor.opportunities.cat1_subtitle',
    surface: 'visitor',
    group: 'Investment Opportunities & Strategies',
    label: 'Category 01 Subtitle',
    description: 'Explanatory text under Category 01 Tesla heading.',
    defaultValue: 'Direct public-market exposure tracked against official SEC EDGAR filings and live market pricing.',
    multiline: true,
  },
  {
    key: 'visitor.opportunities.cat2_title',
    surface: 'visitor',
    group: 'Investment Opportunities & Strategies',
    label: 'Category 02 Title (SpaceX)',
    description: 'Heading for Category 02 SpaceX Equity section.',
    defaultValue: '02 · SpaceX Public Equity Access (NASDAQ: SPCX)',
  },
  {
    key: 'visitor.opportunities.cat2_subtitle',
    surface: 'visitor',
    group: 'Investment Opportunities & Strategies',
    label: 'Category 02 Subtitle',
    description: 'Explanatory text under Category 02 SpaceX heading.',
    defaultValue: 'Direct public-market exposure tracked against official SEC filings, NASDAQ: SPCX market pricing, Starlink milestones, and launch cadence.',
    multiline: true,
  },
  {
    key: 'visitor.opportunities.cat3_title',
    surface: 'visitor',
    group: 'Investment Opportunities & Strategies',
    label: 'Category 03 Title (Combined)',
    description: 'Heading for Category 03 Combined Tesla + SpaceX section.',
    defaultValue: '03 · Combined Tesla + SpaceX Dual Allocation',
  },
  {
    key: 'visitor.opportunities.cat3_subtitle',
    surface: 'visitor',
    group: 'Investment Opportunities & Strategies',
    label: 'Category 03 Subtitle',
    description: 'Explanatory text under Category 03 Combined heading.',
    defaultValue: 'Select an institutional preset or customize your Tesla/SpaceX split with automated ledger tracking.',
    multiline: true,
  },
  {
    key: 'visitor.opportunities.cat4_title',
    surface: 'visitor',
    group: 'Investment Opportunities & Strategies',
    label: 'Category 04 Title (8 Strategies)',
    description: 'Heading for Category 04 Eight Structured Strategies.',
    defaultValue: '04 · Eight Distinct Investment Strategies',
  },
  {
    key: 'visitor.opportunities.cat4_subtitle',
    surface: 'visitor',
    group: 'Investment Opportunities & Strategies',
    label: 'Category 04 Subtitle',
    description: 'Explanatory text under Category 04 Strategies heading.',
    defaultValue: 'Choose from eight transparent, rule-based strategies tailored to capital preservation, momentum, or multi-tranche growth.',
    multiline: true,
  },
  {
    key: 'visitor.opportunities.invest_cta',
    surface: 'visitor',
    group: 'Investment Opportunities & Strategies',
    label: 'Plan Card Invest Button Label',
    description: 'Action button text on investment plan cards.',
    defaultValue: 'Select & Fund Allocation',
  },

  // ==================== VISITOR WEBSITE: INTELLIGENCE & INVESTORS ====================
  {
    key: 'visitor.intelligence.eyebrow',
    surface: 'visitor',
    group: 'Intelligence & Major Investors',
    label: 'Intelligence Hub Eyebrow',
    description: 'Eyebrow above the Market Intelligence section.',
    defaultValue: 'Verified Research & Market Data',
  },
  {
    key: 'visitor.intelligence.title',
    surface: 'visitor',
    group: 'Intelligence & Major Investors',
    label: 'Intelligence Hub Headline',
    description: 'Main heading for the Tesla & SpaceX Intelligence Hub.',
    defaultValue: 'Live Tesla & SpaceX Intelligence Hub',
  },
  {
    key: 'visitor.intelligence.subtitle',
    surface: 'visitor',
    group: 'Intelligence & Major Investors',
    label: 'Intelligence Hub Subtitle',
    description: 'Paragraph beneath the Market Intelligence headline.',
    defaultValue:
      'Review real-time market pricing, official SEC EDGAR filings, SpaceX (NASDAQ: SPCX) Nasdaq-100 disclosures, and corporate developments.',
    multiline: true,
  },
  {
    key: 'visitor.investors.eyebrow',
    surface: 'visitor',
    group: 'Intelligence & Major Investors',
    label: 'Major Investors Eyebrow',
    description: 'Eyebrow above the Major Investors Showcase.',
    defaultValue: 'Institutional Registry',
  },
  {
    key: 'visitor.investors.title',
    surface: 'visitor',
    group: 'Intelligence & Major Investors',
    label: 'Major Investors Headline',
    description: 'Main heading for the combined Major Investors section.',
    defaultValue: 'MAJOR INVESTORS – TESLA & SPACEX',
  },
  {
    key: 'visitor.investors.subtitle',
    surface: 'visitor',
    group: 'Intelligence & Major Investors',
    label: 'Major Investors Subtitle',
    description: 'Explanatory paragraph underneath Major Investors.',
    defaultValue:
      'Reported institutional holders and venture capital participants sourced from public filings and verified disclosures.',
    multiline: true,
  },

  // ==================== VISITOR WEBSITE: HOW IT WORKS ====================
  {
    key: 'visitor.how_it_works.eyebrow',
    surface: 'visitor',
    group: 'How It Works & Education',
    label: 'How It Works Eyebrow',
    description: 'Label above the How It Works section.',
    defaultValue: 'Process & Custody Transparency',
  },
  {
    key: 'visitor.how_it_works.title',
    surface: 'visitor',
    group: 'How It Works & Education',
    label: 'How It Works Headline',
    description: 'Main heading for the How It Works section.',
    defaultValue: 'Four Auditable Steps From Account Opening to Active Reporting',
  },
  {
    key: 'visitor.how_it_works.subtitle',
    surface: 'visitor',
    group: 'How It Works & Education',
    label: 'How It Works Subtitle',
    description: 'Introductory paragraph underneath How It Works.',
    defaultValue:
      'Every step is verified in our Firestore accounting ledger with clear fee disclosures and customer visibility.',
    multiline: true,
  },
  {
    key: 'visitor.how_it_works.step1_title',
    surface: 'visitor',
    group: 'How It Works & Education',
    label: 'Step 1 Headline',
    description: 'Title of onboarding step 1.',
    defaultValue: '1. Verify Your Investor Account',
  },
  {
    key: 'visitor.how_it_works.step1_body',
    surface: 'visitor',
    group: 'How It Works & Education',
    label: 'Step 1 Description',
    description: 'Text underneath onboarding step 1.',
    defaultValue: 'Register with verified email or Google authentication to establish your dedicated investor profile.',
    multiline: true,
  },
  {
    key: 'visitor.how_it_works.step2_title',
    surface: 'visitor',
    group: 'How It Works & Education',
    label: 'Step 2 Headline',
    description: 'Title of onboarding step 2.',
    defaultValue: '2. Submit Funded Deposit & Receipt',
  },
  {
    key: 'visitor.how_it_works.step2_body',
    surface: 'visitor',
    group: 'How It Works & Education',
    label: 'Step 2 Description',
    description: 'Text underneath onboarding step 2.',
    defaultValue: 'Fund via Bank Transfer, Bitcoin (BTC), or USDT and upload your payment proof for Super Admin verification.',
    multiline: true,
  },
  {
    key: 'visitor.how_it_works.step3_title',
    surface: 'visitor',
    group: 'How It Works & Education',
    label: 'Step 3 Headline',
    description: 'Title of onboarding step 3.',
    defaultValue: '3. Allocate Into Verified Strategies',
  },
  {
    key: 'visitor.how_it_works.step3_body',
    surface: 'visitor',
    group: 'How It Works & Education',
    label: 'Step 3 Description',
    description: 'Text underneath onboarding step 3.',
    defaultValue: 'Deploy verified capital into Tesla, SpaceX, Combined Dual Portfolios, or any of the eight structured strategies.',
    multiline: true,
  },
  {
    key: 'visitor.how_it_works.step4_title',
    surface: 'visitor',
    group: 'How It Works & Education',
    label: 'Step 4 Headline',
    description: 'Title of onboarding step 4.',
    defaultValue: '4. Track Realized Performance & Withdraw',
  },
  {
    key: 'visitor.how_it_works.step4_body',
    surface: 'visitor',
    group: 'How It Works & Education',
    label: 'Step 4 Description',
    description: 'Text underneath onboarding step 4.',
    defaultValue: 'Monitor ledger reports, earn ORBIT TRUST PREMIUM fee discounts, and request payouts upon maturity completion.',
    multiline: true,
  },

  // ==================== VISITOR WEBSITE: ABOUT, SUPPORT & FOOTER ====================
  {
    key: 'visitor.about.eyebrow',
    surface: 'visitor',
    group: 'About, Support & Footer',
    label: 'About Section Eyebrow',
    description: 'Eyebrow above the About section.',
    defaultValue: 'Institutional Governance',
  },
  {
    key: 'homepage.about.title',
    surface: 'visitor',
    group: 'About, Support & Footer',
    label: 'About Section Headline',
    description: 'Main heading of the About ORBITINVEST section.',
    defaultValue: 'Independent research, transparent custody, and structured portfolio discipline.',
    multiline: true,
  },
  {
    key: 'homepage.about.body',
    surface: 'visitor',
    group: 'About, Support & Footer',
    label: 'About Section Body Text',
    description: 'Full explanatory text underneath the About headline.',
    defaultValue:
      'ORBITINVEST is an independent investment intelligence and portfolio administration platform providing verified deposit accounting across publicly traded Tesla (NASDAQ: TSLA) and SpaceX (NASDAQ: SPCX, IPO June 12, 2026), and eight distinct allocation strategies.',
    multiline: true,
  },
  {
    key: 'visitor.support.eyebrow',
    surface: 'visitor',
    group: 'About, Support & Footer',
    label: 'Support Section Eyebrow',
    description: 'Eyebrow above the Investor Support section.',
    defaultValue: 'Investor Relations & Support',
  },
  {
    key: 'visitor.support.title',
    surface: 'visitor',
    group: 'About, Support & Footer',
    label: 'Support Section Headline',
    description: 'Main heading for the Contact / Support section.',
    defaultValue: 'Contact Our Investor Operations Desk',
  },
  {
    key: 'homepage.support.notice',
    surface: 'visitor',
    group: 'About, Support & Footer',
    label: 'Support Section Subtitle / Notice',
    description: 'Supporting text directly underneath the Support headline.',
    defaultValue:
      'Reach our custody and investor desk directly for account verification, deposit reconciliation, or allocation questions.',
    multiline: true,
  },
  {
    key: 'visitor.support.submit_cta',
    surface: 'visitor',
    group: 'About, Support & Footer',
    label: 'Support Form Submit Button',
    description: 'Button label on the public contact form.',
    defaultValue: 'Submit Investor Inquiry',
  },
  {
    key: 'visitor.footer.disclaimer',
    surface: 'visitor',
    group: 'About, Support & Footer',
    label: 'Footer Risk Disclosure & Legal Notice',
    description: 'Legal and investment risk disclosure shown in the site footer.',
    defaultValue:
      'ORBITINVEST is an independent investment intelligence and portfolio administration platform. All investments involve risk, including possible loss of principal. Tesla, Inc. (NASDAQ: TSLA) and Space Exploration Technologies Corp. (SpaceX, NASDAQ: SPCX, IPO June 12, 2026) are independent publicly traded companies unaffiliated with ORBITINVEST.',
    multiline: true,
  },
  {
    key: 'visitor.footer.copyright',
    surface: 'visitor',
    group: 'About, Support & Footer',
    label: 'Footer Copyright Notice',
    description: 'Bottom copyright line on the visitor website.',
    defaultValue: '© ORBITINVEST. All rights reserved.',
  },

  // ==================== CUSTOMER DASHBOARD: NAVIGATION & HEADERS ====================
  {
    key: 'customer.nav.dashboard',
    surface: 'customer',
    group: 'Customer Sidebar & Menu',
    label: 'Menu: Dashboard',
    description: 'Sidebar label for the Investor Overview tab.',
    defaultValue: 'Dashboard',
  },
  {
    key: 'customer.nav.investments',
    surface: 'customer',
    group: 'Customer Sidebar & Menu',
    label: 'Menu: Investments',
    description: 'Sidebar label for Investment Plans & Strategies.',
    defaultValue: 'Investments',
  },
  {
    key: 'customer.nav.deposit',
    surface: 'customer',
    group: 'Customer Sidebar & Menu',
    label: 'Menu: Deposit',
    description: 'Sidebar label for the Deposit Center.',
    defaultValue: 'Deposit',
  },
  {
    key: 'customer.nav.withdraw',
    surface: 'customer',
    group: 'Customer Sidebar & Menu',
    label: 'Menu: Withdraw',
    description: 'Sidebar label for the Withdrawal Center.',
    defaultValue: 'Withdraw',
  },
  {
    key: 'customer.nav.transactions',
    surface: 'customer',
    group: 'Customer Sidebar & Menu',
    label: 'Menu: Transactions',
    description: 'Sidebar label for Transaction History.',
    defaultValue: 'Transactions',
  },
  {
    key: 'customer.nav.reports',
    surface: 'customer',
    group: 'Customer Sidebar & Menu',
    label: 'Menu: Reports',
    description: 'Sidebar label for Intelligence & Reports.',
    defaultValue: 'Reports',
  },
  {
    key: 'customer.nav.portfolio',
    surface: 'customer',
    group: 'Customer Sidebar & Menu',
    label: 'Menu: Portfolio',
    description: 'Sidebar label for Portfolio Holdings.',
    defaultValue: 'Portfolio',
  },
  {
    key: 'customer.nav.trust_premium',
    surface: 'customer',
    group: 'Customer Sidebar & Menu',
    label: 'Menu: Loyalty Program Tab (e.g. Trust Premium → ORBIT PREMIUM)',
    description: 'Sidebar menu item for the loyalty / rewards program.',
    defaultValue: 'Trust Premium',
  },
  {
    key: 'customer.nav.referrals',
    surface: 'customer',
    group: 'Customer Sidebar & Menu',
    label: 'Menu: Referrals',
    description: 'Sidebar label for Referrals.',
    defaultValue: 'Referrals',
  },
  {
    key: 'customer.nav.settings',
    surface: 'customer',
    group: 'Customer Sidebar & Menu',
    label: 'Menu: Settings',
    description: 'Sidebar label for Account Settings.',
    defaultValue: 'Settings',
  },
  {
    key: 'customer.nav.support',
    surface: 'customer',
    group: 'Customer Sidebar & Menu',
    label: 'Menu: Support',
    description: 'Sidebar label for Investor Support.',
    defaultValue: 'Support',
  },
  {
    key: 'customer.dashboard.welcome_eyebrow',
    surface: 'customer',
    group: 'Customer Overview & Headings',
    label: 'Overview Eyebrow Label',
    description: 'Small eyebrow label above the customer dashboard greeting.',
    defaultValue: 'VERIFIED INVESTOR PORTAL',
  },
  {
    key: 'customer.dashboard.welcome_subtitle',
    surface: 'customer',
    group: 'Customer Overview & Headings',
    label: 'Overview Subtitle Underneath Greeting',
    description: 'Subtitle displayed underneath the investor greeting.',
    defaultValue: 'Monitor your reconciled balances, active positions, and investment performance in real time.',
    multiline: true,
  },
  {
    key: 'customer.dashboard.kpi_portfolio_value',
    surface: 'customer',
    group: 'Customer Overview & Headings',
    label: 'KPI Label: Total Portfolio Value',
    description: 'Title on the Total Portfolio Value metric card.',
    defaultValue: 'Total Portfolio Value',
  },
  {
    key: 'customer.dashboard.kpi_available_cash',
    surface: 'customer',
    group: 'Customer Overview & Headings',
    label: 'KPI Label: Available Cash',
    description: 'Title on the Available Cash Balance metric card.',
    defaultValue: 'Available Cash Balance',
  },
  {
    key: 'customer.dashboard.kpi_active_principal',
    surface: 'customer',
    group: 'Customer Overview & Headings',
    label: 'KPI Label: Active Invested Principal',
    description: 'Title on the Active Invested Principal metric card.',
    defaultValue: 'Active Invested Principal',
  },
  {
    key: 'customer.dashboard.kpi_realized_profit',
    surface: 'customer',
    group: 'Customer Overview & Headings',
    label: 'KPI Label: Realized Profit & Loss',
    description: 'Title on the Realized P&L metric card.',
    defaultValue: 'Realized Profit / Loss',
  },
  {
    key: 'customer.deposit.title',
    surface: 'customer',
    group: 'Deposit & Withdrawal Centers',
    label: 'Deposit Center Headline',
    description: 'Main title of the Customer Deposit Center.',
    defaultValue: 'Verified Deposit Center',
  },
  {
    key: 'customer.deposit.subtitle',
    surface: 'customer',
    group: 'Deposit & Withdrawal Centers',
    label: 'Deposit Center Subtitle',
    description: 'Explanatory text underneath the Deposit Center headline.',
    defaultValue:
      'Fund your ORBITINVEST ledger via Bank Transfer, Bitcoin (BTC), or USDT and upload your receipt for Super Admin reconciliation.',
    multiline: true,
  },
  {
    key: 'customer.withdraw.title',
    surface: 'customer',
    group: 'Deposit & Withdrawal Centers',
    label: 'Withdrawal Center Headline',
    description: 'Main title of the Customer Withdrawal Center.',
    defaultValue: 'Governed Withdrawal Center',
  },
  {
    key: 'customer.withdraw.subtitle',
    surface: 'customer',
    group: 'Deposit & Withdrawal Centers',
    label: 'Withdrawal Center Subtitle',
    description: 'Explanatory text underneath the Withdrawal Center headline.',
    defaultValue:
      'Request verified bank or Bitcoin payouts against completed, matured investments with full fee transparency.',
    multiline: true,
  },

  // ==================== CUSTOMER DASHBOARD: LOYALTY / TRUST PREMIUM ====================
  {
    key: 'customer.trust.card_cta',
    surface: 'customer',
    group: 'Loyalty Program (Trust Premium) Copy',
    label: 'Dashboard Card CTA Button',
    description: 'Primary button text on the dashboard loyalty card.',
    defaultValue: 'Explore Trust Premium',
  },
  {
    key: 'customer.trust.hero_subtitle',
    surface: 'customer',
    group: 'Loyalty Program (Trust Premium) Copy',
    label: 'Loyalty Page Introductory Description',
    description: 'Explanatory paragraph underneath the main Loyalty Program page headline.',
    defaultValue:
      'Unlock Bronze, Silver, and Gold transaction & service fee discounts based on verified ledger capital, daily engagement streaks, and educational briefings.',
    multiline: true,
  },
  {
    key: 'customer.trust.lessons_title',
    surface: 'customer',
    group: 'Loyalty Program (Trust Premium) Copy',
    label: 'Educational Briefings Section Headline',
    description: 'Heading for the educational lessons & briefings block.',
    defaultValue: 'Investor Educational Briefings',
  },
  {
    key: 'customer.trust.lessons_subtitle',
    surface: 'customer',
    group: 'Loyalty Program (Trust Premium) Copy',
    label: 'Educational Briefings Subtitle',
    description: 'Text underneath the Educational Briefings headline.',
    defaultValue: 'Complete structured market briefings authored by ORBITINVEST to earn verified ORBIT XP.',
    multiline: true,
  },
  {
    key: 'customer.trust.campaigns_title',
    surface: 'customer',
    group: 'Loyalty Program (Trust Premium) Copy',
    label: 'Promotional Campaigns Section Headline',
    description: 'Heading for active promotional campaigns & rewards.',
    defaultValue: 'Active Campaigns & Member Announcements',
  },
  {
    key: 'customer.trust.campaigns_subtitle',
    surface: 'customer',
    group: 'Loyalty Program (Trust Premium) Copy',
    label: 'Promotional Campaigns Subtitle',
    description: 'Text underneath the Campaigns & Announcements headline.',
    defaultValue: 'Claim active member reward milestones and review official platform campaigns.',
    multiline: true,
  },

  // ==================== SUPER ADMIN DASHBOARD ====================
  {
    key: 'admin.header.super_badge',
    surface: 'admin',
    group: 'Super Admin Navigation & Headers',
    label: 'Super Admin Header Role Badge',
    description: 'Badge shown next to the logo in the Super Admin header.',
    defaultValue: 'Super Administrator',
  },
  {
    key: 'admin.nav.overview',
    surface: 'admin',
    group: 'Super Admin Navigation & Headers',
    label: 'Admin Menu: Overview',
    description: 'Sidebar label for Executive Overview.',
    defaultValue: 'Overview',
  },
  {
    key: 'admin.nav.payments',
    surface: 'admin',
    group: 'Super Admin Navigation & Headers',
    label: 'Admin Menu: Deposits & Orders',
    description: 'Sidebar label for Deposit & Order approvals.',
    defaultValue: 'Deposits & Orders',
  },
  {
    key: 'admin.nav.withdrawals',
    surface: 'admin',
    group: 'Super Admin Navigation & Headers',
    label: 'Admin Menu: Withdrawals',
    description: 'Sidebar label for Withdrawal Governance.',
    defaultValue: 'Withdrawals',
  },
  {
    key: 'admin.nav.customers',
    surface: 'admin',
    group: 'Super Admin Navigation & Headers',
    label: 'Admin Menu: Customers',
    description: 'Sidebar label for Customer Accounts.',
    defaultValue: 'Customers',
  },
  {
    key: 'admin.nav.plans',
    surface: 'admin',
    group: 'Super Admin Navigation & Headers',
    label: 'Admin Menu: Plans & Strategies',
    description: 'Sidebar label for Investment Plans & Strategies.',
    defaultValue: 'Plans & Strategies',
  },
  {
    key: 'admin.nav.trust_premium',
    surface: 'admin',
    group: 'Super Admin Navigation & Headers',
    label: 'Admin Menu: Loyalty & XP Tab',
    description: 'Sidebar label for Trust Premium & XP management.',
    defaultValue: 'Trust Premium & XP',
  },
  {
    key: 'admin.nav.cms',
    surface: 'admin',
    group: 'Super Admin Navigation & Headers',
    label: 'Admin Menu: Global CMS & AI',
    description: 'Sidebar label for the Global Content Management System.',
    defaultValue: 'Global CMS & AI',
  },
  {
    key: 'admin.nav.settings',
    surface: 'admin',
    group: 'Super Admin Navigation & Headers',
    label: 'Admin Menu: Settings & Support',
    description: 'Sidebar label for Platform Settings & Support Tickets.',
    defaultValue: 'Settings & Support',
  },
  {
    key: 'admin.overview.title',
    surface: 'admin',
    group: 'Super Admin Navigation & Headers',
    label: 'Admin Overview Headline',
    description: 'Main heading on the Super Admin Overview screen.',
    defaultValue: 'Executive Financial Overview',
  },
  {
    key: 'admin.overview.subtitle',
    surface: 'admin',
    group: 'Super Admin Navigation & Headers',
    label: 'Admin Overview Subtitle',
    description: 'Explanatory subtitle underneath the Admin Overview heading.',
    defaultValue:
      'Real-time authoritative Firestore ledgers across deposits, active & completed investments, cash, and payouts.',
    multiline: true,
  },
  {
    key: 'admin.gate.title',
    surface: 'admin',
    group: 'Super Admin Navigation & Headers',
    label: 'Admin Security Gate Headline',
    description: 'Title shown on the Super Admin login gate.',
    defaultValue: 'ORBITINVEST Administrator Portal',
  },
  {
    key: 'admin.gate.subtitle',
    surface: 'admin',
    group: 'Super Admin Navigation & Headers',
    label: 'Admin Security Gate Subtitle',
    description: 'Subtitle shown on the Super Admin login gate.',
    defaultValue:
      'Sign in with your verified administrator Firebase account. Financial ledger approvals require Super Admin authorization in Firestore.',
    multiline: true,
  },
];

export const CMS_FIELD_MAP: Record<string, CmsFieldDefinition> = Object.fromEntries(
  CMS_FIELD_REGISTRY.map((f) => [f.key, f])
);

/**
 * Applies global feature/brand renames (e.g. "ORBIT TRUST PREMIUM" -> "ORBIT PREMIUM")
 * across any string so renaming a core feature in the CMS automatically propagates everywhere.
 */
export function applyGlobalFeatureRenames(
  text: string,
  lookup: (key: string) => string | null
): string {
  if (!text) return text;
  let result = text;

  const fullTp = lookup('brand.trust_premium.full_name');
  const brandTp = lookup('brand.trust_premium.name');
  const shortTp = lookup('brand.trust_premium.short_name');
  const xpName = lookup('brand.xp.name');
  const copilotName = lookup('brand.copilot.name');

  if (fullTp && fullTp !== 'ORBITINVEST TRUST PREMIUM') {
    result = result.replace(/ORBITINVEST TRUST PREMIUM/gi, fullTp);
  } else if (brandTp && brandTp !== 'ORBIT TRUST PREMIUM') {
    result = result.replace(/ORBITINVEST TRUST PREMIUM/gi, brandTp);
  }

  if (brandTp && brandTp !== 'ORBIT TRUST PREMIUM') {
    result = result.replace(/ORBIT TRUST PREMIUM/gi, brandTp);
  }

  if (shortTp && shortTp !== 'Trust Premium') {
    result = result.replace(/Trust Premium/gi, shortTp);
  } else if (brandTp && brandTp !== 'ORBIT TRUST PREMIUM') {
    result = result.replace(/Trust Premium/gi, brandTp);
  }

  if (xpName && xpName !== 'ORBIT XP') {
    result = result.replace(/ORBIT XP/g, xpName);
  }
  if (copilotName && copilotName !== 'ORBIT Admin Copilot') {
    result = result.replace(/ORBIT Admin Copilot/g, copilotName);
  }

  return result;
}

export function parseCmsSections(
  surface: 'visitor' | 'customer' | 'admin',
  rawJson?: string | null
): CmsSectionItem[] {
  const defaults = DEFAULT_CMS_SECTIONS[surface];
  if (!rawJson || !rawJson.trim()) {
    return defaults.map((s) => ({ ...s }));
  }
  try {
    const parsed = JSON.parse(rawJson);
    if (!Array.isArray(parsed)) return defaults.map((s) => ({ ...s }));

    const validItems: CmsSectionItem[] = [];
    const seenBuiltin = new Set<string>();

    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Partial<CmsSectionItem>;
      const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : '';
      if (!id) continue;
      const kind = obj.kind === 'custom' ? 'custom' : 'builtin';
      if (kind === 'builtin' && typeof obj.builtinKey === 'string') {
        seenBuiltin.add(obj.builtinKey);
      }
      validItems.push({
        id,
        surface,
        kind,
        builtinKey: typeof obj.builtinKey === 'string' ? obj.builtinKey : undefined,
        order: typeof obj.order === 'number' && Number.isFinite(obj.order) ? obj.order : validItems.length,
        visible: obj.visible !== false,
        eyebrow: typeof obj.eyebrow === 'string' ? obj.eyebrow : '',
        headline: typeof obj.headline === 'string' ? obj.headline : '',
        subtitle: typeof obj.subtitle === 'string' ? obj.subtitle : '',
        body: typeof obj.body === 'string' ? obj.body : '',
        bullets: Array.isArray(obj.bullets)
          ? obj.bullets.filter((b): b is string => typeof b === 'string' && b.trim().length > 0)
          : [],
        ctaLabel: typeof obj.ctaLabel === 'string' ? obj.ctaLabel : '',
        ctaTarget: typeof obj.ctaTarget === 'string' ? obj.ctaTarget : '',
        styleTone:
          obj.styleTone === 'gold' || obj.styleTone === 'emerald' || obj.styleTone === 'slate'
            ? obj.styleTone
            : 'navy',
      });
    }

    // Ensure any newly introduced built-in sections remain available
    for (const def of defaults) {
      if (def.builtinKey && !seenBuiltin.has(def.builtinKey)) {
        validItems.push({ ...def, order: validItems.length });
      }
    }

    return validItems
      .sort((a, b) => a.order - b.order)
      .map((item, idx) => ({ ...item, order: idx }));
  } catch {
    return defaults.map((s) => ({ ...s }));
  }
}

export function serializeCmsSections(sections: CmsSectionItem[]): string {
  const normalized = sections.map((s, idx) => ({
    ...s,
    order: idx,
  }));
  return JSON.stringify(normalized);
}

export function parseCmsBanner(
  surface: 'visitor' | 'customer' | 'admin',
  rawJson?: string | null
): CmsBannerConfig {
  const def = DEFAULT_CMS_BANNERS[surface];
  if (!rawJson || !rawJson.trim()) return { ...def };
  try {
    const parsed = JSON.parse(rawJson) as Partial<CmsBannerConfig>;
    return {
      enabled: Boolean(parsed.enabled),
      badge: typeof parsed.badge === 'string' ? parsed.badge : def.badge,
      headline: typeof parsed.headline === 'string' ? parsed.headline : def.headline,
      message: typeof parsed.message === 'string' ? parsed.message : def.message,
      ctaLabel: typeof parsed.ctaLabel === 'string' ? parsed.ctaLabel : '',
      ctaUrl: typeof parsed.ctaUrl === 'string' ? parsed.ctaUrl : '',
      tone:
        parsed.tone === 'emerald' || parsed.tone === 'sky' || parsed.tone === 'rose'
          ? parsed.tone
          : 'amber',
    };
  } catch {
    return { ...def };
  }
}

export function resolveSiteContentValue(
  key: string,
  siteContent: Record<string, SiteContentRecord>,
  previewOverrides: Record<string, string>,
  isPreviewMode: boolean
): string | null {
  if (isPreviewMode && Object.prototype.hasOwnProperty.call(previewOverrides, key)) {
    const raw = previewOverrides[key];
    if (typeof raw === 'string') {
      // Explicit empty string means Super Admin intentionally cleared/removed this content (zero trace, no fallback)
      return raw.trim() === '' ? '' : raw;
    }
  }
  const rec = siteContent[key];
  if (rec && rec.isPublished && typeof rec.content === 'string') {
    // Explicit published empty string means content was completely removed (do NOT fall back to default copy)
    return rec.content.trim() === '' ? '' : rec.content;
  }
  return null;
}

// ==================== GRANULAR ON/OFF VISIBILITY & DRAG-AND-DROP BLOCK CONTROLS ====================

export type CmsBlockCategory =
  | 'visitor'
  | 'investments'
  | 'market'
  | 'customer'
  | 'features_tests';

export interface CmsBlockItemDef {
  id: string;
  groupId: string;
  label: string;
  description: string;
  category: CmsBlockCategory;
  defaultVisible: boolean;
  linkedFeatureKey?: string;
}

export interface CmsBlockGroupDef {
  groupId: string;
  title: string;
  description: string;
  category: CmsBlockCategory;
  surface: 'visitor' | 'customer' | 'global';
  parentBuiltinKey?: string;
  reorderable: boolean;
  items: CmsBlockItemDef[];
}

export interface CmsBlockControlState {
  visibility: Record<string, boolean>;
  orders: Record<string, string[]>;
}

export const CMS_BLOCK_GROUPS: CmsBlockGroupDef[] = [
  {
    groupId: 'visitor_nav',
    title: 'Visitor Header Navigation Links',
    description: 'Drag to reorder or switch individual top navigation menu items ON/OFF.',
    category: 'visitor',
    surface: 'visitor',
    parentBuiltinKey: 'hero',
    reorderable: true,
    items: [
      { id: 'nav.overview', groupId: 'visitor_nav', label: 'Nav: Overview', description: 'Top link scrolling to hero overview.', category: 'visitor', defaultVisible: true },
      { id: 'nav.opportunities', groupId: 'visitor_nav', label: 'Nav: Opportunities', description: 'Top link to investment categories & plans.', category: 'visitor', defaultVisible: true },
      { id: 'nav.intelligence', groupId: 'visitor_nav', label: 'Nav: Intelligence', description: 'Top link to Live Market Intelligence Centre.', category: 'visitor', defaultVisible: true },
      { id: 'nav.investors', groupId: 'visitor_nav', label: 'Nav: Investors', description: 'Top link to Major Investors directory.', category: 'visitor', defaultVisible: true },
      { id: 'nav.how_it_works', groupId: 'visitor_nav', label: 'Nav: How It Works', description: 'Top link to 4-step onboarding workflow.', category: 'visitor', defaultVisible: true },
      { id: 'nav.about', groupId: 'visitor_nav', label: 'Nav: About', description: 'Top link to About ORBITINVEST.', category: 'visitor', defaultVisible: true },
      { id: 'nav.support', groupId: 'visitor_nav', label: 'Nav: Support', description: 'Top link to Investor Support form.', category: 'visitor', defaultVisible: true },
    ],
  },
  {
    groupId: 'visitor_hero_elements',
    title: 'Hero Cards, CTAs & Snapshot Blocks',
    description: 'Independently enable/disable or reorder hero buttons, logos, media showcase, and live snapshot cards.',
    category: 'visitor',
    surface: 'visitor',
    parentBuiltinKey: 'hero',
    reorderable: true,
    items: [
      { id: 'hero.cta_explore', groupId: 'visitor_hero_elements', label: 'Hero CTA: Explore Opportunities', description: 'Primary gold button linking to investment plans.', category: 'visitor', defaultVisible: true },
      { id: 'hero.cta_portal', groupId: 'visitor_hero_elements', label: 'Hero CTA: Access Investor Portal / Sign In', description: 'Secondary dark button opening sign-in or dashboard.', category: 'visitor', defaultVisible: true },
      { id: 'hero.cta_register', groupId: 'visitor_hero_elements', label: 'Hero CTA: Create Account Link', description: 'Quick registration link next to primary buttons.', category: 'visitor', defaultVisible: true },
      { id: 'hero.brand_logos', groupId: 'visitor_hero_elements', label: 'Hero Flagship Brand Logos (Tesla & SpaceX)', description: 'Tesla and SpaceX mandate logos underneath CTAs.', category: 'visitor', defaultVisible: true },
      { id: 'hero.compliance_note', groupId: 'visitor_hero_elements', label: 'Hero Compliance Footnote', description: 'Fine-print disclosure note at bottom of hero column.', category: 'visitor', defaultVisible: true },
      { id: 'hero.media_card', groupId: 'visitor_hero_elements', label: 'Hero Aerospace Photography Card', description: 'Featured hero showcase image panel.', category: 'visitor', defaultVisible: true },
      { id: 'hero.market_snapshot', groupId: 'visitor_hero_elements', label: 'Hero Market Snapshot Terminal', description: 'Live quote summary card beneath hero image.', category: 'visitor', defaultVisible: true },
      { id: 'hero.snapshot_tesla', groupId: 'visitor_hero_elements', label: 'Hero Snapshot Tile: Tesla (TSLA)', description: 'Individual Tesla live quote tile inside snapshot terminal.', category: 'visitor', defaultVisible: true },
      { id: 'hero.snapshot_spacex', groupId: 'visitor_hero_elements', label: 'Hero Snapshot Tile: SpaceX (SPCX)', description: 'Individual SpaceX live quote tile inside snapshot terminal.', category: 'visitor', defaultVisible: true },
    ],
  },
  {
    groupId: 'visitor_mandate_cards',
    title: 'Mandate Proof Strip Cards',
    description: 'Drag to rearrange or toggle any of the four proof cards below the hero.',
    category: 'visitor',
    surface: 'visitor',
    parentBuiltinKey: 'mandate_strip',
    reorderable: true,
    items: [
      { id: 'mandate.highlight_1', groupId: 'visitor_mandate_cards', label: 'Proof Card 1: Public & Private Separation', description: 'First mandate highlight pillar.', category: 'visitor', defaultVisible: true },
      { id: 'mandate.highlight_2', groupId: 'visitor_mandate_cards', label: 'Proof Card 2: Verified Deposit Custody', description: 'Second mandate highlight pillar.', category: 'visitor', defaultVisible: true },
      { id: 'mandate.highlight_3', groupId: 'visitor_mandate_cards', label: 'Proof Card 3: Eight Structured Strategies', description: 'Third mandate highlight pillar.', category: 'visitor', defaultVisible: true },
      { id: 'mandate.entry_min', groupId: 'visitor_mandate_cards', label: 'Proof Card 4: Entry Minimum Capital', description: 'Removed from visitor homepage mandate strip.', category: 'visitor', defaultVisible: false },
    ],
  },
  {
    groupId: 'opportunities_categories',
    title: 'Investment Catalog Categories',
    description: 'Drag to reorder or independently switch ON/OFF Tesla, SpaceX, Combined, and 8 Strategies categories.',
    category: 'investments',
    surface: 'visitor',
    parentBuiltinKey: 'opportunities',
    reorderable: true,
    items: [
      { id: 'cat.tesla', groupId: 'opportunities_categories', label: 'Category 01: Tesla Public Equity (TMS)', description: 'Direct Tesla (NASDAQ: TSLA) mandate block.', category: 'investments', defaultVisible: true },
      { id: 'cat.spacex', groupId: 'opportunities_categories', label: 'Category 02: SpaceX Orbital Mandate (OMP / SPCX)', description: 'SpaceX (NASDAQ: SPCX) aerospace mandate block.', category: 'investments', defaultVisible: true },
      { id: 'cat.combined', groupId: 'opportunities_categories', label: 'Category 03: Combined Tesla + SpaceX (CMBX)', description: 'Dual-equity portfolio configurator block.', category: 'investments', defaultVisible: true },
      { id: 'cat.strategies', groupId: 'opportunities_categories', label: 'Category 04: Eight Distinct Strategies', description: 'Full grid of the eight structured investment strategies.', category: 'investments', defaultVisible: true },
    ],
  },
  {
    groupId: 'combined_presets',
    title: 'Combined Dual-Equity Preset Options',
    description: 'Keep all presets available and toggle individual preset buttons ON/OFF or reorder them.',
    category: 'investments',
    surface: 'visitor',
    parentBuiltinKey: 'opportunities',
    reorderable: true,
    items: [
      { id: 'preset.PRESET_50_50', groupId: 'combined_presets', label: 'Preset: 50 / 50 Balanced', description: 'Equal Tesla / SpaceX split option.', category: 'investments', defaultVisible: true },
      { id: 'preset.PRESET_60_40', groupId: 'combined_presets', label: 'Preset: 60 / 40 TSLA Lead', description: '60% Tesla / 40% SpaceX option.', category: 'investments', defaultVisible: true },
      { id: 'preset.PRESET_70_30', groupId: 'combined_presets', label: 'Preset: 70 / 30 Core EV', description: '70% Tesla / 30% SpaceX option.', category: 'investments', defaultVisible: true },
      { id: 'preset.CUSTOM', groupId: 'combined_presets', label: 'Preset: Custom Split Slider', description: 'User-defined custom Tesla/SpaceX percentage slider.', category: 'investments', defaultVisible: true },
    ],
  },
  {
    groupId: 'strategy_cards',
    title: '8 Individual Investment Strategy Cards',
    description: 'Drag to reorder or switch any of the 8 strategy cards ON/OFF independently without deleting others.',
    category: 'investments',
    surface: 'visitor',
    parentBuiltinKey: 'opportunities',
    reorderable: true,
    items: [
      { id: 'strategy.STRAT_RECURRING', groupId: 'strategy_cards', label: '01 · Recurring Investment', description: 'Scheduled weekly/monthly contribution strategy card.', category: 'investments', defaultVisible: true },
      { id: 'strategy.STRAT_DCA', groupId: 'strategy_cards', label: '02 · Dollar-Cost Averaging (DCA)', description: 'Volatility smoothing tranche strategy card.', category: 'investments', defaultVisible: true },
      { id: 'strategy.STRAT_BUY_HOLD', groupId: 'strategy_cards', label: '03 · Buy-and-Hold', description: 'Long-term multi-year compounding strategy card.', category: 'investments', defaultVisible: true },
      { id: 'strategy.STRAT_LUMP_SUM', groupId: 'strategy_cards', label: '04 · Lump-Sum Investment', description: 'Immediate single-tranche deployment strategy card.', category: 'investments', defaultVisible: true },
      { id: 'strategy.STRAT_MILESTONE', groupId: 'strategy_cards', label: '05 · Milestone-Based Investment', description: 'Catalyst and filing-triggered strategy card.', category: 'investments', defaultVisible: true },
      { id: 'strategy.STRAT_PERCENTAGE', groupId: 'strategy_cards', label: '06 · Percentage-Based Investment', description: 'Proportional sizing weight-cap strategy card.', category: 'investments', defaultVisible: true },
      { id: 'strategy.STRAT_REBALANCING', groupId: 'strategy_cards', label: '07 · Portfolio Rebalancing', description: 'Quarterly systematic trim & add strategy card.', category: 'investments', defaultVisible: true },
      { id: 'strategy.STRAT_DIVERSIFICATION', groupId: 'strategy_cards', label: '08 · Multi-Asset Diversification', description: 'Cross-sector balanced exposure strategy card.', category: 'investments', defaultVisible: true },
    ],
  },
  {
    groupId: 'market_intelligence_modules',
    title: 'Market Intelligence Centre Charts & Modules',
    description: 'Drag to reorder or toggle each full-width stock chart, investors directory, 8 strategy charts, and SEC/FX panel.',
    category: 'market',
    surface: 'visitor',
    parentBuiltinKey: 'intelligence',
    reorderable: true,
    items: [
      { id: 'market.tesla_chart', groupId: 'market_intelligence_modules', label: 'Chart A: Tesla Live Stock Chart (NASDAQ: TSLA)', description: 'Full-width interactive Tesla candlestick & line chart.', category: 'market', defaultVisible: true },
      { id: 'market.spacex_chart', groupId: 'market_intelligence_modules', label: 'Chart B: SpaceX Live Stock Chart (NASDAQ: SPCX)', description: 'Full-width interactive SpaceX IPO & post-IPO chart.', category: 'market', defaultVisible: true },
      { id: 'market.combined_chart', groupId: 'market_intelligence_modules', label: 'Chart C: Combined Tesla & SpaceX Comparison Chart', description: 'Full-width dual-company indexed performance chart.', category: 'market', defaultVisible: true },
      { id: 'market.investors_directory', groupId: 'market_intelligence_modules', label: 'Module: MAJOR INVESTORS – TESLA & SPACEX', description: 'Unified Tesla & SpaceX major investors directory with company filters and verified vs historical disclosures.', category: 'market', defaultVisible: true },
      { id: 'market.strategy_charts', groupId: 'market_intelligence_modules', label: 'Module: 8 Interactive Strategy Performance Charts', description: 'Backtest performance charts for all eight investment strategies.', category: 'market', defaultVisible: true },
      { id: 'market.sec_filings_fx', groupId: 'market_intelligence_modules', label: 'Module: SEC EDGAR Filings, IPO Cards & Live FX Desk', description: 'Official regulatory filings, IPO facts, and multi-currency converter.', category: 'market', defaultVisible: true },
    ],
  },
  {
    groupId: 'how_it_works_steps',
    title: 'How It Works Step Cards',
    description: 'Drag to reorder or switch individual onboarding step cards ON/OFF.',
    category: 'visitor',
    surface: 'visitor',
    parentBuiltinKey: 'how_it_works',
    reorderable: true,
    items: [
      { id: 'step.1', groupId: 'how_it_works_steps', label: 'Step 01: Verify Your Investor Account', description: 'Onboarding step card 1.', category: 'visitor', defaultVisible: true },
      { id: 'step.2', groupId: 'how_it_works_steps', label: 'Step 02: Submit Funded Deposit & Receipt', description: 'Onboarding step card 2.', category: 'visitor', defaultVisible: true },
      { id: 'step.3', groupId: 'how_it_works_steps', label: 'Step 03: Allocate Into Verified Strategies', description: 'Onboarding step card 3.', category: 'visitor', defaultVisible: true },
      { id: 'step.4', groupId: 'how_it_works_steps', label: 'Step 04: Track Realized Performance & Withdraw', description: 'Onboarding step card 4.', category: 'visitor', defaultVisible: true },
    ],
  },
  {
    groupId: 'about_and_support_blocks',
    title: 'About & Support Content Cards',
    description: 'Toggle individual media, feature highlights, contact details, or inquiry form blocks ON/OFF.',
    category: 'visitor',
    surface: 'visitor',
    parentBuiltinKey: 'about',
    reorderable: true,
    items: [
      { id: 'about.image_card', groupId: 'about_and_support_blocks', label: 'About: Institutional Photography Card', description: 'Left-column editorial photography inside About section.', category: 'visitor', defaultVisible: true },
      { id: 'about.feature_1', groupId: 'about_and_support_blocks', label: 'About: Governance Pillar 1', description: 'First governance feature highlight under About body.', category: 'visitor', defaultVisible: true },
      { id: 'about.feature_2', groupId: 'about_and_support_blocks', label: 'About: Custody Pillar 2', description: 'Second custody feature highlight under About body.', category: 'visitor', defaultVisible: true },
      { id: 'support.contact_details', groupId: 'about_and_support_blocks', label: 'Support: Email, Phone, Hours & HQ Card', description: 'Contact information details in Support section.', category: 'visitor', defaultVisible: true },
      { id: 'support.contact_form', groupId: 'about_and_support_blocks', label: 'Support: Public Investor Inquiry Form', description: 'Interactive Firestore ticket submission form.', category: 'visitor', defaultVisible: true },
    ],
  },
  {
    groupId: 'customer_sidebar_tabs',
    title: 'Customer Dashboard Sidebar Tabs',
    description: 'Drag to reorder or switch individual Customer Portal sidebar menu tabs ON/OFF.',
    category: 'customer',
    surface: 'customer',
    reorderable: true,
    items: [
      { id: 'ctab.dashboard', groupId: 'customer_sidebar_tabs', label: 'Customer Tab: Dashboard Overview', description: 'Primary customer overview landing screen.', category: 'customer', defaultVisible: true },
      { id: 'ctab.investments', groupId: 'customer_sidebar_tabs', label: 'Customer Tab: Investments', description: 'Plans, combined mandates, and strategy order desk.', category: 'customer', defaultVisible: true },
      { id: 'ctab.deposit', groupId: 'customer_sidebar_tabs', label: 'Customer Tab: Deposit Center', description: 'Bank Transfer, BTC, and USDT deposit workflows.', category: 'customer', defaultVisible: true, linkedFeatureKey: 'deposit_center' },
      { id: 'ctab.withdraw', groupId: 'customer_sidebar_tabs', label: 'Customer Tab: Withdrawal Center', description: 'Governed post-maturity withdrawal requests.', category: 'customer', defaultVisible: true, linkedFeatureKey: 'withdrawal_center' },
      { id: 'ctab.transactions', groupId: 'customer_sidebar_tabs', label: 'Customer Tab: Transactions', description: 'Reconciled ledger & CSV/JSON exports.', category: 'customer', defaultVisible: true },
      { id: 'ctab.reports', groupId: 'customer_sidebar_tabs', label: 'Customer Tab: Reports & Market Centre', description: 'Market Intelligence Centre & regulatory filings.', category: 'customer', defaultVisible: true },
      { id: 'ctab.portfolio', groupId: 'customer_sidebar_tabs', label: 'Customer Tab: Portfolio Holdings', description: 'Active and completed holdings breakdown.', category: 'customer', defaultVisible: true },
      { id: 'ctab.trust_premium', groupId: 'customer_sidebar_tabs', label: 'Customer Tab: Trust Premium & XP', description: 'Loyalty tiers, lessons, campaigns, and XP rewards.', category: 'customer', defaultVisible: true, linkedFeatureKey: 'trust_premium' },
      { id: 'ctab.referrals', groupId: 'customer_sidebar_tabs', label: 'Customer Tab: Referrals', description: 'Investor referral tracking and invitation code.', category: 'customer', defaultVisible: true },
      { id: 'ctab.settings', groupId: 'customer_sidebar_tabs', label: 'Customer Tab: Account Settings', description: 'Profile details and synced language settings.', category: 'customer', defaultVisible: true },
      { id: 'ctab.support', groupId: 'customer_sidebar_tabs', label: 'Customer Tab: Support Desk', description: 'Direct translated support ticket messaging.', category: 'customer', defaultVisible: true },
    ],
  },
  {
    groupId: 'customer_kpi_cards',
    title: 'Customer Overview KPI Cards',
    description: 'Drag to reorder or independently toggle the 4 KPI sparkline metric cards.',
    category: 'customer',
    surface: 'customer',
    parentBuiltinKey: 'kpis',
    reorderable: true,
    items: [
      { id: 'ckpi.portfolio_value', groupId: 'customer_kpi_cards', label: 'KPI Card: Total Portfolio Value', description: 'Current reconciled portfolio balance card.', category: 'customer', defaultVisible: true },
      { id: 'ckpi.available_cash', groupId: 'customer_kpi_cards', label: 'KPI Card: Available Cash Balance', description: 'Unreserved cash and invested breakdown card.', category: 'customer', defaultVisible: true },
      { id: 'ckpi.realized_profit', groupId: 'customer_kpi_cards', label: 'KPI Card: Realized Profit / Loss', description: 'Super Admin verified accrued P&L card.', category: 'customer', defaultVisible: true },
      { id: 'ckpi.pending_withdrawals', groupId: 'customer_kpi_cards', label: 'KPI Card: Pending Withdrawals & Activity', description: 'Pending withdrawals and deposits summary card.', category: 'customer', defaultVisible: true },
    ],
  },
  {
    groupId: 'customer_overview_widgets',
    title: 'Customer Overview Cards & Panels',
    description: 'Independently enable/disable individual dashboard panels while keeping sibling panels clean and full-width.',
    category: 'customer',
    surface: 'customer',
    parentBuiltinKey: 'performance_allocation',
    reorderable: true,
    items: [
      { id: 'cwidget.perf_chart', groupId: 'customer_overview_widgets', label: 'Panel: Portfolio Performance Curve', description: 'Interactive ledger performance SVG chart.', category: 'customer', defaultVisible: true },
      { id: 'cwidget.allocation_donut', groupId: 'customer_overview_widgets', label: 'Panel: Asset Allocation Donut', description: 'Donut breakdown across Tesla, SpaceX, Combined, and Strategies.', category: 'customer', defaultVisible: true },
      { id: 'cwidget.my_investments_grid', groupId: 'customer_overview_widgets', label: 'Panel: My Investments Summary Cards', description: 'Four-tile mandate balance overview grid.', category: 'customer', defaultVisible: true },
      { id: 'cwidget.quick_actions', groupId: 'customer_overview_widgets', label: 'Panel: Quick Actions Buttons', description: 'Deposit, Withdraw, Invest, and Reports shortcuts.', category: 'customer', defaultVisible: true },
      { id: 'cwidget.recent_transactions', groupId: 'customer_overview_widgets', label: 'Panel: Recent Transactions Feed', description: 'Latest 4 ledger entries card.', category: 'customer', defaultVisible: true },
      { id: 'cwidget.strategy_spotlight', groupId: 'customer_overview_widgets', label: 'Panel: Strategy Spotlight Card', description: 'Featured investment strategy highlight card.', category: 'customer', defaultVisible: true },
      { id: 'cwidget.quick_plans_preview', groupId: 'customer_overview_widgets', label: 'Panel: Your Investment Plans Preview', description: 'Quick list of available investment mandates.', category: 'customer', defaultVisible: true },
      { id: 'cwidget.sidebar_research_card', groupId: 'customer_overview_widgets', label: 'Sidebar: Research Promo Card', description: 'Bottom-left sidebar SpaceX research card.', category: 'customer', defaultVisible: true },
    ],
  },
  {
    groupId: 'platform_features_and_tests',
    title: 'Global Features, AI Modules & Test/Optional Items',
    description: 'Master ON/OFF switches for platform-wide modules and optional/test items. Turning one OFF never deletes or affects other options.',
    category: 'features_tests',
    surface: 'global',
    reorderable: false,
    items: [
      { id: 'feature.market_intelligence', groupId: 'platform_features_and_tests', label: 'Live Market Intelligence Centre', description: 'Master switch for Tesla & SpaceX Live Market Intelligence.', category: 'features_tests', defaultVisible: true, linkedFeatureKey: 'market_intelligence' },
      { id: 'feature.trust_premium', groupId: 'platform_features_and_tests', label: 'ORBIT Trust Premium & ORBIT XP', description: 'Master switch for loyalty tiers, daily check-in, and XP rewards.', category: 'features_tests', defaultVisible: true, linkedFeatureKey: 'trust_premium' },
      { id: 'feature.deposit_center', groupId: 'platform_features_and_tests', label: 'Deposit Center (Bank / BTC / USDT)', description: 'Controls availability of customer deposit funding center.', category: 'features_tests', defaultVisible: true, linkedFeatureKey: 'deposit_center' },
      { id: 'feature.withdrawal_center', groupId: 'platform_features_and_tests', label: 'Governed Withdrawal Center', description: 'Controls availability of customer withdrawal requests.', category: 'features_tests', defaultVisible: true, linkedFeatureKey: 'withdrawal_center' },
      { id: 'feature.language_switcher', groupId: 'platform_features_and_tests', label: 'Multilingual Language Dropdown', description: 'Toggle visibility of the language selector in headers.', category: 'features_tests', defaultVisible: true },
      { id: 'feature.announcement_banners', groupId: 'platform_features_and_tests', label: 'Top Promotional Announcement Banners', description: 'Master toggle for visitor, customer, and admin top banners.', category: 'features_tests', defaultVisible: true },
      { id: 'feature.live_market_stream', groupId: 'platform_features_and_tests', label: 'Real-Time SSE Price Stream', description: 'Live server-sent market quote streaming updates.', category: 'features_tests', defaultVisible: true },
      { id: 'feature.test_promo_option_a', groupId: 'platform_features_and_tests', label: 'Test Item A: Institutional Research Preview Strip', description: 'Optional promotional test strip — can be switched ON or OFF independently of Test Item B.', category: 'features_tests', defaultVisible: false },
      { id: 'feature.test_promo_option_b', groupId: 'platform_features_and_tests', label: 'Test Item B: SpaceX (NASDAQ: SPCX) Aerospace Briefing Callout', description: 'Alternative optional callout — stays visible/functional independently when Test Item A is OFF.', category: 'features_tests', defaultVisible: false },
    ],
  },
];

export const CMS_ALL_BLOCK_ITEMS: CmsBlockItemDef[] = CMS_BLOCK_GROUPS.flatMap((g) => g.items);

export const CMS_BLOCK_ITEM_MAP: Record<string, CmsBlockItemDef> = Object.fromEntries(
  CMS_ALL_BLOCK_ITEMS.map((item) => [item.id, item])
);

export function createDefaultBlockControlState(): CmsBlockControlState {
  const visibility: Record<string, boolean> = {};
  const orders: Record<string, string[]> = {};
  for (const group of CMS_BLOCK_GROUPS) {
    orders[group.groupId] = group.items.map((i) => i.id);
    for (const item of group.items) {
      visibility[item.id] = item.defaultVisible;
    }
  }
  return { visibility, orders };
}

export function parseCmsBlockControlState(rawJson?: string | null): CmsBlockControlState {
  const defaults = createDefaultBlockControlState();
  if (!rawJson || !rawJson.trim()) {
    return defaults;
  }
  try {
    const parsed = JSON.parse(rawJson) as Partial<CmsBlockControlState>;
    const visibility: Record<string, boolean> = { ...defaults.visibility };
    if (parsed.visibility && typeof parsed.visibility === 'object') {
      for (const [k, v] of Object.entries(parsed.visibility)) {
        if (typeof v === 'boolean') {
          visibility[k] = v;
        }
      }
    }
    const orders: Record<string, string[]> = { ...defaults.orders };
    if (parsed.orders && typeof parsed.orders === 'object') {
      for (const group of CMS_BLOCK_GROUPS) {
        const savedList = parsed.orders[group.groupId];
        if (Array.isArray(savedList)) {
          const validIds = new Set(group.items.map((i) => i.id));
          const deduped: string[] = [];
          const seen = new Set<string>();
          for (const rawId of savedList) {
            if (typeof rawId === 'string' && validIds.has(rawId) && !seen.has(rawId)) {
              deduped.push(rawId);
              seen.add(rawId);
            }
          }
          // Preserve any newly added default items so nothing is ever lost
          for (const item of group.items) {
            if (!seen.has(item.id)) {
              deduped.push(item.id);
            }
          }
          orders[group.groupId] = deduped;
        }
      }
    }
    return { visibility, orders };
  } catch {
    return defaults;
  }
}

export function serializeCmsBlockControlState(state: CmsBlockControlState): string {
  return JSON.stringify({
    visibility: state.visibility,
    orders: state.orders,
  });
}

export function isBlockVisibleInState(
  blockId: string,
  state: CmsBlockControlState,
  defaultVisible?: boolean
): boolean {
  if (typeof state.visibility[blockId] === 'boolean') {
    return state.visibility[blockId];
  }
  const def = CMS_BLOCK_ITEM_MAP[blockId];
  if (def) return def.defaultVisible;
  return defaultVisible ?? true;
}

export function getOrderedItemsForGroup<T extends { id: string }>(
  groupId: string,
  items: T[],
  state: CmsBlockControlState
): T[] {
  const savedOrder = state.orders[groupId];
  if (!savedOrder || savedOrder.length === 0) return items;
  const orderIndex = new Map<string, number>();
  savedOrder.forEach((id, idx) => orderIndex.set(id, idx));
  return [...items].sort((a, b) => {
    const idxA = orderIndex.has(a.id) ? (orderIndex.get(a.id) as number) : Number.MAX_SAFE_INTEGER;
    const idxB = orderIndex.has(b.id) ? (orderIndex.get(b.id) as number) : Number.MAX_SAFE_INTEGER;
    return idxA - idxB;
  });
}

/**
 * Pure, deterministic drag-and-drop list reorder utility.
 * Moves the element at `fromIndex` to `toIndex` without mutating the source array.
 */
export function reorderList<T>(items: readonly T[], fromIndex: number, toIndex: number): T[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length
  ) {
    return [...items];
  }
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

