// Веб-исследование для всех сотрудников (0.11.2): реальные данные из интернета + скилл, а не память модели.
// Единая точка: поиск DDG/Brave без ключа (из enrich.ts) + загрузка страниц.
// Каждый инструмент вызывает gatherWebContext() ДО chat() и подмешивает блок ВЕБ-ДАННЫЕ в промпт.
// Если поиск/сайт недоступен — возвращает пустую строку, работа не падает.
import { ddgSearch } from "./enrich.ts";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const strip = (s: string): string => s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export async function fetchWebText(url: string): Promise<string> {
  try {
    const res = await fetch(url, { headers: { "User-Agent": UA, "Accept-Language": "ru-RU,ru;q=0.9" }, signal: AbortSignal.timeout(12_000) });
    if (!res.ok) return "";
    const html = await res.text();
    const clean = html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ");
    return strip(clean).slice(0, 2500);
  } catch { return ""; }
}

export async function searchWeb(query: string, limit = 6): Promise<Array<{ title: string; url: string; snippet: string }>> {
  try { return await ddgSearch(query, limit); } catch (e) { console.log(`[research] search fail ${query}: ${(e as Error).message}`); return []; }
}

export async function gatherWebContext(queries: string[]): Promise<string> {
  const lines = ["ВЕБ-ДАННЫЕ (реальные данные из интернета, проверено сейчас — опирайся только на них, факты без источника помечай [подтвердить у клиента]):"];
  const seen = new Set<string>();
  let found = 0;
  for (const q of queries.map((s) => s.trim()).filter(Boolean).slice(0, 3)) {
    const results = await searchWeb(q, 6);
    for (const r of results) {
      if (seen.has(r.url)) continue;
      seen.add(r.url);
      lines.push(`- ${r.title} | ${r.url} | ${r.snippet}`);
      found++;
    }
    let fetched = 0;
    for (const r of results) {
      if (fetched >= 2) break;
      const txt = await fetchWebText(r.url);
      if (txt) { lines.push(`  Фрагмент ${r.url}: ${txt.slice(0, 800)}`); fetched++; }
    }
    await sleep(1200);
  }
  if (!found) return "";
  return lines.join("\n");
}
