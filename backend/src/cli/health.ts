// CLI проверки рейтинга и живости: npm run model:health
// Показывает для каждого слота доступные СЕЙЧАС модели в порядке рейтинга качества.
import "../net.ts";
import { loadModels, sortedEntries, pingEntry } from "../models/resolver.ts";
import type { ModelEntry } from "../types.ts";

const cfg = loadModels();
console.log("Слоты (рейтинг качества → живость канала, пинг 1 токеном):\n");
for (const [slot, entries] of Object.entries(cfg.slots)) {
  const list = sortedEntries(cfg, slot);
  const results = await Promise.all(
    list.map(async (e: ModelEntry) => ({ e, alive: await pingEntry(e) })),
  );
  const alive = results.filter((r) => r.alive).map((r) => r.e.model);
  const dead = results.filter((r) => !r.alive).map((r) => r.e.model);
  console.log(`▸ ${slot}`);
  console.log(`   🟢 ${alive.join(" → ") || "НЕТ ДОСТУПНЫХ"}`);
  if (dead.length) console.log(`   🔴 ${dead.join(", ")}`);
}
