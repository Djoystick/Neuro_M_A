import { test } from "node:test";
import assert from "node:assert/strict";
import { extractClaims } from "../src/factcheck.ts";

test("extractClaims: находит предложения с цифрами", () => {
  const claims = extractClaims("Выезд по городу. Цена от 1500 рублей. Оплата картой.");
  assert.equal(claims.length, 1);
  assert.match(claims[0], /1500/);
});

test("extractClaims: находит гарантии без цифр", () => {
  const claims = extractClaims("Мы гарантируем результат. Работаем аккуратно и в срок.");
  assert.equal(claims.length, 1);
});

test("extractClaims: обычный текст без утверждений — пусто", () => {
  assert.deepEqual(extractClaims("Структура страницы: заголовок, услуги, контакты."), []);
});
