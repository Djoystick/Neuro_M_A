// Рейтинг моделей из прогона качества: отдельный файл, не правка реестра.
// Порядок: балл качества → приоритет провайдера (DeepSeek → GPT → остальное) → скорость.
// Реестр (config/models.yaml) остаётся источником «кто вообще есть», рейтинг — «в каком порядке звать».
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type { ModelEntry } from "../types.ts";

export interface Ranking {
  generatedAt: string;
  source: string;
  /** Слот -> упорядоченные ключи `id@host`. */
  order: Record<string, string[]>;
  /** Предыдущие применённые порядки: для отката и журнала. */
  history?: Array<{ at: string; source: string; order: Record<string, string[]> }>;
}

export const RANKING_PATH = "config/ranking.json";

export function loadRanking(path = RANKING_PATH): Ranking | null {
  try {
    if (!existsSync(path)) return null;
    const raw = JSON.parse(readFileSync(path, "utf8")) as Ranking;
    if (!raw?.order || typeof raw.order !== "object") return null;
    return raw;
  } catch {
    return null;
  }
}

export function hostTag(baseUrl: string): string {
  if (baseUrl.includes("nexus")) return "nexus";
  if (baseUrl.includes("reformboss")) return "iishko";
  return "other";
}

export function modelKey(model: string, baseUrl: string): string {
  return `${model}@${hostTag(baseUrl)}`;
}

/**
 * Ширина «полосы качества»: если модель отстаёт от лучшей меньше чем на столько баллов,
 * разница считается шумом прогона, и внутри полосы решает скорость, а не балл.
 * Для пользователя 87 и 90 неразличимы, а 60 с против 190 — различимы.
 */
export const SPEED_BAND = 5;

/** Порядок провайдеров: DeepSeek первым, затем GPT, затем всё остальное. */
export function providerRank(model: string): number {
  const m = model.toLowerCase();
  if (m.includes("deepseek")) return 0;
  if (m.includes("gpt")) return 1;
  return 2;
}

/**
 * Применяет рейтинг к списку слота: сначала модели из файла в его порядке,
 * затем остальные по исходному приоритету (новая модель не выпадает из пула).
 */
export function applyRanking(
  list: ModelEntry[],
  slot: string,
  ranking: Ranking | null,
  keyOf: (e: ModelEntry) => string,
  prioOf: (e: ModelEntry) => number,
): ModelEntry[] {
  const order = ranking?.order?.[slot];
  if (!order || order.length === 0) return [...list].sort((a, b) => prioOf(a) - prioOf(b));
  const idx = new Map(order.map((k, i) => [k, i]));
  const known = list.filter((e) => idx.has(keyOf(e))).sort((a, b) => (idx.get(keyOf(a)) ?? 0) - (idx.get(keyOf(b)) ?? 0));
  const misc = list.filter((e) => !idx.has(keyOf(e))).sort((a, b) => prioOf(a) - prioOf(b));
  return [...known, ...misc];
}

export interface RankInput {
  key: string;
  /** Балл прогона; -1 — модель в прогоне не участвовала. */
  score: number;
  /** Среднее время ответа, с; 0 — неизвестно. */
  seconds: number;
  model: string;
  /** Статический приоритет из реестра. */
  priority: number;
  /** Сколько задач решено; null — модель в прогоне не участвовала. */
  solved?: number | null;
  /** Сколько задач было в прогоне. */
  of?: number;
}

/**
 * Порог допуска по решённым задачам: модель, провалившая больше четверти задач,
 * не должна стоять выше живой. Качество первично, скорость — внутри полосы.
 */
export const MIN_SOLVE_RATIO = 0.75;

/** Модель прогон провалила: балла нет или решена меньшая часть задач. */
export function isInvalid(r: RankInput): boolean {
  if (r.score < 0) return false; // в прогоне не участвовала — это «неизвестно», а не «плохо»
  if (r.score <= 0) return true;
  const of = r.of ?? 0;
  const solved = r.solved ?? 0;
  return of > 0 && solved / of < MIN_SOLVE_RATIO;
}

