import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  COUNTRY_PHONE_OPTIONS,
  formatInternationalPhone,
  getCountryByCode,
  isValidInternationalPhone,
  parseInternationalPhone,
} from '../src/lib/countryCodes';
import { PhoneCountryInput } from '../src/components/PhoneCountryInput';
import { SUPPORTED_LANGUAGES } from '../src/lib/i18n';
import { getAiServiceStatus } from '../server/aiService';
import { buildCentralizedIntelligence } from '../server/marketData';
import { OFFICIAL_ORBITINVEST_LOGO_SRC } from '../src/lib/mediaRegistry';

describe('ORBITINVEST Complete Audit Verification — Country Selector, 27 Languages, 3 AI Assistants & SpaceX Private Accuracy', () => {
  it('provides global country selector options with valid E.164 formatting and parsing', () => {
    expect(COUNTRY_PHONE_OPTIONS.length).toBeGreaterThanOrEqual(65);
    expect(getCountryByCode('US').dialCode).toBe('+1');
    expect(getCountryByCode('GB').dialCode).toBe('+44');
    expect(getCountryByCode('NG').dialCode).toBe('+234');
    expect(getCountryByCode('AE').dialCode).toBe('+971');

    const formatted = formatInternationalPhone('+44', '7700 900123');
    expect(formatted).toBe('+44 7700 900123');
    expect(isValidInternationalPhone(formatted)).toBe(true);
    expect(isValidInternationalPhone('123')).toBe(false);

    const parsed = parseInternationalPhone('+234 803 123 4567');
    expect(parsed.country.code).toBe('NG');
    expect(parsed.country.dialCode).toBe('+234');
    expect(parsed.localNumber).toBe('803 123 4567');

    const html = renderToStaticMarkup(
      React.createElement(PhoneCountryInput, {
        value: '+44 7700 900123',
        onChange: () => {},
        label: 'Phone Number',
      })
    );
    expect(html).toContain('Country and dialing code');
    expect(html).toContain('+44');
    expect(html).toContain('United Kingdom');
  });

  it('enforces exactly 27 approved languages and strictly excludes Hausa, Yoruba, and Igbo', () => {
    expect(SUPPORTED_LANGUAGES).toHaveLength(27);
    const serialized = JSON.stringify(SUPPORTED_LANGUAGES).toLowerCase();
    expect(serialized).not.toContain('hausa');
    expect(serialized).not.toContain('yoruba');
    expect(serialized).not.toContain('igbo');
    expect(SUPPORTED_LANGUAGES.some((l) => l.code === 'ar' && l.rtl === true)).toBe(true);
    expect(SUPPORTED_LANGUAGES.some((l) => l.code === 'fa' && l.rtl === true)).toBe(true);
    expect(SUPPORTED_LANGUAGES.some((l) => l.code === 'he' && l.rtl === true)).toBe(true);
    expect(SUPPORTED_LANGUAGES.some((l) => l.code === 'ur' && l.rtl === true)).toBe(true);
  });

  it('registers all 3 governed AI assistants in AI Command Centre service status', () => {
    const status = getAiServiceStatus();
    expect(status.assistants.map((a) => a.key)).toEqual([
      'orbit_ai',
      'orbit_intelligence',
      'orbit_admin_copilot',
    ]);
    const copilot = status.assistants.find((a) => a.key === 'orbit_admin_copilot');
    expect(copilot?.allowedRoles).toEqual(['super_admin']);
  });

  it('keeps SpaceX accurately presented as publicly traded on Nasdaq (NASDAQ: SPCX · Nasdaq-100, June 12, 2026 IPO) with zero Privately Held text', () => {
    const intel = buildCentralizedIntelligence();
    const serialized = JSON.stringify(intel);
    expect(serialized).toMatch(/NASDAQ:\s*SPCX/i);
    expect(serialized).toMatch(/June 12,\s*2026/i);
    expect(serialized).toMatch(/Nasdaq-100/i);
    expect(serialized).toMatch(/82%/);
    expect(serialized).toMatch(/xAI/);
    expect(serialized).not.toMatch(/Privately Held/i);
    expect(serialized).not.toMatch(/Aurelia Capital/i);
    expect(OFFICIAL_ORBITINVEST_LOGO_SRC).toContain('file_00000000167c8210828eaf2ed1ab5c8a_e3d10431.png');
  });
});
