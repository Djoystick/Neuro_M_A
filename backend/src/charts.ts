// Графики отчёта: только там, где данные реально посчитаны.
// Правило: одна диаграмма = один вопрос к данным. Данные не проходят проверку — блока нет,
// а не «красивая картинка с нулями»: лучше пусто, чем врущий график.
import { reportBars } from "./report-shell.ts";
import { contentPlanItemsFromMarkdown, type ContentPlanItem } from "./content-plan.ts";

export type ChartSpec =
  /** Части целого: доли категорий. */
  | { kind: "share"; title: string; items: { label: string; value: number }[]; note?: string }
  /** Значения по порядку (недели, дни): столбцы от нуля. */
  | { kind: "series"; title: string; points: { label: string; value: number }[]; unit?: string; note?: string }
  /** Сравнение объектов по одной метрике: бары от нуля, без «share». */
  | { kind: "compare"; title: string; metric: string; unit?: string; items: { label: string; value: number }[] }
  /** Одно значение с известным максимумом (100%). */
  | { kind: "gauge"; title: string; value: number; max?: number; unit?: string; note?: string };

const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const valid = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0;

/** Округление шкалы вверх до «человеческого» шага: 1, 2, 5 × 10^k. */
function niceMax(value: number): number {
  if (value <= 0) return 1;
  const pow = Math.pow(10, Math.floor(Math.log10(value)));
  const n = value / pow;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
  return step * pow;
}

function seriesSvg(points: { label: string; value: number }[], unit?: string): string {
  const max = niceMax(Math.max(...points.map((p) => p.value)));
  const W = 640;
  const H = 190;
  const padL = 30;
  const padB = 26;
  const padT = 18;
  const plotW = W - padL - 6;
  const plotH = H - padT - padB;
  const slot = plotW / points.length;
  const barW = Math.max(6, Math.min(34, slot * 0.52));
  const y = (v: number): number => padT + plotH * (1 - v / max);
  const grid = [0, max / 2, max]
    .map((v) => `<line x1="${padL}" y1="${y(v)}" x2="${W - 6}" y2="${y(v)}" stroke="#ddd3c3" stroke-width="1"/><text class="chart-axis" x="0" y="${y(v) + 4}">${Math.round(v)}</text>`)
    .join("");
  const cols = points
    .map((p, i) => {
      const cx = padL + slot * i + slot / 2;
      const h = plotH * (p.value / max);
      const top = y(p.value);
      return `<rect class="chart-col" style="--i:${i}" x="${cx - barW / 2}" y="${top}" width="${barW}" height="${Math.max(1, h)}" rx="3" fill="#b45309" fill-opacity=".85"><title>${esc(p.label)}: ${p.value}${unit ?? ""}</title></rect>
<text class="chart-val" x="${cx}" y="${top - 6}" text-anchor="middle">${p.value}</text>
<text class="chart-axis" x="${cx}" y="${H - 8}" text-anchor="middle">${esc(p.label)}</text>`;
    })
    .join("");
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(points.map((p) => `${p.label}: ${p.value}`).join(", "))}">${grid}${cols}</svg>`;
}

function gaugeSvg(value: number, max: number, unit: string): string {
  const r = 34;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(1, value / max));
  const shown = Math.round(pct * 100);
  return `<div class="gauge-wrap"><svg viewBox="0 0 88 88" width="88" height="88" role="img" aria-label="${shown}${esc(unit)}">
<circle cx="44" cy="44" r="${r}" fill="none" stroke="#efe7d8" stroke-width="8"/>
<circle cx="44" cy="44" r="${r}" fill="none" stroke="#b45309" stroke-width="8" stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - pct)}" transform="rotate(-90 44 44)"/>
<text x="44" y="49" text-anchor="middle" class="chart-gauge-val">${shown}${esc(unit)}</text>
</svg></div>`;
}

