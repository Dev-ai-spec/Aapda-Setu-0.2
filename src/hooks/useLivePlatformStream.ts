import { useCallback, useEffect, useState } from 'react';
import type { AuthUser } from '../components/GoogleAuthPanel.tsx';
import type { StreetFacilityPin, StreetShelterPin } from '../components/LiveStreetMap25D.tsx';

export interface LiveSqlShelter extends StreetShelterPin {
  region_code: string;
  region_name: string;
  emergency_phone: string;
  occupied_beds: number;
  has_medical: number;
  has_water: number;
  has_food: number;
  wheelchair_accessible: number;
  updated_at: string;
}

export function useLivePlatformStream(lat?: number | null, lng?: number | null) {
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [googleConfigured, setGoogleConfigured] = useState(false);
  const [liveShelters, setLiveShelters] = useState<LiveSqlShelter[]>([]);
  const [nearbyFacilities, setNearbyFacilities] = useState<StreetFacilityPin[]>([]);
  const [sseConnected, setSseConnected] = useState(false);
  const [lastTicketStatus, setLastTicketStatus] = useState<{
    ticket_code: string;
    status: string;
    eta?: number | null;
    responder_name?: string | null;
  } | null>(null);

  const refreshShelters = useCallback(async () => {
    try {
      const res = await fetch('/api/shelters/live');
      if (!res.ok) return;
      const data = (await res.json()) as { shelters?: LiveSqlShelter[] };
      if (Array.isArray(data.shelters)) setLiveShelters(data.shelters);
    } catch {
      // Offline fallback keeps cached array
    }
  }, []);

  const refreshFacilities = useCallback(async (la: number, ln: number) => {
    try {
      const res = await fetch(`/api/facilities/nearby?lat=${la}&lng=${ln}&radius=5000`);
      if (!res.ok) return;
      const data = (await res.json()) as { facilities?: StreetFacilityPin[] };
      if (Array.isArray(data.facilities)) setNearbyFacilities(data.facilities);
    } catch {
      // Keep calm offline
    }
  }, []);

  useEffect(() => {
    void refreshShelters();
    void fetch('/api/auth/me')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { user?: AuthUser | null; googleConfigured?: boolean } | null) => {
        if (!data) return;
        setAuthUser(data.user ?? null);
        setGoogleConfigured(Boolean(data.googleConfigured));
      })
      .catch(() => {
        // Offline
      });
  }, [refreshShelters]);

  useEffect(() => {
    if (typeof lat === 'number' && typeof lng === 'number') {
      void refreshFacilities(lat, lng);
    }
  }, [lat, lng, refreshFacilities]);

  // Connect to Node Server-Sent Events (SSE) for real-time shelter beds & SOS status updates
  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    const es = new EventSource('/api/stream');
    es.addEventListener('connected', () => setSseConnected(true));
    es.addEventListener('shelter_update', (ev) => {
      try {
        const updated = JSON.parse((ev as MessageEvent).data) as LiveSqlShelter;
        setLiveShelters((prev) => {
          const exists = prev.some((s) => s.id === updated.id);
          return exists ? prev.map((s) => (s.id === updated.id ? updated : s)) : [updated, ...prev];
        });
      } catch {
        // Ignore malformed event
      }
    });
    es.addEventListener('sos_ticket', (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as {
          ticket_code: string;
          status: string;
          eta?: number | null;
          responder_name?: string | null;
        };
        setLastTicketStatus(data);
      } catch {
        // Ignore
      }
    });
    es.onerror = () => setSseConnected(false);
    return () => es.close();
  }, []);

  return {
    authUser,
    setAuthUser,
    googleConfigured,
    liveShelters,
    nearbyFacilities,
    sseConnected,
    lastTicketStatus,
    refreshShelters,
  };
}
