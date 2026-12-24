import { useMemo, useState } from 'react';
import { Download, Eye, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import type {
  AlertRecord,
  DisasterRecord,
  IncidentStatus,
  OverviewStats,
  StateRecord,
} from '../types.ts';
import { HAZARD_COLORS, SEVERITY_COLORS } from './indiaGeo.ts';

interface IncidentsViewProps {
  disasters: DisasterRecord[];
  alerts: AlertRecord[];
  states: StateRecord[];
  overview: OverviewStats | null;
  onInspect: (id: number) => void;
  onEdit: (d: DisasterRecord) => void;
  onCreate: () => void;
  onMutated: (msg: string) => void;
}

function escapeCsvCell(val: string | number | null | undefined): string {
  const s = String(val ?? '');
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export default function IncidentsView({
  disasters,
  alerts,
  states,
  overview,
  onInspect,
  onEdit,
  onCreate,
  onMutated,
}: IncidentsViewProps) {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('All');
  const [severityFilter, setSeverityFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [stateFilter, setStateFilter] = useState('All');
  const [busyId, setBusyId] = useState<number | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<number | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return disasters.filter((d) => {
      if (typeFilter !== 'All' && d.disaster_type !== typeFilter) return false;
      if (severityFilter !== 'All' && d.severity !== severityFilter) return false;
      if (statusFilter !== 'All' && d.status !== statusFilter) return false;
      if (stateFilter !== 'All' && String(d.state_id) !== stateFilter) return false;
      if (
        q &&
        !d.title.toLowerCase().includes(q) &&
        !d.district.toLowerCase().includes(q) &&
        !(d.state_name || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [disasters, search, typeFilter, severityFilter, statusFilter, stateFilter]);

  const activeAlerts = useMemo(() => alerts.filter((a) => a.is_active === 1), [alerts]);

  const handleQuickStatus = async (id: number, status: IncidentStatus) => {
    setBusyId(id);
    try {
      const res = await fetch(`/api/disasters/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not update incident status.');
      onMutated(`Incident marked ${status}.`);
    } catch (err) {
      onMutated(err instanceof Error ? err.message : 'Network error updating incident.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id: number) => {
    setBusyId(id);
    try {
      const res = await fetch(`/api/disasters/${id}`, { method: 'DELETE' });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not delete incident.');
      setDeleteConfirmId(null);
      onMutated('Incident deleted from SQLite.');
    } catch (err) {
      onMutated(err instanceof Error ? err.message : 'Network error deleting incident.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleAlert = async (alert: AlertRecord) => {
    try {
      const res = await fetch(`/api/alerts/${alert.alert_id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_active: alert.is_active ? 0 : 1 }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not update advisory.');
      onMutated(alert.is_active ? 'Advisory archived.' : 'Advisory reactivated.');
    } catch (err) {
      onMutated(err instanceof Error ? err.message : 'Network error updating advisory.');
    }
  };

  const handleExportCsv = () => {
    const header = [
      'ID',
      'Title',
      'Type',
      'Severity',
      'Status',
      'State',
      'District',
      'Latitude',
      'Longitude',
      'Affected',
      'Casualties',
      'Reported At',
    ];
    const rows = filtered.map((d) =>
      [
        d.disaster_id,
        d.title,
        d.disaster_type,
        d.severity,
        d.status,
        d.state_name,
        d.district,
        d.lat,
        d.lon,
        d.affected_count,
        d.casualties,
        d.reported_at,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
    const csv = [header.join(','), ...rows].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aapdasetu-incidents-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mx-auto w-full max-w-[1360px] space-y-8 px-6 py-8">
      {/* Header & Summary */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800 pb-6">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-white">
            Incidents & Alerts
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Live SQLite incident register with state foreign keys, status workflows, and agency advisories.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="flex items-center gap-1.5 border border-slate-700 bg-[#131318] px-3.5 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-slate-500 hover:text-white whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            Download CSV
          </button>
          <button
            type="button"
            onClick={onCreate}
            className="flex items-center gap-1.5 bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-amber-400 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            New Incident
          </button>
        </div>
      </div>

      {/* Flat single-elevation KPI strip */}
      <div className="grid grid-cols-2 gap-6 border-b border-slate-800 pb-6 sm:grid-cols-4 font-mono tabular-nums">
        <div>
          <div className="font-sans text-xs text-slate-400">Active Incidents</div>
          <div className="mt-1 text-2xl font-semibold text-white">
            {overview?.active_incidents ?? 0}
          </div>
          <div className="mt-0.5 font-sans text-xs text-red-400">
            {overview?.critical_incidents ?? 0} critical priority
          </div>
        </div>
        <div>
          <div className="font-sans text-xs text-slate-400">Total Affected</div>
          <div className="mt-1 text-2xl font-semibold text-white">
            {(overview?.total_affected ?? 0).toLocaleString('en-IN')}
          </div>
          <div className="mt-0.5 font-sans text-xs text-slate-400">across open events</div>
        </div>
        <div>
          <div className="font-sans text-xs text-slate-400">Active Alerts</div>
          <div className="mt-1 text-2xl font-semibold text-amber-400">
            {activeAlerts.length}
          </div>
          <div className="mt-0.5 font-sans text-xs text-slate-400">IMD, CWC, NDMA, INCOIS</div>
        </div>
        <div>
          <div className="font-sans text-xs text-slate-400">Records Shown</div>
          <div className="mt-1 text-2xl font-semibold text-white">
            {filtered.length}
            <span className="text-sm font-normal text-slate-500"> / {disasters.length}</span>
          </div>
          <div className="mt-0.5 font-sans text-xs text-slate-400">matching filters</div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search title, district, or state..."
            className="w-full border border-slate-700 bg-[#131318] py-2 pr-3 pl-9 text-sm text-white placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
          />
        </div>
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="border border-slate-700 bg-[#131318] px-3 py-2 text-xs text-slate-200 focus:border-amber-500 focus:outline-none"
          aria-label="Filter by hazard type"
        >
          <option value="All">All Types</option>
          {['Flood', 'Cyclone', 'Earthquake', 'Landslide', 'Heatwave', 'Drought', 'Industrial'].map(
            (t) => (
              <option key={t} value={t}>
                {t}
              </option>
            )
          )}
        </select>
        <select
          value={severityFilter}
          onChange={(e) => setSeverityFilter(e.target.value)}
          className="border border-slate-700 bg-[#131318] px-3 py-2 text-xs text-slate-200 focus:border-amber-500 focus:outline-none"
          aria-label="Filter by severity"
        >
          <option value="All">All Severities</option>
          {['Critical', 'High', 'Moderate', 'Low'].map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="border border-slate-700 bg-[#131318] px-3 py-2 text-xs text-slate-200 focus:border-amber-500 focus:outline-none"
          aria-label="Filter by status"
        >
          <option value="All">All Statuses</option>
          {['Active', 'Monitoring', 'Contained', 'Resolved'].map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <select
          value={stateFilter}
          onChange={(e) => setStateFilter(e.target.value)}
          className="border border-slate-700 bg-[#131318] px-3 py-2 text-xs text-slate-200 focus:border-amber-500 focus:outline-none"
          aria-label="Filter by state"
        >
          <option value="All">All States</option>
          {states.map((st) => (
            <option key={st.state_id} value={st.state_id}>
              {st.name}
            </option>
          ))}
        </select>
      </div>

      {/* High-density Incidents Table */}
      <div className="overflow-x-auto border border-slate-800 bg-[#131318]">
        <table className="w-full min-w-[860px] border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-white/[0.07] bg-[#131318] text-xs font-medium text-[#A8A8B3]">
              <th className="px-4 py-3">Incident</th>
              <th className="px-4 py-3">Type</th>
              <th className="px-4 py-3">Severity</th>
              <th className="px-4 py-3">Location</th>
              <th className="px-4 py-3 text-right">Affected</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-12 text-center text-sm text-slate-400">
                  No disaster records match your current filters.
                </td>
              </tr>
            ) : (
              filtered.map((d) => (
                <tr key={d.disaster_id} className="transition-colors hover:bg-slate-800/35">
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => onInspect(d.disaster_id)}
                      className="text-left font-medium text-white hover:text-amber-400"
                    >
                      {d.title}
                    </button>
                    <div className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                      #{d.disaster_id} · {d.lat.toFixed(2)}°N, {d.lon.toFixed(2)}°E
                    </div>
                  </td>
                  <td
                    className="px-4 py-3 text-xs font-medium whitespace-nowrap"
                    style={{ color: HAZARD_COLORS[d.disaster_type] || '#e2e8f0' }}
                  >
                    {d.disaster_type}
                  </td>
                  <td
                    className="px-4 py-3 text-xs font-semibold whitespace-nowrap"
                    style={{ color: SEVERITY_COLORS[d.severity] || '#e2e8f0' }}
                  >
                    {d.severity}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-300">
                    <div>{d.state_name}</div>
                    <div className="text-slate-500">{d.district}</div>
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs text-slate-200 tabular-nums">
                    {d.affected_count.toLocaleString('en-IN')}
                  </td>
                  <td className="px-4 py-3">
                    <select
                      value={d.status}
                      disabled={busyId === d.disaster_id}
                      onChange={(e) =>
                        handleQuickStatus(d.disaster_id, e.target.value as IncidentStatus)
                      }
                      className="rounded-lg border border-white/[0.1] bg-[#18181D] px-2 py-1 text-xs text-white focus:border-[#4C68C9] focus:outline-none"
                      aria-label={`Status for ${d.title}`}
                    >
                      <option value="Active">Active</option>
                      <option value="Monitoring">Monitoring</option>
                      <option value="Contained">Contained</option>
                      <option value="Resolved">Resolved</option>
                    </select>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => onInspect(d.disaster_id)}
                        className="p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
                        title="Inspect details"
                        aria-label={`Inspect ${d.title}`}
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onEdit(d)}
                        className="p-1.5 text-slate-400 hover:bg-slate-800 hover:text-amber-400"
                        title="Edit record"
                        aria-label={`Edit ${d.title}`}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      {deleteConfirmId === d.disaster_id ? (
                        <button
                          type="button"
                          disabled={busyId === d.disaster_id}
                          onClick={() => handleDelete(d.disaster_id)}
                          className="bg-red-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-red-500"
                        >
                          Confirm
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setDeleteConfirmId(d.disaster_id)}
                          className="p-1.5 text-slate-400 hover:bg-slate-800 hover:text-red-400"
                          title="Delete record"
                          aria-label={`Delete ${d.title}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Agency Advisories Section */}
      <section>
        <h2 className="font-display text-xl font-semibold text-white">Agency Advisories</h2>
        <div className="mt-4 divide-y divide-slate-800 border border-slate-800 bg-[#131318]">
          {alerts.map((a) => (
            <div
              key={a.alert_id}
              className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 text-sm"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-mono font-semibold text-white">{a.agency}</span>
                  <span aria-hidden="true" className="text-slate-600">·</span>
                  <span
                    className={
                      a.level === 'Red'
                        ? 'font-semibold text-red-400'
                        : a.level === 'Orange'
                          ? 'font-semibold text-amber-400'
                          : 'font-semibold text-yellow-300'
                    }
                  >
                    {a.level} Warning
                  </span>
                  <span aria-hidden="true" className="text-slate-600">·</span>
                  <span className="text-slate-400">{a.state_name}</span>
                  <span aria-hidden="true" className="text-slate-600">·</span>
                  <span className="font-mono text-slate-500 tabular-nums">
                    {new Date(a.issued_at).toLocaleDateString('en-IN', {
                      day: 'numeric',
                      month: 'short',
                    })}
                  </span>
                </div>
                <p
                  className={`mt-1 text-sm ${a.is_active ? 'text-slate-200' : 'text-slate-500 line-through'}`}
                >
                  {a.message}
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleToggleAlert(a)}
                className="border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-slate-500 hover:text-white whitespace-nowrap shrink-0"
              >
                {a.is_active ? 'Archive' : 'Reactivate'}
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
