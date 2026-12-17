// Рейтинг: порядок из прогона качества, отдельно от реестра; автоприменение только
// когда два прогона согласны по верхушке слота.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyRanking, canAutoApply, modelKey, providerRank, topKeys, type Ranking } from "../src/models/ranking.ts";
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
