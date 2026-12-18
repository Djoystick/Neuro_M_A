// Рейтинг: порядок из прогона качества, отдельно от реестра; автоприменение только
// когда два прогона согласны по верхушке слота.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyRanking, canAutoApply, modelKey, providerRank, rankModels, topKeys, type Ranking } from "../src/models/ranking.ts";
import type { ModelEntry } from "../src/types.ts";

const entry = (model: string, base: string, prio: number): ModelEntry => ({ model, base_url: base, priority: prio });

const A = entry("deepseek-v4.1-flash-1017", "https://api.reformboss.com/v1", 1);
const B = entry("qwen3.8", "https://ru.nexus-ai-gateway.ru/v1", 2);
const C = entry("gpt-6.2-astra", "https://ru.nexus-ai-gateway.ru/v1", 3);

test("без файла рейтинга порядок берётся из реестра", () => {
  const out = applyRanking([C, A, B], "writing", null, (e) => modelKey(e.model, e.base_url), (e) => e.priority);
  assert.deepEqual(out.map((e) => e.model), [A.model, B.model, C.model]);
});

test("рейтинг ставит модели в свой порядок, новые не теряются", () => {
  const ranking: Ranking = { generatedAt: "x", source: "test", order: { writing: [modelKey(B.model, B.base_url), modelKey(A.model, A.base_url)] } };
  const out = applyRanking([A, B, C], "writing", ranking, (e) => modelKey(e.model, e.base_url), (e) => e.priority);
  assert.deepEqual(out.map((e) => e.model), [B.model, A.model, C.model]);
});

test("DeepSeek приоритетнее GPT, остальное после", () => {
  assert.ok(providerRank("deepseek-v4.1-flash-1017") < providerRank("gpt-6.2-astra"));
  assert.ok(providerRank("gpt-6.2-astra") < providerRank("qwen3.8"));
});

test("автоприменение: расходятся — отказ, согласны — разрешено", () => {
  const same = { writing: ["a", "b", "c"] };
  assert.equal(canAutoApply(null, same).ok, false);
  assert.equal(canAutoApply(same, { writing: ["a", "b", "c"] }).ok, true);
  const diff = canAutoApply(same, { writing: ["b", "a", "c"] });
  assert.equal(diff.ok, false);
  assert.match(diff.reason, /расходятся/);
});

test("верхушка сравнивается только по первым двум", () => {
  assert.deepEqual(topKeys({ writing: ["a", "b", "c"] }, 2), { writing: ["a", "b"] });
});

// Полоса качества: разница меньше 5 баллов — шум прогона, решает скорость.
test("внутри полосы ±5 быстрая модель выше медленной", () => {
  const out = rankModels([
    { key: "slow@iishko", score: 91, seconds: 190, model: "deepseek-v4.1-flash-1017", priority: 1 },
    { key: "fast@iishko", score: 87, seconds: 60, model: "deepseek-v4-flash", priority: 2 },
  ]);
  assert.deepEqual(out, ["fast@iishko", "slow@iishko"]);
});

test("вне полосы балл главнее скорости", () => {
  const out = rankModels([
    { key: "fast@nexus", score: 62, seconds: 20, model: "qwen3.8", priority: 1 },
    { key: "slow@iishko", score: 90, seconds: 180, model: "deepseek-v4.1-flash-1017", priority: 2 },
  ]);
  assert.deepEqual(out, ["slow@iishko", "fast@nexus"]);
});

test("внутри полосы провайдер главнее скорости: DeepSeek раньше GPT", () => {
  const out = rankModels([
    { key: "gpt@nexus", score: 90, seconds: 20, model: "gpt-6.2-astra", priority: 1 },
    { key: "ds@iishko", score: 88, seconds: 150, model: "deepseek-v4.1-flash", priority: 2 },
  ]);
  assert.deepEqual(out, ["ds@iishko", "gpt@nexus"]);
});

test("модель без прогона уходит в конец, но остаётся в пуле", () => {
  const out = rankModels([
    { key: "new@nexus", score: -1, seconds: 0, model: "deepseek-v4.1-flash-1017", priority: 1 },
    { key: "known@iishko", score: 70, seconds: 90, model: "qwen3.8", priority: 5 },
  ]);
  assert.deepEqual(out, ["known@iishko", "new@nexus"]);
});

// Реальный случай из прогона full2: qwen3.8 и MiniMax решили 0 из 8 задач,
// но стояли в пуле выше быстрой deepseek-v4-flash (85.1 балла), которой не было в реестре.
test("модель, провалившая прогон, не подменяет живую", () => {
  const out = rankModels([
    { key: "dead@nexus", score: 0, seconds: 0, model: "qwen3.8", priority: 1, solved: 0, of: 8 },
    { key: "dead2@nexus", score: 0, seconds: 0, model: "MiniMaxAI/MiniMax-M2.7", priority: 2, solved: 0, of: 8 },
    { key: "live@iishko", score: 85.1, seconds: 84, model: "deepseek-v4-flash", priority: 9, solved: 8, of: 8 },
  ]);
  assert.deepEqual(out, ["live@iishko", "dead@nexus", "dead2@nexus"]);
});

test("частично провалившая прогон (меньше 75% задач) уходит в конец", () => {
  const out = rankModels([
    { key: "half@nexus", score: 40, seconds: 30, model: "gpt-6.2-sol", priority: 1, solved: 3, of: 8 },
    { key: "ok@iishko", score: 70, seconds: 200, model: "deepseek-v4.1-flash-1017", priority: 5, solved: 8, of: 8 },
  ]);
  assert.deepEqual(out, ["ok@iishko", "half@nexus"]);
});

test("провалившая и непроверенная: сначала непроверенная (её ещё можно спасти)", () => {
  const out = rankModels([
    { key: "dead@nexus", score: 0, seconds: 0, model: "qwen3.8", priority: 1, solved: 0, of: 8 },
    { key: "new@nexus", score: -1, seconds: 0, model: "deepseek-v4.1-flash-1214", priority: 2 },
  ]);
  assert.deepEqual(out, ["new@nexus", "dead@nexus"]);
});
