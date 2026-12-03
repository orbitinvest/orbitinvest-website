import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Globe } from 'lucide-react';
import { useI18n } from '../lib/i18n';
import { LanguageCode } from '../types';

export interface LanguageDropdownProps {
  value?: LanguageCode;
  onChange?: (lang: LanguageCode) => void;
  variant?: 'dark' | 'light';
  fullWidth?: boolean;
  compact?: boolean;
  onSelectExtra?: (lang: LanguageCode) => void;
}

export const LanguageDropdown: React.FC<LanguageDropdownProps> = ({
  value,
  onChange,
  variant = 'dark',
  fullWidth = false,
  compact = false,
  onSelectExtra,
}) => {
  const { language, setLanguage, availableLanguages, t } = useI18n();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const activeCode = value || language;
  const current =
    availableLanguages.find((l) => l.code === activeCode) || availableLanguages[0];

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const handleChoose = (code: LanguageCode) => {
    if (onChange) {
      onChange(code);
    } else {
      setLanguage(code);
    }
    setOpen(false);
    if (onSelectExtra) onSelectExtra(code);
  };

  const buttonTheme =
    variant === 'light'
      ? 'border-slate-300 bg-white hover:border-amber-500 text-slate-800'
      : 'border-[#24385E] bg-[#0B152C] hover:border-amber-400/70 text-slate-200';

  return (
    <div ref={containerRef} className={`relative ${fullWidth ? 'w-full' : ''}`}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={t('chooseLanguage')}
        className={`inline-flex items-center justify-between gap-1.5 rounded-lg border transition-colors cursor-pointer ${buttonTheme} ${
          fullWidth ? 'w-full px-3 py-2 text-xs font-medium' : compact ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-2 text-xs font-medium'
        }`}
      >
        <span className="inline-flex items-center gap-1.5 min-w-0">
          <Globe className="h-3.5 w-3.5 text-amber-400 shrink-0" />
          <span className="truncate max-w-[130px]">{current?.nativeName || 'English'}</span>
        </span>
        <ChevronDown className={`h-3.5 w-3.5 text-slate-400 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          role="listbox"
          className={`absolute end-0 mt-2 ${fullWidth ? 'w-full min-w-[220px]' : 'w-56'} rounded-xl border border-[#24385E] bg-[#091226]/95 backdrop-blur-xl shadow-2xl shadow-black/60 py-1.5 z-50 max-h-80 overflow-y-auto`}
        >
          <div className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400 border-b border-[#192847]">
            {t('chooseLanguage')} ({availableLanguages.length})
          </div>
          {availableLanguages.map((lang) => {
            const active = lang.code === activeCode;
            return (
              <button
                key={lang.code}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => handleChoose(lang.code)}
                className={`w-full flex items-center justify-between px-3 py-2 text-start text-xs transition-colors cursor-pointer ${
                  active
                    ? 'bg-amber-500/15 text-amber-300 font-semibold'
                    : 'text-slate-200 hover:bg-white/5'
                }`}
              >
                <span className="flex flex-col">
                  <span>{lang.nativeName}</span>
                  <span className="text-[10px] text-slate-400">{lang.englishName}</span>
                </span>
                {active && <Check className="h-3.5 w-3.5 text-amber-400 shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
