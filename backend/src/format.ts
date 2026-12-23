// Форматирование вывода: Markdown от LLM → безопасный HTML для Telegram
import { REPORT_CSS, REPORT_JS, reportBars, reportChain, reportGlance } from "./report-shell.ts";
import { renderCharts, type ChartSpec } from "./charts.ts";
import { renderKeywordMapHtml, KEYWORD_MAP_CSS } from "./keyword-map.ts";
import { balanceTableRows } from "./cleanup.ts";
// и полноценный HTML-отчёт (карточки, таблицы, SVG-графики) одним файлом.
import { APP_VERSION, BUILD_COMMIT } from "./version.ts";
import type { SmmPublication, SmmSource } from "./report-document.ts";
import { platformSlug, renderContentPlanHtml, renderContentPlanTelegram, replaceContentPlanTableWithSummary } from "./content-plan.ts";

const escHtml = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function inlineTelegram(raw: string): string {
  const saved: string[] = [];
  const save = (html: string): string => `\u0000${saved.push(html) - 1}\u0000`;
  let t = raw.replace(/`([^`\n]+)`/g, (_m, code: string) => save(`<code>${escHtml(code)}</code>`));
  t = t.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_m, label: string, url: string) =>
    save(`<a href="${escHtml(url)}">${escHtml(label.replace(/\*\*/g, ""))}</a>`));
  t = escHtml(t)
    .replace(/\[подтвердить([^\]]*)\]/gi, "⚠ подтвердить$1")
    .replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>")
    .replace(/__([^_\n]+)__/g, "<b>$1</b>")
    .replace(/~~([^~\n]+)~~/g, "<s>$1</s>")
    .replace(/\|\|([^|\n]+)\|\|/g, '<span class="tg-spoiler">$1</span>')
    .replace(/(^|[^*\w])\*([^*\n]+)\*(?!\*)/g, "$1<i>$2</i>")
    .replace(/(^|[^_\w])_([^_\n]+)_(?![\w])/g, "$1<i>$2</i>");
  return t.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => saved[Number(i)] ?? "");
}

const tableCells = (line: string): string[] => line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
const isTableRow = (line: string): boolean => /^\s*\|.+\|\s*$/.test(line);
const isTableSep = (line: string): boolean => /^\s*\|[\s:|-]+\|\s*$/.test(line);

/**
 * Markdown от LLM → только официальные Telegram HTML-entities (parse_mode: "HTML"):
 * b/i/u/s/code/pre/a/blockquote/tg-spoiler. MarkdownV2 для сырого LLM-текста не используем:
 * там экранировать надо почти всю пунктуацию, одна ошибка — и Telegram отклоняет сообщение.
 * Таблицы в обычном сообщении Telegram не умеет (они есть в Rich-блоках), поэтому
 * таблица становится читаемыми строками, а не сырыми `|`.
 */
export function mdToTelegramHtml(md: string): string {
  const lines = md.replace(/\r\n?/g, "\n").split("\n");
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = line.match(/^\s*```([A-Za-z0-9_+-]*)\s*$/);
    if (fence) {
      const body: string[] = [];
      while (++i < lines.length && !/^\s*```\s*$/.test(lines[i])) body.push(lines[i]);
      const lang = fence[1] ? ` class="language-${fence[1]}"` : "";
      out.push(`<pre><code${lang}>${escHtml(body.join("\n"))}</code></pre>`);
      continue;
    }
    if (isTableRow(line)) {
      const rows: string[][] = [];
      while (i < lines.length && isTableRow(lines[i])) {
        if (!isTableSep(lines[i])) rows.push(tableCells(lines[i]));
        i++;
      }
      i--;
      const contentPlan = renderContentPlanTelegram(rows);
      if (contentPlan) {
        out.push(...contentPlan.split("\n").map((l) => (l.trim() ? inlineTelegram(l) : "")));
        continue;
      }
      rows.forEach((cells, r) => {
        const clean = cells.filter(Boolean);
        if (!clean.length) return;
        out.push(r === 0
          ? `<b>${clean.map(inlineTelegram).join(" · ")}</b>`
          : `• <b>${inlineTelegram(clean[0])}</b>${clean.length > 1 ? " — " + clean.slice(1).map(inlineTelegram).join(" — ") : ""}`);
      });
      continue;
    }
    if (/^\s*>\s?/.test(line)) {
      const quote: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) quote.push(lines[i++].replace(/^\s*>\s?/, ""));
      i--;
      const body = quote.map(inlineTelegram).join("\n");
      out.push(body.length > 280 || quote.length > 3 ? `<blockquote expandable>${body}</blockquote>` : `<blockquote>${body}</blockquote>`);
      continue;
    }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) continue;
    const heading = line.match(/^#{1,6}\s+(.*)$/);
    if (heading) { out.push(`<b>${inlineTelegram(heading[1].trim())}</b>`); continue; }
    const task = line.match(/^\s*[-*]\s+\[( |x|X)\]\s+(.*)$/);
    if (task) { out.push(`${task[1].toLowerCase() === "x" ? "☑" : "☐"} ${inlineTelegram(task[2])}`); continue; }
    const bullet = line.match(/^\s*[-*+]\s+(.*)$/);
    if (bullet) { out.push(`• ${inlineTelegram(bullet[1])}`); continue; }
    const numbered = line.match(/^\s*(\d+)[.)]\s+(.*)$/);
    if (numbered) { out.push(`${numbered[1]}. ${inlineTelegram(numbered[2])}`); continue; }
    out.push(line.trim() ? inlineTelegram(line.trim()) : "");
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Чистый текст для fallback-отправки: без сырого Markdown, если Telegram отклонил HTML. */
export function mdToPlainText(md: string): string {
  return replaceContentPlanTableWithSummary(md)
    .replace(/```[A-Za-z0-9_+-]*\n?/g, "")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, "$1 ($2)")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/~~([^~]+)~~/g, "$1")
    .replace(/(^|[^\w])_([^_\n]+)_(?![\w])/g, "$1$2")
    .replace(/`([^`]+)`/g, "$1")
    .split("\n")
    .filter((line) => !isTableSep(line))
    .map((line) => isTableRow(line) ? "• " + tableCells(line).filter(Boolean).join(" — ") : line)
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Режет Markdown по блокам, не разрывая code-fence, таблицы и цитаты посередине. */
export function splitMarkdownForTelegram(md: string, max = 3200): string[] {
  const text = md.trim();
  if (text.length <= max) return text ? [text] : [];
  const lines = text.split("\n");
  const blocks: string[] = [];
  for (let i = 0; i < lines.length;) {
    if (!lines[i].trim()) { i++; continue; }
    const start = i;
    if (/^\s*```/.test(lines[i])) {
      i++;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) i++;
      i = Math.min(lines.length, i + 1);
    } else if (isTableRow(lines[i]) || /^\s*>/.test(lines[i]) || /^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) {
      const kind = isTableRow(lines[i]) ? isTableRow : /^\s*>/.test(lines[i]) ? (l: string) => /^\s*>/.test(l) : (l: string) => /^\s*([-*+]|\d+[.)])\s+/.test(l);
      while (i < lines.length && kind(lines[i])) i++;
    } else {
      while (i < lines.length && lines[i].trim() && !/^#{1,6}\s+/.test(lines[i])) i++;
      if (i === start) i++;
    }
    blocks.push(lines.slice(start, i).join("\n"));
  }
  const chunks: string[] = [];
  let cur = "";
  const pushLong = (block: string): void => {
    let rest = block;
    while (rest.length > max) {
      let cut = rest.lastIndexOf("\n", max);
      if (cut < max * 0.5) cut = rest.lastIndexOf(". ", max);
      if (cut < max * 0.5) cut = rest.lastIndexOf(" ", max);
      if (cut <= 0) cut = max;
      chunks.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut).trim();
    }
    if (rest) chunks.push(rest);
  };
  for (const block of blocks) {
    if (block.length > max) {
      if (cur) { chunks.push(cur); cur = ""; }
      pushLong(block);
    } else if (!cur) cur = block;
    else if (cur.length + 2 + block.length <= max) cur += "\n\n" + block;
    else { chunks.push(cur); cur = block; }
  }
  if (cur) chunks.push(cur);
  return chunks.filter(Boolean);
}

