// Сторож моделей: переименование чинится только при однозначной замене внутри семейства,
// правка YAML не трогает остальной текст и оставляет бэкап.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { normalizeModelId, familyOf, pickReplacement, applyModelRenames, formatWatchdogMessage } from "../src/watchdog.ts";

test("точка и тире не мешают: одинаковая модель в другом написании", () => {
  assert.equal(normalizeModelId("deepseek-v4.1-flash-1214"), "deepseekv41flash1214");
  assert.equal(familyOf("deepseek-v4.1-flash-1214"), "deepseek");
  assert.equal(pickReplacement("deepseek-v4.1-flash-1017", ["deepseek-v4.1-flash-1214", "gpt-6-astra"]), "deepseek-v4.1-flash-1214");
  assert.equal(pickReplacement("gpt-6-astra", ["gpt-6.astra"]), "gpt-6.astra");
});

test("два похожих кандидата или другое семейство — не угадываем", () => {
  assert.equal(pickReplacement("deepseek-v4.1-flash-1017", ["deepseek-v4.1-flash-1018", "deepseek-v4.1-flash-1019"]), null);
  assert.equal(pickReplacement("deepseek-v4.1-flash-1017", ["gpt-6-astra"]), null);
});

test("правка YAML: заменяет имя, не трогает прочее и делает бэкап", () => {
  const dir = mkdtempSync(join(tmpdir(), "wd-"));
  const path = join(dir, "models.yaml");
  const src = "slots:\n  writing:\n    - model: deepseek-v4.1-flash-1017\n      priority: 1\n  research:\n    - model: deepseek-v4.1-flash-1017\n      priority: 2\n    - model: gpt-6-astra\n";
  writeFileSync(path, src);
  const applied = applyModelRenames(path, new Map([["deepseek-v4.1-flash-1017", "deepseek-v4.1-flash-1214"]]), 1766000000000);
  assert.deepEqual(applied, ["deepseek-v4.1-flash-1017 → deepseek-v4.1-flash-1214"]);
  const out = readFileSync(path, "utf8");
  assert.equal(out.match(/1214/g)?.length, 2);
  assert.match(out, /gpt-6-astra/);
  assert.ok(readdirSync(dir).some((f) => f.startsWith("models.yaml.bak-")), "бэкап должен остаться");
  assert.deepEqual(applyModelRenames(path, new Map([["nope", "x"]])), []);
  assert.ok(existsSync(path));
});

test("отчёт: при всех мёртвых каналах — красная строка, замены и промахи видны", () => {
  const text = formatWatchdogMessage({
    channels: [
      { id: "a", name: "A", ok: false, status: "HTTP 402", ms: 0, models: [] },
      { id: "b", name: "B", ok: false, status: "нет ключа", ms: 0, models: [] },
    ],
    registryModels: 2,
    availableModels: 0,
    applied: ["x → y"],
    missing: ["z"],
  });
  assert.match(text, /ВСЕ КАНАЛЫ НЕДОСТУПНЫ/);
  assert.match(text, /Исправлено: x → y/);
  assert.match(text, /Без замены: z/);
});
