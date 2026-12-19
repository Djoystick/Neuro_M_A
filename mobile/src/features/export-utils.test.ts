import assert from "node:assert/strict";
import test from "node:test";

import {
  buildReportPayload,
  decodeBase64,
  ReportExportError,
} from "./export-utils";
import type { LocalReport, LocalRun } from "@/db/types";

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
