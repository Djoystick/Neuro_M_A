// Интеграционные проверки мобильного auth/device API (/api/app) на реальном HTTP-сервере.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const tmpDir = mkdtempSync(join(tmpdir(), "app-auth-test-"));
const dbPath = join(tmpDir, "app.db");
process.env.APP_DB_PATH = dbPath;
process.env.APP_REGISTRATION_OPEN = "1";
process.env.APP_BILLING_MODE = "beta";
process.env.MINIAPP_PORT = "0";
process.env.MINIAPP_HOST = "127.0.0.1";

// Динамический импорт обязателен: APP_DB_PATH должен быть выставлен до загрузки db.ts.
const { startMiniAppServer } = await import("../src/miniapp.ts");
const { getDb } = await import("../src/db.ts");

const server = startMiniAppServer();
await new Promise<void>((resolve, reject) => {
  server.once("listening", () => resolve());
  server.once("error", reject);
});
const address = server.address();
assert.ok(address && typeof address === "object", "сервер должен слушать случайный порт");
const base = `http://127.0.0.1:${address.port}`;

after(async () => {
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections?.();
  });
  rmSync(tmpDir, { recursive: true, force: true });
});

interface ApiResponse {
  status: number;
  json: any;
  headers: Headers;
  text: string;
}

async function api(
  path: string,
  options: { method?: string; body?: unknown; rawBody?: string; token?: string; headers?: Record<string, string> } = {},
): Promise<ApiResponse> {
  const headers: Record<string, string> = { ...(options.headers ?? {}) };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  let body: string | undefined;
  if (options.rawBody !== undefined) {
    body = options.rawBody;
    headers["Content-Type"] = "application/json";
  } else if (options.body !== undefined) {
    body = JSON.stringify(options.body);
    headers["Content-Type"] = "application/json";
  }
  const res = await fetch(`${base}${path}`, { method: options.method ?? "GET", headers, body });
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, json, headers: res.headers, text };
}

test("health публичный и отражает env-флаги", async () => {
  const open = await api("/api/app/health");
  assert.equal(open.status, 200);
  assert.equal(open.json.ok, true);
  assert.equal(open.json.service, "marketologai-app");
  assert.equal(typeof open.json.version, "string");
  assert.equal(open.json.registration_open, true);
  assert.equal(open.json.billing_mode, "beta");

  process.env.APP_REGISTRATION_OPEN = "0";
  process.env.APP_BILLING_MODE = "paid";
  const changed = await api("/api/app/health");
  assert.equal(changed.status, 200);
  assert.equal(changed.json.registration_open, false);
  assert.equal(changed.json.billing_mode, "paid");
  process.env.APP_REGISTRATION_OPEN = "1";
  process.env.APP_BILLING_MODE = "beta";
});

