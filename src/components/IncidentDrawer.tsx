import { useEffect, useState } from 'react';
import { AlertTriangle, Shield, Tent, X } from 'lucide-react';
import type {
  DisasterDetailResponse,
  IncidentStatus,
  NdrfTeamRecord,
} from '../types.ts';
import { HAZARD_COLORS, SEVERITY_COLORS } from './indiaGeo.ts';

interface IncidentDrawerProps {
  disasterId: number | null;
  teams: NdrfTeamRecord[];
  onClose: () => void;
  onMutated: (msg: string) => void;
}

const STATUS_OPTIONS: IncidentStatus[] = ['Active', 'Monitoring', 'Contained', 'Resolved'];

export default function IncidentDrawer({
  disasterId,
  teams,
  onClose,
  onMutated,
}: IncidentDrawerProps) {
  const [detail, setDetail] = useState<DisasterDetailResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dispatchTeamId, setDispatchTeamId] = useState<string>('');
  const [missionNotes, setMissionNotes] = useState('');
  const [busy, setBusy] = useState(false);

  const loadDetail = async (id: number) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/disasters/${id}`);
      if (!res.ok) throw new Error('Could not load incident record.');
      const data = (await res.json()) as DisasterDetailResponse;
      setDetail(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load details.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!disasterId) {
      setDetail(null);
      return;
    }
    void loadDetail(disasterId);
  }, [disasterId]);

  if (!disasterId) return null;

  const availableTeams = teams.filter((t) => t.availability !== 'Deployed');

  const handleStatusChange = async (status: IncidentStatus) => {
    if (!detail) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/disasters/${detail.disaster.disaster_id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error('Failed to update status.');
      await loadDetail(detail.disaster.disaster_id);
      onMutated(`Status updated to ${status}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleDispatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !dispatchTeamId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/deployments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          disaster_id: detail.disaster.disaster_id,
          team_id: Number(dispatchTeamId),
          mission_notes: missionNotes.trim() || 'Immediate field support requested.',
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Dispatch failed.');
      }
      setDispatchTeamId('');
      setMissionNotes('');
      await loadDetail(detail.disaster.disaster_id);
      onMutated('NDRF battalion dispatched.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Dispatch failed.');
    } finally {
      setBusy(false);
    }
  };

  const d = detail?.disaster;

  return (
    <aside
      className="fixed top-[60px] right-0 bottom-0 z-30 flex w-full max-w-[420px] flex-col border-l border-slate-700/80 bg-[#131C2A] shadow-2xl"
      aria-label="Incident inspector"
    >
      <div className="flex items-start justify-between gap-3 border-b border-slate-800 px-5 py-4">
        <div className="min-w-0">
          {d ? (
            <>
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <span
                  className="font-semibold"
                  style={{ color: HAZARD_COLORS[d.disaster_type] || '#F59E0B' }}
                >
                  {d.disaster_type}
                </span>
                <span aria-hidden="true">·</span>
                <span
                  className="font-semibold"
                  style={{ color: SEVERITY_COLORS[d.severity] || '#F59E0B' }}
                >
                  {d.severity}
                </span>
                <span aria-hidden="true">·</span>
                <span>{d.state_name}</span>
              </div>
              <h2 className="mt-1 font-display text-lg font-semibold leading-snug text-white">
                {d.title}
              </h2>
            </>
          ) : (
            <h2 className="font-display text-lg font-semibold text-white">Incident Inspector</h2>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 text-slate-400 transition-colors hover:bg-slate-800 hover:text-white shrink-0"
          aria-label="Close inspector"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-5 py-4">
        {loading && !d && <p className="text-sm text-slate-400">Loading incident record…</p>}
        {error && (
          <div className="mb-4 border border-red-500/40 bg-red-950/40 px-3 py-2 text-xs text-red-200">
            {error}
          </div>
        )}

        {detail && d && (
          <div className="space-y-6">
            <p className="text-sm leading-relaxed text-slate-300">{d.summary}</p>

            {/* Key metrics strip */}
            <div className="grid grid-cols-3 gap-3 border-y border-slate-800 py-3 font-mono tabular-nums">
              <div>
                <div className="text-[11px] text-slate-400">Affected</div>
                <div className="mt-0.5 text-base font-semibold text-white">
                  {d.affected_count.toLocaleString('en-IN')}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Casualties</div>
                <div className="mt-0.5 text-base font-semibold text-white">{d.casualties}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Seismic</div>
                <div className="mt-0.5 text-base font-semibold text-amber-400">
                  {detail.state.seismic_zone}
                </div>
              </div>
            </div>

            <div className="text-xs text-slate-400 font-mono tabular-nums">
              District: <span className="text-slate-200">{d.district}</span> · Coordinates:{' '}
              <span className="text-slate-200">
                {d.lat.toFixed(2)}°N, {d.lon.toFixed(2)}°E
              </span>
            </div>

            {/* Status transitions */}
            <div>
              <h3 className="text-xs font-semibold text-slate-300">Update Status</h3>
              <div className="mt-2 grid grid-cols-4 gap-1 bg-[#0B111A] p-1">
                {STATUS_OPTIONS.map((st) => (
                  <button
                    key={st}
                    type="button"
                    disabled={busy}
                    onClick={() => handleStatusChange(st)}
                    className={`py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      d.status === st
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            {/* Deployed NDRF battalions */}
            <div>
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-300">
                <Shield className="h-3.5 w-3.5 text-sky-400" />
                NDRF Deployments ({detail.deployments.length})
              </div>
              {detail.deployments.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">No NDRF units assigned yet.</p>
              ) : (
                <ul className="mt-2 divide-y divide-slate-800/80 border border-slate-800">
                  {detail.deployments.map((dp) => (
                    <li key={dp.deployment_id} className="px-3 py-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-white">
                          {dp.battalion_code}
                        </span>
                        <span className="text-sky-400">{dp.mission_status}</span>
                      </div>
                      <div className="mt-0.5 text-slate-400">
                        {dp.base_city} · {dp.personnel_count} personnel
                      </div>
                      <div className="mt-1 text-slate-300">{dp.mission_notes}</div>
                    </li>
                  ))}
                </ul>
              )}

              {availableTeams.length > 0 && d.status !== 'Resolved' && (
                <form onSubmit={handleDispatch} className="mt-3 space-y-2 border-t border-slate-800 pt-3">
                  <select
                    value={dispatchTeamId}
                    onChange={(e) => setDispatchTeamId(e.target.value)}
                    className="w-full border border-slate-700 bg-[#0B111A] px-2.5 py-2 text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
                    aria-label="Select NDRF battalion to dispatch"
                  >
                    <option value="">Dispatch available NDRF unit…</option>
                    {availableTeams.map((t) => (
                      <option key={t.team_id} value={t.team_id}>
                        {t.battalion_code} — {t.base_city} ({t.availability})
                      </option>
                    ))}
                  </select>
                  {dispatchTeamId && (
                    <>
                      <input
                        type="text"
                        value={missionNotes}
                        onChange={(e) => setMissionNotes(e.target.value)}
                        placeholder="Mission objective (optional)"
                        className="w-full border border-slate-700 bg-[#0B111A] px-2.5 py-1.5 text-xs text-slate-100 focus:border-amber-500 focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={busy}
                        className="w-full bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-amber-400 disabled:opacity-50"
                      >
                        Dispatch Battalion
                      </button>
                    </>
                  )}
                </form>
              )}
            </div>

            {/* Linked relief camps */}
            <div>
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-300">
                <Tent className="h-3.5 w-3.5 text-emerald-400" />
                Linked Relief Camps ({detail.camps.length})
              </div>
              {detail.camps.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">No relief camps linked to this incident.</p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {detail.camps.map((c) => {
                    const pct = Math.min(100, Math.round((c.current_occupancy / c.capacity) * 100));
                    return (
                      <li key={c.camp_id} className="border border-slate-800 px-3 py-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-white">{c.name}</span>
                          <span className="font-mono text-slate-300 tabular-nums">{pct}%</span>
                        </div>
                        <div className="mt-1.5 h-1.5 w-full bg-slate-800">
                          <div
                            className={`h-full ${pct >= 85 ? 'bg-red-500' : 'bg-emerald-500'}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <div className="mt-1 text-slate-400 tabular-nums">
                          {c.current_occupancy.toLocaleString('en-IN')} / {c.capacity.toLocaleString('en-IN')} sheltered · {c.coordinator_name}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {/* Active advisories */}
            <div>
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-300">
                <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
                Issued Advisories ({detail.alerts.length})
              </div>
              {detail.alerts.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">No bulletins issued.</p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {detail.alerts.map((a) => (
                    <li key={a.alert_id} className="border border-slate-800 px-3 py-2 text-xs">
                      <div className="flex items-center gap-2 text-[11px] font-medium">
                        <span className="text-slate-200">{a.agency}</span>
                        <span aria-hidden="true" className="text-slate-600">·</span>
                        <span
                          className={
                            a.level === 'Red'
                              ? 'text-red-400'
                              : a.level === 'Orange'
                                ? 'text-amber-400'
                                : 'text-yellow-300'
                          }
                        >
                          {a.level} Alert
                        </span>
                        <span aria-hidden="true" className="text-slate-600">·</span>
                        <span className="text-slate-400">{a.is_active ? 'Active' : 'Archived'}</span>
                      </div>
                      <p className="mt-1 text-slate-300">{a.message}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
