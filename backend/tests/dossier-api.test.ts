// HTTP-контракт /api/app/dossier/extract без вызова LLM:
// метод, авторизация, лимит тела и ранняя валидация запроса.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tmpDir = mkdtempSync(join(tmpdir(), "dossier-api-test-"));
process.env.APP_DB_PATH = join(tmpDir, "app.db");
process.env.APP_REGISTRATION_OPEN = "1";
process.env.APP_BILLING_MODE = "beta";
process.env.MINIAPP_PORT = "0";
process.env.MINIAPP_HOST = "127.0.0.1";

const { startMiniAppServer } = await import("../src/miniapp.ts");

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
  options: { method?: string; body?: unknown; rawBody?: string; token?: string } = {},
): Promise<{ status: number; json: JsonObject | null }> {
  const headers: Record<string, string> = {};
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  let body: string | undefined;
  if (options.rawBody !== undefined) {
    body = options.rawBody;
    headers["Content-Type"] = "application/json";
  } else if (options.body !== undefined) {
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

test("dossier extract: метод, авторизация и валидация без вызова модели", async () => {
  const wrongMethod = await api("/api/app/dossier/extract");
  assert.equal(wrongMethod.status, 405);

  const anonymous = await api("/api/app/dossier/extract", {
    method: "POST",
    body: { blocks: [{ id: "b1", kind: "paragraph", text: "текст" }] },
  });
  assert.equal(anonymous.status, 401);
  assert.equal(anonymous.json?.error, "unauthorized");

  const registered = await api("/api/app/auth/register", {
    method: "POST",
    body: { login: "dossier_user", password: "password123", device_name: "Test", platform: "android" },
  });
  assert.equal(registered.status, 201);
  const tokenRaw = registered.json?.token;
  assert.equal(typeof tokenRaw, "string");
  const token = tokenRaw as string;

  const badJson = await api("/api/app/dossier/extract", {
    method: "POST",
    token,
    rawBody: "{битый",
  });
  assert.equal(badJson.status, 400);
  assert.equal(badJson.json?.error, "invalid_json");

  const empty = await api("/api/app/dossier/extract", {
    method: "POST",
    token,
    body: { blocks: [] },
  });
  assert.equal(empty.status, 400);
  assert.equal(empty.json?.error, "empty_document");

  const badBlock = await api("/api/app/dossier/extract", {
    method: "POST",
    token,
    body: { blocks: [{ id: "b1", kind: "image" }] },
  });
  assert.equal(badBlock.status, 400);
  assert.equal(badBlock.json?.error, "invalid_request");

  const tooLarge = await api("/api/app/dossier/extract", {
    method: "POST",
    token,
    rawBody: JSON.stringify({ padding: "x".repeat(4 * 1024 * 1024 + 100) }),
  });
  assert.equal(tooLarge.status, 413);
  assert.equal(tooLarge.json?.error, "payload_too_large");
});
