export interface CountryPhoneOption {
  code: string; // ISO-2
  name: string;
  dialCode: string; // e.g., '+1'
  example: string;
}

export const COUNTRY_PHONE_OPTIONS: CountryPhoneOption[] = [
  { code: 'US', name: 'United States', dialCode: '+1', example: '(212) 555-0148' },
  { code: 'GB', name: 'United Kingdom', dialCode: '+44', example: '7700 900123' },
  { code: 'CA', name: 'Canada', dialCode: '+1', example: '(416) 555-0192' },
  { code: 'DE', name: 'Germany', dialCode: '+49', example: '151 23456789' },
  { code: 'FR', name: 'France', dialCode: '+33', example: '6 12 34 56 78' },
  { code: 'ES', name: 'Spain', dialCode: '+34', example: '612 345 678' },
  { code: 'IT', name: 'Italy', dialCode: '+39', example: '312 345 6789' },
  { code: 'NL', name: 'Netherlands', dialCode: '+31', example: '6 12345678' },
  { code: 'CH', name: 'Switzerland', dialCode: '+41', example: '79 123 45 67' },
  { code: 'SE', name: 'Sweden', dialCode: '+46', example: '70 123 45 67' },
  { code: 'NO', name: 'Norway', dialCode: '+47', example: '412 34 567' },
  { code: 'PL', name: 'Poland', dialCode: '+48', example: '512 345 678' },
  { code: 'UA', name: 'Ukraine', dialCode: '+380', example: '50 123 4567' },
  { code: 'PT', name: 'Portugal', dialCode: '+351', example: '912 345 678' },
  { code: 'IE', name: 'Ireland', dialCode: '+353', example: '85 123 4567' },
  { code: 'BE', name: 'Belgium', dialCode: '+32', example: '470 12 34 56' },
  { code: 'AT', name: 'Austria', dialCode: '+43', example: '664 123456' },
  { code: 'RU', name: 'Russia', dialCode: '+7', example: '912 345-67-89' },
  { code: 'TR', name: 'Turkey', dialCode: '+90', example: '532 123 45 67' },
  { code: 'AE', name: 'United Arab Emirates', dialCode: '+971', example: '50 123 4567' },
  { code: 'SA', name: 'Saudi Arabia', dialCode: '+966', example: '50 123 4567' },
  { code: 'QA', name: 'Qatar', dialCode: '+974', example: '5512 3456' },
  { code: 'KW', name: 'Kuwait', dialCode: '+965', example: '5001 2345' },
  { code: 'EG', name: 'Egypt', dialCode: '+20', example: '100 123 4567' },
  { code: 'IL', name: 'Israel', dialCode: '+972', example: '50-123-4567' },
  { code: 'IR', name: 'Iran', dialCode: '+98', example: '912 345 6789' },
  { code: 'MA', name: 'Morocco', dialCode: '+212', example: '612 345 678' },
  { code: 'ZA', name: 'South Africa', dialCode: '+27', example: '82 123 4567' },
  { code: 'NG', name: 'Nigeria', dialCode: '+234', example: '803 123 4567' },
  { code: 'KE', name: 'Kenya', dialCode: '+254', example: '712 345678' },
  { code: 'ET', name: 'Ethiopia', dialCode: '+251', example: '91 123 4567' },
  { code: 'GH', name: 'Ghana', dialCode: '+233', example: '24 123 4567' },
  { code: 'TZ', name: 'Tanzania', dialCode: '+255', example: '712 345 678' },
  { code: 'UG', name: 'Uganda', dialCode: '+256', example: '712 345678' },
  { code: 'IN', name: 'India', dialCode: '+91', example: '98765 43210' },
  { code: 'PK', name: 'Pakistan', dialCode: '+92', example: '300 1234567' },
  { code: 'BD', name: 'Bangladesh', dialCode: '+880', example: '1712 345678' },
  { code: 'LK', name: 'Sri Lanka', dialCode: '+94', example: '71 234 5678' },
  { code: 'CN', name: 'China', dialCode: '+86', example: '138 0013 8000' },
  { code: 'HK', name: 'Hong Kong', dialCode: '+852', example: '5123 4567' },
  { code: 'TW', name: 'Taiwan', dialCode: '+886', example: '912 345 678' },
  { code: 'JP', name: 'Japan', dialCode: '+81', example: '90-1234-5678' },
  { code: 'KR', name: 'South Korea', dialCode: '+82', example: '10-1234-5678' },
  { code: 'SG', name: 'Singapore', dialCode: '+65', example: '8123 4567' },
  { code: 'MY', name: 'Malaysia', dialCode: '+60', example: '12-345 6789' },
  { code: 'ID', name: 'Indonesia', dialCode: '+62', example: '812-3456-7890' },
  { code: 'TH', name: 'Thailand', dialCode: '+66', example: '81 234 5678' },
  { code: 'VN', name: 'Vietnam', dialCode: '+84', example: '91 234 56 78' },
  { code: 'PH', name: 'Philippines', dialCode: '+63', example: '917 123 4567' },
  { code: 'AU', name: 'Australia', dialCode: '+61', example: '412 345 678' },
  { code: 'NZ', name: 'New Zealand', dialCode: '+64', example: '21 123 4567' },
  { code: 'BR', name: 'Brazil', dialCode: '+55', example: '(11) 91234-5678' },
  { code: 'MX', name: 'Mexico', dialCode: '+52', example: '55 1234 5678' },
  { code: 'AR', name: 'Argentina', dialCode: '+54', example: '11 2345-6789' },
  { code: 'CO', name: 'Colombia', dialCode: '+57', example: '300 1234567' },
  { code: 'CL', name: 'Chile', dialCode: '+56', example: '9 1234 5678' },
  { code: 'PE', name: 'Peru', dialCode: '+51', example: '912 345 678' },
  { code: 'GR', name: 'Greece', dialCode: '+30', example: '691 234 5678' },
  { code: 'CZ', name: 'Czech Republic', dialCode: '+420', example: '601 123 456' },
  { code: 'RO', name: 'Romania', dialCode: '+40', example: '712 345 678' },
  { code: 'HU', name: 'Hungary', dialCode: '+36', example: '20 123 4567' },
  { code: 'FI', name: 'Finland', dialCode: '+358', example: '41 2345678' },
  { code: 'DK', name: 'Denmark', dialCode: '+45', example: '20 12 34 56' },
  { code: 'LU', name: 'Luxembourg', dialCode: '+352', example: '621 123 456' },
  { code: 'CY', name: 'Cyprus', dialCode: '+357', example: '96 123456' },
  { code: 'MT', name: 'Malta', dialCode: '+356', example: '7912 3456' },
  { code: 'BH', name: 'Bahrain', dialCode: '+973', example: '3600 1234' },
  { code: 'OM', name: 'Oman', dialCode: '+968', example: '9212 3456' },
  { code: 'JO', name: 'Jordan', dialCode: '+962', example: '79 123 4567' },
  { code: 'KZ', name: 'Kazakhstan', dialCode: '+7', example: '701 123 4567' },
];

