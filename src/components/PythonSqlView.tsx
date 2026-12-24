import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Check,
  Copy,
  Database,
  Download,
  FileCode2,
  Play,
  RefreshCw,
  ShieldCheck,
  Table2,
} from 'lucide-react';
import type { BundleFile, SqlQueryResult, TableSchemaInfo } from '../types.ts';
import { copyTextVerified } from '../lib/clipboard.ts';

interface DbHealthSnapshot {
  atomic_persistence: boolean;
  size_bytes: number;
  backup_exists: boolean;
  backup_size_bytes: number;
  table_count: number;
  integrity: string;
  fk_violations: number;
  total_writes: number;
  last_persist_ms: number;
  avg_persist_ms: number;
  recovery_count: number;
  last_recovery_source: 'none' | 'backup' | 'fresh-seed';
  sse_clients: number;
}

const PRESET_QUERIES = [
  {
    label: 'Incidents by State (JOIN)',
    sql: `SELECT s.name AS state, s.seismic_zone, COUNT(d.disaster_id) AS incidents, COALESCE(SUM(d.affected_count), 0) AS total_affected
FROM states s
LEFT JOIN disasters d ON s.state_id = d.state_id
GROUP BY s.state_id
ORDER BY total_affected DESC;`,
  },
  {
    label: 'Active NDRF Deployments',
    sql: `SELECT t.battalion_code, t.specialty, d.title AS incident, d.severity, dp.mission_status
FROM deployments dp
JOIN ndrf_teams t ON dp.team_id = t.team_id
JOIN disasters d ON dp.disaster_id = d.disaster_id
ORDER BY dp.deployed_at DESC;`,
  },
  {
    label: 'Low-Stock Depots',
    sql: `SELECT r.item_name, r.depot_city, s.name AS state, r.quantity_available, r.reorder_threshold, r.unit
FROM resources r
JOIN states s ON r.state_id = s.state_id
WHERE r.quantity_available <= r.reorder_threshold
ORDER BY (r.quantity_available - r.reorder_threshold) ASC;`,
  },
  {
    label: 'Camp Occupancy %',
    sql: `SELECT c.name, s.name AS state, c.current_occupancy, c.capacity,
       ROUND(100.0 * c.current_occupancy / NULLIF(c.capacity, 0), 1) AS fill_pct
FROM relief_camps c
JOIN states s ON c.state_id = s.state_id
ORDER BY fill_pct DESC;`,
  },
];

