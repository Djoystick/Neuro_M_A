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
    CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_tg_id INTEGER NOT NULL UNIQUE,
      name TEXT NOT NULL,
      username TEXT,
      plan TEXT NOT NULL DEFAULT 'free',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS account_members (
      account_id INTEGER NOT NULL,
      tg_user_id INTEGER NOT NULL,
      role TEXT NOT NULL DEFAULT 'member',
      status TEXT NOT NULL DEFAULT 'active',
      first_name TEXT,
      username TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (account_id, tg_user_id)
    );
    CREATE TABLE IF NOT EXISTS group_bindings (
      chat_id INTEGER PRIMARY KEY,
      account_id INTEGER NOT NULL,
      bound_by_tg_id INTEGER,
      bound_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS user_active_account (
      user_id INTEGER PRIMARY KEY,
      account_id INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS staff_settings (
      scope TEXT NOT NULL,
      account_id INTEGER NOT NULL,
      client_id INTEGER NOT NULL DEFAULT 0,
      preset_id TEXT NOT NULL DEFAULT 'seo',
      enabled_json TEXT NOT NULL DEFAULT '[]',
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (scope, account_id, client_id)
    );
    CREATE TABLE IF NOT EXISTS clients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL,
      chat_id INTEGER NOT NULL,
      thread_id INTEGER NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      business TEXT NOT NULL DEFAULT '',
      region TEXT NOT NULL DEFAULT '',
      site TEXT,
      contacts TEXT,
      smm_platforms TEXT,
      smm_topics TEXT,
      smm_frequency TEXT,
      tone TEXT NOT NULL DEFAULT '',
      notes TEXT,
      competitors TEXT,
      updated_by INTEGER,
      updated_at TEXT NOT NULL,
      UNIQUE (chat_id, thread_id)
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
      account_id INTEGER,
      chat_id INTEGER,
      thread_id INTEGER NOT NULL,
      user_id INTEGER,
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
      duration_ms INTEGER NOT NULL DEFAULT 0,
      user_id INTEGER,
      account_id INTEGER,
      chat_id INTEGER,
      thread_id INTEGER,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS task_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_id TEXT NOT NULL,
      account_id INTEGER,
      user_id INTEGER,
      chat_id INTEGER,
      thread_id INTEGER,
      task_type TEXT NOT NULL,
      event TEXT NOT NULL,
      step TEXT,
      status TEXT NOT NULL DEFAULT 'ok',
      title TEXT,
      summary TEXT,
      source_url TEXT,
      meta_json TEXT NOT NULL DEFAULT '{}',
      duration_ms INTEGER,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_task_events_run ON task_events(run_id, id);
    CREATE INDEX IF NOT EXISTS idx_task_events_account_time ON task_events(account_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_task_events_event_time ON task_events(event, created_at);
    CREATE TABLE IF NOT EXISTS entitlements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      kind TEXT NOT NULL,
      employee_id TEXT,
      starts_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      telegram_payment_charge_id TEXT,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_entitlements_account ON entitlements(account_id, employee_id, expires_at);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_entitlements_charge ON entitlements(telegram_payment_charge_id) WHERE telegram_payment_charge_id IS NOT NULL;
    CREATE TABLE IF NOT EXISTS beta_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      username TEXT,
      first_name TEXT,
      note TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at INTEGER NOT NULL,
      decided_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_beta_requests_status ON beta_requests(status, created_at);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_beta_requests_pending ON beta_requests(user_id) WHERE status = 'pending';
    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      kind TEXT NOT NULL,
      employee_id TEXT,
      amount INTEGER NOT NULL,
      currency TEXT NOT NULL,
      telegram_payment_charge_id TEXT NOT NULL UNIQUE,
      provider_payment_charge_id TEXT,
      payload TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'paid',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS app_users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      login TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS app_devices (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      platform TEXT NOT NULL DEFAULT 'unknown',
      token_hash TEXT NOT NULL UNIQUE,
      created_at INTEGER NOT NULL,
      last_seen_at INTEGER NOT NULL,
      revoked_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_app_devices_user ON app_devices(user_id, revoked_at);
    CREATE INDEX IF NOT EXISTS idx_app_devices_token ON app_devices(token_hash);
    CREATE TABLE IF NOT EXISTS app_recovery_codes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      code_hash TEXT NOT NULL UNIQUE,
      created_at INTEGER NOT NULL,
      used_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_app_recovery_user ON app_recovery_codes(user_id, used_at);
    CREATE TABLE IF NOT EXISTS app_push_subscriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      device_id TEXT NOT NULL,
      provider TEXT NOT NULL DEFAULT 'ntfy',
      topic TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      UNIQUE (user_id, device_id)
    );
    CREATE INDEX IF NOT EXISTS idx_app_push_user ON app_push_subscriptions(user_id);
    CREATE TABLE IF NOT EXISTS app_plans (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      duration_days INTEGER NOT NULL,
      max_devices INTEGER NOT NULL,
      price_rub INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS app_license_codes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code_hash TEXT NOT NULL UNIQUE,
      code_hint TEXT NOT NULL,
      plan_id TEXT NOT NULL,
      duration_days INTEGER NOT NULL,
      max_devices INTEGER NOT NULL,
      amount_rub INTEGER NOT NULL DEFAULT 0,
      payment_note TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'unused',
      created_by TEXT NOT NULL DEFAULT 'owner',
      created_at INTEGER NOT NULL,
      activated_at INTEGER,
      activated_by_user_id INTEGER,
      revoked_at INTEGER,
      revoked_by TEXT,
      revoke_reason TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_app_license_codes_status ON app_license_codes(status, created_at);
    CREATE TABLE IF NOT EXISTS app_entitlements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      plan_id TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'license_code',
      license_code_id INTEGER,
      starts_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      max_devices INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'active',
      created_at INTEGER NOT NULL,
      revoked_at INTEGER,
      revoked_by TEXT,
      revoke_reason TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_app_entitlements_user ON app_entitlements(user_id, status, expires_at);
    CREATE INDEX IF NOT EXISTS idx_app_entitlements_code ON app_entitlements(license_code_id);
    CREATE TABLE IF NOT EXISTS app_entitlement_devices (
      entitlement_id INTEGER NOT NULL,
      device_id TEXT NOT NULL,
      bound_at INTEGER NOT NULL,
      PRIMARY KEY (entitlement_id, device_id)
    );
    CREATE INDEX IF NOT EXISTS idx_app_entitlement_devices_device ON app_entitlement_devices(device_id);
    CREATE TABLE IF NOT EXISTS app_license_audit (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code_id INTEGER,
      entitlement_id INTEGER,
      user_id INTEGER,
      action TEXT NOT NULL,
      actor TEXT NOT NULL DEFAULT 'system',
      detail TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_app_license_audit_code ON app_license_audit(code_id, created_at);
    CREATE TABLE IF NOT EXISTS app_signing_keys (
      id INTEGER PRIMARY KEY,
      public_key_pem TEXT NOT NULL,
      private_key_pem TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    INSERT OR IGNORE INTO app_plans (id, title, description, duration_days, max_devices, price_rub, active, created_at)
    VALUES ('team', 'Команда', 'Один пользователь, все сотрудники и отчёты', 30, 2, 4900, 1, 0);
  `);
  migrateAccounts(db);
  migrateClientsJson();
  migrateLicensingDefaults(db);
  return db;
}

function migrateLicensingDefaults(db: any): void {
  try {
    const row = db.prepare("SELECT id FROM app_plans WHERE id = 'team'").get();
    if (!row) {
      db.prepare(
        "INSERT OR IGNORE INTO app_plans (id, title, description, duration_days, max_devices, price_rub, active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      ).run("team", "Команда", "Один пользователь, все сотрудники и отчёты", 30, 2, 4900, 1, Date.now());
    }
  } catch (err) {
    console.error(`[db] licensing defaults: ${(err as Error).message}`);
  }
}

function tableColumns(db: any, table: string): Set<string> {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return new Set(rows.map((r) => r.name));
}

function addColumn(db: any, table: string, col: string, ddl: string): void {
  if (!tableColumns(db, table).has(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
}

function seedAccount(db: any): number {
  const ownerId = Number(process.env.OWNER_TG_ID ?? 6208918931);
  const now = Date.now();
  let row = db.prepare('SELECT id FROM accounts WHERE owner_tg_id = ?').get(ownerId) as { id: number } | undefined;
  if (!row) {
    const info = db.prepare('INSERT INTO accounts (owner_tg_id, name, username, plan, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').run(ownerId, 'Neuro_M_A — аккаунт владельца', null, 'free', now, now) as any;
    row = { id: Number(info.lastInsertRowid) };
  }
  const accountId = Number(row.id);
  db.prepare('INSERT OR IGNORE INTO account_members (account_id, tg_user_id, role, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').run(accountId, ownerId, 'owner', 'active', now, now);
  let access: any = null;
  try { if (existsSync('config/access.json')) access = JSON.parse(readFileSync('config/access.json', 'utf8')); } catch {}
  const admins = Array.isArray(access?.admin_users) ? access.admin_users : [];
  for (const uid of admins) {
    const id = Number(uid);
    if (id && id !== ownerId) db.prepare('INSERT OR IGNORE INTO account_members (account_id, tg_user_id, role, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').run(accountId, id, 'member', 'active', now, now);
  }
  const chats = Array.isArray(access?.allowed_chats) ? access.allowed_chats : [];
  for (const chat of chats) {
    const chatId = Number(chat);
    if (chatId < 0) db.prepare('INSERT OR IGNORE INTO group_bindings (chat_id, account_id, bound_by_tg_id, bound_at) VALUES (?, ?, ?, ?)').run(chatId, accountId, ownerId, now);
  }
  const hasGroup = db.prepare('SELECT chat_id FROM group_bindings WHERE account_id = ? LIMIT 1').get(accountId);
  if (!hasGroup) db.prepare('INSERT OR IGNORE INTO group_bindings (chat_id, account_id, bound_by_tg_id, bound_at) VALUES (?, ?, ?, ?)').run(-1006060760534, accountId, ownerId, now);
  return accountId;
}

function migrateAccounts(db: any): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS accounts (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_tg_id INTEGER NOT NULL UNIQUE, name TEXT NOT NULL, username TEXT, plan TEXT NOT NULL DEFAULT 'free', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS account_members (account_id INTEGER NOT NULL, tg_user_id INTEGER NOT NULL, role TEXT NOT NULL DEFAULT 'member', status TEXT NOT NULL DEFAULT 'active', first_name TEXT, username TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (account_id, tg_user_id));
    CREATE TABLE IF NOT EXISTS group_bindings (chat_id INTEGER PRIMARY KEY, account_id INTEGER NOT NULL, bound_by_tg_id INTEGER, bound_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS active_client (account_id INTEGER NOT NULL, chat_id INTEGER NOT NULL, thread_id INTEGER NOT NULL, client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE, updated_at INTEGER NOT NULL, PRIMARY KEY (account_id, chat_id, thread_id));
    CREATE TABLE IF NOT EXISTS user_active_account (user_id INTEGER PRIMARY KEY, account_id INTEGER NOT NULL, updated_at INTEGER NOT NULL);
  `);
  addColumn(db, 'account_members', 'first_name', 'first_name TEXT');
  addColumn(db, 'account_members', 'username', 'username TEXT');
  addColumn(db, 'account_members', 'updated_at', 'updated_at INTEGER NOT NULL DEFAULT 0');
  const seedId = seedAccount(db);
  const ownerId = Number(process.env.OWNER_TG_ID ?? 6208918931);
  const binding = db.prepare('SELECT chat_id FROM group_bindings WHERE account_id = ? ORDER BY bound_at LIMIT 1').get(seedId) as { chat_id: number } | undefined;
  const seedChat = Number(binding?.chat_id ?? -1006060760534);
  const cCols = tableColumns(db, 'clients');
  if (!cCols.has('account_id') || !cCols.has('id')) {
    db.exec('DROP TABLE IF EXISTS clients_new');
    db.exec(`CREATE TABLE clients_new (id INTEGER PRIMARY KEY AUTOINCREMENT, account_id INTEGER NOT NULL, chat_id INTEGER NOT NULL, thread_id INTEGER NOT NULL, name TEXT NOT NULL DEFAULT '', business TEXT NOT NULL DEFAULT '', region TEXT NOT NULL DEFAULT '', site TEXT, contacts TEXT, tone TEXT NOT NULL DEFAULT '', notes TEXT, updated_by INTEGER, updated_at TEXT NOT NULL, UNIQUE (chat_id, thread_id))`);
    db.exec(`INSERT OR IGNORE INTO clients_new (account_id, chat_id, thread_id, name, business, region, site, contacts, tone, notes, updated_by, updated_at) SELECT ${seedId}, CASE WHEN thread_id < 0 THEN thread_id ELSE ${seedChat} END, CASE WHEN thread_id < 0 THEN 0 ELSE thread_id END, name, business, region, NULL, NULL, tone, notes, ${ownerId}, updated_at FROM clients`);
    db.exec('DROP TABLE clients');
    db.exec('ALTER TABLE clients_new RENAME TO clients');
  } else {
    addColumn(db, 'clients', 'site', 'site TEXT');
    addColumn(db, 'clients', 'contacts', 'contacts TEXT');
    addColumn(db, 'clients', 'smm_platforms', 'smm_platforms TEXT');
    addColumn(db, 'clients', 'smm_topics', 'smm_topics TEXT');
    addColumn(db, 'clients', 'smm_frequency', 'smm_frequency TEXT');
    addColumn(db, 'clients', 'account_id', 'account_id INTEGER');
    addColumn(db, 'clients', 'chat_id', 'chat_id INTEGER');
    db.exec(`UPDATE clients SET account_id = COALESCE(account_id, ${seedId}), chat_id = COALESCE(chat_id, ${seedChat}) WHERE account_id IS NULL OR chat_id IS NULL`);
  }
  addColumn(db, 'clients', 'competitors', 'competitors TEXT');
  db.exec(`UPDATE clients SET competitors = substr(notes, instr(notes, ':') + 1) WHERE (competitors IS NULL OR trim(competitors) = '') AND notes IS NOT NULL AND notes LIKE 'Конкуренты:%'`);
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_clients_chat_thread ON clients(chat_id, thread_id)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_clients_account ON clients(account_id, id)');
  addColumn(db, 'thread_history', 'account_id', 'account_id INTEGER');
  addColumn(db, 'thread_history', 'chat_id', 'chat_id INTEGER');
  addColumn(db, 'thread_history', 'user_id', 'user_id INTEGER');
  db.exec(`UPDATE thread_history SET account_id = COALESCE(account_id, ${seedId}), chat_id = COALESCE(chat_id, CASE WHEN thread_id < 0 THEN thread_id ELSE ${seedChat} END) WHERE account_id IS NULL OR chat_id IS NULL`);
  db.exec('UPDATE thread_history SET thread_id = 0 WHERE thread_id < 0');
  db.exec('CREATE INDEX IF NOT EXISTS idx_thread_history_scope ON thread_history(account_id, chat_id, thread_id, id)');
  addColumn(db, 'usage_log', 'user_id', 'user_id INTEGER');
  addColumn(db, 'usage_log', 'thread_id', 'thread_id INTEGER');
  addColumn(db, 'usage_log', 'account_id', 'account_id INTEGER');
  addColumn(db, 'usage_log', 'chat_id', 'chat_id INTEGER');
  addColumn(db, 'usage_log', 'duration_ms', 'duration_ms INTEGER NOT NULL DEFAULT 0');
  db.exec(`UPDATE usage_log SET account_id = COALESCE(account_id, ${seedId}), chat_id = COALESCE(chat_id, CASE WHEN thread_id < 0 THEN thread_id ELSE ${seedChat} END) WHERE account_id IS NULL OR chat_id IS NULL`);
  db.exec('UPDATE usage_log SET thread_id = 0 WHERE thread_id < 0');
  db.exec('CREATE INDEX IF NOT EXISTS idx_usage_account_time ON usage_log(account_id, created_at)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_usage_user_time ON usage_log(user_id, created_at)');
}

function migrateClientsJson(): void {
  try {
    const count = getDb().prepare('SELECT COUNT(*) as c FROM clients').get() as { c: number };
    if (count.c > 0) return;
    const jsonPath = 'config/clients.json';
    if (!existsSync(jsonPath)) return;
    const raw = JSON.parse(readFileSync(jsonPath, 'utf8')) as Record<string, any>;
    const seed = getDb().prepare('SELECT id FROM accounts ORDER BY id LIMIT 1').get() as { id: number } | undefined;
    const binding = getDb().prepare('SELECT chat_id FROM group_bindings ORDER BY bound_at LIMIT 1').get() as { chat_id: number } | undefined;
    const accountId = seed?.id ?? 1;
    const chatId = binding?.chat_id ?? -1006060760534;
    const stmt = getDb().prepare('INSERT OR IGNORE INTO clients (account_id, chat_id, thread_id, name, business, region, site, contacts, tone, notes, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    for (const [k, v] of Object.entries(raw)) {
      stmt.run(accountId, chatId, Number(k), v.name ?? '', v.business ?? '', v.region ?? '', v.site ?? null, v.contacts ?? null, v.tone ?? '', v.notes ?? null, null, v.updated_at ?? new Date().toISOString());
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

export interface CacheScope { accountId?: number; model?: string; baseUrl?: string; }

export function cacheKey(scope: CacheScope, slot: string, system: string, user: string, maxTokens?: number, temperature?: number): string {
  const s = `account:${scope.accountId ?? 'none'}|model:${scope.model ?? ''}|base:${scope.baseUrl ?? ''}|` + slot + '|' + system + '|' + user + '|' + String(maxTokens ?? '') + '|' + String(temperature ?? '');
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619);
    h2 = Math.imul(h2 ^ c, 16777619) >>> 0;
  }
  return `a${scope.accountId ?? 'none'}:` + slot + ':' + (h1 >>> 0).toString(16) + '-' + h2.toString(16);
}

export function logUsage(slot: string, model: string, provider: string | undefined, usage: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number }, cached = false, ctx: { userId?: number; accountId?: number; chatId?: number; threadId?: number } = {}, durationMs = 0): void {
  try {
    getDb().prepare('INSERT INTO usage_log (slot, model, provider, prompt_tokens, completion_tokens, total_tokens, cached, duration_ms, user_id, account_id, chat_id, thread_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(slot, model, provider ?? null, usage.prompt_tokens ?? 0, usage.completion_tokens ?? 0, usage.total_tokens ?? 0, cached ? 1 : 0, durationMs, ctx.userId ?? null, ctx.accountId ?? null, ctx.chatId ?? null, ctx.threadId ?? null, Date.now());
  } catch {
    // учёт не должен ронять команду
  }
}
