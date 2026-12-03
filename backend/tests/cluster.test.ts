import { test } from "node:test";
import assert from "node:assert/strict";
import { findMissingKeys } from "../src/tools/cluster.ts";

test("findMissingKeys: все ключи на месте — пусто", () => {
  assert.deepEqual(findMissingKeys("ремонт генератора, замена стартера", "| Ремонт | ремонт генератора, замена стартера |"), []);
});

test("findMissingKeys: потерянный ключ находится", () => {
  const missing = findMissingKeys("ремонт генератора, замена стартера, ремонт проводки автомобиля", "ремонт генератора, замена стартера");
  assert.deepEqual(missing, ["ремонт проводки автомобиля"]);
});

test("findMissingKeys: регистр не важен", () => {
  assert.deepEqual(findMissingKeys("Ремонт Генератора", "ремонт генератора"), []);
});

test("findMissingKeys: тема без запятых не проверяется", () => {
  assert.deepEqual(findMissingKeys("беговые кроссовки", ""), []);
});
