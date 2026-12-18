// Фоновая проверка доступности моделей: админка запускает и опрашивает результат.
// Почему не синхронно: медленная модель отвечает 20–40 с, а запрос через Vercel живёт ~30 с.
// Прогон пишет JSON рядом с отчётами качества и снимает замок по завершении.
import { writeFileSync, mkdirSync } from "node:fs";
import { catalogRows, probeModels, type ProbeRow } from "../models/catalog.ts";

const label = (process.argv[2] ?? "probe").replace(/[^a-zA-Z0-9_.-]/g, "-");
const picked = process.argv.slice(3);
const dir = process.env.PROBE_DIR ?? "../testing";

mkdirSync(dir, { recursive: true });
const all = await catalogRows();
const rows = picked.length ? all.filter((r) => picked.includes(`${r.model}@${r.host}`)) : all;
console.log(`[probe] ${label}: моделей ${rows.length}${picked.length ? " (выбранные)" : " (весь каталог)"}`);
const probed: ProbeRow[] = await probeModels(rows, 30_000, 6);
const ok = probed.filter((r) => r.ok).length;
console.log(`[probe] отвечают ${ok} из ${probed.length}`);
writeFileSync(
  `${dir}/probe-${label}.json`,
  JSON.stringify({ label, date: new Date().toISOString(), rows: probed.map((r) => ({ model: r.model, host: r.host, ok: r.ok, ms: r.ms, error: r.error ?? null })) }, null, 1),
  "utf8",
);
