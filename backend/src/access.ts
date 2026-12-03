// Контроль доступа: закрытая бета (allowlist) или публичный режим (open).
// Заменяется платной подпиской на Этапе 4 — интерфейс тот же: canUse() -> причина отказа.
import { existsSync } from "node:fs";
import { cachedParse } from "./file-cache.ts";

export interface AccessConfig {
  mode: "allowlist" | "open";
  allowed_chats: number[];
  admin_users: number[];
  beta_message?: string;
}

export function loadAccess(path = "config/access.json"): AccessConfig {
  if (!existsSync(path)) return { mode: "open", allowed_chats: [], admin_users: [] };
  return cachedParse(path, (raw) => JSON.parse(raw) as AccessConfig);
}

export type AccessDecision = { ok: true } | { ok: false; reason: string };

export function canUse(chatId: number, userId: number, path?: string): AccessDecision {
  const cfg = loadAccess(path);
  if (cfg.mode === "open") return { ok: true };
  if (cfg.allowed_chats.includes(chatId) || cfg.admin_users.includes(userId)) return { ok: true };
  return { ok: false, reason: cfg.beta_message ?? "Доступ закрыт." };
}
