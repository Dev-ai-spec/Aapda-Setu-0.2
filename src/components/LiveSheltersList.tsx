import { useEffect, useState } from 'react';
import {
  Accessibility,
  CheckCircle2,
  Droplets,
  ExternalLink,
  HeartPulse,
  MapPin,
  PhoneCall,
  Utensils,
} from 'lucide-react';
import type { LiveSqlShelter } from '../hooks/useLivePlatformStream.ts';
import type { StreetFacilityPin } from './LiveStreetMap25D.tsx';
import { googleMapsDirectionsUrl } from '../lib/globalEmergency.ts';

interface LiveSheltersListProps {
  oledMode: boolean;
  shelters: LiveSqlShelter[];
  facilities: StreetFacilityPin[];
  onNavigateStreet: (lat: number, lng: number, name: string) => void;
  onNotify: (msg: string) => void;
}

const TICKETS_STORAGE_KEY = 'aapada_setu_shelter_tickets_v1';

interface SavedReservation {
  ticketCode: string;
  partySize: number;
  status: 'RESERVED' | 'CHECKED_IN';
  expiresAt?: string;
}

function loadSavedTickets(): Record<number, SavedReservation> {
  try {
    const raw = window.localStorage.getItem(TICKETS_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Record<number, SavedReservation>) : {};
  } catch {
    return {};
  }
}

