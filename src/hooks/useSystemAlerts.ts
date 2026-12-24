import { useCallback, useEffect, useRef, useState } from 'react';
import type { AlertRecord, DisasterRecord } from '../types.ts';
import {
  DEFAULT_AUDIO_SETTINGS,
  loadAlertAudioSettings,
  playSeverityAlertAudio,
  saveAlertAudioSettings,
  type AlertAudioSettings,
  type AlertSeverityLevel,
  type SeverityAudioProfile,
} from '../lib/alertAudio.ts';
import { idbGet, idbSet } from '../lib/storage.ts';
import { parseOfficialLiveFeed, type OfficialLiveFeedResponse } from '../lib/validators.ts';

export type NotificationPermState = 'default' | 'granted' | 'denied' | 'unsupported';

export interface LiveAlertSignal {
  id: string;
  title: string;
  body: string;
  level: AlertSeverityLevel;
  region: string;
  timestamp: string;
  read: boolean;
  sourceUrl?: string;
}

const OFFICIAL_FEED_CACHE_KEY = 'official_live_feed_v1';

async function fireSystemNotification(title: string, body: string, tag: string) {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.ready;
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, {
          body,
          tag,
          icon: '/icons/icon-192.png',
          badge: '/icons/icon-192.png',
          vibrate: [140, 60, 140],
          requireInteraction: false,
        } as NotificationOptions);
        return;
      }
    }
    new Notification(title, { body, tag, icon: '/icons/icon-192.png' });
  } catch {
    // Silently skip if browser blocks background notification
  }
}

