import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  BatteryLow,
  Bell,
  CheckCircle2,
  Cloud,
  Download,
  Globe,
  Home,
  Languages,
  MapPin,
  MessageCircleHeart,
  Moon,
  Navigation,
  Phone,
  PhoneCall,
  Plus,
  Radio,
  Settings2,
  Shield,
  ShieldAlert,
  SlidersHorizontal,
  Sun,
  Wifi,
  WifiOff,
  Wind,
  X,
} from 'lucide-react';
import type {
  AlertRecord,
  AppMode,
  AppTab,
  DisasterRecord,
  DisasterType,
  LiveFeedsPayload,
  NdrfTeamRecord,
  OverviewStats,
  ReliefCampRecord,
  ResourceRecord,
  SafeRouteResponse,
  StateRecord,
} from './types.ts';
import {
  auth,
  deleteCloudReport,
  deleteSavedLocation,
  ensureUserProfile,
  listCloudReports,
  listSavedLocations,
  saveCloudReport,
  saveLocationToCloud,
  signInWithGoogle,
  signOutUser,
  type CloudReportRecord,
  type SavedLocationCategory,
  type SavedLocationRecord,
} from './lib/firebase.ts';
import { usePWAInstall } from './hooks/usePWAInstall.ts';
import { useOnlineStatus } from './hooks/useOnlineStatus.ts';
import { useUserLocation } from './hooks/useUserLocation.ts';
import { useSystemAlerts } from './hooks/useSystemAlerts.ts';
import { useSurvivalMode } from './hooks/useSurvivalMode.ts';
import { enqueueSos, flushQueuedSos, listQueuedSos } from './lib/offlineSosQueue.ts';
import { computeSafeRouteClient } from './lib/safeRouting.ts';
import {
  broadcastSosEvent,
  generateTicketId,
  openSosBroadcastChannel,
  readSosTickets,
  writeSosTickets,
  type SosTicket,
} from './lib/sosTickets.ts';
import { useLanguage } from './context/LanguageContext.tsx';
import { LANGUAGE_OPTIONS, type LangCode } from './data/translations.ts';
import { findStateFeatureByName } from './data/indiaStatesData.ts';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import IncidentsView from './components/IncidentsView.tsx';
import ResourcesView from './components/ResourcesView.tsx';
import IncidentDrawer from './components/IncidentDrawer.tsx';
import ReportIncidentModal from './components/ReportIncidentModal.tsx';
import CloudSyncDrawer from './components/CloudSyncDrawer.tsx';
import AlertSignalsDrawer from './components/AlertSignalsDrawer.tsx';
import HelplinesDrawer from './components/HelplinesDrawer.tsx';
import LanguageSwitcher from './components/LanguageSwitcher.tsx';
import SosModal, { type SosSubmitPayload, type SosSubmitResult } from './components/SosModal.tsx';
import BackendCommandShell from './components/BackendCommandShell.tsx';
import type { IncidentLocationPrefill } from './components/GoogleMapView.tsx';
import { useLivePlatformStream } from './hooks/useLivePlatformStream.ts';
import LiveSheltersList from './components/LiveSheltersList.tsx';
import GoogleAuthPanel from './components/GoogleAuthPanel.tsx';

const MapWorkspace = lazy(() => import('./components/MapWorkspace.tsx'));
const IndiaStates3DMap = lazy(() => import('./components/IndiaStates3DMap.tsx'));
const LiveStreetMap25D = lazy(() => import('./components/LiveStreetMap25D.tsx'));
const GoogleMapView = lazy(() => import('./components/GoogleMapView.tsx'));
const SvgStudioView = lazy(() => import('./components/SvgStudioView.tsx'));
const PythonSqlView = lazy(() => import('./components/PythonSqlView.tsx'));
const SheltersDrawer = lazy(() => import('./components/SheltersDrawer.tsx'));
const InstallModal = lazy(() => import('./components/InstallModal.tsx'));
const HelpBotModal = lazy(() => import('./components/HelpBotModal.tsx'));

const HELPLINES = [
  { number: '112', label: 'National Emergency', note: 'Single pan-India number for rescue & urgent help', badge: '24/7 FREE' },
  { number: '1070', label: 'State Disaster Relief', note: 'State emergency operations & flood alerts', badge: 'NDMA' },
  { number: '1077', label: 'District Control Room', note: 'Local shelters, boats, food & evacuation updates', badge: 'LOCAL' },
  { number: '108', label: 'Medical & Ambulance', note: 'Free emergency ambulance and trauma care', badge: 'MEDICAL' },
  { number: '101', label: 'Fire & Rescue', note: 'Fire hazards, collapsed structures & trapped rescue', badge: 'RESCUE' },
  { number: '100', label: 'Police Assistance', note: 'Law enforcement and missing person support', badge: 'SAFETY' },
  { number: '1098', label: 'Childline India', note: 'Emergency shelter and protection for children', badge: 'CARE' },
] as const;

const HOW_IT_WORKS_STEPS = [
  {
    step: '01',
    title: 'Pick or Tap Your State',
    description:
      'Explore all 28 states and 8 union territories on the live map to check active alerts, open shelters, and local helplines.',
    icon: MapPin,
    accent: 'emerald' as const,
  },
  {
    step: '02',
    title: 'Send a One-Tap SOS',
    description:
      'Share your GPS pin, emergency type, and people count in seconds. No login needed — saves offline automatically if signal drops.',
    icon: Radio,
    accent: 'amber' as const,
  },
  {
    step: '03',
    title: 'Reach Safety in Your Language',
    description:
      'Follow the closest open relief camp route and talk or type with the offline Help Bot across 13 Indian languages.',
    icon: MessageCircleHeart,
    accent: 'blue' as const,
  },
];

const CIVIC_EASE = [0.22, 1, 0.36, 1] as const;
const CIVIC_SPRING = { type: 'spring' as const, stiffness: 260, damping: 28 };