function saveTickets(map: Record<number, SavedReservation>) {
  try {
    window.localStorage.setItem(TICKETS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage failures
  }
}

export default function LiveSheltersList({
  oledMode,
  shelters,
  facilities,
  onNavigateStreet,
  onNotify,
}: LiveSheltersListProps) {
  const [activeTickets, setActiveTickets] = useState<Record<number, SavedReservation>>(() =>
    typeof window !== 'undefined' ? loadSavedTickets() : {}
  );
  const [partySizes, setPartySizes] = useState<Record<number, number>>({});
  const [busyId, setBusyId] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{ shelterId: number; text: string; ok: boolean } | null>(null);

  useEffect(() => {
    const entries = Object.entries(loadSavedTickets());
    if (entries.length === 0) return;
    let cancelled = false;
    void (async () => {
      let changed = false;
      const verified: Record<number, SavedReservation> = {};
      await Promise.all(
        entries.map(async ([shelterIdStr, ticket]) => {
          const shelterId = Number(shelterIdStr);
          try {
            const res = await fetch(`/api/reservations/${encodeURIComponent(ticket.ticketCode)}`);
            if (!res.ok) {
              if (res.status === 404) changed = true;
              else verified[shelterId] = ticket;
              return;
            }
            const data = (await res.json()) as {
              reservation?: { status?: string; party_size?: number; expires_at?: string };
            };
            const st = data.reservation?.status;
            if (st === 'RESERVED' || st === 'CHECKED_IN') {
              verified[shelterId] = {
                ticketCode: ticket.ticketCode,
                partySize: data.reservation?.party_size ?? ticket.partySize,
                status: st,
                expiresAt: data.reservation?.expires_at ?? ticket.expiresAt,
              };
              if (st !== ticket.status) changed = true;
            } else {
              changed = true;
            }
          } catch {
            // Keep locally cached ticket when offline
            verified[shelterId] = ticket;
          }
        })
      );
      if (!cancelled && changed) {
        setActiveTickets(verified);
        saveTickets(verified);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const reserve = async (shelterId: number) => {
    const partySize = partySizes[shelterId] ?? 1;
    setBusyId(shelterId);
    setFeedback(null);
    try {
      const res = await fetch(`/api/shelters/${shelterId}/reserve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'AapadaSetu' },
        body: JSON.stringify({ party_size: partySize }),
      });
      const data = (await res.json()) as { ticketCode?: string; expiresAt?: string; error?: string };
      if (!res.ok || !data.ticketCode) {
        const msg = data.error || 'Could not reserve bed.';
        setFeedback({ shelterId, text: msg, ok: false });
        onNotify(msg);
        return;
      }
      const next = {
        ...activeTickets,
        [shelterId]: {
          ticketCode: data.ticketCode,
          partySize,
          status: 'RESERVED' as const,
          expiresAt: data.expiresAt,
        },
      };
      setActiveTickets(next);
      saveTickets(next);
      const msg = `Reserved ${partySize} ${partySize === 1 ? 'spot' : 'spots'} • Ticket ${data.ticketCode}`;
      setFeedback({ shelterId, text: msg, ok: true });
      onNotify(msg);
    } catch {
      const msg = 'Network offline. Call the shelter phone directly.';
      setFeedback({ shelterId, text: msg, ok: false });
      onNotify(msg);
    } finally {
      setBusyId(null);
    }
  };

  const actOnTicket = async (shelterId: number, ticketCode: string, action: 'CHECKED_IN' | 'RELEASED') => {
    setBusyId(shelterId);
    setFeedback(null);
    try {
      const res = await fetch(`/api/reservations/${encodeURIComponent(ticketCode)}/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'AapadaSetu' },
        body: JSON.stringify({ action }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        const msg = data.error || 'Could not update reservation.';
        setFeedback({ shelterId, text: msg, ok: false });
        onNotify(msg);
        return;
      }
      if (action === 'RELEASED') {
        const next = { ...activeTickets };
        delete next[shelterId];
        setActiveTickets(next);
        saveTickets(next);
        const msg = `Released ticket ${ticketCode} — beds returned to live pool.`;
        setFeedback({ shelterId, text: msg, ok: true });
        onNotify(msg);
      } else {
        const next = {
          ...activeTickets,
          [shelterId]: { ...activeTickets[shelterId], status: 'CHECKED_IN' as const },
        };
        setActiveTickets(next);
        saveTickets(next);
        const msg = `Checked in at shelter • Ticket ${ticketCode}`;
        setFeedback({ shelterId, text: msg, ok: true });
        onNotify(msg);
      }
    } catch {
      const msg = 'Network error updating reservation. Try again shortly.';
      setFeedback({ shelterId, text: msg, ok: false });
      onNotify(msg);
    } finally {
      setBusyId(null);
    }
  };

  const card = oledMode ? 'border-[#1F1F1F] bg-[#0A0A0A] text-white' : 'border-[#E5E7EB] bg-white text-[#0F172A]';
  const muted = oledMode ? 'text-[#A1A1AA]' : 'text-[#475569]';

  return (
    <section className="mx-auto max-w-[1220px] px-4 py-8 sm:px-6" aria-label="Live relief shelters and nearby facilities">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-xl font-bold tracking-tight">Live Relief Shelters &amp; Real-World Facilities</h2>
          <p className={`text-xs ${muted}`}>
            Atomic live bed counts synced via SQL SSE stream, plus nearby OpenStreetMap hospitals, police &amp; fire stations.
          </p>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
        {shelters.slice(0, 6).map((s) => {
          const saved = activeTickets[s.id];
          const chosenSize = partySizes[s.id] ?? 1;
          const cardFeedback = feedback?.shelterId === s.id ? feedback : null;
          const badgeCls =
            s.status === 'FULL'
              ? 'bg-red-100 text-[#DC2626]'
              : s.status === 'FILLING_FAST'
                ? 'bg-amber-100 text-[#B45309]'
                : 'bg-[#E6F4F1] text-[#065F46]';
          return (
            <div key={s.id} className={`flex flex-col justify-between rounded-2xl border p-4 ${card}`}>
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className={`rounded-full px-2 py-0.5 text-[9px] font-bold uppercase ${badgeCls}`}>
                    VERIFIED CAMP • {s.status.replace('_', ' ')}
                  </span>
                  <span className="font-mono text-xs font-bold">
                    {s.available_beds} / {s.max_capacity}
                  </span>
                </div>
                <div className="mt-2 text-sm font-bold leading-snug">{s.name}</div>
                <div className={`mt-0.5 text-[11px] ${muted}`}>{s.region_name}</div>
                <div className="mt-2 flex flex-wrap gap-1.5 text-[10px]">
                  {s.has_medical === 1 && <span className="inline-flex items-center gap-0.5 rounded-full bg-blue-50 px-2 py-0.5 font-semibold text-[#1D4ED8]"><HeartPulse className="h-2.5 w-2.5" />Medical</span>}
                  {s.has_water === 1 && <span className="inline-flex items-center gap-0.5 rounded-full bg-teal-50 px-2 py-0.5 font-semibold text-[#0F766E]"><Droplets className="h-2.5 w-2.5" />Water</span>}
                  {s.has_food === 1 && <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-50 px-2 py-0.5 font-semibold text-[#B45309]"><Utensils className="h-2.5 w-2.5" />Food</span>}
                  {s.wheelchair_accessible === 1 && <span className="inline-flex items-center gap-0.5 rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-[#334155]"><Accessibility className="h-2.5 w-2.5" />Access</span>}
                </div>
              </div>

              <div className="mt-3 space-y-2">
                {!saved && s.status !== 'FULL' && (
                  <div className="flex items-center justify-between gap-2 text-[10px]">
                    <span className={`font-semibold ${muted}`}>Party size</span>
                    <div className="inline-flex gap-1">
                      {[1, 2, 4].map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          aria-pressed={chosenSize === sz}
                          onClick={() => setPartySizes((prev) => ({ ...prev, [s.id]: sz }))}
                          className={`min-h-[32px] min-w-[32px] rounded-full px-2.5 font-bold transition-colors ${
                            chosenSize === sz
                              ? 'bg-[#0F766E] text-white'
                              : oledMode ? 'border border-[#1F1F1F] text-[#A1A1AA]' : 'border border-[#E5E7EB] text-[#475569]'
                          }`}
                        >
                          {sz}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap gap-1.5">
                  {saved ? (
                    <>
                      {saved.status === 'CHECKED_IN' ? (
                        <span className="inline-flex min-h-[36px] flex-1 items-center justify-center gap-1 rounded-full bg-[#065F46]/15 px-3 text-[11px] font-bold text-[#059669]">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Checked In ({saved.ticketCode})
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={busyId === s.id}
                          onClick={() => void actOnTicket(s.id, saved.ticketCode, 'CHECKED_IN')}
                          className="inline-flex min-h-[36px] flex-1 items-center justify-center gap-1 rounded-full bg-[#059669] px-3 text-[11px] font-bold text-white disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Check In ({saved.ticketCode})
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyId === s.id}
                        onClick={() => void actOnTicket(s.id, saved.ticketCode, 'RELEASED')}
                        className="min-h-[36px] rounded-full border border-[#DC2626]/40 px-3 text-[11px] font-semibold text-[#DC2626] disabled:opacity-50"
                      >
                        Release
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={busyId === s.id || s.status === 'FULL' || s.available_beds < chosenSize}
                      onClick={() => void reserve(s.id)}
                      className="min-h-[36px] flex-1 rounded-full bg-[#0F766E] px-3 text-[11px] font-bold text-white disabled:opacity-45"
                    >
                      {busyId === s.id ? 'Reserving…' : s.status === 'FULL' ? 'Full' : `Reserve ${chosenSize}`}
                    </button>
                  )}
                  <a
                    href={`tel:${s.contact_phone.replace(/[^+\d]/g, '')}`}
                    className={`inline-flex min-h-[36px] items-center gap-1 rounded-full border px-2.5 text-[11px] font-semibold ${oledMode ? 'border-[#1F1F1F]' : 'border-[#E5E7EB]'}`}
                    aria-label={`Call ${s.name}`}
                  >
                    <PhoneCall className="h-3 w-3" />
                  </a>
                  <button
                    type="button"
                    onClick={() => onNavigateStreet(s.lat, s.lng, s.name)}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-full bg-[#1D4ED8] px-2.5 text-[11px] font-bold text-white"
                  >
                    <MapPin className="h-3 w-3" />
                    Route
                  </button>
                </div>

                {cardFeedback && (
                  <p className={`text-[10px] font-semibold ${cardFeedback.ok ? 'text-[#059669]' : 'text-[#DC2626]'}`}>
                    {cardFeedback.text}
                  </p>
                )}
              </div>
            </div>
          );
        })}

        {facilities.slice(0, 3).map((f) => (
          <div key={f.id} className={`flex flex-col justify-between rounded-2xl border p-4 ${card}`}>
            <div>
              <span className="rounded-full bg-[#EFF6FF] px-2 py-0.5 text-[9px] font-bold uppercase text-[#1D4ED8]">
                REAL MAP FACILITY • CALL TO CONFIRM
              </span>
              <div className="mt-2 text-sm font-bold leading-snug">{f.name}</div>
              <div className={`mt-0.5 text-[11px] capitalize ${muted}`}>
                {f.amenity.replace('_', ' ')} • {f.distance_km} km away
              </div>
            </div>
            <div className="mt-3 flex gap-1.5">
              {f.phone && (
                <a
                  href={`tel:${f.phone.replace(/[^+\d]/g, '')}`}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-full bg-[#0F766E] px-3 text-[11px] font-bold text-white"
                >
                  <PhoneCall className="h-3 w-3" />
                  Call
                </a>
              )}
              <a
                href={googleMapsDirectionsUrl(f.lat, f.lng)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-[36px] flex-1 items-center justify-center gap-1 rounded-full bg-[#1D4ED8] px-3 text-[11px] font-bold text-white"
              >
                Google Maps
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
