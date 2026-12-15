// Бета-доступ из терминала: одна команда на добавление/удаление/список.
// Правит config/access.json напрямую — то же место, откуда его читают боты и пульт.
//   npm run beta -- add 123456789            (личный доступ беты)
//   npm run beta -- add -1001234567890 --chat (группа)
//   npm run beta -- remove 123456789
//   npm run beta -- list
import { readFileSync, writeFileSync, existsSync } from "node:fs";

export interface BetaConfig {
  mode?: "allowlist" | "open";
  allowed_chats?: number[];
  admin_users?: number[];
  beta_users?: number[];
  beta_message?: string;
  [k: string]: unknown;
}

export function readBetaConfig(path: string): BetaConfig {
  if (!existsSync(path)) return { mode: "allowlist", allowed_chats: [], admin_users: [], beta_users: [] };
  const cfg = JSON.parse(readFileSync(path, "utf8")) as BetaConfig;
  cfg.allowed_chats ??= [];
  cfg.admin_users ??= [];
  cfg.beta_users ??= [];
  return cfg;
}

export function writeBetaConfig(path: string, cfg: BetaConfig): void {
  writeFileSync(path, JSON.stringify(cfg, null, 2) + "\n", "utf8");
}

const uniq = (xs: number[]): number[] => [...new Set(xs)].sort((a, b) => a - b);

/** Чистая правка конфига: возвращает новый объект и человекочитаемый итог. */
export function applyBetaCommand(
  cfg: BetaConfig,
  cmd: "add" | "remove" | "list",
  id?: number,
  kind: "user" | "chat" = "user",
): { cfg: BetaConfig; message: string } {
  const next: BetaConfig = { ...cfg, allowed_chats: [...(cfg.allowed_chats ?? [])], admin_users: [...(cfg.admin_users ?? [])], beta_users: [...(cfg.beta_users ?? [])] };
  if (cmd === "list") {
    return { cfg: next, message: formatList(next) };
  }
  if (!id || !Number.isFinite(id)) return { cfg: next, message: "Укажи числовой id: npm run beta -- add <id> [--chat]" };
  const key = kind === "chat" ? "allowed_chats" : "beta_users";
  if (cmd === "add") {
    next[key] = uniq([...(next[key] as number[]), id]);
    return { cfg: next, message: `Добавлено в ${key === "allowed_chats" ? "группы беты" : "личные доступы"}: ${id}\n${formatList(next)}` };
  }
  next[key] = (next[key] as number[]).filter((x) => x !== id);
  return { cfg: next, message: `Удалено из ${key === "allowed_chats" ? "групп беты" : "личных доступов"}: ${id}\n${formatList(next)}` };
}

export function formatList(cfg: BetaConfig): string {
  const show = (xs?: number[]) => (xs?.length ? xs.join(", ") : "—");
  return [
    `Режим: ${cfg.mode ?? "allowlist"}`,
    `Группы беты (allowed_chats): ${show(cfg.allowed_chats)}`,
    `Личные доступы (beta_users): ${show(cfg.beta_users)}`,
    `Админы (admin_users): ${show(cfg.admin_users)}`,
  ].join("\n");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const cmd = (args[0] ?? "list") as "add" | "remove" | "list";
  const id = args[1] ? Number(args[1]) : undefined;
  const kind = args.includes("--chat") ? "chat" : "user";
  const path = process.env.ACCESS_PATH ?? "config/access.json";
  const { cfg, message } = applyBetaCommand(readBetaConfig(path), cmd, id, kind);
  if (cmd !== "list") writeBetaConfig(path, cfg);
  console.log(message);
  if (cmd === "add" || cmd === "remove") console.log(`\nФайл: ${path}. Перезапускать бота не нужно: конфиг читается по mtime.`);
}