/** Один график. Пустая строка — если данные для него неполные или бессмысленные. */
export function renderChart(spec: ChartSpec): string {
  if (spec.kind === "share") {
    const items = spec.items.filter((i) => valid(i.value) && i.value > 0);
    const total = items.reduce((s, i) => s + i.value, 0);
    if (items.length < 2 || items.length > 8 || total <= 0) return "";
    return `<figure class="chart"><figcaption><b>${esc(spec.title)}</b>${spec.note ? `<span>${esc(spec.note)}</span>` : ""}</figcaption>${reportBars(items)}</figure>`;
  }
  if (spec.kind === "series") {
    const points = spec.points.filter((p) => valid(p.value));
    if (points.length < 2 || points.length > 14) return "";
    if (points.every((p) => p.value === 0)) return "";
    return `<figure class="chart"><figcaption><b>${esc(spec.title)}</b>${spec.note ? `<span>${esc(spec.note)}</span>` : ""}</figcaption>${seriesSvg(points, spec.unit)}</figure>`;
  }
  if (spec.kind === "gauge") {
    const max = spec.max ?? 100;
    if (!valid(spec.value) || spec.value > max || max <= 0) return "";
    return `<figure class="chart"><figcaption><b>${esc(spec.title)}</b>${spec.note ? `<span>${esc(spec.note)}</span>` : ""}</figcaption>${gaugeSvg(spec.value, max, spec.unit ?? "%")}</figure>`;
  }
  // compare: разные объекты, одна метрика. Нормируем к максимуму, значение — как есть.
  const items = spec.items.filter((i) => valid(i.value));
  const max = Math.max(0, ...items.map((i) => i.value));
  if (items.length < 2 || max <= 0) return "";
  const rows = items
    .map((i) => {
      const w = Math.round((i.value / max) * 100);
      return `<div class="cmp-row"><span class="cmp-label" title="${esc(i.label)}">${esc(i.label)}</span><span class="cmp-track"><i class="cmp-fill" style="--w:${w}%"></i></span><span class="cmp-val">${i.value}${esc(spec.unit ?? "")}</span></div>`;
    })
    .join("");
  return `<figure class="chart"><figcaption><b>${esc(spec.title)}</b><span>${esc(spec.metric)}</span></figcaption><div class="cmp-rows">${rows}</div></figure>`;
}

/** Все графики, прошедшие проверку данных. */
export function renderCharts(specs: ChartSpec[] | undefined): string {
  if (!specs?.length) return "";
  const html = specs.map(renderChart).filter(Boolean).join("\n");
  return html ? `<section class="card" id="charts"><h2>Цифры в разрезе</h2>${html}</section>` : "";
}

/**
 * Графики из контент-плана. Ритм считается по неделям из поля «Дата»,
 * площадки — по колонке «Площадка». Нет недель в датах — график не рисуем.
 */
export function chartsFromContentPlan(items: ContentPlanItem[]): ChartSpec[] {
  if (items.length < 2) return [];
  const weeks = new Map<number, number>();
  for (const it of items) {
    const m = it.date.match(/неделя\s*(\d+)/i);
    if (!m) continue;
    const n = Number(m[1]);
    weeks.set(n, (weeks.get(n) ?? 0) + 1);
  }
  const platforms = new Map<string, number>();
  for (const it of items) {
    const p = it.platform.trim();
    if (!p) continue;
    platforms.set(p, (platforms.get(p) ?? 0) + 1);
  }
  const specs: ChartSpec[] = [];
  if (weeks.size >= 2) {
    specs.push({
      kind: "series",
      title: "Ритм публикаций",
      unit: "",
      note: `публикаций по неделям · всего ${items.length}`,
      points: [...weeks.entries()].sort((a, b) => a[0] - b[0]).map(([w, n]) => ({ label: `нед. ${w}`, value: n })),
    });
  }
  if (platforms.size >= 2) {
    specs.push({
      kind: "share",
      title: "Площадки",
      note: "доля публикаций по каналам",
      items: [...platforms.entries()].map(([label, value]) => ({ label, value })),
    });
  }
  return specs;
}

/** Графики из готового markdown-контент-плана (внутри отчёта /goal). */
export function chartsFromContentPlanMarkdown(markdowns: string[]): ChartSpec[] {
  const items = markdowns.flatMap((md) => contentPlanItemsFromMarkdown(md));
  return chartsFromContentPlan(items);
}
