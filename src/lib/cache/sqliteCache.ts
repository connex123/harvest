import fs from 'node:fs';
import path from 'node:path';

interface CacheRow {
  value_json: string;
  expires_at: number;
  created_at: number;
}

interface SqliteStatementLike {
  run: (...params: unknown[]) => unknown;
  get: (...params: unknown[]) => unknown;
}

interface SqliteDatabaseLike {
  exec: (sql: string) => void;
  prepare: (sql: string) => SqliteStatementLike;
}

interface CacheStats {
  backend: 'node:sqlite' | 'memory-fallback';
  dbPath: string | null;
  hits: number;
  misses: number;
  writes: number;
  entriesCount: number;
}

const g = globalThis as unknown as {
  __harvestSqliteDb?: SqliteDatabaseLike | null;
  __harvestSqliteFailed?: boolean;
  __harvestMemoryCache?: Map<string, { valueJson: string; expiresAt: number; createdAt: number }>;
  __harvestCacheStats?: { hits: number; misses: number; writes: number };
};

if (!g.__harvestMemoryCache) {
  g.__harvestMemoryCache = new Map();
}
if (!g.__harvestCacheStats) {
  g.__harvestCacheStats = { hits: 0, misses: 0, writes: 0 };
}

function getDbPath(): string {
  return process.env.HARVEST_CACHE_DB_PATH || path.join(process.cwd(), 'data', 'harvest-cache.sqlite');
}

function getSqliteDb(): SqliteDatabaseLike | null {
  if (g.__harvestSqliteFailed) return null;
  if (g.__harvestSqliteDb) return g.__harvestSqliteDb;

  try {
    const dbPath = getDbPath();
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    // Load built-in node:sqlite without bundling it into Next client/webpack graph
    const req = eval('require') as NodeRequire;
    const sqliteMod = req('node:sqlite') as {
      DatabaseSync: new (filePath: string) => SqliteDatabaseLike;
    };
    const db = new sqliteMod.DatabaseSync(dbPath);
    db.exec(`
      CREATE TABLE IF NOT EXISTS cache_entries (
        cache_key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_cache_expires ON cache_entries(expires_at);
    `);
    g.__harvestSqliteDb = db;
    return db;
  } catch {
    g.__harvestSqliteFailed = true;
    return null;
  }
}

export function getCached<T>(key: string): T | null {
  const nowSec = Math.floor(Date.now() / 1000);
  const stats = g.__harvestCacheStats!;
  const db = getSqliteDb();

  if (db) {
    try {
      const row = db
        .prepare('SELECT value_json, expires_at, created_at FROM cache_entries WHERE cache_key = ?')
        .get(key) as CacheRow | undefined;

      if (row && row.expires_at > nowSec) {
        stats.hits += 1;
        return JSON.parse(row.value_json) as T;
      }
      if (row && row.expires_at <= nowSec) {
        db.prepare('DELETE FROM cache_entries WHERE cache_key = ?').run(key);
      }
    } catch {
      // Fallback to in-memory map if sqlite read fails
    }
  }

  const mem = g.__harvestMemoryCache!.get(key);
  if (mem && mem.expiresAt > nowSec) {
    stats.hits += 1;
    return JSON.parse(mem.valueJson) as T;
  }
  if (mem) {
    g.__harvestMemoryCache!.delete(key);
  }

  stats.misses += 1;
  return null;
}

const MAX_MEMORY_ENTRIES = 2000;

export function setCached<T>(key: string, value: T, ttlSeconds: number): void {
  const nowSec = Math.floor(Date.now() / 1000);
  const expiresAt = nowSec + Math.max(1, Math.floor(ttlSeconds));
  const valueJson = JSON.stringify(value);
  const stats = g.__harvestCacheStats!;
  stats.writes += 1;

  const db = getSqliteDb();

  // The in-memory map is only a fallback when SQLite is unavailable; keep it bounded.
  if (!db) {
    const mem = g.__harvestMemoryCache!;
    mem.delete(key);
    mem.set(key, { valueJson, expiresAt, createdAt: nowSec });
    while (mem.size > MAX_MEMORY_ENTRIES) {
      const oldest = mem.keys().next().value;
      if (oldest === undefined) break;
      mem.delete(oldest);
    }
  }

  // Periodically drop expired rows so the cache file doesn't grow without bound.
  if (db && stats.writes % 200 === 0) {
    try {
      db.prepare('DELETE FROM cache_entries WHERE expires_at <= ?').run(nowSec);
    } catch {
      // Non-fatal
    }
  }

  if (db) {
    try {
      db.prepare(
        `INSERT INTO cache_entries (cache_key, value_json, expires_at, created_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(cache_key) DO UPDATE SET
           value_json = excluded.value_json,
           expires_at = excluded.expires_at,
           created_at = excluded.created_at`
      ).run(key, valueJson, expiresAt, nowSec);
    } catch {
      // Non-fatal: the value is simply not cached
    }
  }
}

export function clearCache(): void {
  g.__harvestMemoryCache?.clear();
  const db = getSqliteDb();
  if (db) {
    try {
      db.exec('DELETE FROM cache_entries');
    } catch {
      // Ignore
    }
  }
}

export function getCacheStats(): CacheStats {
  const db = getSqliteDb();
  let entriesCount = g.__harvestMemoryCache?.size ?? 0;
  if (db) {
    try {
      const row = db.prepare('SELECT COUNT(*) as cnt FROM cache_entries').get() as { cnt?: number } | undefined;
      if (typeof row?.cnt === 'number') {
        entriesCount = row.cnt;
      }
    } catch {
      // Keep memory count
    }
  }
  const stats = g.__harvestCacheStats ?? { hits: 0, misses: 0, writes: 0 };
  return {
    backend: db ? 'node:sqlite' : 'memory-fallback',
    dbPath: db ? getDbPath() : null,
    hits: stats.hits,
    misses: stats.misses,
    writes: stats.writes,
    entriesCount,
  };
}
