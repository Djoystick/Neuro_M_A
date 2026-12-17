// Шлюз обрывает генерацию на ~120 с (HTTP 524). Ошибку таймаута надо отличать от
// смыслового отказа модели: повтор с меньшим бюджетом помогает только в первом случае.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isTimeoutError } from "../src/text/retry.ts";

test("таймаут шлюза распознаётся", () => {
  assert.equal(isTimeoutError(new Error("таймаут 90 с")), true);
  assert.equal(isTimeoutError(new Error("HTTP 524 <!DOCTYPE html>")), true);
  assert.equal(isTimeoutError(new Error("HTTP 504")), true);
});

test("отказ канала и лимит не считаются таймаутом", () => {
  assert.equal(isTimeoutError(new Error("HTTP 503 model_unavailable")), false);
  assert.equal(isTimeoutError(new Error("HTTP 429")), false);
  assert.equal(isTimeoutError(new Error("HTTP 403 forbidden")), false);
});
