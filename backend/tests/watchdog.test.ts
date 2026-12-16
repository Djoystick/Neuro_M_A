// Сторож моделей: переименование чинится только при однозначной замене внутри семейства,
// правка YAML не трогает остальной текст и оставляет бэкап.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { normalizeModelId, familyOf, pickReplacement, applyModelRenames, formatWatchdogMessage, watchdogDecision, loadWatchdogState, saveWatchdogState } from "../src/watchdog.ts";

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

test("тихий сторож: всё живо — молчит, поломка — пишет, та же поломка — не чаще раза в 6 ч", () => {
  const healthy = {
    channels: [{ id: "a", name: "A", ok: true, status: "OK", ms: 200, models: ["m1"] }],
    registryModels: 1,
    availableModels: 1,
    applied: [],
    missing: [],
  };
  const quiet = watchdogDecision(healthy, {}, 1_000);
  assert.equal(quiet.send, false);
  assert.equal(quiet.signature, "");

  const broken = { ...healthy, missing: ["m2"] };
  const first = watchdogDecision(broken, {}, 1_000);
  assert.equal(first.send, true);
  assert.match(first.text, /модель выпала/);
  assert.match(first.text, /Без замены: m2/);

  const again = watchdogDecision(broken, { signature: first.signature, sentAt: 1_000 }, 1_000 + 5 * 60 * 60 * 1000);
  assert.equal(again.send, false, "тот же набор проблем в пределах 6 часов не спамит");

  const later = watchdogDecision(broken, { signature: first.signature, sentAt: 1_000 }, 1_000 + 7 * 60 * 60 * 1000);
  assert.equal(later.send, true, "через 6 часов напоминаем");

  const other = watchdogDecision({ ...healthy, missing: ["m3"] }, { signature: first.signature, sentAt: 1_000 }, 2_000);
  assert.equal(other.send, true, "новая поломка — сразу");

  const allDown = watchdogDecision({ ...healthy, channels: [], registryModels: 0, availableModels: 0 }, {}, 1_000);
  assert.equal(allDown.send, true);
  assert.match(allDown.text, /нет включённых каналов/);
});

test("состояние сторожа: подпись, время и автозамены переживают запись на диск", () => {
  const dir = mkdtempSync(join(tmpdir(), "wd-state-"));
  const path = join(dir, "nested", "watchdog-state.json");
  const state = { signature: "a:HTTP 500", sentAt: 123, fixes: [{ at: 100, text: "x → y" }] };
  saveWatchdogState(state, path);
  assert.deepEqual(loadWatchdogState(path), state);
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
