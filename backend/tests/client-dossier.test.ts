// Упрощённое досье 0.7.9: ввод строкой, частичная правка, примечания, онбординг из 3 вопросов.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rmSync } from "node:fs";

const TEST_DB = "data/test-client-dossier.db";
for (const suffix of ["", "-journal", "-wal", "-shm"]) rmSync(TEST_DB + suffix, { force: true });
process.env.APP_DB_PATH = TEST_DB;
const { parseFreeform, parseClientInput, runClient, startOnboarding, continueOnboarding } = await import("../src/tools/client.ts");
const { getClient } = await import("../src/clients.ts");

test("parseFreeform: «Название — услуги»", () => {
  const r = parseFreeform("Чек-Горит — выездной автоэлектрик: диагностика");
  assert.equal(r?.name, "Чек-Горит");
  assert.match(r!.business, /автоэлектрик/);
});

test("parseFreeform: без разделителя — null", () => {
  assert.equal(parseFreeform("автоэлектрик"), null);
});

test("parseClientInput: при готовом досье достаточно одного поля", () => {
  const existing = { name: "Ч", business: "б", region: "x", tone: "t", updated_at: "" };
  assert.deepEqual(parseClientInput("География: Алчевск", existing), { region: "Алчевск" });
});

test("parseClientInput: сайт и телефон уходят в примечания", () => {
  const r = parseClientInput("Клиент: Ч\nБизнес: б\nСайт: https://чекгорит.рф\nТелефон: +7 959");
  assert.match(r!.notes!, /Сайт: https:\/\/чекгорит\.рф/);
  assert.match(r!.notes!, /Телефон/);
});

test("runClient: строка создаёт досье, правка поля не трогает остальное, текст — в примечания", async () => {
  await runClient(501, "Чек-Горит — выездной автоэлектрик");
  assert.equal(getClient(501)?.business, "выездной автоэлектрик");
  await runClient(501, "География: Алчевск +35 км");
  const c = getClient(501)!;
  assert.equal(c.region, "Алчевск +35 км");
  assert.equal(c.business, "выездной автоэлектрик");
  await runClient(501, "работает без выходных");
  assert.match(getClient(501)!.notes ?? "", /без выходных/);
});

test("онбординг: три вопроса и сохранение", () => {
  startOnboarding(502);
  continueOnboarding(502, "Чек-Горит — автоэлектрик");
  continueOnboarding(502, "Алчевск");
  const out = continueOnboarding(502, "-");
  assert.match(out ?? "", /Досье сохранено/);
  assert.equal(getClient(502)?.region, "Алчевск");
});
