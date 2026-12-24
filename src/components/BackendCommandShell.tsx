import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  ChevronDown,
  Cloud,
  Compass,
  Database,
  Globe,
  Layers,
  Map as MapIcon,
  Menu,
  Mic,
  MicOff,
  Package,
  PanelLeft,
  Plus,
  Search,
  Settings,
  ShieldAlert,
  SlidersHorizontal,
  SquarePen,
  X,
} from 'lucide-react';
import type {
  AppMode,
  AppTab,
  DisasterRecord,
  OverviewStats,
  ReliefCampRecord,
} from '../types.ts';

interface BackendCommandShellProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  appMode: AppMode;
  onChangeMode: (mode: AppMode) => void;
  lowBattery2D: boolean;
  onToggle2D: () => void;
  disasters: DisasterRecord[];
  camps: ReliefCampRecord[];
  overview: OverviewStats | null;
  activeAlertCount: number;
  user: User | null;
  quotaExceeded: boolean;
  loadError: string | null;
  onBackToPublic: () => void;
  onOpenNewIncident: () => void;
  onOpenCloudSync: () => void;
  onOpenAlerts: () => void;
  onSelectDisaster: (id: number) => void;
  onNotify: (msg: string) => void;
  children: ReactNode;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  readonly length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: {
    readonly length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionInstanceLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstanceLike;

const NAV_ITEMS: Array<{
  id: Exclude<AppTab, 'home'>;
  label: string;
  icon: typeof MapIcon;
  keywords: string[];
}> = [
  { id: 'map', label: 'Live Map', icon: MapIcon, keywords: ['map', '3d', 'route', 'globe', 'radar', 'evacuation'] },
  { id: 'incidents', label: 'Incidents', icon: AlertTriangle, keywords: ['incidents', 'disasters', 'alerts', 'table', 'list', 'deaths'] },
  { id: 'resources', label: 'Resources', icon: Package, keywords: ['resources', 'camps', 'shelters', 'beds', 'ndrf', 'inventory', 'pdf'] },
  { id: 'svg', label: 'SVG Studio', icon: Layers, keywords: ['svg', 'studio', 'vector', 'diagram', 'export'] },
  { id: 'python', label: 'SQL & Python', icon: Database, keywords: ['sql', 'python', 'database', 'db', 'query', 'schema', 'sqlite'] },
];

export default function BackendCommandShell({
  activeTab,
  onSelectTab,
  appMode,
  onChangeMode,
  lowBattery2D,
  onToggle2D,
  disasters,
  camps,
  overview,
  activeAlertCount,
  user,
  quotaExceeded,
  loadError,
  onBackToPublic,
  onOpenNewIncident,
  onOpenCloudSync,
  onOpenAlerts,
  onSelectDisaster,
  onNotify,
  children,
}: BackendCommandShellProps) {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [commandQuery, setCommandQuery] = useState('');
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [listening, setListening] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const modeMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (modeMenuRef.current && !modeMenuRef.current.contains(e.target as Node)) {
        setModeMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

  const activeDisasters = useMemo(
    () =>
      [...disasters]
        .filter((d) => d.status !== 'Resolved')
        .sort((a, b) => {
          const sevWeight = (s: string) => (s === 'Critical' ? 3 : s === 'High' ? 2 : s === 'Moderate' ? 1 : 0);
          return sevWeight(b.severity) - sevWeight(a.severity) || b.affected_count - a.affected_count;
        }),
    [disasters]
  );

  const openBedsTotal = useMemo(
    () => camps.reduce((sum, c) => sum + Math.max(0, c.capacity - c.current_occupancy), 0),
    [camps]
  );

  const totalCasualties = useMemo(
    () => disasters.reduce((sum, d) => sum + (d.casualties || 0), 0),
    [disasters]
  );

  const matches = useMemo(() => {
    const q = commandQuery.trim().toLowerCase();
    if (!q) return { views: [], disasters: [], camps: [] };

    const views = NAV_ITEMS.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.keywords.some((kw) => kw.includes(q) || q.includes(kw))
    );

    const matchedDisasters = disasters
      .filter(
        (d) =>
          d.title.toLowerCase().includes(q) ||
          d.district.toLowerCase().includes(q) ||
          (d.state_name || '').toLowerCase().includes(q) ||
          d.disaster_type.toLowerCase().includes(q)
      )
      .slice(0, 5);

    const matchedCamps = camps
      .filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          (c.state_name || '').toLowerCase().includes(q)
      )
      .slice(0, 4);

    return { views, disasters: matchedDisasters, camps: matchedCamps };
  }, [commandQuery, disasters, camps]);

  const hasMatches =
    matches.views.length > 0 || matches.disasters.length > 0 || matches.camps.length > 0;

  const focusSearch = () => {
    onSelectTab('home');
    setMobileMenuOpen(false);
    window.setTimeout(() => {
      inputRef.current?.focus();
    }, 60);
  };

  const handleCommandSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!commandQuery.trim()) {
      onSelectTab('map');
      return;
    }
    if (matches.views[0]) {
      onSelectTab(matches.views[0].id);
      setCommandQuery('');
      return;
    }
    if (matches.disasters[0]) {
      onSelectDisaster(matches.disasters[0].disaster_id);
      onSelectTab('map');
      setCommandQuery('');
      return;
    }
    if (matches.camps[0]) {
      onSelectTab('resources');
      setCommandQuery('');
      return;
    }
    onNotify('No matching view, incident, or relief camp found.');
  };

  const handleToggleVoice = () => {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const w = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) {
      onNotify('Voice input is not supported in this browser.');
      return;
    }
    try {
      const rec = new Ctor();
      rec.lang = 'en-IN';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (ev) => {
        const text = ev.results[0]?.[0]?.transcript?.trim();
        if (text) {
          setCommandQuery(text);
          inputRef.current?.focus();
        }
      };
      rec.onerror = () => {
        setListening(false);
        onNotify('Could not hear voice input. Try typing your command.');
      };
      rec.onend = () => setListening(false);
      recognitionRef.current = rec;
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
      onNotify('Microphone permission was denied.');
    }
  };

  const currentModeLabel = lowBattery2D
    ? '2D Battery Saver'
    : appMode === 'sos'
      ? 'Pin SOS Mode'
      : 'Live Telemetry';

  const displayName = user?.displayName || user?.email?.split('@')[0] || 'Operations Desk';
  const displaySubtitle = user ? 'Cloud synced' : 'Local workspace';
  const initials = displayName
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const renderSidebarContent = (collapsed: boolean) => (
    <div className="flex h-full flex-col bg-[#111114] text-[#D4D4D8] select-none">
      {/* Top Brand + Search + Collapse */}
      <div className={`flex h-14 shrink-0 items-center ${collapsed ? 'justify-center px-2' : 'justify-between px-3.5'}`}>
        {!collapsed && (
          <button
            type="button"
            onClick={() => onSelectTab('home')}
            className="flex min-w-0 items-center gap-2.5 text-left text-white transition-opacity hover:opacity-90"
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#1D2A5C]/80 text-[#7AA2FF]">
              <ShieldAlert className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="truncate text-[14px] font-medium tracking-tight">Aapada Setu</span>
          </button>
        )}

        <div className="flex items-center gap-0.5">
          {!collapsed && (
            <button
              type="button"
              onClick={focusSearch}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[#9A9AA6] transition-colors hover:bg-white/[0.06] hover:text-white"
              title="Search workspace"
              aria-label="Search workspace"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (mobileMenuOpen) setMobileMenuOpen(false);
              else setSidebarOpen((v) => !v);
            }}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#9A9AA6] transition-colors hover:bg-white/[0.06] hover:text-white"
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            <PanelLeft className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Primary Launcher Pill */}
      <div className={`px-2.5 pb-1 ${collapsed ? 'flex justify-center' : ''}`}>
        <button
          type="button"
          onClick={() => {
            onSelectTab('home');
            setMobileMenuOpen(false);
          }}
          className={`flex items-center gap-2.5 rounded-xl text-[13px] font-medium transition-colors whitespace-nowrap ${
            collapsed ? 'h-9 w-9 justify-center' : 'w-full px-3 py-2'
          } ${
            activeTab === 'home'
              ? 'bg-white/[0.09] text-white'
              : 'text-[#C4C4CE] hover:bg-white/[0.05] hover:text-white'
          }`}
          title="Command hub"
        >
          <Compass className="h-4 w-4 shrink-0 text-[#9DB6FF]" aria-hidden="true" />
          {!collapsed && <span className="truncate">Command hub</span>}
        </button>
      </div>

      {/* Core Workspace Views */}
      <nav className="mt-1 space-y-0.5 px-2.5" aria-label="Backend workspace navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectTab(item.id);
                setMobileMenuOpen(false);
              }}
              className={`flex items-center justify-between gap-2.5 rounded-xl text-[13px] transition-colors whitespace-nowrap ${
                collapsed ? 'mx-auto h-9 w-9 justify-center' : 'w-full px-3 py-2'
              } ${
                active
                  ? 'bg-white/[0.08] font-medium text-white'
                  : 'font-normal text-[#A8A8B3] hover:bg-white/[0.045] hover:text-white'
              }`}
              title={item.label}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </span>
              {!collapsed && item.id === 'incidents' && activeDisasters.length > 0 && (
                <span className="text-[11px] font-mono tabular-nums text-[#7C7C88]">
                  {activeDisasters.length}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Workspace Actions */}
      {!collapsed && (
        <div className="mt-5 px-2.5">
          <div className="px-3 pb-1.5 text-[11px] font-medium text-[#7C7C88]">Actions</div>
          <div className="space-y-0.5">
            <button
              type="button"
              onClick={() => {
                onOpenNewIncident();
                setMobileMenuOpen(false);
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] text-[#A8A8B3] transition-colors hover:bg-white/[0.045] hover:text-white"
            >
              <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate">Log incident</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onOpenCloudSync();
                setMobileMenuOpen(false);
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] text-[#A8A8B3] transition-colors hover:bg-white/[0.045] hover:text-white"
            >
              <Cloud className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{user ? 'Cloud sync' : 'Sign in & sync'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onOpenAlerts();
                setMobileMenuOpen(false);
              }}
              className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-[13px] text-[#A8A8B3] transition-colors hover:bg-white/[0.045] hover:text-white"
            >
              <span className="flex items-center gap-2.5 truncate">
                <Bell className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">Alert signals</span>
              </span>
              {activeAlertCount > 0 && (
                <span className="text-[11px] font-mono tabular-nums text-[#7C7C88]">
                  {activeAlertCount}
                </span>
              )}
            </button>
          </div>
        </div>
      )}

      {/* Scrollable Active Incidents List (mirrors the screenshot's history feed) */}
      {!collapsed ? (
        <div className="mt-5 flex min-h-0 flex-1 flex-col px-2.5">
          <div className="flex items-center justify-between px-3 pb-1.5">
            <span className="text-[11px] font-medium text-[#7C7C88]">Active</span>
            <button
              type="button"
              onClick={() => {
                onSelectTab('incidents');
                setMobileMenuOpen(false);
              }}
              className="rounded-md p-1 text-[#7C7C88] transition-colors hover:bg-white/[0.06] hover:text-white"
              title="Filter all incidents"
              aria-label="Filter all incidents"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="backend-sidebar-scroll flex-1 space-y-0.5 overflow-y-auto pr-1 pb-3">
            {activeDisasters.length === 0 ? (
              <div className="px-3 py-3 text-[12px] text-[#6B6B76]">
                No active incidents logged.
              </div>
            ) : (
              activeDisasters.slice(0, 18).map((d) => (
                <button
                  key={d.disaster_id}
                  type="button"
                  onClick={() => {
                    onSelectDisaster(d.disaster_id);
                    onSelectTab('map');
                    setMobileMenuOpen(false);
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-left text-[12.5px] text-[#B4B4BE] transition-colors hover:bg-white/[0.05] hover:text-white"
                  title={`${d.title} · ${d.district}`}
                >
                  <span className="truncate">{d.title}</span>
                </button>
              ))
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1" />
      )}

      {/* Pinned Operator Footer */}
      <div className="shrink-0 border-t border-white/[0.05] p-2.5">
        <div className={`flex items-center ${collapsed ? 'justify-center' : 'justify-between gap-2 px-1.5 py-1'}`}>
          <button
            type="button"
            onClick={() => {
              onOpenCloudSync();
              setMobileMenuOpen(false);
            }}
            className="flex min-w-0 items-center gap-2.5 text-left transition-opacity hover:opacity-90"
            title="Workspace account"
          >
            {user?.photoURL && !avatarFailed ? (
              <img
                src={user.photoURL}
                alt={displayName}
                referrerPolicy="no-referrer"
                onError={() => setAvatarFailed(true)}
                className="h-8 w-8 shrink-0 rounded-full object-cover"
              />
            ) : (
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#3A5A8C] text-[11px] font-semibold text-white">
                {initials}
              </span>
            )}
            {!collapsed && (
              <span className="min-w-0">
                <span className="block truncate text-[12.5px] font-medium text-white">
                  {displayName}
                </span>
                <span className="block truncate text-[11px] text-[#7C7C88]">
                  {displaySubtitle}
                </span>
              </span>
            )}
          </button>

          {!collapsed && (
            <button
              type="button"
              onClick={onBackToPublic}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#8D8D99] transition-colors hover:bg-white/[0.06] hover:text-white"
              title="Return to public view"
              aria-label="Return to public view"
            >
              <Settings className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen overflow-hidden bg-[#0B0B0E] text-white">
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={`hidden shrink-0 border-r border-white/[0.06] transition-[width] duration-200 ease-out md:block ${
          sidebarOpen ? 'w-[252px]' : 'w-[68px]'
        }`}
      >
        {renderSidebarContent(!sidebarOpen)}
      </aside>

      {/* Mobile Slide-Over Sidebar */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileMenuOpen(false)}
              className="fixed inset-0 z-40 bg-black/70 md:hidden"
            />
            <motion.aside
              initial={{ x: -268 }}
              animate={{ x: 0 }}
              exit={{ x: -268 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="fixed inset-y-0 left-0 z-50 w-[264px] border-r border-white/[0.07] md:hidden"
            >
              {renderSidebarContent(false)}
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      {/* Main Content Stage */}
      <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden bg-[#0B0B0E]">
        {quotaExceeded && (
          <div className="z-30 shrink-0 border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-xs text-amber-900">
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

        {/* Subtle Floating Top Bar */}
        <header
          className={`z-20 flex h-14 shrink-0 items-center justify-between px-4 sm:px-5 ${
            activeTab === 'home'
              ? 'absolute inset-x-0 top-0 bg-transparent'
              : 'border-b border-white/[0.06] bg-[#0B0B0E]'
          }`}
        >
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-[#B4B4BE] hover:bg-white/[0.06] hover:text-white md:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>

            {activeTab !== 'home' && (
              <div className="flex min-w-0 items-center gap-2 text-[13px] whitespace-nowrap">
                <button
                  type="button"
                  onClick={() => onSelectTab('home')}
                  className="text-[#8E8E9B] transition-colors hover:text-white"
                >
                  Workspace
                </button>
                <span className="text-[#4B4B55]" aria-hidden="true">/</span>
                <span className="truncate font-medium text-white">
                  {NAV_ITEMS.find((i) => i.id === activeTab)?.label || 'Overview'}
                </span>
              </div>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onBackToPublic}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/[0.1] bg-[#18181D] px-3.5 text-[12.5px] font-medium text-[#E4E4E7] transition-colors hover:border-white/[0.22] hover:bg-[#222229] whitespace-nowrap shrink-0"
            >
              <Globe className="h-3.5 w-3.5 text-[#9DB6FF]" aria-hidden="true" />
              Public view
            </button>
            <button
              type="button"
              onClick={onOpenNewIncident}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-white/[0.08] bg-[#18181D] text-[#D4D4D8] transition-colors hover:border-white/[0.2] hover:text-white"
              title="Log new incident"
              aria-label="Log new incident"
            >
              <SquarePen className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </header>

        {loadError && (
          <div className="z-20 shrink-0 border-b border-red-500/30 bg-[#1A0D0E] px-5 py-2 text-xs text-red-300">
            {loadError}
          </div>
        )}

        {/* Active View Surface */}
        <main className="relative min-h-0 flex-1 overflow-hidden">
          {activeTab === 'home' ? (
            <div className="backend-ambient-canvas flex h-full w-full flex-col items-center justify-center overflow-y-auto px-5 py-16">
              <div className="flex w-full max-w-[680px] flex-col items-center">
                <motion.h1
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                  className="text-center text-[clamp(1.75rem,3vw,2.3rem)] font-medium tracking-[-0.02em] text-white text-balance"
                >
                  Where should we start?
                </motion.h1>

                <motion.p
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.28, delay: 0.04, ease: [0.22, 1, 0.36, 1] }}
                  className="mt-2 text-center text-[13px] text-[#8E8E9B] tabular-nums"
                >
                  {activeDisasters.length} active incidents
                  <span className="mx-2 text-[#45454F]" aria-hidden="true">·</span>
                  {camps.length} relief camps
                  <span className="mx-2 text-[#45454F]" aria-hidden="true">·</span>
                  {openBedsTotal.toLocaleString('en-IN')} open beds
                  {totalCasualties > 0 && (
                    <>
                      <span className="mx-2 text-[#45454F]" aria-hidden="true">·</span>
                      {totalCasualties.toLocaleString('en-IN')} casualties
                    </>
                  )}
                  {overview && overview.total_affected > 0 && (
                    <>
                      <span className="mx-2 text-[#45454F]" aria-hidden="true">·</span>
                      {overview.total_affected.toLocaleString('en-IN')} affected
                    </>
                  )}
                </motion.p>

                {/* Centered Command Bar (matching reference pill geometry) */}
                <form
                  onSubmit={handleCommandSubmit}
                  className="relative mt-7 w-full"
                  role="search"
                  aria-label="Backend command search"
                >
                  <div className="flex h-[56px] w-full items-center gap-2 rounded-full border border-white/[0.09] bg-[#18181D]/95 px-2.5 shadow-[0_24px_64px_-24px_rgba(0,0,0,0.85)] transition-colors focus-within:border-[#4C68C9]/70">
                    <button
                      type="button"
                      onClick={onOpenNewIncident}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#B4B4BE] transition-colors hover:bg-white/[0.08] hover:text-white"
                      title="Log incident"
                      aria-label="Log incident"
                    >
                      <Plus className="h-4.5 w-4.5" aria-hidden="true" />
                    </button>

                    <input
                      ref={inputRef}
                      type="text"
                      value={commandQuery}
                      onChange={(e) => setCommandQuery(e.target.value)}
                      placeholder="Search incidents, shelters, or jump to SQL"
                      className="min-w-0 flex-1 bg-transparent px-1 text-[14px] text-white placeholder-[#7F7F8C] focus:outline-none"
                    />

                    {commandQuery && (
                      <button
                        type="button"
                        onClick={() => setCommandQuery('')}
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#7F7F8C] hover:bg-white/[0.08] hover:text-white"
                        aria-label="Clear search"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}

                    {/* Inline Mode Selector Dropdown */}
                    <div ref={modeMenuRef} className="relative hidden shrink-0 sm:block">
                      <button
                        type="button"
                        onClick={() => setModeMenuOpen((v) => !v)}
                        className="flex h-8 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium text-[#D4D4DC] transition-colors hover:bg-white/[0.07] hover:text-white whitespace-nowrap"
                        aria-haspopup="menu"
                        aria-expanded={modeMenuOpen}
                      >
                        <span>{currentModeLabel}</span>
                        <ChevronDown className="h-3.5 w-3.5 text-[#8E8E9B]" aria-hidden="true" />
                      </button>

                      <AnimatePresence>
                        {modeMenuOpen && (
                          <motion.div
                            initial={{ opacity: 0, y: 6, scale: 0.98 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, y: 4, scale: 0.98 }}
                            transition={{ duration: 0.14 }}
                            role="menu"
                            className="absolute right-0 bottom-11 z-40 w-48 rounded-2xl border border-white/[0.09] bg-[#18181D] p-1.5 shadow-[0_18px_48px_-12px_rgba(0,0,0,0.8)]"
                          >
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                if (lowBattery2D) onToggle2D();
                                onChangeMode('command');
                                setModeMenuOpen(false);
                              }}
                              className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-[12.5px] transition-colors ${
                                appMode === 'command' && !lowBattery2D
                                  ? 'bg-white/[0.09] text-white'
                                  : 'text-[#B4B4BE] hover:bg-white/[0.05] hover:text-white'
                              }`}
                            >
                              <span>Live Telemetry</span>
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                if (lowBattery2D) onToggle2D();
                                onChangeMode('sos');
                                onSelectTab('map');
                                setModeMenuOpen(false);
                              }}
                              className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-[12.5px] transition-colors ${
                                appMode === 'sos' && !lowBattery2D
                                  ? 'bg-white/[0.09] text-white'
                                  : 'text-[#B4B4BE] hover:bg-white/[0.05] hover:text-white'
                              }`}
                            >
                              <span>Pin SOS Mode</span>
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                onToggle2D();
                                setModeMenuOpen(false);
                              }}
                              className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-[12.5px] transition-colors ${
                                lowBattery2D
                                  ? 'bg-white/[0.09] text-white'
                                  : 'text-[#B4B4BE] hover:bg-white/[0.05] hover:text-white'
                              }`}
                            >
                              <span>2D Battery Saver</span>
                              <span className="text-[11px] text-[#7F7F8C]">
                                {lowBattery2D ? 'On' : 'Off'}
                              </span>
                            </button>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>

                    <button
                      type="button"
                      onClick={handleToggleVoice}
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors ${
                        listening
                          ? 'bg-[#284299] text-white'
                          : 'text-[#B4B4BE] hover:bg-white/[0.08] hover:text-white'
                      }`}
                      title={listening ? 'Stop voice search' : 'Voice search'}
                      aria-label={listening ? 'Stop voice search' : 'Voice search'}
                    >
                      {listening ? (
                        <MicOff className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Mic className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>

                  {/* Live Matching Results Panel */}
                  <AnimatePresence>
                    {commandQuery.trim().length > 0 && (
                      <motion.div
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 4 }}
                        transition={{ duration: 0.14 }}
                        className="absolute inset-x-0 top-[66px] z-30 max-h-[300px] overflow-y-auto rounded-2xl border border-white/[0.09] bg-[#141418]/98 p-2 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.9)]"
                      >
                        {!hasMatches ? (
                          <div className="px-3 py-4 text-center text-[13px] text-[#7F7F8C]">
                            No matches for &ldquo;{commandQuery.trim()}&rdquo;
                          </div>
                        ) : (
                          <div className="space-y-1">
                            {matches.views.map((v) => {
                              const Icon = v.icon;
                              return (
                                <button
                                  key={v.id}
                                  type="button"
                                  onClick={() => {
                                    onSelectTab(v.id);
                                    setCommandQuery('');
                                  }}
                                  className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-[13px] text-[#E4E4E7] hover:bg-white/[0.06]"
                                >
                                  <span className="flex items-center gap-2.5">
                                    <Icon className="h-4 w-4 text-[#9DB6FF]" aria-hidden="true" />
                                    <span>{v.label}</span>
                                  </span>
                                  <ArrowUpRight className="h-3.5 w-3.5 text-[#7F7F8C]" aria-hidden="true" />
                                </button>
                              );
                            })}
                            {matches.disasters.map((d) => (
                              <button
                                key={d.disaster_id}
                                type="button"
                                onClick={() => {
                                  onSelectDisaster(d.disaster_id);
                                  onSelectTab('map');
                                  setCommandQuery('');
                                }}
                                className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-[13px] text-[#D4D4DC] hover:bg-white/[0.06]"
                              >
                                <span className="truncate">{d.title}</span>
                                <span className="shrink-0 text-[11.5px] text-[#7F7F8C]">
                                  {d.severity} · {d.district}
                                </span>
                              </button>
                            ))}
                            {matches.camps.map((c) => (
                              <button
                                key={c.camp_id}
                                type="button"
                                onClick={() => {
                                  onSelectTab('resources');
                                  setCommandQuery('');
                                }}
                                className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-[13px] text-[#D4D4DC] hover:bg-white/[0.06]"
                              >
                                <span className="truncate">{c.name}</span>
                                <span className="shrink-0 text-[11.5px] font-mono tabular-nums text-[#7F7F8C]">
                                  {Math.max(0, c.capacity - c.current_occupancy).toLocaleString('en-IN')} beds
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </form>

                {/* Quiet Quick-Launch Row */}
                <div className="mt-6 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-[12.5px] text-[#8E8E9B]">
                  <button
                    type="button"
                    onClick={() => onSelectTab('map')}
                    className="transition-colors hover:text-white whitespace-nowrap"
                  >
                    Open 3D map
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectTab('incidents')}
                    className="transition-colors hover:text-white whitespace-nowrap"
                  >
                    Review incidents
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectTab('resources')}
                    className="transition-colors hover:text-white whitespace-nowrap"
                  >
                    Shelter capacity
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectTab('python')}
                    className="transition-colors hover:text-white whitespace-nowrap"
                  >
                    Run SQL query
                  </button>
                </div>
              </div>
            </div>
          ) : (
            children
          )}
        </main>
      </div>
    </div>
  );
}
