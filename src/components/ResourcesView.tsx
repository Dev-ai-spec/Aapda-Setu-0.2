import { useMemo, useState } from 'react';
import { FileDown, Loader2, Minus, Plus } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  DisasterRecord,
  NdrfTeamRecord,
  ReliefCampRecord,
  ResourceRecord,
} from '../types.ts';

interface ResourcesViewProps {
  camps: ReliefCampRecord[];
  teams: NdrfTeamRecord[];
  resources: ResourceRecord[];
  disasters: DisasterRecord[];
  onMutated: (msg: string) => void;
}

export default function ResourcesView({
  camps,
  teams,
  resources,
  disasters,
  onMutated,
}: ResourcesViewProps) {
  const [section, setSection] = useState<'camps' | 'ndrf' | 'inventory'>('camps');
  const [dispatchTarget, setDispatchTarget] = useState<Record<number, string>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);

  const openDisasters = disasters.filter((d) => d.status !== 'Resolved');

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      const res = await fetch('/api/reports/situation-pdf');
      if (!res.ok) throw new Error('PDF export failed');
      const engine = res.headers.get('X-PDF-Engine') || 'pdfkit';
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'aapada-setu-situation-report.pdf';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onMutated(
        engine === 'reportlab'
          ? 'Situation Report PDF exported via Python ReportLab.'
          : 'Situation Report PDF downloaded.'
      );
    } catch {
      onMutated('Unable to export situation report PDF right now.');
    } finally {
      setExportingPdf(false);
    }
  };

  const adjustCampOccupancy = async (camp: ReliefCampRecord, delta: number) => {
    const next = Math.max(0, Math.min(camp.capacity, camp.current_occupancy + delta));
    if (next === camp.current_occupancy) return;
    setBusyKey(`camp-${camp.camp_id}`);
    try {
      const res = await fetch(`/api/camps/${camp.camp_id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ current_occupancy: next }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not update camp occupancy.');
      onMutated(`${camp.name} updated to ${next.toLocaleString('en-IN')}.`);
    } catch (err) {
      onMutated(err instanceof Error ? err.message : 'Network error updating camp.');
    } finally {
      setBusyKey(null);
    }
  };

  const adjustStock = async (item: ResourceRecord, delta: number) => {
    const next = Math.max(0, item.quantity_available + delta);
    setBusyKey(`res-${item.resource_id}`);
    try {
      const res = await fetch(`/api/resources/${item.resource_id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ quantity_available: next }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not update inventory stock.');
      onMutated(`${item.item_name} stock updated.`);
    } catch (err) {
      onMutated(err instanceof Error ? err.message : 'Network error updating stock.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDispatch = async (team: NdrfTeamRecord) => {
    const disasterId = Number(dispatchTarget[team.team_id] || openDisasters[0]?.disaster_id);
    if (!disasterId) {
      onMutated('No open incident available for dispatch.');
      return;
    }
    setBusyKey(`team-${team.team_id}`);
    try {
      const res = await fetch('/api/deployments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          team_id: team.team_id,
          disaster_id: disasterId,
          mission_notes: 'Dispatched via Resources workspace.',
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not dispatch team.');
      onMutated(`${team.battalion_code} dispatched.`);
    } catch (err) {
      onMutated(err instanceof Error ? err.message : 'Network error dispatching team.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleRecall = async (team: NdrfTeamRecord) => {
    if (!team.deployment_id) return;
    setBusyKey(`team-${team.team_id}`);
    try {
      const res = await fetch(`/api/deployments/${team.deployment_id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mission_status: 'Completed' }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not recall team.');
      onMutated(`${team.battalion_code} returned to Available status.`);
    } catch (err) {
      onMutated(err instanceof Error ? err.message : 'Network error recalling team.');
    } finally {
      setBusyKey(null);
    }
  };

  const totalCap = camps.reduce((sum, c) => sum + c.capacity, 0);
  const totalOcc = camps.reduce((sum, c) => sum + c.current_occupancy, 0);
  const lowStockCount = resources.filter((r) => r.quantity_available < r.reorder_threshold).length;
  const deployedCount = teams.filter((t) => t.availability === 'Deployed').length;

  const stateOccupancyData = useMemo(() => {
    const map = new Map<string, { state: string; occupied: number; capacity: number; camps: number }>();
    for (const c of camps) {
      const key = c.state_name || `State ${c.state_id}`;
      const existing = map.get(key) || { state: key, occupied: 0, capacity: 0, camps: 0 };
      existing.occupied += c.current_occupancy;
      existing.capacity += c.capacity;
      existing.camps += 1;
      map.set(key, existing);
    }
    return Array.from(map.values())
      .map((entry) => ({
        ...entry,
        shortState: entry.state.length > 13 ? `${entry.state.slice(0, 11)}…` : entry.state,
        occupancyPct: entry.capacity > 0 ? Math.round((entry.occupied / entry.capacity) * 100) : 0,
      }))
      .sort((a, b) => b.occupancyPct - a.occupancyPct);
  }, [camps]);

  return (
    <div className="mx-auto w-full max-w-[1360px] space-y-8 px-6 py-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800 pb-6">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-white">
            Resources & Relief Camps
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Manage shelter occupancy, NDRF battalion assignments, and regional depot stock levels.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={exportingPdf}
            onClick={() => void handleExportPdf()}
            className="flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 disabled:opacity-60 whitespace-nowrap"
          >
            {exportingPdf ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FileDown className="h-3.5 w-3.5" />
            )}
            {exportingPdf ? 'Generating PDF…' : 'Export Situation PDF'}
          </button>

          <div className="flex items-center gap-1 bg-[#131318] p-1 border border-slate-800">
            {(
              [
                { id: 'camps', label: `Relief Camps (${camps.length})` },
                { id: 'ndrf', label: `NDRF Units (${teams.length})` },
                { id: 'inventory', label: `Inventory (${resources.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSection(tab.id)}
                className={`px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  section === tab.id
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Overview strip */}
      <div className="grid grid-cols-2 gap-6 border-b border-[#1F1F1F] pb-6 sm:grid-cols-4 font-mono tabular-nums">
        <div>
          <div className="font-sans text-xs text-[#A1A1AA]">Shelter Occupancy</div>
          <div className="mt-1 text-2xl font-semibold text-white">
            {totalCap > 0 ? Math.round((totalOcc / totalCap) * 100) : 0}%
          </div>
          <div className="mt-0.5 font-sans text-xs text-[#A1A1AA]">
            {totalOcc.toLocaleString('en-IN')} / {totalCap.toLocaleString('en-IN')} beds
          </div>
        </div>
        <div>
          <div className="font-sans text-xs text-[#A1A1AA]">Deployed Battalions</div>
          <div className="mt-1 text-2xl font-semibold text-[#10B981]">
            {deployedCount}
            <span className="text-sm font-normal text-[#A1A1AA]"> / {teams.length}</span>
          </div>
          <div className="mt-0.5 font-sans text-xs text-[#A1A1AA]">on active missions</div>
        </div>
        <div>
          <div className="font-sans text-xs text-[#A1A1AA]">Low-Stock Depots</div>
          <div className="mt-1 text-2xl font-semibold text-[#F59E0B]">{lowStockCount}</div>
          <div className="mt-0.5 font-sans text-xs text-[#A1A1AA]">below reorder threshold</div>
        </div>
        <div>
          <div className="font-sans text-xs text-[#A1A1AA]">Total NDRF Personnel</div>
          <div className="mt-1 text-2xl font-semibold text-white">
            {teams.reduce((sum, t) => sum + t.personnel_count, 0).toLocaleString('en-IN')}
          </div>
          <div className="mt-0.5 font-sans text-xs text-[#A1A1AA]">across 10 battalions</div>
        </div>
      </div>

      {/* Recharts Analytics Card: Relief Camp Occupancy Rates Across States */}
      {stateOccupancyData.length > 0 && (
        <section
          aria-label="Relief camp occupancy rates across states"
          className="rounded-xl border border-white/[0.07] bg-[#131318] p-5"
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-white">
                Relief Camp Occupancy Rate by State
              </h2>
              <p className="mt-0.5 text-xs text-[#A1A1AA]">
                Live capacity utilization aggregated across {camps.length} active relief shelters
              </p>
            </div>
            <div className="flex items-center gap-4 text-[11px] font-medium text-[#A1A1AA]">
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 bg-[#10B981]" />
                &lt;60% Safe
              </span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 bg-[#F59E0B]" />
                60–84% Elevated
              </span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 bg-[#FF2D2D]" />
                ≥85% Critical
              </span>
            </div>
          </div>

          <div className="h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={stateOccupancyData}
                margin={{ top: 8, right: 16, left: -12, bottom: 20 }}
              >
                <CartesianGrid stroke="#1F1F1F" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="shortState"
                  tick={{ fill: '#A1A1AA', fontSize: 11 }}
                  axisLine={{ stroke: '#1F1F1F' }}
                  tickLine={false}
                  interval={0}
                  angle={-18}
                  textAnchor="end"
                  height={48}
                />
                <YAxis
                  domain={[0, 100]}
                  tickFormatter={(v) => `${v}%`}
                  tick={{ fill: '#A1A1AA', fontSize: 11 }}
                  axisLine={{ stroke: '#1F1F1F' }}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                  contentStyle={{
                    backgroundColor: '#000000',
                    border: '1px solid #1F1F1F',
                    borderRadius: '0px',
                    color: '#FFFFFF',
                    fontSize: '12px',
                  }}
                  formatter={(value: unknown, _name: unknown, item: { payload?: { occupied?: number; capacity?: number; camps?: number } }) => {
                    const p = item?.payload;
                    const pct = Number(value ?? 0);
                    return [
                      `${pct}% (${(p?.occupied ?? 0).toLocaleString('en-IN')} / ${(p?.capacity ?? 0).toLocaleString('en-IN')} beds · ${p?.camps ?? 0} camp${p?.camps === 1 ? '' : 's'})`,
                      'Occupancy',
                    ];
                  }}
                  labelFormatter={(_label, payload) =>
                    String(payload?.[0]?.payload?.state ?? '')
                  }
                />
                <Bar dataKey="occupancyPct" radius={[0, 0, 0, 0]} maxBarSize={44}>
                  {stateOccupancyData.map((entry) => {
                    const fill =
                      entry.occupancyPct >= 85
                        ? '#FF2D2D'
                        : entry.occupancyPct >= 60
                          ? '#F59E0B'
                          : '#10B981';
                    return <Cell key={entry.state} fill={fill} />;
                  })}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      {section === 'camps' && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {camps.map((c) => {
            const pct = Math.min(100, Math.round((c.current_occupancy / c.capacity) * 100));
            const high = pct >= 85;
            return (
              <div
                key={c.camp_id}
                className="flex flex-col justify-between border border-slate-800 bg-[#131318] p-5"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                    <span>{c.state_name}</span>
                    <span className={`font-mono font-semibold tabular-nums ${high ? 'text-red-400' : 'text-emerald-400'}`}>
                      {pct}% full
                    </span>
                  </div>
                  <h3 className="mt-1 font-display text-base font-semibold text-white">{c.name}</h3>
                  {c.disaster_title && (
                    <p className="mt-1 text-xs text-slate-400">{c.disaster_title}</p>
                  )}

                  <div className="mt-4 h-1.5 w-full bg-slate-800">
                    <div
                      className={`h-full transition-all ${high ? 'bg-red-500' : 'bg-emerald-500'}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="mt-2 font-mono text-xs text-slate-300 tabular-nums">
                    {c.current_occupancy.toLocaleString('en-IN')} / {c.capacity.toLocaleString('en-IN')} sheltered
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-slate-800 pt-3">
                  <div className="text-xs text-slate-400">
                    <div>{c.coordinator_name}</div>
                    <div className="font-mono text-[11px] text-slate-500">{c.contact_phone}</div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={busyKey === `camp-${c.camp_id}` || c.current_occupancy === 0}
                      onClick={() => adjustCampOccupancy(c, -50)}
                      className="border border-slate-700 p-1.5 text-slate-300 hover:border-slate-500 hover:text-white disabled:opacity-40"
                      title="Decrease occupancy by 50"
                      aria-label={`Decrease occupancy at ${c.name}`}
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={busyKey === `camp-${c.camp_id}` || c.current_occupancy >= c.capacity}
                      onClick={() => adjustCampOccupancy(c, 50)}
                      className="border border-slate-700 p-1.5 text-slate-300 hover:border-amber-500 hover:text-white disabled:opacity-40"
                      title="Increase occupancy by 50"
                      aria-label={`Increase occupancy at ${c.name}`}
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {section === 'ndrf' && (
        <div className="overflow-x-auto border border-slate-800 bg-[#131318]">
          <table className="w-full min-w-[780px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-white/[0.07] bg-[#131318] text-xs font-medium text-[#A8A8B3]">
                <th className="px-4 py-3">Battalion</th>
                <th className="px-4 py-3">Base City</th>
                <th className="px-4 py-3">Specialty</th>
                <th className="px-4 py-3 text-right">Personnel</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Assignment / Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {teams.map((t) => (
                <tr key={t.team_id} className="hover:bg-slate-800/35">
                  <td className="px-4 py-3 font-mono text-xs font-semibold text-white">
                    {t.battalion_code}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-300">
                    {t.base_city}
                    <div className="text-slate-500">{t.state_name}</div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-300">{t.specialty}</td>
                  <td className="px-4 py-3 text-right font-mono text-xs text-slate-200 tabular-nums">
                    {t.personnel_count}
                  </td>
                  <td className="px-4 py-3 text-xs font-medium">
                    <span
                      className={
                        t.availability === 'Deployed'
                          ? 'text-sky-400'
                          : t.availability === 'Available'
                            ? 'text-emerald-400'
                            : 'text-amber-300'
                      }
                    >
                      {t.availability}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    {t.availability === 'Deployed' && t.deployment_id ? (
                      <div className="flex items-center justify-between gap-3">
                        <span className="truncate max-w-[220px] text-xs text-slate-300">
                          {t.active_disaster_title || 'Active mission'}
                        </span>
                        <button
                          type="button"
                          disabled={busyKey === `team-${t.team_id}`}
                          onClick={() => handleRecall(t)}
                          className="border border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-200 hover:border-amber-500 hover:text-white whitespace-nowrap shrink-0"
                        >
                          Mark Complete
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <select
                          value={dispatchTarget[t.team_id] || openDisasters[0]?.disaster_id || ''}
                          onChange={(e) =>
                            setDispatchTarget((prev) => ({
                              ...prev,
                              [t.team_id]: e.target.value,
                            }))
                          }
                          className="max-w-[200px] rounded-lg border border-white/[0.1] bg-[#18181D] px-2 py-1 text-xs text-white focus:border-[#4C68C9] focus:outline-none"
                        >
                          {openDisasters.map((d) => (
                            <option key={d.disaster_id} value={d.disaster_id}>
                              {d.title}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={busyKey === `team-${t.team_id}` || openDisasters.length === 0}
                          onClick={() => handleDispatch(t)}
                          className="bg-amber-500 px-2.5 py-1 text-xs font-semibold text-slate-950 hover:bg-amber-400 whitespace-nowrap shrink-0"
                        >
                          Dispatch
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {section === 'inventory' && (
        <div className="overflow-x-auto border border-slate-800 bg-[#131318]">
          <table className="w-full min-w-[780px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-white/[0.07] bg-[#131318] text-xs font-medium text-[#A8A8B3]">
                <th className="px-4 py-3">Item</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Depot</th>
                <th className="px-4 py-3 text-right">Available</th>
                <th className="px-4 py-3 text-right">Allocated</th>
                <th className="px-4 py-3">Stock Health</th>
                <th className="px-4 py-3 text-right">Adjust</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {resources.map((r) => {
                const isLow = r.quantity_available < r.reorder_threshold;
                const step = r.reorder_threshold >= 1000 ? 500 : r.reorder_threshold >= 100 ? 25 : 5;
                return (
                  <tr key={r.resource_id} className="hover:bg-slate-800/35">
                    <td className="px-4 py-3 font-medium text-white">{r.item_name}</td>
                    <td className="px-4 py-3 text-xs text-slate-400">{r.category}</td>
                    <td className="px-4 py-3 text-xs text-slate-300">
                      {r.depot_city}
                      <div className="text-slate-500">{r.state_name}</div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-white tabular-nums">
                      {r.quantity_available.toLocaleString('en-IN')}{' '}
                      <span className="text-slate-500">{r.unit}</span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-slate-400 tabular-nums">
                      {r.quantity_allocated.toLocaleString('en-IN')}
                    </td>
                    <td className="px-4 py-3 text-xs font-medium">
                      <span className={isLow ? 'text-amber-400' : 'text-emerald-400'}>
                        {isLow ? 'Reorder Needed' : 'Nominal'}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          disabled={busyKey === `res-${r.resource_id}` || r.quantity_available === 0}
                          onClick={() => adjustStock(r, -step)}
                          className="border border-slate-700 px-2 py-1 font-mono text-xs text-slate-300 hover:border-slate-500 hover:text-white disabled:opacity-40"
                        >
                          -{step}
                        </button>
                        <button
                          type="button"
                          disabled={busyKey === `res-${r.resource_id}`}
                          onClick={() => adjustStock(r, step)}
                          className="border border-slate-700 px-2 py-1 font-mono text-xs text-slate-300 hover:border-amber-500 hover:text-white disabled:opacity-40"
                        >
                          +{step}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
