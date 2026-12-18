// Каталог моделей: проверка доступности и добавление в реестр через оверлей.
// Тесты без сети: fetch подменяется, файл оверлея — временный.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "yaml";

process.env.REFORMBOSS_KEY = "test-iishko";
process.env.NEXUS_KEY = "test-nexus";

import type { ProbeRow } from "../src/models/catalog.ts";

const { addToRegistry, probeModels } = await import("../src/models/catalog.ts");
const { hostOf, mergeSlot } = await import("../src/models/overlay.ts");

const row = (model: string, host: string): ProbeRow => ({
  model,
  host,
  base_url: host === "iishko" ? "https://api.reformboss.com/v1" : "https://ru.nexus-ai-gateway.ru/v1",
  key_env: host === "iishko" ? "REFORMBOSS_KEY" : "NEXUS_KEY",
  in_pool: false,
  ok: false,
  ms: 0,
});

test("hostOf: iishko, nexus, position по адресу", () => {
  assert.equal(hostOf("https://api.reformboss.com/v1"), "iishko");
  assert.equal(hostOf("https://ru.nexus-ai-gateway.ru/v1"), "nexus");
  assert.equal(hostOf("https://positionapi.top/v1"), "position");
});

test("mergeSlot: оверлей заменяет запись с тем же ключом и добавляет новую", () => {
  const base = [
    { model: "deepseek-v4.1-flash-1017", base_url: "https://api.reformboss.com/v1", priority: 1, no_thinking: true },
    { model: "qwen3.8", base_url: "https://ru.nexus-ai-gateway.ru/v1", priority: 2 },
  ];
  const extra = [
    { model: "deepseek-v4.1-flash-1017", base_url: "https://api.reformboss.com/v1", priority: 5, no_thinking: true },
    { model: "gpt-6.2-sol", base_url: "https://ru.nexus-ai-gateway.ru/v1", priority: 3 },
  ];
  const merged = mergeSlot(base, extra);
  assert.equal(merged.length, 3);
  assert.equal(merged.find((e) => e.model === "deepseek-v4.1-flash-1017")?.priority, 5);
  assert.ok(merged.some((e) => e.model === "gpt-6.2-sol"));
});

test("probeModels: без ключа модель не проверяется, остальные получают статус", async () => {
  const realFetch = globalThis.fetch;
  const calls: string[] = [];
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as { model: string };
    calls.push(body.model);
    if (body.model === "dead-model") return new Response("нет такой модели", { status: 404 });
    if (body.model === "empty-model") return new Response(JSON.stringify({ choices: [{ message: { content: "" } }] }), { status: 200 });
    return new Response(JSON.stringify({ choices: [{ message: { content: "ок" } }] }), { status: 200 });
  }) as typeof fetch;
  try {
    const out = await probeModels([row("live-model", "nexus"), row("dead-model", "nexus"), row("empty-model", "nexus")], 2000, 2);
    assert.equal(out.find((r) => r.model === "live-model")?.ok, true);
    assert.equal(out.find((r) => r.model === "dead-model")?.ok, false);
    assert.match(out.find((r) => r.model === "dead-model")?.error ?? "", /404/);
    assert.match(out.find((r) => r.model === "empty-model")?.error ?? "", /пустой/);
    assert.equal(calls.length, 3);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("probeModels: неизвестный канал даёт понятную ошибку, а не падение", async () => {
  const out = await probeModels([{ ...row("x", "nexus"), key_env: "NO_SUCH_KEY" }], 500, 1);
  assert.equal(out[0].ok, false);
  assert.match(out[0].error ?? "", /нет ключа/);
});

test("addToRegistry: пишет оверлей, дубликаты пропускает", () => {
  const dir = mkdtempSync(join(tmpdir(), "models-"));
  const path = join(dir, "models.local.yaml");
  writeFileSync(path, "slots:\n  writing:\n    - model: old\n      base_url: https://ru.nexus-ai-gateway.ru/v1\n      priority: 1\n");
  const first = addToRegistry([{ model: "gpt-6.2-sol", host: "nexus" }], ["writing", "research"], path);
  assert.deepEqual(first.added, ["gpt-6.2-sol@nexus"]);
  const doc = parse(readFileSync(path, "utf8")) as { slots: Record<string, Array<{ model: string; priority: number; api_key_env?: string }>> };
  assert.ok(doc.slots.writing.some((e) => e.model === "gpt-6.2-sol" && e.api_key_env === "NEXUS_KEY"));
  assert.ok(doc.slots.research.some((e) => e.model === "gpt-6.2-sol"));
  assert.ok(doc.slots.writing.some((e) => e.model === "old"), "старая запись оверлея сохраняется");
  const second = addToRegistry([{ model: "gpt-6.2-sol", host: "nexus" }], ["writing"], path);
  assert.deepEqual(second.added, []);
  assert.match(second.skipped.join(" "), /уже в реестре/);
});

test("addToRegistry: неизвестный канал не попадает в файл", () => {
  const dir = mkdtempSync(join(tmpdir(), "models-"));
  const path = join(dir, "models.local.yaml");
  const res = addToRegistry([{ model: "x", host: "nowhere" }], ["writing"], path);
  assert.deepEqual(res.added, []);
  assert.match(res.skipped.join(" "), /канал не найден/);
});
