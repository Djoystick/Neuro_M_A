import assert from "node:assert/strict";
import test from "node:test";

import {
  buildReportPayload,
  decodeBase64,
  ReportExportError,
} from "./export-utils";
import type { LocalReport, LocalRun } from "@/db/types";
import type { ReportDocument } from "./report-document";

function runFixture(): LocalRun {
  return {
    id: "run_1",
    serverJobId: "job_1",
    clientId: "client_1",
    projectId: null,
    agent: "smm",
    kind: "smm",
    status: "done",
    input: "Контент-план",
    steps: [],
    progressPercent: 100,
    progressLabel: "Готово",
    error: "",
    resultText: "Коротко",
    fullText: "## Полный текст",
    manualChecks: ["Проверить цены"],
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    finishedAt: 1_700_000_100_000,
  };
}

test("decodeBase64 handles padded and unpadded payloads", () => {
  const hello = new TextDecoder().decode(decodeBase64("SGVsbG8="));
  assert.equal(hello, "Hello");
  assert.deepEqual(Array.from(decodeBase64("AAEC")), [0, 1, 2]);
  assert.deepEqual(Array.from(decodeBase64("AA==")), [0]);
  assert.deepEqual(Array.from(decodeBase64("")), []);
  assert.throws(() => decodeBase64("not-base64!"), ReportExportError);
  assert.throws(() => decodeBase64("abc"), ReportExportError);
});

test("buildReportPayload takes report title/html and full run text", () => {
  const report: LocalReport = {
    id: "report_1",
    runId: "run_1",
    clientId: "client_1",
    title: "Контент-план для кофейни",
    kind: "smm",
    html: "<html>Отчёт</html>",
    json: "{}",
    createdAt: 1_700_000_100_000,
  };
  const payload = buildReportPayload(runFixture(), report, "Кофейня");
  assert.equal(payload.title, "Контент-план для кофейни");
  assert.equal(payload.client, "Кофейня");
  assert.equal(payload.kind, "SMM-контент");
  assert.equal(payload.fullText, "## Полный текст");
  assert.equal(payload.html, "<html>Отчёт</html>");
  assert.deepEqual(payload.manualChecks, ["Проверить цены"]);
  assert.ok(payload.createdAt.length > 0);

  const fallback = buildReportPayload(runFixture(), null, null);
  assert.equal(fallback.title, "SMM-контент");
  assert.equal(fallback.client, null);
  assert.equal(fallback.html, null);
});

test("buildReportPayload uses short result when full text is missing", () => {
  const run = { ...runFixture(), fullText: "" };
  const payload = buildReportPayload(run, null, null);
  assert.equal(payload.fullText, null);
  assert.equal(payload.text, "Коротко");
});

const fullBody = `Начало **поста**. ${"Много подробностей. ".repeat(240)}\n\nПоследний <абзац> & точка.`;
const first = { id: 1, week: "Неделя 1", day: "Ср", platform: "ВКонтакте", rubric: "Советы", topic: "Задание", format: "Кейс", cta: "Сохранить", body: fullBody, review: ["Чей это опыт?"] };
const document: ReportDocument = {
  version: 1, kind: "smm", title: "Работа редактора", manualChecks: ["Проверьте даты"],
  publications: [first, { ...first, id: 2, body: "Второй текст", review: [] }],
  brief: { goal: "Объяснить процесс", notes: "Памятка <вне плана>", sources: [{ kind: "search", label: "Фрагмент", url: "https://example.org/" }] },
};

function reportWith(doc: ReportDocument): LocalReport {
  return { id: "saved", runId: "run_1", clientId: "client_1", title: "Старое название", kind: "smm", html: "<html>Файл</html>", json: JSON.stringify({ document: doc }), createdAt: 0 };
}

test("SMM экспортирует документ со всеми полями, не подмешивая старый ответ и сводку запуска", () => {
  const payload = buildReportPayload(runFixture(), reportWith(document), null);
  assert.deepEqual(payload.document, document);
  assert.equal(payload.title, document.title);
  assert.deepEqual(payload.manualChecks, document.manualChecks);
  assert.equal(payload.legacyNotes, undefined);
  const wire = JSON.stringify(payload);
  assert.ok(!wire.includes("## Полный текст") && !wire.includes("Коротко"));
});

test("SMM без брифа сохраняет дополнительные материалы из исторического запуска без второго календаря", () => {
  const legacy = { ...document, brief: undefined };
  const run = { ...runFixture(), fullText: "## Контент-план\n| Дата | Площадка | Тема |\n|---|---|---|\n| Пн | ВК | Устаревшая тема |\n\n## Материалы\nПримечание, которого нет в документе.\n\n## Что подтвердить у клиента\n- Проверьте даты" };
  const payload = buildReportPayload(run, reportWith(legacy), null);
  assert.equal(payload.legacyNotes, "## Материалы\nПримечание, которого нет в документе.");
  assert.equal(payload.document?.publications[0].body, fullBody);
  assert.ok(!JSON.stringify(payload).includes("Устаревшая тема"));
});