export const DEFAULT_COUNTRY_CODE = 'US';

export function getCountryByCode(code: string): CountryPhoneOption {
  const normalized = (code || '').trim().toUpperCase();
  return (
    COUNTRY_PHONE_OPTIONS.find((c) => c.code === normalized) ||
    COUNTRY_PHONE_OPTIONS[0]
  );
}

/**
 * Splits an existing full international phone number (e.g., "+44 7700 900123")
 * into its matched CountryPhoneOption and local number portion.
 */
export function parseInternationalPhone(rawPhone: string): {
  country: CountryPhoneOption;
  localNumber: string;
} {
  const trimmed = (rawPhone || '').trim();
  if (!trimmed) {
    return { country: COUNTRY_PHONE_OPTIONS[0], localNumber: '' };
  }

  if (trimmed.startsWith('+')) {
    // Match longest dial code first so +971 / +380 / +234 match before +1 / +7
    const sortedByDialLen = [...COUNTRY_PHONE_OPTIONS].sort(
      (a, b) => b.dialCode.length - a.dialCode.length
    );
    const matched = sortedByDialLen.find(
      (c) => trimmed === c.dialCode || trimmed.startsWith(c.dialCode)
    );
    if (matched) {
      const rest = trimmed.slice(matched.dialCode.length).trim();
      return { country: matched, localNumber: rest };
    }
  }

  return { country: COUNTRY_PHONE_OPTIONS[0], localNumber: trimmed };
}

/**
 * Formats a country dial code + local phone input into a clean international phone string.
 */
export function formatInternationalPhone(dialCode: string, localNumber: string): string {
  const cleanDial = dialCode.startsWith('+') ? dialCode.trim() : `+${dialCode.trim()}`;
  const cleanLocal = localNumber.trim().replace(/[^\d\s\-()]/g, '');
  if (!cleanLocal) return '';
  return `${cleanDial} ${cleanLocal}`.trim();
}

/**
 * Validates that a formatted international phone number contains at least 7 digits and at most 15 digits
 * (standard ITU-T E.164 range).
 */
export function isValidInternationalPhone(fullPhone: string): boolean {
  const digits = (fullPhone || '').replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15;
}
