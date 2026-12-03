// Контроль доступа: закрытая бета (allowlist) или публичный режим (open).
// Заменяется платной подпиской на Этапе 4 — интерфейс тот же: canUse() -> причина отказа.
import { existsSync, readFileSync, statSync } from "node:fs";

export interface AccessConfig {
  mode: "allowlist" | "open";
  allowed_chats: number[];
  admin_users: number[];
  beta_message?: string;
}

let cache: { mtimeMs: number; cfg: AccessConfig } | null = null;

export function loadAccess(path = "config/access.json"): AccessConfig {
  if (!existsSync(path)) return { mode: "open", allowed_chats: [], admin_users: [] };
  const st = statSync(path);
  if (!cache || cache.mtimeMs !== st.mtimeMs) {
    cache = { mtimeMs: st.mtimeMs, cfg: JSON.parse(readFileSync(path, "utf8")) as AccessConfig };
  }
  return cache.cfg;
}

export type AccessDecision = { ok: true } | { ok: false; reason: string };

export function canUse(chatId: number, userId: number, path?: string): AccessDecision {
  const cfg = loadAccess(path);
  if (cfg.mode === "open") return { ok: true };
  if (cfg.allowed_chats.includes(chatId) || cfg.admin_users.includes(userId)) return { ok: true };
  return { ok: false, reason: cfg.beta_message ?? "Доступ закрыт." };
}
