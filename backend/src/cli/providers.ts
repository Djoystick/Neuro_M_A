// CLI: npm run provider:test — матрица живости всех каналов из providers.yaml.
// Каналы с enabled:false тоже тестируются (раз ключ есть — проверим честно).
import { testAllProviders } from "../providers.ts";

const results = await testAllProviders();
console.log("Каналы LLM:\n");
for (const r of results) {
  const flag = r.enabled ? "включён " : "выключен";
  const models = r.model_count != null ? `, моделей: ${r.model_count}` : "";
  console.log(`${r.status === "OK" ? "🟢" : "🔴"} ${r.id.padEnd(14)} ${flag} | ${r.ms}ms${models} | ${r.status}`);
}
const ok = results.filter((r) => r.status === "OK").length;
console.log(`\nЖивых каналов: ${ok} из ${results.length}. Для рейтинга моделей по новому каналу — добавь записи в config/models.yaml (base_url этого канала) и npm run model:health.`);
