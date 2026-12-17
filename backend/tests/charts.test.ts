// Графики отчёта: проверка того, что диаграмма строится только по валидным данным
// и не превращается в «красивую картинку с выдуманными числами».
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderChart, renderCharts, chartsFromContentPlan } from "../src/charts.ts";
import { buildReport } from "../src/format.ts";
import type { ContentPlanItem } from "../src/content-plan.ts";

const item = (date: string, platform: string): ContentPlanItem => ({ date, platform, rubric: "r", topic: "t", format: "f", cta: "", needsConfirmation: false });

test("share: нужна минимум пара категорий и положительная сумма", () => {
  assert.equal(renderChart({ kind: "share", title: "Доли", items: [{ label: "A", value: 1 }] }), "");
  assert.equal(renderChart({ kind: "share", title: "Доли", items: [{ label: "A", value: 0 }, { label: "B", value: 0 }] }), "");
  assert.equal(renderChart({ kind: "share", title: "Доли", items: [{ label: "A", value: Number.NaN }, { label: "B", value: 2 }] }), "");
  const ok = renderChart({ kind: "share", title: "Доли", items: [{ label: "A", value: 3 }, { label: "B", value: 1 }] });
  assert.ok(ok.includes('class="bars"'));
  assert.ok(ok.includes("75%"));
});

test("series: столбцы от нуля, одна точка или одни нули — не график", () => {
  assert.equal(renderChart({ kind: "series", title: "Ритм", points: [{ label: "нед. 1", value: 2 }] }), "");
  assert.equal(renderChart({ kind: "series", title: "Ритм", points: [{ label: "нед. 1", value: 0 }, { label: "нед. 2", value: 0 }] }), "");
  assert.equal(renderChart({ kind: "series", title: "Ритм", points: Array.from({ length: 15 }, (_, i) => ({ label: `н${i}`, value: i })) }), "");
  const ok = renderChart({ kind: "series", title: "Ритм", points: [{ label: "нед. 1", value: 2 }, { label: "нед. 2", value: 4 }] });
  assert.ok(ok.includes('viewBox="0 0 640 190"'));
  assert.ok(ok.includes("нед. 2"));
});

test("gauge: значение в пределах максимума", () => {
  assert.equal(renderChart({ kind: "gauge", title: "CTA", value: 120, max: 100 }), "");
  assert.equal(renderChart({ kind: "gauge", title: "CTA", value: -1, max: 100 }), "");
  const ok = renderChart({ kind: "gauge", title: "CTA", value: 46, max: 100 });
  assert.ok(ok.includes("gauge-wrap") && ok.includes("46%"));
});

test("compare: минимум два объекта и ненулевой максимум", () => {
  assert.equal(renderChart({ kind: "compare", title: "Частота", metric: "постов/нед", items: [{ label: "A", value: 3 }] }), "");
  assert.equal(renderChart({ kind: "compare", title: "Частота", metric: "постов/нед", items: [{ label: "A", value: 0 }, { label: "B", value: 0 }] }), "");
  const ok = renderChart({ kind: "compare", title: "Частота", metric: "постов/нед", unit: "%", items: [{ label: "A", value: 3 }, { label: "B", value: 1 }] });
  assert.ok(ok.includes("cmp-row") && ok.includes("3%"));
});

test("подписи экранируются: разметка из данных не исполняется", () => {
  const html = renderChart({ kind: "compare", title: "x", metric: "y", items: [{ label: '<img src=x onerror="1">', value: 2 }, { label: "B", value: 1 }] });
  assert.ok(!html.includes("<img"));
  assert.ok(html.includes("&lt;img"));
});

test("контент-план: ритм по неделям и доли площадок только при реальных данных", () => {
  const two = chartsFromContentPlan([item("Неделя 1, Пн", "Telegram"), item("Неделя 1, Ср", "ВКонтакте"), item("Неделя 2, Пт", "Telegram")]);
  assert.equal(two.length, 2);
  assert.equal(two[0].kind, "series");
  assert.deepEqual(two[0].kind === "series" ? two[0].points.map((p) => p.value) : [], [2, 1]);
  assert.equal(chartsFromContentPlan([item("Пн", "Telegram"), item("Ср", "Telegram")]).length, 0);
});

test("отчёт: карточка графиков появляется только когда графики валидны", () => {
  const withChart = buildReport({ title: "T", sections: [{ label: "S", markdown: "x" }], charts: [{ kind: "compare", title: "Частота", metric: "постов/нед", items: [{ label: "A", value: 2 }, { label: "B", value: 1 }] }] });
  assert.ok(withChart.includes('id="charts"'));
  assert.ok(withChart.includes('href="#charts"'));
  const without = buildReport({ title: "T", sections: [{ label: "S", markdown: "x" }], charts: [{ kind: "compare", title: "Частота", metric: "постов/нед", items: [{ label: "A", value: 0 }, { label: "B", value: 0 }] }] });
  assert.ok(!without.includes('id="charts"'));
  assert.equal(renderCharts([]), "");
});
