// Контент-план — отдельный тип результата, а не универсальная markdown-таблица.
import { balanceTableRows } from "./cleanup.ts";
import type { ReportDocument, SmmSource } from "./report-document.ts";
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

const CONFIRMATION = /\[подтвердить(?=\s|:|\])\s*:?\s*([^\]\r\n]*)\]/gi;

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
    const get = (i: number): string => (i >= 0 ? cleanCell((r[i] ?? "").replace(CONFIRMATION, "")) : "");
    const confirmations = [...r.join(" ").matchAll(CONFIRMATION)];
    const note = confirmations.map((match) => match[1].trim()).filter(Boolean).join("; ");
    const rawDate = get(date);
    const normalizedDate = rawDate
      .replace(/^нед\.?\s*(\d+)\s*[,—-]\s*/i, "Неделя $1, ")
      .replace(/^(\d+)\s*[,—-]\s*(пн|вт|ср|чт|пт|сб|вс|понедельник|вторник|среда|четверг|пятница|суббота|воскресенье)/i, "Неделя $1, $2");
    return {
      date: normalizedDate,
      platform: get(platform),
      rubric: get(rubric),
      topic: get(topic),
      format: get(format),
      cta: get(cta),
      needsConfirmation: confirmations.length > 0,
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

function groupByWeek(items: ContentPlanItem[]) {
  const groups = new Map<string, Array<{ item: ContentPlanItem; index: number; day: string }>>();
  for (const [i, item] of items.entries()) {
    const { week, day } = weekAndDay(item.date);
    const entry = { item, index: i + 1, day };
    const group = groups.get(week);
    if (group) group.push(entry);
    else groups.set(week, [entry]);
  }
  return groups;
}

/** Ключ площадки для CSS, графиков и фильтров. */
export function platformSlug(platform: string): "telegram" | "vk" | "other" {
  if (/telegram|телеграм|телегр|(?:^|[^а-яёa-z])тг(?:[^а-яёa-z]|$)/i.test(platform)) return "telegram";
  if (/вконтакте|vk|(?:^|[^а-яёa-z])вк(?:[^а-яёa-z]|$)/i.test(platform)) return "vk";
  return "other";
}

export function platformLabel(platform: string): string {
  const trimmed = platform.trim();
  const slug = platformSlug(trimmed);
  if (slug === "telegram") return "Telegram";
  if (slug === "vk") return "ВКонтакте";
  return trimmed || "Не указана";
}

const CONTACT_URL = /(?:https?:\/\/|www\.)?(?:[a-z0-9-]+\.)+(?:ru|com|net|org|su|by|kz|me|рф)(?:\/[^\s<>"']+)?/gi;
const CONTACT_HANDLE = /(?:^|[\s(])@([a-z0-9_]{4,})/gi;
const CONTACT_PHONE = /\+?\d[\d \t()-]{8,}\d/g;
const TELEGRAM_MARK = /(?:telegram|телеграм|телегр|t\.me\/|(?:^|[^а-яёa-z])тг(?:[^а-яёa-z]|$))/i;
const VK_MARK = /(?:vk\.com\/|вконтакте|(?:^|[^а-яёa-z])вк(?:[^а-яёa-z]|$))/i;

const BUSINESS_CLAIM_RULES: ReadonlyArray<{ pattern: RegExp; note: string }> = [
  {
    pattern: /\d[\d\s\u00A0]*(?:₽|руб(?:\.|лей|ля|ль)?(?![а-яёa-z])|rub(?![а-яёa-z]))|(?:скидк|акци|дешевле|выгодн)[^.!?\n]{0,40}\d+\s*%/i,
    note: "Проверьте цену или скидку: конкретная сумма или процент должны быть подтверждены досье.",
  },
  {
    pattern: /(?:наш\s+адрес|по\s+адресу|адрес\s*[:\-—])|(?:^|[^а-яёa-z])(?:[Уу]л\.|[Уу]лица|[Пп]роспект|[Пп]р-т|[Пп]ереулок|[Бб]ульвар|[Нн]абережная|[Шш]оссе)\s+(?:[А-ЯЁA-Z][а-яёa-z-]+|\d)|(?:^|[^а-яёa-z])[Дд]\.\s*\d+|(?:^|[^а-яёa-z])[Дд]ом\s+\d+|(?:^|[^а-яёa-z])[Мм]етро\s+[А-ЯЁA-Z]|(?:^|[^а-яёa-z])ТЦ(?![а-яёa-z])/,
    note: "Проверьте адрес или локацию: место должно быть подтверждено досье.",
  },
  {
    pattern: /(?:график\s+работы|часы\s+работы|работаем\s+(?:ежедневно|без\s+выходных|с\s+\d{1,2}[:.]\d{2})|открыт[ыо]?\s+(?:ежедневно|с\s+\d{1,2}[:.]\d{2})|ежедневно\s+с\s+\d{1,2}[:.]\d{2})/i,
    note: "Проверьте часы работы: режим должен быть подтверждён досье.",
  },
  {
    pattern: /(?:доставк|доставляем|самовывоз|забер[её]те\s+сами|курьер)/i,
    note: "Проверьте условия доставки или самовывоза: услуга должна быть подтверждена досье.",
  },
  {
    pattern: /(?:бронир|забронир|бронь|зарезерв|резерв\w*\s+(?:стол|столик)|(?:стол|столик)\w*\s+по\s+брони)/i,
    note: "Проверьте условия бронирования: возможность и правила должны быть подтверждены досье.",
  },
  {
    pattern: /(?:в\s+нашем\s+меню|наше\s+меню|в\s+меню\s+есть|есть\s+в\s+наличии|в\s+продаже|прода[её]м|готовим\s+каждый\s+день|печ[её]м\s+каждое\s+утро)/i,
    note: "Проверьте меню и наличие: конкретные позиции и доступность должны быть подтверждены досье.",
  },
  {
    pattern: /(?<!не\s)гарантируем(?![а-яёa-z])|100\s*%|лучш\w*\s+в\s+(?:городе|районе)|сам\w*\s+(?:свеж\w*|вкусн\w*)\s+в\s+(?:городе|районе)|(?:у\s+нас|мы\s+(?:готовим|используем|пода[её]м|печ[её]м))[^.!?\n]{0,40}(?:всегда|только)\s+(?:свеж\w*|натуральн\w*|качественн\w*)/i,
    note: "Проверьте обещание или превосходную степень: утверждение должно быть подтверждено досье.",
  },
  {
    pattern: /(?:повыс\w*|увелич\w*|рост)[^.!?\n]{0,40}(?:продуктивност|эффективност|выручк|конверси|продаж)[^.!?\n]{0,30}\d+\s*%/i,
    note: "Проверьте обещание по продуктивности или выручке: цифра должна быть подтверждена исследованием или досье.",
  },
  {
    pattern: /(?:закаж\w*|купи\w*|оплат\w*)[^.!?\n]{0,100}(?:столик|стол)[^.!?\n]{0,40}(?:ваш\w*|за\s+вами|свободен|закрепл\w*|на\s+время)|(?:столик|стол)[^.!?\n]{0,30}(?:ваш\w*|за\s+вами|закрепл\w*)/i,
    note: "Проверьте правило про стол или столик: условие должно быть подтверждено досье.",
  },
];

function businessClaimNotes(text: string): string[] {
  return BUSINESS_CLAIM_RULES.filter(({ pattern }) => pattern.test(text)).map(({ note }) => note);
}

function contactsIn(text: string): string[] {
  const found = new Set<string>();
  const add = (value: string): void => {
    const cleaned = value.trim().replace(/[.,;:!?)»]+$/, "");
    if (cleaned) found.add(cleaned.toLowerCase());
  };
  for (const m of text.matchAll(CONTACT_URL)) add(m[0].replace(/^https?:\/\//i, "").replace(/^www\./i, ""));
  for (const m of text.matchAll(CONTACT_HANDLE)) add(`@${m[1]}`);
  for (const m of text.matchAll(CONTACT_PHONE)) {
    const digits = m[0].replace(/\D/g, "");
    if (digits.length >= 10 && digits.length <= 15) add(digits);
  }
  return [...found];
}

function hasContact(contact: string, text: string): boolean {
  if (/^\d+$/.test(contact)) return text.replace(/\D/g, "").includes(contact);
  return text.toLowerCase().includes(contact);
}

/** Номер публикации относится к исходному плану, а не к порядку показа по неделям. */
export function buildSmmReportDocument(
  title: string,
  items: readonly ContentPlanItem[],
  bodies: ReadonlyMap<number, string>,
  checks: readonly string[],
  brief?: { goal: string; sources: SmmSource[]; notes: string },
): ReportDocument {
  const manualChecks = new Set<string>();
  const publications = items.map((item, i) => {
    const id = i + 1;
    const body = bodies.get(id);
    if (!body?.trim()) throw new Error(`Не готов текст публикации №${id}`);
    const review = new Set<string>();
    const platformKind = platformSlug(item.platform);
    if (!item.date.trim()) review.add("Укажите дату перед публикацией.");
    if (!item.platform.trim()) review.add("Укажите площадку перед публикацией.");
    if (!item.rubric.trim()) review.add("Укажите рубрику перед публикацией.");
    if (!item.format.trim()) review.add("Укажите формат публикации.");
    if (!item.cta.trim()) review.add("Укажите CTA перед публикацией.");
    if (item.needsConfirmation) review.add(item.confirmNote || "Сверьте факты из плана.");
    for (const [, note] of body.matchAll(CONFIRMATION)) {
      review.add(note.trim() || "Проверьте неподтверждённый факт в тексте.");
    }
    if (/\[ссылка на статью[^\]\r\n]*\]/i.test(body)) review.add("Добавьте ссылку на опубликованную статью.");
    for (const note of businessClaimNotes(body)) review.add(note);
    const postText = `${item.cta}\n${body}`;
    if (platformKind === "vk" && TELEGRAM_MARK.test(postText)) {
      review.add("В посте для ВКонтакте упомянут Telegram — проверьте, что CTA ведёт в канал этой площадки.");
    }
    if (platformKind === "telegram" && VK_MARK.test(postText)) {
      review.add("В посте для Telegram упомянут ВКонтакте — проверьте, что CTA ведёт в канал этой площадки.");
    }
    const limit = platformKind === "telegram" ? 1200 : platformKind === "vk" ? 2000 : 0;
    if (limit && body.length > limit) {
      review.add(`Текст длиннее ${limit} знаков для «${item.platform}» — сократите или проверьте, что площадка примет объём.`);
    }
    if (/<\/?[a-z][^>]*>/i.test(body)) review.add("В тексте осталась HTML-разметка — удалите теги перед публикацией.");
    for (const contact of contactsIn(item.cta)) {
      if (!hasContact(contact, body)) {
        review.add(`Сверьте CTA с планом: в тексте не найден контакт «${contact}».`);
        break;
      }
    }
    const ctaContacts = contactsIn(item.cta);
    for (const contact of contactsIn(body)) {
      if (!ctaContacts.includes(contact)) {
        review.add(`В тексте упомянут контакт «${contact}» вне CTA — проверьте, что он подтверждён досье.`);
        break;
      }
    }
    for (const note of review) {
      manualChecks.add(`№${id} · ${item.topic}: ${note}`);
    }
    const { week, day } = weekAndDay(item.date);
    return {
      id, week, day, body, review: [...review],
      platform: item.platform, rubric: item.rubric, topic: item.topic, format: item.format, cta: item.cta,
    };
  });
  for (const check of checks) manualChecks.add(check);
  return {
    version: 1,
    kind: "smm",
    title,
    publications,
    manualChecks: [...manualChecks],
    ...(brief ? { brief } : {}),
  };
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
    const title = weeks.size > 1 ? `Контент-план на ${weeks.size} недели` : "Контент-план";
    lines.push(`📱 **${title}**`);
    lines.push(`${items.length} публикаций · ${[...platforms.entries()].map(([p, n]) => `${p} — ${n}`).join(" · ")}. Готовые посты — в файле.`);
    lines.push("");
  }
  for (const [week, group] of weeks) {
    if (week !== "План") lines.push(`**${week}**`);
    for (const { item, day } of group) {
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

/**
 * HTML-календарь для копипаста: каждая карточка несёт готовый текст поста,
 * кнопку копирования и метаданные площадки. Ключ поста — номер публикации в плане.
 */
export function renderContentPlanHtml(rows: string[][], bodies?: Map<number, string>): string | null {
  const items = parseContentPlanTable(rows);
  if (!items) return null;
  const weeks = Array.from(groupByWeek(items), ([week, group]) => {
    const cards = group.map(({ item, day, index }) => {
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
    return `<section class="content-week"><h3>${esc(week)} <span>${group.length} публ.</span></h3><div class="post-grid">${cards}</div></section>`;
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
