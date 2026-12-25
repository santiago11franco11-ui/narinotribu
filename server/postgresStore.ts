import pg from 'pg';

const { Pool } = pg;

export interface PostgresStorageStats {
  enabled: boolean;
  connected: boolean;
  hasPersistedState: boolean;
  mediaCount: number;
}

let pool: pg.Pool | null = null;
let initialized = false;
let initPromise: Promise<boolean> | null = null;
let lastStateSaveTimer: ReturnType<typeof setTimeout> | null = null;
let pendingSerializedState: string | null = null;
let saveInFlight = false;

function getEffectiveDatabaseUrl(): string | null {
  const raw = (process.env.DATABASE_URL || '').trim();
  if (!raw || raw === 'MY_DATABASE_URL') return null;
  if (!/^postgres(ql)?:\/\//i.test(raw)) return null;
  return raw;
}

function shouldUseSsl(dbUrl: string): false | { rejectUnauthorized: boolean } {
  const lower = dbUrl.toLowerCase();
  // Railway internal private networking and local Docker do not require TLS
  if (
    lower.includes('railway.internal') ||
    lower.includes('localhost') ||
    lower.includes('127.0.0.1') ||
    lower.includes('sslmode=disable')
  ) {
    return false;
  }
  return { rejectUnauthorized: false };
}

export function isPostgresConfigured(): boolean {
  return Boolean(getEffectiveDatabaseUrl());
}

export function isPostgresReady(): boolean {
  return Boolean(pool && initialized);
}

export async function initPostgresStore(): Promise<boolean> {
  if (initialized) return Boolean(pool);
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const dbUrl = getEffectiveDatabaseUrl();
    if (!dbUrl) {
      return false;
    }

    try {
      pool = new Pool({
        connectionString: dbUrl,
        ssl: shouldUseSsl(dbUrl),
        max: 6,
        idleTimeoutMillis: 30_000,
        connectionTimeoutMillis: 10_000,
      });

      await pool.query(`
        CREATE TABLE IF NOT EXISTS tribu_app_state (
          id TEXT PRIMARY KEY,
          payload JSONB NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS tribu_media_files (
          filename TEXT PRIMARY KEY,
          mime_type TEXT NOT NULL,
          bytes BYTEA NOT NULL,
          size_bytes INTEGER NOT NULL DEFAULT 0,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      initialized = true;
      console.log('[Postgres] Storage connected and ready.');
      return true;
    } catch (error) {
      console.error('[Postgres] Failed to initialize storage (falling back to local disk):', error);
      if (pool) {
        await pool.end().catch(() => {});
      }
      pool = null;
      initialized = false;
      return false;
    } finally {
      initPromise = null;
    }
  })();

  return initPromise;
}

export async function loadStateFromPostgres<T>(): Promise<T | null> {
  if (!pool || !initialized) return null;
  try {
    const result = await pool.query<{ payload: T }>(
      `SELECT payload FROM tribu_app_state WHERE id = $1 LIMIT 1`,
      ['main']
    );
    const row = result.rows[0];
    if (!row || !row.payload || typeof row.payload !== 'object') {
      return null;
    }
    return row.payload;
  } catch (error) {
    console.error('[Postgres] Could not load persisted state:', error);
    return null;
  }
}

async function flushPendingStateSave(): Promise<void> {
  if (saveInFlight || !pool || !initialized || !pendingSerializedState) return;
  const payload = pendingSerializedState;
  pendingSerializedState = null;
  saveInFlight = true;
  try {
    await pool.query(
      `
        INSERT INTO tribu_app_state (id, payload, updated_at)
        VALUES ($1, $2::jsonb, NOW())
        ON CONFLICT (id) DO UPDATE
        SET payload = EXCLUDED.payload, updated_at = NOW();
      `,
      ['main', payload]
    );
  } catch (error) {
    console.error('[Postgres] Failed to persist state snapshot:', error);
  } finally {
    saveInFlight = false;
    if (pendingSerializedState) {
      void flushPendingStateSave();
    }
  }
}

export function scheduleSaveStateToPostgres(serializedJson: string, immediate = false): void {
  if (!pool || !initialized) return;
  pendingSerializedState = serializedJson;
  if (lastStateSaveTimer) {
    clearTimeout(lastStateSaveTimer);
    lastStateSaveTimer = null;
  }
  if (immediate) {
    void flushPendingStateSave();
    return;
  }
  lastStateSaveTimer = setTimeout(() => {
    lastStateSaveTimer = null;
    void flushPendingStateSave();
  }, 150);
}

export async function saveStateToPostgresNow(serializedJson: string): Promise<boolean> {
  if (!pool || !initialized) return false;
  try {
    await pool.query(
      `
        INSERT INTO tribu_app_state (id, payload, updated_at)
        VALUES ($1, $2::jsonb, NOW())
        ON CONFLICT (id) DO UPDATE
        SET payload = EXCLUDED.payload, updated_at = NOW();
      `,
      ['main', serializedJson]
    );
    return true;
  } catch (error) {
    console.error('[Postgres] Immediate state save failed:', error);
    return false;
  }
}

export async function saveMediaToPostgres(
  filename: string,
  mimeType: string,
  bytes: Buffer
): Promise<boolean> {
  if (!pool || !initialized) return false;
  if (!/^[a-zA-Z0-9._-]+$/.test(filename)) return false;
  try {
    await pool.query(
      `
        INSERT INTO tribu_media_files (filename, mime_type, bytes, size_bytes, created_at)
        VALUES ($1, $2, $3, $4, NOW())
        ON CONFLICT (filename) DO UPDATE
        SET mime_type = EXCLUDED.mime_type,
            bytes = EXCLUDED.bytes,
            size_bytes = EXCLUDED.size_bytes;
      `,
      [filename, mimeType || 'application/octet-stream', bytes, bytes.length]
    );
    return true;
  } catch (error) {
    console.error(`[Postgres] Failed to save media "${filename}":`, error);
    return false;
  }
}

export async function loadMediaFromPostgres(
  filename: string
): Promise<{ mimeType: string; bytes: Buffer } | null> {
  if (!pool || !initialized) return null;
  if (!/^[a-zA-Z0-9._-]+$/.test(filename)) return null;
  try {
    const res = await pool.query<{ mime_type: string; bytes: Buffer }>(
      `SELECT mime_type, bytes FROM tribu_media_files WHERE filename = $1 LIMIT 1`,
      [filename]
    );
    const row = res.rows[0];
    if (!row || !row.bytes) return null;
    return { mimeType: row.mime_type || 'application/octet-stream', bytes: row.bytes };
  } catch (error) {
    console.error(`[Postgres] Failed to load media "${filename}":`, error);
    return null;
  }
}

export async function deleteMediaFromPostgres(filename: string): Promise<void> {
  if (!pool || !initialized) return;
  if (!/^[a-zA-Z0-9._-]+$/.test(filename)) return;
  try {
    await pool.query(`DELETE FROM tribu_media_files WHERE filename = $1`, [filename]);
  } catch (error) {
    console.error(`[Postgres] Failed to delete media "${filename}":`, error);
  }
}

export async function getPostgresStorageStats(): Promise<PostgresStorageStats> {
  if (!pool || !initialized) {
    return {
      enabled: isPostgresConfigured(),
      connected: false,
      hasPersistedState: false,
      mediaCount: 0,
    };
  }
  try {
    const [stateRes, mediaRes] = await Promise.all([
      pool.query<{ exists: boolean }>(
        `SELECT EXISTS(SELECT 1 FROM tribu_app_state WHERE id = 'main') AS exists`
      ),
      pool.query<{ count: string }>(`SELECT COUNT(*)::text AS count FROM tribu_media_files`),
    ]);
    return {
      enabled: true,
      connected: true,
      hasPersistedState: Boolean(stateRes.rows[0]?.exists),
      mediaCount: Number(mediaRes.rows[0]?.count || 0),
    };
  } catch {
    return {
      enabled: true,
      connected: false,
      hasPersistedState: false,
      mediaCount: 0,
    };
  }
}

export async function closePostgresStore(): Promise<void> {
  if (lastStateSaveTimer) {
    clearTimeout(lastStateSaveTimer);
    lastStateSaveTimer = null;
  }
  if (pendingSerializedState && pool && initialized) {
    await flushPendingStateSave();
  }
  if (pool) {
    await pool.end().catch(() => {});
    pool = null;
    initialized = false;
  }
}
