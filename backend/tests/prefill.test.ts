// Пульт: сбор досье одной строкой — «ссылка» или «Название, Город».
// Черновик строится тем же сборщиком, что в онбординге бота, и в БД не пишется.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { EnrichResult } from "../src/enrich.ts";

const { prefillDossier, prefillCacheKey } = await import("../src/prefill.ts");

function draft(partial: Partial<EnrichResult["dossier"]> = {}): EnrichResult {
  return {
    dossier: { name: "Чек-Горит", business: "автоэлектрик", region: "Алчевск", site: "https://chekgorit.ru", contacts: "+7 959 299-31-30", tone: "деловой, на «вы»", ...partial },
    confidence: { name: 0.9, business: 0.4, region: 0.95 },
    sources: ["https://chekgorit.ru"],
    searchResults: [],
    socials: [],
  };
}

test("ключ кэша: пробелы и регистр не создают второй черновик", () => {
  assert.equal(prefillCacheKey("  Чек-Горит,   Алчевск "), "чек-горит, алчевск");
});

test("сборка из ссылки: сборщик получает site, ответ отдаёт досье и источники", async () => {
  const seen: unknown[] = [];
  const res = await prefillDossier(" https://chekgorit.ru ", { build: async (input) => { seen.push(input); return draft(); } });
  assert.deepEqual(seen, [{ site: "https://chekgorit.ru" }]);
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.payload.dossier.business, "автоэлектрик");
  assert.equal(res.payload.sources.length, 1);
  assert.equal(res.cached, false);
});

test("сборка из «Название, Город»: разбор на имя и город", async () => {
  const seen: unknown[] = [];
  const res = await prefillDossier("Чек-Горит, Алчевск", { build: async (input) => { seen.push(input); return draft(); } });
  assert.deepEqual(seen, [{ name: "Чек-Горит", city: "Алчевск" }]);
  assert.equal(res.ok, true);
});

test("пустая строка и слишком длинный текст: подсказка, сборщик не вызывается", async () => {
  let called = 0;
  const build = async () => { called += 1; return draft(); };
  const empty = await prefillDossier("   ", { build });
  assert.equal(empty.ok, false);
  if (!empty.ok) assert.match(empty.reason, /ссылку на сайт|Название, Город/i);
  const long = await prefillDossier("я".repeat(201), { build });
  assert.equal(long.ok, false);
  assert.equal(called, 0);
});

test("свободная фраза читается как название клиента — сборщик получает имя", async () => {
  const seen: unknown[] = [];
  const res = await prefillDossier("Чек-Горит", { build: async (input) => { seen.push(input); return draft(); } });
  assert.deepEqual(seen, [{ name: "Чек-Горит" }]);
  assert.equal(res.ok, true);
});

test("повтор строки в течение 10 минут берётся из кэша, после — собирается заново", async () => {
  let calls = 0;
  let clock = 1_000_000;
  const build = async () => { calls += 1; return draft(); };
  const first = await prefillDossier("Медтехника, Луганск", { build, now: () => clock });
  assert.equal(first.ok && first.cached, false);
  const second = await prefillDossier("  Медтехника,   Луганск  ", { build, now: () => clock });
  assert.equal(second.ok && second.cached, true);
  assert.equal(calls, 1);
  clock += 10 * 60_000 + 1;
  const third = await prefillDossier("Медтехника, Луганск", { build, now: () => clock });
  assert.equal(third.ok && third.cached, false);
  assert.equal(calls, 2);
});
