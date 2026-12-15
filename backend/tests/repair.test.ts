// Страховка формата: разделы инструментов не должны зависеть от того, какую модель
// отдал шлюз. Проверяем счётчики маркеров и решение «переписывать или нет».
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.APP_DB_PATH = process.env.APP_DB_PATH ?? "data/test-repair.db";
const { missingMarkers, countMarkers, enforceMarkers } = await import("../src/repair.ts");

test("missingMarkers находит потерянные разделы", () => {
  const text = "**Интент:** транзакционный\n**Что работает:** цена в сниппете";
  assert.deepEqual(missingMarkers(text, ["Интент", "Что работает", "Что теряет"]), ["Что теряет"]);
  assert.equal(countMarkers(text, ["Интент", "Что работает", "Что теряет"]), 2);
});

test("enforceMarkers не зовёт модель, если формат на месте", async () => {
  const text = "### 1. Цель\n### 2. Структура";
  const out = await enforceMarkers("writing", "sys", text, ["### 1", "### 2"], "бриф");
  assert.equal(out, text);
});
