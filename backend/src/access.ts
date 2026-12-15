// Контроль доступа: закрытая бета (allowlist) или публичный режим (open).
// Заменяется платной подпиской на Этапе 4 — интерфейс тот же: canUse() -> причина отказа.
import { existsSync } from "node:fs";
import { cachedParse } from "./file-cache.ts";
import { getStoredSection, updateSettings } from "./settings.ts";
import { readBetaConfig, writeBetaConfig, applyBetaCommand } from "./cli/beta.ts";
import { getDb } from "./db.ts";

export interface AccessConfig {
  mode: "allowlist" | "open";
  allowed_chats: number[];
  admin_users: number[];
  /** Личные доступы беты: пользователь в личке, без прав администратора. */
  beta_users?: number[];
  beta_message?: string;
  paid_users?: number[];
  paid_accounts?: number[];
}

export function loadAccess(path = "config/access.json"): AccessConfig {
  const fromFile: AccessConfig = existsSync(path) ? cachedParse(path, (raw) => JSON.parse(raw) as AccessConfig) : { mode: "open", allowed_chats: [], admin_users: [] };
  // Перекрывает только секция, реально сохранённая из пульта: иначе файл (и тесты) остаются главными.
  const stored = getStoredSection("access");
  if (!stored) return fromFile;
  return {
    ...fromFile,
    mode: stored.mode,
    allowed_chats: stored.allowed_chats,
    admin_users: stored.admin_users.length ? stored.admin_users : fromFile.admin_users,
    beta_users: stored.beta_users?.length ? stored.beta_users : fromFile.beta_users,
    beta_message: stored.beta_message ?? fromFile.beta_message,
  };
}

/**
 * Открыть личный доступ бете. Пишет и файл (для CLI), и сохранённую секцию настроек:
 * если владелец правил доступ из админки, именно секция перекрывает файл, и запись только
 * в файл молча не сработала бы.
 */
export function grantBetaUser(userId: number, accessPath = process.env.ACCESS_PATH ?? "config/access.json"): { added: boolean; beta_users: number[] } {
  const current = loadAccess(accessPath);
  const before = current.beta_users ?? [];
  const added = !before.includes(userId);
  try {
    const fileCfg = readBetaConfig(accessPath);
    writeBetaConfig(accessPath, applyBetaCommand(fileCfg, "add", userId, "user").cfg);
  } catch (e) {
    console.error(`[access] файл беты не обновился: ${(e as Error).message}`);
  }
  const beta_users = [...new Set([...before, userId])].sort((a, b) => a - b);
  updateSettings({
    access: {
      mode: current.mode,
      allowed_chats: current.allowed_chats,
      beta_users,
      beta_message: current.beta_message ?? "",
    },
  });
  return { added, beta_users };
}

export type AccessDecision = { ok: true } | { ok: false; reason: string };

/** Владелец проекта: только OWNER_TG_ID (тот же fallback, что в miniapp.ts и db.ts). */
export function ownerId(): number {
  return process.env.OWNER_TG_ID ? Number(process.env.OWNER_TG_ID) : 6208918931;
}

/**
 * Entitlements 0.9.7: подписка из магазина (Stars, 0.9.9) пишется в SQLite.
 * Grace 3 дня после expires_at — доступ сохраняется, как в STRATEGY §12.4.
 */
export const ENTITLEMENT_GRACE_MS = 3 * 24 * 60 * 60 * 1000;

export interface Entitlement {
  id: number;
  account_id: number;
  user_id: number;
  kind: string;
  employee_id: string | null;
  starts_at: number;
  expires_at: number;
  status: string;
  telegram_payment_charge_id: string | null;
}