export default function PythonSqlView() {
  const [subTab, setSubTab] = useState<'sql' | 'schema' | 'bundle'>('sql');
  const [sqlText, setSqlText] = useState(PRESET_QUERIES[0].sql);
  const [result, setResult] = useState<SqlQueryResult | null>(null);
  const [queryError, setQueryError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  const [tables, setTables] = useState<TableSchemaInfo[]>([]);
  const [bundleFiles, setBundleFiles] = useState<BundleFile[]>([]);
  const [selectedFilePath, setSelectedFilePath] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [metaError, setMetaError] = useState<string | null>(null);
  const [dbHealth, setDbHealth] = useState<DbHealthSnapshot | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [verifyMsg, setVerifyMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [verifying, setVerifying] = useState(false);

  const refreshHealth = useCallback(async () => {
    setHealthLoading(true);
    try {
      const res = await fetch('/api/platform/status');
      if (!res.ok) throw new Error('Status check failed');
      const data = (await res.json()) as {
        sse_clients?: number;
        db_health?: Partial<DbHealthSnapshot>;
      };
      if (data.db_health) {
        setDbHealth({
          atomic_persistence: Boolean(data.db_health.atomic_persistence),
          size_bytes: Number(data.db_health.size_bytes ?? 0),
          backup_exists: Boolean(data.db_health.backup_exists),
          backup_size_bytes: Number(data.db_health.backup_size_bytes ?? 0),
          table_count: Number(data.db_health.table_count ?? 0),
          integrity: String(data.db_health.integrity ?? 'ok'),
          fk_violations: Number(data.db_health.fk_violations ?? 0),
          total_writes: Number(data.db_health.total_writes ?? 0),
          last_persist_ms: Number(data.db_health.last_persist_ms ?? 0),
          avg_persist_ms: Number(data.db_health.avg_persist_ms ?? 0),
          recovery_count: Number(data.db_health.recovery_count ?? 0),
          last_recovery_source: data.db_health.last_recovery_source ?? 'none',
          sse_clients: Number(data.sse_clients ?? 0),
        });
      }
      setMetaError(null);
    } catch {
      setMetaError('Could not load live DB adapter health.');
    } finally {
      setHealthLoading(false);
    }
  }, []);

  const handleVerifyAndBackup = async () => {
    setVerifying(true);
    setVerifyMsg(null);
    try {
      const res = await fetch('/api/platform/db/verify', {
        method: 'POST',
        headers: { 'X-Requested-With': 'AapadaSetu' },
      });
      const report = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        integrity?: string;
        fk_violations?: number;
        backup_created?: boolean;
        error?: string;
      };
      if (!res.ok || !report.ok) {
        throw new Error(report.error || `Check reported integrity: ${report.integrity ?? 'error'}`);
      }
      setVerifyMsg({
        text: `Verified ${report.integrity} • ${report.fk_violations ?? 0} FK issues • Backup saved`,
        ok: true,
      });
      await refreshHealth();
    } catch (err) {
      setVerifyMsg({
        text: err instanceof Error ? err.message : 'Verification failed.',
        ok: false,
      });
    } finally {
      setVerifying(false);
    }
  };

  useEffect(() => {
    void refreshHealth();

    void fetch('/api/db/schema')
      .then((r) => {
        if (!r.ok) throw new Error('Schema fetch failed');
        return r.json();
      })
      .then((data: TableSchemaInfo[] | { tables?: TableSchemaInfo[] }) => {
        const list = Array.isArray(data) ? data : Array.isArray(data?.tables) ? data.tables : [];
        setTables(list);
      })
      .catch(() => {
        setMetaError('Could not inspect live database schema.');
      });

    void fetch('/api/python-bundle/files')
      .then((r) => {
        if (!r.ok) throw new Error('Bundle fetch failed');
        return r.json();
      })
      .then((data: BundleFile[] | { files?: BundleFile[] }) => {
        const list = Array.isArray(data) ? data : Array.isArray(data?.files) ? data.files : [];
        if (list.length > 0) {
          setBundleFiles(list);
          setSelectedFilePath(list[0].path);
        }
      })
      .catch(() => {
        setMetaError('Could not load Python & SQL bundle preview.');
      });
  }, [refreshHealth]);

  const runQuery = async (sqlOverride?: string) => {
    const queryToRun = sqlOverride ?? sqlText;
    setRunning(true);
    setQueryError(null);
    try {
      const res = await fetch('/api/db/query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sql: queryToRun }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((body as { error?: string }).error || 'Query execution failed.');
      setResult(body as SqlQueryResult);
    } catch (err) {
      setResult(null);
      setQueryError(err instanceof Error ? err.message : 'Query failed.');
    } finally {
      setRunning(false);
    }
  };

  useEffect(() => {
    void runQuery(PRESET_QUERIES[0].sql);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectedFile = bundleFiles.find((f) => f.path === selectedFilePath) || bundleFiles[0];

  const handleCopyFile = async () => {
    if (!selectedFile) return;
    const ok = await copyTextVerified(selectedFile.content);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } else {
      setMetaError('Clipboard access blocked by browser.');
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#0B0B0E] text-white">
      {/* Sub-navigation bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] bg-[#111114] px-6 py-3">
        <div className="flex items-center gap-1" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'sql'}
            onClick={() => setSubTab('sql')}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition-colors ${
              subTab === 'sql'
                ? 'bg-amber-500 text-slate-950'
                : 'text-slate-300 hover:bg-slate-800 hover:text-white'
            }`}
          >
            <Database className="h-3.5 w-3.5" />
            SQL Console
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'schema'}
            onClick={() => setSubTab('schema')}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition-colors ${
              subTab === 'schema'
                ? 'bg-amber-500 text-slate-950'
                : 'text-slate-300 hover:bg-slate-800 hover:text-white'
            }`}
          >
            <Table2 className="h-3.5 w-3.5" />
            ER Schema ({tables.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'bundle'}
            onClick={() => setSubTab('bundle')}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition-colors ${
              subTab === 'bundle'
                ? 'bg-amber-500 text-slate-950'
                : 'text-slate-300 hover:bg-slate-800 hover:text-white'
            }`}
          >
            <FileCode2 className="h-3.5 w-3.5" />
            Python & SQL Bundle
          </button>
        </div>

        <a
          href="/api/python-bundle/download"
          className="flex items-center gap-1.5 bg-amber-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-amber-400"
        >
          <Download className="h-3.5 w-3.5" />
          Download Python + SQL (.zip)
        </a>
      </div>

      {/* Live DB Adapter Health Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] bg-[#0E0E12] px-6 py-2 font-mono text-[11px] text-slate-300">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 text-emerald-400">
            <Activity className="h-3.5 w-3.5" />
            {dbHealth ? `Integrity: ${dbHealth.integrity}` : 'Checking adapter…'}
          </span>
          {dbHealth && (
            <>
              <span>{dbHealth.table_count} tables</span>
              <span>{(dbHealth.size_bytes / 1024).toFixed(1)} KB</span>
              <span>{dbHealth.backup_exists ? `Backup ${(dbHealth.backup_size_bytes / 1024).toFixed(1)} KB` : 'No backup yet'}</span>
              <span>{dbHealth.fk_violations} FK issues</span>
              <span>{dbHealth.total_writes} writes</span>
              <span>last flush {dbHealth.last_persist_ms} ms</span>
              <span>{dbHealth.atomic_persistence ? 'Atomic fsync ON' : 'Direct write'}</span>
              <span>{dbHealth.sse_clients} SSE client{dbHealth.sse_clients === 1 ? '' : 's'}</span>
              {dbHealth.recovery_count > 0 && (
                <span className="text-amber-300">Recovered ({dbHealth.recovery_count}x via {dbHealth.last_recovery_source})</span>
              )}
            </>
          )}
          {verifyMsg && (
            <span className={verifyMsg.ok ? 'text-emerald-300' : 'text-red-300'}>
              {verifyMsg.text}
            </span>
          )}
          {metaError && <span className="text-red-300">{metaError}</span>}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={verifying}
            onClick={() => void handleVerifyAndBackup()}
            className="inline-flex items-center gap-1 border border-emerald-600/60 bg-emerald-950/40 px-2.5 py-1 text-[10px] text-emerald-300 hover:bg-emerald-900/50 disabled:opacity-50"
          >
            <ShieldCheck className="h-3 w-3" />
            {verifying ? 'Verifying…' : 'Verify & Backup'}
          </button>
          <button
            type="button"
            disabled={healthLoading}
            onClick={() => void refreshHealth()}
            className="inline-flex items-center gap-1 border border-slate-700 px-2.5 py-1 text-[10px] text-slate-200 hover:border-amber-500/60 disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${healthLoading ? 'animate-spin' : ''}`} />
            Refresh Health
          </button>
        </div>
      </div>

      {/* SQL Console */}
      {subTab === 'sql' && (
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-6">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-400">Presets:</span>
            {PRESET_QUERIES.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => {
                  setSqlText(p.sql);
                  void runQuery(p.sql);
                }}
                className="border border-slate-700 bg-[#131318] px-2.5 py-1 text-xs text-slate-300 transition-colors hover:border-amber-500/60 hover:text-white"
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="rounded-xl border border-white/[0.07] bg-[#131318]">
            <textarea
              value={sqlText}
              onChange={(e) => setSqlText(e.target.value)}
              rows={5}
              spellCheck={false}
              aria-label="Read-only SQL query editor"
              className="w-full resize-y bg-transparent p-4 font-mono text-xs leading-relaxed text-amber-100 focus:outline-none"
            />
            <div className="flex items-center justify-between border-t border-slate-800 px-4 py-2">
              <span className="text-[11px] text-slate-500">
                Read-only SQLite sandbox (SELECT / WITH / EXPLAIN, 200-row cap)
              </span>
              <button
                type="button"
                disabled={running}
                onClick={() => void runQuery()}
                className="flex items-center gap-1.5 bg-amber-500 px-4 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" />
                {running ? 'Running…' : 'Run Query'}
              </button>
            </div>
          </div>

          {queryError && (
            <div className="border border-red-500/40 bg-red-950/40 px-4 py-2.5 font-mono text-xs text-red-200">
              {queryError}
            </div>
          )}

          {result && (
            <div className="border border-slate-800 bg-[#131318]">
              <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2 font-mono text-xs text-slate-400 tabular-nums">
                <span>
                  {result.row_count} row{result.row_count === 1 ? '' : 's'}
                  {result.truncated ? ' (truncated to 200)' : ''}
                </span>
                <span>{result.execution_ms.toFixed(2)} ms</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-white/[0.07] bg-[#131318] font-mono text-[#C4C4CE]">
                      {result.columns.map((col) => (
                        <th key={col} className="whitespace-nowrap px-4 py-2.5 font-semibold">
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="font-mono tabular-nums">
                    {result.rows.map((row, idx) => (
                      <tr
                        key={idx}
                        className="border-b border-slate-800/70 last:border-b-0 hover:bg-slate-800/40"
                      >
                        {result.columns.map((col) => (
                          <td
                            key={col}
                            className="whitespace-nowrap px-4 py-2 text-slate-200"
                          >
                            {row[col] === null || row[col] === undefined ? (
                              <span className="text-slate-600">NULL</span>
                            ) : (
                              String(row[col])
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ER Schema Explorer */}
      {subTab === 'schema' && (
        <div className="grid flex-1 grid-cols-1 gap-4 overflow-y-auto p-6 md:grid-cols-2">
          {tables.map((tbl) => (
            <section key={tbl.name} className="border border-slate-800 bg-[#131318]">
              <div className="flex items-center justify-between border-b border-white/[0.07] bg-[#131318] px-4 py-2.5">
                <h3 className="font-mono text-sm font-semibold text-amber-400">{tbl.name}</h3>
                <span className="font-mono text-xs text-slate-400 tabular-nums">
                  {tbl.row_count} rows
                </span>
              </div>
              <div className="divide-y divide-slate-800/70 px-4 py-1 text-xs">
                {tbl.columns.map((col) => {
                  const fk = tbl.foreign_keys.find((f) => f.from === col.name);
                  return (
                    <div
                      key={col.name}
                      className="flex items-center justify-between gap-2 py-1.5 font-mono"
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-slate-100">{col.name}</span>
                        {col.pk === 1 && (
                          <span className="text-[10px] font-semibold text-amber-400">PK</span>
                        )}
                        {fk && (
                          <span className="text-[10px] text-sky-400">
                            → {fk.table}.{fk.to}
                          </span>
                        )}
                      </div>
                      <span className="text-slate-500">
                        {col.type || 'ANY'}
                        {col.notnull ? ' NOT NULL' : ''}
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Python & SQL Bundle Preview */}
      {subTab === 'bundle' && (
        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[270px_1fr]">
          <aside className="overflow-y-auto border-b border-white/[0.07] bg-[#111114] p-3 lg:border-b-0 lg:border-r">
            <div className="mb-2 px-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
              Live Generated Files
            </div>
            <div className="space-y-1">
              {bundleFiles.map((file) => {
                const active = file.path === selectedFile?.path;
                return (
                  <button
                    key={file.path}
                    type="button"
                    onClick={() => setSelectedFilePath(file.path)}
                    className={`w-full border px-3 py-2 text-left transition-colors ${
                      active
                        ? 'border-amber-500/70 bg-slate-800 text-white'
                        : 'border-transparent text-slate-300 hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="font-mono text-xs font-medium">{file.path}</div>
                    <div className="mt-0.5 text-[11px] text-slate-500">{file.description}</div>
                  </button>
                );
              })}
            </div>
          </aside>

          <main className="flex min-h-0 flex-col bg-[#0B0B0E]">
            {selectedFile && (
              <>
                <div className="flex items-center justify-between border-b border-slate-800 bg-[#131318] px-5 py-2.5">
                  <div>
                    <div className="font-mono text-xs font-semibold text-amber-400">
                      {selectedFile.path}
                    </div>
                    <div className="text-[11px] text-slate-400">{selectedFile.description}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyFile()}
                    className="flex items-center gap-1.5 border border-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
                  >
                    {copied ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
                <pre className="flex-1 overflow-auto p-5 font-mono text-xs leading-relaxed text-slate-200">
                  <code>{selectedFile.content}</code>
                </pre>
              </>
            )}
          </main>
        </div>
      )}
    </div>
  );
}
