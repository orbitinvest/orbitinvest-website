import type { LocalizedPlanCopy, TranslationBundle } from './types';

const ENGLISH_OVERRIDES: Record<string, string> = {
  visitorOverviewBadge: 'INSTITUTIONAL PORTFOLIO & RESEARCH OVERVIEW',
  explorePlans: 'Explore Investment Plans',
  accessInvestorPortal: 'Access Investor Portal',
  registerAccount: 'Create Account',
  heroComplianceNote:
    'Independent market research, SEC EDGAR filings, and verified portfolio custody across Tesla, SpaceX, and structured strategies.',
  signInTitle: 'Sign In to ORBITINVEST',
  registerTitle: 'Create Your Investor Account',
  chooseLanguage: 'Language',
  signInBtn: 'Sign In',
  registerBtn: 'Register',
  emailAddressLabel: 'Email Address',
  passwordLabel: 'Password',
  forgotPasswordLink: 'Forgot Password?',
  signInDashboardBtn: 'Sign In to Dashboard',
  encryptedSession: '256-Bit Encrypted Session',
  adminPortal: 'Admin Portal',
};

function formatKeyToEnglish(key: string): string {
  if (ENGLISH_OVERRIDES[key]) return ENGLISH_OVERRIDES[key];
  const lowerMatch = Object.keys(ENGLISH_OVERRIDES).find(
    (k) => k.toLowerCase() === key.toLowerCase()
  );
  if (lowerMatch) return ENGLISH_OVERRIDES[lowerMatch];

  return key
    .replace(/_/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/\bBtn\b/gi, '')
    .replace(/\bLabel\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export const EN: TranslationBundle = new Proxy(
  {},
  {
    get: (_target, prop: string) =>
      typeof prop === 'string' ? formatKeyToEnglish(prop) : '',
  }
);

export const EN_PLANS: Record<string, LocalizedPlanCopy> = {};
