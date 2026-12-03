import "./src/models/resolver.ts";
import { loadModels, sortedEntries, pingEntry } from "./src/models/resolver.ts";
const cfg = loadModels();
for (const e of sortedEntries(cfg, "writing")) {
  const ok = await pingEntry(e);
  console.log(`${ok ? "🟢" : "🔴"} ${e.model} @ ${e.base_url.replace("https://", "")}`);
}
