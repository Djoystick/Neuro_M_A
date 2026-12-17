// CLI рейтинга: из прогона качества собрать порядок моделей в слотах.
//   node --env-file=.env src/cli/ranking.ts show
//   node --env-file=.env src/cli/ranking.ts apply --from ../testing/qbench-<label>.json [--auto]
// Без --auto применяет вручную; с --auto требует, чтобы два последних прогона согласились.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { loadModels, sortedEntries } from "../models/resolver.ts";
import { applyRanking, canAutoApply, loadRanking, modelKey, rankModels, saveRanking, topKeys, type Ranking } from "../models/ranking.ts";
import type { ModelEntry } from "../types.ts";

interface RunFile {
  label: string;
  date: string;
  summary: Array<{ model: string; score: number; avgSeconds: number }>;
}

const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

function readRun(path: string): RunFile {
  const raw = JSON.parse(readFileSync(path, "utf8")) as RunFile;
  if (!Array.isArray(raw.summary)) throw new Error(`${path}: нет summary`);
  return raw;
}

function runFiles(): string[] {
  return readdirSync("../testing")
    .filter((f) => /^qbench-.+\.json$/.test(f))
    .map((f) => `../testing/${f}`)
    .sort((a, b) => statSync(a).mtimeMs - statSync(b).mtimeMs);
}

/**
 * Порядок слотов из прогона качества. Внутри полосы ±5 баллов решает скорость
 * (SPEED_BAND), поэтому медленная модель не выигрывает за счёт шума прогона.
 */
function orderFromRun(run: RunFile): Record<string, string[]> {
  const byModel = new Map(run.summary.map((s) => [s.model, { score: s.score, seconds: s.avgSeconds }]));
  const cfg = loadModels();
  const order: Record<string, string[]> = {};
  for (const slot of Object.keys(cfg.slots)) {
    const entries: ModelEntry[] = sortedEntries(cfg, slot);
    const rows = entries.map((e) => {
      const hit = byModel.get(modelKey(e.model, e.base_url));
      return {
        key: modelKey(e.model, e.base_url),
        score: hit?.score ?? -1,
        seconds: hit?.seconds ?? 0,
        model: e.model,
        priority: e.priority,
      };
    });
    order[slot] = [...new Set(rankModels(rows))];
  }
  return order;
}

const cmd = process.argv[2] ?? "show";

if (cmd === "show") {
  const r = loadRanking();
  if (!r) {
    console.log("ranking.json нет: работает статический порядок из config/models.yaml");
  } else {
    console.log(`Рейтинг от ${r.generatedAt} (${r.source})`);
    for (const [slot, keys] of Object.entries(r.order)) console.log(`${slot}: ${keys.join(" → ")}`);
  }
} else if (cmd === "apply") {
  const from = arg("--from") ?? runFiles().slice(-1)[0];
  if (!from) throw new Error("нет прогонов в ../testing");
  const run = readRun(from);
  const next = orderFromRun(run);
  const prev = loadRanking();

  const files = runFiles();
  const prevRunPath = files.filter((f) => f !== from).slice(-1)[0];
  const prevRun = prevRunPath ? readRun(prevRunPath) : null;
  const coverage = (r: RunFile | null) => (r ? r.summary.filter((s) => s.score > 0).length : 0);
  const auto = process.argv.includes("--auto");
  // Автоприменение: нужен уже применённый рейтинг (первое применение всегда вручную) и два
  // осмысленных прогона (в каждом хотя бы две модели с баллом) с совпадающей верхушкой.
  let blockReason = "";
  if (auto) {
    if (!prev) blockReason = "нет предыдущего применённого рейтинга — первое применение вручную";
    else if (coverage(run) < 2 || coverage(prevRun) < 2) blockReason = `прогоны неполные (моделей с баллом: ${coverage(run)} и ${coverage(prevRun)})`;
    else {
      const gate = canAutoApply(prev.order, next);
      if (!gate.ok) blockReason = gate.reason;
    }
  }
  if (auto && blockReason) {
    console.log(`[ranking] автоприменение отменено: ${blockReason}`);
    process.exitCode = 1;
  } else {
    const ranking: Ranking = {
      generatedAt: new Date().toISOString(),
      source: from,
      order: next,
      history: [...(prev?.history ?? []).slice(-9), ...(prev ? [{ at: prev.generatedAt, source: prev.source, order: prev.order }] : [])],
    };
    saveRanking(ranking);
    console.log(`[ranking] применён: ${from}${auto ? " (авто, два прогона согласны)" : ""}`);
    for (const slot of Object.keys(next)) {
      const before = applyRanking(sortedEntries(loadModels(), slot), slot, prev, (e) => modelKey(e.model, e.base_url), (e) => e.priority).map((e) => modelKey(e.model, e.base_url));
      const after = next[slot];
      const changed = before.join("|") !== after.join("|");
      console.log(`${slot}: ${before.slice(0, 3).join(" → ")}  ${changed ? `⟶  ${after.slice(0, 3).join(" → ")}` : "(без изменений)"}`);
    }
    console.log(`верхушка для сверки: ${JSON.stringify(topKeys(next, 2))}`);
  }
} else {
  console.log("использование: ranking.ts show | apply --from <file> [--auto]");
}
