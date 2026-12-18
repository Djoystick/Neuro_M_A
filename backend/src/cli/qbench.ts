// Стенд качества: каждая модель × каждая механика, балл 0–100.
// Запуск из backend/:
//   node --env-file=.env src/cli/qbench.ts <label> [модель ...]
// Модели по умолчанию — из реестра (по одному id на канал), порядок как в слотах.
// Изолированная БД и TTL кэша 0: прогон не трогает прод и не читает старые ответы.
import "../net.ts";
import { writeFileSync, mkdirSync } from "node:fs";

const label = (process.argv[2] ?? "run").replace(/[^a-zA-Z0-9_.-]/g, "-");
process.env.APP_DB_PATH = process.env.APP_DB_PATH ?? `data/qbench-${label}.db`;

const { updateSettings } = await import("../settings.ts");
const { getDb } = await import("../db.ts");
const { withUsageContext, chat } = await import("../llm.ts");
const { loadModels, sortedEntries } = await import("../models/resolver.ts");
const { setupFixture, TASKS, bannedIn } = await import("../quality/tasks.ts");
const { scoreDeterministic, mergeJudge } = await import("../quality/score.ts");
const { judgeLanguage, JUDGE_MODEL } = await import("../quality/judge.ts");
const { setUnbounded, isUnbounded } = await import("../testing.ts");
// --unbounded: режим «потолок» — снимает max_tokens и предел длины промпта, оставляет таймауты и повторы.
setUnbounded(process.argv.includes("--unbounded") || process.env.TESTING_UNBOUNDED === "1");

updateSettings({ cache: { ttl_hours: 0 } });
const { account } = setupFixture();
const ctx = { accountId: account.id, chatId: -1006060760534, threadId: 990601, userId: 6208918931 };

/** Кандидаты: явный список аргументов или все живые модели реестра (по одной записи на id+канал). */
const explicit = process.argv.slice(3).filter((x) => !x.startsWith("-"));
const config = loadModels();
const fromConfig: string[] = [];
for (const slot of Object.keys(config.slots)) {
  for (const e of sortedEntries(config, slot)) {
    if (!fromConfig.includes(e.model)) fromConfig.push(e.model);
  }
}
/** Метка модели: id@host — один и тот же id живёт на двух каналах. */
const hostOf = (base: string) => (base.includes("nexus") ? "nexus" : base.includes("reformboss") ? "iishko" : "other");
const fromConfigKeys: string[] = [];
for (const slot of Object.keys(config.slots)) {
  for (const e of sortedEntries(config, slot)) {
    const key = `${e.model}@${hostOf(e.base_url)}`;
    if (!fromConfigKeys.includes(key)) fromConfigKeys.push(key);
  }
}
const candidates = explicit.length ? explicit : fromConfigKeys;
const qdir = process.env.QUALITY_DIR ?? "../testing";
const progressPath = `${qdir}/qbench-${label}.progress.json`;
const startedAt = Date.now();
const totalCells = candidates.length * TASKS.length;
const writeProgress = (current: string | null): void => {
  try {
    mkdirSync(qdir, { recursive: true });
    writeFileSync(progressPath, JSON.stringify({ label, startedAt, done: cells.length, total: totalCells, current, updatedAt: Date.now() }), "utf8");
  } catch { /* прогресс не должен ронять прогон */ }
};

const textOf = (out: unknown): string => (typeof out === "string" ? out : String((out as { text?: string })?.text ?? ""));

interface Cell {
  model: string;
  task: string;
  mechanic: string;
  seconds: number;
  chars: number;
  total: number;
  criteria: Record<string, number>;
  notes: string[];
  judge: number | null;
  judgeIssues: string[];
  error?: string;
}

