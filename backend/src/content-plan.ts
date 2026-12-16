// Контент-план — отдельный тип результата, а не универсальная markdown-таблица.
import { balanceTableRows } from "./cleanup.ts";
// Одна модель даёт три представления: сводку в Telegram, календарь в HTML и plain-text fallback.

export interface ContentPlanItem {
  date: string;
  platform: string;
  rubric: string;
  topic: string;
  format: string;
  cta: string;
  needsConfirmation: boolean;
  confirmNote?: string;
}

const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const cleanCell = (s: string): string => s
  .replace(/\[([^\]]+)\]\((?:https?:\/\/[^\s)]+)\)/g, "$1")
  .replace(/\*\*([^*]+)\*\*/g, "$1")
  .replace(/`([^`]+)`/g, "$1")
  .replace(/\s+/g, " ")
  .trim();

/** Таблица контент-плана → структурированные публикации. Чужие таблицы не трогаем. */
export function parseContentPlanTable(rows: string[][]): ContentPlanItem[] | null {
  if (rows.length < 2) return null;
  const head = rows[0].map((c) => cleanCell(c).toLowerCase());
  const col = (re: RegExp): number => head.findIndex((h) => re.test(h));
  const date = col(/дата|день/);
  const platform = col(/площад|канал/);
  const rubric = col(/рубри/);
  const topic = col(/тема|заголов/);
  const format = col(/формат/);
  const cta = col(/cta|призыв|действие/);
  if (date < 0 || platform < 0 || topic < 0) return null;
  const items = rows.slice(1).filter((r) => r.some((c) => cleanCell(c))).map((r) => {
    const get = (i: number): string => (i >= 0 ? cleanCell(r[i] ?? "") : "");
    const joined = r.join(" ");
    const note = joined.match(/\[подтвердить(?::|\s)?([^\]]*)\]/i)?.[1]?.trim();
    const rawDate = get(date);
    const normalizedDate = rawDate
      .replace(/^нед\.?\s*(\d+)\s*[,—-]\s*/i, "Неделя $1, ")
      .replace(/^(\d+)\s*[,—-]\s*(пн|вт|ср|чт|пт|сб|вс|понедельник|вторник|среда|четверг|пятница|суббота|воскресенье)/i, "Неделя $1, $2");
    return {
      date: normalizedDate,
      platform: get(platform),
      rubric: get(rubric),
      topic: get(topic).replace(/\s*\[подтвердить[^\]]*\]/gi, "").trim(),
      format: get(format),
      cta: get(cta),
      needsConfirmation: /подтвердить/i.test(joined),
      confirmNote: note || undefined,
    };
  }).filter((i) => i.topic);
  return items.length ? items : null;
}

function weekAndDay(date: string): { week: string; day: string } {
  const m = date.match(/недел[яю]\s*(\d+)\s*[,—-]?\s*(.*)$/i);
  if (m) return { week: `Неделя ${m[1]}`, day: m[2].trim() || date };
  return { week: "План", day: date };
}

function groupByWeek(items: ContentPlanItem[]): Array<{ week: string; items: ContentPlanItem[] }> {
  const groups = new Map<string, ContentPlanItem[]>();
  for (const item of items) {
    const { week } = weekAndDay(item.date);
    groups.set(week, [...(groups.get(week) ?? []), item]);
  }
  return [...groups.entries()].map(([week, groupItems]) => ({ week, items: groupItems }));
}

/** В чате CTA — действие, а не повтор телефона/адреса в каждой строке. Полный CTA остаётся в HTML. */
function ctaShort(cta: string): string {
  const s = cta
    .replace(/\+?\d[\d\s()-]{9,}\d/g, "")
    .replace(/(?:https?:\/\/)?(?:www\.)?[\w.-]+\.[a-z]{2,}(?:\/\S*)?/gi, "")
    // После вырезания телефона/ссылки остаётся «Позвоните: , выезд…» — склеиваем в читаемое «Позвоните — выезд…».
    .replace(/\s*:\s*,\s*/g, " — ")
    .replace(/\s*,\s*(?=[,;.])/g, "")
    .replace(/\s*[:—-]\s*$/, "")
    .replace(/\s*,\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();
  return s.length > 72 ? `${s.slice(0, 71).trimEnd()}…` : s;
}

export function formatContentPlanItems(items: ContentPlanItem[], heading: boolean): string {
  const lines: string[] = [];
  const weeks = groupByWeek(items);
  if (heading) {
    const platforms = new Map<string, number>();
    for (const i of items) platforms.set(i.platform, (platforms.get(i.platform) ?? 0) + 1);
    const title = weeks.length > 1 ? `Контент-план на ${weeks.length} недели` : "Контент-план";
    lines.push(`📱 **${title}**`);
    lines.push(`${items.length} публикаций · ${[...platforms.entries()].map(([p, n]) => `${p} — ${n}`).join(" · ")}. Готовые посты — в файле.`);
    lines.push("");
  }
  for (const group of weeks) {
    if (group.week !== "План") lines.push(`**${group.week}**`);
    for (const item of group.items) {
      const { day } = weekAndDay(item.date);
      lines.push(`**${day} · ${item.platform}${item.rubric ? ` · ${item.rubric}` : ""}**`);
      lines.push(item.topic);
      const meta = [item.format, item.cta ? `CTA: ${ctaShort(item.cta)}` : ""].filter(Boolean).join(" · ");
      if (meta) lines.push(`_${meta}_`);
      lines.push("");
    }
  }
  const confirm = items.filter((i) => i.needsConfirmation);
  if (confirm.length) {
    lines.push(`⚠ Перед публикацией подтвердить: ${confirm.map((i) => `${i.confirmNote || "факт в теме"} (${i.date})`).join("; ")}.`);
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

function tableRowsFromMarkdown(md: string): string[][] {
  const rows: string[][] = [];
  for (const line of balanceTableRows(md).split("\n")) {
    const inner = line.match(/^\s*\|(.+)\|\s*$/)?.[1];
    if (!inner || /^[\s:|-]+$/.test(inner)) continue;
    rows.push(inner.split("|").map((c) => c.trim()));
  }
  return rows;
}

/** Короткая редакционная сводка для чата вместо сплющенной таблицы. */
export function summarizeContentPlanMarkdown(md: string): string | null {
  const items = parseContentPlanTable(tableRowsFromMarkdown(md));
  return items ? formatContentPlanItems(items, true) : null;
}

export function renderContentPlanTelegram(rows: string[][]): string | null {
  const items = parseContentPlanTable(rows);
  return items ? formatContentPlanItems(items, false) : null;
}

/** Plain-text fallback: таблица плана заменяется той же сводкой, а не строкой через тире. */
export function replaceContentPlanTableWithSummary(md: string): string {
  const lines = md.split("\n");
  const out: string[] = [];
  for (let i = 0; i < lines.length;) {
    if (/^\s*\|.+\|\s*$/.test(lines[i])) {
      const block: string[] = [];
      while (i < lines.length && /^\s*\|.+\|\s*$/.test(lines[i])) block.push(lines[i++]);
      const summary = renderContentPlanTelegram(tableRowsFromMarkdown(block.join("\n")));
      out.push(summary ?? block.join("\n"));
      continue;
    }
    out.push(lines[i++]);
  }
  return out.join("\n");
}
/** Публикации плана из markdown: нужны, чтобы привязать к ним готовые посты. */
export function contentPlanItemsFromMarkdown(md: string): ContentPlanItem[] {
  return parseContentPlanTable(tableRowsFromMarkdown(md)) ?? [];
}

function platformSlug(platform: string): string {
  if (/telegram|телеграм/i.test(platform)) return "telegram";
  if (/вконтакте|vk/i.test(platform)) return "vk";
  return "other";
}

/**
 * HTML-календарь для копипаста: каждая карточка несёт готовый текст поста,
 * кнопку копирования и метаданные площадки. Ключ поста — номер публикации в плане.
 */
export function renderContentPlanHtml(rows: string[][], bodies?: Map<number, string>): string | null {
  const items = parseContentPlanTable(rows);
  if (!items) return null;
  let n = 0;
  const weeks = groupByWeek(items).map((group) => {
    const cards = group.items.map((item) => {
      const { day } = weekAndDay(item.date);
      const index = ++n;
      const body = bodies?.get(index);
      const warning = item.needsConfirmation
        ? `<p class="post-warning">⚠ Подтвердить: ${esc(item.confirmNote || "факт перед публикацией")}</p>`
        : "";
      const bodyHtml = body
        ? `<div class="post-body" id="post-${index}">${postBodyHtml(body)}</div>`
          + `<textarea class="copy-source" id="copy-${index}" hidden readonly>${esc(body)}</textarea>`
          + `<button class="copy-btn" type="button" data-copy="copy-${index}">Скопировать текст</button>`
        : `<p class="post-missing">Текст поста не сгенерирован — повторите /smm.</p>`;
      return `<article class="post-card" data-platform="${platformSlug(item.platform)}">`
        + `<div class="post-top"><span class="post-day">${esc(day)}</span><span class="platform-badge">${esc(item.platform)}</span></div>`
        + (item.rubric ? `<p class="post-rubric">${esc(item.rubric)}</p>` : "")
        + `<h4 class="post-topic">${esc(item.topic)}</h4>`
        + warning
        + bodyHtml
        + `<footer class="post-meta">${item.format ? `<span>${esc(item.format)}</span>` : ""}${item.cta ? `<span class="post-cta">CTA: ${esc(item.cta)}</span>` : ""}</footer>`
        + `</article>`;
    }).join("");
    return `<section class="content-week"><h3>${esc(group.week)} <span>${group.items.length} публ.</span></h3><div class="post-grid">${cards}</div></section>`;
  }).join("");
  return `<div class="content-calendar">${weeks}</div>`;
}

/** Текст поста → абзацы. Разметку не рендерим: пост копируют как есть, в нём не должно быть звёздочек. */
function postBodyHtml(body: string): string {
  return body
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`)
    .join("");
}
