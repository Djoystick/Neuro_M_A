// Чистка выдачи: таблица не должна рваться пустыми строками, домен клиента — не транслитерироваться.
import { test } from "node:test";
import assert from "node:assert/strict";
import { balanceTableRows, collapseTableBlankLines, extractConfirmNotes, fixSiteMentions, markUnsourcedStats, markUnverifiedPlatforms } from "../src/cleanup.ts";

test("пустые строки внутри таблицы схлопываются, текст вокруг не трогается", () => {
  const src = "Вступление\n\n| Дата | Тема |\n| --- | --- |\n| Пн | Первая |\n\n| Ср | Вторая |\n\nИтог";
  const out = collapseTableBlankLines(src);
  assert.equal(out, "Вступление\n\n| Дата | Тема |\n| --- | --- |\n| Пн | Первая |\n| Ср | Вторая |\n\nИтог");
});

test("кириллический домен: транслит модели заменяется на домен из досье", () => {
  const text = "Сайт: chekgorit.rf, ещё čekgorit.rf и www.chekgorit.ru, ссылка https://chekgorit.rf/price";
  const out = fixSiteMentions(text, "https://чекгорит.рф");
  assert.equal(out, "Сайт: чекгорит.рф, ещё чекгорит.рф и чекгорит.рф, ссылка чекгорит.рф/price");
  assert.match(out, /чекгорит\.рф\/price/);
});

test("пометка в строке таблицы не ломает закрывающий разделитель", () => {
  const src = "| Дата | Тема |\n| --- | --- |\n| Пн | В 80% случаев стартер виноват |";
  const out = markUnsourcedStats(src, "");
  const row = out.split("\n")[2];
  assert.ok(row.trimEnd().endsWith("|"), "строка должна остаться строкой таблицы");
  assert.match(row, /\[подтвердить у клиента\] \|$/);
  assert.equal(balanceTableRows("| a | b |\n| c | d"), "| a | b |\n| c | d |");
});

test("пометки «подтвердить» вынимаются из текста статьи и собираются списком", () => {
  const src = "Абзац статьи.\n\n[Подтвердить у клиента наличие других методов оплаты]\n\nФинал.";
  const out = extractConfirmNotes(src);
  assert.equal(out.text, "Абзац статьи.\n\nФинал.");
  assert.deepEqual(out.notes, ["Подтвердить у клиента наличие других методов оплаты"]);
  assert.equal(extractConfirmNotes("Чистый текст без пометок").notes.length, 0);
});

test("площадка без подтверждения в материалах помечается, с подтверждением — нет", () => {
  const claim = "Конкуренты на Яндекс.Услугах выигрывают сниппет.";
  assert.match(markUnverifiedPlatforms(claim, "Title: автоэлектрик"), /\[подтвердить источник\]$/);
  assert.equal(markUnverifiedPlatforms(claim, "по данным Яндекс.Услуги есть карточки"), claim);
  assert.equal(markUnverifiedPlatforms("Просто текст про стартер", ""), "Просто текст про стартер");
});

test("латинский домен и пустой site остаются как есть", () => {
  assert.equal(fixSiteMentions("example.com и chekgorit.rf", "https://example.com"), "example.com и chekgorit.rf");
  assert.equal(fixSiteMentions("chekgorit.rf", undefined), "chekgorit.rf");
});
