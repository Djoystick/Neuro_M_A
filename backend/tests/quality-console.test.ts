// Пульт качества: последний прогон, замок идущего прогона и применение рейтинга.
// Файлы — во временном каталоге: настоящие отчёты стенда не трогаем.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "qconsole-"));
process.env.QUALITY_DIR = dir;
const { latestRun, runState, applyRun } = await import("../src/quality/console.ts");

const write = (name: string, body: unknown) => writeFileSync(join(dir, name), JSON.stringify(body), "utf8");
const run = (label: string, summary: Array<{ model: string; score: number; avgSeconds: number }>) => ({
  label,
  date: "2026-12-17T10:00:00Z",
  tasks: ["analyze", "cluster"],
  summary: summary.map((s) => ({ ...s, solved: 2, of: 2 })),
  cells: [{ model: summary[0]?.model ?? "x", task: "analyze", total: 90, seconds: 30, chars: 2000 }],
});

test("последний прогон читается по времени файла", () => {
  write("qbench-first.json", run("first", [{ model: "a@iishko", score: 80, avgSeconds: 40 }]));
  write("qbench-second.json", run("second", [{ model: "b@nexus", score: 85, avgSeconds: 45 }]));
  assert.equal(latestRun()?.label, "second");
});

test("замок с мёртвым pid снимается, живой pid = прогон идёт", () => {
  writeFileSync(join(dir, "qbench-running.json"), JSON.stringify({ label: "dead", startedAt: 1, pid: 999999 }), "utf8");
  assert.equal(runState().running, null);
  writeFileSync(join(dir, "qbench-running.json"), JSON.stringify({ label: "alive", startedAt: 1, pid: process.pid }), "utf8");
  assert.equal(runState().running?.label, "alive");
  rmSync(join(dir, "qbench-running.json"));
});

test("идущий прогон показывает прогресс из файла qbench-*.progress.json", () => {
  writeFileSync(join(dir, "qbench-running.json"), JSON.stringify({ label: "alive", startedAt: 1, pid: process.pid }), "utf8");
  writeFileSync(join(dir, "qbench-alive.progress.json"), JSON.stringify({ done: 12, total: 56, current: "m@nexus · smm" }), "utf8");
  const st = runState();
  assert.equal(st.running?.done, 12);
  assert.equal(st.running?.total, 56);
  assert.equal(st.running?.current, "m@nexus · smm");
  rmSync(join(dir, "qbench-running.json"));
  rmSync(join(dir, "qbench-alive.progress.json"));
});

test("рейтинг не применяется из прогона с одной моделью", () => {
  write("qbench-single.json", run("single", [{ model: "a@iishko", score: 80, avgSeconds: 40 }]));
  const res = applyRun("single");
  assert.equal(res.ok, false);
  if (!res.ok) assert.match(res.reason, /моделей с баллом/);
});

test("нет файла прогона — отказ с понятной причиной", () => {
  const res = applyRun("nope");
  assert.equal(res.ok, false);
  if (!res.ok) assert.match(res.reason, /не найден/);
  assert.equal(existsSync(join(dir, "qbench-nope.json")), false);
});

test("cleanup", () => rmSync(dir, { recursive: true, force: true }));