/** Markdown → полный HTML (для отчётов): заголовки, списки, настоящие таблицы. */
export function mdToHtml(md: string, posts?: Map<number, string>): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const inline = (s: string): string => {
    const saved: string[] = [];
    const save = (html: string): string => `\u0000${saved.push(html) - 1}\u0000`;
    let t = s.replace(/`([^`]+)`/g, (_m, code: string) => save(`<code>${esc(code)}</code>`));
    t = t.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_m, label: string, url: string) => save(`<a href="${escHtml(url)}" target="_blank" rel="noreferrer">${esc(label.replace(/\*\*/g, ""))}</a>`));
    t = esc(t)
      .replace(/\[подтвердить([^\]]*)\]/gi, '<span class="confirm">⚠ подтвердить$1</span>')
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/__([^_]+)__/g, "<strong>$1</strong>")
      .replace(/~~([^~]+)~~/g, "<s>$1</s>")
      .replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, "$1<em>$2</em>");
    return t.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => saved[Number(i)] ?? "");
  };

  const lines = balanceTableRows(md).split("\n");
  const out: string[] = [];
  let inList = false;
  let tableBuf: string[][] = [];

  const flushList = () => { if (inList) { out.push("</ul>"); inList = false; } };
  const flushTable = () => {
    if (tableBuf.length === 0) return;
    const contentPlan = renderContentPlanHtml(tableBuf, posts);
    if (contentPlan) { out.push(contentPlan); tableBuf = []; return; }
    const keywordMap = renderKeywordMapHtml(tableBuf);
    if (keywordMap) { out.push(keywordMap); tableBuf = []; return; }
    const [head, ...rows] = tableBuf;
    out.push("<table><thead><tr>" + head.map((c) => `<th>${inline(c)}</th>`).join("") + "</tr></thead><tbody>");
    for (const r of rows) out.push("<tr>" + r.map((c) => `<td>${inline(c)}</td>`).join("") + "</tr>");
    out.push("</tbody></table>");
    tableBuf = [];
  };

  for (const raw of lines) {
    const line = raw.trimEnd();
    const rowMatch = line.match(/^\s*\|(.+)\|\s*$/);
    if (rowMatch && !/^\s*\|[\s:|-]+\|\s*$/.test(line)) {
      flushList();
      tableBuf.push(rowMatch[1].split("|").map((c) => c.trim()));
      continue;
    }
    if (/^\s*\|[\s:|-]+\|\s*$/.test(line)) continue;
    flushTable();

    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { flushList(); out.push("<hr>"); continue; }
    const quote = line.match(/^\s*>\s?(.*)$/);
    if (quote) { flushList(); out.push(`<blockquote>${inline(quote[1])}</blockquote>`); continue; }
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) {
      flushList();
      const lvl = Math.min(h[1].length, 4);
      out.push(`<h${lvl}>${inline(h[2])}</h${lvl}>`);
      continue;
    }
    const numbered = line.match(/^\s*(\d+)[.)]\s+(.*)$/);
    const li = numbered ?? line.match(/^\s*[-*+]\s+(.*)$/);
    if (li) {
      if (!inList) { out.push("<ul>"); inList = true; }
      const body = numbered ? `${numbered[1]}. ${numbered[2]}` : li[1];
      const task = body.match(/^\[( |x|X)\]\s+(.*)$/);
      out.push(task ? `<li class="task">${task[1].toLowerCase() === "x" ? "☑" : "☐"} ${inline(task[2])}</li>` : `<li>${inline(body)}</li>`);
      continue;
    }
    flushList();
    if (line.trim()) out.push(`<p>${inline(line)}</p>`);
  }
  flushList();
  flushTable();
  return out.join("\n");
}


export type ReportSection = { label: string } & (
  | { markdown: string; posts?: Map<number, string> }
  | { text: string }
  | { checks: readonly string[] }
  | { calendar: readonly SmmPublication[] }
  | { publications: readonly SmmPublication[] }
  | { sources: readonly SmmSource[] }
);

function sectionBody(section: ReportSection): string {
  if ("markdown" in section) return mdToHtml(section.markdown, section.posts);
  if ("text" in section) return `<p class="verbatim">${escHtml(section.text)}</p>`;
  if ("checks" in section) return `<ul class="report-checks">${section.checks.map(check => `<li>${escHtml(check)}</li>`).join("")}</ul>`;
  if ("sources" in section) {
    if (!section.sources.length) return "<p>Источники не указаны.</p>";
    const kinds = { dossier: "Досье клиента", page: "Страница сайта", search: "Поисковый фрагмент", vk: "Публикации ВКонтакте" };
    const sources = section.sources.map(source => {
      let link = "";
      if (source.url) {
        try {
          const url = new URL(source.url);
          if (["https:", "http:"].includes(url.protocol) && !url.username && !url.password) {
            link = ` · <a href="${escHtml(url.href)}" rel="noreferrer">${escHtml(source.url)}</a>`;
          }
        } catch { /* Адрес остаётся текстом, а не активной ссылкой. */ }
        if (!link) link = ` · Адрес без ссылки: ${escHtml(source.url)}`;
      }
      return `<li><strong>${kinds[source.kind]}</strong> · ${escHtml(source.label)}${link}</li>`;
    });
    return `<p>Материалы использованы для задания в целом. Они не подтверждают автоматически факты отдельных постов.</p><ul>${sources.join("")}</ul>`;
  }
  if ("calendar" in section) {
    return `<table><thead><tr><th>Когда</th><th>Площадка</th><th>Публикация</th><th>Проверка</th></tr></thead><tbody>${section.calendar.map(post =>
      `<tr><td>${escHtml([post.week, post.day].filter(Boolean).join(" · ") || "Не указано")}</td><td>${escHtml(post.platform || "Не указана")}</td><td><a href="#post-${post.id}">№${post.id} · ${escHtml(post.topic)}</a></td><td>${post.review.length ? "Нужно уточнить" : "Без пометок"}</td></tr>`).join("")}</tbody></table>`;
  }
  return `<div class="smm-posts">${section.publications.map(post => {
    const number = post.id;
    const review = post.review.length
      ? `<div class="post-warning"><strong>Нужно уточнить перед публикацией</strong><ul>${post.review.map(question => `<li>${escHtml(question)}</li>`).join("")}</ul></div>`
      : '<p class="post-meta">Без пометок. Факты нужно сверить перед публикацией.</p>';
    return `<article class="post-card" id="post-${number}" data-platform="${platformSlug(post.platform)}">`
      + `<div class="post-top"><span class="post-day">№${number} · ${escHtml([post.week, post.day].filter(Boolean).join(" · ") || "Дата не указана")}</span><span class="platform-badge">${escHtml(post.platform || "Площадка не указана")}</span></div>`
      + `<h3 class="post-topic">${escHtml(post.topic)}</h3>`
      + `<p class="post-rubric">Рубрика: ${escHtml(post.rubric || "Не указана")} · Формат: ${escHtml(post.format || "Не указан")}</p>`
      + `<p class="post-cta"><b>Призыв к действию (CTA):</b> ${escHtml(post.cta || "Не указан")}</p>${review}`
      + `<h4>Текст публикации</h4>`
      + `<button class="copy-btn" type="button" data-copy="body-${number}">${post.review.length ? "Скопировать черновик" : "Скопировать текст"}</button>`
      + `<div class="post-body verbatim" id="body-${number}">${escHtml(post.body)}</div>`
      + `</article>`;
  }).join("")}</div>`;
}

const SELF_INTRO = /^(?:Я\s*[—–-]\s*)?(?:DeepSeek|GPT(?:-\d[\w.]*)?|Claude|Gemini|Kimi|GLM|Qwen|Llama|Grok|MiniMax)(?:[\s\w.()\-·]{0,60})?[.:\n]\s*/i;
const AI_INTRO = /^(?:Как\s+(?:ИИ|AI)|Я\s*[—–-]\s*(?:ИИ|AI))[^.:\n]{0,80}[.:\n]\s*/i;

/**
 * Модели иногда начинают ответ самопрезентацией («Я — DeepSeek V4.1 Flash…»).
 * В отчётах и резюме это мусор: убираем только первую фразу, остальной текст не трогаем.
 */
export function stripSelfIntro(text: string): string {
  const t = text.trimStart();
  const m = SELF_INTRO.exec(t) ?? AI_INTRO.exec(t);
  if (!m) return text;
  const rest = t.slice(m[0].length).trimStart();
  return rest.split(/\s+/).filter(Boolean).length >= 3 ? rest : text;
}

const RU_DATE = (d = new Date()): string =>
  d.toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" });

/** Обязательный чек-лист ручной проверки, если инструмент не передал свой. */
export const DEFAULT_MANUAL_CHECKS = [
  "Сверьте факты, цены, сроки и контакты с досье и материалами клиента.",
  "Проверьте имена, ссылки и цитаты перед отправкой.",
  "Уберите или подтвердите спорные утверждения и обещания.",
] as const;

/** Чистит пункты чек-листа и подставляет базовый набор, чтобы отчёт никогда не остался без проверки. */
export function normalizeManualChecks(checks?: readonly string[]): string[] {
  const cleaned = (checks ?? [])
    .map((c) => c.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").replace(/\s+/g, " ").trim())
    .filter(Boolean);
  return [...new Set(cleaned.length ? cleaned : DEFAULT_MANUAL_CHECKS)];
}

/** Markdown-список для секции «Что проверить вручную» в HTML-отчёте. */
export function manualChecksMarkdown(checks?: readonly string[]): string {
  return normalizeManualChecks(checks).map((c) => `- ${c}`).join("\n");
}

/** Подпись к файлу отчёта в Telegram: чек-лист идёт вместе с документом. */
export function attachmentCaption(checks?: readonly string[]): string {
  const points = normalizeManualChecks(checks).slice(0, 4).map((c) => {
    const clipped = c.length > 150 ? `${c.slice(0, 147)}…` : c;
    return `• ${clipped}`;
  });
  const full = `📊 Полный визуальный отчёт — открой в браузере\n\nЧто проверить вручную:\n${points.join("\n")}`;
  return full.length > 1000 ? `${full.slice(0, 999).trimEnd()}…` : full;
}

/**
 * Однофайльный HTML-отчёт: обложка с реальными цифрами, цепочка шагов, sticky-навигация,
 * редакционные карточки, анимированные бары, чек-листы с прогрессом и печать в PDF.
 * Внешних ресурсов нет: системные шрифты, CSS-графики, ~4 КБ скриптов.
 * В конце всегда есть секция «Что проверить вручную»: переданные пункты или базовый набор.
 */
export function buildReport(opts: {
  title: string;
  subtitle?: string;
  plan?: string[];
  sections: ReportSection[];
  glance?: { value: number; label: string }[];
  stats?: { label: string; value: number }[];
  /** Проверенные графики: см. charts.ts (share/series/compare/gauge). */
  charts?: ChartSpec[];
  footer?: string;
  /** Конкретные пункты ручной проверки для этого прогона. */
  manualChecks?: readonly string[];
}): string {
  const steps = opts.plan ?? [];
  const sections = opts.sections.some((s) => /что проверить вручную/i.test(s.label))
    ? opts.sections
    : [...opts.sections, { label: "Что проверить вручную", checks: normalizeManualChecks(opts.manualChecks) }];
  const sectionsHtml = sections
    .map((s, i) => `<section class="card sect" id="sec-${i}"><header class="sect__head"><span class="sect__no">${String(i + 1).padStart(2, "0")}</span><h2>${escHtml(s.label)}</h2></header><div class="body">${sectionBody(s)}</div></section>`)
    .join("\n");
  const statsTotal = opts.stats?.reduce((sum, s) => sum + Math.max(0, s.value), 0) ?? 0;
  const statsHtml = opts.stats?.length && statsTotal > 0
    ? `<section class="card" id="stats"><header class="sect__head"><span class="sect__no">Σ</span><h2>Распределение</h2></header>${reportBars(opts.stats)}</section>`
    : "";
  const chartsHtml = renderCharts(opts.charts);
  const glance = reportGlance(opts.glance ?? [
    { value: sections.length, label: sections.length === 1 ? "раздел" : "разделов" },
    { value: (sectionsHtml.match(/class="post-card"/g) ?? []).length, label: "публикаций в плане" },
    { value: statsTotal, label: "ключевых запросов" },
    { value: steps.length, label: "шагов цепочки" },
  ]);
  const tocHtml = sections.length > 1 || statsTotal > 0 || chartsHtml
    ? `<nav class="toc">${chartsHtml ? '<a href="#charts">Графики</a>' : ""}${statsTotal > 0 ? '<a href="#stats">Распределение</a>' : ""}${sections.map((s, i) => `<a href="#sec-${i}">${escHtml(s.label)}</a>`).join("")}</nav>`
    : "";
  const footer = escHtml(opts.footer ?? `Neuro_M_A · v${APP_VERSION} (${BUILD_COMMIT}) · сгенерировано автоматически · проверьте перед отправкой клиенту`);
  return `<!doctype html>
