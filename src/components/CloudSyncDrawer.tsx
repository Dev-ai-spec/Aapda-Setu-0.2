import type { User } from 'firebase/auth';
import { Cloud, LogIn, LogOut, MapPin, Trash2, UploadCloud, X } from 'lucide-react';
import type { CloudReportRecord, SavedLocationRecord } from '../lib/firebase.ts';

interface CloudSyncDrawerProps {
  open: boolean;
  user: User | null;
  savedLocations: SavedLocationRecord[];
  cloudReports: CloudReportRecord[];
  busy: boolean;
  onClose: () => void;
  onSignIn: () => void;
  onSignOut: () => void;
  onDeleteLocation: (id: string) => void;
  onDeleteReport: (id: string) => void;
  onSyncLatestIncidents: () => void;
}

export default function CloudSyncDrawer({
  open,
  user,
  savedLocations,
  cloudReports,
  busy,
  onClose,
  onSignIn,
  onSignOut,
  onDeleteLocation,
  onDeleteReport,
  onSyncLatestIncidents,
}: CloudSyncDrawerProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60" role="dialog" aria-modal="true">
      <div className="flex h-full w-full max-w-md flex-col border-l border-slate-700 bg-[#131C2A] text-slate-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2">
            <Cloud className="h-4 w-4 text-sky-400" />
            <h2 className="font-display text-base font-semibold text-white">Cloud Sync</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
            aria-label="Close cloud sync panel"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {!user ? (
            <div className="border border-slate-800 bg-[#0B111A] p-5 text-center">
              <p className="text-sm font-medium text-white">Sign in to sync across devices</p>
              <p className="mt-1.5 text-xs text-slate-400">
                Save real Google Maps staging places and back up active field reports to your
                private cloud workspace.
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={onSignIn}
                className="mt-4 inline-flex items-center gap-2 bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
              >
                <LogIn className="h-3.5 w-3.5" />
                Sign in with Google
              </button>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between border border-slate-800 bg-[#0B111A] px-4 py-3">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-white">
                    {user.displayName || 'Operator'}
                  </div>
                  <div className="truncate font-mono text-[11px] text-slate-400">{user.email}</div>
                </div>
                <button
                  type="button"
                  onClick={onSignOut}
                  className="ml-3 flex shrink-0 items-center gap-1 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-800 hover:text-white"
                >
                  <LogOut className="h-3 w-3" />
                  Sign out
                </button>
              </div>

              <section>
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Saved Map Locations ({savedLocations.length})
                  </h3>
                </div>
                {savedLocations.length === 0 ? (
                  <p className="border border-slate-800 bg-[#0B111A] px-3 py-3 text-xs text-slate-500">
                    Search any real Indian city, hospital, or shelter in Google Maps and click{' '}
                    <span className="text-slate-300">Save Place to Cloud</span>.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {savedLocations.map((loc) => (
                      <div
                        key={loc.id}
                        className="flex items-start justify-between gap-3 border border-slate-800 bg-[#0B111A] px-3 py-2.5"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-xs font-medium text-white">
                            <MapPin className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                            <span className="truncate">{loc.label}</span>
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-400">
                            {loc.category}
                            {loc.notes ? ` · ${loc.notes}` : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onDeleteLocation(loc.id)}
                          className="p-1 text-slate-500 hover:text-red-400"
                          title="Remove saved place"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section>
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Cloud Field Reports ({cloudReports.length})
                  </h3>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={onSyncLatestIncidents}
                    className="flex items-center gap-1 text-[11px] font-medium text-amber-400 hover:underline disabled:opacity-50"
                  >
                    <UploadCloud className="h-3.5 w-3.5" />
                    Back up active
                  </button>
                </div>
                {cloudReports.length === 0 ? (
                  <p className="border border-slate-800 bg-[#0B111A] px-3 py-3 text-xs text-slate-500">
                    No cloud backups yet. Back up active incidents from your SQLite database with
                    one click.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {cloudReports.map((r) => (
                      <div
                        key={r.id}
                        className="flex items-start justify-between gap-3 border border-slate-800 bg-[#0B111A] px-3 py-2.5"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-xs font-medium text-white">{r.title}</div>
                          <div className="mt-0.5 text-[11px] text-slate-400">
                            {r.disasterType} · {r.severity} · {r.district}, {r.stateName}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onDeleteReport(r.id)}
                          className="p-1 text-slate-500 hover:text-red-400"
                          title="Delete cloud report"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