export function grantEntitlement(accountId: number, userId: number, kind: "team" | "employee", employeeId: string | null, months = 1, chargeId?: string): Entitlement {
  const db = getDb();
  if (chargeId) { const existing = db.prepare("SELECT * FROM entitlements WHERE telegram_payment_charge_id = ?").get(chargeId) as Entitlement | undefined; if (existing) return existing; }
  const now = Date.now();
  const active = db.prepare("SELECT * FROM entitlements WHERE account_id = ? AND kind = ? AND IFNULL(employee_id, '') = IFNULL(?, '') AND status = 'active' ORDER BY expires_at DESC LIMIT 1").get(accountId, kind, employeeId) as Entitlement | undefined;
  const base = active && active.expires_at > now ? active.expires_at : now;
  const expires = base + months * 30 * 24 * 60 * 60 * 1000;
  if (active) { db.prepare("UPDATE entitlements SET expires_at = ? WHERE id = ?").run(expires, active.id); return { ...active, expires_at: expires }; }
  const info = getDb().prepare("INSERT INTO entitlements (account_id, user_id, kind, employee_id, starts_at, expires_at, status, telegram_payment_charge_id, created_at) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)").run(accountId, userId, kind, employeeId, now, expires, chargeId ?? null, now) as any;
  return { id: Number(info.lastInsertRowid), account_id: accountId, user_id: userId, kind, employee_id: employeeId, starts_at: now, expires_at: expires, status: "active", telegram_payment_charge_id: chargeId ?? null };
}

export function recordPayment(p: { accountId: number; userId: number; kind: string; employeeId: string | null; amount: number; currency: string; telegramChargeId: string; providerChargeId?: string | null; payload: string }): boolean {
  try { const info = getDb().prepare("INSERT OR IGNORE INTO payments (account_id, user_id, kind, employee_id, amount, currency, telegram_payment_charge_id, provider_payment_charge_id, payload, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'paid', ?, ?)").run(p.accountId, p.userId, p.kind, p.employeeId, p.amount, p.currency, p.telegramChargeId, p.providerChargeId ?? null, p.payload, Date.now(), Date.now()) as any; return Number(info.changes ?? 0) > 0; } catch { return false; }
}

export function revokeEntitlementByChargeId(chargeId: string): Entitlement | null {
  const db = getDb();
  const row = db.prepare("SELECT * FROM entitlements WHERE telegram_payment_charge_id = ?").get(chargeId) as Entitlement | undefined;
  try { db.prepare("UPDATE payments SET status = 'refunded', updated_at = ? WHERE telegram_payment_charge_id = ?").run(Date.now(), chargeId); } catch {}
  if (!row) return null;
  db.prepare("UPDATE entitlements SET status = 'revoked' WHERE id = ?").run(row.id);
  return { ...row, status: "revoked" };
}

export function hasEntitlement(accountId: number, _userId: number, employeeId?: string): boolean {
  try {
    const rows = getDb().prepare("SELECT kind, employee_id, expires_at, status FROM entitlements WHERE account_id = ? AND status = 'active'").all(accountId) as Array<{ kind: string; employee_id: string | null; expires_at: number; status: string }>;
    const now = Date.now();
    return rows.some((r) => r.expires_at + ENTITLEMENT_GRACE_MS > now && (r.kind === "team" || r.kind === "trial" || !employeeId || r.employee_id === employeeId));
  } catch { return false; }
}

export function listEntitlements(accountId: number): Entitlement[] {
  try {
    return getDb().prepare("SELECT * FROM entitlements WHERE account_id = ? ORDER BY expires_at DESC").all(accountId) as Entitlement[];
  } catch { return []; }
}

export const TRIAL_DAYS = 7;
export const TRIAL_MS = 7 * 24 * 60 * 60 * 1000;

export function hasUsedTrial(accountId: number): boolean {
  try {
    const row = getDb().prepare("SELECT COUNT(*) AS c FROM entitlements WHERE account_id = ? AND kind = 'trial'").get(accountId) as { c: number };
    return Number(row?.c ?? 0) > 0;
  } catch { return false; }
}

export function grantTrial(accountId: number, userId: number): Entitlement | null {
  if (hasUsedTrial(accountId)) return null;
  const now = Date.now();
  const expires = now + TRIAL_MS;
  const info = getDb().prepare("INSERT INTO entitlements (account_id, user_id, kind, employee_id, starts_at, expires_at, status, telegram_payment_charge_id, created_at) VALUES (?, ?, 'trial', NULL, ?, ?, 'active', NULL, ?)").run(accountId, userId, now, expires, now) as any;
  return { id: Number(info.lastInsertRowid), account_id: accountId, user_id: userId, kind: 'trial', employee_id: null, starts_at: now, expires_at: expires, status: 'active', telegram_payment_charge_id: null };
}

