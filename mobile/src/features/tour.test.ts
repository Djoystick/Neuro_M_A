import assert from "node:assert/strict";
import test from "node:test";

import {
  TOUR_VERSION,
  beginTourState,
  buildTourSteps,
  completeTourState,
  initialTourState,
  nextTourStep,
  normalizeTourState,
  previousTourStep,
  resolveTourRoute,
  resolveTourStepIndex,
  routePathname,
  shouldAutoStartTour,
  skipTourState,
  tourProgress,
} from "./tour";

test("initial tour is pending and auto-starts", () => {
  const state = initialTourState();
  assert.deepEqual(state, {
    version: TOUR_VERSION,
    status: "pending",
    stepId: null,
    updatedAt: 0,
  });
  assert.equal(shouldAutoStartTour(state), true);
});

test("buildTourSteps skips dynamic steps without data and fills placeholders with data", () => {
  const base = buildTourSteps();
  const baseIds = base.map((step) => step.id);
  assert.equal(base.length, 21);
  assert.equal(baseIds.includes("client-detail"), false);
  assert.equal(baseIds.includes("dossier"), false);
  assert.equal(baseIds.includes("project"), false);
  assert.equal(baseIds.includes("import"), false);
  assert.equal(baseIds.includes("run-detail"), false);
  assert.equal(baseIds.includes("report"), false);
  assert.equal(baseIds.includes("devices"), true);
  assert.equal(baseIds.includes("recovery-codes"), true);
  assert.equal(new Set(baseIds).size, baseIds.length);

  const full = buildTourSteps({
    latestClientId: "client/1",
    latestProjectId: "project 2",
    latestRunId: "run_3",
    latestReportRunId: "run_4",
    latestDocumentId: "doc 5",
  });
  assert.equal(full.length, 27);
  assert.equal(new Set(full.map((step) => step.id)).size, full.length);
  assert.equal(
    full.find((step) => step.id === "client-detail")?.route,
    "/client/client%2F1",
  );
  assert.equal(
    full.find((step) => step.id === "project")?.route,
    "/project/project%202",
  );
  assert.equal(
    full.find((step) => step.id === "run-detail")?.route,
    "/run/run_3",
  );
  assert.equal(
    full.find((step) => step.id === "report")?.route,
    "/report/run_4",
  );
  assert.equal(
    full.find((step) => step.id === "import")?.route,
    "/import/doc%205",
  );
  assert.equal(
    full.find((step) => step.id === "run-new")?.route,
    "/run/new?kind=smm",
  );
});

test("resolveTourRoute reports missing params and routePathname strips query", () => {
  assert.equal(resolveTourRoute("/client/:latestClientId", {}), null);
  assert.equal(
    resolveTourRoute("/client/:latestClientId", { latestClientId: "" }),
    null,
  );
  assert.equal(resolveTourRoute("/run/new?kind=smm"), "/run/new?kind=smm");
  assert.equal(routePathname("/run/new?kind=smm"), "/run/new");
  assert.equal(routePathname("/"), "/");
});

test("normalizeTourState repairs broken or legacy state", () => {
  assert.deepEqual(normalizeTourState(null), initialTourState());
  assert.deepEqual(normalizeTourState("bad"), initialTourState());
  assert.deepEqual(normalizeTourState({ version: 1, status: "completed" }), initialTourState());

  const repairing = normalizeTourState({
    version: TOUR_VERSION,
    status: "unknown",
    stepId: "clients-new",
    updatedAt: 12,
  });
  assert.deepEqual(repairing, {
    version: TOUR_VERSION,
    status: "pending",
    stepId: null,
    updatedAt: 12,
  });

  const active = normalizeTourState({
    version: TOUR_VERSION,
    status: "in_progress",
    stepId: " studio-employees ",
    updatedAt: 25,
  });
  assert.equal(active.status, "in_progress");
  assert.equal(active.stepId, " studio-employees ");
  assert.equal(shouldAutoStartTour(active), true);

  const activeWithoutStep = normalizeTourState({
    version: TOUR_VERSION,
    status: "in_progress",
    stepId: "",
    updatedAt: 30,
  });
  assert.equal(activeWithoutStep.stepId, null);
  assert.equal(shouldAutoStartTour(activeWithoutStep), true);

  const completed = normalizeTourState({
    version: TOUR_VERSION,
    status: "completed",
    stepId: "settings-security",
    updatedAt: 40,
  });
  assert.deepEqual(completed, {
    version: TOUR_VERSION,
    status: "completed",
    stepId: null,
    updatedAt: 40,
  });
  assert.equal(shouldAutoStartTour(completed), false);
  assert.equal(shouldAutoStartTour(skipTourState()), false);
});

test("tour step helpers navigate, clamp and resume by id", () => {
  const steps = buildTourSteps({ latestClientId: "c1" });

  assert.equal(resolveTourStepIndex(steps, "home-intro"), 0);
  assert.equal(
    resolveTourStepIndex(steps, "dossier"),
    steps.findIndex((step) => step.id === "dossier"),
  );
  assert.equal(resolveTourStepIndex(steps, "missing-step"), 0);
  assert.equal(resolveTourStepIndex(steps, null), 0);
  assert.equal(resolveTourStepIndex([], "home-intro"), 0);

  assert.deepEqual(nextTourStep(steps, 0), { index: 1, completed: false });
  assert.deepEqual(nextTourStep(steps, steps.length - 1), {
    index: steps.length - 1,
    completed: true,
  });
  assert.deepEqual(nextTourStep([], 0), { index: 0, completed: true });
  assert.equal(previousTourStep(0), 0);
  assert.equal(previousTourStep(5), 4);

  assert.deepEqual(tourProgress(steps, 0), {
    current: 1,
    total: steps.length,
    label: `Шаг 1 из ${steps.length}`,
  });
  assert.deepEqual(tourProgress([], 0), {
    current: 0,
    total: 0,
    label: "Шаг 0 из 0",
  });

  assert.equal(beginTourState("clients-new", 7).status, "in_progress");
  assert.equal(beginTourState("clients-new", 7).stepId, "clients-new");
  assert.equal(completeTourState(8).status, "completed");
  assert.equal(skipTourState(9).status, "skipped");
});