export function useSystemAlerts(alerts: AlertRecord[], disasters: DisasterRecord[]) {
  const [permission, setPermission] = useState<NotificationPermState>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return Notification.permission as NotificationPermState;
  });

  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem('aapada_setu_alert_sound');
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });

  const [audioSettings, setAudioSettings] = useState<AlertAudioSettings>(() =>
    loadAlertAudioSettings()
  );

  const [officialFeed, setOfficialFeed] = useState<OfficialLiveFeedResponse | null>(null);
  const [signals, setSignals] = useState<LiveAlertSignal[]>([]);
  const [bannerSignal, setBannerSignal] = useState<LiveAlertSignal | null>(null);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const initializedRef = useRef(false);

  const toggleSound = useCallback(() => {
    setSoundEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('aapada_setu_alert_sound', next ? '1' : '0');
      } catch {
        // Storage unavailable
      }
      return next;
    });
  }, []);

  const updateAudioProfile = useCallback(
    (level: AlertSeverityLevel, patch: Partial<SeverityAudioProfile>) => {
      setAudioSettings((prev) => {
        const next: AlertAudioSettings = {
          ...prev,
          [level]: { ...prev[level], ...patch },
        };
        saveAlertAudioSettings(next);
        return next;
      });
    },
    []
  );

  const previewAudioProfile = useCallback(
    (level: AlertSeverityLevel) => {
      playSeverityAlertAudio(level, audioSettings[level], true);
    },
    [audioSettings]
  );

  const resetAudioSettings = useCallback(() => {
    const next: AlertAudioSettings = {
      Red: { ...DEFAULT_AUDIO_SETTINGS.Red },
      Orange: { ...DEFAULT_AUDIO_SETTINGS.Orange },
      Yellow: { ...DEFAULT_AUDIO_SETTINGS.Yellow },
      Safe: { ...DEFAULT_AUDIO_SETTINGS.Safe },
    };
    setAudioSettings(next);
    saveAlertAudioSettings(next);
  }, []);

  const emitSignal = useCallback(
    (sig: Omit<LiveAlertSignal, 'timestamp' | 'read'>, triggerSystem = true) => {
      const full: LiveAlertSignal = {
        ...sig,
        timestamp: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
        read: false,
      };
      setSignals((prev) => [full, ...prev].slice(0, 24));
      setBannerSignal(full);
      if (soundEnabled) {
        playSeverityAlertAudio(full.level, audioSettings[full.level], false);
      }
      if (triggerSystem) {
        void fireSystemNotification(`Aapada Setu • ${full.title}`, full.body, full.id);
      }
    },
    [audioSettings, soundEnabled]
  );

  // Fetch keyless official live alerts (NDMA SACHET + USGS India M3.5+) with 5s timeout + IDB cache
  useEffect(() => {
    let cancelled = false;
    const loadFeed = async () => {
      const cached = parseOfficialLiveFeed(await idbGet(OFFICIAL_FEED_CACHE_KEY));
      if (cached && !cancelled) {
        setOfficialFeed({ ...cached, mode: 'Offline Cached Snapshot', provenance: 'CACHED' });
      }
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 5000);
      try {
        const res = await fetch('/api/alerts/official-live', {
          signal: controller.signal,
          headers: cached?.etag ? { 'If-None-Match': cached.etag } : undefined,
        });
        if (res.status === 304 && cached) {
          if (!cancelled) setOfficialFeed(cached);
          return;
        }
        if (!res.ok) return;
        const parsed = parseOfficialLiveFeed(await res.json());
        if (parsed && !cancelled) {
          setOfficialFeed(parsed);
          await idbSet(OFFICIAL_FEED_CACHE_KEY, parsed);
        }
      } catch {
        // Offline or unreachable; keep cached snapshot silently
      } finally {
        window.clearTimeout(timer);
      }
    };
    void loadFeed();
    const interval = window.setInterval(() => void loadFeed(), 300_000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, []);

  // Hydrate initial alert signals cleanly without spamming notifications on first load
  useEffect(() => {
    if (alerts.length === 0 && disasters.length === 0) return;

    const activeAlerts = alerts.filter((a) => a.is_active);
    if (!initializedRef.current) {
      const seed: LiveAlertSignal[] = activeAlerts.slice(0, 6).map((a) => ({
        id: `alert-${a.alert_id}`,
        title: `${a.agency} ${a.level} Advisory`,
        body: a.message,
        level: a.level,
        region: a.state_name || 'All India',
        timestamp: new Date(a.issued_at || Date.now()).toLocaleTimeString('en-IN', {
          hour: '2-digit',
          minute: '2-digit',
        }),
        read: true,
      }));
      seed.forEach((s) => seenIdsRef.current.add(s.id));
      disasters.forEach((d) => seenIdsRef.current.add(`dis-${d.disaster_id}`));
      setSignals(seed);
      initializedRef.current = true;
      return;
    }

    for (const a of activeAlerts) {
      const id = `alert-${a.alert_id}`;
      if (!seenIdsRef.current.has(id)) {
        seenIdsRef.current.add(id);
        emitSignal({
          id,
          title: `${a.agency} ${a.level} Advisory`,
          body: a.message,
          level: a.level,
          region: a.state_name || 'All India',
        });
      }
    }

    for (const d of disasters) {
      if (d.status !== 'Active' || d.severity !== 'Critical') continue;
      const id = `dis-${d.disaster_id}`;
      if (!seenIdsRef.current.has(id)) {
        seenIdsRef.current.add(id);
        emitSignal({
          id,
          title: `Critical Alert: ${d.disaster_type}`,
          body: `${d.title} reported in ${d.district}${d.state_name ? `, ${d.state_name}` : ''}.`,
          level: 'Red',
          region: d.state_name || 'India',
        });
      }
    }
  }, [alerts, disasters, emitSignal]);

  // Auto-dismiss transient live signal banner after 6.5s
  useEffect(() => {
    if (!bannerSignal) return;
    const t = window.setTimeout(() => setBannerSignal(null), 6500);
    return () => window.clearTimeout(t);
  }, [bannerSignal]);

  const enableNotifications = useCallback(async (): Promise<NotificationPermState> => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setPermission('unsupported');
      return 'unsupported';
    }
    try {
      const result = (await Notification.requestPermission()) as NotificationPermState;
      setPermission(result);
      if (result === 'granted') {
        emitSignal(
          {
            id: `perm-${Date.now()}`,
            title: 'Live Alert Signals Enabled',
            body: 'You will now receive instant mobile and system notifications for nearby critical alerts.',
            level: 'Safe',
            region: 'All India',
          },
          true
        );
      }
      return result;
    } catch {
      return permission;
    }
  }, [emitSignal, permission]);

  const sendTestSignal = useCallback(
    (level: AlertSeverityLevel = 'Orange') => {
      const titles: Record<AlertSeverityLevel, string> = {
        Red: 'Coastal Cyclone Red Alert — Test Drill',
        Orange: 'Odisha Cyclone Watch — Test Signal',
        Yellow: 'Heavy Rain Advisory — Test Signal',
        Safe: 'All-Clear Confirmation — Test Signal',
      };
      emitSignal(
        {
          id: `test-${Date.now()}`,
          title: titles[level],
          body: 'Preparedness drill: verify your alert tone, nearest open shelter route, and SMS SOS fallback.',
          level,
          region: 'Odisha Coast',
        },
        true
      );
    },
    [emitSignal]
  );

  const markAllRead = useCallback(() => {
    setSignals((prev) => prev.map((s) => ({ ...s, read: true })));
  }, []);

  const clearBanner = useCallback(() => setBannerSignal(null), []);

  const unreadCount = signals.filter((s) => !s.read).length;

  return {
    permission,
    soundEnabled,
    audioSettings,
    officialFeed,
    signals,
    bannerSignal,
    unreadCount,
    enableNotifications,
    toggleSound,
    updateAudioProfile,
    previewAudioProfile,
    resetAudioSettings,
    sendTestSignal,
    markAllRead,
    clearBanner,
  };
}
