import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { sanitizeLogoId } from '../src/lib/firestoreAdmin';
import { dedupeSiteContentByLatest } from '../src/lib/firestoreBootstrap';
import { SiteContentRecord } from '../src/types';

describe('Admin Edit/Save Persistence & Delete Safeguards', () => {
  it('sanitizeLogoId rejects base64 data URIs and >128 char strings to prevent PERMISSION_DENIED on platformSettings save', () => {
    const base64DataUrl = 'data:image/png;base64,' + 'A'.repeat(2000);
    expect(sanitizeLogoId(base64DataUrl)).toBeNull();
    expect(sanitizeLogoId('x'.repeat(129))).toBeNull();
    expect(sanitizeLogoId('')).toBeNull();
    expect(sanitizeLogoId('   ')).toBeNull();
    expect(sanitizeLogoId(null)).toBeNull();
    expect(sanitizeLogoId('logo_abc123_valid')).toBe('logo_abc123_valid');
  });

  it('dedupeSiteContentByLatest always resolves the newest updatedAt record when duplicate contentKey docs exist', () => {
    const older: SiteContentRecord = {
      id: 'cms_legacy_id',
      section: 'visitor',
      contentKey: 'homepage.hero.title',
      content: 'Old Stale Headline',
      contentType: 'text',
      isPublished: true,
      updatedBy: 'admin1',
      updatedAt: '2026-01-01T10:00:00.000Z',
    };
    const newer: SiteContentRecord = {
      id: 'homepage_hero_title',
      section: 'visitor',
      contentKey: 'homepage.hero.title',
      content: 'Freshly Saved Headline',
      contentType: 'text',
      isPublished: true,
      updatedBy: 'admin1',
      updatedAt: '2026-12-01T10:00:00.000Z',
    };

    // Regardless of document ordering returned by Firestore, newer must win
    expect(dedupeSiteContentByLatest([newer, older])['homepage.hero.title'].content).toBe(
      'Freshly Saved Headline'
    );
    expect(dedupeSiteContentByLatest([older, newer])['homepage.hero.title'].content).toBe(
      'Freshly Saved Headline'
    );
  });

  it('seedPlatformDefaultsIfSuperAdmin no longer contains destructive SPCX overwrite that wiped admin plan edits', () => {
    const bootstrapSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/lib/firestoreBootstrap.ts'),
      'utf8'
    );
    expect(bootstrapSrc).not.toContain("existingText.includes('SPCX')");
    expect(bootstrapSrc).toContain('if (existingPlansSnap.empty)');
    expect(bootstrapSrc).toContain('if (existingPresetsSnap.empty)');
    expect(bootstrapSrc).toContain('if (existingBenefitsSnap.empty)');
    expect(bootstrapSrc).toContain('if (!existingFeaturesSnap.empty) return 0;');
  });

  it('firestore.rules allows Super Admin delete on admin-managed config collections while keeping financial ledgers immutable', () => {
    const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');

    // CMS limit raised from 15000 to 60000
    expect(rules).toContain('data.content.size() <= 60000');

    // Admin-managed collections allow Super Admin deletion
    expect(rules).toContain('match /investmentPlans/{planCode}');
    expect(rules).toContain('allow delete: if isValidId(planCode) && isAdmin() && isSuperAdmin();');
    expect(rules).toContain('allow delete: if isValidId(presetCode) && isAdmin() && isSuperAdmin();');
    expect(rules).toContain('allow delete: if isValidId(accountId) && isAdmin() && isSuperAdmin();');
    expect(rules).toContain('allow delete: if isValidId(featureKey) && isAdmin() && isSuperAdmin();');
    expect(rules).toContain('allow delete: if isValidId(ticketId) && isAdmin() && isSuperAdmin();');

    // Financial ledger collections remain strictly immutable (allow delete: if false)
    const ledgerCollections = [
      'customerCashAccounts',
      'deposits',
      'withdrawals',
      'investments',
      'auditLogs',
    ];
    for (const col of ledgerCollections) {
      const idx = rules.indexOf(`match /${col}/`);
      expect(idx).toBeGreaterThan(-1);
      const nextMatch = rules.indexOf('\n    match /', idx + 10);
      const block = rules.slice(idx, nextMatch > idx ? nextMatch : idx + 2000);
      expect(block).toMatch(/allow (update,\s*)?delete:\s*if false;/);
    }
  });
});
