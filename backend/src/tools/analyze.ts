// SEO-аналитик (/analyze) — разбор страницы конкурента без платных API.
// MVP: парсим мета-теги сами, вывод синтезирует LLM (слот research).
import { chat } from "../llm.ts";
import { addMsg, type ThreadContext } from "../context.ts";
import { getClientContext } from "../clients.ts";
import { gatherWebContext } from "../research.ts";
import { loadSkill } from "../skills.ts";
import { factcheckPass } from "../factcheck.ts";
import { enforceMarkers } from "../repair.ts";
import { cleanDangling, markUnsourcedStats, markUnverifiedPlatforms, stripInventedUrls } from "../cleanup.ts";
import { splitAuditSections } from "../site-audit.ts";
import { buildReport } from "../format.ts";
import type { WidgetData } from "../widget.ts";
import type { CommandResult } from "../router.ts";

// Скилл читаем при КАЖДОМ вызове: правка skills/seo-audit.md применяется без рестарта (кэш в skills.ts — по mtime)
const seoSystem = (): string => loadSkill("seo-audit") || `Ты — SEO-аналитик. Краткий разбор: интент, плюсы, минусы, 3 действия.`;

interface PageMeta {
  title: string;
  description: string;
  keywords: string;
  h1s: string[];
  headings: { level: number; text: string }[];
  canonical: string;
  og: Record<string, string>;
  bodyText: string;
}

const decode = (s: string): string =>
  s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim();

/** Значение атрибута тега при любом порядке атрибутов и любом типе кавычек. */
function attr(tag: string, name: string): string {
  const m = tag.match(new RegExp(name + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s>]+))", "i"));
  return m ? decode(m[1] ?? m[2] ?? m[3] ?? "") : "";
}

export function extractMeta(html: string): PageMeta {
  const titleM = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleM ? decode(titleM[1].replace(/<[^>]+>/g, "")) : "";
  // meta: перебираем все теги и читаем атрибуты по именам — порядок в теге не важен
  let description = "";
  let keywords = "";
  const og: Record<string, string> = {};
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0];
    const content = attr(tag, "content");
    if (!content) continue;
    const name = attr(tag, "name").toLowerCase();
    const prop = attr(tag, "property").toLowerCase();
    if (name === "description" && !description) description = content;
    if (name === "keywords" && !keywords) keywords = content;
    if (prop.startsWith("og:")) og[prop.slice(3)] = content;
  }
  // canonical: тоже любой порядок атрибутов в <link>
  let canonical = "";
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    if (/canonical/i.test(attr(m[0], "rel"))) { canonical = attr(m[0], "href"); break; }
  }
  const strip = (s: string) => decode(s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " "));
  const h1s = [...html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/gi)].slice(0, 5).map((m) => strip(m[1])).filter(Boolean);
  const headings = [...html.matchAll(/<h([2-6])[^>]*>([\s\S]*?)<\/h\1>/gi)]
    .slice(0, 20)
    .map((m) => ({ level: Number(m[1]), text: strip(m[2]) }))
    .filter((h) => h.text);
  const clean = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return { title, description, keywords, h1s, headings, canonical, og: { title: og.title ?? "", description: og.description ?? "", image: og.image ?? "" }, bodyText: clean };
}

async function fetchPage(url: string): Promise<{ html: string; via: string }> {
  const errors: string[] = [];

  // попытка 1: прямой запрос с браузерными заголовками (2 раза — сети/защиты дёргаются)
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 12_000);
      try {
        const res = await fetch(url, {
          signal: ctrl.signal,
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
            Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "ru-RU,ru;q=0.9,en;q=0.8",
          },
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return { html: await res.text(), via: "direct" };
      } finally {
        clearTimeout(timer);
      }
    } catch (e) {
      errors.push(`direct#${attempt}: ${(e as Error).message}`);
      if (attempt < 2) await new Promise((r) => setTimeout(r, 1000));
    }
  }

  // Jina-fallback удалён: r.jina.ai стабильно отдаёт 451 из нашей сети (зафиксировано в FACT),
  // мёртвая попытка только добавляла 25 с к каждому упавшему разбору.
  throw new Error(`не удалось загрузить страницу (${errors.join("; ")}) — проверь, что адрес существует и доступен`);
}

