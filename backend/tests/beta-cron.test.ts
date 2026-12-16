// Бета-механика: доступ одной командой и cron (напоминание о подписке + снимок воронки).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyBetaCommand, readBetaConfig, writeBetaConfig, formatList } from "../src/cli/beta.ts";
import { pickExpiryReminders, formatExpiryReminder, formatFunnelMessage, loadCronState, startCronJobs, pickBetaReminders } from "../src/cron.ts";
import { formatBetaReminder } from "../src/beta-requests.ts";

const DAY = 24 * 60 * 60 * 1000;

test("бета: личный доступ добавляется, повтор не дублируется, remove убирает", () => {
  const dir = mkdtempSync(join(tmpdir(), "beta-"));
  const path = join(dir, "access.json");
  writeBetaConfig(path, { mode: "allowlist", allowed_chats: [-1001], admin_users: [1], beta_users: [] });

  const a = applyBetaCommand(readBetaConfig(path), "add", 555);
  writeBetaConfig(path, a.cfg);
  const b = applyBetaCommand(readBetaConfig(path), "add", 555);
  writeBetaConfig(path, b.cfg);
  const cfg = readBetaConfig(path);
  assert.deepEqual(cfg.beta_users, [555]);
  assert.deepEqual(cfg.allowed_chats, [-1001]);

  const r = applyBetaCommand(cfg, "remove", 555);
  assert.deepEqual(r.cfg.beta_users, []);
  assert.match(formatList(r.cfg), /Личные доступы \(beta_users\): —/);
});

test("бета: групповой доступ идёт в allowed_chats, а не в личные", () => {
  const cfg = { mode: "allowlist" as const, allowed_chats: [], admin_users: [], beta_users: [] };
  const r = applyBetaCommand(cfg, "add", -1009999, "chat");
  assert.deepEqual(r.cfg.allowed_chats, [-1009999]);
  assert.deepEqual(r.cfg.beta_users, []);
});

test("бета: без id команда не ломает конфиг", () => {
  const cfg = { mode: "allowlist" as const, allowed_chats: [1], admin_users: [], beta_users: [2] };
  const r = applyBetaCommand(cfg, "add", undefined);
  assert.match(r.message, /Укажи числовой id/);
  assert.deepEqual(r.cfg.beta_users, [2]);
});

test("напоминания: бакеты 3/2/1 день и без повторов", () => {
  const now = 1_700_000_000_000;
  const rows = [
    { id: 1, account_id: 1, user_id: 10, kind: "team", employee_id: null, expires_at: now + 2.6 * DAY },
    { id: 2, account_id: 1, user_id: 10, kind: "employee", employee_id: "smm", expires_at: now + 0.4 * DAY },
    { id: 3, account_id: 2, user_id: 20, kind: "employee", employee_id: "cluster", expires_at: now + 30 * DAY },
    { id: 4, account_id: 2, user_id: 20, kind: "employee", employee_id: "brief", expires_at: now - DAY },
  ];
  const first = pickExpiryReminders(rows, {}, now);
  assert.equal(first.length, 2);
  assert.deepEqual(first.map((r) => r.key), ["1:3d", "2:1d"]);

  const state = { reminders: Object.fromEntries(first.map((r) => [r.key, "2026-12-15"])) };
  assert.equal(pickExpiryReminders(rows, state, now).length, 0);
  // через день — новый бакет: напоминание снова уходит
  assert.equal(pickExpiryReminders(rows, state, now + DAY)[0].key, "1:2d");
});

test("текст напоминания: срок и что именно заканчивается", () => {
  const row = { id: 7, account_id: 1, user_id: 10, kind: "employee", employee_id: "smm", expires_at: 0 };
  assert.match(formatExpiryReminder(row, 2), /через 2 дн\.: smm/);
  assert.match(formatExpiryReminder({ ...row, kind: "team" }, 1), /завтра: весь штат/);
});

