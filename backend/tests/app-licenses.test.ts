// Платный контур мобильного приложения: код лицензии, устройства, 402-гейт и подпись доступа.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tmpDir = mkdtempSync(join(tmpdir(), "app-licenses-test-"));
process.env.APP_DB_PATH = join(tmpDir, "app.db");
process.env.APP_REGISTRATION_OPEN = "1";
process.env.APP_BILLING_MODE = "paid";
process.env.NTFY_BASE_URL = "off";
process.env.MINIAPP_PORT = "0";
process.env.MINIAPP_HOST = "127.0.0.1";

const { startMiniAppServer } = await import("../src/miniapp.ts");
const {
  generateLicenseCode,
  listLicenseOverview,
  revokeLicenseCode,
  verifyAccessToken,
} = await import("../src/app-licenses.ts");
const { getDb } = await import("../src/db.ts");

const server = startMiniAppServer();
await new Promise<void>((resolve, reject) => {
  server.once("listening", () => resolve());
  server.once("error", reject);
});
const address = server.address();
assert.ok(address && typeof address === "object");
const base = `http://127.0.0.1:${address.port}`;

after(async () => {
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections?.();
  });
  rmSync(tmpDir, { recursive: true, force: true });
});

type JsonObject = Record<string, unknown>;

function parseJsonObject(text: string): JsonObject | null {
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
    return parsed as JsonObject;
  } catch {
    return null;
  }
}

async function api(
  path: string,
  options: { method?: string; body?: unknown; token?: string } = {},
): Promise<{ status: number; json: JsonObject | null }> {
  const headers: Record<string, string> = {};
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  let body: string | undefined;
  if (options.body !== undefined) {
    body = JSON.stringify(options.body);
    headers["Content-Type"] = "application/json";
  }
  const res = await fetch(`${base}${path}`, {
    method: options.method ?? "GET",
    headers,
    body,
  });
  const text = await res.text();
  return { status: res.status, json: parseJsonObject(text) };
}

async function register(login: string): Promise<string> {
  const res = await api("/api/app/auth/register", {
    method: "POST",
    body: { login, password: "password123", device_name: "First", platform: "android" },
  });
  assert.equal(res.status, 201);
  assert.equal(typeof res.json?.token, "string");
  return res.json?.token as string;
}

async function login(loginName: string, deviceName: string): Promise<string> {
  const res = await api("/api/app/auth/login", {
    method: "POST",
    body: { login: loginName, password: "password123", device_name: deviceName, platform: "android" },
  });
  assert.equal(res.status, 200);
  assert.equal(typeof res.json?.token, "string");
  return res.json?.token as string;
}

