import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  CMS_ALL_BLOCK_ITEMS,
  CMS_BLOCK_GROUPS,
  CMS_BLOCKS_CONFIG_KEY,
  DEFAULT_CMS_SECTIONS,
  createDefaultBlockControlState,
  getOrderedItemsForGroup,
  isBlockVisibleInState,
  parseCmsBlockControlState,
  parseCmsSections,
  reorderList,
  resolveSiteContentValue,
  serializeCmsBlockControlState,
  serializeCmsSections,
} from '../src/lib/cmsRegistry';
import { SiteContentRecord } from '../src/types';

function makePublishedRecord(key: string, content: string): SiteContentRecord {
  return {
    id: key,
    section: 'visitor',
    contentKey: key,
    label: key,
    content,
    contentType: 'text',
    isPublished: true,
    version: 1,
    updatedAt: '2026-12-01T00:00:00.000Z',
    updatedBy: 'super-admin-uid',
  };
}

describe('ORBITINVEST Advanced Super Admin Content & Layout Controls', () => {
  describe('1. Granular ON/OFF Visibility Controls (No Deletion / Independent Options)', () => {
    it('registers unique block IDs across all platform surfaces, strategies, charts, tabs, and test items', () => {
      expect(CMS_BLOCK_GROUPS.length).toBeGreaterThanOrEqual(13);
      expect(CMS_ALL_BLOCK_ITEMS.length).toBeGreaterThanOrEqual(75);
      const ids = CMS_ALL_BLOCK_ITEMS.map((i) => i.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(CMS_BLOCKS_CONFIG_KEY).toBe('cms.blocks.config');
    });

    it('switches an individual strategy, chart, preset, or tab OFF while keeping all sibling options visible and intact', () => {
      const state = createDefaultBlockControlState();
      state.visibility['strategy.STRAT_DCA'] = false;
      state.visibility['market.combined_chart'] = false;
      state.visibility['preset.PRESET_60_40'] = false;
      state.visibility['ctab.referrals'] = false;

      // Turned OFF items report false
      expect(isBlockVisibleInState('strategy.STRAT_DCA', state)).toBe(false);
      expect(isBlockVisibleInState('market.combined_chart', state)).toBe(false);
      expect(isBlockVisibleInState('preset.PRESET_60_40', state)).toBe(false);
      expect(isBlockVisibleInState('ctab.referrals', state)).toBe(false);

      // Sibling options remain ON and completely unaffected
      expect(isBlockVisibleInState('strategy.STRAT_RECURRING', state)).toBe(true);
      expect(isBlockVisibleInState('strategy.STRAT_BUY_HOLD', state)).toBe(true);
      expect(isBlockVisibleInState('market.tesla_chart', state)).toBe(true);
      expect(isBlockVisibleInState('market.spacex_chart', state)).toBe(true);
      expect(isBlockVisibleInState('preset.PRESET_50_50', state)).toBe(true);
      expect(isBlockVisibleInState('preset.CUSTOM', state)).toBe(true);
      expect(isBlockVisibleInState('ctab.dashboard', state)).toBe(true);
      expect(isBlockVisibleInState('ctab.investments', state)).toBe(true);
    });

    it('supports independent ON/OFF switches for optional test items A and B', () => {
      const state = createDefaultBlockControlState();
      expect(isBlockVisibleInState('feature.test_promo_option_a', state)).toBe(false);
      expect(isBlockVisibleInState('feature.test_promo_option_b', state)).toBe(false);

      state.visibility['feature.test_promo_option_a'] = true;
      expect(isBlockVisibleInState('feature.test_promo_option_a', state)).toBe(true);
      expect(isBlockVisibleInState('feature.test_promo_option_b', state)).toBe(false);

      state.visibility['feature.test_promo_option_a'] = false;
      state.visibility['feature.test_promo_option_b'] = true;
      expect(isBlockVisibleInState('feature.test_promo_option_a', state)).toBe(false);
      expect(isBlockVisibleInState('feature.test_promo_option_b', state)).toBe(true);
    });
  });

  describe('2. Drag-and-Drop Position Control & Permanent Serialization', () => {
    it('reorders items deterministically via reorderList without mutating the source array', () => {
      const original = ['a', 'b', 'c', 'd'];
      const movedUp = reorderList(original, 3, 0);
      expect(movedUp).toEqual(['d', 'a', 'b', 'c']);
      expect(original).toEqual(['a', 'b', 'c', 'd']);

      const movedDown = reorderList(original, 0, 2);
      expect(movedDown).toEqual(['b', 'c', 'a', 'd']);

      // Out-of-range or identical indices return a safe shallow copy
      expect(reorderList(original, 1, 1)).toEqual(['a', 'b', 'c', 'd']);
      expect(reorderList(original, -1, 2)).toEqual(['a', 'b', 'c', 'd']);
      expect(reorderList(original, 0, 99)).toEqual(['a', 'b', 'c', 'd']);
    });

    it('persists custom drag-and-drop card order and ON/OFF visibility across JSON round-trip', () => {
      const state = createDefaultBlockControlState();
      state.visibility['market.spacex_chart'] = true;
      state.visibility['market.investors_directory'] = false;
      state.orders['market_intelligence_modules'] = reorderList(
        state.orders['market_intelligence_modules'],
        1,
        0
      );

      const serialized = serializeCmsBlockControlState(state);
      const restored = parseCmsBlockControlState(serialized);

      expect(restored.visibility['market.investors_directory']).toBe(false);
      expect(restored.visibility['market.tesla_chart']).toBe(true);
      expect(restored.orders['market_intelligence_modules'][0]).toBe('market.spacex_chart');
      expect(restored.orders['market_intelligence_modules'][1]).toBe('market.tesla_chart');

      const ordered = getOrderedItemsForGroup(
        'market_intelligence_modules',
        [
          { id: 'market.tesla_chart', name: 'Tesla' },
          { id: 'market.spacex_chart', name: 'SpaceX' },
          { id: 'market.combined_chart', name: 'Combined' },
        ],
        restored
      );
      expect(ordered.map((x) => x.id)).toEqual([
        'market.spacex_chart',
        'market.tesla_chart',
        'market.combined_chart',
      ]);
    });

    it('persists reordered built-in and custom sections for visitor and customer layouts', () => {
      const visitorDefaults = DEFAULT_CMS_SECTIONS.visitor;
      expect(visitorDefaults.some((s) => s.builtinKey === 'mandate_strip')).toBe(true);
      expect(visitorDefaults.some((s) => s.builtinKey === 'footer')).toBe(true);

      const reordered = reorderList(visitorDefaults, 3, 1).map((s, idx) => ({
        ...s,
        order: idx,
      }));
      reordered[0] = { ...reordered[0], visible: true };
      reordered[2] = { ...reordered[2], visible: false };

      const raw = serializeCmsSections(reordered);
      const parsed = parseCmsSections('visitor', raw);
      expect(parsed.map((s) => s.id)).toEqual(reordered.map((s) => s.id));
      expect(parsed[2].visible).toBe(false);
    });
  });

  describe('3. Complete Content Removal (Zero-Trace Clearing)', () => {
    it('returns empty string "" instead of null/fallback when a published key is intentionally cleared', () => {
      const siteContent: Record<string, SiteContentRecord> = {
        'homepage.hero.subtitle': makePublishedRecord('homepage.hero.subtitle', ''),
        'homepage.hero.eyebrow': makePublishedRecord('homepage.hero.eyebrow', '   \n  '),
        'homepage.hero.title': makePublishedRecord('homepage.hero.title', 'Custom Headline'),
      };

      expect(resolveSiteContentValue('homepage.hero.subtitle', siteContent, {}, false)).toBe('');
      expect(resolveSiteContentValue('homepage.hero.eyebrow', siteContent, {}, false)).toBe('');
      expect(resolveSiteContentValue('homepage.hero.title', siteContent, {}, false)).toBe(
        'Custom Headline'
      );
      // Untouched key still returns null so default copy applies
      expect(resolveSiteContentValue('visitor.nav.about', siteContent, {}, false)).toBeNull();
    });

    it('returns empty string "" in Draft Preview Mode when Super Admin clears a field', () => {
      const siteContent: Record<string, SiteContentRecord> = {
        'homepage.hero.title': makePublishedRecord('homepage.hero.title', 'Old Headline'),
      };
      const previewOverrides = {
        'homepage.hero.title': '',
      };

      expect(
        resolveSiteContentValue('homepage.hero.title', siteContent, previewOverrides, true)
      ).toBe('');
      // When preview mode is off, live published copy still serves until published
      expect(
        resolveSiteContentValue('homepage.hero.title', siteContent, previewOverrides, false)
      ).toBe('Old Headline');
    });
  });

  describe('4. Super Admin Security Rules Verification', () => {
    it('enforces Super Admin write-only governance on siteContent and siteFeatures and allows empty strings', () => {
      const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
      const rules = fs.readFileSync(rulesPath, 'utf8');

      expect(rules).toContain('match /siteContent/{contentId}');
      expect(rules).toContain(
        'allow create, update: if isValidId(contentId) && isAdmin() && isSuperAdmin() && isValidSiteContent(incoming(), contentId);'
      );
      expect(rules).toContain(
        'allow delete: if isValidId(contentId) && isAdmin() && isSuperAdmin();'
      );
      expect(rules).toContain('match /siteFeatures/{featureKey}');
      expect(rules).toContain(
        'allow create, update: if isValidId(featureKey) && isAdmin() && isSuperAdmin() && isValidSiteFeature(incoming(), featureKey);'
      );
      // Ensure empty string content ("") is valid (no content.size() > 0 requirement)
      expect(rules).toContain('data.content is string && data.content.size() <= 60000');
    });
  });
});
