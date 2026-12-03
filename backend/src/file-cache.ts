// Единый кэш файлов по mtime (этап 9): раньше этот паттерн был вручную
// скопирован в config.ts, access.ts, skills.ts, providers.ts и resolver.ts.
// Парсинг — на стороне вызывающего, здесь только stat/read/кэш/инвалидация.
import { existsSync, readFileSync, statSync } from "node:fs";

const store = new Map<string, { mtimeMs: number; value: unknown }>();

export function cachedParse<T>(path: string, parse: (raw: string) => T): T {
  if (!existsSync(path)) throw new Error(`Не найден ${path}`);
  const st = statSync(path);
  const hit = store.get(path);
  if (hit && hit.mtimeMs === st.mtimeMs) return hit.value as T;
  const value = parse(readFileSync(path, "utf8"));
  store.set(path, { mtimeMs: st.mtimeMs, value });
  return value;
}

export function invalidateCachedFile(path: string): void {
  store.delete(path);
}

export function cachedFileExists(path: string): boolean {
  return existsSync(path);
}
