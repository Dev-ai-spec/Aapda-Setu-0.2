import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  CheckCircle2,
  ExternalLink,
  Navigation,
  Phone,
  Search,
  X,
} from 'lucide-react';
import type { ReliefCampRecord } from '../types.ts';
import { useLanguage } from '../context/LanguageContext.tsx';

interface SheltersDrawerProps {
  open: boolean;
  onClose: () => void;
  oledMode: boolean;
  camps: ReliefCampRecord[];
  originCoords: { lat: number; lon: number; label: string };
  initialOpenOnly?: boolean;
  onPlotRouteToCamp: (camp: ReliefCampRecord) => void;
}

const CIVIC_SPRING = { type: 'spring' as const, stiffness: 260, damping: 28 };

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export default function SheltersDrawer({
  open,
  onClose,
  oledMode,
  camps,
  originCoords,
  initialOpenOnly = false,
  onPlotRouteToCamp,
}: SheltersDrawerProps) {
  const { t } = useLanguage();
  const [query, setQuery] = useState('');
  const [openOnly, setOpenOnly] = useState(initialOpenOnly);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setOpenOnly(initialOpenOnly);
    const t = window.setTimeout(() => inputRef.current?.focus(), 120);
    return () => window.clearTimeout(t);
  }, [open, initialOpenOnly]);

  const sorted = useMemo(() => {
    const q = query.trim().toLowerCase();
    return camps
      .map((c) => ({
        camp: c,
        distanceKm: haversineKm(originCoords.lat, originCoords.lon, c.lat, c.lon),
        available: Math.max(0, c.capacity - c.current_occupancy),
        pct: Math.min(100, Math.round((c.current_occupancy / Math.max(1, c.capacity)) * 100)),
      }))
      .filter(({ camp, available }) => {
        if (openOnly && available <= 0) return false;
        if (!q) return true;
        return (
          camp.name.toLowerCase().includes(q) ||
          (camp.state_name || '').toLowerCase().includes(q) ||
          (camp.coordinator_name || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.distanceKm - b.distanceKm);
  }, [camps, originCoords.lat, originCoords.lon, query, openOnly]);

  const surface = oledMode
    ? 'border-[#1E1E22] bg-[#0B0B0D] text-[#F5F5F7]'
    : 'border-[#E5E7EB] bg-white text-[#0F172A] civic-shadow-lg';
  const well = oledMode ? 'border-[#1E1E22] bg-black' : 'border-[#E5E7EB] bg-[#F4F6F8]';
  const muted = oledMode ? 'text-[#8E8E93]' : 'text-[#475569]';
  const divider = oledMode ? 'border-[#1E1E22]' : 'border-[#E5E7EB]';

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className={`fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-start sm:justify-end sm:p-5 ${
            oledMode ? 'bg-black/85' : 'bg-slate-900/35 backdrop-blur-sm'
          }`}
          role="dialog"
          aria-modal="true"
          aria-label={t('shelters.drawerTitle')}
          onClick={onClose}
        >
          <motion.div
            initial={{ x: 24, y: 18, opacity: 0, scale: 0.985 }}
            animate={{ x: 0, y: 0, opacity: 1, scale: 1 }}
            exit={{ x: 20, y: 14, opacity: 0, scale: 0.985 }}
            transition={CIVIC_SPRING}
            onClick={(e) => e.stopPropagation()}
            className={`flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border sm:mt-14 sm:rounded-3xl ${surface}`}
          >
            <div className="h-1 shrink-0 bg-gradient-to-r from-[#0F766E] via-[#14B8A6] to-[#F59E0B]" />

            <div className={`flex items-start justify-between gap-3 border-b px-5 py-4 ${divider}`}>
              <div>
                <h2 className="text-lg font-bold leading-snug tracking-tight">{t('shelters.drawerTitle')}</h2>
                <p className={`mt-0.5 text-xs ${muted}`}>
                  {t('shelters.sortedBy', { label: originCoords.label })}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 ${
                  oledMode
                    ? 'border-[#1E1E22] text-[#8E8E93] hover:text-white focus-visible:ring-white'
                    : 'border-[#E5E7EB] text-[#475569] hover:bg-[#F4F6F8] hover:text-[#0F172A] focus-visible:ring-[#0F766E]'
                }`}
                aria-label={t('a11y.closeDialog')}
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* Search & Open Filter */}
            <div className={`space-y-2.5 border-b px-5 py-3.5 ${divider} ${well}`}>
              <div className="relative flex items-center">
                <Search className={`pointer-events-none absolute start-3.5 h-4 w-4 ${muted}`} aria-hidden="true" />
                <input
                  ref={inputRef}
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t('shelters.searchPlaceholder')}
                  aria-label={t('shelters.searchPlaceholder')}
                  className={`min-h-[44px] w-full rounded-full border pe-4 ps-10 text-sm focus:outline-none focus-visible:ring-2 ${
                    oledMode
                      ? 'border-[#1E1E22] bg-[#0B0B0D] text-[#F5F5F7] placeholder:text-[#8E8E93] focus-visible:ring-white'
                      : 'border-[#E5E7EB] bg-white text-[#0F172A] placeholder:text-[#64748B] focus-visible:ring-[#0F766E]'
                  }`}
                />
              </div>

              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  aria-pressed={openOnly}
                  onClick={() => setOpenOnly((v) => !v)}
                  className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors focus-visible:ring-2 ${
                    openOnly
                      ? oledMode
                        ? 'border-[#10B981] bg-[#10B981] text-black focus-visible:ring-white'
                        : 'border-[#0F766E] bg-[#0F766E] text-white focus-visible:ring-[#0F766E]'
                      : oledMode
                        ? 'border-[#1E1E22] bg-[#0B0B0D] text-[#F5F5F7] focus-visible:ring-white'
                        : 'border-[#E5E7EB] bg-white text-[#0F172A] focus-visible:ring-[#0F766E]'
                  }`}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  {t('shelters.openOnly')} ({camps.filter((c) => c.capacity > c.current_occupancy).length})
                </button>
                <span className={`font-mono text-xs ${muted}`}>
                  {sorted.length}
                </span>
              </div>
            </div>

            {/* Shelter List */}
            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              {sorted.length === 0 ? (
                <div className={`rounded-2xl border p-6 text-center text-sm ${well} ${muted}`}>
                  {t('shelters.noResults')}
                </div>
              ) : (
                sorted.map(({ camp, distanceKm, available, pct }) => {
                  const osmUrl = `https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=${originCoords.lat}%2C${originCoords.lon}%3B${camp.lat}%2C${camp.lon}`;
                  const almostFull = pct >= 85;
                  return (
                    <div
                      key={camp.camp_id}
                      className={`rounded-2xl border p-4 ${
                        oledMode ? 'border-[#1E1E22] bg-black' : 'border-[#E5E7EB] bg-[#F8FAFC]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="text-sm font-bold leading-snug">{camp.name}</h3>
                          <p className={`mt-0.5 text-xs ${muted}`}>
                            {camp.state_name || 'India'}
                            {camp.coordinator_name ? ` • ${camp.coordinator_name}` : ''}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 rounded-full px-2.5 py-0.5 font-mono text-[11px] font-bold ${
                            oledMode
                              ? 'bg-[#10B981]/20 text-[#10B981]'
                              : 'bg-[#E6F4F1] text-[#065F46]'
                          }`}
                        >
                          {t('shelters.kmAway', { km: Math.round(distanceKm) })}
                        </span>
                      </div>

                      <div className="mt-3">
                        <div className={`flex justify-between text-[11px] font-medium ${muted}`}>
                          <span>
                            {available > 0
                              ? t('shelters.free', { count: available.toLocaleString('en-IN') })
                              : t('shelters.full')}
                            {' • '}
                            {available <= 0
                              ? t('shelters.full')
                              : almostFull
                                ? t('shelters.fillingFast')
                                : t('shelters.open')}
                          </span>
                          <span className="font-mono tabular-nums" dir="ltr">
                            {camp.current_occupancy.toLocaleString('en-IN')} /{' '}
                            {camp.capacity.toLocaleString('en-IN')} ({pct}%)
                          </span>
                        </div>
                        <div
                          className={`mt-1.5 h-2 w-full overflow-hidden rounded-full ${
                            oledMode ? 'bg-[#1E1E22]' : 'bg-[#E5E7EB]'
                          }`}
                        >
                          <div
                            className={`h-full rounded-full ${
                              almostFull ? 'bg-[#F59E0B]' : oledMode ? 'bg-[#10B981]' : 'bg-[#0F766E]'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>

                      <div className="mt-3.5 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            onPlotRouteToCamp(camp);
                            onClose();
                          }}
                          className={`inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-colors focus-visible:ring-2 ${
                            oledMode
                              ? 'bg-[#10B981] text-black hover:bg-emerald-400 focus-visible:ring-white'
                              : 'bg-[#0F766E] text-white hover:bg-[#0D625C] focus-visible:ring-[#0F766E]'
                          }`}
                        >
                          <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
                          {t('shelters.getDirections')}
                        </button>

                        <a
                          href={`tel:${(camp.contact_phone || '1077').replace(/[^0-9+]/g, '')}`}
                          className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors focus-visible:ring-2 ${
                            oledMode
                              ? 'border-[#1E1E22] bg-[#0B0B0D] text-[#F5F5F7] hover:border-white focus-visible:ring-white'
                              : 'border-[#E5E7EB] bg-white text-[#0F172A] hover:border-[#0F766E] focus-visible:ring-[#0F766E]'
                          }`}
                        >
                          <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                          {t('shelters.call')}
                        </a>

                        <a
                          href={osmUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`inline-flex min-h-[44px] items-center justify-center rounded-full border px-3 text-xs font-semibold transition-colors focus-visible:ring-2 ${
                            oledMode
                              ? 'border-[#1E1E22] bg-[#0B0B0D] text-[#8E8E93] hover:text-white focus-visible:ring-white'
                              : 'border-[#E5E7EB] bg-white text-[#475569] hover:text-[#0F172A] focus-visible:ring-[#0F766E]'
                          }`}
                          aria-label={`${t('shelters.openMaps')} — ${camp.name}`}
                        >
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        </a>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
