import assert from "node:assert/strict";
import test from "node:test";

import { filterSmmPublications, readReportDocument, readSavedReport, smmCalendar, smmFilterValues, type SmmPublication } from "./report-document";

const publication = (id: number, overrides: Partial<SmmPublication> = {}): SmmPublication => ({
  id, week: id < 3 ? "Неделя 1" : "Неделя 2", day: `День ${id}`, platform: id % 2 ? "Telegram" : "VK",
  rubric: id < 3 ? "Советы" : "Новости", topic: `Тема ${id}`, format: id < 3 ? "Пост" : "Опрос",
  cta: `Действие ${id}`, body: `Абзац первый ${id}\n\nАбзац второй ${id} — полный текст без обрезки.`, review: id === 2 ? ["Проверить цифру"] : [], ...overrides,
});

const base = {
  version: 1, kind: "smm", title: "План", publications: [publication(1), publication(2), publication(3)], manualChecks: ["Проверить ссылку"],
};

test("reads the v1 brief and rejects malformed optional brief without mutating data", () => {
  const brief = { goal: "Увеличить вовлечённость", sources: [{ kind: "search", label: "Фрагмент выдачи", url: "https://example.test" }], notes: "Не включать выдуманные факты." };
  const parsed = readReportDocument({ ...base, brief });
  assert.deepEqual(parsed?.brief, brief);
  assert.equal(readReportDocument({ ...base, brief: { ...brief, sources: [{ kind: "internal", label: "x" }] } }), null);
  assert.equal(readReportDocument({ ...base, brief: { ...brief, notes: 3 } }), null);
  assert.equal(readReportDocument(base)?.brief, undefined);
});

test("keeps saved review checks and preserves every full publication field", () => {
  const fullBody = "Начало.\n\nОчень длинный абзац с деталями.\n\nФинальная строка.";
  const doc = { ...base, publications: [publication(1, { body: fullBody, cta: "Скопировать, не отправлять", review: ["Уточнить дату", "Проверить факт"] })] };
  const saved = readSavedReport(JSON.stringify({ document: doc, checked: [0, 0, 8, -1] }));
  assert.deepEqual(saved?.checked, [0]);
  assert.deepEqual(saved?.document.publications[0], doc.publications[0]);
  assert.equal(saved?.document.publications[0].body, fullBody);
  assert.equal(readSavedReport(JSON.stringify({ document: { ...doc, brief: { goal: "x" } }, checked: [] })), null);
});

test("exposes only actual filter values and applies combined platform, rubric and format filters", () => {
  const posts = [publication(1), publication(2), publication(3), publication(4, { platform: "Telegram", rubric: "Новости", format: "Опрос" })];
  assert.deepEqual(smmFilterValues(posts), { platforms: ["ВКонтакте", "Telegram"], rubrics: ["Новости", "Советы"], formats: ["Опрос", "Пост"] });
  assert.deepEqual(filterSmmPublications(posts, { platform: "ВКонтакте", rubric: "Советы", format: "Пост" }).map((post) => post.id), [2]);
  assert.deepEqual(filterSmmPublications(posts, { platform: null, rubric: "Новости", format: null }).map((post) => post.id), [3, 4]);
});

test("calendar counts review flags and groups all available weeks", () => {
  const calendar = smmCalendar([publication(1), publication(2), publication(3)], null);
  assert.equal(calendar.needsReview, 1);
  assert.equal(calendar.withoutReviewFlags, 2);
  assert.deepEqual(calendar.weeks.map(({ label, posts }) => [label, posts.length]), [["Неделя 1", 2], ["Неделя 2", 1]]);
});
