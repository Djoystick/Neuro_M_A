// Балл качества: формат/полнота/факты/гигиена детерминированы, язык — судья.
// Тесты держат главное свойство: за «красивый, но пустой» текст балл не растёт.
import { test } from "node:test";
import assert from "node:assert/strict";
import { scoreDeterministic, mergeJudge, duplicateRatio, looksTruncated } from "../src/quality/score.ts";
import type { Check } from "../src/quality/tasks.ts";

const ok = (criterion: Check["criterion"], label: string): Check => ({ criterion, label, ok: true });
const bad = (criterion: Check["criterion"], label: string): Check => ({ criterion, label, ok: false });

const LONG = "Абзац про выезд и диагностику. ".repeat(80);

test("полный ответ с выполненными проверками близок к максимуму", () => {
  const checks = [ok("format", "a"), ok("format", "b"), ok("completeness", "c"), ok("facts", "d"), ok("language", "e")];
  const s = scoreDeterministic(LONG, checks, 500);
  assert.equal(s.criteria.format, 30);
  assert.equal(s.criteria.facts, 20);
  assert.ok(s.criteria.completeness >= 18, `полнота ${s.criteria.completeness}`);
  const merged = mergeJudge(s, 100);
  assert.ok(merged.total >= 97, `итог ${merged.total}`);
});

test("пропущенный раздел снимает часть балла формата", () => {
  const checks = [ok("format", "a"), bad("format", "b"), ok("facts", "d")];
  const s = scoreDeterministic(LONG, checks, 500);
  assert.equal(s.criteria.format, 15);
});

test("короткий ответ не добирает полноту даже при выполненных проверках", () => {
  const checks = [ok("completeness", "c")];
  const short = scoreDeterministic("Коротко.", checks, 2000);
  const full = scoreDeterministic(LONG.padEnd(3000, " море слов и пользы, конкретика, цифры, сроки."), checks, 2000);
  assert.ok(short.criteria.completeness < full.criteria.completeness);
});

test("артефакты, повторы и обрыв стоят баллов гигиены", () => {
  const dup = "Один и тот же длинный абзац про услуги и цены в Алчевске, который не меняется.\n\n".repeat(6);
  const text = `${dup}хвост [object Object]`;
  const s = scoreDeterministic(text, [], 100);
  assert.ok(s.criteria.hygiene < 10, `гигиена ${s.criteria.hygiene}`);
  assert.ok(s.notes.some((n) => n.includes("артефакт")));
  assert.ok(s.notes.some((n) => n.includes("повторов") || n.includes("обрезанным")));
});

test("штампы режут оценку языка вдвое", () => {
  const checks = [bad("language", "без AI-штампов")];
  const s = scoreDeterministic("В современном мире важно отметить, что это не просто услуга.", checks, 10);
  const merged = mergeJudge(s, 90);
  assert.equal(merged.criteria.language, 9);
});

test("судья недоступен — язык засчитывается наполовину, а не максимумом", () => {
  const s = scoreDeterministic(LONG, [ok("language", "e")], 10);
  const merged = mergeJudge(s, null);
  assert.equal(merged.criteria.language, 10);
  assert.ok(merged.notes.some((n) => n.includes("судья недоступен")));
});

test("повторы и обрыв считаются по тексту, а не по проверкам", () => {
  assert.equal(duplicateRatio("короткий\n\nещё"), 0);
  assert.ok(duplicateRatio("Длинный абзац про выездную диагностику в Алчевске и ремонт генератора.\n\n".repeat(5)) > 0.7);
  assert.equal(looksTruncated("Готово по делу."), false);
  assert.equal(looksTruncated("и тут текст обрывается на полуслове без конца"), true);
});
