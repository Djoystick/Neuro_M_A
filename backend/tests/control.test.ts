import { test } from "node:test";
import assert from "node:assert/strict";
import { STAFF_CATALOG, STAFF_PRESETS } from "../src/staff.ts";
import { accessiblePresetEnabled, formatHistoryPanel, previewMarkdown, toggleStaffSelection } from "../src/control.ts";

test("control: платный сотрудник без доступа не включается", () => {
  const r = toggleStaffSelection(STAFF_CATALOG, ["analyze", "brief"], "cluster", () => false);
  assert.deepEqual(r.enabled, ["analyze", "brief"]);
  assert.match(r.error ?? "", /платный сотрудник/);
});

test("control: копирайтер тянет брифёра, выключение брифёра убирает обоих", () => {
  const on = toggleStaffSelection(STAFF_CATALOG, ["analyze"], "copywriter", () => true);
  assert.deepEqual(on.enabled, ["analyze", "brief", "copywriter"]);
  const off = toggleStaffSelection(STAFF_CATALOG, on.enabled, "brief", () => true);
  assert.deepEqual(off.enabled, ["analyze"]);
});

test("control: пресет без доступа честно отбрасывает платных", () => {
  const preset = STAFF_PRESETS.find((p) => p.id === "full")!;
  const r = accessiblePresetEnabled(preset, STAFF_CATALOG, () => false);
  assert.deepEqual(r.enabled, ["analyze", "brief"]);
  assert.ok(r.dropped.length >= 2);
});

test("control: короткий итог режется по абзацу, история без технической лексики", () => {
  const text = `${"Первый абзац с выводом. ".repeat(20)}\n\n${"Детали. ".repeat(200)}`;
  const p = previewMarkdown(text, 700);
  assert.equal(p.truncated, true);
  assert.ok(p.text.length <= 710);
  const history = formatHistoryPanel([{ run_id: "r", task_type: "goal", title: "Цель", status: "delivered", started_at: Date.now(), finished_at: Date.now(), duration_ms: 62000, sources: ["https://example.com"], steps: [{ step: "analyze", title: "Изучил сайт", status: "ok", summary: null, source_url: null, duration_ms: null }] }]);
  assert.ok(history.includes("Изучил сайт"));
  assert.ok(!/токен|модел|run_id/i.test(history));
});
