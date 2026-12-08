// Токен-лимиты: учёт usage по аккаунту, предпроверка бюджетов и валидация настроек.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rmSync } from "node:fs";

const TEST_DB = "data/test-token-limits.db";
for (const suffix of ["", "-journal", "-wal", "-shm"]) rmSync(TEST_DB + suffix, { force: true });
process.env.APP_DB_PATH = TEST_DB;
const { validateSettings, updateSettings } = await import("../src/settings.ts");
const { logUsage } = await import("../src/db.ts");
const { checkTokenBudgets } = await import("../src/rate.ts");

test("токен-лимиты: дефолты бесплатного тарифа заданы", () => {
  const v = validateSettings({ limits: {} });
  assert.equal(v.limits?.user_tokens_daily, 60000);
  assert.equal(v.limits?.user_tokens_monthly, 3000000);
  assert.equal(v.limits?.global_tokens_daily, 1500000);
  assert.equal(v.limits?.global_tokens_monthly, 1500000000);
});

test("токен-лимиты: диапазоны валидируются", () => {
  assert.throws(() => validateSettings({ limits: { user_tokens_daily: -1 } }), /Токены на человека в сутки/);
  assert.throws(() => validateSettings({ limits: { global_tokens_monthly: 2000000001 } }), /Глобальные токены в месяц/);
});

test("checkTokenBudgets: исчерпавший аккаунт блокируется, другой — нет", () => {
  updateSettings({ limits: { user_tokens_daily: 1000, user_tokens_monthly: 100000, global_tokens_daily: 1000000, global_tokens_monthly: 30000000 } });
  logUsage("writing", "test-model", undefined, { total_tokens: 1000 }, false, { accountId: 42, userId: 7, threadId: 7 });
  assert.equal(checkTokenBudgets(42).ok, false);
  assert.equal(checkTokenBudgets(43).ok, true);
});