export default function App() {
  const [commandOpen, setCommandOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<AppTab>('home');
  const [appMode, setAppMode] = useState<AppMode>('command');
  const [lowBattery2D, setLowBattery2D] = useState(false);
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [alertsDrawerOpen, setAlertsDrawerOpen] = useState(false);
  const [floodLevel, setFloodLevel] = useState(0);
  const [quotaExceeded, setQuotaExceeded] = useState(false);
  const [activeSection, setActiveSection] = useState<'home' | 'how-it-works' | 'shelters'>('home');
  const [focusRegionCode, setFocusRegionCode] = useState<string | null>(null);
  const [advisoryIdx, setAdvisoryIdx] = useState(0);

  const [oledMode, setOledMode] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('aapada_setu_theme') === 'oled';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    document.documentElement.classList.toggle('theme-oled', oledMode);
    let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'theme-color';
      document.head.appendChild(meta);
    }
    meta.content = oledMode ? '#000000' : '#F4F6F8';
    try {
      window.localStorage.setItem('aapada_setu_theme', oledMode ? 'oled' : 'light');
    } catch {
      // Ignore storage errors
    }
  }, [oledMode]);

  const [sosModalOpen, setSosModalOpen] = useState(false);
  const [sosPrefillNote, setSosPrefillNote] = useState('');
  const [sosPrefillStateName, setSosPrefillStateName] = useState('');
  const [installModalOpen, setInstallModalOpen] = useState(false);
  const [botModalOpen, setBotModalOpen] = useState(false);
  const [botInitialTab, setBotInitialTab] = useState<'chat' | 'translator'>('chat');
  const [botAutoVoice, setBotAutoVoice] = useState(false);
  const [sheltersDrawerOpen, setSheltersDrawerOpen] = useState(false);
  const [sheltersOpenOnly, setSheltersOpenOnly] = useState(false);
  const [helplinesDrawerOpen, setHelplinesDrawerOpen] = useState(false);
  const [simulatedOffline, setSimulatedOffline] = useState(false);
  const [triggerHazardDemo, setTriggerHazardDemo] = useState<'OD' | 'EQ' | null>(null);
  const [queuedSosCount, setQueuedSosCount] = useState<number>(() => listQueuedSos().length);
  const [sosTickets, setSosTickets] = useState<SosTicket[]>(() => readSosTickets());
  const [politeAnnouncement, setPoliteAnnouncement] = useState('');
  const [assertiveAnnouncement, setAssertiveAnnouncement] = useState('');
  const howItWorksHeadingRef = useRef<HTMLHeadingElement | null>(null);

  const announce = useCallback((msg: string, assertive = false) => {
    if (assertive) {
      setAssertiveAnnouncement('');
      window.requestAnimationFrame(() => setAssertiveAnnouncement(msg));
    } else {
      setPoliteAnnouncement('');
      window.requestAnimationFrame(() => setPoliteAnnouncement(msg));
    }
  }, []);

  const {
    language: langCode,
    setLanguage,
    localePack: locale,
    dir,
    t,
  } = useLanguage();
  const setLangCode = useCallback(
    (code: string) => setLanguage(code as LangCode),
    [setLanguage]
  );

  const isOnline = useOnlineStatus();
  const effectiveOnline = isOnline && !simulatedOffline;
  const { location: userLocation, errorMsg: locationError, requestLocation } = useUserLocation();
  const { canPromptInstall, isInstalled, isIOS, install: triggerPwaInstall } = usePWAInstall();

  const [liveFeeds, setLiveFeeds] = useState<LiveFeedsPayload | null>(null);
  const [feedsRefreshing, setFeedsRefreshing] = useState(false);
  const [sosPin, setSosPin] = useState<{ lat: number; lon: number } | null>(null);
  const [safeRoute, setSafeRoute] = useState<SafeRouteResponse | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [targetCampId, setTargetCampId] = useState<number | null>(null);
  const [sosDispatching, setSosDispatching] = useState(false);

  const [overview, setOverview] = useState<OverviewStats | null>(null);
  const [states, setStates] = useState<StateRecord[]>([]);
  const [disasters, setDisasters] = useState<DisasterRecord[]>([]);
  const [camps, setCamps] = useState<ReliefCampRecord[]>([]);
  const [teams, setTeams] = useState<NdrfTeamRecord[]>([]);
  const [resources, setResources] = useState<ResourceRecord[]>([]);
  const [alerts, setAlerts] = useState<AlertRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedDisasterId, setSelectedDisasterId] = useState<number | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingDisaster, setEditingDisaster] = useState<DisasterRecord | null>(null);
  const [locationPrefill, setLocationPrefill] = useState<IncidentLocationPrefill | null>(null);

  const [toast, setToast] = useState<{ msg: string; kind: 'ok' | 'err' } | null>(null);

  // Live mobile/system alert notifications & battery/network survival mode
  const sysAlerts = useSystemAlerts(alerts, disasters);
  const survival = useSurvivalMode();
  const [survivalBannerDismissed, setSurvivalBannerDismissed] = useState(false);

  // Real-time SQL SSE stream, live shelters, OSM facilities, and optional worldwide Google Auth
  const platform = useLivePlatformStream(userLocation?.lat ?? null, userLocation?.lon ?? null);
  const [heroMapMode, setHeroMapMode] = useState<'india25d' | 'street' | 'google'>('india25d');
  const [streetTarget, setStreetTarget] = useState<{ lat: number; lng: number; name: string } | null>(null);
  const [googleAuthOpen, setGoogleAuthOpen] = useState(false);

  // Firebase Auth & Firestore cloud sync state
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [cloudDrawerOpen, setCloudDrawerOpen] = useState(false);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [savedLocations, setSavedLocations] = useState<SavedLocationRecord[]>([]);
  const [cloudReports, setCloudReports] = useState<CloudReportRecord[]>([]);

  const showToast = useCallback((msg: string, kind: 'ok' | 'err' = 'ok') => {
    setToast({ msg, kind });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    const handler = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handler);
    return () => window.removeEventListener('gmp-quota-exceeded', handler);
  }, []);

  // Global Escape closes the topmost open modal/drawer
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (installModalOpen) {
        setInstallModalOpen(false);
      } else if (botModalOpen) {
        setBotModalOpen(false);
      } else if (sosModalOpen) {
        setSosModalOpen(false);
      } else if (sheltersDrawerOpen) {
        setSheltersDrawerOpen(false);
      } else if (helplinesDrawerOpen) {
        setHelplinesDrawerOpen(false);
      } else if (alertsDrawerOpen) {
        setAlertsDrawerOpen(false);
      } else if (modeMenuOpen) {
        setModeMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    installModalOpen,
    botModalOpen,
    sosModalOpen,
    sheltersDrawerOpen,
    helplinesDrawerOpen,
    alertsDrawerOpen,
    modeMenuOpen,
  ]);

  // Real-time cross-tab BroadcastChannel sync for SOS tickets
  useEffect(() => {
    const ch = openSosBroadcastChannel((ev) => {
      if (ev.type === 'sync') {
        setSosTickets(readSosTickets());
      } else if (ev.type === 'upsert' && ev.ticket) {
        const incoming = ev.ticket;
        setSosTickets((prev) => {
          const exists = prev.some((t) => t.id === incoming.id);
          const next = exists
            ? prev.map((t) => (t.id === incoming.id ? incoming : t))
            : [incoming, ...prev];
          writeSosTickets(next);
          return next;
        });
      } else if (ev.type === 'delete' && ev.id) {
        setSosTickets((prev) => {
          const next = prev.filter((t) => t.id !== ev.id);
          writeSosTickets(next);
          return next;
        });
      }
    });
    return () => ch?.close();
  }, []);

  const refreshData = useCallback(async () => {
    try {
      setLoadError(null);
      const [ovRes, stRes, diRes, caRes, tmRes, rsRes, alRes] = await Promise.all([
        fetch('/api/overview'),
        fetch('/api/states'),
        fetch('/api/disasters'),
        fetch('/api/camps'),
        fetch('/api/ndrf-teams'),
        fetch('/api/resources'),
        fetch('/api/alerts'),
      ]);
      if (!diRes.ok) throw new Error('Unable to load disaster database.');
      const [ov, st, di, ca, tm, rs, al] = await Promise.all([
        ovRes.json(),
        stRes.json(),
        diRes.json(),
        caRes.json(),
        tmRes.json(),
        rsRes.json(),
        alRes.json(),
      ]);
      setOverview(ov as OverviewStats);
      setStates((st.states ?? st) as StateRecord[]);
      setDisasters((di.disasters ?? di) as DisasterRecord[]);
      setCamps((ca.camps ?? ca) as ReliefCampRecord[]);
      setTeams((tm.teams ?? tm) as NdrfTeamRecord[]);
      setResources((rs.resources ?? rs) as ResourceRecord[]);
      setAlerts((al.alerts ?? al) as AlertRecord[]);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to connect to database.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshData();
  }, [refreshData]);

  const loadLiveFeeds = useCallback(
    async (force = false) => {
      setFeedsRefreshing(true);
      try {
        const res = await fetch(force ? '/api/live-feeds/refresh' : '/api/live-feeds', {
          method: force ? 'POST' : 'GET',
        });
        if (!res.ok) return;
        const data = (await res.json()) as LiveFeedsPayload;
        setLiveFeeds(data);
        if (force) {
          if (data.ingested_earthquakes > 0) {
            void refreshData();
            showToast(
              `${data.mode === 'LIVE' ? 'Live' : 'Cached'} feed updated · ${data.ingested_earthquakes} new earthquake(s) added.`
            );
          } else {
            showToast(
              data.mode === 'LIVE'
                ? 'Live weather & seismic alerts refreshed.'
                : 'Offline snapshot active — using cached alerts.'
            );
          }
        }
      } catch {
        // Never surface unhandled network failure
      } finally {
        setFeedsRefreshing(false);
      }
    },
    [refreshData, showToast]
  );

  useEffect(() => {
    void loadLiveFeeds(false);
  }, [loadLiveFeeds]);

  // Rotating Live Alert Advisories (every 5 seconds, paused in Low-Battery 2D mode)
  const advisories = useMemo(() => {
    const items: Array<{ label: string; color: string; code: string | null }> = [
      { label: t('adv.odisha'), color: '#EA580C', code: 'OD' },
      { label: t('adv.assam'), color: '#0EA5E9', code: 'AS' },
      { label: t('adv.kerala'), color: '#F59E0B', code: 'KL' },
    ];
    for (const d of disasters) {
      if (d.status === 'Active' && d.severity === 'Critical' && d.state_name) {
        const feat = findStateFeatureByName(d.state_name);
        const label = `${d.state_name} ${d.disaster_type} ${t('map.statusAlert')}`;
        if (!items.some((x) => x.label === label)) {
          items.push({ label, color: '#DC2626', code: feat?.code ?? null });
        }
      }
    }
    return items.slice(0, 5);
  }, [disasters, t]);

  useEffect(() => {
    if (lowBattery2D || advisories.length <= 1) return;
    const id = window.setInterval(() => {
      setAdvisoryIdx((i) => (i + 1) % advisories.length);
    }, 5000);
    return () => window.clearInterval(id);
  }, [lowBattery2D, advisories.length]);

  const currentAdvisory = advisories[advisoryIdx % advisories.length] ?? advisories[0];

  const computeSafeRoute = useCallback(
    async (lat: number, lon: number, level: number, campId?: number | null) => {
      setRouteLoading(true);
      setRouteError(null);

      const runOfflineFallback = () => {
        const fallback = computeSafeRouteClient({
          originLat: lat,
          originLon: lon,
          floodLevelM: level,
          camps,
          hazards: disasters,
          targetCampId: campId ?? null,
        });
        if (fallback) {
          setSafeRoute(fallback);
          return true;
        }
        return false;
      };

      if (simulatedOffline || !isOnline) {
        const ok = runOfflineFallback();
        if (!ok) {
          setSafeRoute(null);
          setRouteError('No open relief camp available offline for this flood level.');
        }
        setRouteLoading(false);
        return;
      }

      try {
        const res = await fetch('/api/routing/safest-route', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            lat,
            lon,
            flood_level_m: level,
            target_camp_id: campId ?? undefined,
          }),
        });
        const body = await res.json();
        if (!res.ok) throw new Error(body.error || 'Could not compute route.');
        setSafeRoute(body as SafeRouteResponse);
      } catch (err) {
        // Seamless client-side A* fallback if the API route is unreachable
        const ok = runOfflineFallback();
        if (!ok) {
          setSafeRoute(null);
          setRouteError(err instanceof Error ? err.message : 'Route calculation failed.');
        }
      } finally {
        setRouteLoading(false);
      }
    },
    [camps, disasters, simulatedOffline, isOnline]
  );

  const handleDropSosPin = useCallback(
    (lat: number, lon: number, campId?: number | null) => {
      setSosPin({ lat, lon });
      const resolvedCampId = campId !== undefined ? campId : targetCampId;
      if (campId !== undefined) setTargetCampId(campId);
      void computeSafeRoute(lat, lon, floodLevel, resolvedCampId);
    },
    [computeSafeRoute, floodLevel, targetCampId]
  );

  const handleRouteToCamp = useCallback(
    (camp: ReliefCampRecord) => {
      const origin = userLocation
        ? { lat: userLocation.lat, lon: userLocation.lon }
        : { lat: 20.2961, lon: 85.8245 };
      handleDropSosPin(origin.lat, origin.lon, camp.camp_id);
    },
    [userLocation, handleDropSosPin]
  );

  const handleClearRoute = useCallback(() => {
    setSosPin(null);
    setSafeRoute(null);
    setTargetCampId(null);
    setRouteError(null);
  }, []);

  useEffect(() => {
    if (!sosPin) return;
    const t = window.setTimeout(() => {
      void computeSafeRoute(sosPin.lat, sosPin.lon, floodLevel, targetCampId);
    }, 180);
    return () => window.clearTimeout(t);
  }, [floodLevel, sosPin, targetCampId, computeSafeRoute]);

  useEffect(() => {
    if (!effectiveOnline) return;
    const current = listQueuedSos();
    if (current.length > 0) {
      void flushQueuedSos().then(({ sent, remaining }) => {
        setQueuedSosCount(remaining);
        if (sent > 0) {
          showToast(`Synced ${sent} queued offline SOS alert(s).`);
          announce(`Synced ${sent} queued offline SOS alert(s).`);
          void refreshData();
        }
      });
    }
    setSosTickets((prev) => {
      const hasPending = prev.some((t) => t.status === 'offline-pending');
      if (!hasPending) return prev;
      const next = prev.map((t) =>
        t.status === 'offline-pending' ? { ...t, status: 'synced' as const } : t
      );
      writeSosTickets(next);
      broadcastSosEvent({ type: 'sync' });
      return next;
    });
  }, [effectiveOnline, showToast, announce, refreshData]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('sos') === '1') {
      setSosModalOpen(true);
    } else if (params.get('shelter') === '1' && userLocation) {
      handleDropSosPin(userLocation.lat, userLocation.lon);
    }
  }, [userLocation, handleDropSosPin]);

  const scrollToId = useCallback((id: 'home' | 'how-it-works' | 'shelters' | 'helplines') => {
    setCommandOpen(false);
    setSheltersDrawerOpen(false);
    setHelplinesDrawerOpen(false);
    if (id !== 'helplines') setActiveSection(id);
    if (id === 'home') {
      setFocusRegionCode(null);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    window.setTimeout(() => {
      document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      if (id === 'how-it-works') {
        howItWorksHeadingRef.current?.focus({ preventScroll: true });
      }
    }, 20);
  }, []);

  const openSosModal = useCallback((prefillNote = '', prefillStateName = '') => {
    setSosPrefillNote(prefillNote);
    setSosPrefillStateName(prefillStateName);
    setSosModalOpen(true);
  }, []);

  const openHelpBot = useCallback((tab: 'chat' | 'translator' = 'chat', autoVoice = false) => {
    setBotInitialTab(tab);
    setBotAutoVoice(autoVoice);
    setBotModalOpen(true);
  }, []);

  const openSheltersDrawer = useCallback((openOnly = false) => {
    setSheltersOpenOnly(openOnly);
    setSheltersDrawerOpen(true);
    setActiveSection('shelters');
  }, []);

  const handleMarkTicketSafe = useCallback(
    (id: string) => {
      setSosTickets((prev) => {
        const next = prev.map((t) => (t.id === id ? { ...t, status: 'safe' as const } : t));
        writeSosTickets(next);
        const updated = next.find((t) => t.id === id);
        if (updated) broadcastSosEvent({ type: 'upsert', ticket: updated });
        return next;
      });
      showToast(`Ticket ${id} marked safe.`);
      announce(`Ticket ${id} marked as safe.`);
    },
    [showToast, announce]
  );

  const handleDeleteTicket = useCallback(
    (id: string) => {
      setSosTickets((prev) => {
        const next = prev.filter((t) => t.id !== id);
        writeSosTickets(next);
        return next;
      });
      broadcastSosEvent({ type: 'delete', id });
      showToast(`Removed ticket ${id}.`);
      announce(`Removed ticket ${id}.`);
    },
    [showToast, announce]
  );

  const handlePublicSosSubmit = useCallback(
    async (payload: SosSubmitPayload): Promise<SosSubmitResult> => {
      let stateId = states[0]?.state_id ?? 1;
      let bestDist = Infinity;
      for (const s of states) {
        const d = Math.hypot(s.lat - payload.lat, s.lon - payload.lon);
        if (d < bestDist) {
          bestDist = d;
          stateId = s.state_id;
        }
      }

      const mappedType: DisasterType =
        payload.emergencyType === 'Landslide' ? 'Landslide' : 'Flood';

      const body = {
        title: `SOS: ${payload.emergencyType} (${payload.peopleLabel})`,
        disaster_type: mappedType,
        severity: 'Critical' as const,
        status: 'Active' as const,
        state_id: stateId,
        district: payload.stateName || safeRoute?.assigned_camp?.state_name || 'Live GPS Sector',
        lat: payload.lat,
        lon: payload.lon,
        affected_count: payload.peopleCount,
        casualties: 0,
        summary: `Public SOS (${payload.emergencyType}) for ${payload.peopleLabel} person(s) at ${payload.lat.toFixed(4)}°N, ${payload.lon.toFixed(4)}°E.${payload.note ? ` Note: ${payload.note}` : ''}`,
      };

      setSosPin({ lat: payload.lat, lon: payload.lon });
      void computeSafeRoute(payload.lat, payload.lon, floodLevel);

      const persistTicket = (id: string, status: 'synced' | 'offline-pending') => {
        const ticket: SosTicket = {
          id,
          emergencyType: payload.emergencyType,
          peopleLabel: payload.peopleLabel,
          peopleCount: payload.peopleCount,
          note: payload.note,
          stateName: payload.stateName || safeRoute?.assigned_camp?.state_name,
          lat: payload.lat,
          lon: payload.lon,
          status,
          createdAt: new Date().toISOString(),
        };
        setSosTickets((prev) => {
          const next = [ticket, ...prev].slice(0, 30);
          writeSosTickets(next);
          return next;
        });
        broadcastSosEvent({ type: 'upsert', ticket });
      };

      if (!effectiveOnline) {
        const queued = enqueueSos(body);
        const ticketId = generateTicketId();
        persistTicket(ticketId, 'offline-pending');
        setQueuedSosCount(listQueuedSos().length);
        showToast(`Saved Offline (${ticketId}) — Will Auto-Send When Signal Returns`);
        announce(`SOS ${ticketId} saved offline and will send when connected.`, true);
        return {
          id: ticketId || queued.queueId,
          offline: true,
          shelterName: safeRoute?.assigned_camp?.name,
        };
      }

      try {
        const [sosRes, disRes] = await Promise.allSettled([
          fetch('/api/sos', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              hazard_type: payload.emergencyType,
              people_count: payload.peopleCount,
              lat: payload.lat,
              lng: payload.lon,
              accuracy_m: userLocation?.accuracy ?? null,
              note_original: payload.note || '',
              note_english: payload.note || '',
            }),
          }),
          fetch('/api/disasters', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          }),
        ]);

        let confirmId = '';
        if (sosRes.status === 'fulfilled' && sosRes.value.ok) {
          const sosJson = (await sosRes.value.json()) as { ticket?: { ticket_code?: string } };
          if (sosJson.ticket?.ticket_code) confirmId = sosJson.ticket.ticket_code;
        }
        if (!confirmId && disRes.status === 'fulfilled' && disRes.value.ok) {
          const created = (await disRes.value.json()) as { disaster_id?: number };
          confirmId = `AS-${created.disaster_id ?? Math.floor(1000 + Math.random() * 9000)}`;
        }
        if (!confirmId) throw new Error('Server unreachable');

        persistTicket(confirmId, 'synced');
        showToast(`SOS ${confirmId} logged live & pushed to responder queue.`);
        announce(`SOS ${confirmId} sent successfully.`, true);
        void refreshData();
        return { id: confirmId, offline: false, shelterName: safeRoute?.assigned_camp?.name };
      } catch {
        const queued = enqueueSos(body);
        const ticketId = generateTicketId();
        persistTicket(ticketId, 'offline-pending');
        setQueuedSosCount(listQueuedSos().length);
        showToast(`Saved Offline (${ticketId}) — Will Auto-Send When Signal Returns`);
        announce(`SOS ${ticketId} saved offline and will send when connected.`, true);
        return {
          id: ticketId || queued.queueId,
          offline: true,
          shelterName: safeRoute?.assigned_camp?.name,
        };
      }
    },
    [states, safeRoute, floodLevel, effectiveOnline, computeSafeRoute, showToast, announce, refreshData]
  );

  const handleFindNearestShelter = useCallback(() => {
    setCommandOpen(false);
    scrollToId('home');
    if (userLocation) {
      handleDropSosPin(userLocation.lat, userLocation.lon, null);
      showToast('Showing nearest open relief shelter on the map.');
    } else {
      requestLocation();
      // Compute default route from Odisha center if GPS not yet granted so overlay feels immediate
      handleDropSosPin(20.3, 85.8, null);
      showToast('Showing sample evacuation route — allow GPS or tap any state to route from your location.');
    }
  }, [userLocation, handleDropSosPin, requestLocation, showToast, scrollToId]);

  const handleDispatchSos = useCallback(async () => {
    if (!sosPin || !safeRoute) return;
    setSosDispatching(true);
    try {
      let stateId = states[0]?.state_id ?? 1;
      let bestDist = Infinity;
      for (const s of states) {
        const d = Math.hypot(s.lat - sosPin.lat, s.lon - sosPin.lon);
        if (d < bestDist) {
          bestDist = d;
          stateId = s.state_id;
        }
      }
      const res = await fetch('/api/disasters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: `Citizen SOS Alert (${sosPin.lat.toFixed(2)}°N, ${sosPin.lon.toFixed(2)}°E)`,
          disaster_type: floodLevel > 1 ? 'Flood' : 'Landslide',
          severity: 'Critical',
          status: 'Active',
          state_id: stateId,
          district: safeRoute.assigned_camp.state_name || 'Field Sector',
          lat: sosPin.lat,
          lon: sosPin.lon,
          affected_count: 1,
          casualties: 0,
          summary: `Citizen SOS dispatched from ${sosPin.lat.toFixed(3)}°N, ${sosPin.lon.toFixed(3)}°E. Nearest safe camp: ${safeRoute.assigned_camp.name} (${safeRoute.distance_km} km, ~${safeRoute.estimated_eta_min} min ETA).`,
        }),
      });
      if (!res.ok) {
        const b = await res.json().catch(() => ({}));
        throw new Error(b.error || 'Could not dispatch SOS alert.');
      }
      showToast(`SOS Alert logged! Route to ${safeRoute.assigned_camp.name} active.`);
      void refreshData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'SOS dispatch failed.', 'err');
    } finally {
      setSosDispatching(false);
    }
  }, [sosPin, safeRoute, states, floodLevel, showToast, refreshData]);

  // Firebase Auth readiness gate
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        void ensureUserProfile(nextUser).catch(() => {});
      }
    });
    return unsub;
  }, []);

  const refreshCloudData = useCallback(
    async (uid: string) => {
      try {
        const [locs, rpts] = await Promise.all([listSavedLocations(uid), listCloudReports(uid)]);
        setSavedLocations(locs);
        setCloudReports(rpts);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Cloud sync load failed.', 'err');
      }
    },
    [showToast]
  );

  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      setSavedLocations([]);
      setCloudReports([]);
      return;
    }
    void refreshCloudData(user.uid);
  }, [authReady, user, refreshCloudData]);

  const handleSignIn = async () => {
    setCloudBusy(true);
    try {
      const signedIn = await signInWithGoogle();
      showToast(`Signed in as ${signedIn.displayName || signedIn.email}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Sign-in cancelled.', 'err');
    } finally {
      setCloudBusy(false);
    }
  };

  const handleSignOut = async () => {
    await signOutUser();
    showToast('Signed out of cloud sync.');
  };

  const handleSaveRealLocation = async (loc: {
    placeId: string;
    label: string;
    category: SavedLocationCategory;
    notes: string;
  }) => {
    if (!user) {
      setCloudDrawerOpen(true);
      showToast('Sign in with Google to save places to your cloud workspace.');
      return;
    }
    setCloudBusy(true);
    try {
      const saved = await saveLocationToCloud(user.uid, loc);
      setSavedLocations((prev) => [saved, ...prev]);
      showToast(`Saved "${saved.label}" to cloud.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save place.', 'err');
    } finally {
      setCloudBusy(false);
    }
  };

  const handleDeleteSavedLocation = async (id: string) => {
    try {
      await deleteSavedLocation(id);
      setSavedLocations((prev) => prev.filter((l) => l.id !== id));
      showToast('Removed saved place.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Delete failed.', 'err');
    }
  };

  const handleDeleteCloudReport = async (id: string) => {
    try {
      await deleteCloudReport(id);
      setCloudReports((prev) => prev.filter((r) => r.id !== id));
      showToast('Deleted cloud report.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Delete failed.', 'err');
    }
  };

  const handleSyncActiveIncidents = async () => {
    if (!user) return;
    setCloudBusy(true);
    try {
      const activeList = disasters.filter((d) => d.status === 'Active').slice(0, 5);
      const existingTitles = new Set(cloudReports.map((r) => r.title));
      const toCreate = activeList.filter((d) => !existingTitles.has(d.title));
      if (toCreate.length === 0) {
        showToast('All top active incidents are already backed up.');
        return;
      }
      const created = await Promise.all(
        toCreate.map((d) =>
          saveCloudReport(user.uid, {
            title: d.title,
            disasterType: d.disaster_type,
            severity: d.severity,
            status: d.status,
            district: d.district,
            stateName: d.state_name || 'India',
            lat: d.lat,
            lon: d.lon,
            affectedCount: d.affected_count,
            summary: d.summary || '',
          })
        )
      );
      setCloudReports((prev) => [...created, ...prev]);
      showToast(`Backed up ${created.length} active incident(s) to cloud.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Cloud backup failed.', 'err');
    } finally {
      setCloudBusy(false);
    }
  };

  const handleMutated = (msg: string) => {
    showToast(msg);
    void refreshData();
  };

  const openNewIncidentModal = (prefill?: IncidentLocationPrefill) => {
    setEditingDisaster(null);
    setLocationPrefill(prefill ?? null);
    setModalOpen(true);
  };

  const openShelters = useMemo(
    () =>
      [...camps]
        .filter((c) => c.capacity > 0)
        .sort((a, b) => b.capacity - b.current_occupancy - (a.capacity - a.current_occupancy))
        .slice(0, 6),
    [camps]
  );

  const pageBg = oledMode ? 'bg-[#000000] text-[#F5F5F7]' : 'bg-[#F4F6F8] text-[#0F172A]';
  const cardCls = oledMode
    ? 'border-[#1E1E22] bg-[#0B0B0D] text-[#F5F5F7]'
    : 'border-[#E5E7EB] bg-white text-[#0F172A] civic-shadow';
  const mutedText = oledMode ? 'text-[#8E8E93]' : 'text-[#475569]';
  const emeraldText = oledMode ? 'text-[#10B981]' : 'text-[#0F766E]';

  // ==================== ADMIN / COMMAND VIEW ====================
  if (commandOpen) {
    return (
      <MotionConfig reducedMotion="user">
        <ErrorBoundary>
          <BackendCommandShell
            activeTab={activeTab}
            onSelectTab={setActiveTab}
            appMode={appMode}
            onChangeMode={setAppMode}
            lowBattery2D={lowBattery2D}
            onToggle2D={() => setLowBattery2D((v) => !v)}
            disasters={disasters}
            camps={camps}
            overview={overview}
            activeAlertCount={alerts.filter((a) => a.is_active === 1).length}
            user={user}
            quotaExceeded={quotaExceeded}
            loadError={loadError}
            onBackToPublic={() => setCommandOpen(false)}
            onOpenNewIncident={() => openNewIncidentModal()}
            onOpenCloudSync={() => setCloudDrawerOpen(true)}
            onOpenAlerts={() => setAlertsDrawerOpen(true)}
            onSelectDisaster={(id) => setSelectedDisasterId(id)}
            onNotify={(msg) => showToast(msg)}
          >
            {loading && disasters.length === 0 ? (
              <div className="flex h-full items-center justify-center bg-[#0B0B0E] text-sm text-[#8E8E9B]">
                Loading live disaster database…
              </div>
            ) : activeTab === 'map' ? (
              <ErrorBoundary compact fallbackTitle="3D Map Unavailable" fallbackActionLabel="Use 2D Map" onFallbackAction={() => setLowBattery2D(true)}>
                <Suspense fallback={<div className="flex h-full items-center justify-center bg-[#0B0B0E] text-xs text-[#8E8E9B]">Loading map workspace…</div>}>
                  <MapWorkspace
                    disasters={disasters}
                    camps={camps}
                    teams={teams}
                    states={states}
                    overview={overview}
                    selectedDisasterId={selectedDisasterId}
                    onSelectDisaster={setSelectedDisasterId}
                    onLogIncidentAtLocation={(prefill) => openNewIncidentModal(prefill)}
                    onSaveRealLocation={handleSaveRealLocation}
                    isSignedIn={Boolean(user)}
                    appMode={appMode}
                    publicView={false}
                    oledMode={true}
                    lowBattery2D={lowBattery2D}
                    onToggle2D={() => setLowBattery2D((v) => !v)}
                    locale={locale}
                    userLocation={userLocation}
                    onRequestLocation={requestLocation}
                    onSendSosAtCoords={(lat, lon) => {
                      setSosPin({ lat, lon });
                      void computeSafeRoute(lat, lon, floodLevel);
                      setSosModalOpen(true);
                    }}
                    floodLevel={floodLevel}
                    onFloodLevelChange={setFloodLevel}
                    liveFeeds={liveFeeds}
                    feedsRefreshing={feedsRefreshing}
                    onRefreshFeeds={() => void loadLiveFeeds(true)}
                    sosPin={sosPin}
                    safeRoute={safeRoute}
                    routeLoading={routeLoading}
                    routeError={routeError}
                    targetCampId={targetCampId}
                    onSelectTargetCamp={setTargetCampId}
                    onClearRoute={handleClearRoute}
                    onDropSosPin={handleDropSosPin}
                    onDispatchSos={() => void handleDispatchSos()}
                    sosDispatching={sosDispatching}
                  />
                </Suspense>
              </ErrorBoundary>
            ) : activeTab === 'incidents' ? (
              <div className="h-full overflow-y-auto bg-[#0B0B0E]">
                <IncidentsView
                  disasters={disasters}
                  alerts={alerts}
                  states={states}
                  overview={overview}
                  onInspect={setSelectedDisasterId}
                  onEdit={(d) => {
                    setEditingDisaster(d);
                    setLocationPrefill(null);
                    setModalOpen(true);
                  }}
                  onCreate={() => openNewIncidentModal()}
                  onMutated={handleMutated}
                />
              </div>
            ) : activeTab === 'resources' ? (
              <div className="h-full overflow-y-auto bg-[#0B0B0E]">
                <ResourcesView
                  camps={camps}
                  teams={teams}
                  resources={resources}
                  disasters={disasters}
                  onMutated={handleMutated}
                />
              </div>
            ) : activeTab === 'svg' ? (
              <Suspense fallback={<div className="flex h-full items-center justify-center bg-[#0B0B0E] text-xs text-[#8E8E9B]">Loading SVG Studio…</div>}>
                <SvgStudioView />
              </Suspense>
            ) : (
              <Suspense fallback={<div className="flex h-full items-center justify-center bg-[#0B0B0E] text-xs text-[#8E8E9B]">Loading SQL Console…</div>}>
                <PythonSqlView />
              </Suspense>
            )}
          </BackendCommandShell>

          <IncidentDrawer
            disasterId={selectedDisasterId}
            teams={teams}
            onClose={() => setSelectedDisasterId(null)}
            onMutated={handleMutated}
          />
          <ReportIncidentModal
            open={modalOpen}
            states={states}
            editing={editingDisaster}
            prefill={locationPrefill}
            onClose={() => {
              setModalOpen(false);
              setEditingDisaster(null);
              setLocationPrefill(null);
            }}
            onSaved={handleMutated}
          />
          <CloudSyncDrawer
            open={cloudDrawerOpen}
            user={user}
            savedLocations={savedLocations}
            cloudReports={cloudReports}
            busy={cloudBusy}
            onClose={() => setCloudDrawerOpen(false)}
            onSignIn={() => void handleSignIn()}
            onSignOut={() => void handleSignOut()}
            onDeleteLocation={(id) => void handleDeleteSavedLocation(id)}
            onDeleteReport={(id) => void handleDeleteCloudReport(id)}
            onSyncLatestIncidents={() => void handleSyncActiveIncidents()}
          />
          <AlertSignalsDrawer
            open={alertsDrawerOpen}
            onClose={() => setAlertsDrawerOpen(false)}
            oledMode={true}
            permission={sysAlerts.permission}
            soundEnabled={sysAlerts.soundEnabled}
            audioSettings={sysAlerts.audioSettings}
            ambientSettings={sysAlerts.ambientSettings}
            ambientPreviewActive={sysAlerts.ambientPreviewActive}
            officialFeed={sysAlerts.officialFeed}
            signals={sysAlerts.signals}
            onEnableNotifications={() => void sysAlerts.enableNotifications()}
            onToggleSound={sysAlerts.toggleSound}
            onUpdateAudioProfile={sysAlerts.updateAudioProfile}
            onPreviewAudio={sysAlerts.previewAudioProfile}
            onResetAudio={sysAlerts.resetAudioSettings}
            onUpdateAmbientSettings={sysAlerts.updateAmbientSettings}
            onPreviewAmbient={sysAlerts.previewAmbientCue}
            onStopAmbientPreview={sysAlerts.stopAmbientPreview}
            onResetAmbient={sysAlerts.resetAmbientSettings}
            onSendTestSignal={sysAlerts.sendTestSignal}
            onFocusRegion={(regionName) => {
              const feat = findStateFeatureByName(regionName);
              if (feat) {
                setAlertsDrawerOpen(false);
                setActiveTab('map');
                setFocusRegionCode(feat.code);
              }
            }}
          />

          {toast && (
            <div
              role="status"
              className={`fixed right-4 bottom-5 z-50 flex items-center gap-3 rounded-full border px-4 py-2.5 text-xs shadow-lg ${
                toast.kind === 'err'
                  ? 'border-red-500/50 bg-[#18181D] text-red-300'
                  : 'border-white/[0.1] bg-[#18181D] text-white'
              }`}
            >
              <span>{toast.msg}</span>
              <button
                type="button"
                onClick={() => setToast(null)}
                className="text-[#8E8E9B] hover:text-white"
                aria-label="Dismiss notification"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </ErrorBoundary>
      </MotionConfig>
    );
  }

  // ==================== PUBLIC CIVIC-TECH VIEW (LIGHT DEFAULT + OLED TOGGLE) ====================
  return (
    <MotionConfig reducedMotion="user">
      <ErrorBoundary>
        <div
          className={`min-h-screen transition-colors duration-300 ease-civic ${pageBg}`}
          dir={dir}
        >
          {/* Skip link for keyboard & screen-reader users */}
          <a
            href="#hero-emergency-actions"
            className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:start-3 focus:z-[100] focus:rounded-full focus:bg-[#0F766E] focus:px-4 focus:py-2 focus:text-xs focus:font-bold focus:text-white focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-white"
          >
            {t('a11y.skipToActions')}
          </a>

          {/* Live screen-reader announcers */}
          <div className="sr-only" aria-live="polite" aria-atomic="true">
            {politeAnnouncement}
          </div>
          <div className="sr-only" aria-live="assertive" aria-atomic="true">
            {assertiveAnnouncement}
          </div>

          {quotaExceeded && (
            <div className="sticky top-0 z-50 border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-sm text-amber-900">
              Free Google Maps demo key quota exceeded or unavailable —{' '}
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold underline hover:text-amber-950"
              >
                switch to your own API key
              </a>{' '}
              for uninterrupted access.
            </div>
          )}

          {/* Floating Live Alert Signal Banner */}
          <AnimatePresence>
            {sysAlerts.bannerSignal && (
              <motion.div
                initial={{ opacity: 0, y: -16, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -12, scale: 0.97 }}
                transition={CIVIC_SPRING}
                className="fixed top-20 right-4 z-50 w-[min(360px,calc(100vw-2rem))]"
                role="alert"
              >
                <div
                  className={`flex items-start gap-3 rounded-2xl border p-3.5 ${
                    oledMode
                      ? 'border-[#EA580C]/50 bg-[#0B0B0D] text-[#F5F5F7]'
                      : 'border-orange-200 bg-white text-[#0F172A] civic-shadow-lg'
                  }`}
                >
                  <span
                    className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                      sysAlerts.bannerSignal.level === 'Red'
                        ? 'bg-red-100 text-[#DC2626]'
                        : sysAlerts.bannerSignal.level === 'Safe'
                          ? 'bg-[#E6F4F1] text-[#0F766E]'
                          : 'bg-[#FFF7ED] text-[#EA580C]'
                    }`}
                  >
                    <ShieldAlert className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold leading-snug">
                      {sysAlerts.bannerSignal.title}
                    </div>
                    <div className={`mt-0.5 text-[11px] leading-snug ${mutedText}`}>
                      {sysAlerts.bannerSignal.body}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={sysAlerts.clearBanner}
                    className={`rounded-full p-1 ${mutedText}`}
                    aria-label="Dismiss alert signal"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Auto Battery & Network Survival Mode Banner */}
          {survival.recommended && !survivalBannerDismissed && (!oledMode || !lowBattery2D) && (
            <div className="fixed bottom-24 left-1/2 z-40 w-[min(560px,calc(100vw-1.5rem))] -translate-x-1/2 md:bottom-5">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#F59E0B]/50 bg-[#0A0A0A] px-3.5 py-2.5 text-xs text-white shadow-lg">
                <div className="flex min-w-0 items-center gap-2">
                  <BatteryLow className="h-4 w-4 shrink-0 text-[#F59E0B]" aria-hidden="true" />
                  <span className="truncate">{survival.reason}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setOledMode(true);
                      setLowBattery2D(true);
                    }}
                    className="rounded-full bg-[#F59E0B] px-3 py-1 text-[11px] font-bold text-black"
                  >
                    Enable Survival Mode
                  </button>
                  <button
                    type="button"
                    onClick={() => setSurvivalBannerDismissed(true)}
                    className="rounded-full p-1 text-[#A1A1AA] hover:text-white"
                    aria-label="Dismiss battery banner"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Floating Pill Top Navbar with calm drop entrance + layoutId active pill */}
          <motion.header
            initial={{ y: -12, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ duration: 0.42, ease: CIVIC_EASE }}
            className="sticky top-0 z-40 px-3 pt-3 sm:px-5 sm:pt-4"
          >
            <div
              className={`mx-auto flex max-w-5xl items-center justify-between gap-2 rounded-full border px-3 py-2 backdrop-blur-md transition-colors duration-300 sm:px-4 ${
                oledMode
                  ? 'border-[#1E1E22] bg-[#0B0B0D]/95'
                  : 'border-[#E5E7EB]/90 bg-white/90 civic-shadow'
              }`}
            >
              {/* Left Brand */}
              <button
                type="button"
                onClick={() => scrollToId('home')}
                className="flex min-h-[44px] items-center gap-2.5 ps-1 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] rounded-full"
              >
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                    oledMode ? 'bg-[#10B981]/15 text-[#10B981]' : 'bg-[#E6F4F1] text-[#0F766E]'
                  }`}
                >
                  <Shield className="h-4.5 w-4.5" aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-bold leading-snug tracking-tight">
                    {t('app.name')}
                  </span>
                  <span
                    className={`hidden sm:block text-[9px] font-semibold uppercase tracking-[0.12em] ${
                      oledMode ? 'text-[#8E8E93]' : 'text-[#64748B]'
                    }`}
                  >
                    {t('app.subtitle')}
                  </span>
                </span>
              </button>

              {/* Center Segmented Pill Menu with sliding layoutId highlight */}
              <nav className="hidden items-center gap-1 lg:flex" aria-label="Primary navigation">
                {(
                  [
                    { id: 'home', label: t('nav.home'), onClick: () => scrollToId('home') },
                    { id: 'how-it-works', label: t('nav.howItWorks'), onClick: () => scrollToId('how-it-works') },
                    { id: 'shelters', label: t('nav.shelters'), onClick: () => openSheltersDrawer(false) },
                  ] as const
                ).map((item) => {
                  const active = activeSection === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={item.onClick}
                      className={`relative min-h-[40px] rounded-full px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] ${
                        active
                          ? oledMode
                            ? 'text-[#10B981]'
                            : 'text-[#065F46]'
                          : `${mutedText} ${oledMode ? 'hover:text-white' : 'hover:text-[#0F172A]'}`
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="navActivePill"
                          transition={CIVIC_SPRING}
                          className={`absolute inset-0 rounded-full ${
                            oledMode ? 'bg-[#10B981]/15' : 'bg-[#E6F4F1]'
                          }`}
                          aria-hidden="true"
                        />
                      )}
                      <span className="relative z-10">{item.label}</span>
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => openHelpBot('chat', false)}
                  className={`min-h-[40px] rounded-full px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] ${mutedText} ${
                    oledMode ? 'hover:text-white' : 'hover:text-[#0F172A]'
                  }`}
                >
                  {t('nav.helpBot')}
                </button>
                <button
                  type="button"
                  onClick={() => openSosModal()}
                  className={`ms-1 inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-white transition-colors shadow-sm whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2626] ${
                    !effectiveOnline
                      ? 'bg-[#DC2626] hover:bg-[#B91C1C]'
                      : 'bg-[#EA580C] hover:bg-[#DC2626]'
                  }`}
                >
                  <Radio className="h-3.5 w-3.5" aria-hidden="true" />
                  {t('nav.sos')}
                </button>
              </nav>

              {/* Right Actions */}
              <div className="flex items-center gap-1.5">
                {queuedSosCount > 0 && (
                  <span
                    className={`hidden items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-semibold xl:inline-flex ${
                      oledMode ? 'bg-[#F59E0B]/20 text-[#F59E0B]' : 'bg-[#FFF7ED] text-[#C2410C]'
                    }`}
                  >
                    <WifiOff className="h-3 w-3" aria-hidden="true" />
                    {t('nav.queued', { count: queuedSosCount })}
                  </span>
                )}

                {/* Alert Signals Bell */}
                <button
                  type="button"
                  onClick={() => {
                    setAlertsDrawerOpen(true);
                    sysAlerts.markAllRead();
                  }}
                  className={`relative flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C] ${
                    oledMode
                      ? 'border-[#1E1E22] bg-black text-[#F5F5F7] hover:border-[#EA580C]'
                      : 'border-[#E5E7EB] bg-[#F4F6F8] text-[#475569] hover:border-[#EA580C] hover:text-[#EA580C]'
                  }`}
                  title={t('a11y.openAlerts')}
                  aria-label={t('a11y.openAlerts')}
                >
                  <Bell className="h-4 w-4" aria-hidden="true" />
                  {sysAlerts.unreadCount > 0 && (
                    <span className="absolute top-1 end-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#DC2626] px-1 text-[9px] font-bold text-white">
                      {Math.min(9, sysAlerts.unreadCount)}
                    </span>
                  )}
                </button>

                {/* Prominent Global Language Switcher Button (always visible on mobile & desktop!) */}
                <LanguageSwitcher
                  oledMode={oledMode}
                  onChanged={(name) => announce(t('a11y.languageChanged', { lang: name }))}
                />

                <button
                  type="button"
                  onClick={() => setInstallModalOpen(true)}
                  className={`hidden sm:inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] ${
                    oledMode
                      ? 'border-[#1E1E22] bg-black text-[#F5F5F7] hover:border-[#10B981]'
                      : 'border-[#E5E7EB] bg-[#F4F6F8] text-[#0F172A] hover:border-[#0F766E] hover:bg-[#E6F4F1] hover:text-[#065F46]'
                  }`}
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden xl:inline">{t('nav.install')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setOledMode((v) => !v)}
                  className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] ${
                    oledMode
                      ? 'border-[#1E1E22] bg-black text-amber-400 hover:border-amber-400/50'
                      : 'border-[#E5E7EB] bg-[#F4F6F8] text-[#475569] hover:bg-white hover:text-[#0F172A]'
                  }`}
                  title={oledMode ? t('a11y.toggleLight') : t('a11y.toggleOled')}
                  aria-label={oledMode ? t('a11y.toggleLight') : t('a11y.toggleOled')}
                >
                  {oledMode ? <Sun className="h-4 w-4" aria-hidden="true" /> : <Moon className="h-4 w-4" aria-hidden="true" />}
                </button>

                <button
                  type="button"
                  onClick={() => setCommandOpen(true)}
                  className={`hidden sm:flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] ${
                    oledMode
                      ? 'border-[#1E1E22] bg-black text-[#8E8E93] hover:text-white'
                      : 'border-[#E5E7EB] bg-[#F4F6F8] text-[#64748B] hover:bg-white hover:text-[#0F172A]'
                  }`}
                  title={t('a11y.adminTools')}
                  aria-label={t('a11y.adminTools')}
                >
                  <Settings2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          </motion.header>

          {/* Two-Column Split Hero Section */}
          <main className="pb-28 md:pb-12">
            <section
              id="home"
              className="mx-auto max-w-[1220px] px-4 pt-8 pb-12 sm:px-6 sm:pt-12 lg:pt-14"
            >
              <div className="grid items-center gap-8 lg:grid-cols-[1.02fr_1.08fr] lg:gap-10">
                {/* Left Column with crisp 60ms calm stagger (<= 650ms total) */}
                <div>
                  {/* Stacked Pills */}
                  <motion.div
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.38, delay: 0.06, ease: CIVIC_EASE }}
                    className="flex flex-wrap items-center gap-2"
                  >
                    <span
                      className={`inline-flex items-center rounded-full border px-3 py-1 text-[10px] font-bold uppercase tracking-[0.1em] ${
                        oledMode
                          ? 'border-[#1E1E22] bg-[#0B0B0D] text-[#10B981]'
                          : 'border-emerald-200/80 bg-[#E6F4F1] text-[#065F46]'
                      }`}
                    >
                      {t('hero.badge')}
                    </span>

                    {/* Rotating Live Alert Pill (crossfades every 5s) */}
                    <button
                      type="button"
                      onClick={() => {
                        if (currentAdvisory?.code) setFocusRegionCode(currentAdvisory.code);
                        else setAlertsDrawerOpen(true);
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors ${
                        !effectiveOnline
                          ? oledMode
                            ? 'border-[#F59E0B]/40 bg-[#0B0B0D] text-[#F59E0B]'
                            : 'border-amber-200 bg-[#FFF7ED] text-[#C2410C]'
                          : oledMode
                            ? 'border-[#1E1E22] bg-[#0B0B0D] text-[#F5F5F7] hover:border-[#EA580C]'
                            : 'border-[#E5E7EB] bg-white text-[#0F172A] hover:border-orange-300 civic-shadow'
                      }`}
                    >
                      <span
                        className={`h-2 w-2 rounded-full ${
                          lowBattery2D ? '' : 'animate-civic-pulse'
                        }`}
                        style={{
                          backgroundColor: !effectiveOnline ? '#F59E0B' : currentAdvisory?.color || '#DC2626',
                        }}
                        aria-hidden="true"
                      />
                      <AnimatePresence mode="wait">
                        <motion.span
                          key={!effectiveOnline ? 'offline' : currentAdvisory?.label}
                          initial={{ opacity: 0, y: 4 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -4 }}
                          transition={{ duration: 0.24, ease: CIVIC_EASE }}
                        >
                          {!effectiveOnline
                            ? simulatedOffline
                              ? t('hero.offlineSim')
                              : t('hero.offlineSafe')
                            : currentAdvisory?.label}
                        </motion.span>
                      </AnimatePresence>
                    </button>
                  </motion.div>

                  {/* Main Display Title */}
                  <motion.h1
                    key={`h1-${langCode}`}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.18, ease: CIVIC_EASE }}
                    className="mt-5 text-4xl font-extrabold leading-[1.12] tracking-tight sm:text-5xl lg:text-[56px]"
                  >
                    {t('hero.title')}
                  </motion.h1>

                  <motion.p
                    key={`sub-${langCode}`}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ duration: 0.16, ease: CIVIC_EASE }}
                    className={`mt-2.5 text-lg font-semibold leading-relaxed sm:text-xl ${emeraldText}`}
                  >
                    {t('hero.subtitle')}
                  </motion.p>

                  <motion.p
                    key={`desc-${langCode}`}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ duration: 0.16, ease: CIVIC_EASE }}
                    className={`mt-4 max-w-xl text-sm leading-relaxed sm:text-[15px] ${mutedText}`}
                  >
                    {t('hero.desc')}
                  </motion.p>

                  {/* Primary Hero CTA Row */}
                  <motion.div
                    id="hero-emergency-actions"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.38, delay: 0.2, ease: CIVIC_EASE }}
                    className="mt-6 flex flex-wrap items-center gap-3 scroll-mt-24"
                  >
                    <button
                      type="button"
                      onClick={() => openSosModal()}
                      className="inline-flex min-h-[48px] items-center gap-2 rounded-full bg-[#DC2626] px-6 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#B91C1C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2626]"
                    >
                      <Radio className="h-4 w-4 shrink-0" aria-hidden="true" />
                      {t('hero.ctaSos')}
                    </button>
                    <button
                      type="button"
                      onClick={handleFindNearestShelter}
                      className={`inline-flex min-h-[48px] items-center gap-2 rounded-full border px-5 py-2.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] ${
                        oledMode
                          ? 'border-[#1E1E22] bg-[#0B0B0D] text-[#10B981] hover:border-[#10B981]'
                          : 'border-[#E5E7EB] bg-white text-[#0F766E] hover:border-[#0F766E] hover:bg-[#E6F4F1] civic-shadow'
                      }`}
                    >
                      <Navigation className="h-4 w-4 shrink-0" aria-hidden="true" />
                      {t('hero.ctaShelter')}
                    </button>
                    <button
                      type="button"
                      onClick={() => openHelpBot('translator', false)}
                      className={`inline-flex min-h-[48px] items-center gap-2 rounded-full border px-4 py-2.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C] ${
                        oledMode
                          ? 'border-[#1E1E22] bg-[#0B0B0D] text-amber-300 hover:border-amber-400'
                          : 'border-[#E5E7EB] bg-white text-[#C2410C] hover:border-orange-300 hover:bg-[#FFF7ED] civic-shadow'
                      }`}
                    >
                      <Languages className="h-4 w-4 shrink-0" aria-hidden="true" />
                      {t('hero.ctaTranslator')}
                    </button>
                  </motion.div>

                  {/* 3 Horizontal Mini Action Cards with staggered fade-up + hover lift + arrow nudge */}
                  <div className="mt-7 grid grid-cols-1 gap-3 sm:grid-cols-3">
                    {(
                      [
                        {
                          key: 'shelters',
                          badge: t('card.shelters.badge'),
                          badgeCls: oledMode
                            ? 'bg-[#10B981]/20 text-[#10B981]'
                            : 'bg-[#E6F4F1] text-[#065F46]',
                          arrowCls: emeraldText,
                          hoverCls: oledMode ? 'hover:border-[#10B981]' : 'hover:border-emerald-300',
                          title: t('card.shelters.title'),
                          sub:
                            openShelters.length > 0
                              ? t('card.shelters.sub', { count: openShelters.length })
                              : t('card.shelters.fallback'),
                          onClick: () => openSheltersDrawer(true),
                        },
                        {
                          key: 'helplines',
                          badge: t('card.helplines.badge'),
                          badgeCls: oledMode
                            ? 'bg-blue-500/20 text-blue-300'
                            : 'bg-[#EFF6FF] text-[#2563EB]',
                          arrowCls: 'text-[#2563EB]',
                          hoverCls: oledMode ? 'hover:border-blue-400' : 'hover:border-blue-300',
                          title: t('card.helplines.title'),
                          sub: t('card.helplines.sub'),
                          onClick: () => setHelplinesDrawerOpen(true),
                        },
                        {
                          key: 'bot',
                          badge: t('card.bot.badge'),
                          badgeCls: oledMode
                            ? 'bg-[#EA580C]/20 text-orange-300'
                            : 'bg-[#FFF7ED] text-[#EA580C]',
                          arrowCls: 'text-[#EA580C]',
                          hoverCls: oledMode ? 'hover:border-[#EA580C]' : 'hover:border-orange-300',
                          title: t('card.bot.title'),
                          sub: t('card.bot.sub'),
                          onClick: () => openHelpBot('chat', true),
                        },
                      ] as const
                    ).map((card, i) => (
                      <motion.button
                        key={card.key}
                        type="button"
                        initial={{ opacity: 0, y: 12 }}
                        animate={{ opacity: 1, y: 0 }}
                        whileHover={{ y: -2 }}
                        transition={{ duration: 0.36, delay: 0.25 + i * 0.06, ease: CIVIC_EASE }}
                        onClick={card.onClick}
                        className={`group flex min-h-[104px] flex-col justify-between rounded-2xl border p-4 text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] ${cardCls} ${card.hoverCls}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider ${card.badgeCls}`}
                          >
                            {card.badge}
                          </span>
                          <ArrowRight
                            className={`h-4 w-4 transition-transform duration-200 group-hover:translate-x-[3px] rtl:rotate-180 ${card.arrowCls}`}
                            aria-hidden="true"
                          />
                        </div>
                        <div className="mt-3">
                          <div className="text-sm font-bold leading-snug">{card.title}</div>
                          <div className={`mt-0.5 text-[11px] leading-snug ${mutedText}`}>{card.sub}</div>
                        </div>
                      </motion.button>
                    ))}
                  </div>
                </div>

                {/* Right Column: Elevated 3D All-India Map Card (scale 0.985 -> 1) */}
                <motion.div
                  initial={{ scale: 0.985, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ duration: 0.52, delay: 0.16, ease: CIVIC_EASE }}
                  className="min-w-0"
                >
                  <div className="mb-2.5 flex items-center justify-between gap-2">
                    <div
                      role="tablist"
                      aria-label="Map view mode"
                      className={`inline-flex rounded-full border p-1 ${oledMode ? 'border-[#1F1F1F] bg-[#0A0A0A]' : 'border-[#E5E7EB] bg-white'}`}
                    >
                      {([
                        { id: 'india25d', label: '2.5D India' },
                        { id: 'street', label: 'Live Street' },
                        { id: 'google', label: 'Google Maps' },
                      ] as const).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={heroMapMode === tab.id}
                          onClick={() => setHeroMapMode(tab.id)}
                          className={`relative min-h-[34px] rounded-full px-3 text-xs font-bold transition-colors whitespace-nowrap ${
                            heroMapMode === tab.id ? 'text-white' : oledMode ? 'text-[#A1A1AA]' : 'text-[#475569]'
                          }`}
                        >
                          {heroMapMode === tab.id && (
                            <motion.span
                              layoutId="hero-map-mode-pill"
                              transition={CIVIC_SPRING}
                              className="absolute inset-0 rounded-full bg-[#0F766E]"
                            />
                          )}
                          <span className="relative z-10">{tab.label}</span>
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => setGoogleAuthOpen(true)}
                      className={`min-h-[34px] rounded-full border px-3 text-[11px] font-semibold whitespace-nowrap ${
                        oledMode ? 'border-[#1F1F1F] bg-[#0A0A0A] text-white' : 'border-[#E5E7EB] bg-white text-[#0F172A]'
                      }`}
                    >
                      {platform.authUser ? platform.authUser.display_name.split(' ')[0] : 'Responder'}
                    </button>
                  </div>

                  <ErrorBoundary
                    compact
                    fallbackTitle="Map Unavailable"
                    fallbackActionLabel="Use 2D Safe Map"
                    onFallbackAction={() => {
                      setHeroMapMode('india25d');
                      setLowBattery2D(true);
                    }}
                  >
                    <Suspense
                      fallback={
                        <div className={`flex h-[460px] items-center justify-center rounded-3xl border text-xs ${oledMode ? 'border-[#1F1F1F] bg-[#0A0A0A] text-[#A1A1AA]' : 'border-[#E5E7EB] bg-white text-[#475569]'}`}>
                          Loading high-resolution 2.5D map…
                        </div>
                      }
                    >
                      {heroMapMode === 'street' ? (
                        <LiveStreetMap25D
                          oledMode={oledMode}
                          userLocation={userLocation}
                          shelters={platform.liveShelters}
                          facilities={platform.nearbyFacilities}
                          targetCoords={streetTarget}
                          firebaseUser={user}
                          authBusy={cloudBusy}
                          onFirebaseSignIn={() => void handleSignIn()}
                          onFirebaseSignOut={() => void handleSignOut()}
                          onFallback2D={() => {
                            setHeroMapMode('india25d');
                            setLowBattery2D(true);
                          }}
                        />
                      ) : heroMapMode === 'google' ? (
                        <GoogleMapView
                          embedded
                          oledMode={oledMode}
                          disasters={disasters}
                          camps={camps}
                          overview={overview}
                          selectedDisasterId={selectedDisasterId}
                          onSelectDisaster={setSelectedDisasterId}
                          userLocation={userLocation}
                          publicView
                          isSignedIn={Boolean(user)}
                          firebaseUser={user}
                          authBusy={cloudBusy}
                          onFirebaseSignIn={() => void handleSignIn()}
                          onFirebaseSignOut={() => void handleSignOut()}
                          onSaveRealLocation={handleSaveRealLocation}
                        />
                      ) : (
                        <IndiaStates3DMap
                          disasters={disasters}
                          camps={camps}
                          locale={locale}
                          oledMode={oledMode}
                          lowBattery2D={lowBattery2D}
                          simulatedOffline={simulatedOffline}
                          onToggle2D={() => setLowBattery2D((v) => !v)}
                          userLocation={userLocation}
                          liveSosTickets={sosTickets}
                          sosPin={sosPin}
                          safeRoute={safeRoute}
                          routeLoading={routeLoading}
                          routeError={routeError}
                          floodLevel={floodLevel}
                          onFloodLevelChange={setFloodLevel}
                          targetCampId={targetCampId}
                          onSelectTargetCamp={setTargetCampId}
                          onRouteFromCoords={(lat, lon, cid) => handleDropSosPin(lat, lon, cid)}
                          onClearRoute={handleClearRoute}
                          onSendSosAtCoords={(lat, lon, stateName) => {
                            setSosPin({ lat, lon });
                            void computeSafeRoute(lat, lon, floodLevel, targetCampId);
                            openSosModal('', stateName);
                          }}
                          focusRegionCode={focusRegionCode}
                          triggerHazardDemo={triggerHazardDemo}
                          onFocusHandled={() => setFocusRegionCode(null)}
                          onAnnounce={(msg) => announce(msg)}
                        />
                      )}
                    </Suspense>
                  </ErrorBoundary>
                </motion.div>
              </div>
            </section>

            {/* How It Works Section */}
            <section
              id="how-it-works"
              className="mx-auto max-w-[1220px] scroll-mt-24 px-4 py-12 sm:px-6"
            >
              <div className="max-w-xl">
                <span
                  className={`inline-block rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-wider ${
                    oledMode ? 'bg-[#10B981]/15 text-[#10B981]' : 'bg-[#E6F4F1] text-[#065F46]'
                  }`}
                >
                  {t('how.badge')}
                </span>
                <h2
                  ref={howItWorksHeadingRef}
                  tabIndex={-1}
                  className="mt-3 text-2xl font-extrabold leading-snug tracking-tight focus:outline-none sm:text-3xl"
                >
                  {t('how.title')}
                </h2>
                <p className={`mt-2 text-sm leading-relaxed ${mutedText}`}>
                  {t('how.subtitle')}
                </p>
              </div>

              <div className="mt-7 grid gap-5 md:grid-cols-3">
                {HOW_IT_WORKS_STEPS.map((item, idx) => {
                  const Icon = item.icon;
                  const sTitle =
                    idx === 0 ? t('how.s1.title') : idx === 1 ? t('how.s2.title') : t('how.s3.title');
                  const sDesc =
                    idx === 0 ? t('how.s1.desc') : idx === 1 ? t('how.s2.desc') : t('how.s3.desc');
                  const badgeCls =
                    item.accent === 'emerald'
                      ? oledMode
                        ? 'bg-[#10B981]/15 text-[#10B981]'
                        : 'bg-[#E6F4F1] text-[#0F766E]'
                      : item.accent === 'amber'
                        ? oledMode
                          ? 'bg-[#EA580C]/20 text-orange-300'
                          : 'bg-[#FFF7ED] text-[#EA580C]'
                        : oledMode
                          ? 'bg-blue-500/20 text-blue-300'
                          : 'bg-[#EFF6FF] text-[#2563EB]';
                  return (
                    <motion.div
                      key={item.step}
                      whileHover={{ y: -2 }}
                      transition={{ duration: 0.2 }}
                      className={`rounded-3xl border p-6 ${cardCls}`}
                    >
                      <div className="flex items-center justify-between">
                        <span
                          className={`flex h-11 w-11 items-center justify-center rounded-2xl ${badgeCls}`}
                        >
                          <Icon className="h-5 w-5" aria-hidden="true" />
                        </span>
                        <span
                          className={`font-mono text-xs font-bold ${
                            oledMode ? 'text-[#8E8E93]' : 'text-[#94A3B8]'
                          }`}
                        >
                          {t('how.stepLabel', { num: item.step })}
                        </span>
                      </div>
                      <h3 className="mt-4 text-base font-bold leading-snug">{sTitle}</h3>
                      <p className={`mt-2 text-xs leading-relaxed sm:text-[13px] ${mutedText}`}>
                        {sDesc}
                      </p>
                    </motion.div>
                  );
                })}
              </div>
            </section>

            {/* Open Relief Shelters Section */}
            <section
              id="shelters"
              className="mx-auto max-w-[1220px] scroll-mt-24 px-4 py-12 sm:px-6"
            >
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <span
                    className={`inline-block rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-wider ${
                      oledMode ? 'bg-[#10B981]/15 text-[#10B981]' : 'bg-[#E6F4F1] text-[#065F46]'
                    }`}
                  >
                    {t('shelters.badge')}
                  </span>
                  <h2 className="mt-3 text-2xl font-extrabold leading-snug tracking-tight sm:text-3xl">
                    {t('shelters.title')}
                  </h2>
                  <p className={`mt-2 text-sm leading-relaxed ${mutedText}`}>
                    {t('shelters.subtitle')}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openSheltersDrawer(false)}
                    className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-4 py-2 text-xs font-semibold transition-colors ${
                      oledMode
                        ? 'border-[#1E1E22] bg-[#0B0B0D] text-[#F5F5F7] hover:border-[#10B981]'
                        : 'border-[#E5E7EB] bg-white text-[#0F172A] hover:border-[#0F766E] civic-shadow'
                    }`}
                  >
                    {t('shelters.filterAll')}
                  </button>
                  <button
                    type="button"
                    onClick={handleFindNearestShelter}
                    className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition-colors ${
                      oledMode
                        ? 'bg-[#10B981] text-black hover:bg-emerald-400'
                        : 'bg-[#0F766E] text-white hover:bg-[#0D625C]'
                    }`}
                  >
                    <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
                    {t('shelters.routeMine')}
                  </button>
                </div>
              </div>

              {openShelters.length === 0 ? (
                <div
                  className={`mt-6 rounded-3xl border p-8 text-center text-sm ${cardCls} ${mutedText}`}
                >
                  {loading ? t('shelters.loading') : t('shelters.empty')}
                </div>
              ) : (
                <div className="mt-7 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {openShelters.map((camp) => {
                    const pct = Math.min(
                      100,
                      Math.round((camp.current_occupancy / Math.max(1, camp.capacity)) * 100)
                    );
                    const available = Math.max(0, camp.capacity - camp.current_occupancy);
                    const isAlmostFull = pct >= 85;
                    return (
                      <motion.div
                        key={camp.camp_id}
                        whileHover={{ y: -2 }}
                        transition={{ duration: 0.2 }}
                        className={`flex flex-col justify-between rounded-3xl border p-5 ${cardCls}`}
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="truncate text-sm font-bold">{camp.name}</div>
                              <div className={`mt-0.5 text-xs ${mutedText}`}>
                                {camp.state_name || 'India'}
                                {camp.coordinator_name ? ` • ${camp.coordinator_name}` : ''}
                              </div>
                            </div>
                            <span
                              className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                                isAlmostFull
                                  ? oledMode
                                    ? 'bg-[#F59E0B]/20 text-[#F59E0B]'
                                    : 'bg-[#FFF7ED] text-[#C2410C]'
                                  : oledMode
                                    ? 'bg-[#10B981]/20 text-[#10B981]'
                                    : 'bg-[#E6F4F1] text-[#065F46]'
                              }`}
                            >
                              {available > 0 ? t('shelters.free', { count: available }) : t('shelters.full')}
                            </span>
                          </div>

                          <div className="mt-4">
                            <div className={`flex justify-between text-[11px] font-medium ${mutedText}`}>
                              <span>{t('shelters.occupancy')}</span>
                              <span className="font-mono tabular-nums">
                                {camp.current_occupancy} / {camp.capacity} ({pct}%)
                              </span>
                            </div>
                            <div
                              className={`mt-1.5 h-2 w-full overflow-hidden rounded-full ${
                                oledMode ? 'bg-[#1E1E22]' : 'bg-[#E5E7EB]'
                              }`}
                            >
                              <div
                                className={`h-full rounded-full transition-all ${
                                  isAlmostFull
                                    ? 'bg-[#F59E0B]'
                                    : oledMode
                                      ? 'bg-[#10B981]'
                                      : 'bg-[#0F766E]'
                                }`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        </div>

                        <div className="mt-4 flex items-center justify-between pt-2">
                          <span
                            className={`inline-flex items-center gap-1 text-[11px] font-medium ${mutedText}`}
                          >
                            <CheckCircle2 className={`h-3.5 w-3.5 ${emeraldText}`} aria-hidden="true" />
                            {t('shelters.open247')}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              scrollToId('home');
                              handleRouteToCamp(camp);
                              showToast(`${t('shelters.showRoute')}: ${camp.name}`);
                            }}
                            className={`inline-flex min-h-[36px] items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                              oledMode
                                ? 'border-[#1E1E22] bg-black text-[#10B981] hover:border-[#10B981]'
                                : 'border-[#E5E7EB] bg-[#F4F6F8] text-[#0F766E] hover:border-[#0F766E] hover:bg-[#E6F4F1]'
                            }`}
                          >
                            {t('shelters.showRoute')}
                            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </motion.div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Verified Emergency Helplines Section */}
            <section
              id="helplines"
              className="mx-auto max-w-[1220px] scroll-mt-24 px-4 py-12 sm:px-6"
            >
              <div className="max-w-xl">
                <span
                  className={`inline-block rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-wider ${
                    oledMode ? 'bg-blue-500/20 text-blue-300' : 'bg-[#EFF6FF] text-[#2563EB]'
                  }`}
                >
                  {t('helplines.badge')}
                </span>
                <h2 className="mt-3 text-2xl font-extrabold leading-snug tracking-tight sm:text-3xl">
                  {t('helplines.title')}
                </h2>
                <p className={`mt-2 text-sm leading-relaxed ${mutedText}`}>
                  {t('helplines.subtitle')}
                </p>
              </div>

              <div className="mt-7 grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
                {HELPLINES.map((line) => {
                  const lblKey = `hl.${line.number}.label` as const;
                  const noteKey = `hl.${line.number}.note` as const;
                  const badgeKey = `hl.${line.number}.badge` as const;
                  return (
                    <a
                      key={line.number}
                      href={`tel:${line.number}`}
                      className={`group flex flex-col justify-between rounded-2xl border p-4 transition-all duration-200 ease-civic hover:-translate-y-0.5 ${cardCls} ${
                        line.number === '112'
                          ? oledMode
                            ? 'border-[#DC2626]/50 hover:border-[#DC2626]'
                            : 'border-red-200 hover:border-[#DC2626]'
                          : oledMode
                            ? 'hover:border-[#10B981]'
                            : 'hover:border-[#0F766E]/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider ${
                            line.number === '112'
                              ? oledMode
                                ? 'bg-[#DC2626]/20 text-red-400'
                                : 'bg-red-50 text-[#DC2626]'
                              : oledMode
                                ? 'bg-[#1E1E22] text-[#F5F5F7]'
                                : 'bg-[#EFF6FF] text-[#2563EB]'
                          }`}
                        >
                          {t(badgeKey)}
                        </span>
                        <PhoneCall
                          className={`h-4 w-4 ${
                            line.number === '112' ? 'text-[#DC2626]' : emeraldText
                          }`}
                          aria-hidden="true"
                        />
                      </div>
                      <div className="mt-3">
                        <div className="font-mono text-2xl font-extrabold tracking-tight" dir="ltr">
                          {line.number}
                        </div>
                        <div className="mt-0.5 text-sm font-bold leading-snug">{t(lblKey)}</div>
                        <div className={`mt-1 text-[11px] leading-snug ${mutedText}`}>{t(noteKey)}</div>
                      </div>
                    </a>
                  );
                })}
              </div>
            </section>
          {platform.liveShelters.length > 0 && (
            <LiveSheltersList
              oledMode={oledMode}
              shelters={platform.liveShelters}
              facilities={platform.nearbyFacilities}
              onNavigateStreet={(lat, lng, name) => {
                setStreetTarget({ lat, lng, name });
                setHeroMapMode('street');
                scrollToId('home');
              }}
              onNotify={(msg) => {
                showToast(msg);
                announce(msg);
              }}
            />
          )}

          </main>

          {/* Minimal Clean Footer */}
          <footer
            className={`border-t px-4 py-8 pb-24 transition-colors sm:px-6 md:pb-8 ${
              oledMode ? 'border-[#1E1E22] bg-[#0B0B0D]' : 'border-[#E5E7EB] bg-white'
            }`}
          >
            <div className="mx-auto flex max-w-[1220px] flex-col items-start justify-between gap-5 sm:flex-row sm:items-center">
              <div className="flex items-center gap-3">
                <span
                  className={`flex h-9 w-9 items-center justify-center rounded-full ${
                    oledMode ? 'bg-[#10B981]/15 text-[#10B981]' : 'bg-[#E6F4F1] text-[#0F766E]'
                  }`}
                >
                  <Shield className="h-4 w-4" />
                </span>
                <div>
                  <div className="text-sm font-bold">{t('app.name')}</div>
                  <div className={`text-xs ${mutedText}`}>
                    {t('footer.tagline')}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <label
                  className={`flex min-h-[40px] items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium ${
                    oledMode
                      ? 'border-[#1E1E22] bg-black text-[#F5F5F7]'
                      : 'border-[#E5E7EB] bg-[#F4F6F8] text-[#0F172A]'
                  }`}
                >
                  <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                  <select
                    value={langCode}
                    onChange={(e) => {
                      const next = e.target.value;
                      setLangCode(next);
                      const meta = LANGUAGE_OPTIONS.find((l) => l.code === next);
                      if (meta) announce(t('a11y.languageChanged', { lang: meta.nativeName }));
                    }}
                    aria-label={t('lang.pickerTitle')}
                    className="cursor-pointer bg-transparent text-xs font-semibold focus:outline-none"
                  >
                    {LANGUAGE_OPTIONS.map((lang) => (
                      <option
                        key={lang.code}
                        value={lang.code}
                        className={oledMode ? 'bg-black text-white' : 'bg-white text-[#0F172A]'}
                      >
                        {lang.nativeName}
                      </option>
                    ))}
                  </select>
                </label>

                <button
                  type="button"
                  onClick={() => setCommandOpen(true)}
                  className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                    oledMode
                      ? 'border-[#1E1E22] bg-black text-[#8E8E93] hover:text-white'
                      : 'border-[#E5E7EB] bg-[#F4F6F8] text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
                  {t('footer.admin')}
                </button>
              </div>
            </div>

            <div
              className={`mx-auto mt-5 max-w-[1220px] border-t pt-4 text-center text-xs font-medium ${
                oledMode
                  ? 'border-[#1F1F1F] text-[#D4D4D8]'
                  : 'border-[#E5E7EB] text-[#334155]'
              }`}
            >
              {t('credits.createdBy')}{' '}
              <span className={oledMode ? 'font-semibold text-white' : 'font-semibold text-[#0F172A]'}>
                Team Legends
              </span>{' '}
              — Mahaddev, Aswith, Vignesh &amp; Co-Founders
            </div>
          </footer>

          {/* Mobile Thumb-Friendly Bottom Tab Bar */}
          <nav
            className={`fixed right-3 bottom-3 left-3 z-30 flex items-center justify-around rounded-full border px-2 py-2 backdrop-blur-md md:hidden ${
              oledMode
                ? 'border-[#1E1E22] bg-[#0B0B0D]/95'
                : 'border-[#E5E7EB] bg-white/95 civic-shadow-lg'
            }`}
            style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
            aria-label="Mobile quick actions"
          >
            <button
              type="button"
              onClick={() => scrollToId('home')}
              className={`flex min-h-[44px] flex-1 flex-col items-center justify-center gap-0.5 rounded-full py-1 text-[10px] font-semibold ${
                activeSection === 'home' ? emeraldText : mutedText
              }`}
            >
              <Home className="h-4 w-4" aria-hidden="true" />
              {t('mobile.home')}
            </button>
            <button
              type="button"
              onClick={() => openSheltersDrawer(false)}
              className={`flex min-h-[44px] flex-1 flex-col items-center justify-center gap-0.5 rounded-full py-1 text-[10px] font-semibold ${
                activeSection === 'shelters' ? emeraldText : mutedText
              }`}
            >
              <Navigation className="h-4 w-4" aria-hidden="true" />
              {t('mobile.shelters')}
            </button>
            <button
              type="button"
              onClick={() => openHelpBot('chat', false)}
              className={`flex min-h-[44px] flex-1 flex-col items-center justify-center gap-0.5 rounded-full py-1 text-[10px] font-semibold ${mutedText}`}
            >
              <MessageCircleHeart className="h-4 w-4" aria-hidden="true" />
              {t('mobile.helpBot')}
            </button>
            <button
              type="button"
              onClick={() => openSosModal()}
              className="flex min-h-[44px] flex-1 items-center justify-center gap-1 rounded-full bg-[#DC2626] px-3 py-2 text-xs font-bold text-white shadow-sm"
            >
              <Phone className="h-3.5 w-3.5" aria-hidden="true" />
              {t('mobile.sos')}
            </button>
          </nav>

          {/* Floating Bottom-Right Mode Switcher Pill */}
          <div className="fixed end-4 bottom-20 z-30 md:end-5 md:bottom-5">
            <AnimatePresence>
              {modeMenuOpen && (
                <motion.div
                  initial={{ opacity: 0, y: 10, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 8, scale: 0.96 }}
                  transition={CIVIC_SPRING}
                  className={`mb-2 w-60 rounded-2xl border p-2 ${
                    oledMode
                      ? 'border-[#1E1E22] bg-[#0B0B0D] text-[#F5F5F7]'
                      : 'border-[#E5E7EB] bg-white text-[#0F172A] civic-shadow-lg'
                  }`}
                >
                  <div
                    className={`px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-wider ${mutedText}`}
                  >
                    {t('mode.heading')}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setOledMode(false);
                      setLowBattery2D(false);
                      setModeMenuOpen(false);
                    }}
                    className={`flex min-h-[40px] w-full items-center gap-2 rounded-xl px-2.5 py-2 text-start text-xs font-semibold transition-colors ${
                      !oledMode && !lowBattery2D
                        ? 'bg-[#E6F4F1] text-[#065F46]'
                        : oledMode
                          ? 'hover:bg-black'
                          : 'hover:bg-[#F4F6F8]'
                    }`}
                  >
                    <Sun className="h-4 w-4" aria-hidden="true" />
                    {t('mode.light')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOledMode(true);
                      setModeMenuOpen(false);
                    }}
                    className={`flex min-h-[40px] w-full items-center gap-2 rounded-xl px-2.5 py-2 text-start text-xs font-semibold transition-colors ${
                      oledMode ? 'bg-[#10B981]/20 text-[#10B981]' : 'hover:bg-[#F4F6F8]'
                    }`}
                  >
                    <Moon className="h-4 w-4" aria-hidden="true" />
                    {t('mode.oled')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLowBattery2D((v) => !v);
                      setModeMenuOpen(false);
                    }}
                    className={`flex min-h-[40px] w-full items-center gap-2 rounded-xl px-2.5 py-2 text-start text-xs font-semibold transition-colors ${
                      lowBattery2D
                        ? oledMode
                          ? 'bg-[#F59E0B]/20 text-[#F59E0B]'
                          : 'bg-[#FFF7ED] text-[#C2410C]'
                        : oledMode
                          ? 'hover:bg-black'
                          : 'hover:bg-[#F4F6F8]'
                    }`}
                  >
                    <BatteryLow className="h-4 w-4" aria-hidden="true" />
                    {lowBattery2D ? t('mode.2dOn') : t('mode.2dOff')}
                  </button>

                  <div
                    className={`my-1.5 border-t pt-1.5 ${
                      oledMode ? 'border-[#1E1E22]' : 'border-[#E5E7EB]'
                    }`}
                  >
                    <div
                      className={`px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider ${mutedText}`}
                    >
                      {t('mode.demosHeading')}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSimulatedOffline((v) => {
                          const next = !v;
                          announce(next ? t('hero.offlineSim') : t('mode.simOn'));
                          showToast(next ? t('hero.offlineSim') : t('mode.simOff'));
                          return next;
                        });
                      }}
                      className={`flex min-h-[40px] w-full items-center gap-2 rounded-xl px-2.5 py-2 text-start text-xs font-semibold transition-colors ${
                        simulatedOffline
                          ? oledMode
                            ? 'bg-[#F59E0B]/20 text-[#F59E0B]'
                            : 'bg-[#FFF7ED] text-[#C2410C]'
                          : oledMode
                            ? 'hover:bg-black'
                            : 'hover:bg-[#F4F6F8]'
                      }`}
                    >
                      {simulatedOffline ? (
                        <WifiOff className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Wifi className="h-4 w-4" aria-hidden="true" />
                      )}
                      {simulatedOffline ? t('mode.simOn') : t('mode.simOff')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        scrollToId('home');
                        setTriggerHazardDemo('EQ');
                        setModeMenuOpen(false);
                        showToast(t('mode.demoQuake'));
                        window.setTimeout(() => setTriggerHazardDemo(null), 5000);
                      }}
                      className={`flex min-h-[40px] w-full items-center gap-2 rounded-xl px-2.5 py-2 text-start text-xs font-semibold transition-colors ${
                        oledMode ? 'hover:bg-black' : 'hover:bg-[#F4F6F8]'
                      }`}
                    >
                      <Activity className="h-4 w-4 text-[#DC2626]" aria-hidden="true" />
                      {t('mode.demoQuake')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        scrollToId('home');
                        setTriggerHazardDemo('OD');
                        setModeMenuOpen(false);
                        showToast(t('mode.demoCyclone'));
                        window.setTimeout(() => setTriggerHazardDemo(null), 5000);
                      }}
                      className={`flex min-h-[40px] w-full items-center gap-2 rounded-xl px-2.5 py-2 text-start text-xs font-semibold transition-colors ${
                        oledMode ? 'hover:bg-black' : 'hover:bg-[#F4F6F8]'
                      }`}
                    >
                      <Wind className="h-4 w-4 text-[#EA580C]" aria-hidden="true" />
                      {t('mode.demoCyclone')}
                    </button>
                    <div
                      className={`mt-1 flex items-center justify-between px-2.5 py-1 text-[10px] font-medium ${mutedText}`}
                    >
                      <span>{t('mode.activeTickets')}</span>
                      <span className="font-mono font-bold">
                        {t('mode.activeCount', {
                          count: sosTickets.filter((x) => x.status !== 'safe').length,
                        })}
                      </span>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <button
              type="button"
              onClick={() => setModeMenuOpen((v) => !v)}
              className="flex min-h-[44px] items-center gap-2 rounded-full border border-slate-700 bg-[#0F172A] px-3.5 py-2 text-xs font-semibold text-white shadow-lg transition-transform hover:scale-[1.02]"
              aria-expanded={modeMenuOpen}
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
              <span className="hidden sm:inline">{t('mode.button')}</span>
              <span className="sm:hidden">{t('mode.buttonShort')}</span>
            </button>
          </div>

          {/* Modals & Drawers */}
          <AlertSignalsDrawer
            open={alertsDrawerOpen}
            onClose={() => setAlertsDrawerOpen(false)}
            oledMode={oledMode}
            permission={sysAlerts.permission}
            soundEnabled={sysAlerts.soundEnabled}
            audioSettings={sysAlerts.audioSettings}
            ambientSettings={sysAlerts.ambientSettings}
            ambientPreviewActive={sysAlerts.ambientPreviewActive}
            officialFeed={sysAlerts.officialFeed}
            signals={sysAlerts.signals}
            onEnableNotifications={() => void sysAlerts.enableNotifications()}
            onToggleSound={sysAlerts.toggleSound}
            onUpdateAudioProfile={sysAlerts.updateAudioProfile}
            onPreviewAudio={sysAlerts.previewAudioProfile}
            onResetAudio={sysAlerts.resetAudioSettings}
            onUpdateAmbientSettings={sysAlerts.updateAmbientSettings}
            onPreviewAmbient={sysAlerts.previewAmbientCue}
            onStopAmbientPreview={sysAlerts.stopAmbientPreview}
            onResetAmbient={sysAlerts.resetAmbientSettings}
            onSendTestSignal={sysAlerts.sendTestSignal}
            onFocusRegion={(regionName) => {
              const feat = findStateFeatureByName(regionName);
              if (feat) {
                scrollToId('home');
                setFocusRegionCode(feat.code);
              }
            }}
          />

          <Suspense fallback={null}>
            <SheltersDrawer
              open={sheltersDrawerOpen}
              onClose={() => setSheltersDrawerOpen(false)}
              oledMode={oledMode}
              camps={camps}
              originCoords={
                userLocation
                  ? { lat: userLocation.lat, lon: userLocation.lon, label: 'Your GPS' }
                  : { lat: 20.2961, lon: 85.8245, label: 'Bhubaneswar (Sample)' }
              }
              initialOpenOnly={sheltersOpenOnly}
              onPlotRouteToCamp={(camp) => {
                setSheltersDrawerOpen(false);
                scrollToId('home');
                handleRouteToCamp(camp);
                showToast(`Safe route plotted to ${camp.name}.`);
                announce(`Safe route plotted to ${camp.name}.`);
              }}
            />
          </Suspense>

          <HelplinesDrawer
            open={helplinesDrawerOpen}
            onClose={() => setHelplinesDrawerOpen(false)}
            oledMode={oledMode}
            onAnnounce={(msg) => announce(msg)}
          />

          <SosModal
            open={sosModalOpen}
            onClose={() => setSosModalOpen(false)}
            oledMode={oledMode}
            langCode={langCode}
            prefillNote={sosPrefillNote}
            prefillStateName={sosPrefillStateName}
            userLocation={userLocation}
            sosPin={sosPin}
            locationError={locationError}
            isOnline={effectiveOnline}
            safeRoute={safeRoute}
            tickets={sosTickets}
            onMarkTicketSafe={handleMarkTicketSafe}
            onDeleteTicket={handleDeleteTicket}
            onRequestLocation={requestLocation}
            onPickOnMap={() => {
              setSosModalOpen(false);
              scrollToId('home');
              setLowBattery2D(false);
              showToast('Tap any state on the map to pick your emergency location.');
            }}
            onSubmit={handlePublicSosSubmit}
            onAnnounce={announce}
          />

          <GoogleAuthPanel
            open={googleAuthOpen}
            onClose={() => setGoogleAuthOpen(false)}
            oledMode={oledMode}
            user={platform.authUser}
            googleConfigured={platform.googleConfigured}
            onAuthChange={platform.setAuthUser}
          />

          <Suspense fallback={null}>
            <InstallModal
              open={installModalOpen}
              onClose={() => setInstallModalOpen(false)}
              oledMode={oledMode}
              canPromptInstall={canPromptInstall}
              isInstalled={isInstalled}
              isIOS={isIOS}
              onInstallPWA={triggerPwaInstall}
              onAnnounce={(msg) => announce(msg)}
            />

            <HelpBotModal
              open={botModalOpen}
              initialTab={botInitialTab}
              autoStartVoice={botAutoVoice}
              onClose={() => {
                setBotModalOpen(false);
                setBotAutoVoice(false);
              }}
              oledMode={oledMode}
              locale={locale}
              onChangeLanguage={setLangCode}
              onTriggerSos={(prefillNote) => {
                setBotModalOpen(false);
                openSosModal(prefillNote ?? '');
              }}
              onFindShelter={() => {
                setBotModalOpen(false);
                openSheltersDrawer(true);
              }}
              onAnnounce={announce}
            />
          </Suspense>

          {/* Toast feedback */}
          <AnimatePresence>
            {toast && (
              <motion.div
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 8 }}
                transition={CIVIC_SPRING}
                role="status"
                className={`fixed bottom-20 left-4 z-50 flex max-w-sm items-center gap-3 rounded-full border px-4 py-2.5 text-xs font-medium md:bottom-5 md:left-5 ${
                  toast.kind === 'err'
                    ? 'border-red-300 bg-red-50 text-[#DC2626]'
                    : oledMode
                      ? 'border-[#1E1E22] bg-[#0B0B0D] text-[#F5F5F7]'
                      : 'border-[#E5E7EB] bg-white text-[#0F172A] civic-shadow-lg'
                }`}
              >
                <span>{toast.msg}</span>
                <button
                  type="button"
                  onClick={() => setToast(null)}
                  className={mutedText}
                  aria-label="Dismiss notification"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </ErrorBoundary>
    </MotionConfig>
  );
}
