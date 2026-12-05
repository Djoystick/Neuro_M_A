// Контроль доступа: закрытая бета (allowlist) или публичный режим (open).
// Заменяется платной подпиской на Этапе 4 — интерфейс тот же: canUse() -> причина отказа.
import { existsSync } from "node:fs";
import { cachedParse } from "./file-cache.ts";
import { getStoredSection } from "./settings.ts";
import { getDb } from "./db.ts";

export interface AccessConfig {
  mode: "allowlist" | "open";
  allowed_chats: number[];
  admin_users: number[];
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
    beta_message: stored.beta_message ?? fromFile.beta_message,
  };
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
  const now = Date.now();
  const expires = now + months * 30 * 24 * 60 * 60 * 1000;
  const info = getDb().prepare("INSERT INTO entitlements (account_id, user_id, kind, employee_id, starts_at, expires_at, status, telegram_payment_charge_id, created_at) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)").run(accountId, userId, kind, employeeId, now, expires, chargeId ?? null, now) as any;
  return { id: Number(info.lastInsertRowid), account_id: accountId, user_id: userId, kind, employee_id: employeeId, starts_at: now, expires_at: expires, status: "active", telegram_payment_charge_id: chargeId ?? null };
}

export function hasEntitlement(accountId: number, userId: number, employeeId?: string): boolean {
  try {
    const rows = getDb().prepare("SELECT kind, employee_id, expires_at, status FROM entitlements WHERE account_id = ? AND status = 'active'").all(accountId) as Array<{ kind: string; employee_id: string | null; expires_at: number; status: string }>;
    const now = Date.now();
    return rows.some((r) => r.expires_at + ENTITLEMENT_GRACE_MS > now && (r.kind === "team" || !employeeId || r.employee_id === employeeId));
  } catch { return false; }
}

export function listEntitlements(accountId: number): Entitlement[] {
  try {
    return getDb().prepare("SELECT * FROM entitlements WHERE account_id = ? ORDER BY expires_at DESC").all(accountId) as Entitlement[];
  } catch { return []; }
}

/**
 * Право на платного сотрудника: владелец, ручной список paid_users / paid_accounts
 * в access.json (override для беты) или активный entitlement из магазина.
 */
export function canUsePaidEmployee(accountId: number, userId: number, employeeId?: string, path?: string): boolean {
  if (userId === ownerId()) return true;
  const cfg = loadAccess(path);
  if ((cfg.paid_users ?? []).includes(userId) || (cfg.paid_accounts ?? []).includes(accountId)) return true;
  return hasEntitlement(accountId, userId, employeeId);
}

export function canUse(chatId: number, userId: number, path?: string): AccessDecision {
  const cfg = loadAccess(path);
  if (cfg.mode === "open") return { ok: true };
  if (cfg.allowed_chats.includes(chatId) || cfg.admin_users.includes(userId)) return { ok: true };
  return { ok: false, reason: cfg.beta_message ?? "Доступ закрыт." };
}
