import { test } from "node:test";
import assert from "node:assert/strict";
import { extractSites } from "../src/tools/goal.ts";

test("extractSites: полный URL находится как есть", () => {
  assert.deepEqual(extractSites("конкурент https://example.com/page — разобрать"), ["https://example.com/page"]);
});

test("extractSites: голый домен без https:// нормализуется", () => {
  assert.deepEqual(extractSites("увеличить звонки с сайта чекгорит.рф в 2 раза"), ["https://чекгорит.рф"]);
});

test("extractSites: www-домен с путём находится", () => {
  assert.deepEqual(extractSites("смотри www.example.ru/catalog"), ["https://www.example.ru/catalog"]);
});

test("extractSites: без сайта — пусто", () => {
  assert.deepEqual(extractSites("увеличить записи на шиномонтаж в 2 раза за месяц"), []);
});
