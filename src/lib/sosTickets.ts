// Client-side real-time SOS ticket manager with localStorage persistence
// and BroadcastChannel('aapada-setu-live') cross-tab synchronization.

export interface SosTicket {
  id: string;
  emergencyType: string;
  peopleLabel: string;
  peopleCount: number;
  note: string;
  stateName?: string;
  lat: number;
  lon: number;
  status: 'synced' | 'offline-pending' | 'safe';
  createdAt: string;
}

const STORAGE_KEY = 'aapada_setu_sos_tickets_v1';
const CHANNEL_NAME = 'aapada-setu-live';

export function readSosTickets(): SosTicket[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SosTicket[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function writeSosTickets(tickets: SosTicket[]) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(tickets.slice(0, 30)));
  } catch {
    // ignore storage errors
  }
}

export function generateTicketId(): string {
  const num = Math.floor(1000 + Math.random() * 9000);
  return `AS-${num}`;
}

export function openSosBroadcastChannel(
  onMessage: (event: { type: 'upsert' | 'delete' | 'sync'; ticket?: SosTicket; id?: string }) => void
): BroadcastChannel | null {
  if (typeof window === 'undefined' || !('BroadcastChannel' in window)) return null;
  try {
    const ch = new BroadcastChannel(CHANNEL_NAME);
    ch.onmessage = (ev) => {
      if (ev.data && typeof ev.data === 'object') {
        onMessage(ev.data as { type: 'upsert' | 'delete' | 'sync'; ticket?: SosTicket; id?: string });
      }
    };
    return ch;
  } catch {
    return null;
  }
}

export function broadcastSosEvent(payload: {
  type: 'upsert' | 'delete' | 'sync';
  ticket?: SosTicket;
  id?: string;
}) {
  if (typeof window === 'undefined' || !('BroadcastChannel' in window)) return;
  try {
    const ch = new BroadcastChannel(CHANNEL_NAME);
    ch.postMessage(payload);
    ch.close();
  } catch {
    // ignore
  }
}
