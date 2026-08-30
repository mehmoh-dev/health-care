import { neon } from "@neondatabase/serverless";

/**
 * Neon (serverless Postgres) access over HTTP - ideal for Vercel.
 * Enabled when DATABASE_URL is set; otherwise the store/sessions fall back
 * to local file / in-memory storage so local dev works with no database.
 */

export function dbEnabled(): boolean {
  return !!process.env.DATABASE_URL;
}

let _sql: ReturnType<typeof neon> | null = null;

export function sql() {
  if (!_sql) _sql = neon(process.env.DATABASE_URL!);
  return _sql;
}

let _schema: Promise<void> | null = null;

/** Creates tables on first use (idempotent, cached per instance). */
export function ensureSchema(): Promise<void> {
  if (_schema) return _schema;
  _schema = (async () => {
    const q = sql();
    await q`CREATE TABLE IF NOT EXISTS appointments (
      id TEXT PRIMARY KEY,
      created_at BIGINT NOT NULL,
      data JSONB NOT NULL
    )`;
    await q`CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      updated_at BIGINT NOT NULL,
      data JSONB NOT NULL
    )`;
  })().catch((err) => {
    _schema = null; // allow retry on a later request
    throw err;
  });
  return _schema;
}
