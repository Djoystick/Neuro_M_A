import assert from "node:assert/strict";
import test from "node:test";

import type { LocalChecklist, LocalClient, LocalProject } from "@/db/types";

import { buildChecklist, buildClientTree } from "./clients";

function client(overrides: Partial<LocalClient> = {}): LocalClient {
  return {
    id: "client_1",
    name: "Клиент",
    industry: "",
    city: "",
    notes: "",
    isDemo: false,
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

function project(overrides: Partial<LocalProject> = {}): LocalProject {
  return {
    id: "project_1",
    clientId: "client_1",
    name: "Проект",
    status: "active",
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

test("buildClientTree groups projects and sorts clients by update time", () => {
  const tree = buildClientTree(
    [
      client({ id: "old", name: "Старый", updatedAt: 10 }),
      client({ id: "new", name: "Новый", updatedAt: 20 }),
    ],
    [
      project({ id: "p2", clientId: "new", name: "Второй", createdAt: 2 }),
      project({ id: "p1", clientId: "new", name: "Первый", createdAt: 1 }),
    ],
  );

  assert.deepEqual(
    tree.map((item) => item.id),
    ["new", "old"],
  );
  assert.deepEqual(
    tree[0]?.projects.map((item) => item.id),
    ["p1", "p2"],
  );
  assert.deepEqual(tree[1]?.projects, []);
});

test("buildChecklist reflects client creation and keeps future steps unavailable", () => {
  const empty: LocalChecklist = {
    hasClient: false,
    hasDossier: false,
    hasDocument: false,
    hasRun: false,
    hasReport: false,
  };
  const fresh = buildChecklist(empty);
  assert.equal(fresh.length, 5);
  assert.equal(fresh[0]?.available, true);
  assert.equal(fresh[0]?.done, false);
  assert.equal(
    fresh.filter((item) => item.available).length,
    1,
  );

  const withClient = buildChecklist({ ...empty, hasClient: true, hasRun: true });
  assert.equal(withClient[0]?.done, true);
  assert.equal(
    withClient.filter((item) => item.available).map((item) => item.id).join(","),
    "client,dossier,document,run",
  );
  assert.equal(withClient.find((item) => item.id === "run")?.done, true);
  const withDossier = buildChecklist({
    ...empty,
    hasClient: true,
    hasDossier: true,
  });
  assert.equal(withDossier.find((item) => item.id === "dossier")?.done, true);

  const withReport = buildChecklist({
    ...empty,
    hasClient: true,
    hasRun: true,
    hasReport: true,
  });
  const report = withReport.find((item) => item.id === "report");
  assert.equal(report?.done, true);
  assert.equal(report?.available, true);
});
