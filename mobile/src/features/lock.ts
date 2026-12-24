export const PIN_MIN_LENGTH = 4;
export const PIN_MAX_LENGTH = 6;
export const MAX_PIN_ATTEMPTS = 5;
export const PIN_LOCKOUT_MS = 30_000;

export function normalizePinInput(value: string): string {
  return value.replace(/[^0-9]/g, "").slice(0, PIN_MAX_LENGTH);
}

export function isValidPin(pin: string): boolean {
  return /^[0-9]{4,6}$/.test(pin);
}

export function pinValidationMessage(pin: string): string | null {
  if (!/^[0-9]+$/.test(pin)) return "PIN должен состоять только из цифр";
  if (pin.length < PIN_MIN_LENGTH || pin.length > PIN_MAX_LENGTH) {
    return "PIN должен быть от 4 до 6 цифр";
  }
  return null;
}

export type PinAttemptState = {
  failures: number;
  lockedUntil: number;
};

export const INITIAL_PIN_ATTEMPT_STATE: PinAttemptState = {
  failures: 0,
  lockedUntil: 0,
};

export function cooldownRemainingMs(
  state: PinAttemptState,
  now = Date.now(),
): number {
  return Math.max(0, state.lockedUntil - now);
}

export function canAttemptPin(
  state: PinAttemptState,
  now = Date.now(),
): boolean {
  return cooldownRemainingMs(state, now) === 0;
}

export function registerFailedPinAttempt(
  state: PinAttemptState,
  now = Date.now(),
): PinAttemptState {
  if (!canAttemptPin(state, now)) return state;
  const failures = state.failures + 1;
  if (failures >= MAX_PIN_ATTEMPTS) {
    return { failures: 0, lockedUntil: now + PIN_LOCKOUT_MS };
  }
  return { failures, lockedUntil: 0 };
}

export function shouldLockOnAppStateChange(input: {
  previous: string;
  next: string;
  promptActive: boolean;
  signedIn: boolean;
  hasLockConfig: boolean;
}): boolean {
  return (
    input.next === "background" &&
    input.previous !== "background" &&
    !input.promptActive &&
    input.signedIn &&
    input.hasLockConfig
  );
}

export type AppLockConfig = {
  version: 1;
  userId: number;
  pinSalt: string;
  pinHash: string;
  biometric: boolean;
  updatedAt: number;
};

const HEX_SALT_RE = /^[0-9a-f]{16,128}$/i;
const HEX_HASH_RE = /^[0-9a-f]{64}$/i;

export function parseAppLockConfig(raw: unknown): AppLockConfig | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  if (value.version !== 1) return null;
  if (typeof value.userId !== "number" || !Number.isInteger(value.userId) || value.userId <= 0) {
    return null;
  }
  if (typeof value.pinSalt !== "string" || !HEX_SALT_RE.test(value.pinSalt)) return null;
  if (typeof value.pinHash !== "string" || !HEX_HASH_RE.test(value.pinHash)) return null;
  if (typeof value.biometric !== "boolean") return null;
  if (typeof value.updatedAt !== "number" || !Number.isFinite(value.updatedAt)) return null;
  return {
    version: 1,
    userId: value.userId,
    pinSalt: value.pinSalt,
    pinHash: value.pinHash,
    biometric: value.biometric,
    updatedAt: value.updatedAt,
  };
}
