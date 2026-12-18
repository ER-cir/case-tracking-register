import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DatabaseSync as SqliteDatabaseSync, SQLInputValue } from 'node:sqlite';
import { Pool } from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const SERVER_ROOT = path.resolve(__dirname, '..', '..');
export const DATA_DIR = path.join(SERVER_ROOT, 'data');
export const UPLOADS_DIR = path.join(SERVER_ROOT, 'uploads');

export interface RunResult {
  lastInsertRowid: number;
  changes: number;
}

export interface AsyncDatabase {
  get<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T | undefined>;
  all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T[]>;
  run(sql: string, ...params: unknown[]): Promise<RunResult>;
  exec(sql: string): Promise<void>;
}

let sqliteInstance: SqliteDatabaseSync | null = null;
let pgPool: Pool | null = null;
let initializedPromise: Promise<void> | null = null;
let activeMode: 'postgres' | 'sqlite' | null = null;

function getPostgresConnectionString(): string {
  return (process.env.DATABASE_URL || process.env.POSTGRES_URL || '').trim();
}

export function isPostgres(): boolean {
  if (activeMode) return activeMode === 'postgres';
  return getPostgresConnectionString().length > 0;
}

/**
 * Converts SQLite `?` positional placeholders into PostgreSQL `$1, $2, ...`
 * while skipping single-quoted string literals.
 */
export function convertPlaceholdersToPg(sql: string): string {
  let result = '';
  let paramIndex = 1;
  let inSingleQuote = false;

  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'") {
      result += ch;
      if (inSingleQuote && sql[i + 1] === "'") {
        result += sql[++i];
      } else {
        inSingleQuote = !inSingleQuote;
      }
      continue;
    }
    if (!inSingleQuote && ch === '?') {
      result += `$${paramIndex++}`;
      continue;
    }
    result += ch;
  }

  return result;
}

/**
 * Tables that do NOT have a serial `id` primary key column.
 */
const TABLES_WITHOUT_ID = new Set(['app_settings', 'role_permissions']);