test("воронка: сообщение содержит медиану в секундах и число аккаунтов", () => {
  const msg = formatFunnelMessage(
    {
      sinceMs: 0,
      events: { task_started: { count: 5, accounts: 2, users: 2 }, task_delivered: { count: 3, accounts: 1, users: 1 } },
      accountsWithDeliveredTask: 1,
      accountsWithSecondTask: 0,
      medianMsToFirstDelivered: 104_000,
    },
    30,
    new Date("2026-12-15T09:00:00Z"),
  );
  assert.match(msg, /медиана до первого результата: 104 с/);
  assert.match(msg, /аккаунтов с результатом: 1/);
  assert.match(msg, /2026-12-15/);
});

test("cron: воронка уходит один раз в день, повторный тик не дублирует, состояние сохраняется", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cron-"));
  const statePath = join(dir, "state.json");
  const sent: string[] = [];
  let clock = new Date("2026-12-15T10:00:00Z").getTime();
  const job = startCronJobs({
    token: "x",
    ownerId: 1,
    statePath,
    dataDir: dir,
    hour: 9,
    now: () => clock,
    send: async (t) => void sent.push(t),
    loadExpiring: () => [],
    loadBeta: () => [],
    getBetaStats: () => ({ pending: 0, requests: 0, approved: 0 }),
  });
  await job.tick();
  const first = sent.length;
  assert.equal(first, 1, "воронка уходит на первом тике");
  // второй тик в тот же день: ничего
  clock += 3 * 60 * 60 * 1000;
  await job.tick();
  assert.equal(sent.length, first);
  const state = loadCronState(statePath);
  assert.equal(state.funnelDate, "2026-12-15");
  const dump = JSON.parse(readFileSync(join(dir, "funnel-2026-12-15.json"), "utf8"));
  assert.equal(dump.date, "2026-12-15");
  job.stop();
});

test("заявки: напоминание только после 12 часов и не чаще раза в день", () => {
  const now = new Date("2026-12-15T12:00:00Z").getTime();
  const base = { user_id: 5, username: "a", first_name: null, note: null, status: "pending", decided_at: null };
  const fresh = { ...base, id: 1, created_at: now - 5 * 60 * 60 * 1000 };
  const old = { ...base, id: 2, created_at: now - 13 * 60 * 60 * 1000 };
  assert.deepEqual(pickBetaReminders([fresh, old], {}, now).map((x) => x.request.id), [2]);
  const state = { betaReminders: { "beta:2:2026-12-15": "2026-12-15" } };
  assert.equal(pickBetaReminders([old], state, now).length, 0);
  assert.match(formatBetaReminder(old, 13), /Заявка на бету №2 ждёт 13 ч/);
});

test("воронка: строки про заявки добавляются, когда есть статистика", () => {
  const stats = { sinceMs: 0, events: {}, accountsWithDeliveredTask: 0, accountsWithSecondTask: 0, medianMsToFirstDelivered: null };
  const msg = formatFunnelMessage(stats, 7, new Date("2026-12-15T09:00:00Z"), { pending: 2, requests: 5, approved: 3 });
  assert.match(msg, /Заявки на бету за 7 дн.: новых 5, ждут решения 2, одобрено 3/);
  assert.doesNotMatch(formatFunnelMessage(stats, 7, new Date("2026-12-15T09:00:00Z")), /Заявки на бету/);
});

test("воронка: тихий сторож попадает строкой только когда были автозамены", () => {
  const stats = { sinceMs: 0, events: {}, accountsWithDeliveredTask: 0, accountsWithSecondTask: 0, medianMsToFirstDelivered: null };
  const date = new Date("2026-12-15T09:00:00Z");
  const one = formatFunnelMessage(stats, 7, date, undefined, ["y → x"]);
  assert.match(one, /Сторож моделей за сутки: 1 автозамена — y → x/);
  const many = formatFunnelMessage(stats, 7, date, undefined, ["a → b", "c → d", "e → f", "g → h"]);
  assert.match(many, /4 автозамены — a → b; c → d; e → f …/);
  assert.doesNotMatch(formatFunnelMessage(stats, 7, date, undefined, []), /Сторож моделей/);
});
