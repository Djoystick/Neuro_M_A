import assert from "node:assert/strict";
import test from "node:test";

import {
  BACKUP_DATA_FORMAT,
  BACKUP_DATA_VERSION,
  BackupError,
  backupSummary,
  createBackupData,
  parseBackupData,
  validateBackupPassphrase,
} from "./backup";
import type { LocalBackupData } from "@/db/types";

function sampleData(): LocalBackupData {
  const now = 1_700_000_000_000;
  return createBackupData({
    exportedAt: now,
    onboarding: {
      currentStep: "first_result",
      completedSteps: ["welcome", "profile"],
      completed: false,
    },
    profile: { displayName: "Анна", role: "Маркетолог", updatedAt: now },
    clients: [
      {
        id: "client_1",
        name: "Кофейня",
        industry: "Кофе",
        city: "Москва",
        notes: "Тест",
        isDemo: false,
        createdAt: now,
        updatedAt: now,
      },
    ],
    projects: [
      {
        id: "project_1",
        clientId: "client_1",
        name: "Соцсети",
        status: "active",
        createdAt: now,
        updatedAt: now,
      },
    ],
    documents: [
      {
        id: "doc_1",
        clientId: "client_1",
        projectId: "project_1",
        fileName: "brief.html",
        format: "html",
        mimeType: "text/html",
        sizeBytes: 10,
        sha256: "abc",
        title: "Бриф",
        status: "parsed",
        createdAt: now,
        updatedAt: now,
        document: {
          version: 1,
          fileName: "brief.html",
          format: "html",
          sizeBytes: 10,
          sha256: "abc",
          title: "Бриф",
          metadata: { sheets: [] },
          blocks: [{ id: "h1", kind: "heading", level: 1, text: "О проекте" }],
          warnings: [],
          truncated: false,
          stats: {
            blocks: 1,
            chars: 9,
            headings: 1,
            paragraphs: 0,
            lists: 0,
            tables: 0,
            sheets: 0,
          },
        },
        excludedBlockIds: [],
      },
    ],
    dossierAnswers: [
      {
        clientId: "client_1",
        field: "business",
        value: "Кофейня у метро",
        source: { kind: "manual" },
        updatedAt: now,
      },
    ],
    runs: [
      {
        id: "run_1",
        serverJobId: "job_1",
        clientId: "client_1",
        projectId: "project_1",
        agent: "smm",
        kind: "smm",
        status: "done",
        input: "Контент-план",
        steps: [{ title: "Анализ", status: "done" }],
        progressPercent: 100,
        progressLabel: "Готово",
        error: "",
        resultText: "Короткий результат",
        fullText: "Полный результат",
        manualChecks: ["Проверить цены"],
        createdAt: now,
        updatedAt: now,
        finishedAt: now,
      },
    ],
    reports: [
      {
        id: "report_1",
        runId: "run_1",
        clientId: "client_1",
        title: "Контент-план",
        kind: "smm",
        html: "<html>Отчёт</html>",
        json: "{}",
        createdAt: now,
      },
    ],
  });
}

test("backup data roundtrip keeps all entities", () => {
  const source = sampleData();
  const parsed = parseBackupData(JSON.parse(JSON.stringify(source)));
  assert.equal(parsed.format, BACKUP_DATA_FORMAT);
  assert.equal(parsed.version, BACKUP_DATA_VERSION);
  assert.deepEqual(backupSummary(parsed), {
    clients: 1,
    projects: 1,
    documents: 1,
    runs: 1,
    reports: 1,
  });
  assert.equal(parsed.profile?.displayName, "Анна");
  assert.equal(parsed.documents[0].document.blocks[0].kind, "heading");
  assert.equal(parsed.dossierAnswers[0].value, "Кофейня у метро");
  assert.equal(parsed.reports[0].runId, "run_1");
  assert.equal(parsed.onboarding.currentStep, "first_result");
});

test("backup parser keeps the demo marker", () => {
  const raw = JSON.parse(JSON.stringify(sampleData()));
  raw.clients[0].isDemo = true;
  const parsed = parseBackupData(raw);
  assert.equal(parsed.clients[0].isDemo, true);
});

test("backup parser drops dangling references and invalid rows", () => {
  const source = sampleData();
  const raw = JSON.parse(JSON.stringify(source));
  raw.projects.push({
    id: "project_orphan",
    clientId: "missing_client",
    name: "Сирота",
    status: "active",
    createdAt: 1,
    updatedAt: 1,
  });
  raw.dossierAnswers.push({
    clientId: "missing_client",
    field: "business",
    value: "Не должно попасть",
    source: { kind: "manual" },
    updatedAt: 1,
  });
  raw.runs.push({
    ...source.runs[0],
    id: "run_orphan",
    clientId: "missing_client",
    projectId: "project_orphan",
  });
  raw.reports.push({
    ...source.reports[0],
    id: "report_orphan",
    runId: "missing_run",
  });

  const parsed = parseBackupData(raw);
  assert.equal(parsed.projects.length, 1);
  assert.equal(parsed.dossierAnswers.length, 1);
  assert.equal(parsed.runs.length, 2);
  const orphanRun = parsed.runs.find((run) => run.id === "run_orphan");
  assert.equal(orphanRun?.clientId, null);
  assert.equal(orphanRun?.projectId, null);
  assert.equal(parsed.reports.length, 1);
  assert.equal(parsed.reports[0].id, "report_1");
});

test("backup parser rejects wrong format and version", () => {
  assert.throws(
    () => parseBackupData({ format: "other", version: 1 }),
    BackupError,
  );
  assert.throws(
    () => parseBackupData({ format: BACKUP_DATA_FORMAT, version: 99 }),
    BackupError,
  );
  assert.throws(() => parseBackupData(null), BackupError);
});

test("backup passphrase must be at least 8 characters", () => {
  assert.ok(validateBackupPassphrase("1234567"));
  assert.equal(validateBackupPassphrase("12345678"), null);
  assert.ok(validateBackupPassphrase("   short   "));
});
