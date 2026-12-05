// Интеграционный тест прав пульта: владелец видит и меняет глобальные настройки,
// обычный пользователь — только личные. Сервер поднимается на тестовой БД,
// сессии выдаются напрямую (issueSession) — подпись Telegram тут не тестируется,
// она покрыта в miniapp-auth.test.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rmSync } from "node:fs";

const TEST_DB = "data/test-pult-rights.db";
for (const suffix of ["", "-journal", "-wal", "-shm"]) rmSync(TEST_DB + suffix, { force: true });
process.env.APP_DB_PATH = TEST_DB;
process.env.MINIAPP_PORT = "8798";
process.env.MINIAPP_HOST = "127.0.0.1";
process.env.LEAD_BOT_TOKEN = "123456:TEST";
process.env.FREE_USER_DAILY = "15";
process.env.GLOBAL_DAILY_LIMIT = "300";
delete process.env.MINIAPP_DEV; // важна реальная авторизация, dev-режим выключаем

const OWNER = { id: 6208918931, first_name: "Владелец", username: "owner" };
const USER = { id: 555000111, first_name: "Иван", username: "ivan" };

const { startMiniAppServer, issueSession } = await import("../src/miniapp.ts");
const { setClient } = await import("../src/clients.ts");
const { ensureOwnedAccount } = await import("../src/accounts.ts");

