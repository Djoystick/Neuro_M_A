// /goal + сравнение с конкурентами (0.26.0): шаг добавляется кодом, алиасы и роль в каталоге.
import { test } from "node:test";
import assert from "node:assert/strict";

const { parsePlan, needsCompetitorCompare, withCompareStep, needsSemantics, withSemanticsStep } = await import("../src/tools/goal.ts");
const { staffRole } = await import("../src/staff.ts");

test("цель про конкурентов распознаётся, обычная — нет", () => {
  assert.equal(needsCompetitorCompare("сравни нас с конкурентами и предложи план"), true);
  assert.equal(needsCompetitorCompare("сравнение с соперниками по постам"), true);
  assert.equal(needsCompetitorCompare("нужен контент-план на две недели"), false);
});

test("шаг сравнения встаёт после analyze и не дублируется", () => {
  const plan = [{ employee: "analyze", arg: "https://x.ru" }, { employee: "smm", arg: "посты" }];
  const out = withCompareStep(plan, "сравни с конкурентами");
  assert.deepEqual(out.map((p) => p.employee), ["analyze", "compare", "smm"]);
  assert.equal(withCompareStep(out, "сравни с конкурентами").length, 3);
});

test("без analyze сравнение встаёт после cluster; цепочка не длиннее 4 шагов", () => {
  const out = withCompareStep([{ employee: "cluster", arg: "ключи" }, { employee: "brief", arg: "тз" }], "сравнение с конкурентами");
  assert.deepEqual(out.map((p) => p.employee), ["cluster", "compare", "brief"]);
  const long = withCompareStep([{ employee: "analyze", arg: "u" }, { employee: "cluster", arg: "k" }, { employee: "brief", arg: "b" }, { employee: "smm", arg: "s" }], "конкуренты");
  assert.ok(long.length <= 4);
  assert.ok(long.some((p) => p.employee === "compare"));
});

test("цель про семантику добавляет cluster после analyze и не дублирует его", () => {
  assert.equal(needsSemantics("собери семантику по услугам"), true);
  assert.equal(needsSemantics("нужен контент-план"), false);
  const plan = [{ employee: "analyze", arg: "https://x.ru" }, { employee: "brief", arg: "ТЗ" }];
  const out = withSemanticsStep(plan, "разбери сайт, собери семантику и сделай ТЗ");
  assert.deepEqual(out.map((p) => p.employee), ["analyze", "cluster", "brief"]);
  assert.equal(withSemanticsStep(out, "семантика").length, out.length);
  const long = withSemanticsStep([
    { employee: "analyze", arg: "u" }, { employee: "compare", arg: "" },
    { employee: "brief", arg: "b" }, { employee: "smm", arg: "s" },
  ], "ключи");
  assert.ok(long.length <= 4);
});

test("алиас «сравнение» из плана менеджера превращается в compare", () => {
  const plan = parsePlan('[{"employee":"сравнение","arg":"","why":"конкуренты"}]');
  assert.equal(plan[0].employee, "compare");
});

test("роль сравнения есть в каталоге и бесплатна", () => {
  const role = staffRole("compare");
  assert.ok(role);
  assert.equal(role!.tier, "free");
  assert.equal(role!.available, true);
});