function maybeAppendReturningId(sql: string): string {
  const trimmed = sql.trim();
  if (!/^INSERT\s+INTO\s+/i.test(trimmed)) return trimmed;
  if (/\bRETURNING\b/i.test(trimmed)) return trimmed;

  const match = trimmed.match(/^INSERT\s+INTO\s+["`]?([a-zA-Z0-9_]+)["`]?/i);
  const tableName = match?.[1]?.toLowerCase();
  if (tableName && TABLES_WITHOUT_ID.has(tableName)) {
    return trimmed;
  }

  const withoutTrailingSemi = trimmed.replace(/;\s*$/, '');
  return `${withoutTrailingSemi} RETURNING id`;
}

function toSqliteParams(params: unknown[]): SQLInputValue[] {
  return params.map((p) => {
    if (p === undefined) return null;
    if (typeof p === 'boolean') return p ? 1 : 0;
    return p as SQLInputValue;
  });
}

async function ensureConnected(): Promise<void> {
  if (sqliteInstance || pgPool) return;
  await initDatabase();
}

export const db: AsyncDatabase = {
  async get<T = Record<string, unknown>>(
    sql: string,
    ...params: unknown[]
  ): Promise<T | undefined> {
    await ensureConnected();
    if (pgPool) {
      const pgSql = convertPlaceholdersToPg(sql);
      const res = await pgPool.query(pgSql, params);
      return (res.rows[0] as T | undefined) ?? undefined;
    }
    const row = sqliteInstance!.prepare(sql).get(...toSqliteParams(params));
    return row as T | undefined;
  },

  async all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T[]> {
    await ensureConnected();
    if (pgPool) {
      const pgSql = convertPlaceholdersToPg(sql);
      const res = await pgPool.query(pgSql, params);
      return res.rows as T[];
    }
    const rows = sqliteInstance!.prepare(sql).all(...toSqliteParams(params));
    return rows as unknown as T[];
  },

  async run(sql: string, ...params: unknown[]): Promise<RunResult> {
    await ensureConnected();
    if (pgPool) {
      const withReturning = maybeAppendReturningId(sql);
      const pgSql = convertPlaceholdersToPg(withReturning);
      const res = await pgPool.query(pgSql, params);
      const insertedId =
        res.rows && res.rows.length > 0 && res.rows[0]?.id !== undefined
          ? Number(res.rows[0].id)
          : 0;
      return {
        lastInsertRowid: insertedId,
        changes: res.rowCount ?? 0,
      };
    }
    const info = sqliteInstance!.prepare(sql).run(...toSqliteParams(params));
    return {
      lastInsertRowid: Number(info.lastInsertRowid ?? 0),
      changes: Number(info.changes ?? 0),
    };
  },

  async exec(sql: string): Promise<void> {
    await ensureConnected();
    if (pgPool) {
      await pgPool.query(sql);
      return;
    }
    sqliteInstance!.exec(sql);
  },
};

export async function closeDatabase(): Promise<void> {
  initializedPromise = null;
  activeMode = null;

  if (sqliteInstance) {
    sqliteInstance.close();
    sqliteInstance = null;
  }
  if (pgPool) {
    await pgPool.end();
    pgPool = null;
  }
}

export async function initDatabase(customSqlitePath?: string): Promise<void> {
  if (sqliteInstance || pgPool) {
    await closeDatabase();
  }

  const pgConnStr = getPostgresConnectionString();
  const usePostgres = !customSqlitePath && pgConnStr.length > 0;

  if (!process.env.VERCEL) {
    try {
      fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    } catch {
      // Ignore read-only filesystem errors
    }
  }

  if (usePostgres) {
    activeMode = 'postgres';
    pgPool = new Pool({
      connectionString: pgConnStr,
      ssl: { rejectUnauthorized: false },
      max: 5,
      idleTimeoutMillis: 20_000,
      connectionTimeoutMillis: 10_000,
    });
    await createPostgresSchema(pgPool);
  } else {
    activeMode = 'sqlite';
    const dbPath = customSqlitePath ?? process.env.DB_PATH ?? path.join(DATA_DIR, 'cases.db');

    if (dbPath !== ':memory:' && !process.env.VERCEL) {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }

    // Dynamic import so Vercel Node 20/22 with Postgres never loads node:sqlite
    const { DatabaseSync } = await import('node:sqlite');
    const sqlite = new DatabaseSync(dbPath);

    if (dbPath !== ':memory:') {
      sqlite.exec('PRAGMA journal_mode = WAL;');
    }
    sqlite.exec('PRAGMA foreign_keys = ON;');

    createSqliteSchema(sqlite);
    sqliteInstance = sqlite;
  }

  // Seed default role permissions (lazy import to avoid circular dependency at module load)
  const { seedDefaultRolePermissions } = await import('../services/permissionService.js');
  await seedDefaultRolePermissions();
}

/**
 * Singleton idempotent initializer for Vercel Serverless cold starts and local startup.
 */
export function ensureInitialized(): Promise<void> {
  if (!initializedPromise) {
    initializedPromise = (async () => {
      await initDatabase();
      const { seedDatabase } = await import('./seed.js');
      await seedDatabase();
    })().catch((err) => {
      initializedPromise = null;
      throw err;
    });
  }
  return initializedPromise;
}

// Backwards-compatible aliases
export const initDb = initDatabase;
export const closeDb = closeDatabase;

function createSqliteSchema(sqlite: SqliteDatabaseSync): void {
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('POLICE', 'NURSE', 'DOCTOR', 'ADMIN')),
      department TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      is_on_duty INTEGER NOT NULL DEFAULT 0,
      custom_permissions_json TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS cases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tracking_code TEXT UNIQUE NOT NULL,
      police_doc_no TEXT NOT NULL,
      police_station TEXT NOT NULL,
      officer_name TEXT NOT NULL,
      officer_phone TEXT NOT NULL DEFAULT '',
      patient_name TEXT NOT NULL,
      patient_hn TEXT NOT NULL DEFAULT '',
      patient_cid TEXT NOT NULL DEFAULT '',
      case_type TEXT NOT NULL DEFAULT 'ทำร้ายร่างกาย',
      incident_date TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      priority TEXT NOT NULL DEFAULT 'NORMAL' CHECK(priority IN ('URGENT', 'HIGH', 'NORMAL')),
      status TEXT NOT NULL DEFAULT 'SUBMITTED' CHECK(status IN (
        'SUBMITTED', 'RECEIVED', 'ASSIGNED', 'IN_PROGRESS',
        'NEEDS_INFO', 'DOCTOR_DONE', 'READY_FOR_PICKUP', 'DELIVERED'
      )),
      created_by INTEGER NOT NULL REFERENCES users(id),
      received_by INTEGER REFERENCES users(id),
      assigned_doctor_id INTEGER REFERENCES users(id),
      due_date TEXT,
      doctor_summary TEXT NOT NULL DEFAULT '',
      pickup_receiver_name TEXT NOT NULL DEFAULT '',
      delivered_at TEXT,
      sla_near_notified INTEGER NOT NULL DEFAULT 0,
      sla_overdue_notified INTEGER NOT NULL DEFAULT 0,
      expedite_count INTEGER NOT NULL DEFAULT 0,
      last_expedited_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS case_timeline (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      case_id INTEGER NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
      from_status TEXT,
      to_status TEXT NOT NULL,
      actor_id INTEGER NOT NULL REFERENCES users(id),
      actor_name TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      comment TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS case_attachments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      case_id INTEGER NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
      filename TEXT NOT NULL,
      original_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size INTEGER NOT NULL,
      url TEXT NOT NULL,
      uploaded_by INTEGER NOT NULL REFERENCES users(id),
      uploaded_by_name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      case_id INTEGER REFERENCES cases(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'INFO',
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      endpoint TEXT UNIQUE NOT NULL,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS role_permissions (
      role TEXT PRIMARY KEY,
      permissions_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      username TEXT NOT NULL DEFAULT '',
      action TEXT NOT NULL,
      target_type TEXT NOT NULL DEFAULT '',
      target_id TEXT NOT NULL DEFAULT '',
      details TEXT NOT NULL DEFAULT '',
      ip_address TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_cases_status ON cases(status);
    CREATE INDEX IF NOT EXISTS idx_cases_assigned_doctor ON cases(assigned_doctor_id);
    CREATE INDEX IF NOT EXISTS idx_cases_tracking_code ON cases(tracking_code);
    CREATE INDEX IF NOT EXISTS idx_timeline_case_id ON case_timeline(case_id);
    CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON notifications(user_id, is_read);
    CREATE INDEX IF NOT EXISTS idx_audit_log_user_id ON audit_log(user_id);
    CREATE INDEX IF NOT EXISTS idx_audit_log_created_at ON audit_log(created_at);
  `);

  // Safe migrations for existing SQLite databases
  const caseCols = sqlite.prepare('PRAGMA table_info(cases)').all() as Array<{ name: string }>;
  const colNames = new Set(caseCols.map((c) => c.name));
  if (!colNames.has('expedite_count')) {
    sqlite.exec('ALTER TABLE cases ADD COLUMN expedite_count INTEGER NOT NULL DEFAULT 0;');
  }
  if (!colNames.has('last_expedited_at')) {
    sqlite.exec('ALTER TABLE cases ADD COLUMN last_expedited_at TEXT;');
  }

  const userCols = sqlite.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>;
  const userColNames = new Set(userCols.map((c) => c.name));
  if (!userColNames.has('custom_permissions_json')) {
    sqlite.exec('ALTER TABLE users ADD COLUMN custom_permissions_json TEXT;');
  }

  const auditCols = sqlite.prepare('PRAGMA table_info(audit_log)').all() as Array<{ name: string }>;
  const auditColNames = new Set(auditCols.map((c) => c.name));
  if (!auditColNames.has('ip_address')) {
    sqlite.exec("ALTER TABLE audit_log ADD COLUMN ip_address TEXT NOT NULL DEFAULT '';");
  }
}

async function createPostgresSchema(pool: Pool): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('POLICE', 'NURSE', 'DOCTOR', 'ADMIN')),
      department TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      is_on_duty INTEGER NOT NULL DEFAULT 0,
      custom_permissions_json TEXT,
      created_at TEXT NOT NULL DEFAULT (to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
    );

    CREATE TABLE IF NOT EXISTS cases (
      id SERIAL PRIMARY KEY,
      tracking_code TEXT UNIQUE NOT NULL,
      police_doc_no TEXT NOT NULL,
      police_station TEXT NOT NULL,
      officer_name TEXT NOT NULL,
      officer_phone TEXT NOT NULL DEFAULT '',
      patient_name TEXT NOT NULL,
      patient_hn TEXT NOT NULL DEFAULT '',
      patient_cid TEXT NOT NULL DEFAULT '',
      case_type TEXT NOT NULL DEFAULT 'ทำร้ายร่างกาย',
      incident_date TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      priority TEXT NOT NULL DEFAULT 'NORMAL' CHECK(priority IN ('URGENT', 'HIGH', 'NORMAL')),
      status TEXT NOT NULL DEFAULT 'SUBMITTED' CHECK(status IN (
        'SUBMITTED', 'RECEIVED', 'ASSIGNED', 'IN_PROGRESS',
        'NEEDS_INFO', 'DOCTOR_DONE', 'READY_FOR_PICKUP', 'DELIVERED'
      )),
      created_by INTEGER NOT NULL REFERENCES users(id),
      received_by INTEGER REFERENCES users(id),
      assigned_doctor_id INTEGER REFERENCES users(id),
      due_date TEXT,
      doctor_summary TEXT NOT NULL DEFAULT '',
      pickup_receiver_name TEXT NOT NULL DEFAULT '',
      delivered_at TEXT,
      sla_near_notified INTEGER NOT NULL DEFAULT 0,
      sla_overdue_notified INTEGER NOT NULL DEFAULT 0,
      expedite_count INTEGER NOT NULL DEFAULT 0,
      last_expedited_at TEXT,
      created_at TEXT NOT NULL DEFAULT (to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
      updated_at TEXT NOT NULL DEFAULT (to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
    );

    CREATE TABLE IF NOT EXISTS case_timeline (
      id SERIAL PRIMARY KEY,
      case_id INTEGER NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
      from_status TEXT,
      to_status TEXT NOT NULL,
      actor_id INTEGER NOT NULL REFERENCES users(id),
      actor_name TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      comment TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
    );

    CREATE TABLE IF NOT EXISTS case_attachments (
      id SERIAL PRIMARY KEY,
      case_id INTEGER NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
      filename TEXT NOT NULL,
      original_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size INTEGER NOT NULL,
      url TEXT NOT NULL,
      uploaded_by INTEGER NOT NULL REFERENCES users(id),
      uploaded_by_name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      case_id INTEGER REFERENCES cases(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'INFO',
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
    );

    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      endpoint TEXT UNIQUE NOT NULL,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS role_permissions (
      role TEXT PRIMARY KEY,
      permissions_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_log (
      id SERIAL PRIMARY KEY,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      username TEXT NOT NULL DEFAULT '',
      action TEXT NOT NULL,
      target_type TEXT NOT NULL DEFAULT '',
      target_id TEXT NOT NULL DEFAULT '',
      details TEXT NOT NULL DEFAULT '',
      ip_address TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
    );

    CREATE INDEX IF NOT EXISTS idx_cases_status ON cases(status);
    CREATE INDEX IF NOT EXISTS idx_cases_assigned_doctor ON cases(assigned_doctor_id);
    CREATE INDEX IF NOT EXISTS idx_cases_tracking_code ON cases(tracking_code);
    CREATE INDEX IF NOT EXISTS idx_timeline_case_id ON case_timeline(case_id);
    CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON notifications(user_id, is_read);
    CREATE INDEX IF NOT EXISTS idx_audit_log_user_id ON audit_log(user_id);
    CREATE INDEX IF NOT EXISTS idx_audit_log_created_at ON audit_log(created_at);
  `);

  // Safe migrations for existing PostgreSQL tables
  await pool.query(`
    ALTER TABLE cases ADD COLUMN IF NOT EXISTS expedite_count INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE cases ADD COLUMN IF NOT EXISTS last_expedited_at TEXT;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS custom_permissions_json TEXT;
    ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS ip_address TEXT NOT NULL DEFAULT '';
  `);
}
