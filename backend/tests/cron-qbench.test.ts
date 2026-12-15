// Недельный бенчмарк по расписанию: раз в неделю, один запуск на день,
// сводка владельцу один раз на файл отчёта.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const { shouldRunQbench, parseBenchSummary, startCronJobs } = await import("../src/cron.ts");

const sunday = new Date(2026, 11, 20, 4, 10).getTime(); // воскресенье, 04:10 локального времени
const sundayDay = new Date(sunday).toISOString().slice(0, 10);

test("расписание: только нужный день, после нужного часа и не больше раза в день", () => {
  assert.equal(shouldRunQbench(sunday, {}, { weekDay: 0, hour: 3 }), true);
  assert.equal(shouldRunQbench(sunday, { qbenchLastRun: sundayDay }, { weekDay: 0, hour: 3 }), false);
  assert.equal(shouldRunQbench(new Date(2026, 11, 19, 4, 10).getTime(), {}, { weekDay: 0, hour: 3 }), false);
  assert.equal(shouldRunQbench(new Date(2026, 11, 20, 2, 10).getTime(), {}, { weekDay: 0, hour: 3 }), false);
});

test("сводка отчёта: провалом считается только явная проверка НЕТ/ОШИБКА", () => {
  const md = [
    "# Бенчмарк B1–B9 — sched",
    "",
    "## B1. /analyze — 10 с",
    "",
    "Проверки: интент: есть; действия: есть; штампы: нет",
    "",
    "---",
    "",
    "## B2. /cluster — 20 с",
    "",
    "Проверки: кластер: есть; потеряно ключей: НЕТ; каннибализация: есть",
    "",
  ].join("\n");
  const r = parseBenchSummary(md);
  assert.equal(r.total, 2);
  assert.equal(r.ok, 1);
  assert.deepEqual(r.bad.map((b) => b.id), ["B2"]);

  const good = parseBenchSummary("## B3. /brief — 5 с\n\nПроверки: разделы: есть; штампы: нет\n");
  assert.deepEqual(good, { total: 1, ok: 1, bad: [] });

  const broken = parseBenchSummary("## B4. /write — 9 с\n\nПроверки: ОШИБКА: timeout\n");
  assert.deepEqual(broken.bad.map((b) => b.id), ["B4"]);
});

test("cron: ставит бенчмарк в очередь один раз в день и шлёт сводку один раз", async () => {
  const dir = mkdtempSync(join(tmpdir(), "qbench-"));
  const reportPath = join(dir, "report.md");
  const spawned: string[] = [];
  const sent: string[] = [];
  const cron = startCronJobs({
    token: "x",
    ownerId: 1,
    statePath: join(dir, "state.json"),
    dataDir: dir,
    hour: 23, // воронку в этом тесте не трогаем
    now: () => sunday,
    send: async (text) => {
      sent.push(text);
    },
    loadExpiring: () => [],
    loadBeta: () => [],
    getBetaStats: () => ({ requests: 0, pending: 0, approved: 0 }),
    qbench: { enabled: true, weekDay: 0, hour: 3, reportPath },
    runQbench: (label) => {
      spawned.push(label);
    },
  });
  await cron.tick();
  await cron.tick();
  assert.deepEqual(spawned, [`sched-${sundayDay}`]);

  writeFileSync(
    reportPath,
    "## B1. /analyze — 10 с\n\nПроверки: интент: есть\n",
    "utf8",
  );
  await cron.tick();
  await cron.tick();
  cron.stop();
  assert.equal(sent.filter((t) => t.includes("Бенчмарк")).length, 1);
  assert.match(sent.find((t) => t.includes("Бенчмарк")) ?? "", /1\/1/);
});
