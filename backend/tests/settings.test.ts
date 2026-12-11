// Тесты настроек пульта: валидация ввода, сохранение секций, влияние на лимиты.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rmSync } from "node:fs";

const TEST_DB = "data/test-settings.db";
for (const suffix of ["", "-journal", "-wal", "-shm"]) rmSync(TEST_DB + suffix, { force: true });
process.env.APP_DB_PATH = TEST_DB;
process.env.FREE_USER_DAILY = "15";
process.env.GLOBAL_DAILY_LIMIT = "300";

const { defaultSettings, getSettings, validateSettings, updateSettings, resetSettings, getStoredSection, getUserSettings, updateUserSettings, validateUserSettings } = await import("../src/settings.ts");

test("умолчания берутся из .env", () => {
  const d = defaultSettings();
  assert.equal(d.limits.free_user_daily, 15);
  assert.equal(d.limits.global_daily_limit, 300);
  assert.equal(d.limits.goal_per_day, 3);
  assert.equal(d.access.mode, "allowlist");
  assert.deepEqual(d.access.allowed_chats, [-1006060760534]);
});

test("валидация: лимиты принимают целые и отвергают мусор", () => {
  const ok = validateSettings({ limits: { free_user_daily: 20, global_daily_limit: 500, goal_per_day: 5, brief_per_day: 12 } });
  assert.equal(ok.limits?.free_user_daily, 20);
  assert.throws(() => validateSettings({ limits: { free_user_daily: -1 } }), /Лимит на человека/);
  assert.throws(() => validateSettings({ limits: { goal_per_day: 1.5 } }), /Лимит \/goal/);
});

test("валидация: режим доступа только open или allowlist", () => {
  assert.equal(validateSettings({ access: { mode: "allowlist" } }).access?.mode, "allowlist");
  assert.throws(() => validateSettings({ access: { mode: "closed" } }), /Режим доступа/);
});

test("валидация: allowlist чатов принимает числовые id, список админов закрыт", () => {
  const r = validateSettings({ access: { allowed_chats: [-1006060760534, 42] } });
  assert.deepEqual(r.access?.allowed_chats, [-1006060760534, 42]);
  assert.throws(() => validateSettings({ access: { admin_users: [123] } }), /только вручную владельцем/);
});

test("валидация: время отчёта в формате ЧЧ:ММ", () => {
  assert.equal(validateSettings({ notify: { time: "09:30" } }).notify?.time, "09:30");
  assert.throws(() => validateSettings({ notify: { time: "25:00" } }), /формат ЧЧ:ММ/);
});

test("валидация: TTL кэша в пределах 0–720 часов", () => {
  assert.equal(validateSettings({ cache: { ttl_hours: 0 } }).cache?.ttl_hours, 0);
  assert.throws(() => validateSettings({ cache: { ttl_hours: 1000 } }), /TTL кэша/);
});

test("сохранение секции и чтение без умолчаний", () => {
  updateSettings({ limits: { free_user_daily: 42 } });
  assert.equal(getSettings(true).limits.free_user_daily, 42);
  assert.equal(getStoredSection("limits")?.free_user_daily, 42);
  // несохранённая секция остаётся null — она не должна перекрывать файл доступа
  assert.equal(getStoredSection("notify"), null);
});

test("сброс возвращает значения из .env", () => {
  updateSettings({ limits: { free_user_daily: 1 } });
  resetSettings();
  assert.equal(getSettings(true).limits.free_user_daily, 15);
  assert.equal(getStoredSection("limits"), null);
});

test("личные настройки выдачи бота сохраняются и валидируются", () => {
  assert.equal(getUserSettings(777).result_detail, "short");
  const saved = updateUserSettings(777, { result_detail: "full", show_how: false, report_file: false });
  assert.equal(saved.result_detail, "full");
  assert.equal(saved.show_how, false);
  assert.equal(saved.report_file, false);
  assert.equal(getUserSettings(777).result_detail, "full");
  assert.throws(() => validateUserSettings({ result_detail: "huge" }), /short или full/);
});