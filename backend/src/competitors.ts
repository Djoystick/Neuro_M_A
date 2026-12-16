// Автопоиск близких конкурентов (0.24.0): SERP + правила релевантности, без записи в досье.
// Возвращает кандидатов с причинами; человек сам выбирает, кого добавить. Ошибка поиска — пустой список, не падение.
import { searchWeb } from "./research.ts";

export interface Candidate {
  name: string;
  url: string;
  platform: "site" | "vk" | "tg" | "map" | "directory";
  score: number;
  reasons: string[];
}

export interface CompetitorInput {
  name?: string;
  business?: string;
  region?: string;
  site?: string;
}

export type Searcher = (q: string, limit?: number) => Promise<Array<{ title: string; url: string; snippet: string }>>;

// Агрегаторы, каталоги и площадки без «конкурентского» смысла: их не предлагаем.
const AGGREGATORS = [
  "avito.ru", "youla.ru", "yandex.ru", "2gis.ru", "2gis.com", "google.com", "maps.google",
  "wikipedia.org", "youtube.com", "rutube.ru", "dzen.ru", "hh.ru", "flamp.ru", "zoon.ru",
  "otzovik.com", "irecommend.ru", "tripadvisor", "booking.com", "prodoctorov.ru", "napopravku.ru",
  "sravni.ru", "banki.ru", "wildberries.ru", "ozon.ru", "market.yandex.ru", "gosuslugi.ru",
  "instagram.com", "facebook.com", "tiktok.com", "twitter.com", "x.com", "pinterest.",
  "spravker.ru", "jsprav.ru", "farpost.ru", "blizko.ru", "orgpage.ru", "rusprofile.ru",
  "list-org.com", "satom.ru", "tiu.ru", "pulscen.ru", "prodoctorov", "zoon.ru",
  "yell.ru", "locator.ru", "allbusiness.ru", "business-poisk.com", "kartoteka.ru",
  "ok.ru", "livejournal.com", "vk.com/away", "vkvideo.ru", "dzen.ru/video", "youtube.com/shorts",
];
// Домены-каталоги, которые легко узнать по подстроке, даже если их нет в списке.
const DIRECTORY_HINT = /(sprav|jsprav|orgpage|rusprofile|list-org|satom|pulscen|blizko|kartoteka|allbusiness|zoon|flamp|otzovik|irecommend)/;
const STOP = new Set([
  "услуги", "услуга", "ремонт", "работа", "работы", "заказать", "заказ", "лучший", "лучшие",
  "недорого", "цена", "цены", "стоимость", "компания", "фирма", "мастер", "мастера", "сервис",
  "центр", "студия", "агентство", "онлайн", "срочно", "вызов", "выезд", "рядом", "адрес",
]);

const norm = (s: string): string => s.toLowerCase().replace(/ё/g, "е").replace(/[^a-zа-я0-9]+/gi, " ").trim();
const tokens = (s?: string): string[] => norm(s ?? "").split(/\s+/).filter((t) => t.length >= 4 && !STOP.has(t));
const hostOf = (url: string): string => {
  try { const u = new URL(url); return u.hostname.replace(/^www\./, "") + u.pathname.replace(/\/+$/, ""); }
  catch { return url.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/+$/, ""); }
};

export function platformOf(url: string): Candidate["platform"] {
  const h = url.toLowerCase();
  if (h.includes("vk.com") || h.includes("vk.ru")) return "vk";
  if (h.includes("t.me") || h.includes("telegram.me")) return "tg";
  if (h.includes("yandex.ru/maps") || h.includes("2gis")) return "map";
  if (AGGREGATORS.some((a) => h.includes(a)) || DIRECTORY_HINT.test(h)) return "directory";
  return "site";
}

