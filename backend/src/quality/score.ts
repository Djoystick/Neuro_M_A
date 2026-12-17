// Балл качества: 80 из 100 — детерминированные проверки, 20 — судья по языку.
// Логика: формат и факты проверяются кодом, потому что они объективны; вкус не должен
// задавать рейтинг всем моделям, поэтому судья получает фиксированный вес и не влияет на остальное.
import type { Check } from "./tasks.ts";

export interface Criteria {
  format: number;
  completeness: number;
  facts: number;
  hygiene: number;
  language: number;
}

export interface Score {
  total: number;
  criteria: Criteria;
  failed: Check[];
  notes: string[];
}

const WEIGHTS = { format: 30, completeness: 20, facts: 20, hygiene: 10, language: 20 } as const;

/** Артефакты, которых в готовом тексте быть не может. */
const ARTIFACTS = [
  /\[object Object\]/i,
  /\bundefined\b/i,
  /\bNaN\b/,
  /\\n/,
  /\{\{?[a-z_]+\}?\}/i,
  /TODO|FIXME|ЗАПОЛНИТЬ/i,
];

/** Доля повторяющихся абзацев: признак «модель пересказала себя». */
export function duplicateRatio(text: string): number {
  const paras = text
    .split(/\n{2,}/)
    .map((p) => p.trim().toLowerCase().replace(/\s+/g, " "))
    .filter((p) => p.length > 60);
  if (paras.length < 4) return 0;
  const uniq = new Set(paras);
  return 1 - uniq.size / paras.length;
}

/** Обрыв: текст кончается на середине фразы, без точки/закрывающей скобки. */
export function looksTruncated(text: string): boolean {
  const tail = text.trim().slice(-80);
  if (!tail) return true;
  return !/[.!?»")\]]$/.test(tail) && !/^\s*(#|-|\*)/m.test(text.trim().split("\n").slice(-1)[0] ?? "");
}

export function scoreDeterministic(text: string, checks: Check[], minChars: number): Score {
  const notes: string[] = [];
  const by = (c: Check["criterion"]) => checks.filter((x) => x.criterion === c);
  const ratio = (list: Check[]) => (list.length ? list.filter((x) => x.ok).length / list.length : 1);

  const format = Math.round(WEIGHTS.format * ratio(by("format")));
  const facts = Math.round(WEIGHTS.facts * ratio(by("facts")));

  // Полнота: структурные проверки + реальный объём относительно ожидаемого.
  const structural = ratio(by("completeness"));
  const volume = Math.min(1, text.length / Math.max(1, minChars));
  const completeness = Math.round(WEIGHTS.completeness * (0.6 * structural + 0.4 * volume));
  if (volume < 1) notes.push(`объём ${text.length} из ${minChars} ожидаемых`);

  // Гигиена: артефакты, дубли, обрыв. Каждый дефект снимает часть 10 баллов.
  let hygiene: number = WEIGHTS.hygiene;
  const artifact = ARTIFACTS.find((re) => re.test(text));
  if (artifact) {
    hygiene -= 5;
    notes.push(`артефакт: ${artifact.source}`);
  }
  const dup = duplicateRatio(text);
  if (dup > 0.25) {
    hygiene -= 5;
    notes.push(`повторов абзацев ${Math.round(dup * 100)}%`);
  }
  if (looksTruncated(text)) {
    hygiene -= 3;
    notes.push("текст выглядит обрезанным");
  }
  hygiene = Math.max(0, hygiene);

  // Язык: штампы — только детерминированная часть, судья добавит остальное.
  const banned = by("language").filter((x) => !x.ok);
  // Здесь «язык» — только маркер чистоты (штампов нет): реальную оценку языка даёт судья.
  const language = banned.length ? 0 : WEIGHTS.language;
  if (banned.length) notes.push(`штампы: ${banned.map((b) => b.detail).filter(Boolean).join(", ")}`);

  const criteria: Criteria = { format, completeness, facts, hygiene, language };
  const total = criteria.format + criteria.completeness + criteria.facts + criteria.hygiene + criteria.language;
  return { total, criteria, failed: checks.filter((x) => !x.ok), notes };
}

/**
 * Итог с судьёй: детерминированная часть пересчитывается под 80 баллов,
 * оценка судьи (0–100) даёт оставшиеся 20. Если судья недоступен — балл считается
 * по 80 и помечается, чтобы модель не выигрывала за счёт отсутствия проверки.
 */
export function mergeJudge(det: Score, judgeScore: number | null): Score {
  const stamps = det.criteria.language < WEIGHTS.language;
  const notes = [...det.notes];
  let language: number;
  if (judgeScore == null) {
    language = Math.round(WEIGHTS.language / 2);
    notes.push("судья недоступен: язык засчитан наполовину");
  } else {
    language = Math.round((judgeScore / 100) * WEIGHTS.language);
  }
  if (stamps) {
    language = Math.round(language / 2);
    notes.push("AI-штампы режут оценку языка вдвое");
  }
  const total = det.criteria.format + det.criteria.completeness + det.criteria.facts + det.criteria.hygiene + language;
  return { ...det, total, criteria: { ...det.criteria, language } , notes };
}
