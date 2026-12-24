import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, ChevronDown, Globe, Search, X } from 'lucide-react';
import { LANGUAGE_OPTIONS, type LangCode } from '../data/translations.ts';
import { useLanguage } from '../context/LanguageContext.tsx';

interface LanguageSwitcherProps {
  oledMode: boolean;
  onChanged?: (langName: string) => void;
}

const CIVIC_SPRING = { type: 'spring' as const, stiffness: 320, damping: 30 };

export default function LanguageSwitcher({ oledMode, onChanged }: LanguageSwitcherProps) {
  const { language, langOption, setLanguage, t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return LANGUAGE_OPTIONS;
    return LANGUAGE_OPTIONS.filter(
      (opt) =>
        opt.name.toLowerCase().includes(q) ||
        opt.nativeName.toLowerCase().includes(q) ||
        opt.code.toLowerCase().includes(q) ||
        opt.shortCode.toLowerCase().includes(q)
    );
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const currentIdx = filtered.findIndex((o) => o.code === language);
    setActiveIndex(currentIdx >= 0 ? currentIdx : 0);
    window.requestAnimationFrame(() => searchRef.current?.focus());
  }, [open, language, filtered]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        dialogRef.current &&
        !dialogRef.current.contains(target) &&
        triggerRef.current &&
        !triggerRef.current.contains(target)
      ) {
        setOpen(false);
        setQuery('');
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        setQuery('');
        window.requestAnimationFrame(() => triggerRef.current?.focus());
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => {
          const next = (prev + 1) % Math.max(1, filtered.length);
          optionRefs.current[next]?.scrollIntoView({ block: 'nearest' });
          return next;
        });
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) => {
          const next = (prev - 1 + Math.max(1, filtered.length)) % Math.max(1, filtered.length);
          optionRefs.current[next]?.scrollIntoView({ block: 'nearest' });
          return next;
        });
      } else if (e.key === 'Enter' && document.activeElement === searchRef.current) {
        const picked = filtered[activeIndex];
        if (picked) {
          e.preventDefault();
          handleSelect(picked.code, picked.nativeName);
        }
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  });

  const handleSelect = (code: LangCode, nativeName: string) => {
    setLanguage(code);
    setOpen(false);
    setQuery('');
    onChanged?.(nativeName);
    window.requestAnimationFrame(() => triggerRef.current?.focus());
  };

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={t('a11y.changeLanguage', { lang: langOption.nativeName })}
        className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-2.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] sm:px-3 ${
          oledMode
            ? 'border-[#1E1E22] bg-black text-[#F5F5F7] hover:border-[#10B981]'
            : 'border-[#E5E7EB] bg-[#F4F6F8] text-[#0F172A] hover:border-[#0F766E] hover:bg-[#E6F4F1] hover:text-[#065F46]'
        }`}
      >
        <Globe className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        {/* Always visible compact script code on mobile */}
        <span className="sm:hidden">{langOption.shortCode}</span>
        {/* Full native script label on desktop */}
        <span className="hidden sm:inline">{langOption.nativeName}</span>
        <ChevronDown
          className={`h-3 w-3 shrink-0 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            ref={dialogRef}
            role="dialog"
            aria-label={t('lang.pickerTitle')}
            initial={{ opacity: 0, y: 8, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.97 }}
            transition={CIVIC_SPRING}
            className={`absolute end-0 top-[calc(100%+8px)] z-50 w-[min(320px,calc(100vw-1.5rem))] overflow-hidden rounded-2xl border ${
              oledMode
                ? 'border-[#1E1E22] bg-[#0B0B0D] text-[#F5F5F7]'
                : 'border-[#E5E7EB] bg-white text-[#0F172A] civic-shadow-lg'
            }`}
          >
            {/* Header + Search */}
            <div
              className={`border-b p-3 ${
                oledMode ? 'border-[#1E1E22]' : 'border-[#E5E7EB]'
              }`}
            >
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-bold">{t('lang.pickerTitle')}</span>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    setQuery('');
                    window.requestAnimationFrame(() => triggerRef.current?.focus());
                  }}
                  aria-label={t('a11y.closeDialog')}
                  className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] ${
                    oledMode ? 'text-[#8E8E93] hover:text-white' : 'text-[#64748B] hover:bg-[#F4F6F8]'
                  }`}
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
              <div className="relative">
                <Search
                  className={`pointer-events-none absolute start-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 ${
                    oledMode ? 'text-[#8E8E93]' : 'text-[#64748B]'
                  }`}
                  aria-hidden="true"
                />
                <input
                  ref={searchRef}
                  type="search"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setActiveIndex(0);
                  }}
                  placeholder={t('lang.searchPlaceholder')}
                  aria-label={t('a11y.searchLanguage')}
                  className={`min-h-[40px] w-full rounded-xl border py-1.5 ps-8 pe-3 text-xs focus:outline-none focus:ring-2 focus:ring-[#0F766E] ${
                    oledMode
                      ? 'border-[#1E1E22] bg-black text-white placeholder:text-[#6B7280]'
                      : 'border-[#E5E7EB] bg-[#F4F6F8] text-[#0F172A] placeholder:text-[#64748B]'
                  }`}
                />
              </div>
            </div>

            {/* Language Listbox */}
            <div
              role="listbox"
              aria-label={t('lang.pickerTitle')}
              className="max-h-72 overflow-y-auto p-1.5"
            >
              {filtered.length === 0 ? (
                <div
                  className={`px-3 py-6 text-center text-xs ${
                    oledMode ? 'text-[#8E8E93]' : 'text-[#64748B]'
                  }`}
                >
                  {t('lang.noMatches')}
                </div>
              ) : (
                filtered.map((opt, idx) => {
                  const selected = opt.code === language;
                  const focused = idx === activeIndex;
                  return (
                    <button
                      key={opt.code}
                      ref={(el) => {
                        optionRefs.current[idx] = el;
                      }}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => handleSelect(opt.code, opt.nativeName)}
                      className={`flex min-h-[46px] w-full items-center justify-between rounded-xl px-3 py-2 text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] ${
                        selected
                          ? oledMode
                            ? 'bg-[#10B981]/20 text-[#10B981]'
                            : 'bg-[#E6F4F1] text-[#065F46]'
                          : focused
                            ? oledMode
                              ? 'bg-[#16161A] text-white'
                              : 'bg-[#F4F6F8] text-[#0F172A]'
                            : oledMode
                              ? 'text-[#F5F5F7] hover:bg-[#16161A]'
                              : 'text-[#0F172A] hover:bg-[#F4F6F8]'
                      }`}
                    >
                      <span className="flex flex-col leading-snug" lang={opt.bcp47} dir={opt.dir}>
                        <span className="text-sm font-bold">{opt.nativeName}</span>
                        <span
                          className={`text-[11px] font-medium ${
                            selected
                              ? oledMode
                                ? 'text-[#10B981]/80'
                                : 'text-[#0F766E]'
                              : oledMode
                                ? 'text-[#8E8E93]'
                                : 'text-[#64748B]'
                          }`}
                          lang="en"
                          dir="ltr"
                        >
                          {opt.name}
                          {opt.dir === 'rtl' ? ' • RTL' : ''}
                        </span>
                      </span>
                      {selected && <Check className="h-4 w-4 shrink-0" aria-hidden="true" />}
                    </button>
                  );
                })
              )}
            </div>

            {/* Footer helper note */}
            <div
              className={`border-t px-3 py-2 text-center text-[10px] font-medium ${
                oledMode
                  ? 'border-[#1E1E22] bg-black/60 text-[#8E8E93]'
                  : 'border-[#E5E7EB] bg-[#F8FAFC] text-[#64748B]'
              }`}
            >
              {t('lang.helperNote')}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
