import fs from 'fs';
import path from 'path';
import { describe, expect, it, beforeEach } from 'vitest';
import {
  buildLocalizedCustomerEmail,
  clearServerTranslationCache,
  CustomerEmailType,
  escapeHtml,
  extractCriticalFinancialEntities,
  isRtlLanguage,
  normalizeLanguageCode,
  protectFinancialEntities,
  restoreFinancialEntities,
  SUPPORTED_LANGUAGE_CATALOG,
  SupportedLanguageCode,
  translateSingleText,
  translateTextBatch,
  verifyFinancialIntegrity,
} from '../server/translationService';
import {
  getLanguageOption,
  loadLocaleModule,
  SUPPORTED_LANGUAGES,
  VALID_LANGUAGES,
} from '../src/lib/i18n';
import { ALL_LANGUAGE_CODES, DEFAULT_LANGUAGE_SETTINGS } from '../src/lib/translationClient';

const APPROVED_27_LANGS: SupportedLanguageCode[] = [
  'en',
  'es',
  'fr',
  'de',
  'pt',
  'ru',
  'it',
  'nl',
  'pl',
  'uk',
  'zh-CN',
  'hi',
  'bn',
  'ur',
  'ja',
  'id',
  'vi',
  'ko',
  'th',
  'tr',
  'ar',
  'fa',
  'he',
  'sw',
  'am',
  'ta',
  'ms',
];

const RTL_LANGS: SupportedLanguageCode[] = ['ur', 'ar', 'fa', 'he'];
const EXCLUDED_LANGS = ['ha', 'yo', 'ig'] as const;

const ALL_EMAIL_TYPES: CustomerEmailType[] = [
  'verification',
  'password_reset',
  'deposit_submitted',
  'deposit_approved',
  'deposit_rejected',
  'deposit_reversed',
  'withdrawal_update',
  'investment_notification',
  'support_reply',
];

