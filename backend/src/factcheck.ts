// Фактчек-самопроверка (Q3) v2: проверяем утверждения, а не переписываем текст.
// Модель получает только строки с цифрами/обещаниями и источник, возвращает JSON-вердикты;
// пометки [подтвердить у клиента] ставит и снимает код. Выход — сотни токенов вместо тысяч:
// быстрее полного переписывания и не плодит лишних пометок по фактам досье.
// Сбой прохода не роняет команду: отдаём исходник.
import { chat } from "./llm.ts";
import { loadSkill } from "./skills.ts";

const factcheckSystem = (): string =>
  loadSkill("factcheck") ||
  `Ты — фактчекер. По каждому утверждению вынеси вердикт: "ok" — подтверждено источником (включая факты досье и структурные числа), "mark" — цена, срок, гарантия или факт о бизнесе без источника. Верни СТРОГО JSON-массив [{"i":1,"v":"ok"}] без пояснений.`;

/** Предложения с проверяемыми утверждениями: цифры или слова обещаний/гарантий. */
export function extractClaims(text: string): string[] {
  const sentences = text.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
  return sentences.filter((s) =>
    /\d/.test(s) || /гарант|всегда|круглосуточ|без выходных|лучш|перв(ый|ая|ое)|единственн|дешевле всех/i.test(s),
  );
}

const CLAIM_RE = /\d|гарант|всегда|круглосуточ|без выходных|лучш|перв(ый|ая|ое)|единственн|дешевле всех|скидк|акци|бесплатн|половин|большинств|%/i;

/** Единицы проверки: строки Markdown с проверяемыми утверждениями (списки и таблицы — построчно). */
export function extractClaimUnits(text: string): string[] {
  const units: string[] = [];
  for (const line of text.split("\n")) {
    const t = line.trim();
    if (t.length < 8 || /^#{1,6}\s/.test(t)) continue;
    if (/\(\d+\s*знак/.test(t)) continue;
    if (/каннибализац/i.test(t)) continue;
    if (CLAIM_RE.test(t)) units.push(line);
    if (units.length >= 90) break;
  }
  return units;
}

export interface ClaimVerdict { i: number; confirmed: boolean; }

export function parseClaimVerdicts(raw: string, count: number): ClaimVerdict[] {
  const m = raw.match(/\[[\s\S]*\]/);
  if (!m) return [];
  try {
    const arr = JSON.parse(m[0]) as Array<Record<string, unknown>>;
    return arr
      .map((x) => ({ i: Number(x.i), confirmed: x.v === "ok" || x.confirmed === true }))
      .filter((x) => Number.isInteger(x.i) && x.i >= 1 && x.i <= count);
  } catch {
    return [];
  }
}

const MARK_RE = /\s*\[подтвердить[^\]]*\]/gi;

/** Применить вердикты кодом: подтверждённому утверждению пометку снимаем, неподтверждённому — ставим одну. */
export function applyClaimVerdicts(text: string, units: string[], verdicts: ClaimVerdict[]): string {
  let out = text;
  for (const v of verdicts) {
    const unit = units[v.i - 1];
    if (!unit) continue;
    const idx = out.indexOf(unit);
    if (idx < 0) continue;
    if (v.confirmed) {
      const cleaned = unit.replace(MARK_RE, "").replace(/ {2,}/g, " ").trimEnd();
      if (cleaned !== unit) out = out.slice(0, idx) + cleaned + out.slice(idx + unit.length);
    } else if (!/\[подтвердить/i.test(unit)) {
      out = out.slice(0, idx) + unit + " [подтвердить у клиента]" + out.slice(idx + unit.length);
    }
  }
  return out;
}

/**
 * Прогон текста через фактчекера. Источник — досье + исходные материалы:
 * только то, что есть в source, считается подтверждённым.
 */
export async function factcheckPass(text: string, label: string, source: string): Promise<string> {
  if (text.trim().length < 200) return text;
  const units = extractClaimUnits(text);
  if (!units.length) return text; // проверять нечего — не тратим вызов
  try {
    const raw = await chat(
      "research",
      factcheckSystem(),
      `ИСТОЧНИК (досье и материалы задачи — только это подтверждено):\n${source.slice(0, 9000)}\n\nУТВЕРЖДЕНИЯ ИЗ ТЕКСТА (${label}):\n${units.map((u, n) => `${n + 1}. ${u.trim().slice(0, 320)}`).join("\n")}\n\nВерни СТРОГО JSON-массив вердиктов без пояснений: [{"i":1,"v":"ok"},{"i":2,"v":"mark"}].`,
      { maxTokens: 900, temperature: 0.1 },
    );
    const verdicts = parseClaimVerdicts(raw, units.length);
    if (!verdicts.length) {
      console.warn(`[factcheck] вердикты не распарсились (${label}) — отдаю исходник`);
      return text;
    }
    return applyClaimVerdicts(text, units, verdicts);
  } catch (e) {
    console.warn(`[factcheck] проход не удался (${(e as Error).message}) — отдаю исходник`);
    return text;
  }
}
