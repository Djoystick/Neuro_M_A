// Сравнение с конкурентами (0.25.0): детерминированные метрики, без LLM и без записи в досье.
// Источники: стены ВК конкурентов (wall.get) и их сайты (title/description/H1, цены, CTA).
// Опорная база — досье клиента: частота постов и свой сайт, если указаны.
import { resolveActiveClient } from "../clients.ts";
import { fetchVkWall, parseVkTarget, type VkWallPost } from "../vk.ts";
import { buildReport } from "../format.ts";
import type { ChartSpec } from "../charts.ts";
import type { ThreadContext } from "../context.ts";
import type { CommandResult } from "../router.ts";
import type { WidgetData } from "../widget.ts";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const CTA = /(позвон|запис|заявк|напиш|оформ|заказ|подпис|перейд|оставить)/i;
const STOP = new Set(["который", "которая", "чтобы", "этого", "также", "можно", "нужно", "будет", "очень", "после", "перед", "между", "более", "менее", "самый", "самые", "своих", "своим", "ваших", "вашим", "наших", "каждый", "каждую", "всегда", "иногда", "теперь", "просто", "потому", "почему", "когда", "куда", "откуда", "зачем", "если", "либо", "только", "вместо", "около", "почти", "через", "среди", "вокруг", "рядом"]);

export interface CompetitorRef { name: string; url: string; comment?: string }
export interface VkMetrics { count: number; days: number; perWeek: number; avgLikes: number; avgViews: number | null; avgLen: number; ctaShare: number; topWords: string[] }
export interface SiteFacts { title: string; description: string; h1: string; h2Count: number; hasPrices: boolean; priceSamples: string[]; ctaCount: number; textChars: number }

const words = (s: string): string[] => s.toLowerCase().replace(/ё/g, "е").split(/[^a-zа-я0-9]+/i).filter((w) => w.length >= 5 && !/^\d+$/.test(w) && !STOP.has(w));

/** Строки досье «имя | url | комментарий»; принимаем и голые ссылки. */
export function parseCompetitors(raw?: string): CompetitorRef[] {
  const out: CompetitorRef[] = [];
  const seen = new Set<string>();
  for (const line of (raw ?? "").split(/\n+/)) {
    const parts = line.split("|").map((p) => p.trim()).filter(Boolean);
    if (!parts.length) continue;
    const url = parts.find((p) => /^(https?:\/\/|vk\.com|vk\.ru|t\.me|[a-z0-9-]+\.[a-z]{2,})/i.test(p)) ?? "";
    if (!url) continue;
    const key = url.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/+$/, "").split("?")[0];
    if (seen.has(key)) continue;
    seen.add(key);
    const name = parts.find((p) => p !== url) ?? key.split("/")[0];
    out.push({ name, url, comment: parts.find((p) => p !== url && p !== name) });
  }
  return out.slice(0, 5);
}

/** Частота из досье: «3 раза в неделю» → 3, «каждый день» → 7, «2 в месяц» → 0.5. */
export function parseFrequency(raw?: string): number | null {
  const s = (raw ?? "").toLowerCase();
  if (!s.trim()) return null;
  if (/каждый день|ежедневн/.test(s)) return 7;
  if (/через день/.test(s)) return 3.5;
  const n = Number((s.match(/(\d+(?:[.,]\d+)?)/) ?? [])[1]?.replace(",", ".") ?? "0");
  if (!n) return null;
  if (/мес/.test(s)) return Math.round((n / 4.3) * 10) / 10;
  if (/недел/.test(s)) return n;
  if (/день|дня|дней|сутк/.test(s)) return Math.round(n * 7 * 10) / 10;
  return null;
}

export function vkStats(posts: VkWallPost[]): VkMetrics {
  if (!posts.length) return { count: 0, days: 0, perWeek: 0, avgLikes: 0, avgViews: null, avgLen: 0, ctaShare: 0, topWords: [] };
  const dates = posts.map((p) => Date.parse(p.date)).filter((n) => Number.isFinite(n));
  const days = dates.length > 1 ? Math.max(1, Math.round((Math.max(...dates) - Math.min(...dates)) / 86_400_000)) : 0;
  const perWeek = days ? Math.round((posts.length / (days / 7)) * 10) / 10 : posts.length;
  const freq = new Map<string, number>();
  for (const p of posts) for (const w of words(p.text)) freq.set(w, (freq.get(w) ?? 0) + 1);
  const views = posts.map((p) => p.views).filter((v): v is number => typeof v === "number");
  return {
    count: posts.length,
    days,
    perWeek,
    avgLikes: Math.round(posts.reduce((s, p) => s + p.likes, 0) / posts.length),
    avgViews: views.length ? Math.round(views.reduce((s, v) => s + v, 0) / views.length) : null,
    avgLen: Math.round(posts.reduce((s, p) => s + p.text.length, 0) / posts.length),
    ctaShare: Math.round((posts.filter((p) => CTA.test(p.text)).length / posts.length) * 100),
    topWords: [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([w]) => w),
  };
}