<html lang="ru"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escHtml(opts.title)}</title>
<style>${KEYWORD_MAP_CSS}${REPORT_CSS}</style></head><body>
<div class="read-progress" id="read-progress"></div>
<div class="topbar"><div class="topbar__inner"><div class="brand"><span class="brand__mark"></span><span class="brand__text">Neuro M_A<span class="brand__dim">/ отчёт</span></span></div><div class="tools"><button class="btn" id="view-btn" type="button">Простой</button><button class="btn" id="theme-btn" type="button">Моно</button><button class="btn btn--primary" id="print-btn" type="button">PDF</button></div></div></div>
<main class="wrap">
<header class="hero">
<span class="eyebrow">Отчёт команды · ${RU_DATE()}</span>
<h1>${escHtml(opts.title)}</h1>
${opts.subtitle ? `<p class="lead">${escHtml(opts.subtitle)}</p>` : ""}
<p class="meta">${sections.length} разделов · v${escHtml(APP_VERSION)} · ${escHtml(BUILD_COMMIT)}</p>
${reportChain(steps)}
${glance}
</header>
${tocHtml}
${chartsHtml}
${statsHtml}
${sectionsHtml}
<footer>${footer}</footer>
</main>
<script>${REPORT_JS}</script>
</body></html>`;
}

//** Вытащить из markdown-таблицы колонку интентов и свести к каноничным корзинам. */
export function intentStatsFromTable(md: string): { label: string; value: number }[] {
  const rows = md.split("\n").flatMap((l) => {
    const inner = l.match(/^\s*\|(.+)\|\s*$/)?.[1];
    if (!inner || /^[\s:|-]+$/.test(inner)) return [];
    return [inner.split("|").map((c) => c.trim())];
  });
  const norm = (s: string): string => {
    const t = s.toLowerCase();
    if (/информаци|стать|гайд|как |что |почему|faq|совет|обзор/.test(t)) return "Информационный";
    if (/навигаци|бренд|адрес|официал|сайт|отзыв|компани/.test(t)) return "Навигационный";
    if (/транзакц|коммерческ|купить|заказ|цена|стоим|услуг|запис|подбор|сценар|страниц/.test(t)) return "Коммерческий";
    return "Прочие";
  };
  const counts = new Map<string, number>();
  for (const cells of rows) {
    if (cells.length < 3) continue;
    const label = norm(cells[2]);
    if (/интент/i.test(cells[2])) continue;
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return [...counts.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
}
