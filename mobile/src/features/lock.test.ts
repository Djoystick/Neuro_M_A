import assert from "node:assert/strict";
import { test } from "node:test";

import {
  INITIAL_PIN_ATTEMPT_STATE,
  MAX_PIN_ATTEMPTS,
  PIN_LOCKOUT_MS,
  canAttemptPin,
  cooldownRemainingMs,
  isValidPin,
  normalizePinInput,
  parseAppLockConfig,
  pinValidationMessage,
  registerFailedPinAttempt,
  shouldLockOnAppStateChange,
} from "./lock";

test("normalizePinInput оставляет только цифры и ограничивает 6 знаками", () => {
  assert.equal(normalizePinInput("12a3-45 67"), "123456");
  assert.equal(normalizePinInput(""), "");
});

test("isValidPin и pinValidationMessage проверяют 4–6 цифр", () => {
  assert.equal(isValidPin("123"), false);
  assert.equal(isValidPin("1234"), true);
  assert.equal(isValidPin("123456"), true);
  assert.equal(isValidPin("1234567"), false);
  assert.equal(isValidPin("12ab"), false);
  assert.match(pinValidationMessage("123") ?? "", /от 4 до 6/);
  assert.match(pinValidationMessage("12ab") ?? "", /только из цифр/);
  assert.equal(pinValidationMessage("4821"), null);
});

test("после пятой ошибки PIN блокируется на 30 секунд", () => {
  let state = INITIAL_PIN_ATTEMPT_STATE;
  const start = 1_000_000;
  for (let attempt = 1; attempt < MAX_PIN_ATTEMPTS; attempt += 1) {
    state = registerFailedPinAttempt(state, start);
    assert.equal(canAttemptPin(state, start), true);
    assert.equal(state.failures, attempt);
  }
  state = registerFailedPinAttempt(state, start);
  assert.equal(state.failures, 0);
  assert.equal(state.lockedUntil, start + PIN_LOCKOUT_MS);
  assert.equal(canAttemptPin(state, start), false);
  assert.equal(canAttemptPin(state, start + PIN_LOCKOUT_MS - 1), false);
  assert.equal(canAttemptPin(state, start + PIN_LOCKOUT_MS), true);
  assert.equal(cooldownRemainingMs(state, start + 10_000), PIN_LOCKOUT_MS - 10_000);
  assert.equal(registerFailedPinAttempt(state, start + 1).lockedUntil, state.lockedUntil);
});

test("фон блокирует приложение без задержки, кроме системного биометрического окна", () => {
  const base = {
    previous: "active",
    next: "background",
    promptActive: false,
    signedIn: true,
    hasLockConfig: true,
  };
  assert.equal(shouldLockOnAppStateChange(base), true);
  assert.equal(shouldLockOnAppStateChange({ ...base, promptActive: true }), false);
  assert.equal(shouldLockOnAppStateChange({ ...base, next: "active" }), false);
  assert.equal(shouldLockOnAppStateChange({ ...base, previous: "background" }), false);
  assert.equal(shouldLockOnAppStateChange({ ...base, signedIn: false }), false);
  assert.equal(shouldLockOnAppStateChange({ ...base, hasLockConfig: false }), false);
});

test("parseAppLockConfig отклоняет повреждённый конфиг и принимает валидный", () => {
  const valid = {
    version: 1,
    userId: 7,
    pinSalt: "0123456789abcdef",
    pinHash: "a".repeat(64),
    biometric: true,
    updatedAt: 123456,
  };
  assert.deepEqual(parseAppLockConfig(valid), valid);
  assert.equal(parseAppLockConfig({ ...valid, pinHash: "short" }), null);
  assert.equal(parseAppLockConfig({ ...valid, userId: 0 }), null);
  assert.equal(parseAppLockConfig({ ...valid, biometric: "yes" }), null);
  assert.equal(parseAppLockConfig(null), null);
});