/** Факты со страницы: заголовки, описание, цены и призывы к действию. */
export function siteFacts(html: string): SiteFacts {
  const clean = html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ");
  const text = clean.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
  const pick = (tag: string): string => (clean.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"))?.[1] ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const meta = (name: string): string => {
    const tag = clean.match(new RegExp(`<meta[^>]*(?:name|property)\\s*=\\s*["']${name}["'][^>]*>`, "i"))?.[0] ?? "";
    return (tag.match(/content\s*=\s*["']([^"']*)["']/i)?.[1] ?? "").trim();
  };
  const prices = [...text.matchAll(/(\d[\d\s]{2,})\s*(₽|руб\.?|рублей|р\.)/gi)].map((m) => `${m[1].trim()} ${m[2]}`.replace(/\s+/g, " ")).slice(0, 3);
  return {
    title: pick("title"),
    description: meta("description") || meta("og:description"),
    h1: pick("h1"),
    h2Count: (clean.match(/<h2[\s>]/gi) ?? []).length,
    hasPrices: prices.length > 0,
    priceSamples: prices,
    ctaCount: (text.match(CTA) ? text.match(new RegExp(CTA.source, "gi"))?.length ?? 0 : 0),
    textChars: text.length,
  };
}

async function fetchHtml(url: string): Promise<string> {
  try {
    const full = /^https?:\/\//i.test(url) ? url : "https://" + url;
    const res = await fetch(full, { headers: { "User-Agent": UA, "Accept-Language": "ru-RU,ru;q=0.9" }, signal: AbortSignal.timeout(12_000) });
    if (!res.ok) return "";
    return (await res.text()).slice(0, 300_000);
  } catch { return ""; }
}

export interface CompareRow { ref: CompetitorRef; kind: "vk" | "site" | "none"; vk?: VkMetrics; site?: SiteFacts }

export function buildTakeaways(own: { freq: number | null; site: SiteFacts | null }, rows: CompareRow[]): string[] {
  const out: string[] = [];
  for (const r of rows) {
    const label = r.ref.name || r.ref.url;
    if (r.vk && r.vk.count) {
      if (own.freq && r.vk.perWeek > own.freq * 1.3) out.push(`«${label}» публикует чаще: ${r.vk.perWeek} постов в неделю против ${own.freq} в досье — проверь, хватает ли темпа.`);
      if (r.vk.count && r.vk.ctaShare < 25) out.push(`У «${label}» мало постов с призывом (${r.vk.ctaShare}%) — это можно забрать: добавляй CTA в каждый пост.`);
      if (r.vk.topWords.length) out.push(`Темы «${label}»: ${r.vk.topWords.slice(0, 3).join(", ")} — сверь с рубриками в досье.`);
    }
    if (r.site && r.site.title) {
      if (r.site.hasPrices && !own.site?.hasPrices) out.push(`На сайте «${label}» показаны цены (${r.site.priceSamples[0] ?? "есть"}), у вас — нет: цена снимает половину вопросов до звонка.`);
      if (r.site.ctaCount >= 3) out.push(`У «${label}» ${r.site.ctaCount} призывов на странице — усили CTA у себя.`);
      if (!r.site.description) out.push(`У «${label}» пустой description — это ваш шанс выиграть в выдаче.`);
    }
    if (r.kind === "none") out.push(`«${label}»: данные не получены (закрытая группа или сайт не ответил) — проверь ссылку в досье.`);
  }
  return out.slice(0, 6);
}

