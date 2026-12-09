// Обогащение досье клиента (0.11.0 «Вход за 3 минуты»):
// сайт + поиск DuckDuckGo (без ключа и регистрации) -> черновик досье с уверенностью по полям.
// Поиск нужен только для того, чего нет на сайте: адрес, рейтинг, соцсети.
import { chat } from "./llm.ts";
import { DOSSIER_LIMITS } from "./clients.ts";

export interface DdgResult { title: string; url: string; snippet: string }

export interface EnrichInput { site?: string; name?: string; city?: string }

export interface EnrichResult {
  dossier: { name: string; business: string; region: string; site?: string; contacts?: string; smm_platforms?: string; smm_topics?: string; tone: string; notes?: string };
  confidence: Record<string, number>;
  sources: string[];
  searchResults: DdgResult[];
}

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const strip = (s: string): string => s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const decode = (s: string): string => s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim();
const cut = (s: string, limit: number): string => s.trim().slice(0, limit);

/** Раскрываем DDG-редирект //duckduckgo.com/l/?uddg=<urlencoded> в целевой URL. */
function unwrapDdgUrl(href: string): string {
  try {
    const u = new URL(href.startsWith("//") ? "https:" + href : href, "https://duckduckgo.com");
    const uddg = u.searchParams.get("uddg");
    return uddg ? decodeURIComponent(uddg) : u.href;
  } catch { return href; }
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

async function ddgSearchOnce(query: string, limit: number): Promise<DdgResult[]> {
  const res = await fetch("https://html.duckduckgo.com/html/", {
    method: "POST",
    headers: {
      "User-Agent": UA,
      Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "Accept-Language": "ru-RU,ru;q=0.9,en;q=0.8",
      Referer: "https://duckduckgo.com/",
      Origin: "https://duckduckgo.com",
      "Content-Type": "application/x-www-form-urlencoded",
      "Sec-Fetch-Dest": "document",
      "Sec-Fetch-Mode": "navigate",
      "Sec-Fetch-Site": "same-origin",
    },
    body: new URLSearchParams({ q: query }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`DDG HTTP ${res.status}`);
  const html = await res.text();
  if (html.includes("anomaly-modal")) throw new Error("DDG anomaly-modal (бот-блок)");
  const links = [...html.matchAll(/<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)]
    .map((m) => ({ url: unwrapDdgUrl(decode(m[1])), title: decode(strip(m[2])) }))
    .filter((r) => r.url.startsWith("http") && r.title);
  const snippets = [...html.matchAll(/<a[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/a>/gi)]
    .map((m) => decode(strip(m[1])));
  const out = links.slice(0, limit).map((r, i) => ({ ...r, snippet: snippets[i] ?? "" }));
  if (!out.length) throw new Error("DDG: 0 результатов");
  return out;
}

/** Brave Search HTML как fallback без ключа: парсим блоки snippet.
 * Разметка (проверено 08.12.2026): <div class="snippet svelte-jmfu5f">,
 * внутри <cite class="snippet-url">URL</cite>, <div class="title search-snippet-title" title="...">,
 * <div class="generic-snippet"><div class="content">текст</div></div>. */
async function braveSearch(query: string, limit: number): Promise<DdgResult[]> {
  const res = await fetch(`https://search.brave.com/search?q=${encodeURIComponent(query)}`, {
    headers: { "User-Agent": UA, "Accept-Language": "ru-RU,ru;q=0.9" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Brave HTTP ${res.status}`);
  const html = await res.text();
  const out: DdgResult[] = [];
  for (const block of html.split('<div class="snippet svelte-jmfu5f"').slice(1)) {
    const citeM = block.match(/<cite[^>]*>([\s\S]*?)<\/cite>/i);
    const titleM = block.match(/search-snippet-title[^>]*title="([^"]+)"/i);
    const descM = block.match(/generic-snippet[\s\S]*?class="content[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
    if (!citeM || !titleM) continue;
    let url = citeM[1].replace(/<!--[\s\S]*?-->/g, "").replace(/<span[\s\S]*?<\/span>/gi, "").replace(/<[^>]+>/g, "").trim();
    url = url.split(/\s+/)[0];
    if (!url) continue;
    if (!/^https?:\/\//i.test(url)) url = "https://" + url.replace(/^\/\//, "");
    if (!url.startsWith("http") || /brave\.com/i.test(url)) continue;
    const snippet = descM ? decode(strip(descM[1])) : "";
    out.push({ url, title: decode(titleM[1]), snippet });
    if (out.length >= limit) break;
  }
  if (!out.length) throw new Error("Brave: 0 результатов");
  return out;
}

/** Поиск без ключа: DDG POST с ретраем -> Brave. DDG прерывисто блочит по IP при быстрых запросах, Bing отдаёт 0 результатов. */
export async function ddgSearch(query: string, limit = 8): Promise<DdgResult[]> {
  const errors: string[] = [];
  for (let attempt = 1; attempt <= 3; attempt++) {
    try { return await ddgSearchOnce(query, limit); } catch (e) { errors.push((e as Error).message); if (attempt < 3) await sleep(4000 * attempt); }
  }
  // Brave после паузы: сразу после блока DDG он тоже отдаёт 429.
  await sleep(5000);
  try { return await braveSearch(query, limit); } catch (e) { errors.push((e as Error).message); }
  throw new Error(errors.join("; "));
}

async function fetchSiteHtml(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8", "Accept-Language": "ru-RU,ru;q=0.9" },
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

interface SiteFacts { title: string; description: string; h1s: string[]; bodyText: string; socials: string[]; phones: string[] }

function extractSiteFacts(html: string): SiteFacts {
  const titleM = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleM ? decode(strip(titleM[1])) : "";
  let description = "";
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0];
    const cm = tag.match(/content\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const nm = tag.match(/name\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    if (cm && nm && (nm[1] || nm[2] || nm[3] || "").toLowerCase() === "description") { description = decode(cm[1] || cm[2] || cm[3] || ""); break; }
  }
  const h1s = [...html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/gi)].slice(0, 5).map((m) => strip(m[1])).filter(Boolean);
  const bodyText = html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const socials = [...new Set([...html.matchAll(/(?:https?:)?\/\/(?:www\.)?(vk\.ru|vk\.com|t\.me|ok\.ru|max\.ru|youtube\.com|instagram\.com)\/[A-Za-z0-9_\-./?=%]+/gi)].map((m) => m[0].replace(/^(?:https?:)?\/\/(?:www\.)?/, "").replace(/\/$/, "")))].slice(0, 8);
  const phones = [...new Set(bodyText.match(/\+7[\s\-()\d]{10,}/g) ?? [])].map((p) => p.replace(/\s+/g, " ").trim()).slice(0, 3);
  return { title, description, h1s, bodyText, socials, phones };
}

const SYSTEM = `Ты извлекаешь досье клиента из фактов сайта и поисковой выдачи. Отвечай ТОЛЬКО валидным JSON, без markdown и пояснений. Поля: name (название компании), business (чем занимается, 1-2 предложения), region (город офиса/штаб-квартиры, НЕ города выезда, доставки или обслуживания; если город офиса в фактах не найден — пустая строка), site (URL), contacts (телефон и/или email), smm_platforms (все найденные площадки с URL через запятую), smm_topics (рубрики, если видны на сайте), tone (деловой, на «вы»), notes (важные факты: год основания, рейтинг, статус — одной строкой). confidence — уверенность 0..1 по каждому заполненному полю. Не выдумывай: нет данных — пустая строка и confidence 0. Адрес и телефон — только дословно из фактов.`;

/** Сайт и/или название+город -> черновик досье с уверенностью по полям. */
export async function enrichDossier(input: EnrichInput): Promise<EnrichResult> {
  const site = input.site ? (input.site.startsWith("http") ? input.site : "https://" + input.site) : undefined;
  const nameQuery = [input.name, input.city].filter(Boolean).join(" ");
  // Один запрос на клиента: 3 быстрых запроса подряд ловят anomaly-modal/429 по IP.
  // Комбинированный запрос покрывает адрес, телефон и соцсети разом.
  const queries = site
    ? [`${site} адрес телефон VK Telegram OK MAX`]
    : nameQuery
      ? [`${nameQuery} адрес телефон сайт VK Telegram`]
      : [];
  const searchResults: DdgResult[] = [];
  for (const q of queries) {
    try { for (const r of await ddgSearch(q)) if (!searchResults.some((x) => x.url === r.url)) searchResults.push(r); } catch (e) { console.log(`[enrich] search fail ${q}: ${(e as Error).message}`); }
  }
  let siteUrl = site;
  let facts: SiteFacts | null = null;
  if (!siteUrl && searchResults.length) {
    const SOCIAL = /(vk\.ru|vk\.com|t\.me|telegram\.me|tg\.me|ok\.ru|max\.ru|facebook\.com|instagram\.com|youtube\.com|2gis|yandex\.ru\/maps|jsprav\.ru|orgs\.biz)/i;
    const candidates = searchResults.filter((r) => !SOCIAL.test(r.url));
    const nameSlug = (input.name ?? "").toLowerCase().replace(/[^a-zа-яё0-9]/gi, "");
    const byName = nameSlug ? candidates.find((r) => r.url.toLowerCase().includes(nameSlug)) : undefined;
    const ordered = byName ? [byName, ...candidates.filter((r) => r !== byName)] : candidates;
    for (const c of ordered) {
      try { facts = extractSiteFacts(await fetchSiteHtml(c.url)); siteUrl = c.url; break; } catch (e) { console.log(`[enrich] fetch fail ${c.url}: ${(e as Error).message}`); }
    }
  } else if (siteUrl) {
    try { facts = extractSiteFacts(await fetchSiteHtml(siteUrl)); } catch (e) { console.log(`[enrich] fetch fail ${siteUrl}: ${(e as Error).message}`); }
  }
  const context = [
    input.name ? `Название от пользователя: ${input.name}` : "",
    input.city ? `Город от пользователя: ${input.city}` : "",
    siteUrl ? `Сайт: ${siteUrl}` : "",
    facts ? [`Title: ${facts.title || "—"}`, `Description: ${facts.description || "—"}`, `H1: ${facts.h1s.join(" | ") || "—"}`, `Телефоны на сайте: ${facts.phones.join(", ") || "—"}`, `Соцсети на сайте: ${facts.socials.join(", ") || "—"}`, `Текст сайта (фрагмент): ${facts.bodyText.slice(0, 2500)}`].join("\n") : "Сайт не загрузился.",
    "ПОИСКОВАЯ ВЫДАЧА:",
    ...searchResults.slice(0, 12).map((r) => `- ${r.title} | ${r.url} | ${r.snippet}`),
  ].filter(Boolean).join("\n");
  const raw = await chat("research", SYSTEM, context, { maxTokens: 800, temperature: 0.2 });
  const m = raw.match(/\{[\s\S]*\}/);
  if (!m) throw new Error("enrich: модель вернула не JSON");
  const parsed = JSON.parse(m[0]) as Record<string, unknown>;
  const str = (k: string, limit: number): string => cut(String(parsed[k] ?? ""), limit);
  const dossier = {
    name: str("name", DOSSIER_LIMITS.name) || input.name || "",
    business: str("business", DOSSIER_LIMITS.business),
    region: str("region", DOSSIER_LIMITS.region) || input.city || "",
    site: str("site", DOSSIER_LIMITS.site) || siteUrl || undefined,
    contacts: str("contacts", DOSSIER_LIMITS.contacts) || (facts?.phones[0] ?? undefined),
    smm_platforms: cut(facts?.socials.length ? facts.socials.join(", ") : str("smm_platforms", DOSSIER_LIMITS.smm_platforms), DOSSIER_LIMITS.smm_platforms) || undefined,
    smm_topics: str("smm_topics", DOSSIER_LIMITS.smm_topics) || undefined,
    tone: str("tone", DOSSIER_LIMITS.tone) || "деловой, на «вы»",
    notes: str("notes", DOSSIER_LIMITS.notes) || undefined,
  };
  const confidence: Record<string, number> = {};
  const confRaw = (parsed.confidence ?? {}) as Record<string, unknown>;
  for (const k of ["name", "business", "region", "site", "contacts", "smm_platforms", "notes"]) {
    const v = Number(confRaw[k] ?? 0);
    confidence[k] = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
  }
  return { dossier, confidence, sources: searchResults.map((r) => r.url), searchResults };
}
