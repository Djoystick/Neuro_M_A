import assert from "node:assert/strict";
import test from "node:test";

import {
  completeOnboardingStep,
  initialOnboarding,
  normalizeOnboarding,
  onboardingProgress,
} from "./onboarding";

test("initial onboarding starts at welcome and is not completed", () => {
  const snapshot = initialOnboarding();
  assert.deepEqual(snapshot, {
    currentStep: "welcome",
    completedSteps: [],
    completed: false,
  });
  assert.deepEqual(onboardingProgress(snapshot), {
    current: 1,
    total: 6,
    label: "Шаг 1 из 6",
  });
});

test("welcome -> profile -> first_client -> first_run -> first_result -> codes completes all steps", () => {
  const afterWelcome = completeOnboardingStep(initialOnboarding(), "welcome");
  assert.equal(afterWelcome.currentStep, "profile");
  assert.equal(afterWelcome.completed, false);
  assert.deepEqual(afterWelcome.completedSteps, ["welcome"]);
  assert.equal(onboardingProgress(afterWelcome).current, 2);

  const afterProfile = completeOnboardingStep(afterWelcome, "profile");
  assert.equal(afterProfile.currentStep, "first_client");
  assert.equal(afterProfile.completed, false);
  assert.deepEqual(afterProfile.completedSteps, ["welcome", "profile"]);
  assert.equal(onboardingProgress(afterProfile).current, 3);

  const afterClient = completeOnboardingStep(afterProfile, "first_client");
  assert.equal(afterClient.currentStep, "first_run");
  assert.equal(afterClient.completed, false);
  assert.deepEqual(afterClient.completedSteps, [
    "welcome",
    "profile",
    "first_client",
  ]);
  assert.equal(onboardingProgress(afterClient).current, 4);

  const afterRun = completeOnboardingStep(afterClient, "first_run");
  assert.equal(afterRun.currentStep, "first_result");
  assert.equal(afterRun.completed, false);
  assert.equal(onboardingProgress(afterRun).current, 5);

  const afterResult = completeOnboardingStep(afterRun, "first_result");
  assert.equal(afterResult.currentStep, "codes");
  assert.equal(afterResult.completed, false);
  assert.deepEqual(afterResult.completedSteps, [
    "welcome",
    "profile",
    "first_client",
    "first_run",
    "first_result",
  ]);
  assert.equal(onboardingProgress(afterResult).current, 6);

  const finished = completeOnboardingStep(afterResult, "codes");
  assert.equal(finished.currentStep, "codes");
  assert.equal(finished.completed, true);
  assert.deepEqual(finished.completedSteps, [
    "welcome",
    "profile",
    "first_client",
    "first_run",
    "first_result",
    "codes",
  ]);
});

test("normalizeOnboarding repairs broken or legacy state", () => {
  assert.deepEqual(normalizeOnboarding(null), initialOnboarding());

  const repaired = normalizeOnboarding({
    currentStep: "unknown",
    completedSteps: ["unknown", "welcome"],
    completed: false,
  });
  assert.equal(repaired.currentStep, "welcome");
  assert.deepEqual(repaired.completedSteps, ["welcome"]);
  assert.equal(repaired.completed, false);

  const legacyCompleted = normalizeOnboarding({
    currentStep: "profile",
    completed: true,
  });
  assert.deepEqual(legacyCompleted.completedSteps, [
    "welcome",
    "profile",
    "first_client",
    "first_run",
    "first_result",
    "codes",
  ]);
  assert.equal(legacyCompleted.currentStep, "codes");
  assert.equal(legacyCompleted.completed, true);

  const legacyOnTour = normalizeOnboarding({
    currentStep: "tour",
    completedSteps: [
      "welcome",
      "profile",
      "first_client",
      "first_run",
      "first_result",
      "tour",
    ],
    completed: false,
  });
  assert.equal(legacyOnTour.currentStep, "codes");
  assert.equal(legacyOnTour.completed, false);
  assert.deepEqual(legacyOnTour.completedSteps, [
    "welcome",
    "profile",
    "first_client",
    "first_run",
    "first_result",
    "codes",
  ]);
});

test("completed onboarding resumes on canonical last step", () => {
  const resumed = normalizeOnboarding({
    currentStep: "bogus",
    completedSteps: ["welcome", "profile"],
    completed: true,
  });
  assert.equal(resumed.currentStep, "codes");
  assert.equal(resumed.completed, true);
  assert.equal(onboardingProgress(resumed).current, 6);
});
