import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type {
  DisasterRecord,
  DisasterType,
  IncidentStatus,
  Severity,
  StateRecord,
} from '../types.ts';

import type { IncidentLocationPrefill } from './GoogleMapView.tsx';

interface ReportIncidentModalProps {
  open: boolean;
  states: StateRecord[];
  editing?: DisasterRecord | null;
  prefill?: IncidentLocationPrefill | null;
  onClose: () => void;
  onSaved: (msg: string) => void;
}

const TYPES: DisasterType[] = [
  'Flood',
  'Cyclone',
  'Earthquake',
  'Landslide',
  'Heatwave',
  'Drought',
  'Industrial',
];
const SEVERITIES: Severity[] = ['Critical', 'High', 'Moderate', 'Low'];
const STATUSES: IncidentStatus[] = ['Active', 'Monitoring', 'Contained', 'Resolved'];

export default function ReportIncidentModal({
  open,
  states,
  editing,
  prefill,
  onClose,
  onSaved,
}: ReportIncidentModalProps) {
  const [title, setTitle] = useState('');
  const [disasterType, setDisasterType] = useState<DisasterType>('Flood');
  const [severity, setSeverity] = useState<Severity>('High');
  const [status, setStatus] = useState<IncidentStatus>('Active');
  const [stateId, setStateId] = useState<number>(states[0]?.state_id ?? 1);
  const [district, setDistrict] = useState('');
  const [lat, setLat] = useState('26.20');
  const [lon, setLon] = useState('92.93');
  const [affectedCount, setAffectedCount] = useState('0');
  const [casualties, setCasualties] = useState('0');
  const [summary, setSummary] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editing) {
      setTitle(editing.title);
      setDisasterType(editing.disaster_type);
      setSeverity(editing.severity);
      setStatus(editing.status);
      setStateId(editing.state_id);
      setDistrict(editing.district);
      setLat(String(editing.lat));
      setLon(String(editing.lon));
      setAffectedCount(String(editing.affected_count));
      setCasualties(String(editing.casualties));
      setSummary(editing.summary);
    } else {
      const first = states[0];
      let matchedStateId = first?.state_id ?? 1;
      if (prefill?.lat !== undefined && prefill?.lon !== undefined && states.length > 0) {
        let bestDist = Number.POSITIVE_INFINITY;
        for (const s of states) {
          const d = Math.hypot(s.lat - prefill.lat, s.lon - prefill.lon);
          if (d < bestDist) {
            bestDist = d;
            matchedStateId = s.state_id;
          }
        }
      }
      setTitle(prefill?.title ?? '');
      setDisasterType('Flood');
      setSeverity('High');
      setStatus('Active');
      setStateId(matchedStateId);
      setDistrict(prefill?.district ?? '');
      setLat(prefill?.lat !== undefined ? String(prefill.lat) : first ? String(first.lat) : '22.5');
      setLon(prefill?.lon !== undefined ? String(prefill.lon) : first ? String(first.lon) : '80.5');
      setAffectedCount('0');
      setCasualties('0');
      setSummary(prefill?.summary ?? '');
    }
  }, [open, editing, prefill, states]);

  if (!open) return null;

  const handleStateChange = (newId: number) => {
    setStateId(newId);
    const st = states.find((s) => s.state_id === newId);
    if (st && !editing) {
      setLat(st.lat.toFixed(2));
      setLon(st.lon.toFixed(2));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const payload = {
        title: title.trim(),
        disaster_type: disasterType,
        severity,
        status,
        state_id: stateId,
        district: district.trim(),
        lat: Number(lat),
        lon: Number(lon),
        affected_count: Math.max(0, Number(affectedCount) || 0),
        casualties: Math.max(0, Number(casualties) || 0),
        summary: summary.trim(),
      };
      const url = editing ? `/api/disasters/${editing.disaster_id}` : '/api/disasters';
      const method = editing ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Could not save incident.');
      onSaved(editing ? 'Incident updated.' : 'New incident logged to SQLite.');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="incident-modal-title"
    >
      <div className="w-full max-w-xl border border-slate-700 bg-[#131C2A] shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <h2 id="incident-modal-title" className="font-display text-lg font-semibold text-white">
            {editing ? 'Edit Incident Record' : 'Report New Incident'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 px-6 py-5">
          {error && (
            <div className="border border-red-500/40 bg-red-950/40 px-3 py-2 text-xs text-red-200">
              {error}
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Incident Title</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Mahanadi Delta Embankment Breach"
              className="w-full border border-slate-700 bg-[#0B111A] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">Hazard Type</label>
              <select
                value={disasterType}
                onChange={(e) => setDisasterType(e.target.value as DisasterType)}
                className="w-full border border-slate-700 bg-[#0B111A] px-2.5 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
              >
                {TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">Severity</label>
              <select
                value={severity}
                onChange={(e) => setSeverity(e.target.value as Severity)}
                className="w-full border border-slate-700 bg-[#0B111A] px-2.5 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
              >
                {SEVERITIES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as IncidentStatus)}
                className="w-full border border-slate-700 bg-[#0B111A] px-2.5 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
              >
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">State / UT</label>
              <select
                value={stateId}
                onChange={(e) => handleStateChange(Number(e.target.value))}
                className="w-full border border-slate-700 bg-[#0B111A] px-2.5 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
              >
                {states.map((st) => (
                  <option key={st.state_id} value={st.state_id}>
                    {st.name} ({st.code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">District</label>
              <input
                type="text"
                required
                value={district}
                onChange={(e) => setDistrict(e.target.value)}
                placeholder="e.g., Cuttack"
                className="w-full border border-slate-700 bg-[#0B111A] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 font-mono tabular-nums">
            <div>
              <label className="mb-1 block font-sans text-xs font-medium text-slate-300">Lat (°N)</label>
              <input
                type="number"
                step="0.01"
                min="5"
                max="38"
                required
                value={lat}
                onChange={(e) => setLat(e.target.value)}
                className="w-full border border-slate-700 bg-[#0B111A] px-2.5 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block font-sans text-xs font-medium text-slate-300">Lon (°E)</label>
              <input
                type="number"
                step="0.01"
                min="67"
                max="98"
                required
                value={lon}
                onChange={(e) => setLon(e.target.value)}
                className="w-full border border-slate-700 bg-[#0B111A] px-2.5 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block font-sans text-xs font-medium text-slate-300">Affected</label>
              <input
                type="number"
                min="0"
                value={affectedCount}
                onChange={(e) => setAffectedCount(e.target.value)}
                className="w-full border border-slate-700 bg-[#0B111A] px-2.5 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block font-sans text-xs font-medium text-slate-300">Casualties</label>
              <input
                type="number"
                min="0"
                value={casualties}
                onChange={(e) => setCasualties(e.target.value)}
                className="w-full border border-slate-700 bg-[#0B111A] px-2.5 py-2 text-sm text-white focus:border-amber-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">Situation Summary</label>
            <textarea
              rows={3}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="Field observations, blocked routes, immediate shelter or rescue needs..."
              className="w-full border border-slate-700 bg-[#0B111A] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-800 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 transition-colors hover:text-white"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="bg-amber-500 px-5 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-amber-400 disabled:opacity-50"
            >
              {saving ? 'Saving…' : editing ? 'Save Changes' : 'Log Incident'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