/** Запросы: услуга+город, отзывы (каталоги отсеются), группы ВК. */
export function competitorQueries(d: CompetitorInput): string[] {
  const region = (d.region ?? "").split(/[,;\n]/)[0]?.replace(/\+.*$/, "").trim() ?? "";
  const regionFirst = region.split(/\s+/)[0] ?? "";
  // Двоеточия и «+35 км» в досье ломали запрос: поиск отдавал 0. Берём короткое ядро
  // «услуга + город» и добавляем формулировки, по которым находятся группы ВК.
  const words = (d.business ?? "").replace(/[.,;:+\n]/g, " ").split(/\s+/).filter(Boolean);
  const short = [words.slice(0, 2).join(" "), regionFirst].filter(Boolean).join(" ").trim();
  if (!short) return [];
  const out = [
    short,
    short + " отзывы",
    "site:vk.com " + short,
    short + " вконтакте",
    "site:vk.ru " + short,
    [words.slice(0, 3).join(" "), regionFirst].filter(Boolean).join(" "),
  ].filter((q) => q && q.length > 3);
  return Array.from(new Set(out)).slice(0, 6);
}

export function scoreCandidate(
  row: { title: string; url: string; snippet: string },
  ctx: { ownHost: string; businessTokens: string[]; regionTokens: string[]; name?: string },
): Candidate | null {
  const host = hostOf(row.url);
  if (!host) return null;
  if (host.startsWith(ctx.ownHost) && ctx.ownHost.length > 3) return null;
  const platform = platformOf(row.url);
  if (platform === "directory" || platform === "map") return null;
  // ВК-ссылки на стены и посты — не группа; группы принимаем только на /<slug>.
  if (platform === "vk") {
    const path = host.replace(/^vk\.(com|ru)\//, "").split("/");
    if (path.length !== 1 || /^(wall|video|photo|away|club\d+|id\d+)([-_].*)?$/.test(path[0])) return null;
  }
  if (platform === "tg" && host.split("/").length !== 2) return null;
  const hay = norm(row.title + " " + row.snippet + " " + row.url);
  const reasons: string[] = [];
  let score = 0;
  const regionHits = ctx.regionTokens.filter((t) => hay.includes(t));
  if (regionHits.length) { score += 3; reasons.push("совпадает регион: " + regionHits.join(", ")); }
  const bizHits = ctx.businessTokens.filter((t) => hay.includes(t));
  if (bizHits.length) { score += Math.min(4, bizHits.length * 2); reasons.push("та же услуга: " + bizHits.slice(0, 3).join(", ")); }
  if (ctx.name && hay.includes(norm(ctx.name))) { score += 1; reasons.push("упоминается рядом с вами"); }
  if (platform === "vk") { score += 2; reasons.push("группа ВК"); }
  if (platform === "tg") { score += 1; reasons.push("канал Telegram"); }
  // Без совпадения региона это не «близкий» конкурент: город в заголовке/сниппете обязателен.
  if (!regionHits.length) return null;
  if (score < 3) return null;
  const title = row.title.replace(/\s+/g, " ").trim().slice(0, 90) || host;
  return { name: title, url: row.url, platform, score, reasons };
}

/** Кандидаты по трём запросам, дедуп по нормализованному адресу, сортировка по счёту. */
export async function discoverCompetitors(
  d: CompetitorInput,
  opts: { search?: Searcher; limit?: number } = {},
): Promise<Candidate[]> {
  const search = opts.search ?? ((q, n) => searchWeb(q, n ?? 6));
  const ownHost = d.site ? hostOf(/^https?:\/\//i.test(d.site) ? d.site : "https://" + d.site) : "";
  const ctx = { ownHost, businessTokens: tokens(d.business), regionTokens: tokens(d.region), name: d.name };
  const seen = new Set<string>();
  const out: Candidate[] = [];
  for (const q of competitorQueries(d)) {
    let rows: Array<{ title: string; url: string; snippet: string }> = [];
    try { rows = await search(q, 8); } catch { rows = []; }
    for (const r of rows) {
      const c = scoreCandidate(r, ctx);
      if (!c) continue;
      const key = hostOf(c.url);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(c);
    }
  }
  return out.sort((a, b) => b.score - a.score).slice(0, opts.limit ?? 6);
}
