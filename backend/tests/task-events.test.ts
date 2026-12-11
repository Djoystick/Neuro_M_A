import { test } from "node:test";
import assert from "node:assert/strict";
import { rmSync } from "node:fs";

// Dynamic import is intentional: APP_DB_PATH must be set before db.ts loads,
// otherwise the test writes into data/app.db (see resolver.test.ts).
const TEST_DB = "data/test-task-events.db";
for (const suffix of ["", "-journal", "-wal", "-shm"]) rmSync(TEST_DB + suffix, { force: true });
process.env.APP_DB_PATH = TEST_DB;

const { recordTaskEvent, listTaskEvents, funnelStats, newRunId, recentTaskRuns } = await import("../src/task-events.ts");

test("task_events: timeline одного run сохраняется по порядку с meta и источником", () => {
  const runId = newRunId();
  recordTaskEvent({ runId, accountId: 1, userId: 10, taskType: "analyze", event: "task_started", status: "started", title: "Разбираю конкурента" });
  recordTaskEvent({ runId, accountId: 1, userId: 10, taskType: "analyze", event: "task_step", step: "analyze", title: "Изучил сайт конкурента", sourceUrl: "https://example.com/path?token=secret#fragment", meta: { pages: 3 } });
  recordTaskEvent({ runId, accountId: 1, userId: 10, taskType: "analyze", event: "task_delivered", durationMs: 42000 });

  const rows = listTaskEvents(runId);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map((r) => r.event), ["task_started", "task_step", "task_delivered"]);
  assert.equal(rows[1].source_url, "https://example.com/path");
  assert.equal(rows[1].meta.pages, 3);
  assert.equal(rows[2].duration_ms, 42000);
});

test("task_events: воронка считает события, вторую задачу и trial", () => {
  recordTaskEvent({ accountId: 2, userId: 20, taskType: "onboarding", event: "onboarding_start" });
  recordTaskEvent({ accountId: 2, userId: 20, taskType: "onboarding", event: "enrich_ok" });
  recordTaskEvent({ accountId: 2, userId: 20, taskType: "onboarding", event: "onboarding_confirmed" });
  recordTaskEvent({ accountId: 2, userId: 20, taskType: "brief", event: "task_delivered" });
  recordTaskEvent({ accountId: 2, userId: 20, taskType: "smm", event: "task_delivered" });
  recordTaskEvent({ accountId: 2, userId: 20, taskType: "shop", event: "trial_started" });
  recordTaskEvent({ accountId: 3, userId: 30, taskType: "onboarding", event: "enrich_fail", status: "failed" });

  const f = funnelStats(0);
  assert.equal(f.events.onboarding_start.count, 1);
  assert.equal(f.events.enrich_ok.count, 1);
  assert.equal(f.events.enrich_fail.count, 1);
  assert.equal(f.events.trial_started.accounts, 1);
  assert.equal(f.accountsWithDeliveredTask, 2);
  assert.equal(f.accountsWithSecondTask, 1);
  assert.ok(f.medianMsToFirstDelivered !== null && f.medianMsToFirstDelivered >= 0);
});

test("task_events: recentTaskRuns отдаёт timeline только своего аккаунта", () => {
  const runId = newRunId();
  recordTaskEvent({ runId, accountId: 9, userId: 90, taskType: "goal", event: "task_started", status: "started", title: "Больше звонков и заявок" });
  recordTaskEvent({ runId, accountId: 9, userId: 90, taskType: "goal", event: "task_step", step: "analyze", title: "🔍 SEO-аналитик", sourceUrl: "https://example.com/?token=secret" });
  recordTaskEvent({ runId, accountId: 9, userId: 90, taskType: "goal", event: "task_completed", durationMs: 61000 });
  recordTaskEvent({ runId, accountId: 9, userId: 90, taskType: "goal", event: "task_delivered" });
  const mine = recentTaskRuns(9);
  assert.equal(mine.length, 1);
  assert.equal(mine[0].title, "Больше звонков и заявок");
  assert.equal(mine[0].status, "delivered");
  assert.equal(mine[0].duration_ms, 61000);
  assert.deepEqual(mine[0].sources, ["https://example.com/"]);
  assert.equal(mine[0].steps[0].step, "analyze");
  assert.equal(recentTaskRuns(10).length, 0);
});

test("task_events: execute пишет task_started и task_completed с общим run_id", async () => {
  const { execute } = await import("../src/router.ts");
  const result = await execute("analyze", { accountId: 4, chatId: 40, threadId: 0, userId: 44 }, "");
  assert.ok(result.runId);
  const rows = listTaskEvents(result.runId!);
  assert.deepEqual(rows.map((r) => r.event), ["task_started", "task_completed"]);
  assert.equal(rows[0].account_id, 4);
  assert.equal(rows[1].status, "ok");
});

test("task_events: длинный summary режется, run_id генерируется", () => {
  const runId = recordTaskEvent({ taskType: "goal", event: "task_step", summary: "x".repeat(5000) });
  assert.ok(runId.length > 10);
  const rows = listTaskEvents(runId);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].summary?.length, 1000);
});
