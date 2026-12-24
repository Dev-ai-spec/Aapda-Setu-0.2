import { useCallback, useEffect, useState } from 'react';
import { loadLastKnownGps, saveLastKnownGps } from '../lib/emergencyUtils.ts';
import { formatRelativeAge } from '../lib/validators.ts';

export interface UserLocation {
  lat: number;
  lon: number;
  accuracy?: number;
  updatedAt: number;
  fromCache?: boolean;
}

export type LocationStatus = 'idle' | 'locating' | 'ready' | 'denied' | 'unavailable';

export function useUserLocation() {
  const [location, setLocation] = useState<UserLocation | null>(() => {
    const saved = loadLastKnownGps();
    return saved ? { ...saved, fromCache: true } : null;
  });
  const [status, setStatus] = useState<LocationStatus>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const commitFix = useCallback((pos: GeolocationPosition) => {
    const next: UserLocation = {
      lat: Number(pos.coords.latitude.toFixed(5)),
      lon: Number(pos.coords.longitude.toFixed(5)),
      accuracy: Math.round(pos.coords.accuracy),
      updatedAt: Date.now(),
      fromCache: false,
    };
    saveLastKnownGps({ lat: next.lat, lon: next.lon, accuracy: next.accuracy, updatedAt: next.updatedAt });
    setLocation(next);
    setStatus('ready');
    setErrorMsg(null);
  }, []);

  const requestLocation = useCallback(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setStatus('unavailable');
      setErrorMsg('GPS not supported on this device. Tap the map to set your spot.');
      return;
    }

    setStatus('locating');
    setErrorMsg(null);
    navigator.geolocation.getCurrentPosition(
      commitFix,
      (err) => {
        const cached = loadLastKnownGps();
        if (cached) {
          setLocation({ ...cached, fromCache: true });
          const acc = cached.accuracy ? ` ±${Math.round(cached.accuracy)}m` : '';
          setErrorMsg(`Last GPS fix ${formatRelativeAge(cached.updatedAt)}${acc}.`);
          setStatus('ready');
          return;
        }
        if (err.code === err.PERMISSION_DENIED) {
          setStatus('denied');
          setErrorMsg('Location access denied. Tap the map to pick your location.');
        } else {
          setStatus('unavailable');
          setErrorMsg('Unable to lock GPS right now. Tap the map to pick your location.');
        }
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
    );
  }, [commitFix]);

  useEffect(() => {
    requestLocation();
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) return;

    const watchId = navigator.geolocation.watchPosition(
      commitFix,
      () => {
        // Keep last good fix silently
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
    );

    return () => navigator.geolocation.clearWatch(watchId);
  }, [commitFix, requestLocation]);

  return { location, status, errorMsg, requestLocation };
}
