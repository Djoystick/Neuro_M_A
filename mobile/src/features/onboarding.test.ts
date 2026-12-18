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
    total: 3,
    label: "Шаг 1 из 3",
  });
});

test("welcome -> profile -> first_client -> completed advances progress", () => {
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

  const finished = completeOnboardingStep(afterProfile, "first_client");
  assert.equal(finished.currentStep, "first_client");
  assert.equal(finished.completed, true);
  assert.deepEqual(finished.completedSteps, [
    "welcome",
    "profile",
    "first_client",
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
  ]);
  assert.equal(legacyCompleted.currentStep, "first_client");
  assert.equal(legacyCompleted.completed, true);
});

test("completed onboarding resumes on canonical last step", () => {
  const resumed = normalizeOnboarding({
    currentStep: "bogus",
    completedSteps: ["welcome", "profile"],
    completed: true,
  });
  assert.equal(resumed.currentStep, "first_client");
  assert.equal(resumed.completed, true);
  assert.equal(onboardingProgress(resumed).current, 3);
});
