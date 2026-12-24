export const ONBOARDING_STEPS = [
  "welcome",
  "profile",
  "first_client",
  "first_run",
  "first_result",
  "codes",
] as const;

export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

export type OnboardingSnapshot = {
  currentStep: OnboardingStep;
  completedSteps: OnboardingStep[];
  completed: boolean;
};

export const TOTAL_ONBOARDING_STEPS = ONBOARDING_STEPS.length;

export function initialOnboarding(): OnboardingSnapshot {
  return { currentStep: "welcome", completedSteps: [], completed: false };
}

const LEGACY_ONBOARDING_STEPS: Record<string, OnboardingStep> = {
  tour: "codes",
};

function normalizeOnboardingStep(value: unknown): OnboardingStep | null {
  if (typeof value !== "string") return null;
  const mapped = LEGACY_ONBOARDING_STEPS[value] ?? value;
  return (ONBOARDING_STEPS as readonly string[]).includes(mapped)
    ? (mapped as OnboardingStep)
    : null;
}

/** Repairs persisted state: unknown steps reset to welcome, step order stays canonical. */
export function normalizeOnboarding(raw: unknown): OnboardingSnapshot {
  if (!raw || typeof raw !== "object") return initialOnboarding();
  const record = raw as Record<string, unknown>;
  const completed = record.completed === true;
  const rawSteps = Array.isArray(record.completedSteps) ? record.completedSteps : [];
  const mappedSteps = rawSteps
    .map(normalizeOnboardingStep)
    .filter((step): step is OnboardingStep => step !== null);
  const completedSteps = ONBOARDING_STEPS.filter(
    (step) => mappedSteps.includes(step) || completed,
  );
  const currentStep = completed
    ? ONBOARDING_STEPS[ONBOARDING_STEPS.length - 1]
    : normalizeOnboardingStep(record.currentStep) ?? "welcome";
  return { currentStep, completedSteps, completed };
}

export function completeOnboardingStep(
  snapshot: OnboardingSnapshot,
  step: OnboardingStep,
): OnboardingSnapshot {
  const completedSteps = ONBOARDING_STEPS.filter(
    (item) => item === step || snapshot.completedSteps.includes(item),
  );
  if (step === "welcome") {
    return { currentStep: "profile", completedSteps, completed: false };
  }
  if (step === "profile") {
    return { currentStep: "first_client", completedSteps, completed: false };
  }
  if (step === "first_client") {
    return { currentStep: "first_run", completedSteps, completed: false };
  }
  if (step === "first_run") {
    return { currentStep: "first_result", completedSteps, completed: false };
  }
  if (step === "first_result") {
    return { currentStep: "codes", completedSteps, completed: false };
  }
  return { currentStep: "codes", completedSteps, completed: true };
}

export function onboardingProgress(snapshot: OnboardingSnapshot): {
  current: number;
  total: number;
  label: string;
} {
  const index = Math.max(0, ONBOARDING_STEPS.indexOf(snapshot.currentStep));
  const current = index + 1;
  return {
    current,
    total: TOTAL_ONBOARDING_STEPS,
    label: `Шаг ${current} из ${TOTAL_ONBOARDING_STEPS}`,
  };
}
