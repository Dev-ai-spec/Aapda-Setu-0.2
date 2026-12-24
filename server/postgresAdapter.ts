/**
 * Aapada Setu — PostgreSQL Transaction & Recovery Adapter
 * Zero required runtime dependency (duck-typed for `pg` Pool/Client or Supabase/Neon drivers).
 * Mirrors the SQLite `withTransaction` / `getDbHealth` reliability contract:
 *  - Explicit BEGIN / COMMIT / auto-ROLLBACK on any thrown error
 *  - Optional SAVEPOINT support for nested atomic operations
 *  - Automatic bounded retry on transient Postgres serialization (40001) & deadlock (40P01) errors
 *  - Guaranteed client.release() in finally so pools never leak connections
 */

export interface PgQueryResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number | null;
}

export interface PgClientLike {
  query<T = Record<string, unknown>>(text: string, values?: unknown[]): Promise<PgQueryResult<T>>;
  release(err?: Error | boolean): void;
}

export interface PgPoolLike {
  connect(): Promise<PgClientLike>;
  query<T = Record<string, unknown>>(text: string, values?: unknown[]): Promise<PgQueryResult<T>>;
}

export interface PgTransactionOptions {
  isolationLevel?: 'READ COMMITTED' | 'REPEATABLE READ' | 'SERIALIZABLE';
  maxRetries?: number;
  retryDelayMs?: number;
  readOnly?: boolean;
}

export interface PgHealthReport {
  ok: boolean;
  engine: 'postgres';
  server_version: string | null;
  postgis_installed: boolean;
  table_count: number;
  checked_at: string;
  error?: string;
}

const TRANSIENT_PG_CODES = new Set([
  '40001', // serialization_failure
  '40P01', // deadlock_detected
  '55P03', // lock_not_available
  '57P01', // admin_shutdown
  '08006', // connection_failure
]);

function getPgErrorCode(err: unknown): string | undefined {
  if (err && typeof err === 'object' && 'code' in err) {
    const code = (err as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function assertSafeIdentifier(name: string): string {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name)) {
    throw new Error(`Invalid SQL savepoint identifier: ${name}`);
  }
  return name;
}

export async function withPgTransaction<T>(
  pool: PgPoolLike,
  fn: (client: PgClientLike) => Promise<T>,
  options: PgTransactionOptions = {}
): Promise<T> {
  const maxRetries = Math.max(0, Math.min(options.maxRetries ?? 2, 5));
  const retryDelayMs = Math.max(10, options.retryDelayMs ?? 60);
  const beginSql = options.readOnly
    ? `BEGIN READ ONLY${options.isolationLevel ? ` ISOLATION LEVEL ${options.isolationLevel}` : ''}`
    : `BEGIN${options.isolationLevel ? ` ISOLATION LEVEL ${options.isolationLevel}` : ''}`;

  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const client = await pool.connect();
    let brokenConnection = false;
    try {
      await client.query(beginSql);
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      lastError = err;
      try {
        await client.query('ROLLBACK');
      } catch {
        brokenConnection = true;
      }

      const code = getPgErrorCode(err);
      const canRetry = Boolean(code && TRANSIENT_PG_CODES.has(code)) && attempt < maxRetries;
      if (!canRetry) {
        throw err;
      }
      await delay(retryDelayMs * (attempt + 1));
    } finally {
      client.release(brokenConnection);
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Postgres transaction failed after retries.');
}

export async function withPgSavepoint<T>(
  client: PgClientLike,
  savepointName: string,
  fn: () => Promise<T>
): Promise<T> {
  const safeName = assertSafeIdentifier(savepointName);
  await client.query(`SAVEPOINT ${safeName}`);
  try {
    const result = await fn();
    await client.query(`RELEASE SAVEPOINT ${safeName}`);
    return result;
  } catch (err) {
    try {
      await client.query(`ROLLBACK TO SAVEPOINT ${safeName}`);
      await client.query(`RELEASE SAVEPOINT ${safeName}`);
    } catch {
      // Parent transaction will roll back cleanly.
    }
    throw err;
  }
}

export async function verifyPgHealth(pool: PgPoolLike): Promise<PgHealthReport> {
  const checkedAt = new Date().toISOString();
  try {
    const versionRes = await pool.query<{ version: string }>('SELECT version() AS version');
    const tablesRes = await pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`
    );
    const postgisRes = await pool.query<{ installed: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'postgis') AS installed`
    );

    return {
      ok: true,
      engine: 'postgres',
      server_version: versionRes.rows[0]?.version ?? null,
      postgis_installed: Boolean(postgisRes.rows[0]?.installed),
      table_count: Number(tablesRes.rows[0]?.count ?? 0),
      checked_at: checkedAt,
    };
  } catch (err) {
    return {
      ok: false,
      engine: 'postgres',
      server_version: null,
      postgis_installed: false,
      table_count: 0,
      checked_at: checkedAt,
      error: err instanceof Error ? err.message : 'Postgres health check failed.',
    };
  }
}