test("paid access: code activation, device limit, offline token and revocation", async () => {
  const created = generateLicenseCode({
    plan_id: "team",
    duration_days: 30,
    max_devices: 2,
    amount_rub: 4900,
    payment_note: "перевод 4900",
    actor: "test",
  });
  assert.match(created.code, /^MKT-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.match(created.license.hint, /^MKT-\*{4}-\*{4}-[A-Z2-9]{4}$/);
  assert.equal(created.license.status, "unused");

  const raw = getDb().prepare("SELECT code_hash FROM app_license_codes WHERE id = ?").get(created.license.id) as { code_hash: string };
  assert.match(raw.code_hash, /^[0-9a-f]{64}$/);
  assert.ok(!raw.code_hash.includes(created.code.replace(/-/g, "")));

  const token1 = await register("license_user");

  const before = await api("/api/app/access", { token: token1 });
  assert.equal(before.status, 200);
  const accessBefore = before.json?.access as JsonObject;
  assert.equal(accessBefore.allowed, false);
  assert.equal(accessBefore.reason, "license_required");

  const blockedStudio = await api("/api/app/studio", { token: token1 });
  assert.equal(blockedStudio.status, 402);
  assert.equal(blockedStudio.json?.error, "license_required");

  const blockedJobs = await api("/api/app/jobs", {
    method: "POST",
    token: token1,
    body: { kind: "unknown", input: "тест" },
  });
  assert.equal(blockedJobs.status, 402);
  assert.equal(blockedJobs.json?.error, "license_required");

  const badFormat = await api("/api/app/access/activate", {
    method: "POST",
    token: token1,
    body: { code: "hello" },
  });
  assert.equal(badFormat.status, 400);
  assert.equal(badFormat.json?.error, "invalid_license_code");

  const missing = await api("/api/app/access/activate", {
    method: "POST",
    token: token1,
    body: { code: "MKT-AAAA-BBBB-CCCC" },
  });
  assert.equal(missing.status, 404);
  assert.equal(missing.json?.error, "invalid_license_code");

  const activated = await api("/api/app/access/activate", {
    method: "POST",
    token: token1,
    body: { code: created.code },
  });
  assert.equal(activated.status, 200);
  const access = activated.json?.access as JsonObject;
  assert.equal(access.allowed, true);
  assert.equal(access.reason, "ok");
  assert.equal((access.plan as JsonObject).id, "team");
  assert.equal(typeof access.token, "string");
  assert.match(String(access.public_key), /^-----BEGIN PUBLIC KEY-----/);
  const claims = verifyAccessToken(String(access.token), String(access.public_key));
  assert.ok(claims);
  assert.equal(claims.plan, "team");
  assert.equal(typeof claims.exp, "number");
  assert.ok(Number(claims.exp) * 1000 > Date.now());

  const studio = await api("/api/app/studio", { token: token1 });
  assert.equal(studio.status, 200);

  const validationAfterGate = await api("/api/app/jobs", {
    method: "POST",
    token: token1,
    body: { kind: "unknown", input: "тест" },
  });
  assert.equal(validationAfterGate.status, 400);
  assert.equal(validationAfterGate.json?.error, "invalid_kind");

  const token2 = await login("license_user", "Second");
  const second = await api("/api/app/access", { token: token2 });
  assert.equal(second.status, 200);
  const access2 = second.json?.access as JsonObject;
  assert.equal(access2.allowed, true);
  assert.equal((access2.entitlements as JsonObject[])[0]?.devices_used, 2);

  const token3 = await login("license_user", "Third");
  const third = await api("/api/app/access", { token: token3 });
  assert.equal(third.status, 200);
  const access3 = third.json?.access as JsonObject;
  assert.equal(access3.allowed, false);
  assert.equal(access3.reason, "device_limit");
  const blockedThird = await api("/api/app/studio", { token: token3 });
  assert.equal(blockedThird.status, 402);
  assert.equal(blockedThird.json?.error, "device_limit");

  const overview = listLicenseOverview();
  const codeView = overview.codes.find((c) => c.id === created.license.id);
  assert.ok(codeView);
  assert.equal(codeView.status, "active");
  assert.equal(codeView.activated_by_login, "license_user");
  assert.equal(codeView.devices_used, 2);

  const revoked = revokeLicenseCode(created.license.id, "test", "возврат оплаты");
  assert.equal(revoked.ok, true);
  assert.equal(revoked.changed, true);

  const afterRevoke = await api("/api/app/access", { token: token1 });
  assert.equal(afterRevoke.status, 200);
  const accessAfterRevoke = afterRevoke.json?.access as JsonObject;
  assert.equal(accessAfterRevoke.allowed, false);
  assert.equal((accessAfterRevoke.entitlements as JsonObject[])[0]?.status, "revoked");
  const blockedAfterRevoke = await api("/api/app/studio", { token: token1 });
  assert.equal(blockedAfterRevoke.status, 402);

  const reuse = await api("/api/app/access/activate", {
    method: "POST",
    token: token1,
    body: { code: created.code },
  });
  assert.equal(reuse.status, 403);
  assert.equal(reuse.json?.error, "license_code_revoked");

  const afterOverview = listLicenseOverview();
  const revokedView = afterOverview.codes.find((c) => c.id === created.license.id);
  assert.equal(revokedView?.status, "revoked");
  assert.equal(revokedView?.revoke_reason, "возврат оплаты");

  const audit = getDb()
    .prepare("SELECT action FROM app_license_audit WHERE code_id = ? ORDER BY id ASC")
    .all(created.license.id) as Array<{ action: string }>;
  assert.deepEqual(audit.map((a) => a.action), ["generated", "activated", "revoked"]);
});

test("paid access: second code rejected after first activation, expired code blocks access", async () => {
  const first = generateLicenseCode({
    plan_id: "team",
    duration_days: 1,
    max_devices: 1,
    actor: "test",
  });
  const token = await register("license_user2");
  const activated = await api("/api/app/access/activate", {
    method: "POST",
    token,
    body: { code: first.code },
  });
  assert.equal(activated.status, 200);
  assert.equal((activated.json?.access as JsonObject).allowed, true);

  const reused = await api("/api/app/access/activate", {
    method: "POST",
    token,
    body: { code: first.code },
  });
  assert.equal(reused.status, 409);
  assert.equal(reused.json?.error, "license_code_used");

  // Истечение срока: сдвигаем срок действия в прошлое и проверяем, что контур снова закрыт.
  getDb().prepare("UPDATE app_entitlements SET expires_at = ? WHERE license_code_id = ?").run(Date.now() - 1000, first.license.id);
  const expired = await api("/api/app/access", { token });
  assert.equal(expired.status, 200);
  const expiredAccess = expired.json?.access as JsonObject;
  assert.equal(expiredAccess.allowed, false);
  assert.equal((expiredAccess.entitlements as JsonObject[])[0]?.status, "expired");
  assert.equal((await api("/api/app/studio", { token })).status, 402);
});
