// Rich messages (Bot API 10.3): настоящие таблицы, заголовки, сворачиваемые
// секции прямо в чате — работает и в группах (в отличие от widgets, которые
// сервер пока отклоняет: INPUT_MEDIA_WIDGET_NOT_ALLOWED, issue #947).
// Схема блоков — из официальных типов @grammyjs/types/rich (проверено живыми
// вызовами sendRichMessage 2026-12-03: heading/paragraph/table/list/details ✅).
import type { InputRichBlockListItem, InputRichMessage, RichBlockTableCell } from "@grammyjs/types/rich.js";

export type RichBlocks = NonNullable<InputRichMessage<never>["blocks"]>;

const clean = (s: string) => s.replace(/\s+/g, " ").trim();

const cell = (t: string, isHeader = false): RichBlockTableCell => ({
  text: clean(t).slice(0, 60),
  align: "left",
  valign: "top",
  ...(isHeader ? { is_header: true } : {}),
});

/** Первая markdown-таблица текста → rich-таблица (с шапкой, рамкой, полосами). */
function tableFromMarkdown(md: string): RichBlocks[number] | null {
  const rows: string[][] = [];
  for (const line of md.split("\n")) {
    const inner = line.match(/^\s*\|(.+)\|\s*$/)?.[1];
    if (!inner || /^[\s:|-]+$/.test(inner)) continue;
    rows.push(inner.split("|").map((c) => c.trim()));
    if (rows.length >= 9) break; // 1 шапка + 8 строк максимум
  }
  if (rows.length < 2) return null;
  const cols = Math.max(...rows.map((r) => r.length));
  const cells = rows.map((r, i) => {
    const row = r.slice(0, cols);
    while (row.length < cols) row.push("");
    return row.map((c) => cell(c, i === 0));
  });
  return { type: "table", is_bordered: true, is_striped: true, cells };
}

/** Строки «- ...» / «1. ...» после упоминания рекомендаций → items для details. */
function recItems(md: string): RichBlocks[number] | null {
  const lines = md.split("\n");
  const start = lines.findIndex((l) => /рекомендац|структур|действия/i.test(l) && l.includes(":"));
  if (start < 0) return null;
  const items = lines
    .slice(start)
    .map((l) => l.match(/^\s*(?:[-*]|\d+[.)])\s+(.*)$/)?.[1] ?? "")
    .filter((s) => s.trim().length > 10)
    .slice(0, 6)
    .map<InputRichBlockListItem<never>>((t) => ({ blocks: [{ type: "paragraph", text: clean(t).slice(0, 200) }] }));
  if (items.length === 0) return null;
  return {
    type: "details",
    summary: `Рекомендации (${items.length}) — развернуть`,
    blocks: [{ type: "list", items }],
  };
}

/** Превью результата инструмента → rich-блоки для карточки в чате. */
export function richFromResult(label: string, text: string): RichBlocks {
  const blocks: RichBlocks = [];
  const table = tableFromMarkdown(text);
  blocks.push({ type: "heading", size: 3, text: clean(label) });
  if (table) {
    blocks.push(table);
    const rec = recItems(text);
    if (rec) blocks.push(rec);
  } else {
    // без таблицы: конспект по абзацам
    const paras = text.split(/\n{2,}/).map(clean).filter((p) => p.length > 20).slice(0, 5);
    for (const p of paras) blocks.push({ type: "paragraph", text: p.slice(0, 500) });
  }
  return blocks;
}
