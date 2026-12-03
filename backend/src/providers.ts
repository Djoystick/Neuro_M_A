// Реестр каналов LLM: загрузка providers.yaml + живой тест каждого канала.
// npm run provider:test — матрица «канал → отвечает/нет, латентность, число моделей».
// Этот модуль — фундамент для переключения каналов из будущего хаба/Mini App
// (эндпоинты /providers будут читать/писать тот же файл, ничего не дублируем).
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { parse, stringify } from "yaml";
import "./net.ts";

export interface ProviderDef {
  id: string;
  name: string;
  base_url: string;
  key_env: string;
  enabled: boolean;
}

let cache: { mtimeMs: number; providers: ProviderDef[] } | null = null;

export function loadProviders(path = "config/providers.yaml"): ProviderDef[] {
  if (!existsSync(path)) throw new Error(`Не найден ${path}`);
  const st = statSync(path);
  if (!cache || cache.mtimeMs !== st.mtimeMs) {
    const doc = parse(readFileSync(path, "utf8")) as { providers: ProviderDef[] };
    cache = { mtimeMs: st.mtimeMs, providers: doc.providers };
  }
  return cache.providers;
}

export function setProviderEnabled(id: string, enabled: boolean, path = "config/providers.yaml"): void {
  const doc = parse(readFileSync(path, "utf8")) as { providers: ProviderDef[] };
  const p = doc.providers.find((x) => x.id === id);
  if (!p) throw new Error(`Канал «${id}» не найден`);
  p.enabled = enabled;
  writeFileSync(path, stringify(doc));
  cache = null;
}

export interface ProviderTestResult {
  id: string;
  name: string;
  enabled: boolean;
  has_key: boolean;
  status: string;
  ms: number;
  model_count?: number;
}

export async function testProvider(p: ProviderDef): Promise<ProviderTestResult> {
  const key = process.env[p.key_env];
  const base = { id: p.id, name: p.name, enabled: p.enabled, has_key: !!key, ms: 0 };
  if (!key) return { ...base, status: "нет ключа в .env (" + p.key_env + ")" };
  const t0 = Date.now();
  try {
    const r = await fetch(`${p.base_url}/models`, {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(12_000),
    });
    const ms = Date.now() - t0;
    if (!r.ok) return { ...base, ms, status: `HTTP ${r.status}` };
    const d = (await r.json()) as { data?: unknown[] };
    return { ...base, ms, status: "OK", model_count: d.data?.length ?? 0 };
  } catch (e) {
    const cause = (e as Error).cause as { code?: string } | undefined;
    return { ...base, ms: Date.now() - t0, status: "FAIL " + (cause?.code ?? (e as Error).message) };
  }
}

export async function testAllProviders(): Promise<ProviderTestResult[]> {
  const providers = loadProviders();
  return Promise.all(providers.map(testProvider));
}
