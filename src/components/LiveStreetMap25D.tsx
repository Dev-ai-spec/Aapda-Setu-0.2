import { useEffect, useRef, useState } from 'react';
import {
  Compass,
  ExternalLink,
  Navigation,
  Route as RouteIcon,
  ShieldCheck,
} from 'lucide-react';
import {
  Map as MapLibreMap,
  Marker,
  NavigationControl,
  setWorkerUrl,
  type GeoJSONSource,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { googleMapsDirectionsUrl, resolveEmergencyNumbers } from '../lib/globalEmergency.ts';
import MapAuthBadge, { type MapFirebaseUser } from './MapAuthBadge.tsx';

setWorkerUrl('/maplibre-gl-worker.js');

export interface StreetShelterPin {
  id: number;
  name: string;
  lat: number;
  lng: number;
  available_beds: number;
  max_capacity: number;
  status: 'OPEN' | 'FILLING_FAST' | 'FULL' | 'CLOSED';
  contact_phone: string;
}

export interface StreetFacilityPin {
  id: string;
  name: string;
  amenity: string;
  lat: number;
  lng: number;
  phone: string | null;
  distance_km: number;
}

interface LiveStreetMap25DProps {
  oledMode: boolean;
  userLocation: { lat: number; lon: number; accuracy?: number } | null;
  shelters: StreetShelterPin[];
  facilities: StreetFacilityPin[];
  targetCoords?: { lat: number; lng: number; name: string } | null;
  onFallback2D: () => void;
  firebaseUser?: MapFirebaseUser | null;
  authBusy?: boolean;
  onFirebaseSignIn?: () => void;
  onFirebaseSignOut?: () => void;
}

const VECTOR_STYLE = 'https://tiles.openfreemap.org/styles/liberty';

export default function LiveStreetMap25D({
  oledMode,
  userLocation,
  shelters,
  facilities,
  targetCoords,
  onFallback2D,
  firebaseUser = null,
  authBusy = false,
  onFirebaseSignIn,
  onFirebaseSignOut,
}: LiveStreetMap25DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markersRef = useRef<Marker[]>([]);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeInfo, setRouteInfo] = useState<{
    distance_km: number;
    duration_min: number;
    source: string;
    destName: string;
    lat: number;
    lng: number;
  } | null>(null);
  const [mapReady, setMapReady] = useState(false);

  const originLat = userLocation?.lat ?? 20.2961;
  const originLng = userLocation?.lon ?? 85.8245;
  const emergency = resolveEmergencyNumbers(userLocation?.lat, userLocation?.lon);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    const map = new MapLibreMap({
      container: el,
      style: VECTOR_STYLE,
      center: [originLng, originLat],
      zoom: userLocation ? 13.8 : 5.2,
      pitch: userLocation ? 48 : 36,
      bearing: -12,
      pixelRatio: window.innerWidth < 768 ? Math.min(window.devicePixelRatio || 1, 1.5) : Math.min(window.devicePixelRatio || 1, 2),
      attributionControl: { compact: true },
    });

    map.addControl(new NavigationControl({ visualizePitch: true }), 'top-right');

    map.on('load', () => {
      setMapReady(true);
      // Enable smooth 2.5D tilted buildings wherever vector tiles provide height data
      try {
        const layers = map.getStyle().layers ?? [];
        const labelLayerId = layers.find(
          (l: { type: string; layout?: unknown; id: string }) =>
            l.type === 'symbol' && typeof l.layout === 'object' && l.layout !== null && 'text-field' in l.layout
        )?.id;
        if (!map.getLayer('as-3d-buildings') && map.getSource('openmaptiles')) {
          map.addLayer(
            {
              id: 'as-3d-buildings',
              source: 'openmaptiles',
              'source-layer': 'building',
              filter: ['==', 'extrude', 'true'],
              type: 'fill-extrusion',
              minzoom: 13,
              paint: {
                'fill-extrusion-color': oledMode ? '#1e293b' : '#cbd5e1',
                'fill-extrusion-height': ['get', 'render_height'],
                'fill-extrusion-base': ['get', 'render_min_height'],
                'fill-extrusion-opacity': 0.72,
              },
            },
            labelLayerId
          );
        }
      } catch {
        // Fallback style without openmaptiles source
      }
    });

    const onContextLost = () => onFallback2D();
    map.getCanvas().addEventListener('webglcontextlost', onContextLost);
    map.on('error', () => {
      // Keep UI responsive; tiles may be rate-limited offline
    });

    mapRef.current = map;
    return () => {
      map.getCanvas().removeEventListener('webglcontextlost', onContextLost);
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync markers for GPS user dot, Verified Shelters, and OSM Nearby Facilities
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    if (userLocation) {
      const dot = document.createElement('div');
      dot.className = 'h-4 w-4 rounded-full border-2 border-white bg-[#1D4ED8] shadow-md';
      const userMarker = new Marker({ element: dot })
        .setLngLat([userLocation.lon, userLocation.lat])
        .addTo(map);
      markersRef.current.push(userMarker);
    }

    for (const s of shelters) {
      const color = s.status === 'FULL' ? '#DC2626' : s.status === 'FILLING_FAST' ? '#B45309' : '#059669';
      const el = document.createElement('button');
      el.type = 'button';
      el.title = `${s.name} (${s.available_beds}/${s.max_capacity} open)`;
      el.style.cssText = `width:16px;height:16px;border-radius:9999px;background:${color};border:2px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,0.35);cursor:pointer;`;
      el.addEventListener('click', () => {
        void plotOsrmRoute(s.lat, s.lng, s.name);
      });
      markersRef.current.push(new Marker({ element: el }).setLngLat([s.lng, s.lat]).addTo(map));
    }

    for (const f of facilities.slice(0, 12)) {
      const el = document.createElement('button');
      el.type = 'button';
      el.title = `${f.name} (${f.amenity})`;
      el.style.cssText = 'width:11px;height:11px;border-radius:9999px;background:#1D4ED8;border:1.5px solid #fff;cursor:pointer;';
      el.addEventListener('click', () => {
        void plotOsrmRoute(f.lat, f.lng, f.name);
      });
      markersRef.current.push(new Marker({ element: el }).setLngLat([f.lng, f.lat]).addTo(map));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shelters, facilities, userLocation, mapReady]);

  const plotOsrmRoute = async (destLat: number, destLng: number, destName: string) => {
    const map = mapRef.current;
    if (!map) return;
    setRouteLoading(true);
    setRouteError(null);
    try {
      const res = await fetch(
        `/api/route/osrm?fromLat=${originLat}&fromLng=${originLng}&toLat=${destLat}&toLng=${destLng}&mode=foot`
      );
      if (!res.ok) throw new Error('Route service unavailable.');
      const data = (await res.json()) as {
        source: string;
        distance_km: number;
        duration_min: number;
        geometry: { type: 'LineString'; coordinates: number[][] };
      };
      setRouteInfo({
        distance_km: data.distance_km,
        duration_min: data.duration_min,
        source: data.source,
        destName,
        lat: destLat,
        lng: destLng,
      });

      const geojson = {
        type: 'Feature' as const,
        properties: {},
        geometry: data.geometry,
      };
      const existing = map.getSource('as-evac-route') as GeoJSONSource | undefined;
      if (existing) {
        existing.setData(geojson);
      } else if (map.isStyleLoaded()) {
        map.addSource('as-evac-route', { type: 'geojson', data: geojson });
        map.addLayer({
          id: 'as-evac-route-halo',
          type: 'line',
          source: 'as-evac-route',
          paint: { 'line-color': '#10B981', 'line-width': 8, 'line-opacity': 0.28 },
        });
        map.addLayer({
          id: 'as-evac-route-core',
          type: 'line',
          source: 'as-evac-route',
          paint: { 'line-color': '#059669', 'line-width': 3.5, 'line-dasharray': [2, 1.5] },
        });
      }

      map.flyTo({ center: [(originLng + destLng) / 2, (originLat + destLat) / 2], zoom: 12.6, pitch: 52, duration: 900 });
    } catch {
      setRouteError(`Could not calculate street route to ${destName}. Try Google Maps or call ${emergency.emergency}.`);
    } finally {
      setRouteLoading(false);
    }
  };

  useEffect(() => {
    if (targetCoords && mapReady) {
      void plotOsrmRoute(targetCoords.lat, targetCoords.lng, targetCoords.name);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetCoords, mapReady]);

  return (
    <div className={`relative h-[460px] w-full overflow-hidden rounded-3xl border ${oledMode ? 'border-[#1F1F1F] bg-[#0A0A0A]' : 'border-[#E5E7EB] bg-white civic-shadow'}`}>
      <div className="h-[3px] w-full bg-gradient-to-r from-[#0F766E] to-[#F59E0B]" />
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#1E293B] px-3.5 py-2 text-xs text-white">
        <div className="flex min-w-0 items-center gap-2 font-semibold">
          <Compass className="h-3.5 w-3.5 shrink-0 text-[#10B981]" aria-hidden="true" />
          <span className="truncate">2.5D Street View • {emergency.region}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <MapAuthBadge
            user={firebaseUser}
            busy={authBusy}
            onSignIn={onFirebaseSignIn}
            onSignOut={onFirebaseSignOut}
            compact
          />
          <button
            type="button"
            onClick={() => mapRef.current?.flyTo({ center: [originLng, originLat], zoom: 14, pitch: 50, bearing: 0, duration: 750 })}
            className="inline-flex min-h-[28px] items-center gap-1 rounded-full bg-white/10 px-2.5 text-[10px] font-semibold hover:bg-white/20 whitespace-nowrap"
          >
            <Navigation className="h-3 w-3" aria-hidden="true" />
            Recenter
          </button>
          <a
            href={`tel:${emergency.emergency}`}
            className="inline-flex min-h-[28px] items-center rounded-full bg-[#DC2626] px-2.5 text-[10px] font-bold text-white whitespace-nowrap"
          >
            Call {emergency.emergency}
          </a>
        </div>
      </div>

      <div ref={containerRef} className="h-[calc(100%-43px)] w-full" />

      {(routeLoading || routeError || routeInfo) && (
        <div className="pointer-events-auto absolute bottom-3 left-3 right-3 z-10 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E5E7EB] bg-white/95 px-3.5 py-2.5 text-xs text-[#0F172A] shadow-lg">
          {routeLoading ? (
            <div className="font-semibold text-[#0F766E]">Calculating safe street route…</div>
          ) : routeError ? (
            <div className="font-semibold text-[#DC2626]">{routeError}</div>
          ) : routeInfo ? (
            <>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 font-bold">
                  <RouteIcon className="h-3.5 w-3.5 text-[#059669]" aria-hidden="true" />
                  <span className="truncate">{routeInfo.destName}</span>
                </div>
                <div className="text-[11px] text-[#475569]">
                  {routeInfo.distance_km} km • ~{routeInfo.duration_min} min walk •{' '}
                  {routeInfo.source === 'OSRM' ? 'Street route' : 'Direct fallback'}
                </div>
              </div>
              <a
                href={googleMapsDirectionsUrl(routeInfo.lat, routeInfo.lng)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-[36px] items-center gap-1 rounded-full bg-[#1D4ED8] px-3 text-[11px] font-bold text-white hover:bg-blue-800"
              >
                Open in Google Maps
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            </>
          ) : null}
        </div>
      )}

      {!routeInfo && (
        <div className="pointer-events-none absolute bottom-3 left-3 z-10 flex items-center gap-1.5 rounded-full bg-[#1E293B]/90 px-3 py-1 text-[10px] font-medium text-white">
          <ShieldCheck className="h-3 w-3 text-[#10B981]" aria-hidden="true" />
          Tap any green shelter or blue facility pin for real street routing
        </div>
      )}
    </div>
  );
}
