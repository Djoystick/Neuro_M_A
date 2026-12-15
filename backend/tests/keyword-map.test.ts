// Кластеры в отчёте: карточки вместо широкой таблицы, риск каннибализации заметен.
import { test } from "node:test";
import assert from "node:assert/strict";
const { parseClusterTable, renderKeywordMapHtml } = await import("../src/keyword-map.ts");

const ROWS = [
  ["Кластер", "Ключи", "Интент", "Каннибализация-риск", "Рекомендуемая страница"],
  ["ремонт генератора", "ремонт генератора; ремонт генератора цена", "коммерческий", "низкий", "uslugi/remont-generatora"],
  ["машина не заводится", "машина не заводится; почему не заводится авто", "информационный", "высокий: пересекается с диагностикой", "blog/pochemu-ne-zavoditsya"],
];

test("parseClusterTable читает колонки и режет ключи по разделителю", () => {
  const rows = parseClusterTable(ROWS)!;
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0].keys, ["ремонт генератора", "ремонт генератора цена"]);
  assert.equal(rows[1].intent, "информационный");
});

test("renderKeywordMapHtml рисует карточки, риск и сводку", () => {
  const html = renderKeywordMapHtml(ROWS)!;
  assert.ok(html.includes("kw-card"));
  assert.ok(!html.includes("<table"));
  assert.ok(html.includes("2 кластеров"));
  assert.ok(html.includes("4 ключей"));
  assert.ok(html.includes("с риском каннибализации"));
  assert.ok(html.includes("kw-card-risk"));
  assert.ok(html.includes("blog/pochemu-ne-zavoditsya"));
});

test("обычная таблица не превращается в кластеры", () => {
  const html = renderKeywordMapHtml([["Дата", "Тема"], ["Пн", "Пост"]]);
  assert.equal(html, null);
});
