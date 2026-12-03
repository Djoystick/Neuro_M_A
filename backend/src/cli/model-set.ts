// CLI hot-swap: смена провайдера/модели на лету, без перезапуска ботов.
// bun run model:set -- --slot writing --base-url https://... --model model-name [--api-key-env KEY]
import { readFileSync, writeFileSync } from "node:fs";
import { parse, stringify } from "yaml";

const args = process.argv.slice(2);
function get(name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

const slot = get("--slot");
const baseUrl = get("--base-url");
const model = get("--model");
const apiKeyEnv = get("--api-key-env");
const priority = Number(get("--priority") ?? 1);

if (!slot || !baseUrl || !model) {
  console.error(
    "Использование: bun run model:set -- --slot writing --base-url https://... --model model-name [--api-key-env KEY] [--priority 1]",
  );
  process.exit(1);
}

const path = "config/models.yaml";
const cfg = parse(readFileSync(path, "utf8")) as {
  slots: Record<string, Array<Record<string, unknown>>>;
};

const entry: Record<string, unknown> = { model, base_url: baseUrl, priority };
if (apiKeyEnv) entry.api_key_env = apiKeyEnv;

const old = cfg.slots[slot] ?? [];
cfg.slots[slot] = [
  entry,
  ...old.filter((e) => e.model !== model || e.base_url !== baseUrl),
];

writeFileSync(path, stringify(cfg));
console.log(
  `✅ Слот «${slot}» переключён на ${model} (${baseUrl}).\nРезолвер подхватит при следующем вызове — перезапуск не нужен.`,
);
