// 0.26.1: материалы цепочки не попадают в поисковый запрос (Serper: max 2048 символов).
import { test } from "node:test";
import assert from "node:assert/strict";
const { sanitizeQuery } = await import("../src/research.ts");

test("отрезает материалы предыдущих шагов", () => {
  assert.equal(sanitizeQuery("автоэлектрик Алчевск\n\nМАТЕРИАЛЫ ПРЕДЫДУЩИХ ШАГОВ (используй как основу):\nбриф..." ), "автоэлектрик Алчевск");
});

test("схлопывает пробелы и ограничивает длину", () => {
  assert.equal(sanitizeQuery("  ремонт   стартеров  "), "ремонт стартеров");
  assert.equal(sanitizeQuery("я".repeat(3000)).length, 240);
});

test("пустой запрос остаётся пустым", () => {
  assert.equal(sanitizeQuery("   "), "");
  assert.equal(sanitizeQuery("МАТЕРИАЛЫ ПРЕДЫДУЩИХ ШАГОВ: x"), "");
});
