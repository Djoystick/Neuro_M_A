import { test } from "node:test";
import assert from "node:assert/strict";
import { acceptEdited } from "../src/editor.ts";

const ORIGINAL = "А".repeat(400);

test("acceptEdited: нормальную правку принимаем", () => {
  const edited = "Б".repeat(300);
  assert.equal(acceptEdited(ORIGINAL, edited), edited);
});

test("acceptEdited: пустую правку отбрасываем", () => {
  assert.equal(acceptEdited(ORIGINAL, "   "), ORIGINAL);
});

test("acceptEdited: сильно обрезанную правку отбрасываем", () => {
  assert.equal(acceptEdited(ORIGINAL, "Б".repeat(100)), ORIGINAL);
});

test("acceptEdited: раздутую правку отбрасываем", () => {
  assert.equal(acceptEdited(ORIGINAL, "Б".repeat(1200)), ORIGINAL);
});
