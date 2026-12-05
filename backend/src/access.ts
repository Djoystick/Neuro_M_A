// Контроль доступа: закрытая бета (allowlist) или публичный режим (open).
// Заменяется платной подпиской на Этапе 4 — интерфейс тот же: canUse() -> причина отказа.
import { existsSync } from "node:fs";
import { cachedParse } from "./file-cache.ts";
import { getStoredSection } from "./settings.ts";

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
 * Право на платного сотрудника до биллинга 1.0: владелец проекта или явный список
 * paid_users / paid_accounts в access.json. Entitlement из подписки (1.0) подключится сюда же.
 */
export function canUsePaidEmployee(accountId: number, userId: number, path?: string): boolean {
  if (userId === ownerId()) return true;
  const cfg = loadAccess(path);
  return (cfg.paid_users ?? []).includes(userId) || (cfg.paid_accounts ?? []).includes(accountId);
}

export function canUse(chatId: number, userId: number, path?: string): AccessDecision {
  const cfg = loadAccess(path);
  if (cfg.mode === "open") return { ok: true };
  if (cfg.allowed_chats.includes(chatId) || cfg.admin_users.includes(userId)) return { ok: true };
  return { ok: false, reason: cfg.beta_message ?? "Доступ закрыт." };
}