const server = startMiniAppServer();
test.after(async () => {
  await new Promise<void>((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
});
await new Promise((r) => server.listening ? r(null) : server.once("listening", r));
const base = "http://127.0.0.1:8798";

const ownerToken = issueSession(OWNER);
const userToken = issueSession(USER);

async function call(path: string, method = "GET", token?: string, body?: unknown): Promise<{ status: number; json: any }> {
  const headers: Record<string, string> = {};
  if (token) headers["X-Pult-Token"] = token;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const r = await fetch(base + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  let json: any = null;
  try { json = await r.json(); } catch { /* не JSON */ }
  return { status: r.status, json };
}

const ownerAccount = ensureOwnedAccount(OWNER);
const ownerClient = setClient({ accountId: ownerAccount.id, chatId: -1006060760534, threadId: 201 }, { name: "Тест-клиент", business: "Пекарня", region: "Самара", tone: "тёплый", notes: "секретная заметка владельца" }, OWNER.id);

test("без токена API закрыт", async () => {
  const r = await call("/api/me/dashboard");
  assert.equal(r.status, 401);
});

test("владелец: admin dashboard с моделями", async () => {
  const r = await call("/api/admin/dashboard", "GET", ownerToken);
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(r.json.models) && r.json.models.length > 0);
});

test("владелец: видит заметки клиентов", async () => {
  const r = await call("/api/admin/clients", "GET", ownerToken);
  assert.equal(r.status, 200);
  assert.equal(r.json.clients[0].notes, "секретная заметка владельца");
});

test("владелец: глобальные настройки читаются и пишутся", async () => {
  const get = await call("/api/admin/settings", "GET", ownerToken);
  assert.equal(get.status, 200);
  assert.ok(get.json.settings.limits);
  const put = await call("/api/admin/settings", "PUT", ownerToken, { limits: { goal_per_day: 7 } });
  assert.equal(put.status, 200);
  assert.equal(put.json.settings.limits.goal_per_day, 7);
});

test("пользователь: dashboard без моделей и без глобального бюджета", async () => {
  const r = await call("/api/me/dashboard", "GET", userToken);
  assert.equal(r.status, 200);
  for (const k of ["version", "commit", "models", "limits", "usage_today", "recent_tasks", "clients"]) assert.equal(k in r.json, false, k);
  assert.ok(r.json.personal);
  assert.ok(typeof r.json.personal.used_today === "number");
});

test("пользователь: админское досье проекта не доступно", async () => {
  const r = await call("/api/admin/clients", "GET", userToken);
  assert.equal(r.status, 403);
});

test("пользователь: общий usage закрыт", async () => {
  const r = await call("/api/admin/usage?days=30", "GET", userToken);
  assert.equal(r.status, 403);
});

test("пользователь: глобальные настройки недоступны ни на чтение, ни на запись", async () => {
  const get = await call("/api/admin/settings", "GET", userToken);
  assert.equal(get.status, 403);
  const put = await call("/api/admin/settings", "PUT", userToken, { limits: { goal_per_day: 999 } });
  assert.equal(put.status, 403);
  const reset = await call("/api/admin/limits/reset", "POST", userToken);
  assert.equal(reset.status, 403);
  const clear = await call("/api/admin/cache/clear", "POST", userToken);
  assert.equal(clear.status, 403);
});

test("пользователь: не может править чужое досье, своё создаёт и правит", async () => {
  const put = await call(`/api/admin/clients/${ownerClient.id}`, "PUT", userToken, { name: "Взлом", business: "x", region: "x", tone: "x" });
  assert.equal(put.status, 403);
  const del = await call(`/api/admin/clients/${ownerClient.id}`, "DELETE", userToken);
  assert.equal(del.status, 403);
  const mine = await call("/api/me/clients", "GET", userToken);
  assert.equal(mine.status, 200);
  assert.deepEqual(mine.json.clients, []);
  const putForeign = await call(`/api/me/clients/${ownerClient.id}`, "PUT", userToken, { name: "Взлом", business: "x" });
  assert.equal(putForeign.status, 404);
  const created = await call("/api/me/clients", "POST", userToken, { name: "Мой клиент", business: "Студия", region: "Москва", site: "example.ru", contacts: "+7 900", tone: "тёплый", notes: "моя заметка" });
  assert.equal(created.status, 201);
  assert.equal(created.json.client.notes, "моя заметка");
  assert.equal(created.json.client.completeness.filled, 7);
  const ownerMine = await call("/api/me/clients", "GET", ownerToken);
  assert.equal(ownerMine.json.clients.some((c: any) => c.name === "Мой клиент"), false);
});

test("пользователь: личные настройки читаются и пишутся", async () => {
  const get = await call("/api/me/settings", "GET", userToken);
  assert.equal(get.status, 200);
  assert.equal(get.json.settings.display_name, "Иван");
  assert.equal(get.json.settings.appearance, "system");
  assert.equal(get.json.is_owner, false);
  const put = await call("/api/me/settings", "PUT", userToken, { display_name: "Ваня", appearance: "dark"});
  assert.equal(put.status, 200);
  assert.equal(put.json.settings.display_name, "Ваня");
  assert.equal(put.json.settings.appearance, "dark");
  // чужие настройки он не задел
  const ownerMe = await call("/api/me/settings", "GET", ownerToken);
  assert.notEqual(ownerMe.json.settings.display_name, "Ваня");
});

test("пользователь: недопустимые значения личных настроек отвергаются", async () => {
  const put = await call("/api/me/settings", "PUT", userToken, { appearance: "neon" });
  assert.equal(put.status, 400);
  const put2 = await call("/api/me/settings", "PUT", userToken, { language: "de" });
  assert.equal(put2.status, 400);
});

test("пользователь: личные настройки не принимают неизвестные административные поля", async () => {
  const put = await call("/api/me/settings", "PUT", userToken, { global_daily_limit: 1, mode: "open", owner_id: 555000111, admin_users: [555000111] });
  assert.equal(put.status, 400);
  assert.match(put.json.detail, /нельзя менять/);
  const get = await call("/api/admin/settings", "GET", ownerToken);
  assert.equal(get.json.settings.limits.global_daily_limit, 300);
});

test("пользователь: личный расход считается и не раскрывает чужие лимиты", async () => {
  const r = await call("/api/me/dashboard", "GET", userToken);
  assert.equal(r.json.personal.limit, 15);
  assert.ok(r.json.personal.left >= 0);
  assert.equal("limits" in r.json, false);
});