import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  applyGlobalFeatureRenames,
  CMS_FIELD_REGISTRY,
  CMS_LAYOUT_KEYS,
  CMS_BANNER_KEYS,
  DEFAULT_CMS_SECTIONS,
  parseCmsBanner,
  parseCmsSections,
  resolveSiteContentValue,
  serializeCmsSections,
  CmsSectionItem,
} from '../src/lib/cmsRegistry';
import { SiteContentRecord } from '../src/types';

function makeRecord(key: string, content: string, isPublished: boolean): SiteContentRecord {
  return {
    id: key,
    contentKey: key,
    contentType: 'text',
    content,
    isPublished,
    updatedAt: '2026-11-30T10:00:00.000Z',
  };
}

describe('ORBITINVEST Global CMS Registry & Resolution', () => {
  it('covers visitor, customer, admin, and global_brand surfaces with unique keys', () => {
    const keys = CMS_FIELD_REGISTRY.map((f) => f.key);
    expect(new Set(keys).size).toBe(keys.length);

    const surfaces = new Set(CMS_FIELD_REGISTRY.map((f) => f.surface));
    expect(surfaces.has('global_brand')).toBe(true);
    expect(surfaces.has('visitor')).toBe(true);
    expect(surfaces.has('customer')).toBe(true);
    expect(surfaces.has('admin')).toBe(true);
    expect(CMS_LAYOUT_KEYS.visitor).toBe('cms.layout.visitor');
    expect(CMS_BANNER_KEYS.customer).toBe('cms.banner.customer');
  });

  it('propagates global feature renames (e.g. ORBIT TRUST PREMIUM -> ORBIT PREMIUM) everywhere', () => {
    const overrides: Record<string, string> = {
      'brand.trust_premium.full_name': 'ORBIT PREMIUM',
      'brand.trust_premium.name': 'ORBIT PREMIUM',
      'brand.trust_premium.short_name': 'ORBIT PREMIUM',
      'brand.xp.name': 'ORBIT POINTS',
    };
    const lookup = (key: string) => overrides[key] ?? null;

    expect(
      applyGlobalFeatureRenames(
        'Unlock ORBITINVEST TRUST PREMIUM discounts and earn ORBIT XP.',
        lookup
      )
    ).toBe('Unlock ORBIT PREMIUM discounts and earn ORBIT POINTS.');

    expect(
      applyGlobalFeatureRenames(
        'Review your ORBIT TRUST PREMIUM benefits and Trust Premium tier progress.',
        lookup
      )
    ).toBe('Review your ORBIT PREMIUM benefits and ORBIT PREMIUM tier progress.');
  });

  it('supports creating, editing, reordering, hiding, and deleting sections per surface', () => {
    const defaults = parseCmsSections('visitor', null);
    expect(defaults.length).toBe(DEFAULT_CMS_SECTIONS.visitor.length);

    const customSec: CmsSectionItem = {
      id: 'custom_q4_promo',
      surface: 'visitor',
      kind: 'custom',
      order: 0,
      visible: true,
      eyebrow: 'Q4 Briefing',
      headline: 'Manual Founder Commentary',
      subtitle: 'Authored directly without AI wording.',
      body: 'Full editorial control across headlines and supporting paragraphs.',
      bullets: ['Audited custody', 'Transparent fees'],
      ctaLabel: 'Open Account',
      ctaTarget: '#opportunities',
      styleTone: 'gold',
    };

    // Insert custom section at top and hide built-in investors section
    const updated = [
      customSec,
      ...defaults.map((s) => (s.builtinKey === 'investors' ? { ...s, visible: false } : s)),
    ];

    const serialized = serializeCmsSections(updated);
    const reparsed = parseCmsSections('visitor', serialized);

    expect(reparsed[0].id).toBe('custom_q4_promo');
    expect(reparsed[0].kind).toBe('custom');
    expect(reparsed[0].headline).toBe('Manual Founder Commentary');
    expect(reparsed.find((s) => s.builtinKey === 'investors')?.visible).toBe(false);
    expect(reparsed.find((s) => s.builtinKey === 'hero')?.visible).toBe(true);

    // Deleting custom section removes it cleanly while preserving built-ins
    const afterDelete = parseCmsSections(
      'visitor',
      serializeCmsSections(reparsed.filter((s) => s.id !== 'custom_q4_promo'))
    );
    expect(afterDelete.some((s) => s.id === 'custom_q4_promo')).toBe(false);
    expect(afterDelete.length).toBe(DEFAULT_CMS_SECTIONS.visitor.length);
  });

  it('parses announcement banner configuration safely across visitor, customer, and admin surfaces', () => {
    const raw = JSON.stringify({
      enabled: true,
      badge: 'IMPORTANT',
      headline: 'New ORBIT PREMIUM Fee Schedule',
      message: 'All verified members now enjoy upgraded transaction fee tiers.',
      ctaLabel: 'Learn More',
      ctaUrl: '#opportunities',
      tone: 'emerald',
    });
    const parsed = parseCmsBanner('customer', raw);
    expect(parsed.enabled).toBe(true);
    expect(parsed.badge).toBe('IMPORTANT');
    expect(parsed.headline).toBe('New ORBIT PREMIUM Fee Schedule');
    expect(parsed.tone).toBe('emerald');

    // Malformed JSON safely falls back to defaults with banner disabled
    const fallback = parseCmsBanner('visitor', '{not valid json');
    expect(fallback.enabled).toBe(false);
  });

  it('strictly isolates unpublished drafts from live customer/visitor views while enabling Super Admin draft preview', () => {
    const store: Record<string, SiteContentRecord> = {
      'homepage.hero.title': makeRecord('homepage.hero.title', 'Unpublished Draft Headline', false),
      'homepage.about.title': makeRecord('homepage.about.title', 'Published About Headline', true),
    };

    // Live mode (preview disabled): unpublished draft must NEVER leak to customers/visitors
    expect(resolveSiteContentValue('homepage.hero.title', store, {}, false)).toBeNull();
    expect(resolveSiteContentValue('homepage.about.title', store, {}, false)).toBe(
      'Published About Headline'
    );

    // Super Admin preview mode: local draft override takes immediate precedence without publishing
    const preview = { 'homepage.hero.title': 'Live Preview Draft Headline' };
    expect(resolveSiteContentValue('homepage.hero.title', store, preview, true)).toBe(
      'Live Preview Draft Headline'
    );
  });

  it('preserves strict Super Admin-only write security rules in firestore.rules without weakening financials', () => {
    const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
    const rules = fs.readFileSync(rulesPath, 'utf8');

    // CMS collections remain strictly Super Admin writable and published read-only for customers
    expect(rules).toContain('match /siteContent/{contentId}');
    expect(rules).toContain(
      'allow get: if isValidId(contentId) && (existing().isPublished == true || isAdmin());'
    );
    expect(rules).toContain('allow list: if existing().isPublished == true || isAdmin();');
    expect(rules).toContain(
      'allow create, update: if isValidId(contentId) && isAdmin() && isSuperAdmin() && isValidSiteContent(incoming(), contentId);'
    );
    expect(rules).toContain('match /siteFeatures/{featureKey}');
    expect(rules).toContain('match /siteContentRevisions/{revId}');
    expect(rules).toContain('match /trustPremiumLessons/{lessonId}');
    expect(rules).toContain('match /trustPremiumCampaigns/{campaignId}');

    // Financial collections remain strictly governed
    expect(rules).toContain('match /customerCashAccounts/{userId}');
    expect(rules).toContain('match /deposits/{depositId}');
    expect(rules).toContain('match /withdrawalRequests/{requestId}');
  });
});
