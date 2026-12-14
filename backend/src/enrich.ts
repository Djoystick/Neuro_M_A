// Обогащение досье клиента (0.11.0 «Вход за 3 минуты»):
// сайт + поиск DuckDuckGo (без ключа и регистрации) -> черновик досье с уверенностью по полям.
// Поиск нужен только для того, чего нет на сайте: адрес, рейтинг, соцсети.
import { chat } from "./llm.ts";
import { DOSSIER_LIMITS } from "./clients.ts";

export interface DdgResult { title: string; url: string; snippet: string }

export interface EnrichInput { site?: string; name?: string; city?: string }

export interface SocialProfile { platform: string; url: string; title: string; description: string; followers: string; contacts?: string; posts?: string[] }

export interface EnrichResult {
  dossier: { name: string; business: string; region: string; site?: string; contacts?: string; smm_platforms?: string; smm_topics?: string; tone: string; notes?: string };
  confidence: Record<string, number>;
  sources: string[];
  searchResults: DdgResult[];
  socials: SocialProfile[];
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

/** Bing HTML как fallback без ключа: на проде DDG и Brave заблокированы по IP, а Bing отдаёт b_algo (проверено 09.12.2026 с prod). */
async function bingSearch(query: string, limit: number): Promise<DdgResult[]> {
  const res = await fetch(`https://www.bing.com/search?q=${encodeURIComponent(query)}&setlang=ru&cc=RU`, {
    headers: { "User-Agent": UA, "Accept-Language": "ru-RU,ru;q=0.9" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Bing HTTP ${res.status}`);
  const html = await res.text();
  const out: DdgResult[] = [];
  for (const m of html.matchAll(/<li class="b_algo"[\s\S]*?<\/li>/gi)) {
    const block = m[0];
    const a = block.match(/<h2[^>]*>\s*<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    if (!a) continue;
    let url = decode(a[1]);
    if (/bing\.com\/ck\/a/i.test(url)) {
      try {
        const uParam = new URL(url).searchParams.get("u") ?? "";
        const b64 = uParam.replace(/^a1/, "").replace(/-/g, "+").replace(/_/g, "/");
        url = Buffer.from(b64, "base64").toString("utf8");
      } catch { continue; }
    }
    if (!url.startsWith("http") || /bing\.com\/(aclick|ck\/a)/i.test(url)) continue;
    const p = block.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
    out.push({ url, title: decode(strip(a[2])), snippet: p ? decode(strip(p[1])) : "" });
    if (out.length >= limit) break;
  }
  const toks = query.toLowerCase().replace('www.', '').split(/[^a-zа-яё0-9]+/i).filter((t) => t.length >= 4);
  const relevant = toks.length ? out.filter((r) => { const h = (r.title + ' ' + r.snippet + ' ' + r.url).toLowerCase(); return toks.some((t) => h.includes(t)); }) : out;
  if (!relevant.length) throw new Error('Bing: 0 релевантных результатов');
  return relevant;
}

// Circuit breaker: на проде DDG (anomaly/403) и Brave (429) заблокированы по IP.
// Без него каждый сотрудник тратит ~минуту на ретраи мёртвого поиска перед Bing/прямыми источниками.
let ddgBlockedUntil = 0;
let braveBlockedUntil = 0;
const BLOCK_MS = 30 * 60_000;
const isBlock = (msg: string): boolean => /anomaly|403|429/i.test(msg);

let googleBlockedUntil = 0;

/** Google Custom Search: первый источник, если в .env заданы GOOGLE_SEARCH_API_KEY и GOOGLE_SEARCH_CX. */
async function googleSearch(query: string, limit: number): Promise<DdgResult[]> {
  const key = process.env.GOOGLE_SEARCH_API_KEY?.trim();
  const cx = process.env.GOOGLE_SEARCH_CX?.trim();
  if (!key || !cx) throw new Error('Google: нет GOOGLE_SEARCH_API_KEY/CX в .env');
  const params = new URLSearchParams({ key, cx, q: query, num: String(Math.min(Math.max(limit, 1), 10)), hl: 'ru', lr: 'lang_ru', safe: 'active' });
  const res = await fetch('https://www.googleapis.com/customsearch/v1?' + params.toString(), { signal: AbortSignal.timeout(15_000) });
  const data = await res.json().catch(() => ({})) as { items?: Array<{ link?: string; title?: string; snippet?: string }>; error?: { message?: string } };
  if (!res.ok) throw new Error('Google HTTP ' + res.status + ': ' + (data.error?.message ?? 'ошибка запроса'));
  const out = (data.items ?? []).filter((i) => i.link && i.title).map((i) => ({ url: i.link as string, title: decode(i.title as string), snippet: decode(i.snippet ?? '') }));
  if (!out.length) throw new Error('Google: 0 результатов');
  return out.slice(0, limit);
}

/**
 * Serper.dev — платный, но дешёвый шлюз к выдаче Google (2500 запросов бесплатно, потом ~$0.30/1000).
 * Работает с IP датацентра, в отличие от скрейпинга DDG/Brave. Первый в цепочке, если ключ задан.
 */
async function serperSearch(query: string, limit: number): Promise<DdgResult[]> {
  const key = process.env.SERPER_KEY?.trim();
  if (!key) throw new Error('Serper: нет SERPER_KEY в .env');
  const res = await fetch('https://google.serper.dev/search', {
    method: 'POST',
    headers: { 'X-API-KEY': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ q: query, gl: 'ru', hl: 'ru', num: Math.min(Math.max(limit, 1), 20) }),
    signal: AbortSignal.timeout(15_000),
  });
  const data = await res.json().catch(() => ({})) as { organic?: Array<{ title?: string; link?: string; snippet?: string }>; message?: string };
  if (!res.ok) throw new Error('Serper HTTP ' + res.status + ': ' + (data.message ?? 'ошибка запроса'));
  const out = (data.organic ?? []).filter((i) => i.link && i.title).map((i) => ({ url: i.link as string, title: decode(i.title as string), snippet: decode(i.snippet ?? '') }));
  if (!out.length) throw new Error('Serper: 0 результатов');
  return out.slice(0, limit);
}

/** Поиск: Google (если настроен) -> DDG POST с ретраем -> Brave -> Bing. Заблокированный провайдер пропускается. */
export async function ddgSearch(query: string, limit = 8): Promise<DdgResult[]> {
  const errors: string[] = [];
  if (process.env.SERPER_KEY?.trim()) {
    try { return await serperSearch(query, limit); } catch (e) { errors.push((e as Error).message); }
  }
  if (Date.now() >= googleBlockedUntil) {
    try { return await googleSearch(query, limit); } catch (e) {
      const msg = (e as Error).message;
      errors.push(msg);
      if (/403|429|quota|dailyLimit/i.test(msg)) { googleBlockedUntil = Date.now() + 60 * 60_000; console.log('[search] Google недоступен/лимит, пропускаю 60 мин'); }
    }
  } else errors.push('Google: пропуск (лимит/блок)');
  if (Date.now() >= ddgBlockedUntil) {
    for (let attempt = 1; attempt <= 3; attempt++) {
      try { return await ddgSearchOnce(query, limit); } catch (e) {
        const msg = (e as Error).message;
        errors.push(msg);
        if (isBlock(msg)) { ddgBlockedUntil = Date.now() + BLOCK_MS; console.log('[search] DDG заблокирован, пропускаю 30 мин'); break; }
        if (attempt < 3) await sleep(4000 * attempt);
      }
    }
  } else errors.push('DDG: пропуск (блок по IP)');
  if (Date.now() >= braveBlockedUntil) {
    try { return await braveSearch(query, limit); } catch (e) {
      const msg = (e as Error).message;
      errors.push(msg);
      if (isBlock(msg)) { braveBlockedUntil = Date.now() + BLOCK_MS; console.log('[search] Brave заблокирован, пропускаю 30 мин'); }
    }
  } else errors.push('Brave: пропуск (блок по IP)');
  try { return await bingSearch(query, limit); } catch (e) { errors.push((e as Error).message); }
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

function platformOf(url: string): string {
  const u = url.toLowerCase();
  if (u.includes('vk.ru') || u.includes('vk.com')) return 'VK';
  if (u.includes('t.me') || u.includes('telegram.me') || u.includes('tg.me')) return 'Telegram';
  if (u.includes('ok.ru')) return 'OK';
  if (u.includes('max.ru')) return 'MAX';
  if (u.includes('youtube.com')) return 'YouTube';
  if (u.includes('instagram.com')) return 'Instagram';
  return 'Соцсеть';
}

/** Нормализует ссылку на профиль и отбрасывает корневые/generic/служебные URL. */
function meaningfulSocialUrl(raw: string): string | null {
  let u = raw.trim().replace(/\s+/g, '').replace(/[),.;]+$/, '');
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u.replace(/^\/\//, '');
  try {
    const url = new URL(u);
    let host = url.hostname.replace(/^www\./, '').toLowerCase();
    let path = url.pathname.replace(/\/+$/, '');
    if (!path || path === '/') return null;
    if (host === 'telegram.me' || host === 'tg.me') host = 't.me';
    if (host === 'vk.com') host = 'vk.ru';
    const allowed = ['vk.ru', 't.me', 'ok.ru', 'max.ru', 'instagram.com', 'youtube.com'];
    if (!allowed.includes(host)) return null;
    if (host === 't.me' && path.startsWith('/s/')) path = path.slice(2);
    const segments = path.split('/').filter(Boolean);
    const slug = segments[segments.length - 1] ?? '';
    const badSlugs = new Set(['help', 'ask', 'im', 'blog', 'contacts', 'about', 'login', 'join', 'share', 'web', 'api', 'search']);
    if (badSlugs.has(slug.toLowerCase())) return null;
    if (host === 't.me') {
      if (segments.length !== 1 || !/^[a-z0-9_]{5,}$/i.test(slug)) return null;
    } else if (host === 'vk.ru') {
      const okVk = segments.length === 1 && /^[a-z0-9_.]{3,}$/i.test(slug) || /^\/(club|public|group)[0-9]+$/i.test(path);
      if (!okVk) return null;
    } else if (host === 'ok.ru') {
      const okOk = segments.length === 1 && /^[a-z0-9_.]{3,}$/i.test(slug) || segments[0] === 'group' && segments.length === 2 && /^[a-z0-9_.]{3,}$/i.test(slug) || segments[0] === 'profile' && segments.length === 2;
      if (!okOk) return null;
    } else if (host === 'max.ru') {
      if (segments.length !== 1 || !/^[a-z0-9_.]{3,}$/i.test(slug)) return null;
    } else if (host === 'instagram.com') {
      if (segments.length !== 1 || !/^[a-z0-9_.]{3,}$/i.test(slug)) return null;
    }
    return 'https://' + host + path;
  } catch { return null; }
}

function brandTokens(input: EnrichInput, siteUrl?: string): string[] {
  const tokens = new Set<string>();
  const host = siteUrl ? siteUrl.replace(/^https?:\/\//i, '').replace(/^www\./i, '').split('/')[0] : '';
  const stem = host.split('.')[0]?.toLowerCase();
  if (stem && stem.length >= 3) {
    tokens.add(stem);
    const tr: Record<string, string> = { a: 'а', b: 'б', c: 'к', d: 'д', e: 'е', f: 'ф', g: 'г', h: 'х', i: 'и', j: 'й', k: 'к', l: 'л', m: 'м', n: 'н', o: 'о', p: 'п', r: 'р', s: 'с', t: 'т', u: 'у', v: 'в', y: 'й', z: 'з' };
    tokens.add(stem.split('').map((c) => tr[c] ?? c).join(''));
  }
  if (host) tokens.add(host.toLowerCase());
  if (input.name) tokens.add(input.name.toLowerCase());
  return [...tokens];
}

function isRelevantSocial(url: string, haystack: string, tokens: string[]): boolean {
  if (!tokens.length) return true;
  const slug = url.toLowerCase();
  const text = haystack.toLowerCase();
  return tokens.some((t) => slug.includes(t) || text.includes(t));
}

/** Достаёт ссылки на профили из текста сниппетов/описаний, включая разбитые пробелами вида «https :// vk .ru/...». */
function extractSocialUrls(text: string): string[] {
  const normalized = text
    .replace(/https?\s*:\s*\/\/\s*/gi, 'https://')
    .replace(/\b(vk|ok|max)\s*\.\s*(ru|com)\b/gi, '$1.$2')
    .replace(/\bt\s*\.\s*me\b/gi, 't.me');
  const found = [...normalized.matchAll(/(?:https?:\/\/)?(?:www\.)?(?:vk\.(?:ru|com)|t\.me|telegram\.me|ok\.ru|max\.ru|instagram\.com)\/[A-Za-z0-9_\-./]+/gi)]
    .map((m) => meaningfulSocialUrl(m[0]))
    .filter((u): u is string => Boolean(u));
  return [...new Set(found)];
}

function ogMeta(html: string, prop: string): string {
  const tagM = html.match(new RegExp('<meta[^>]*' + prop + '[^>]*>', 'i'));
  if (!tagM) return '';
  const parts = tagM[0].split('content=');
  if (parts.length < 2) return '';
  const after = parts[1].trim();
  const q = after[0];
  return decode(after.slice(1).split(q)[0]);
}

export async function fetchSocialProfile(url: string): Promise<SocialProfile | null> {
  const platform = platformOf(url);
  const fetchUrl = platform === 'Telegram' ? url.replace('t.me/', 't.me/s/').replace('telegram.me/', 't.me/s/') : url;
  try {
    const res = await fetch(fetchUrl, { headers: { 'User-Agent': UA, 'Accept-Language': 'ru-RU,ru;q=0.9' }, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return null;
    const html = await res.text();
    const decodedHtml = html.replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\n/g, String.fromCharCode(10));
    let title = ogMeta(html, 'og:title');
    if (!title) { const tm = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i); if (tm) title = decode(strip(tm[1])).replace(/\s*\|\s*ВКонтакте.*$/i, '').trim(); }
    if (!title || title === 'ВКонтакте') { const nm = decodedHtml.match(/"name"\s*:\s*"([А-ЯЁа-яё][^"]{2,80})"/); if (nm) title = decode(nm[1]); }
    let description = ogMeta(html, 'og:description');
    if (description.includes('View in Telegram')) description = description.split('View in Telegram')[0].trim();
    if (description.startsWith('Наш сайт:')) description = '';
    const plain = strip(decodedHtml.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' '));
    const folText = description + ' ' + decodedHtml + ' ' + plain;
    const folM = folText.match(/([0-9][0-9\s.,]*[KM]?)\s*(подписчиков|участников|subscribers|participants)/i) ?? folText.match(/(?:Участники|Подписчики|Subscribers|Participants)\s*[:—-]?\s*([0-9][0-9\s.,]*[KM]?)/i) ?? folText.match(/(?:members_count|membersCount|followers_count|followersCount|subscribers_count|subscribersCount)["']?\s*[:=]\s*["']?([0-9][0-9\s.,]*)/i);
    const followers = folM ? (folM[2] ? `${folM[1].replace(/\s+/g, ' ').replace(/[,\s]+$/, '').trim()} ${folM[2]}` : `${folM[1].replace(/\s+/g, ' ').replace(/[,\s]+$/, '').trim()} подписчиков`).slice(0, 40) : '';
    const phoneM = plain.match(/\+7[\s\-()\d]{10,}/g) ?? [];
    const seenPhones = new Set<string>();
    const contacts = phoneM.map((p) => p.replace(/\s+/g, ' ').trim()).filter((p) => { const d = p.replace(/\D/g, ''); if (seenPhones.has(d)) return false; seenPhones.add(d); return true; }).slice(0, 2).join(', ') || undefined;
    // Последние посты: plain — одна строка, поэтому собираем содержательные фрагменты из предложений и временных меток.
    // Отсекаем служебный мусор страниц: навигацию OK, шапку профиля Telegram/MAX, JS-обрывки.
    const isJunk = (s: string): boolean => /Свернуть поиск|Сменить язык|Левая колонка|Правая колонка|Показать еще|Скрыть информацию|Фото из альбомов|Download Telegram|About Blog Apps|в мессенджере MAX|subscribers.*photos|window\.|function\(|Гороскопы|ТВ программа/i.test(s);
    const sentences = plain.split(/(?<=[.!?…])\s+(?=[А-ЯЁA-Z0-9])/).map((s) => s.trim()).filter((s) => s.length >= 25 && /[А-Яа-я]/.test(s) && !isJunk(s) && !/Вход|Регистрация|Забыли пароль|captcha/i.test(s));
    const chunks: string[] = [];
    let buf = '';
    for (const s of sentences) { if ((buf + ' ' + s).length > 350) { if (buf.length >= 80) chunks.push(buf.trim()); buf = s; } else buf = buf ? buf + ' ' + s : s; }
    if (buf.length >= 80) chunks.push(buf.trim());
    const timeChunks = plain.split(/(?=\b\d{1,2}[:.]\d{2}\b)/).map((s) => s.trim()).filter((s) => s.length >= 60 && s.length <= 400 && /[А-Яа-я]/.test(s) && !isJunk(s));
    // VK: посты лежат в JSON внутри HTML, в plain они теряются — достаём поля text напрямую.
    const vkTexts = platform === 'VK' ? [...decodedHtml.matchAll(/"text":"([^"]{80,400})"/g)].map((m) => decode(m[1])).filter((s) => /[А-Яа-я]/.test(s) && !isJunk(s)) : [];
    const posts = [...new Set([...timeChunks, ...vkTexts, ...chunks])].filter((s) => s !== description && (!description || !s.startsWith(description.slice(0, 60))) && !isJunk(s)).slice(0, 5);
    if (!title && !description && !followers && !posts.length) return null;
    if (!description && posts.length) description = posts[0].slice(0, 800);
    return { platform, url, title, description: description.slice(0, 800), followers, contacts, posts };
  } catch { return null; }
}

const SYSTEM = `Ты извлекаешь досье клиента из фактов сайта и поисковой выдачи. Отвечай ТОЛЬКО валидным JSON, без markdown и пояснений. Поля: name (название компании), business (чем занимается, 1-2 предложения), region (город офиса/штаб-квартиры, НЕ города выезда, доставки или обслуживания; если город офиса в фактах не найден — пустая строка), site (URL), contacts (телефон и/или email), smm_platforms (все найденные площадки с URL через запятую), smm_topics (рубрики, если видны на сайте), tone (деловой, на «вы»), notes (важные факты: год основания, рейтинг, статус — одной строкой; плюс по каждой площадке из блока СОЦСЕТИ одной строкой: платформа — описание, подписчики). confidence — уверенность 0..1 по каждому заполненному полю. Не выдумывай: нет данных — пустая строка и confidence 0. Адрес и телефон — только дословно из фактов.`;

/** Сайт и/или название+город -> черновик досье с уверенностью по полям. */
export async function enrichDossier(input: EnrichInput): Promise<EnrichResult> {
  const site = input.site ? (input.site.startsWith("http") ? input.site : "https://" + input.site) : undefined;
  const nameQuery = [input.name, input.city].filter(Boolean).join(" ");
  // Запрос «URL + ключевые слова» уводит DDG в generic-выдачу. Работает: домен отдельно,
  // соцсети и контакты — отдельными запросами с паузой (полные заголовки сняли anomaly-modal).
  const domain = site ? site.replace(/^https?:\/\//i, '').replace(/\/$/, '') : '';
  const queries = site
    ? [domain, `${domain} VK Telegram OK MAX`, `${domain} адрес телефон`]
    : nameQuery
      ? [nameQuery, `${nameQuery} адрес телефон`, `${nameQuery} VK Telegram OK MAX`]
      : [];
  const searchResults: DdgResult[] = [];
  for (const q of queries) {
    try { for (const r of await ddgSearch(q)) if (!searchResults.some((x) => x.url === r.url)) searchResults.push(r); } catch (e) { console.log(`[enrich] search fail ${q}: ${(e as Error).message}`); }
    await sleep(1500);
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
  const tokens = brandTokens(input, siteUrl);
  const socialUrls: string[] = [];
  const pushSocial = (raw: string, haystack = ''): void => {
    const full = meaningfulSocialUrl(raw);
    if (!full) return;
    if (!isRelevantSocial(full, haystack + ' ' + raw, tokens)) return;
    const same = socialUrls.findIndex((x) => platformOf(x) === platformOf(full));
    if (same >= 0) { if (full.length < socialUrls[same].length) socialUrls[same] = full; return; }
    socialUrls.push(full);
  };
  if (facts) for (const s of facts.socials) pushSocial(s, facts.title + ' ' + facts.description);
  for (const r of searchResults) {
    pushSocial(r.url, r.title + ' ' + r.snippet);
    for (const u of extractSocialUrls(r.title + ' ' + r.snippet)) pushSocial(u, r.title + ' ' + r.snippet);
  }
  const socials: SocialProfile[] = [];
  const fetchOne = async (u: string): Promise<void> => {
    const snip = searchResults.find((r) => r.url === u) ?? searchResults.find((r) => meaningfulSocialUrl(r.url) === u && !r.snippet.includes('Наш сайт:')) ?? searchResults.find((r) => meaningfulSocialUrl(r.url) === u);
    const p = await fetchSocialProfile(u);
    if (p) {
      if ((!p.description || p.title.startsWith('Telegram:')) && snip) p.description = snip.snippet.slice(0, 500);
      if (!p.followers && snip) { const fm = snip.snippet.match(/([0-9][0-9\s.,]*)\s*(подписчиков|участников)/i); if (fm) p.followers = fm[0].trim(); }
      if (!isRelevantSocial(p.url, p.title + ' ' + p.description + ' ' + (snip?.title ?? '') + ' ' + (snip?.snippet ?? ''), tokens)) return;
      socials.push(p);
    } else if (snip) {
      socials.push({ platform: platformOf(u), url: u, title: snip.title, description: snip.snippet.slice(0, 500), followers: '' });
    }
  };
  for (const u of socialUrls.slice(0, 5)) await fetchOne(u);
  // Второй проход: реальные профили часто указаны только в описаниях уже открытых площадок.
  for (const s of [...socials]) for (const u of extractSocialUrls(s.title + ' ' + s.description)) pushSocial(u, s.title + ' ' + s.description);
  for (const u of socialUrls) {
    if (socials.length >= 5) break;
    if (!socials.some((s) => s.url === u)) await fetchOne(u);
  }
  // Прямое обнаружение соцсетей по стему домена: на проде поиск заблокирован, а площадки открываются напрямую.
  // Кандидат принимается только если ссылается на сайт клиента или бренд стоит в заголовке профиля.
  if (socials.length < 3) {
    const hostOf = (u: string): string => u.replace('https://', '').replace('http://', '').replace('www.', '').split('/')[0].toLowerCase();
    const host = siteUrl ? hostOf(siteUrl) : '';
    const stem0 = host.split('.')[0] ?? '';
    const tried = new Set<string>(socials.map((s) => s.url));
    const tryCand = async (c: string): Promise<void> => {
      if (socials.length >= 5 || tried.has(c)) return;
      tried.add(c);
      const p = await fetchSocialProfile(c);
      if (!p) return;
      const hay = (p.title + ' ' + p.description + ' ' + (p.posts ?? []).join(' ')).toLowerCase();
      const titleLow = p.title.toLowerCase();
      if ((host && hay.includes(host)) || tokens.some((t) => titleLow.includes(t))) socials.push(p);
    };
    const secondPass = async (): Promise<void> => {
      for (const s of [...socials]) for (const u of extractSocialUrls(s.title + ' ' + s.description)) pushSocial(u, s.title + ' ' + s.description);
      for (const u of socialUrls) { if (socials.length >= 5) break; if (!socials.some((s) => s.url === u)) await fetchOne(u); }
    };
    if (stem0) await tryCand('https://t.me/' + stem0);
    await secondPass();
    const stems = new Set<string>();
    if (stem0) stems.add(stem0);
    for (const s of socials) { const slug = s.url.split('/').filter(Boolean).pop() ?? ''; if (slug) stems.add(slug); }
    for (const stem of [...stems]) {
      const cands = ['https://vk.ru/' + stem, 'https://max.ru/' + stem, 'https://ok.ru/group/' + stem.replace(/_/g, '.'), 'https://ok.ru/group/' + stem, 'https://t.me/' + stem];
      for (const c of cands) { if (!socials.some((s) => s.platform === platformOf(c))) await tryCand(c); }
    }
    await secondPass();
    for (const s of [...socials]) { const slug = s.url.split('/').filter(Boolean).pop() ?? ''; if (slug.includes('_')) { const okUrl = 'https://ok.ru/group/' + slug.replace(/_/g, '.'); if (!socials.some((x) => x.platform === 'OK') && socials.length < 5) await fetchOne(okUrl); } }
  }
  // Чистка соцсетей перед контекстом: маркет-обрывки VK — не посты.
  for (const s of socials) {
    s.posts = (s.posts ?? []).filter((p) => p.length >= 80 && /[А-Яа-я]/.test(p) && !p.includes("market") && !p.includes("Программа тура")).slice(0, 3);
    if (s.description.includes("market") || s.description.includes("Программа тура")) s.description = s.posts[0] ?? "";
    s.description = s.description.split('View in Telegram')[0].trim();
    if (s.description.startsWith('Наш сайт:')) s.description = '';
    if (!s.title || s.title === 'ВКонтакте' || s.title.startsWith('Telegram:')) { const t = searchResults.find((r) => r.url === s.url); if (t) s.title = t.title; }
    if (!s.followers || !s.description) { const slug = s.url.split("/").filter(Boolean).pop() ?? ""; const platRe = s.platform === 'VK' ? /vk\.(ru|com)/i : s.platform === 'Telegram' ? /(t\.me|tg\.me|telegram\.me)/i : s.platform === 'OK' ? /ok\.ru/i : s.platform === 'MAX' ? /max\.ru/i : /./; const sn = searchResults.find((r) => r.url === s.url) ?? searchResults.find((r) => platRe.test(r.url) && r.url.includes(slug)); if (sn && !s.description) s.description = sn.snippet.split('View in Telegram')[0].trim().slice(0, 800); const fm = [sn?.snippet ?? '', ...searchResults.filter((r) => platRe.test(r.url)).map((r) => r.snippet)].join(' ').match(/([0-9][0-9\s.,]*)\s*(подписчиков|участников)/i); if (fm && !s.followers) s.followers = fm[0].replace(/\s+/g, " ").trim(); }
  }
  const context = [
    input.name ? `Название от пользователя: ${input.name}` : "",
    input.city ? `Город от пользователя: ${input.city}` : "",
    siteUrl ? `Сайт: ${siteUrl}` : "",
    facts ? [`Title: ${facts.title || "—"}`, `Description: ${facts.description || "—"}`, `H1: ${facts.h1s.join(" | ") || "—"}`, `Телефоны на сайте: ${facts.phones.join(", ") || "—"}`, `Соцсети на сайте: ${facts.socials.join(", ") || "—"}`, `Текст сайта (фрагмент): ${facts.bodyText.slice(0, 2500)}`].join("\n") : "Сайт не загрузился.",
    socials.length ? ['СОЦСЕТИ (просмотрены напрямую, включая последние посты):', ...socials.map((s) => '- ' + s.platform + ': ' + s.url + ' | ' + s.title + ' | ' + s.description + ' | ' + s.followers + (s.contacts ? ' | контакты: ' + s.contacts : '') + (s.posts?.length ? '\n  Последние посты: ' + s.posts.slice(0, 3).map((p) => p.slice(0, 200)).join(' /// ') : ''))].join('\n') : 'Соцсети напрямую не открылись — только сниппеты из выдачи.',
    "ПОИСКОВАЯ ВЫДАЧА:",
    ...searchResults.slice(0, 12).map((r) => `- ${r.title} | ${r.url} | ${r.snippet}`),
  ].filter(Boolean).join("\n");
  let raw = "";
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      raw = await chat("research", SYSTEM, context, { maxTokens: 1500, temperature: 0.2 });
    } catch (e) {
      console.log(`[enrich] chat fail, попытка ${attempt}/3: ${(e as Error).message}`);
      raw = "";
    }
    if (raw.includes('{')) break;
    if (attempt < 3) await sleep(3000 * attempt);
  }
  if (!raw.includes('{')) {
    console.log('[enrich] research не дал JSON, пробую writing-слот');
    try { raw = await chat('writing', SYSTEM, context, { maxTokens: 1500, temperature: 0.2 }); } catch (e) { console.log(`[enrich] writing fail: ${(e as Error).message}`); }
  }
  const cleaned = raw.replace("```json", "").replace("```", "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  let parsed: Record<string, unknown> = {};
  if (start >= 0 && end > start) {
    try { parsed = JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>; } catch { console.log(`[enrich] raw parse fail: raw len=${raw.length}`); }
  } else {
    console.log(`[enrich] raw no JSON, fallback из фактов: raw len=${raw.length}`);
  }
  if (!String(parsed.name ?? "") && !String(parsed.business ?? "")) {
    const titleName = (facts?.title || "").split(" - ")[0].replace(/^Туристическая компания /i, "").trim();
    parsed = { ...parsed, name: titleName || input.name || "", business: facts?.description || facts?.title || "", notes: socials.map((s) => `${s.platform} — ${s.description || s.title}${s.followers ? `; ${s.followers}` : ""}`).join("\n") };
  }
  const str = (k: string, limit: number): string => cut(String(parsed[k] ?? ""), limit);
  const cityHay = [facts?.bodyText ?? '', ...socials.map((s) => s.description + ' ' + (s.posts ?? []).join(' '))].join(' ');
  const cityM = cityHay.match(/г\.\s*([А-ЯЁ][а-яё]+)/);
  const cityFromSources = cityM ? cityM[1] : '';
  const dossier = {
    name: str("name", DOSSIER_LIMITS.name) || input.name || "",
    business: str("business", DOSSIER_LIMITS.business),
    region: str("region", DOSSIER_LIMITS.region) || input.city || cityFromSources,
    site: str("site", DOSSIER_LIMITS.site) || siteUrl || undefined,
    contacts: facts?.phones[0] ?? (str("contacts", DOSSIER_LIMITS.contacts).split(",")[0]?.trim() || undefined),
    smm_platforms: cut(socials.length ? socials.map((s) => s.url.replace(/^https?:\/\/(www\.)?/, '')).join(', ') : str("smm_platforms", DOSSIER_LIMITS.smm_platforms), DOSSIER_LIMITS.smm_platforms) || undefined,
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
  return { dossier, confidence, sources: searchResults.map((r) => r.url), searchResults, socials };
}
