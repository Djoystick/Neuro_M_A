// Скиллы штата: методологии сотрудников в markdown-файлах (skills/*.md).
// Источник подходов: coreyhaines31/marketingskills (MIT) + наши адаптации.
// Файл — системный промпт инструмента; правь markdown и перезапусти — код не трогаем.
import { existsSync, readFileSync, statSync } from "node:fs";

const cache = new Map<string, { mtimeMs: number; text: string }>();

export function loadSkill(name: string, dir = "skills"): string {
  const path = `${dir}/${name}.md`;
  if (!existsSync(path)) return "";
  const st = statSync(path);
  const hit = cache.get(path);
  if (hit && hit.mtimeMs === st.mtimeMs) return hit.text;
  let text = readFileSync(path, "utf8");
  // frontmatter (--- ... ---) не входит в промпт
  text = text.replace(/^---[\s\S]*?---\s*/, "");
  cache.set(path, { mtimeMs: st.mtimeMs, text });
  return text;
}