export async function runAnalyze(ctx: ThreadContext, rawArg: string, opts: { skipPasses?: boolean } = {}): Promise<string | CommandResult> {
  // из аргумента (может быть цепочка с контекстом) берём первый http(s)-URL
  let url = (rawArg.match(/https?:\/\/[^\s,;"'<>\u0410-\u044F]+/i) ?? [""])[0].trim();
  if (!url) {
    // домен без протокола: чекгорит.рф / www.example.ru/path
    const bare = rawArg.match(/(?:www\.)?[a-zа-яё0-9][a-zа-яё0-9-]{1,}\.[a-zа-яё]{2,}(?:\.[a-zа-яё]{2,})?(?:\/[^\s,;"'<>]*)?/i)?.[0];
    if (bare) url = "https://" + bare;
  }
  if (!url) {
    return "Формат: /analyze <url>\nПример: /analyze https://example.com";
  }
  const { html } = await fetchPage(url);
  const meta = extractMeta(html);
  const web = await gatherWebContext([meta.title || url, `${meta.h1s[0] || meta.title || url} услуги цены конкуренты`, `${meta.title || url} отзывы`]);
  const facts = [
    `URL: ${url.trim()}`,
    `Title: ${meta.title || "—"}`,
    `Description: ${meta.description || "—"}`,
    `Keywords: ${meta.keywords || "—"}`,
    `H1: ${meta.h1s.join(" | ") || "—"}`,
    `Структура H2-H6: ${meta.headings.map((h) => `H${h.level}: ${h.text}`).join(" | ") || "—"}`,
    `Canonical: ${meta.canonical || "—"}`,
    `OG title: ${meta.og.title || "—"}`,
    `Текст страницы (фрагмент): ${meta.bodyText.slice(0, 2500)}`,
    web ? web : "Веб-поиск по конкурентам: ничего не найдено.",
    getClientContext(ctx),
  ].join("\n");

  let raw = await chat("research", seoSystem(), facts, { maxTokens: 2400, temperature: 0.3 });
  raw = await enforceMarkers("research", seoSystem(), raw, ["Интент", "Что работает", "Что теряет", "Приоритетные действия", "Было → стало", "Чек-лист внедрения"], `разбор страницы ${url}`, { maxTokens: 2400, temperature: 0.2 });
  // Q3: самостоятельный разбор сверяем с фактами страницы и досье; внутри /goal фактчек делает резюме менеджера.
  // 0.22: единый факт-гард как у /brief и /write — цифры вне страницы и досье помечаются кодом.
  const guarded = markUnsourcedStats(stripInventedUrls(cleanDangling(raw), facts), facts);
  const summary = markUnverifiedPlatforms(opts.skipPasses ? guarded : await factcheckPass(guarded, "SEO-разбор /analyze", facts), facts);
  const header = `🔍 Разбор: ${url.trim()}\n\n**Что видно:**\nTitle: ${meta.title || "—"}\nH1: ${meta.h1s.join(" | ") || "—"}\nDescription: ${meta.description || "—"}\n\n**Анализ:**`;
  addMsg(ctx, "bot", summary.slice(0, 500));
  const text = `${header}\n${summary}`;
  // Внутри цепочки /goal нужен только текст: HTML собирает менеджер.
  if (opts.skipPasses) return text;
  const visible = `Title: ${meta.title || "—"}\nH1: ${meta.h1s.join(" | ") || "—"}\nDescription: ${meta.description || "—"}`;
  // Блоки аудита — отдельными карточками: «Интент», «Что работает», «Что теряет», «Действия»,
  // плюс таблица «Было → стало» и чек-лист внедрения, если модель их дала.
  const auditBlocks = splitAuditSections(summary);
  const manualChecks = [
    "Проверьте Title, H1 и Description по живой странице.",
    "Сверьте приоритетные действия с услугами, регионом и досье клиента.",
    "Подтвердите или уберите оценки и цифры без источника.",
  ];
  const report = buildReport({
    title: `Разбор страницы: ${url.trim()}`,
    subtitle: "SEO-аналитик · Neuro_M_A — проверьте факты и приоритеты перед отправкой клиенту",
    sections: [
      { label: "Что видно на странице", markdown: visible },
      ...(auditBlocks.length >= 2 ? auditBlocks : [{ label: "Анализ и приоритеты", markdown: summary }]),
    ],
    manualChecks,
  });
  const widgetData: WidgetData = {
    title: `Разбор: ${url.trim().slice(0, 80)}`,
    subtitle: "SEO-аналитик · Neuro_M_A",
    sections: [
      { label: "Что видно", text: visible.slice(0, 600) },
      { label: "Анализ", text: summary.slice(0, 1600) },
    ],
  };
  return { text, attachments: [{ filename: `analyze-${Date.now()}.html`, html: report }], report: widgetData, manualChecks };
}
