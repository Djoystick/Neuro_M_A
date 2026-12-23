// Веб-исследование для всех сотрудников (0.11.2): реальные данные из интернета + скилл, а не память модели.
// Единая точка: поиск DDG/Brave без ключа (из enrich.ts) + загрузка страниц.
// Каждый инструмент вызывает gatherWebContext() ДО chat() и подмешивает блок ВЕБ-ДАННЫЕ в промпт.
// Если поиск/сайт недоступен — возвращает пустую строку, работа не падает.
import { ddgSearch } from "./enrich.ts";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const strip = (s: string): string => s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

// Кэш на 10 минут: в цепочке /goal сотрудники ищут похожее и открывают одни и те же страницы досье.
const webCache = new Map<string, { at: number; value: string }>();
const searchCache = new Map<string, { at: number; value: Array<{ title: string; url: string; snippet: string }> }>();
const CACHE_MS = 10 * 60_000;

export async function fetchWebText(url: string): Promise<string> {
  const hit = webCache.get(url);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  try {
    const res = await fetch(url, { headers: { "User-Agent": UA, "Accept-Language": "ru-RU,ru;q=0.9" }, signal: AbortSignal.timeout(12_000) });
    if (!res.ok) return "";
    const html = await res.text();
    const clean = html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ");
    const text = strip(clean).slice(0, 2500);
    webCache.set(url, { at: Date.now(), value: text });
    return text;
  } catch { return ""; }
}

/** Поисковый запрос не должен тащить материалы цепочки: Serper отклоняет строки >2048 символов. */
export function sanitizeQuery(raw: string): string {
  return raw.split("МАТЕРИАЛЫ ПРЕДЫДУЩИХ ШАГОВ")[0].replace(/\s+/g, " ").trim().slice(0, 240);
}

export async function searchWeb(query: string, limit = 6): Promise<Array<{ title: string; url: string; snippet: string }>> {
  const q = sanitizeQuery(query);
  if (!q) return [];
  const key = `${limit}:${q}`;
  const hit = searchCache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  try {
    const value = await ddgSearch(q, limit);
    searchCache.set(key, { at: Date.now(), value });
    return value;
  } catch (e) { console.log(`[research] search fail ${query}: ${(e as Error).message}`); return []; }
}

/** Прямые источники из досье: сайт клиента и его площадки — открываются напрямую, без поиска. */
export function dossierUrls(dossier?: { site?: string; smm_platforms?: string } | null): string[] {
  const out: string[] = [];
  const push = (raw?: string): void => { const u = (raw ?? "").trim().replace(/[,;]+$/, ""); if (!u) return; const full = /^https?:\/\//i.test(u) ? u : u.includes(".") ? `https://${u}` : ""; if (full && !out.includes(full)) out.push(full); };
  push(dossier?.site);
  for (const p of (dossier?.smm_platforms ?? "").split(/[,\s]+/)) push(p);
  return out.slice(0, 5);
}

export type GatheredWebContext = { text: string; sources: Array<{ kind: "page" | "search"; label: string; url?: string }> };

export async function gatherWebContextWithSources(queries: string[], directUrls: string[] = []): Promise<GatheredWebContext> {
  const lines = ["ВЕБ-ДАННЫЕ (реальные данные из интернета, проверено сейчас — опирайся только на них, факты без источника помечай [подтвердить у клиента]):"];
  const sources: GatheredWebContext["sources"] = [];
  const seen = new Set<string>();
  let found = 0;
  const tokensOf = (q: string): string[] => q.toLowerCase().replace('www.', '').split(/[^a-zа-яё0-9]+/i).filter((t) => t.length >= 4);
  const addDirect = async (url: string): Promise<void> => {
    if (!url || seen.has(url)) return;
    seen.add(url);
    const txt = await fetchWebText(url);
    if (txt) { lines.push(`- Прямой источник ${url}: ${txt.slice(0, 600)}`); sources.push({ kind: "page", label: url, url }); found++; }
  };
  for (const u of directUrls) await addDirect(u);
  for (const q of queries.map((s) => s.trim()).filter(Boolean).slice(0, 3)) {
    for (const w of q.split(/\s+/)) if (w.startsWith('http')) await addDirect(w.replace(/[,;]+$/, ''));
    const results = await searchWeb(q, 4);
    const toks = tokensOf(q);
    const relevant = toks.length ? results.filter((r) => { const h = (r.title + ' ' + r.snippet + ' ' + r.url).toLowerCase(); return toks.some((t) => h.includes(t)); }) : results;
    if (results.length && !relevant.length) console.log(`[research] отброшен нерелевантный SERP по запросу: ${q}`);
    for (const r of relevant) {
      if (seen.has(r.url)) continue;
      seen.add(r.url);
      lines.push(`- ${r.title} | ${r.url} | ${r.snippet}`);
      sources.push({ kind: "search", label: r.title || r.url, url: r.url });
      found++;
    }
    let fetched = 0;
    for (const r of relevant) {
      if (fetched >= 2) break;
      const txt = await fetchWebText(r.url);
      if (txt) { lines.push(`  Фрагмент ${r.url}: ${txt.slice(0, 500)}`); sources.push({ kind: "page", label: r.url, url: r.url }); fetched++; }
    }
    await sleep(1200);
  }
  if (!found) return { text: "", sources: [] };
  return { text: lines.join("\n"), sources };
}

export async function gatherWebContext(queries: string[], directUrls: string[] = []): Promise<string> {
  return (await gatherWebContextWithSources(queries, directUrls)).text;
}
