import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Globe, Search } from 'lucide-react';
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
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);

  const activeCode = value || language;
  const current =
    availableLanguages.find((l) => l.code === activeCode) || availableLanguages[0];

  const filteredLanguages = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return availableLanguages;
    return availableLanguages.filter(
      (l) =>
        l.nativeName.toLowerCase().includes(q) ||
        l.englishName.toLowerCase().includes(q) ||
        l.code.toLowerCase().includes(q)
    );
  }, [availableLanguages, query]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        setQuery('');
      }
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
    setQuery('');
    if (onSelectExtra) onSelectExtra(code);
  };

  const buttonTheme =
    variant === 'light'
      ? 'border-slate-300 bg-white hover:border-amber-500 text-slate-800'
      : 'border-[#24385E] bg-[#0B152C] hover:border-amber-400/70 text-slate-200';

  return (
    <div ref={containerRef} data-no-translate="true" className={`relative ${fullWidth ? 'w-full' : ''}`}>
      <button
        type="button"
        onClick={() => {
          setOpen((o) => {
            if (o) setQuery('');
            return !o;
          });
        }}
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
          aria-label={t('chooseLanguage')}
          className={`absolute end-0 mt-2 ${
            fullWidth ? 'w-full min-w-[240px]' : 'w-64 max-w-[calc(100vw-2rem)]'
          } rounded-xl border border-[#24385E] bg-[#091226]/98 backdrop-blur-xl shadow-2xl shadow-black/70 z-50 overflow-hidden`}
        >
          <div className="px-3 py-2 border-b border-[#192847] space-y-2 bg-[#070F21]">
            <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              <span>{t('chooseLanguage')}</span>
              <span className="font-mono text-amber-300/90">{availableLanguages.length}</span>
            </div>
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-500 absolute start-2.5 top-2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search language..."
                aria-label="Filter languages"
                className="w-full rounded-lg border border-[#1E3158] bg-[#0B152C] ps-8 pe-2.5 py-1.5 text-[11px] text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400/70"
              />
            </div>
          </div>
          <div className="py-1 max-h-72 overflow-y-auto">
            {filteredLanguages.length === 0 ? (
              <div className="px-3 py-4 text-center text-[11px] text-slate-400">
                No matching language found.
              </div>
            ) : (
              filteredLanguages.map((lang) => {
                const active = lang.code === activeCode;
                return (
                  <button
                    key={lang.code}
                    type="button"
                    role="option"
                    aria-selected={active}
                    onClick={() => handleChoose(lang.code)}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-start text-xs transition-colors cursor-pointer ${
                      active
                        ? 'bg-amber-500/15 text-amber-300 font-semibold'
                        : 'text-slate-200 hover:bg-white/5'
                    }`}
                  >
                    <span className="flex flex-col min-w-0">
                      <span className="truncate">{lang.nativeName}</span>
                      <span className="text-[10px] text-slate-400 flex items-center gap-1.5">
                        <span className="truncate">{lang.englishName}</span>
                        {lang.rtl && (
                          <span className="rounded bg-amber-500/15 border border-amber-500/30 px-1 py-0 text-[9px] font-bold text-amber-300">
                            RTL
                          </span>
                        )}
                      </span>
                    </span>
                    {active && <Check className="h-3.5 w-3.5 text-amber-400 shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
