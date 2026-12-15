// Готовый текст: блоки H2 на секции, оглавление, цена и телефон в шапке.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLanding, renderLandingSections, countWords } from "../src/landing.ts";

const ARTICLE = `# Ремонт стартеров в Алчевске

Стартер щёлкает, но двигатель молчит? Разберём на месте.

## Почему стартер щёлкает и не крутит

Чаще всего виновато втягивающее реле.

## Сколько стоит ремонт

Выезд и диагностика — 2 500 ₽, оплата за результат.

## Как проходит работа

Звонок, выезд за 30 минут, диагностика, ремонт на месте.

## Частые вопросы

Вы приедете в Брянку? Да, до 35 км.

## Как вызвать мастера

Позвоните +7 (959) 299-31-30.

## Что подтвердить у клиента

- Гарантия на ремонт — [подтвердить у клиента]
`;

test("блоки H2 режутся на секции, H1 остаётся вступлением", () => {
  const doc = parseLanding(ARTICLE);
  assert.equal(doc.blocks.length, 5);
  assert.match(doc.intro, /# Ремонт стартеров/);
  assert.deepEqual(doc.toc.slice(0, 2), ["Почему стартер щёлкает и не крутит", "Сколько стоит ремонт"]);
});

test("цена и телефон выносятся отдельно", () => {
  const doc = parseLanding(ARTICLE);
  assert.ok(doc.prices.some((p) => p.includes("2 500") && p.includes("₽")));
  assert.ok(doc.phones.some((p) => p.includes("+7") && p.includes("299")));
});

test("«что подтвердить» не дублируется среди блоков", () => {
  const doc = parseLanding(ARTICLE);
  assert.ok(doc.confirm && doc.confirm.includes("Гарантия"));
  assert.ok(!doc.blocks.some((b) => /что подтвердить/i.test(b.label)));
});

test("секции отчёта: вступление, блоки, подтверждение", () => {
  const doc = parseLanding(ARTICLE);
  const sections = renderLandingSections(doc, ARTICLE);
  assert.equal(sections[0].label, "Вступление");
  assert.equal(sections[sections.length - 1].label, "Что подтвердить у клиента");
  assert.equal(sections.length, doc.blocks.length + 2);
});

test("текст без блоков не ломается и остаётся одной секцией", () => {
  const plain = "Просто текст без заголовков про стартеры.";
  const doc = parseLanding(plain);
  assert.equal(doc.blocks.length, 0);
  assert.deepEqual(renderLandingSections(doc, plain), [{ label: "Готовый текст", markdown: plain }]);
});

test("счёт слов игнорирует разметку и пустые токены", () => {
  assert.equal(countWords("**два** слова"), 2);
  assert.ok(countWords(ARTICLE) > 30);
});
