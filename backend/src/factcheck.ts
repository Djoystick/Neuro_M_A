// Фактчек-самопроверка (Q3): перед выдачей клиенту сверяем числа, цены,
// сроки и гарантии в тексте с досье и исходными материалами задачи.
// Неподтверждённое не удаляется, а помечается [подтвердить у клиента] —
// см. skills/factcheck.md. Сбой прохода не роняет команду: отдаём исходник.
import { chat } from "./llm.ts";
import { loadSkill } from "./skills.ts";
import { acceptEdited } from "./editor.ts";

// Скилл читаем при каждом вызове — правка skills/factcheck.md работает без рестарта
const factcheckSystem = (): string =>
  loadSkill("factcheck") ||
  `Ты — фактчекер. Сверь текст с источником: числа, цены, сроки и гарантии без подтверждения помечай [подтвердить у клиента]. Новых фактов не добавляй, структуру сохраняй. Только сам текст, без пояснений.`;

/** Предложения с проверяемыми утверждениями: цифры или слова обещаний/гарантий. */
export function extractClaims(text: string): string[] {
  const sentences = text.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
  return sentences.filter((s) =>
    /\d/.test(s) || /гарант|всегда|круглосуточ|без выходных|лучш|перв(ый|ая|ое)|единственн|дешевле всех/i.test(s),
  );
}

/**
 * Прогон текста через фактчекера. Источник — досье + исходные материалы:
 * только то, что есть в source, считается подтверждённым.
 */
export async function factcheckPass(text: string, label: string, source: string): Promise<string> {
  if (text.trim().length < 200) return text;
  if (extractClaims(text).length === 0) return text; // проверять нечего — не тратим вызов
  try {
    const checked = await chat(
      "research",
      factcheckSystem(),
      `ИСТОЧНИК (досье и материалы задачи — только это подтверждено):\n${source.slice(0, 4000)}\n\nТЕКСТ ДЛЯ ПРОВЕРКИ (${label}). Верни только проверенный текст, неподтверждённые утверждения помечай [подтвердить у клиента].\n\n${text}`,
      { maxTokens: 1800, temperature: 0.2 },
    );
    return acceptEdited(text, checked);
  } catch (e) {
    console.warn(`[factcheck] проход не удался (${(e as Error).message}) — отдаю исходник`);
    return text;
  }
}
