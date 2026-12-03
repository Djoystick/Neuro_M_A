// Память клиента: досье на тему (=клиент). /client задаёт, все команды читают.
// Хранилище: config/clients.json, мутации — через execFile(atomic-write.mjs),
// чтобы не тащить require в ESM. Позже (B3-full) переедет в mem0/Qdrant —
// интерфейс getClientContext() останется тем же.
import { existsSync, readFileSync, statSync } from "node:fs";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

export interface ClientDossier {
  name: string;
  business: string;
  region: string;
  tone: string;
  notes?: string;
  updated_at: string;
}

const FILE = "config/clients.json";
let cache: { mtimeMs: number; data: Record<string, ClientDossier> } | null = null;

export function loadClients(path = FILE): Record<string, ClientDossier> {
  if (!existsSync(path)) return {};
  const st = statSync(path);
  if (!cache || cache.mtimeMs !== st.mtimeMs) {
    try {
      cache = { mtimeMs: st.mtimeMs, data: JSON.parse(readFileSync(path, "utf8")) as Record<string, ClientDossier> };
    } catch {
      cache = { mtimeMs: st.mtimeMs, data: {} };
    }
  }
  return cache.data;
}

export function setClient(threadId: number, dossier: Omit<ClientDossier, "updated_at">): void {
  const data = loadClients();
  data[String(threadId)] = { ...dossier, updated_at: new Date().toISOString() };
  const script = join(fileURLToPath(import.meta.url).replace(/[^/\\]*$/, ""), "..", "scripts", "atomic-write.mjs");
  execFile(process.execPath, [script, FILE, JSON.stringify(data, null, 2)], () => {
    cache = null; // перечитаем с диска при следующем обращении
  });
}

export function getClient(threadId: number): ClientDossier | undefined {
  return loadClients()[String(threadId)];
}

/** Строка контекста для подмешивания в user-часть промпта ('' если досье нет). */
export function getClientContext(threadId: number): string {
  const c = getClient(threadId);
  if (!c) return "";
  return [
    "ДОСЬЕ КЛИЕНТА (обязательный контекст задачи — не выдумывай сверх него):",
    `Клиент: ${c.name}`,
    `Бизнес: ${c.business}`,
    `География: ${c.region}`,
    `Тон коммуникации: ${c.tone}`,
    c.notes ? `Примечания: ${c.notes}` : "",
    "",
  ]
    .filter(Boolean)
    .join("\n");
}