/**
 * Право на платного сотрудника: владелец, ручной список paid_users / paid_accounts
 * в access.json (override для беты) или активный entitlement из магазина.
 */
export const PLAN_QUOTAS = { free: 3000000, start: 20000000, team: 60000000, trial: 60000000 } as const;
export type PlanId = keyof typeof PLAN_QUOTAS;

export function planForAccount(accountId: number, userId: number): PlanId {
  if (userId === ownerId() && process.env.OWNER_TEST_BUY !== "1") return 'team';
  const cfg = loadAccess();
  if ((cfg.paid_accounts ?? []).includes(accountId) || (cfg.paid_users ?? []).includes(userId)) return 'team';
  try {
    const rows = getDb().prepare("SELECT kind FROM entitlements WHERE account_id = ? AND status = 'active' AND expires_at + ? > ?").all(accountId, ENTITLEMENT_GRACE_MS, Date.now()) as Array<{ kind: string }>;
    if (rows.some((r) => r.kind === 'team')) return 'team';
    if (rows.some((r) => r.kind === 'trial')) return 'trial';
    if (rows.some((r) => r.kind === 'employee')) return 'start';
  } catch {}
  return 'free';
}

export function startEmployeeForAccount(accountId: number): string | null {
  try {
    const row = getDb().prepare("SELECT employee_id FROM entitlements WHERE account_id = ? AND kind = 'employee' AND status = 'active' AND expires_at + ? > ? ORDER BY expires_at DESC LIMIT 1").get(accountId, ENTITLEMENT_GRACE_MS, Date.now()) as { employee_id: string | null } | undefined;
    return row?.employee_id ?? null;
  } catch { return null; }
}

export function switchStartEmployee(accountId: number, _userId: number, newEmployeeId: string): { employee_id: string; switched_at: number } {
  const db = getDb();
  db.exec("CREATE TABLE IF NOT EXISTS start_switches (account_id INTEGER NOT NULL, employee_id TEXT NOT NULL, switched_at INTEGER NOT NULL)");
  const current = startEmployeeForAccount(accountId);
  if (!current) throw new Error("Нет активного тарифа «Старт»: сначала купите одного сотрудника");
  if (current === newEmployeeId) throw new Error("Этот сотрудник уже выбран в тарифе «Старт»");
  const last = db.prepare("SELECT switched_at FROM start_switches WHERE account_id = ? ORDER BY switched_at DESC LIMIT 1").get(accountId) as { switched_at: number } | undefined;
  const THIRTY_DAYS = 30 * 24 * 60 * 60 * 1000;
  if (last && Date.now() - last.switched_at < THIRTY_DAYS) throw new Error("Бесплатная смена сотрудника в «Старте» — 1 раз в 30 дней");
  db.prepare("UPDATE entitlements SET employee_id = ? WHERE account_id = ? AND kind = 'employee' AND status = 'active' AND employee_id = ?").run(newEmployeeId, accountId, current);
  db.prepare("INSERT INTO start_switches (account_id, employee_id, switched_at) VALUES (?, ?, ?)").run(accountId, newEmployeeId, Date.now());
  return { employee_id: newEmployeeId, switched_at: Date.now() };
}

export function canUsePaidEmployee(accountId: number, userId: number, employeeId?: string, path?: string): boolean {
  if (userId === ownerId() && process.env.OWNER_TEST_BUY !== "1") return true;
  const cfg = loadAccess(path);
  if ((cfg.paid_users ?? []).includes(userId) || (cfg.paid_accounts ?? []).includes(accountId)) return true;
  return hasEntitlement(accountId, userId, employeeId);
}

export function canUse(chatId: number, userId: number, path?: string): AccessDecision {
  const cfg = loadAccess(path);
  if (cfg.mode === "open") return { ok: true };
  if (cfg.allowed_chats.includes(chatId) || cfg.admin_users.includes(userId) || (cfg.beta_users ?? []).includes(userId)) return { ok: true };
  return { ok: false, reason: cfg.beta_message ?? "Доступ закрыт." };
}
