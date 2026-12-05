// Разделение 0.7.0: пульт пользователя (/api/me/*) и админка владельца (/api/admin/*).
// Пользователь и админ штата не получают инфраструктуру даже прямым запросом.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rmSync } from "node:fs";

const TEST_DB = "data/test-pult-split.db";
for (const suffix of ["", "-journal", "-wal", "-shm"]) rmSync(TEST_DB + suffix, { force: true });
process.env.APP_DB_PATH = TEST_DB;
process.env.MINIAPP_PORT = "8799";
process.env.MINIAPP_HOST = "127.0.0.1";
process.env.LEAD_BOT_TOKEN = "123456:TEST";
delete process.env.MINIAPP_DEV;
delete process.env.OWNER_TG_ID;

const OWNER = { id: 6208918931, first_name: "Владелец" };
const STAFF_ADMIN = { id: 928062673, first_name: "Светлана" };
const USER = { id: 555000222, first_name: "Иван" };

const { startMiniAppServer, issueSession, issueLoginCode, isProjectOwner } = await import("../src/miniapp.ts");
const { setClient } = await import("../src/clients.ts");
const { ensureOwnedAccount, ensureMembership } = await import("../src/accounts.ts");

const server = startMiniAppServer();
test.after(async () => {
  await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
});
await new Promise((r) => (server.listening ? r(null) : server.once("listening", r)));
const base = "http://127.0.0.1:8799";
const ownerToken = issueSession(OWNER);
const adminToken = issueSession(STAFF_ADMIN);
const userToken = issueSession(USER);

async function call(path: string, token?: string): Promise<{ status: number; json: any; text: string }> {
  const headers: Record<string, string> = {};
  if (token) headers["X-Pult-Token"] = token;
  const r = await fetch(base + path, { headers });
  const text = await r.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* HTML */ }
  return { status: r.status, json, text };
}

const ownerAccount = ensureOwnedAccount(OWNER);
ensureMembership(ownerAccount.id, STAFF_ADMIN, "member");
setClient({ accountId: ownerAccount.id, chatId: -1006060760534, threadId: 301 }, { name: "Клиент-тест", business: "Кофейня", region: "Казань", tone: "дружелюбный", notes: "заметка только владельца" }, OWNER.id);

const ADMIN_ENDPOINTS = ["/api/admin/dashboard", "/api/admin/usage", "/api/admin/clients", "/api/admin/diagnostics", "/api/admin/settings"];

test("пользователь: /api/admin/* закрыт 403", async () => {
  for (const p of ADMIN_ENDPOINTS) assert.equal((await call(p, userToken)).status, 403, p);
});

test("админ штата: /api/admin/* тоже закрыт 403", async () => {
  for (const p of ADMIN_ENDPOINTS) assert.equal((await call(p, adminToken)).status, 403, p);
});

test("владелец: /api/admin/* открыт", async () => {
  for (const p of ADMIN_ENDPOINTS) assert.equal((await call(p, ownerToken)).status, 200, p);
});

test("пользователь: dashboard без версии, моделей и глобального бюджета", async () => {
  const r = await call("/api/me/dashboard", userToken);
  assert.equal(r.status, 200);
  for (const k of ["version", "commit", "models", "limits", "usage_today", "recent_tasks"]) assert.equal(k in r.json, false, k);
  assert.ok(r.json.personal);
});

test("пользователь: сотрудники без слотов, но с tier и ценой (preview-магазин)", async () => {
  const r = await call("/api/me/employees", userToken);
  assert.equal(r.status, 200);
  for (const e of r.json.employees) {
    assert.equal("slot" in e, false, "slot");
    assert.equal("tier" in e, true, "tier");
    assert.equal("price_usd" in e, true, "price_usd");
    assert.equal("available" in e, true, "available");
  }
});

test("пользователь: чужие клиенты не видны", async () => {
  const r = await call("/api/me/clients", userToken);
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.clients, []);
  assert.equal(r.text.includes("заметка только владельца"), false);
});

test("участник аккаунта: видит клиентов своего аккаунта", async () => {
  const r = await call("/api/me/clients", adminToken);
  assert.equal(r.status, 200);
  assert.ok(r.json.clients.some((c: any) => c.name === "Клиент-тест"));
});

test("владелец: в админке видит заметки", async () => {
  const r = await call("/api/admin/clients", ownerToken);
  assert.ok(r.json.clients.some((c: any) => c.notes === "заметка только владельца"));
});

test("usage: период нормализуется к 1/7/30", async () => {
  assert.equal((await call("/api/admin/usage?days=30", ownerToken)).json.days, 30);
  assert.equal((await call("/api/admin/usage?days=999", ownerToken)).json.days, 7);
});

test("/admin ссылка входа только на /admin, прочие пути — на корень", () => {
  assert.match(issueLoginCode(OWNER, "/admin").url, /\/admin\?token=/);
  assert.doesNotMatch(issueLoginCode(OWNER, "/evil").url, /evil/);
});

test("isProjectOwner: только владелец, админ штата — нет", () => {
  assert.equal(isProjectOwner(OWNER.id), true);
  assert.equal(isProjectOwner(STAFF_ADMIN.id), false);
});
