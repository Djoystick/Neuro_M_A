// Бриф в отчёте: разделы карточками, структура деревом, заголовки с длиной.
// Тест держит формат, который модель обязана выдавать («### 1.» … «### 6.»).
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseBriefSections, briefOutline, titleVariants, briefChecklist, enrichBriefBlocks } from "../src/content-brief.ts";

const BRIEF = `### 1. Цель текста и ЦА
Главный запрос: ремонт стартеров Алчевск. Аудитория: владельцы авто 8–15 лет.

### 2. Структура
H1 — Ремонт стартеров в Алчевске: почему щёлкает и не крутит
H2 — Почему стартер щёлкает
H3 — Проверка втягивающего реле
H2 — Сколько стоит ремонт
- H2: Когда нужна замена

### 3. Семантика
ремонт стартеров алчевск, стартер щёлкает, втягивающее реле, диагностика электрики

### 4. Тон и стиль
Деловой, на «вы». Запрещено: «качественно», «лучший», «профессионально».

### 5. Варианты заголовков
1. «Ремонт стартеров в Алчевске: диагностика за 20 минут» — 54 знака
2. «Щёлкает, но не крутит? Разберём стартер на месте» — 50 знаков
Description: «Выездная диагностика и ремонт стартеров в Алчевске. Без предоплаты.»

### 6. Объём, CTA и чек-лист фактчека
Объём: 6 000–8 000 знаков. Главный CTA: позвонить.
- [подтвердить у клиента] гарантия на ремонт
- [подтвердить у клиента] часы работы`;

test("шесть разделов режутся на карточки, лишний текст не теряется", () => {
  const blocks = parseBriefSections(BRIEF);
  assert.deepEqual(blocks.map((b) => b.num), [1, 2, 3, 4, 5, 6]);
  assert.equal(blocks[0].label, "Цель и аудитория");
  assert.match(blocks[1].markdown, /Почему стартер щёлкает/);
  assert.match(blocks[5].markdown, /гарантия на ремонт/);
});

test("формат без номеров не считается брифом", () => {
  assert.equal(parseBriefSections("Просто текст без разделов").length, 0);
});

test("структура: дерево H1–H3 из тегов и решёток", () => {
  const blocks = parseBriefSections(BRIEF);
  const items = briefOutline(blocks[1].markdown);
  assert.equal(items[0].level, 1);
  assert.equal(items.filter((i) => i.level === 2).length, 3);
  assert.equal(items.filter((i) => i.level === 3).length, 1);
  assert.match(items[0].text, /Ремонт стартеров/);
});

test("заголовки: варианты с реальной длиной, Description не попадает", () => {
  const blocks = parseBriefSections(BRIEF);
  const variants = titleVariants(blocks[4].markdown);
  assert.equal(variants.length, 2);
  assert.equal(variants[0].chars, variants[0].text.length);
  assert.ok(variants[0].chars > 40 && variants[0].chars < 70);
  assert.ok(!variants.some((v) => v.text.startsWith("Выездная")));
});

test("чек-лист: только пункты списка, без обвязки", () => {
  const blocks = parseBriefSections(BRIEF);
  const items = briefChecklist(blocks[5].markdown);
  assert.equal(items.length, 2);
  assert.equal(items[0], "[подтвердить у клиента] гарантия на ремонт");
});

test("обогащение: структура деревом, заголовки таблицей с длиной", () => {
  const enriched = enrichBriefBlocks(parseBriefSections(BRIEF));
  assert.match(enriched[1].markdown, /^H1 — Ремонт стартеров/m);
  assert.match(enriched[1].markdown, /\n {2}- H2 — Сколько стоит/);
  assert.match(enriched[4].markdown, /^\| Вариант \| Знаков \|/m);
  assert.match(enriched[4].markdown, /\| \d+ \|/);
});

test("структура: жирные «**H1:**» и «- **H2: …** — аннотация»", () => {
  const md = `**H1: Выездной автоэлектрик в Алчевске — диагностика и ремонт**

- **H2: Куда выезжаем: Алчевск и пригород до 35 км** — закрывает вопрос «приедет ли ко мне».
- **H2: Сколько стоит выезд и диагностика** — закрывает вопрос цены.`;
  const items = briefOutline(md);
  assert.deepEqual(items.map((i) => i.level), [1, 2, 2]);
  assert.equal(items[1].text, "Куда выезжаем: Алчевск и пригород до 35 км");
  assert.ok(!items[1].text.includes("закрывает вопрос"));
});
