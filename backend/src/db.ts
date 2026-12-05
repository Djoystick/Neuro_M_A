// SQLite-ядро (A3): одна БД для лимитов, кэша, досье, истории тем и учёта токенов.
// Встроенный node:sqlite (Node 24), внешних зависимостей нет.
// @ts-ignore — типы node:sqlite могут отсутствовать в @types/bun, рантайм Node 24
import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';

const DB_PATH = process.env.APP_DB_PATH ?? 'data/app.db';

let db: any = null;

export function getDb(): any {
  if (db) return db;
  const dir = dirname(DB_PATH);
  if (dir && dir !== '.') mkdirSync(dir, { recursive: true });
  db = new DatabaseSync(DB_PATH);
  db.exec(`
    CREATE TABLE IF NOT EXISTS limits (
      day TEXT NOT NULL,
      key TEXT NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (day, key)
    );
    CREATE TABLE IF NOT EXISTS cache (
      key TEXT PRIMARY KEY,
      response TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS clients (
      thread_id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      business TEXT NOT NULL,
      region TEXT NOT NULL,
      tone TEXT NOT NULL,
      notes TEXT,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS onboarding_sessions (
      thread_id INTEGER PRIMARY KEY,
      step INTEGER NOT NULL DEFAULT 0,
      data TEXT NOT NULL DEFAULT '{}',
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS login_tokens (
      code TEXT PRIMARY KEY,
      user_json TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS user_settings (
      user_id INTEGER PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS thread_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      thread_id INTEGER NOT NULL,
      role TEXT NOT NULL,
      text TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_thread_history_thread ON thread_history(thread_id, id);
    CREATE TABLE IF NOT EXISTS usage_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slot TEXT NOT NULL,
      model TEXT NOT NULL,
      provider TEXT,
      prompt_tokens INTEGER NOT NULL DEFAULT 0,
      completion_tokens INTEGER NOT NULL DEFAULT 0,
      total_tokens INTEGER NOT NULL DEFAULT 0,
      cached INTEGER NOT NULL DEFAULT 0,
      user_id INTEGER,
      thread_id INTEGER,
      created_at INTEGER NOT NULL
    );
  `);
  try { db.exec('ALTER TABLE usage_log ADD COLUMN user_id INTEGER'); } catch {}
  try { db.exec('ALTER TABLE usage_log ADD COLUMN thread_id INTEGER'); } catch {}
  migrateClientsJson();
  return db;
}

function migrateClientsJson(): void {
  try {
    const count = getDb().prepare('SELECT COUNT(*) as c FROM clients').get() as { c: number };
    if (count.c > 0) return;
    const jsonPath = 'config/clients.json';
    if (!existsSync(jsonPath)) return;
    const raw = JSON.parse(readFileSync(jsonPath, 'utf8')) as Record<string, any>;
    const stmt = getDb().prepare('INSERT OR IGNORE INTO clients (thread_id, name, business, region, tone, notes, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
    for (const [k, v] of Object.entries(raw)) {
      stmt.run(Number(k), v.name ?? '', v.business ?? '', v.region ?? '', v.tone ?? '', v.notes ?? null, v.updated_at ?? new Date().toISOString());
    }
  } catch {
    // миграция не критична
  }
}

export function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

export function cacheGet(key: string): string | null {
  const row = getDb().prepare('SELECT response, expires_at FROM cache WHERE key = ?').get(key) as { response: string; expires_at: number } | undefined;
  if (!row) return null;
  if (row.expires_at <= Date.now()) {
    getDb().prepare('DELETE FROM cache WHERE key = ?').run(key);
    return null;
  }
  return row.response;
}

export function cacheSet(key: string, response: string, ttlMs = 24 * 60 * 60 * 1000): void {
  const now = Date.now();
  getDb().prepare('INSERT INTO cache (key, response, created_at, expires_at) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET response=excluded.response, created_at=excluded.created_at, expires_at=excluded.expires_at').run(key, response, now, now + ttlMs);
}

export function cacheKey(slot: string, system: string, user: string, maxTokens?: number, temperature?: number): string {
  const s = slot + '|' + system + '|' + user + '|' + String(maxTokens ?? '') + '|' + String(temperature ?? '');
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619);
    h2 = Math.imul(h2 ^ c, 16777619) >>> 0;
  }
  return slot + ':' + (h1 >>> 0).toString(16) + '-' + h2.toString(16);
}

export function logUsage(slot: string, model: string, provider: string | undefined, usage: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number }, cached = false, ctx: { userId?: number; threadId?: number } = {}): void {
  try {
    getDb().prepare('INSERT INTO usage_log (slot, model, provider, prompt_tokens, completion_tokens, total_tokens, cached, user_id, thread_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(slot, model, provider ?? null, usage.prompt_tokens ?? 0, usage.completion_tokens ?? 0, usage.total_tokens ?? 0, cached ? 1 : 0, ctx.userId ?? null, ctx.threadId ?? null, Date.now());
  } catch {
    // учёт не должен ронять команду
  }
}