describe('ORBITINVEST Global Language Expansion (27 Approved Languages)', () => {
  beforeEach(() => {
    clearServerTranslationCache();
  });

  describe('1. Approved 27-Language Catalog, Exclusion & RTL Matrix', () => {
    it('supports the exact 27 approved languages in order identically across client, server, and settings', () => {
      expect(APPROVED_27_LANGS).toHaveLength(27);
      expect(SUPPORTED_LANGUAGE_CATALOG.map((l) => l.code)).toEqual(APPROVED_27_LANGS);
      expect(SUPPORTED_LANGUAGES.map((l) => l.code)).toEqual(APPROVED_27_LANGS);
      expect(ALL_LANGUAGE_CODES).toEqual(APPROVED_27_LANGS);
      expect(DEFAULT_LANGUAGE_SETTINGS.enabledLanguages).toEqual(APPROVED_27_LANGS);

      for (const opt of SUPPORTED_LANGUAGES) {
        expect(opt.nativeName.trim().length).toBeGreaterThan(0);
        expect(opt.englishName.trim().length).toBeGreaterThan(0);
      }
    });

    it('completely excludes Hausa (ha), Yoruba (yo), and Igbo (ig) across catalogs, normalizers, and locale files', () => {
      const clientCodes = new Set<string>(SUPPORTED_LANGUAGES.map((l) => l.code));
      const serverCodes = new Set<string>(SUPPORTED_LANGUAGE_CATALOG.map((l) => l.code));

      for (const excluded of EXCLUDED_LANGS) {
        expect(clientCodes.has(excluded)).toBe(false);
        expect(serverCodes.has(excluded)).toBe(false);
        expect(VALID_LANGUAGES.has(excluded as SupportedLanguageCode)).toBe(false);
        expect(normalizeLanguageCode(excluded)).toBe('en');

        const localeFile = path.resolve(process.cwd(), `src/lib/locales/${excluded}.ts`);
        expect(fs.existsSync(localeFile)).toBe(false);
      }

      const nativeNames = SUPPORTED_LANGUAGES.map((l) => l.nativeName.toLowerCase());
      const englishNames = SUPPORTED_LANGUAGES.map((l) => l.englishName.toLowerCase());
      for (const forbidden of ['hausa', 'yoruba', 'yorùbá', 'igbo']) {
        expect(nativeNames.some((n) => n.includes(forbidden))).toBe(false);
        expect(englishNames.some((n) => n.includes(forbidden))).toBe(false);
      }
    });

    it('enforces RTL layout flags for Arabic (ar), Persian (fa), Hebrew (he), and Urdu (ur) and LTR for all others', () => {
      for (const code of APPROVED_27_LANGS) {
        const expectedRtl = RTL_LANGS.includes(code);
        expect(isRtlLanguage(code)).toBe(expectedRtl);
        expect(Boolean(getLanguageOption(code).rtl)).toBe(expectedRtl);
      }

      expect(normalizeLanguageCode('zh')).toBe('zh-CN');
      expect(normalizeLanguageCode('zh-Hans')).toBe('zh-CN');
      expect(normalizeLanguageCode('AR-SA')).toBe('ar');
      expect(normalizeLanguageCode('fa-IR')).toBe('fa');
      expect(normalizeLanguageCode('iw-IL')).toBe('he');
      expect(normalizeLanguageCode('in-ID')).toBe('id');
      expect(normalizeLanguageCode('invalid-xx')).toBe('en');
    });

    it('loads all 27 client locale bundles cleanly with complete UI strings and localized investment plans', async () => {
      const enMod = await loadLocaleModule('en');
      const enKeyCount = Object.keys(enMod.strings).length;
      expect(enKeyCount).toBeGreaterThan(250);

      const loadedAll = await Promise.all(
        APPROVED_27_LANGS.map(async (code) => ({ code, mod: await loadLocaleModule(code) }))
      );

      for (const { code, mod } of loadedAll) {
        expect(mod).toBeDefined();
        expect(mod.strings).toBeDefined();
        expect(Object.keys(mod.strings).length).toBeGreaterThanOrEqual(270);
        expect(typeof mod.strings.clientLogin).toBe('string');
        expect(mod.strings.clientLogin.trim().length).toBeGreaterThan(0);
        expect(typeof mod.strings.investNow).toBe('string');
        expect(mod.strings.investNow.trim().length).toBeGreaterThan(0);
        expect(mod.plans).toBeDefined();
        expect(mod.plans?.TMS?.name?.trim().length).toBeGreaterThan(0);
        expect(mod.plans?.OMP?.name?.trim().length).toBeGreaterThan(0);
        expect(mod.plans?.CMBX?.name?.trim().length).toBeGreaterThan(0);

        if (code !== 'en') {
          expect(mod.strings.clientLogin).not.toBe(enMod.strings.clientLogin);
          expect(mod.strings.chooseLanguage).not.toBe(enMod.strings.chooseLanguage);
        }
      }
    }, 15000);
  });

  describe('2. Financial Entity Protection & Integrity Verification', () => {
    it('locks and restores currency amounts, crypto values, percentages, dates, OTPs, reference IDs, and TSLA/SPCX tickers verbatim', () => {
      const sample =
        'ORBITINVEST confirmed deposit DEP-2026-9912 for $12,450.75 (0.25 BTC / 5,000 USDT) at 1.5% fee on 2026-11-30 for NASDAQ: TSLA & NASDAQ: SPCX & SpaceX via TRC20. Verification code: 482913.';
      const protectedResult = protectFinancialEntities(sample);
      expect(protectedResult.tokens.size).toBeGreaterThan(6);
      expect(protectedResult.protectedText).not.toContain('$12,450.75');
      expect(protectedResult.protectedText).not.toContain('DEP-2026-9912');
      expect(protectedResult.protectedText).not.toContain('482913');
      expect(protectedResult.protectedText).not.toContain('NASDAQ: SPCX');

      const restored = restoreFinancialEntities(
        protectedResult.protectedText,
        protectedResult.tokens
      );
      expect(restored.intact).toBe(true);
      expect(restored.text).toBe(sample);
      expect(verifyFinancialIntegrity(sample, restored.text).valid).toBe(true);
    });

    it('extracts critical financial entities and rejects any altered financial figure or OTP', () => {
      const original =
        'Deposit DEP-2026-9912 of $12,450.75 at 1.5% fee on 2026-11-30 verified with code 482913.';
      const entities = extractCriticalFinancialEntities(original);
      expect(entities).toContain('$12,450.75');
      expect(entities).toContain('DEP-2026-9912');
      expect(entities).toContain('1.5%');
      expect(entities).toContain('2026-11-30');
      expect(entities).toContain('482913');

      const validFrench =
        'Le dépôt DEP-2026-9912 de $12,450.75 avec frais de 1.5% le 2026-11-30 a été vérifié avec le code 482913.';
      expect(verifyFinancialIntegrity(original, validFrench).valid).toBe(true);

      expect(
        verifyFinancialIntegrity(original, validFrench.replace('$12,450.75', '$12,450.00')).valid
      ).toBe(false);
      expect(
        verifyFinancialIntegrity(original, validFrench.replace('DEP-2026-9912', 'DEP-2026-9913')).valid
      ).toBe(false);
      expect(
        verifyFinancialIntegrity(original, validFrench.replace('482913', '482914')).valid
      ).toBe(false);
      expect(
        verifyFinancialIntegrity(original, validFrench.replace('1.5%', '2.5%')).valid
      ).toBe(false);
    });
  });

  describe('3. Translation Service Dictionary Across All 27 Languages & Graceful Fallback', () => {
    it('passes through same-language English text untouched', async () => {
      const res = await translateSingleText({
        text: 'Your withdrawal WDR-2026-1002 of $500.00 is completed.',
        sourceLanguage: 'en',
        targetLanguage: 'en',
        context: 'notification',
      });
      expect(res.status).toBe('skipped_same_language');
      expect(res.translatedText).toBe(res.originalText);
      expect(res.financialIntegrityVerified).toBe(true);
    });

    it('translates standard financial notification headings deterministically across all 26 non-English languages', async () => {
      for (const lang of APPROVED_27_LANGS.filter((l) => l !== 'en')) {
        const res = await translateSingleText({
          text: 'Deposit Verified & Credited',
          sourceLanguage: 'en',
          targetLanguage: lang,
          context: 'notification',
        });
        expect(res.status).toBe('dictionary');
        expect(res.translatedText.trim().length).toBeGreaterThan(0);
        expect(res.translatedText).not.toBe('Deposit Verified & Credited');
        expect(res.financialIntegrityVerified).toBe(true);
      }
    });

    it('falls back cleanly to original text when external translation API is unavailable (never blank or broken)', async () => {
      const prevKey = process.env.GEMINI_API_KEY;
      const prevGoogleKey = process.env.GOOGLE_API_KEY;
      delete process.env.GEMINI_API_KEY;
      delete process.env.GOOGLE_API_KEY;
      try {
        const customText =
          'Custom treasury reconciliation note for $8,750.25 (Ref DEP-2026-7711) settled on 2026-11-30.';
        const [res] = await translateTextBatch({
          texts: [customText],
          sourceLanguage: 'en',
          targetLanguage: 'ja',
          context: 'support',
        });
        expect(res.translatedText).toBe(customText);
        expect(res.status).toBe('fallback_original');
        expect(res.financialIntegrityVerified).toBe(true);
      } finally {
        if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
        if (prevGoogleKey !== undefined) process.env.GOOGLE_API_KEY = prevGoogleKey;
      }
    });
  });

  describe('4. Localized Customer Emails Across All 9 Event Types & All 27 Languages', () => {
    it('generates localized subject, body, and HTML with proper RTL/LTR direction and exact financial/OTP preservation across all 27 languages', async () => {
      for (const lang of APPROVED_27_LANGS) {
        const expectedRtl = RTL_LANGS.includes(lang);
        const email = await buildLocalizedCustomerEmail({
          type: 'deposit_approved',
          language: lang,
          recipientName: 'Elena Vance',
          amountFormatted: '$12,450.75',
          reference: 'DEP-2026-9912',
          statusLabel: 'Verified',
          dateFormatted: '2026-11-30',
        });

        expect(email.language).toBe(lang);
        expect(email.rtl).toBe(expectedRtl);
        expect(email.translatedSubject.trim().length).toBeGreaterThan(0);
        expect(email.translatedBody.trim().length).toBeGreaterThan(0);
        expect(email.html).toContain(expectedRtl ? 'dir="rtl"' : 'dir="ltr"');
        expect(email.translatedBody).toContain('$12,450.75');
        expect(email.translatedBody).toContain('DEP-2026-9912');
        expect(email.financialIntegrityVerified).toBe(true);
      }
    });

    it('covers all 9 email event types across LTR and all 4 RTL languages (ar, fa, he, ur)', async () => {
      const sampleLangs: SupportedLanguageCode[] = ['es', 'ja', 'ko', 'sw', 'am', 'ar', 'fa', 'he', 'ur'];
      for (const type of ALL_EMAIL_TYPES) {
        for (const lang of sampleLangs) {
          const expectedRtl = RTL_LANGS.includes(lang);
          const email = await buildLocalizedCustomerEmail({
            type,
            language: lang,
            recipientName: 'Elena Vance',
            code: '482913',
            amountFormatted: '$12,450.75',
            reference: 'DEP-2026-9912',
            statusLabel: 'Verified',
            dateFormatted: '2026-11-30',
            customSubject: 'Portfolio Settlement Inquiry',
            customMessage: 'Reference DEP-2026-9912 for $12,450.75 has been verified.',
          });

          expect(email.language).toBe(lang);
          expect(email.rtl).toBe(expectedRtl);
          expect(email.html).toContain(expectedRtl ? 'dir="rtl"' : 'dir="ltr"');
          expect(email.financialIntegrityVerified).toBe(true);

          if (type === 'verification' || type === 'password_reset') {
            expect(email.translatedBody).toContain('482913');
            expect(email.html).toContain('482913');
          }
          if (
            type === 'deposit_submitted' ||
            type === 'deposit_approved' ||
            type === 'deposit_rejected' ||
            type === 'deposit_reversed' ||
            type === 'withdrawal_update'
          ) {
            expect(email.translatedBody).toContain('$12,450.75');
            expect(email.translatedBody).toContain('DEP-2026-9912');
          }
        }
      }
    });

    it('HTML-escapes untrusted strings in localized emails to prevent HTML injection', async () => {
      expect(escapeHtml('<script>alert("xss")</script>')).toBe(
        '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'
      );
      const email = await buildLocalizedCustomerEmail({
        type: 'support_reply',
        language: 'fa',
        recipientName: '<img src=x onerror=alert(1)>',
        customSubject: 'Test <b>Subject</b>',
        customMessage: 'Safe reply <script>bad()</script> for $500.00',
      });
      expect(email.rtl).toBe(true);
      expect(email.html).toContain('dir="rtl"');
      expect(email.html).not.toContain('<script>');
      expect(email.html).not.toContain('<img src=x');
      expect(email.html).toContain('&lt;script&gt;');
      expect(email.html).toContain('$500.00');
    });
  });

  describe('5. Firestore Security Rules & Schema Blueprint Compliance (27 Languages, Zero Weakening)', () => {
    const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
    const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');

    it('allows all 27 approved codes, excludes ha/yo/ig, and preserves strict Super Admin & financial security rules in firestore.rules', () => {
      const rules = fs.readFileSync(rulesPath, 'utf8');

      expect(rules).toContain('function isSupportedLanguageCode(code)');
      expect(rules).toContain('enabledLanguages.size() <= 27');

      for (const code of APPROVED_27_LANGS) {
        expect(rules).toContain(`'${code}'`);
      }
      for (const excluded of EXCLUDED_LANGS) {
        expect(rules).not.toContain(`'${excluded}'`);
      }

      // languageSettings: public read, Super Admin-only write, no delete
      expect(rules).toContain('match /languageSettings/{settingsId}');
      expect(rules).toContain('isValidLanguageSettings(incoming(), settingsId)');

      // translationLogs: active admin read/create, immutable (no update/delete)
      expect(rules).toContain('match /translationLogs/{logId}');
      expect(rules).toContain('isValidTranslationLog(incoming(), logId)');

      // supportTickets: blocks customer from setting adminReplyOriginal / translationStatus on create
      expect(rules).toContain("!('adminReplyOriginal' in incoming())");
      expect(rules).toContain("!('translationStatus' in incoming())");

      // Financial & auth protections remain strictly intact
      expect(rules).toContain('isSuperAdmin()');
      expect(rules).toContain('match /deposits/{depositId}');
      expect(rules).toContain('match /withdrawals/{withdrawalId}');
      expect(rules).toContain('match /investments/{investmentId}');
    });

    it('lists exact 27 approved codes and excludes ha/yo/ig in firebase-blueprint.json', () => {
      const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf8'));
      expect(blueprint.entities.LanguageSettings).toBeDefined();
      expect(blueprint.entities.TranslationLog).toBeDefined();
      expect(blueprint.firestore['/languageSettings/{settingsId}']).toBeDefined();
      expect(blueprint.firestore['/translationLogs/{logId}']).toBeDefined();

      expect(blueprint.entities.User.properties.preferredLanguage.enum).toEqual(APPROVED_27_LANGS);
      expect(blueprint.entities.LanguageSettings.properties.defaultLanguage.enum).toEqual(
        APPROVED_27_LANGS
      );
      expect(blueprint.entities.TranslationLog.properties.targetLanguage.enum).toEqual(
        APPROVED_27_LANGS
      );
    });
  });
});
