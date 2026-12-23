import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSmmReportDocument } from "../src/content-plan.ts";

test("SMM document keeps publication identity, full body and provenance brief", () => {
  const document = buildSmmReportDocument(
    "Контент-план",
    [{ date: "Неделя 1, Пн", platform: "Telegram", rubric: "Обучение", topic: "Тема", format: "Пост", cta: "Написать", needsConfirmation: false }],
    new Map([[1, "Полный текст поста\nCTA: Написать"]]),
    [],
    { goal: "Собрать план", sources: [{ kind: "dossier", label: "Клиент" }, { kind: "search", label: "Результат", url: "https://example.test" }], notes: "Дополнительный материал" },
  );
  assert.equal(document.version, 1);
  assert.equal(document.kind, "smm");
  assert.equal(document.publications[0].id, 1);
  assert.equal(document.publications[0].body, "Полный текст поста\nCTA: Написать");
  assert.deepEqual(document.brief?.sources[1], { kind: "search", label: "Результат", url: "https://example.test" });
  assert.equal(document.brief?.notes, "Дополнительный материал");
});

test("SMM document marks missing date and platform before publishing", () => {
  const document = buildSmmReportDocument(
    "План",
    [{ date: "", platform: "", rubric: "", topic: "Тема", format: "", cta: "", needsConfirmation: false }],
    new Map([[1, "Достаточно полный текст"]]),
    [],
  );
  assert.ok(document.manualChecks.some((check) => check.includes("Укажите дату")));
  assert.ok(document.manualChecks.some((check) => check.includes("Укажите площадку")));
});

test("SMM document flags platform mismatch, contact mismatch, long text and HTML", () => {
  const item = { rubric: "Анонс", format: "Пост", needsConfirmation: false };
  const document = buildSmmReportDocument(
    "План",
    [
      { ...item, date: "Неделя 1, Пн", platform: "ВКонтакте", topic: "Кофе", cta: "Написать в Telegram @qa_coffee" },
      { ...item, date: "Неделя 1, Ср", platform: "Telegram", topic: "Рецепт", cta: "Позвонить +7 (999) 123-45-67" },
      { ...item, date: "Неделя 2, Пн", platform: "Telegram", topic: "Сайт", cta: "Подробнее на site.ru" },
    ],
    new Map([
      [1, "Текст поста.\nНапишите в Telegram @qa_coffee"],
      [2, `<b>Текст</b> ${"Очень длинный текст. ".repeat(70)}\nПозвонить +7 999 123-45-67`],
      [3, "Текст без ссылки и контакта"],
    ]),
    [],
  );
  const [vk, longPost, mismatch] = document.publications;
  assert.ok(vk.review.some((note) => note.includes("ВКонтакте упомянут Telegram")));
  assert.ok(longPost.review.some((note) => note.includes("длиннее 1200")));
  assert.ok(longPost.review.some((note) => note.includes("HTML-разметка")));
  assert.ok(!longPost.review.some((note) => note.includes("не найден контакт")));
  assert.ok(mismatch.review.some((note) => note.includes("не найден контакт «site.ru»")));
  assert.ok(document.manualChecks.some((check) => check.includes("№1") && check.includes("Telegram")));
});
