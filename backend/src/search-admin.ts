// Управление поиском из админки (0.23.2): ключ Serper сохраняется в .env на сервере,
// проверяется живым запросом и сразу подхватывается процессом — без рестарта и терминала.
// Значение ключа никогда не возвращается наружу: только «есть/нет» и результат проверки.
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { ddgSearch } from "./enrich.ts";

const envPath = (): string => process.env.ENV_PATH || ".env";

export function hasSerperKey(): boolean {
  return Boolean(process.env.SERPER_KEY?.trim());
}

export function hasGoogleKey(): boolean {
  return Boolean(process.env.GOOGLE_CSE_KEY?.trim() && (process.env.GOOGLE_CSE_ID ?? process.env.GOOGLE_CX)?.trim());
}

export interface SearchStatus {
  serper: boolean;
  google: boolean;
  brave: boolean;
  engine: "serper" | "google" | "brave" | "ddg";
}

export function searchStatus(): SearchStatus {
  const serper = hasSerperKey();
  const google = hasGoogleKey();
  const brave = Boolean(process.env.BRAVE_KEY?.trim());
  return { serper, google, brave, engine: serper ? "serper" : google ? "google" : brave ? "brave" : "ddg" };
}

/** Ключ Serper: 20–120 символов, только безопасный алфавит. Пишется в .env строкой SERPER_KEY=… */
export function saveSerperKey(raw: string): { saved: true } {
  const key = String(raw ?? "").trim();
  if (!/^[A-Za-z0-9_-]{20,120}$/.test(key)) throw new Error("Ключ Serper выглядит неверно: 20–120 символов, буквы и цифры");
  const path = envPath();
  const text = existsSync(path) ? readFileSync(path, "utf8") : "";
  const line = `SERPER_KEY=${key}`;
  const next = /^SERPER_KEY=.*$/m.test(text)
    ? text.replace(/^SERPER_KEY=.*$/m, line)
    : (text && !text.endsWith("\n") ? text + "\n" : text) + line + "\n";
  writeFileSync(path, next, "utf8");
  try { chmodSync(path, 0o600); } catch { /* права меняет только владелец файла */ }
  // Живой процесс видит ключ сразу: рестарт не нужен, остальные каналы не затронуты.
  process.env.SERPER_KEY = key;
  return { saved: true };
}

/** Живая проверка: настоящий поисковый запрос. Возвращает число результатов и время. */
export async function testSearch(query = "автоэлектрик алчевск"): Promise<{ ok: boolean; engine: string; results: number; ms: number; error?: string }> {
  const started = Date.now();
  try {
    const rows = await ddgSearch(query, 4);
    return { ok: rows.length > 0, engine: searchStatus().engine, results: rows.length, ms: Date.now() - started };
  } catch (e) {
    return { ok: false, engine: searchStatus().engine, results: 0, ms: Date.now() - started, error: (e as Error).message };
  }
}