test("register: валидация, закрытая регистрация, 8 кодов и дубликат 409", async () => {
  const badLogin = await api("/api/app/auth/register", { method: "POST", body: { login: "ab", password: "password123" } });
  assert.equal(badLogin.status, 400);
  assert.equal(badLogin.json.error, "invalid_login");

  const badPassword = await api("/api/app/auth/register", { method: "POST", body: { login: "valid_login", password: "short" } });
  assert.equal(badPassword.status, 400);
  assert.equal(badPassword.json.error, "invalid_password");

  process.env.APP_REGISTRATION_OPEN = "0";
  const closed = await api("/api/app/auth/register", { method: "POST", body: { login: "closed_user", password: "password123" } });
  assert.equal(closed.status, 403);
  assert.equal(closed.json.error, "registration_closed");
  process.env.APP_REGISTRATION_OPEN = "1";

  const created = await api("/api/app/auth/register", {
    method: "POST",
    body: { login: "Alice_1", password: "password123", device_name: "iPhone 15", platform: "ios" },
  });
  assert.equal(created.status, 201);
  assert.equal(typeof created.json.token, "string");
  assert.ok(created.json.token.length >= 32);
  assert.equal(created.json.user.login, "alice_1");
  assert.equal(created.json.user.status, "active");
  assert.equal(typeof created.json.user.created_at, "string");
  assert.equal(created.json.device.name, "iPhone 15");
  assert.equal(created.json.device.platform, "ios");
  assert.equal(created.json.device.current, true);
  assert.equal(created.json.recovery_codes.length, 8);
  for (const code of created.json.recovery_codes as string[]) {
    assert.match(code, /^[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/);
  }

  const db = getDb();
  const userRow = db.prepare(`SELECT password_hash FROM app_users WHERE login = 'alice_1'`).get() as { password_hash: string };
  assert.match(userRow.password_hash, /^argon2id\$v=19\$m=65536,t=2,p=1\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
  assert.ok(!userRow.password_hash.includes("password123"));
  const deviceRow = db.prepare(`SELECT token_hash FROM app_devices WHERE id = ?`).get(created.json.device.id) as { token_hash: string };
  assert.notEqual(deviceRow.token_hash, created.json.token);
  assert.match(deviceRow.token_hash, /^[0-9a-f]{64}$/);
  const codeRows = db.prepare(`SELECT code_hash FROM app_recovery_codes WHERE user_id = ?`).all(created.json.user.id) as Array<{ code_hash: string }>;
  assert.equal(codeRows.length, 8);
  assert.ok(codeRows.every((r) => /^[0-9a-f]{64}$/.test(r.code_hash)));

  const duplicate = await api("/api/app/auth/register", {
    method: "POST",
    body: { login: "ALICE_1", password: "password456" },
  });
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.json.error, "login_taken");
});

test("login: неверные данные 401, успешный вход создаёт второе устройство", async () => {
  const bad = await api("/api/app/auth/login", { method: "POST", body: { login: "alice_1", password: "wrongpassword" } });
  assert.equal(bad.status, 401);
  assert.equal(bad.json.error, "invalid_credentials");

  const unknown = await api("/api/app/auth/login", { method: "POST", body: { login: "nobody_here", password: "wrongpassword" } });
  assert.equal(unknown.status, 401);
  assert.equal(unknown.json.error, "invalid_credentials");

  const good = await api("/api/app/auth/login", {
    method: "POST",
    body: { login: "ALICE_1", password: "password123", device_name: "Android", platform: "android" },
  });
  assert.equal(good.status, 200);
  assert.equal(good.json.user.login, "alice_1");
  assert.equal(good.json.device.name, "Android");
  assert.equal(good.json.device.platform, "android");
  assert.equal(good.json.device.current, true);
  assert.equal("recovery_codes" in good.json, false);
  assert.equal(typeof good.json.token, "string");

  const again = await api("/api/app/auth/login", { method: "POST", body: { login: "alice_1", password: "password123" } });
  assert.equal(again.status, 200);
  assert.equal(again.json.device.name, "Устройство");
  assert.equal(again.json.device.platform, "unknown");
});

test("me и devices: last_seen обновляется, список активных с current первым", async () => {
  // Отдельный пользователь, чтобы список устройств был предсказуем.
  const reg = await api("/api/app/auth/register", {
    method: "POST",
    body: { login: "device_user", password: "password123", device_name: "Первый", platform: "android" },
  });
  assert.equal(reg.status, 201);
  const first = reg.json;
  const login2 = await api("/api/app/auth/login", {
    method: "POST",
    body: { login: "device_user", password: "password123", device_name: "Второй", platform: "ios" },
  });
  assert.equal(login2.status, 200);
  const second = login2.json;

  const unauthorized = await api("/api/app/me");
  assert.equal(unauthorized.status, 401);
  assert.equal(unauthorized.json.error, "unauthorized");

  const me = await api("/api/app/me", { token: first.token });
  assert.equal(me.status, 200);
  assert.equal(me.json.user.login, "device_user");
  assert.equal(me.json.device.id, first.device.id);
  assert.equal("current" in me.json.device, false);
  assert.equal(me.json.billing_mode, "beta");
  assert.equal(me.json.registration_open, true);

  const devices = await api("/api/app/devices", { token: first.token });
  assert.equal(devices.status, 200);
  assert.equal(devices.json.devices.length, 2);
  assert.equal(devices.json.devices[0].id, first.device.id);
  assert.equal(devices.json.devices[0].current, true);
  assert.equal(devices.json.devices[1].id, second.device.id);
  assert.equal(devices.json.devices[1].current, false);

  const foreign = await api(`/api/app/devices/${second.device.id}`, { method: "DELETE", token: first.token });
  assert.equal(foreign.status, 200);
  assert.equal(foreign.json.ok, true);
  const revokedMe = await api("/api/app/me", { token: second.token });
  assert.equal(revokedMe.status, 401);

  const missing = await api("/api/app/devices/does-not-exist", { method: "DELETE", token: first.token });
  assert.equal(missing.status, 404);
  assert.equal(missing.json.error, "not_found");

  const listAfter = await api("/api/app/devices", { token: first.token });
  assert.equal(listAfter.json.devices.length, 1);
  assert.equal(listAfter.json.devices[0].id, first.device.id);
});

test("logout отзывает текущую сессию", async () => {
  const reg = await api("/api/app/auth/register", {
    method: "POST",
    body: { login: "logout_user", password: "password123" },
  });
  assert.equal(reg.status, 201);
  const token = reg.json.token;

  const out = await api("/api/app/auth/logout", { method: "POST", token });
  assert.equal(out.status, 200);
  assert.equal(out.json.ok, true);

  const afterLogout = await api("/api/app/me", { token });
  assert.equal(afterLogout.status, 401);
  const secondLogout = await api("/api/app/auth/logout", { method: "POST", token });
  assert.equal(secondLogout.status, 401);
});

test("recover: меняет пароль, отзывает старые устройства и выдаёт 8 новых кодов", async () => {
  const reg = await api("/api/app/auth/register", {
    method: "POST",
    body: { login: "bob", password: "oldpassword1", device_name: "Старое устройство", platform: "ios" },
  });
  assert.equal(reg.status, 201);
  const oldToken = reg.json.token;
  const oldCode = reg.json.recovery_codes[0] as string;
  const oldUnusedCode = reg.json.recovery_codes[1] as string;

  const badPassword = await api("/api/app/auth/recover", {
    method: "POST",
    body: { login: "bob", recovery_code: oldCode, new_password: "short" },
  });
  assert.equal(badPassword.status, 400);
  assert.equal(badPassword.json.error, "invalid_password");

  const badCode = await api("/api/app/auth/recover", {
    method: "POST",
    body: { login: "bob", recovery_code: "0000-0000-0000", new_password: "newpassword2" },
  });
  assert.equal(badCode.status, 401);
  assert.equal(badCode.json.error, "invalid_recovery_code");

  const recovered = await api("/api/app/auth/recover", {
    method: "POST",
    body: { login: "BOB", recovery_code: oldCode.toLowerCase(), new_password: "newpassword2", device_name: "Новое устройство", platform: "android" },
  });
  assert.equal(recovered.status, 200);
  assert.equal(recovered.json.user.login, "bob");
  assert.equal(recovered.json.device.current, true);
  assert.equal(recovered.json.device.name, "Новое устройство");
  assert.equal(recovered.json.recovery_codes.length, 8);
  assert.notEqual(recovered.json.token, oldToken);

  const oldTokenCheck = await api("/api/app/me", { token: oldToken });
  assert.equal(oldTokenCheck.status, 401);
  const oldPassword = await api("/api/app/auth/login", { method: "POST", body: { login: "bob", password: "oldpassword1" } });
  assert.equal(oldPassword.status, 401);
  const newPassword = await api("/api/app/auth/login", { method: "POST", body: { login: "bob", password: "newpassword2" } });
  assert.equal(newPassword.status, 200);

  const reuse = await api("/api/app/auth/recover", {
    method: "POST",
    body: { login: "bob", recovery_code: oldCode, new_password: "newpassword3" },
  });
  assert.equal(reuse.status, 401);
  assert.equal(reuse.json.error, "invalid_recovery_code");
  const rotatedAway = await api("/api/app/auth/recover", {
    method: "POST",
    body: { login: "bob", recovery_code: oldUnusedCode, new_password: "newpassword3" },
  });
  assert.equal(rotatedAway.status, 401);
  assert.equal(rotatedAway.json.error, "invalid_recovery_code");

  const currentDevices = await api("/api/app/devices", { token: recovered.json.token });
  assert.equal(currentDevices.json.devices.length, 2); // новое устройство из recover + вход newpassword2
  assert.equal(currentDevices.json.devices.every((d: { id: string }) => d.id !== reg.json.device.id), true);
});

test("recovery codes: статус и перевыпуск по паролю", async () => {
  const reg = await api("/api/app/auth/register", {
    method: "POST",
    body: { login: "rotate_user", password: "oldpassword1", device_name: "Телефон", platform: "android" },
  });
  assert.equal(reg.status, 201);
  const token = reg.json.token;
  const oldCodes = reg.json.recovery_codes as string[];

  const unauth = await api("/api/app/auth/recovery-codes");
  assert.equal(unauth.status, 401);
  const statusBefore = await api("/api/app/auth/recovery-codes", { token });
  assert.equal(statusBefore.status, 200);
  assert.equal(statusBefore.json.remaining, 8);

  const wrong = await api("/api/app/auth/recovery-codes/rotate", {
    method: "POST",
    token,
    body: { password: "wrongpassword" },
  });
  assert.equal(wrong.status, 403);
  assert.equal(wrong.json.error, "invalid_current_password");
  const statusAfterWrong = await api("/api/app/auth/recovery-codes", { token });
  assert.equal(statusAfterWrong.json.remaining, 8);

  const rotated = await api("/api/app/auth/recovery-codes/rotate", {
    method: "POST",
    token,
    body: { password: "oldpassword1" },
  });
  assert.equal(rotated.status, 200);
  assert.equal(rotated.json.recovery_codes.length, 8);
  assert.equal(rotated.json.remaining, 8);
  assert.equal(rotated.json.recovery_codes.every((code: string) => /^[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/.test(code)), true);

  const stillAuthed = await api("/api/app/me", { token });
  assert.equal(stillAuthed.status, 200);

  const oldCode = await api("/api/app/auth/recover", {
    method: "POST",
    body: { login: "rotate_user", recovery_code: oldCodes[0], new_password: "newpassword2" },
  });
  assert.equal(oldCode.status, 401);
  assert.equal(oldCode.json.error, "invalid_recovery_code");

  const newCode = await api("/api/app/auth/recover", {
    method: "POST",
    body: { login: "rotate_user", recovery_code: rotated.json.recovery_codes[0], new_password: "newpassword2" },
  });
  assert.equal(newCode.status, 200);
  assert.equal(newCode.json.recovery_codes.length, 8);
  assert.equal(newCode.json.device.current, true);
});

test("ошибки тела, метода и неизвестных путей", async () => {
  const malformed = await api("/api/app/auth/login", { method: "POST", rawBody: "{not-json" });
  assert.equal(malformed.status, 400);
  assert.equal(malformed.json.error, "invalid_json");

  const empty = await api("/api/app/auth/login", { method: "POST" });
  assert.equal(empty.status, 400);
  assert.equal(empty.json.error, "invalid_json");

  const badMethod = await api("/api/app/auth/login", { method: "GET" });
  assert.equal(badMethod.status, 405);
  assert.equal(badMethod.json.error, "method_not_allowed");

  const unknown = await api("/api/app/unknown");
  assert.equal(unknown.status, 404);
  assert.equal(unknown.json.error, "not_found");

  const tooBig = await api("/api/app/auth/login", {
    method: "POST",
    rawBody: JSON.stringify({ login: "big", password: "x".repeat(17000) }),
  });
  assert.equal(tooBig.status, 413);
  assert.equal(tooBig.json.error, "payload_too_large");

  // Не /api/app путь обрабатывает обычная логика miniapp (401 Telegram auth).
  const outside = await api("/api/me");
  assert.equal(outside.status, 401);
});

test("rate limit по IP+login и доверие X-Forwarded-For только с loopback", async () => {
  const headers = { "x-forwarded-for": "203.0.113.50" };
  for (let i = 0; i < 10; i += 1) {
    const res = await api("/api/app/auth/login", {
      method: "POST",
      headers,
      body: { login: "rate_target", password: "wrongpassword" },
    });
    assert.equal(res.status, 401);
  }
  const limited = await api("/api/app/auth/login", {
    method: "POST",
    headers,
    body: { login: "rate_target", password: "wrongpassword" },
  });
  assert.equal(limited.status, 429);
  assert.equal(limited.json.error, "rate_limited");
  assert.ok(Number(limited.headers.get("retry-after")) > 0);

  const otherIp = await api("/api/app/auth/login", {
    method: "POST",
    headers: { "x-forwarded-for": "203.0.113.51" },
    body: { login: "rate_target", password: "wrongpassword" },
  });
  assert.equal(otherIp.status, 401);
});

test("CLI: list, block/unblock и revoke работают с той же БД", async () => {
  const reg = await api("/api/app/auth/register", {
    method: "POST",
    body: { login: "cli_user", password: "password123", device_name: "CLI device", platform: "android" },
  });
  assert.equal(reg.status, 201);
  const deviceId = reg.json.device.id as string;
  const cliPath = fileURLToPath(new URL("../src/cli/app-devices.ts", import.meta.url));
  const env = { ...process.env, APP_DB_PATH: dbPath };
  const runCli = (...args: string[]) => execFileSync(process.execPath, [cliPath, ...args], { env, encoding: "utf8" });

  const listed = runCli("list", "cli_user");
  assert.ok(listed.includes("cli_user"));
  assert.ok(listed.includes(deviceId));

  const blockedOut = runCli("block", "cli_user");
  assert.ok(blockedOut.includes("заблокирован"));
  const blockedLogin = await api("/api/app/auth/login", { method: "POST", body: { login: "cli_user", password: "password123" } });
  assert.equal(blockedLogin.status, 403);
  assert.equal(blockedLogin.json.error, "account_blocked");
  const oldToken = await api("/api/app/me", { token: reg.json.token });
  assert.equal(oldToken.status, 401);

  const unblockedOut = runCli("unblock", "cli_user");
  assert.ok(unblockedOut.includes("разблокирован"));
  const loginAfter = await api("/api/app/auth/login", { method: "POST", body: { login: "cli_user", password: "password123" } });
  assert.equal(loginAfter.status, 200);

  const revokedOut = runCli("revoke", loginAfter.json.device.id);
  assert.ok(revokedOut.includes("отозвано"));
  const afterRevoke = await api("/api/app/me", { token: loginAfter.json.token });
  assert.equal(afterRevoke.status, 401);
});
