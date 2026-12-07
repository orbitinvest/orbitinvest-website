import React, { useMemo } from 'react';
import { Globe } from 'lucide-react';
import {
  COUNTRY_PHONE_OPTIONS,
  formatInternationalPhone,
  getCountryByCode,
  parseInternationalPhone,
} from '../lib/countryCodes';

export interface PhoneCountryInputProps {
  value: string;
  onChange: (fullPhone: string) => void;
  countryCode?: string;
  onCountryChange?: (countryCode: string) => void;
  required?: boolean;
  disabled?: boolean;
  id?: string;
  name?: string;
  ariaLabel?: string;
}

export const PhoneCountryInput: React.FC<PhoneCountryInputProps> = ({
  value,
  onChange,
  countryCode,
  onCountryChange,
  required = false,
  disabled = false,
  id = 'international-phone',
  name = 'phone',
  ariaLabel = 'Phone number',
}) => {
  const parsed = useMemo(() => parseInternationalPhone(value), [value]);

  const activeCountry = useMemo(() => {
    if (countryCode) {
      return getCountryByCode(countryCode);
    }
    return parsed.country;
  }, [countryCode, parsed.country]);

  const localNumber = useMemo(() => {
    const trimmed = (value || '').trim();
    if (!trimmed) return '';
    if (trimmed.startsWith(activeCountry.dialCode)) {
      return trimmed.slice(activeCountry.dialCode.length).trim();
    }
    return parsed.localNumber;
  }, [value, activeCountry.dialCode, parsed.localNumber]);

  const handleSelectCountry = (nextCode: string) => {
    const nextCountry = getCountryByCode(nextCode);
    onCountryChange?.(nextCountry.code);
    if (localNumber) {
      onChange(formatInternationalPhone(nextCountry.dialCode, localNumber));
    } else {
      onChange('');
    }
  };

  const handleLocalChange = (nextLocal: string) => {
    const sanitized = nextLocal.replace(/[^\d\s\-()]/g, '');
    if (!sanitized.trim()) {
      onChange('');
      return;
    }
    onChange(formatInternationalPhone(activeCountry.dialCode, sanitized));
  };

  return (
    <div className="space-y-1.5">
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
        <div className="sm:col-span-5 relative">
          <Globe className="h-3.5 w-3.5 text-amber-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <select
            aria-label="Country and dialing code"
            disabled={disabled}
            value={activeCountry.code}
            onChange={(e) => handleSelectCountry(e.target.value)}
            className="w-full ps-8 pe-2.5 py-2.5 rounded-lg border border-[#24385E] bg-[#060D1F] text-xs text-white focus:outline-none focus:ring-2 focus:ring-amber-400 disabled:opacity-60"
          >
            {COUNTRY_PHONE_OPTIONS.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name} ({c.dialCode})
              </option>
            ))}
          </select>
        </div>

        <div className="sm:col-span-7 flex items-center rounded-lg border border-[#24385E] bg-[#060D1F] focus-within:ring-2 focus-within:ring-amber-400 overflow-hidden">
          <span
            dir="ltr"
            className="px-2.5 py-2.5 bg-[#0B1730] border-e border-[#24385E] font-mono text-xs font-semibold text-amber-300 shrink-0 select-none"
          >
            {activeCountry.dialCode}
          </span>
          <input
            id={id}
            name={name}
            type="tel"
            dir="ltr"
            required={required}
            disabled={disabled}
            aria-label={ariaLabel}
            value={localNumber}
            onChange={(e) => handleLocalChange(e.target.value)}
            placeholder={activeCountry.example}
            className="w-full px-3 py-2.5 bg-transparent text-sm text-white placeholder:text-slate-500 focus:outline-none disabled:opacity-60"
          />
        </div>
      </div>
    </div>
  );
};
