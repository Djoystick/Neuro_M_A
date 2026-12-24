import assert from "node:assert/strict";
import test from "node:test";

import {
  TOUR_STEPS,
  TOUR_VERSION,
  beginTourState,
  buildTourSteps,
  completeTourState,
  initialTourState,
  nextTourStep,
  normalizeTourState,
  previousTourStep,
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

test("quick tour has six stable steps on core screens", () => {
  const steps = buildTourSteps();
  assert.equal(steps.length, 6);
  assert.deepEqual(
    steps.map((step) => step.id),
    [
      "home-steps",
      "clients-new",
      "studio-employees",
      "run-new",
      "runs",
      "files",
    ],
  );
  assert.deepEqual(
    steps.map((step) => routePathname(step.route)),
    ["/", "/clients", "/studio", "/run/new", "/runs", "/files"],
  );
  assert.equal(steps[3]?.route, "/run/new?kind=smm");
  assert.equal(new Set(steps.map((step) => step.id)).size, steps.length);
  assert.equal(new Set(steps.map((step) => step.targetId)).size, steps.length);
  assert.ok(steps.every((step) => step.title && step.body && step.kicker));
  assert.ok(TOUR_STEPS.length === 6);

  steps[0]!.title = "Изменено";
  assert.notEqual(buildTourSteps()[0]?.title, "Изменено");
});

test("routePathname strips query", () => {
  assert.equal(routePathname("/run/new?kind=smm"), "/run/new");
  assert.equal(routePathname("/"), "/");
});

test("normalizeTourState repairs broken or legacy state", () => {
  assert.deepEqual(normalizeTourState(null), initialTourState());
  assert.deepEqual(normalizeTourState("bad"), initialTourState());
  assert.deepEqual(
    normalizeTourState({ version: 1, status: "completed" }),
    initialTourState(),
  );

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
  const steps = buildTourSteps();

  assert.equal(resolveTourStepIndex(steps, "home-steps"), 0);
  assert.equal(
    resolveTourStepIndex(steps, "files"),
    steps.findIndex((step) => step.id === "files"),
  );
  assert.equal(resolveTourStepIndex(steps, "missing-step"), 0);
  assert.equal(resolveTourStepIndex(steps, null), 0);
  assert.equal(resolveTourStepIndex([], "home-steps"), 0);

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
