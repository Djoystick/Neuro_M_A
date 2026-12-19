// HTTP-контракт /api/app/clients/prefill и /api/app/clients/competitors без сети и LLM:
// метод, авторизация, ранняя валидация и пустой поиск конкурентов.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tmpDir = mkdtempSync(join(tmpdir(), "prefill-api-test-"));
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

test("clients prefill/competitors: methods, auth, validation and empty search", async () => {
  const wrongPrefillMethod = await api("/api/app/clients/prefill");
  assert.equal(wrongPrefillMethod.status, 405);
  const wrongCompetitorsMethod = await api("/api/app/clients/competitors", { method: "DELETE" });
  assert.equal(wrongCompetitorsMethod.status, 405);

  const anonymousPrefill = await api("/api/app/clients/prefill", {
    method: "POST",
    body: { query: "example.ru" },
  });
  assert.equal(anonymousPrefill.status, 401);
  assert.equal(anonymousPrefill.json?.error, "unauthorized");

  const anonymousCompetitors = await api("/api/app/clients/competitors", {
    method: "POST",
    body: { business: "кофейня", region: "Москва" },
  });
  assert.equal(anonymousCompetitors.status, 401);

  const registered = await api("/api/app/auth/register", {
    method: "POST",
    body: { login: "prefill_user", password: "password123", device_name: "Test", platform: "android" },
  });
  assert.equal(registered.status, 201);
  const token = registered.json?.token;
  assert.equal(typeof token, "string");
  const auth = token as string;

  const badJson = await api("/api/app/clients/prefill", {
    method: "POST",
    token: auth,
    body: undefined,
  });
  assert.equal(badJson.status, 400);
  assert.equal(badJson.json?.error, "invalid_json");

  const emptyQuery = await api("/api/app/clients/prefill", {
    method: "POST",
    token: auth,
    body: { query: "   " },
  });
  assert.equal(emptyQuery.status, 400);
  assert.equal(emptyQuery.json?.error, "invalid_query");

  const noCompetitorInput = await api("/api/app/clients/competitors", {
    method: "POST",
    token: auth,
    body: { name: "", business: "", region: "", site: "" },
  });
  assert.equal(noCompetitorInput.status, 200);
  assert.deepEqual(noCompetitorInput.json?.candidates, []);
});