/**
 * Порядок внутри слота: полоса качества → провайдер → скорость → балл → приоритет.
 * Вне полосы балл главный; внутри полосы — провайдер (DeepSeek → GPT), затем скорость.
 * Не проверенная модель уходит в конец, провалившая прогон — за ней, но из пула не выпадает.
 */
export function rankModels(rows: RankInput[], band = SPEED_BAND): string[] {
  const best = Math.max(...rows.map((r) => r.score), 0);
  // 0 — в полосе лучших, 1 — живые но слабее, 2 — не проверены, 3 — провалили прогон.
  // Провалившие уходят в самый конец: остаются аварийным резервом, но не подменяют живых.
  const bucket = (r: RankInput) => (isInvalid(r) ? 3 : r.score < 0 ? 2 : best - r.score < band ? 0 : 1);
  return [...rows]
    .sort(
      (a, b) =>
        bucket(a) - bucket(b) ||
        (bucket(a) === 1 ? b.score - a.score : 0) ||
        providerRank(a.model) - providerRank(b.model) ||
        (a.seconds || 9999) - (b.seconds || 9999) ||
        b.score - a.score ||
        a.priority - b.priority,
    )
    .map((r) => r.key);
}

/** Строки прогона качества — вход для порядка слотов. */
export interface RunSummaryRow {
  model: string;
  score: number;
  avgSeconds: number;
  solved?: number;
  of?: number;
}

/**
 * Порядок слотов из прогона. Внутри полосы ±5 баллов решает скорость (SPEED_BAND),
 * поэтому медленная модель не выигрывает за счёт шума прогона.
 * Слоты передаются снаружи: реестр импортирует этот модуль, обратный импорт дал бы цикл.
 */
export function orderFromSummary(
  summary: RunSummaryRow[],
  slots: Record<string, Array<{ model: string; base_url: string; priority: number }>>,
): Record<string, string[]> {
  const byModel = new Map(summary.map((s) => [s.model, { score: s.score, seconds: s.avgSeconds, solved: s.solved, of: s.of }]));
  const order: Record<string, string[]> = {};
  for (const [slot, entries] of Object.entries(slots)) {
    const rows = entries.map((e) => {
      const key = modelKey(e.model, e.base_url);
      const hit = byModel.get(key);
      return {
        key,
        score: hit?.score ?? -1,
        seconds: hit?.seconds ?? 0,
        model: e.model,
        priority: e.priority,
        solved: hit ? (hit.solved ?? 0) : null,
        of: hit?.of,
      };
    });
    order[slot] = [...new Set(rankModels(rows))];
  }
  return order;
}

/** Ключи верхушки слота: по ним проверяем, что два прогона согласны. */
export function topKeys(order: Record<string, string[]>, n = 2): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [slot, keys] of Object.entries(order)) out[slot] = keys.slice(0, n);
  return out;
}

/**
 * Автоприменение разрешено только когда два последних прогона согласны по верхушке слота.
 * Иначе рейтинг прыгает от случайного таймаута.
 */
export function canAutoApply(prev: Record<string, string[]> | null, next: Record<string, string[]>): { ok: boolean; reason: string } {
  if (!prev) return { ok: false, reason: "нет предыдущего прогона — первый рейтинг применяется вручную" };
  const a = topKeys(prev, 2);
  const b = topKeys(next, 2);
  const slots = Object.keys(b);
  const diff = slots.filter((s) => JSON.stringify(a[s] ?? []) !== JSON.stringify(b[s] ?? []));
  if (diff.length) return { ok: false, reason: `прогоны расходятся в слотах: ${diff.join(", ")}` };
  return { ok: true, reason: "два прогона согласны" };
}

export function saveRanking(ranking: Ranking, path = RANKING_PATH): void {
  writeFileSync(path, JSON.stringify(ranking, null, 1) + "\n", "utf8");
}
