// Скиллы штата: методологии сотрудников в markdown-файлах (skills/*.md).
// Источник подходов: coreyhaines31/marketingskills (MIT) + наши адаптации.
// Файл — системный промпт инструмента; loadSkill вызывается при каждом обращении,
// а кэш по mtime в file-cache.ts подхватывает правку файла без рестарта процесса.
import { existsSync } from "node:fs";
import { cachedParse } from "./file-cache.ts";

export function loadSkill(name: string, dir = "skills"): string {
  const path = `${dir}/${name}.md`;
  if (!existsSync(path)) return "";
  // frontmatter (--- ... ---) не входит в промпт
  return cachedParse(path, (raw) => raw.replace(/^---[\s\S]*?---\s*/, ""));
}
