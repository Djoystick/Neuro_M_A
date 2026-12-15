// Заявки на бету: один человек — одна ожидающая заявка, решение владельца меняет статус,
// а открытие доступа пишет и файл, и сохранённые настройки (иначе секция админки перекрывает файл).
import { test } from "node:test";
import assert from "node:assert/strict";
import { rmSync, writeFileSync, readFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "beta-test-"));
const TEST_DB = join(dir, "beta.db");
process.env.APP_DB_PATH = TEST_DB;
process.env.ACCESS_PATH = join(dir, "access.json");
writeFileSync(process.env.ACCESS_PATH, JSON.stringify({ mode: "allowlist", allowed_chats: [], admin_users: [1], beta_users: [] }));

const { createBetaRequest, listPendingBetaRequests, markBetaRequest, getBetaRequest, formatBetaRequest, hasPendingRequest, betaStats, betaWelcomeText } = await import("../src/beta-requests.ts");
const { grantBetaUser, loadAccess } = await import("../src/access.ts");

test("повторный /beta не плодит дубликат и обновляет пометку", () => {
  const first = createBetaRequest({ id: 500, username: "agency", firstName: "Аня", note: "салон" });
  assert.equal(first.duplicate, false);
  const again = createBetaRequest({ id: 500, username: "agency", firstName: "Аня", note: "салон красоты, Алчевск" });
  assert.equal(again.duplicate, true);
  assert.equal(again.request.note, "салон красоты, Алчевск");
  assert.equal(listPendingBetaRequests().length, 1);
  assert.equal(hasPendingRequest(500), true);
  assert.deepEqual(betaStats(7, Date.now()), { pending: 1, requests: 1, approved: 0 });
});

test("экран беты: до заявки — кнопка и подсказка, после — «уже отправлена»", () => {
  assert.match(betaWelcomeText(false), /Подать заявку/);
  assert.match(betaWelcomeText(false), /\/beta салон красоты/);
  assert.match(betaWelcomeText(true), /Заявка уже отправлена/);
});

test("карточка владельцу содержит id и нишу", () => {
  const r = listPendingBetaRequests()[0];
  const text = formatBetaRequest(r);
  assert.match(text, /Заявка на бету №\d+/);
  assert.match(text, /@agency/);
  assert.match(text, /салон красоты/);
});

test("решение владельца закрывает заявку и больше не показывается", () => {
  const r = listPendingBetaRequests()[0];
  const done = markBetaRequest(r.id, "approved");
  assert.equal(done?.status, "approved");
  assert.equal(getBetaRequest(r.id)?.status, "approved");
  assert.equal(listPendingBetaRequests().length, 0);
  assert.equal(hasPendingRequest(500), false);
});

test("grantBetaUser пишет файл и сохранённые настройки, повтор не задваивает", () => {
  const first = grantBetaUser(777);
  assert.equal(first.added, true);
  assert.deepEqual(first.beta_users, [777]);
  const file = JSON.parse(readFileSync(process.env.ACCESS_PATH!, "utf8"));
  assert.deepEqual(file.beta_users, [777]);
  const effective = loadAccess(process.env.ACCESS_PATH!);
  assert.ok((effective.beta_users ?? []).includes(777), "настройки админки перекрывают файл — доступ должен читаться и оттуда");
  const second = grantBetaUser(777);
  assert.equal(second.added, false);
  assert.deepEqual(second.beta_users, [777]);
});

test("cleanup", () => {
  for (const suffix of ["", "-journal", "-wal", "-shm"]) rmSync(TEST_DB + suffix, { force: true });
});