const cells: Cell[] = [];
writeProgress(null);
console.log(`[qbench] ${label}: моделей ${candidates.length}, задач ${TASKS.length}, режим: ${isUnbounded() ? "потолок" : "поставка"}`);
for (const model of candidates) {
  process.env.LLM_FORCE_MODEL = model;
  let alive = true;
  for (const task of TASKS) {
    const t0 = Date.now();
    let text = "";
    let error = "";
    try {
      text = textOf(await withUsageContext(ctx as never, () => task.run(ctx as never)));
    } catch (e) {
      error = String((e as Error)?.message ?? e).slice(0, 300);
    }
    const seconds = Math.round((Date.now() - t0) / 1000);
    // Модель не отвечает вообще: первая же задача ловит отказ — дальше не тратим время.
    if (error && /LLM недоступен|нет ключа|HTTP 4\d\d/.test(error) && cells.filter((c) => c.model === model).length === 0) {
      alive = false;
      cells.push({ model, task: task.id, mechanic: task.mechanic, seconds, chars: 0, total: 0, criteria: {}, notes: [error], judge: null, judgeIssues: [], error });
      writeProgress(`${model} · ${task.id}`);
      break;
    }
    const checks = error ? [] : task.checks(text);
    const det = scoreDeterministic(text, checks, task.minChars);
    let judge: number | null = null;
    let issues: string[] = [];
    if (!error && text.length > 200) {
      const j = await judgeLanguage(text, { excludeModel: model });
      judge = j?.score ?? null;
      issues = j?.issues ?? [];
    }
    const merged = mergeJudge(det, judge);
    cells.push({
      model,
      task: task.id,
      mechanic: task.mechanic,
      seconds,
      chars: text.length,
      total: error ? 0 : merged.total,
      criteria: merged.criteria as unknown as Record<string, number>,
      notes: error ? [error] : merged.notes,
      judge,
      judgeIssues: issues,
      error: error || undefined,
    });
    writeProgress(`${model} · ${task.id}`);
    console.log(
      `[qbench] ${model} ${task.id}: ${error ? "FAIL " + error.slice(0, 60) : `${merged.total} (${seconds}s, ${text.length} симв.)`}`,
    );
  }
  if (!alive) console.log(`[qbench] ${model}: недоступна, прогон модели остановлен`);
  delete process.env.LLM_FORCE_MODEL;
}

// Итог по модели: сумма баллов (качество первым), затем время как справочная величина.
writeProgress(null);
const summary = candidates
  .map((model) => {
    const own = cells.filter((c) => c.model === model);
    const ok = own.filter((c) => !c.error);
    const total = ok.reduce((s, c) => s + c.total, 0);
    const max = ok.length * 100;
    return {
      model,
      score: ok.length ? Math.round((total / Math.max(1, max)) * 1000) / 10 : 0,
      solved: ok.length,
      of: TASKS.length,
      avgSeconds: ok.length ? Math.round((ok.reduce((s, c) => s + c.seconds, 0) / ok.length) * 10) / 10 : 0,
      judge: ok.filter((c) => c.judge != null).length,
    };
  })
  .sort((a, b) => b.score - a.score || a.avgSeconds - b.avgSeconds);

mkdirSync("../testing", { recursive: true });
const jsonPath = `../testing/qbench-${label}.json`;
writeFileSync(
  jsonPath,
  JSON.stringify({ label, date: new Date().toISOString(), judgeModel: JUDGE_MODEL, tasks: TASKS.map((t) => t.id), summary, cells, usage: getDb().prepare("SELECT slot, model, COUNT(*) AS calls, SUM(total_tokens) AS total FROM usage_log GROUP BY slot, model").all() }, null, 1),
  "utf8",
);

const md: string[] = [
  `# Стенд качества — ${label}`,
  "",
  `Дата: ${new Date().toISOString()}`,
  `Судья: ${JUDGE_MODEL} · задачи: ${TASKS.map((t) => t.id).join(", ")}`,
  `БД: ${process.env.APP_DB_PATH} (изолированная, TTL кэша 0)`,
  "",
  "## Рейтинг",
  "",
  "| Модель | Балл | Решено | Ср. время | Судья |",
  "|---|---|---|---|---|",
  ...summary.map((s) => `| ${s.model} | ${s.score} | ${s.solved}/${s.of} | ${s.avgSeconds} с | ${s.judge}/${s.of} |`),
  "",
];
for (const s of summary) {
  md.push(`## ${s.model} — ${s.score}`, "");
  for (const c of cells.filter((x) => x.model === s.model)) {
    if (c.error) {
      md.push(`- ${c.task}: ошибка — ${c.error}`);
      continue;
    }
    const crit = Object.entries(c.criteria).map(([k, v]) => `${k} ${v}`).join(" · ");
    md.push(`- ${c.task}: ${c.total} (${c.seconds} с, ${c.chars} симв.) — ${crit}`);
    if (c.judge != null) md.push(`  - судья ${c.judge}${c.judgeIssues.length ? ": " + c.judgeIssues.join("; ") : ""}`);
    if (c.notes.length) md.push(`  - замечания: ${c.notes.join("; ")}`);
  }
  md.push("");
}
writeFileSync(`../testing/qbench-${label}.md`, md.join("\n"), "utf8");
console.log(`[qbench] готово: ${jsonPath} и ../testing/qbench-${label}.md`);
console.log(JSON.stringify(summary, null, 1));