export async function runCompare(ctx: ThreadContext, _arg = ""): Promise<CommandResult> {
  const dossier = resolveActiveClient(ctx);
  if (!dossier) return { text: "⚠️ Сначала выбери клиента: /client или пульт → «Клиенты».", failed: true };
  const refs = parseCompetitors(dossier.competitors);
  if (!refs.length) return { text: "⚠️ В досье нет конкурентов. Пульт → «Клиенты» → досье → «Найти конкурентов» → добавь 2–3 и сохрани.", failed: true };

  const ownSite = dossier.site ? siteFacts(await fetchHtml(dossier.site)) : null;
  const ownFreq = parseFrequency(dossier.smm_frequency);
  const rows: CompareRow[] = [];
  for (const ref of refs.slice(0, 3)) {
    const target = parseVkTarget(ref.url);
    if (target) {
      const posts = await fetchVkWall(target);
      rows.push({ ref, kind: posts.length ? "vk" : "none", vk: vkStats(posts) });
    } else {
      const facts = siteFacts(await fetchHtml(ref.url));
      rows.push({ ref, kind: facts.title ? "site" : "none", site: facts });
    }
  }

  const lines = [`**Сравнение с конкурентами: ${dossier.name}**`];
  for (const r of rows) {
    if (r.vk?.count) lines.push(`**${r.ref.name}** — ВК: ${r.vk.count} постов, ${r.vk.perWeek}/нед, лайков ~${r.vk.avgLikes}, CTA в ${r.vk.ctaShare}% постов.`);
    else if (r.site?.title) lines.push(`**${r.ref.name}** — сайт: «${r.site.title.slice(0, 60)}», H1: ${r.site.h1 ? "есть" : "нет"}, цены: ${r.site.hasPrices ? "есть" : "нет"}, CTA: ${r.site.ctaCount}.`);
    else lines.push(`**${r.ref.name}** — данных не получил (закрытая группа/сайт молчит).`);
  }
  const takeaways = buildTakeaways({ freq: ownFreq, site: ownSite }, rows);
  if (takeaways.length) {
    lines.push("", "**Что забрать:**");
    for (const t of takeaways.slice(0, 4)) lines.push("• " + t);
  }
  lines.push("", "Полная таблица — в файле ниже.");

  const sections = rows.map((r) => {
    const body: string[] = [];
    if (r.vk?.count) {
      body.push(`- Постов: ${r.vk.count} за ${r.vk.days || "?"} дн. · ${r.vk.perWeek} в неделю`);
      body.push(`- Вовлечение: ~${r.vk.avgLikes} лайков${r.vk.avgViews ? `, ~${r.vk.avgViews} просмотров` : ""}`);
      body.push(`- Средняя длина поста: ${r.vk.avgLen} знаков · CTA в ${r.vk.ctaShare}%`);
      if (r.vk.topWords.length) body.push(`- Частые слова: ${r.vk.topWords.join(", ")}`);
    } else if (r.site?.title) {
      body.push(`- Title: ${r.site.title}`);
      if (r.site.description) body.push(`- Description: ${r.site.description}`);
      body.push(`- H1: ${r.site.h1 || "нет"} · H2: ${r.site.h2Count}`);
      body.push(`- Цены: ${r.site.hasPrices ? r.site.priceSamples.join(", ") : "не найдены"} · CTA на странице: ${r.site.ctaCount}`);
    } else {
      body.push("- Данные не получены: проверь ссылку в досье.");
    }
    return { label: `Конкурент: ${r.ref.name}`, markdown: body.join("\n") };
  });
  sections.push({ label: "Опорная база (вы)", markdown: [`- Частота постов в досье: ${ownFreq ?? "не указана"}`, `- Сайт: ${dossier.site || "не указан"}${ownSite?.title ? ` — «${ownSite.title.slice(0, 60)}», цены: ${ownSite.hasPrices ? "есть" : "нет"}` : ""}`].join("\n") });
  if (takeaways.length) sections.push({ label: "Что забрать", markdown: takeaways.map((t) => "- " + t).join("\n") });

  // Графики — только по тем конкурентам, у кого реально получена стена ВК.
  const vkRows = rows.filter((r) => r.vk?.count);
  const chartSpecs: ChartSpec[] = vkRows.length >= 2 ? [
    { kind: "compare", title: "Частота публикаций", metric: "постов в неделю", items: vkRows.map((r) => ({ label: r.ref.name, value: r.vk!.perWeek })) },
    { kind: "compare", title: "Посты с призывом", metric: "CTA в постах", unit: "%", items: vkRows.map((r) => ({ label: r.ref.name, value: r.vk!.ctaShare })) },
  ] : [];
  const manualChecks = [
    "Проверьте ссылки и названия конкурентов в досье.",
    "Сверьте частоту постов, цены и CTA с актуальными данными площадок.",
    "Убедитесь, что рекомендации подходят бизнесу и ресурсам клиента.",
  ];
  const report = buildReport({
    title: `Сравнение с конкурентами: ${dossier.name}`,
    subtitle: "SMM и аналитика · Neuro_M_A — факты собраны сейчас, выводы проверьте перед отправкой клиенту",
    sections,
    charts: chartSpecs,
    manualChecks,
  });
  const widgetData: WidgetData = {
    title: `Конкуренты: ${dossier.name}`.slice(0, 80),
    subtitle: "Сравнение · Neuro_M_A",
    sections: [
      { label: "Сводка", text: lines.slice(1, 6).join("\n").slice(0, 1200) },
      { label: "Что забрать", text: takeaways.join("\n").slice(0, 900) },
    ],
    kind: "competitor-compare",
  };
  return { text: lines.join("\n"), attachments: [{ filename: `competitors-${Date.now()}.html`, html: report }], report: widgetData, manualChecks };
}
