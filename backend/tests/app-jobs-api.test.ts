// HTTP-контракт /api/app/studio, /api/app/jobs и /api/app/push без сети и LLM.
// Задание compare без конкурентов завершается детерминированно и проверяет жизненный цикл.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tmpDir = mkdtempSync(join(tmpdir(), "jobs-api-test-"));
process.env.APP_DB_PATH = join(tmpDir, "app.db");
process.env.APP_REGISTRATION_OPEN = "1";
process.env.APP_BILLING_MODE = "beta";
process.env.NTFY_BASE_URL = "off";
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

async function register(login: string): Promise<string> {
  const res = await api("/api/app/auth/register", {
    method: "POST",
    body: { login, password: "password123", device_name: "Test", platform: "android" },
  });
  assert.equal(res.status, 201);
  assert.equal(typeof res.json?.token, "string");
  return res.json?.token as string;
}

async function waitJob(token: string, id: string): Promise<JsonObject> {
  for (let attempt = 0; attempt < 50; attempt++) {
    const res = await api(`/api/app/jobs/${id}`, { token });
    assert.equal(res.status, 200);
    const job = res.json?.job as JsonObject | undefined;
    assert.ok(job);
    if (job.status === "done" || job.status === "failed") return job;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("job did not finish");
}

test("studio catalog and job validation", async () => {
  assert.equal((await api("/api/app/studio")).status, 401);
  assert.equal((await api("/api/app/jobs")).status, 401);
  assert.equal((await api("/api/app/jobs", { method: "POST", body: {} })).status, 401);

  const token = await register("jobs_user");
  const studio = await api("/api/app/studio", { token });
  assert.equal(studio.status, 200);
  assert.equal(Array.isArray(studio.json?.employees), true);
  assert.equal((studio.json?.employees as unknown[]).length, 6);
  assert.equal(Array.isArray(studio.json?.presets), true);
  assert.equal((studio.json?.manager as JsonObject | undefined)?.id, "goal");

  const wrongMethod = await api("/api/app/jobs", { method: "DELETE", token });
  assert.equal(wrongMethod.status, 405);

  const invalidKind = await api("/api/app/jobs", {
    method: "POST",
    token,
    body: { kind: "unknown", input: "тема" },
  });
  assert.equal(invalidKind.status, 400);
  assert.equal(invalidKind.json?.error, "invalid_kind");

  const invalidPreset = await api("/api/app/jobs", {
    method: "POST",
    token,
    body: { kind: "goal", input: "увеличить заявки", preset_id: "missing" },
  });
  assert.equal(invalidPreset.status, 400);
  assert.equal(invalidPreset.json?.error, "invalid_preset");

  const emptyInput = await api("/api/app/jobs", {
    method: "POST",
    token,
    body: { kind: "smm", input: "   " },
  });
  assert.equal(emptyInput.status, 400);
  assert.equal(emptyInput.json?.error, "empty_input");

  const invalidDossier = await api("/api/app/jobs", {
    method: "POST",
    token,
    body: { kind: "analyze", input: "https://example.com", dossier: { site: "не ссылка" } },
  });
  assert.equal(invalidDossier.status, 400);
  assert.equal(invalidDossier.json?.error, "invalid_dossier");
});

test("job lifecycle, ownership isolation and retry", async () => {
  const owner = await register("jobs_owner");
  const other = await register("jobs_other");
  const created = await api("/api/app/jobs", {
    method: "POST",
    token: owner,
    body: {
      kind: "compare",
      input: "",
      dossier: { name: "Тестовый клиент", business: "Кофейня" },
      client_id: "local-client",
      project_id: "local-project",
    },
  });
  assert.equal(created.status, 202);
  const createdJob = created.json?.job as JsonObject | undefined;
  assert.ok(createdJob);
  assert.equal(createdJob.kind, "compare");
  assert.equal(createdJob.client_id, "local-client");
  const id = String(createdJob.id);

  const finished = await waitJob(owner, id);
  assert.equal(finished.status, "failed");
  assert.equal(finished.progress && (finished.progress as JsonObject).percent, 100);
  const result = finished.result as JsonObject | undefined;
  assert.ok(result);
  assert.equal(result.failed, true);
  assert.match(String(result.text), /нет конкурентов/i);

  const foreignRead = await api(`/api/app/jobs/${id}`, { token: other });
  assert.equal(foreignRead.status, 404);
  const foreignRetry = await api(`/api/app/jobs/${id}/retry`, { method: "POST", token: other });
  assert.equal(foreignRetry.status, 404);

  const retried = await api(`/api/app/jobs/${id}/retry`, { method: "POST", token: owner });
  assert.equal(retried.status, 202);
  const retriedJob = retried.json?.job as JsonObject | undefined;
  assert.ok(retriedJob);
  assert.notEqual(retriedJob.id, id);
  await waitJob(owner, String(retriedJob.id));

  const listed = await api("/api/app/jobs", { token: owner });
  assert.equal(listed.status, 200);
  assert.equal(Array.isArray(listed.json?.jobs), true);
});

test("push subscription registers, returns link and can be removed", async () => {
  const token = await register("jobs_push");
  const registered = await api("/api/app/push/register", {
    method: "POST",
    token,
    body: { provider: "ntfy", topic: "marketologai_test_topic_123" },
  });
  assert.equal(registered.status, 200);
  const subscription = registered.json?.subscription as JsonObject | undefined;
  assert.equal(subscription?.topic, "marketologai_test_topic_123");
  assert.match(String(subscription?.subscribe_url), /marketologai_test_topic_123$/);

  const state = await api("/api/app/push", { token });
  assert.equal(state.status, 200);
  assert.equal((state.json?.subscription as JsonObject | undefined)?.topic, "marketologai_test_topic_123");
  assert.equal(state.json?.available, false);

  const badTopic = await api("/api/app/push/register", {
    method: "POST",
    token,
    body: { provider: "ntfy", topic: "short" },
  });
  assert.equal(badTopic.status, 400);
  assert.equal(badTopic.json?.error, "invalid_topic");

  const removed = await api("/api/app/push/register", { method: "DELETE", token });
  assert.equal(removed.status, 200);
  const afterRemove = await api("/api/app/push", { token });
  assert.equal(afterRemove.status, 200);
  assert.equal(afterRemove.json?.subscription, null);
});
