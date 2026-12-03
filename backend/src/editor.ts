// Редакторский проход (Q2): слот editing правит выдачу перед отправкой клиенту.
// Редактор не добавляет фактов (см. skills/editor.md) и не имеет права «улучшить»
// текст до неузнаваемости: acceptEdited отбрасывает пустые, обрезанные и раздутые правки.
import { chat } from "./llm.ts";
import { loadSkill } from "./skills.ts";

// Скилл читаем при каждом вызове — правка skills/editor.md работает без рестарта
const editorSystem = (): string =>
  loadSkill("editor") ||
  `Ты — редактор. Верни тот же текст без воды, повторов и AI-штампов. Факты не добавляй, пометки [подтвердить] не удаляй, структуру сохраняй. Только сам текст, без пояснений.`;

/** Защитное принятие правки: пустая, сильно обрезанная (<50%) или раздутая (>250%) — не принимаем. */
export function acceptEdited(original: string, edited: string): string {
  const e = edited.trim();
  if (!e) return original;
  if (e.length < original.length * 0.5) return original;
  if (e.length > original.length * 2.5) return original;
  return e;
}

/**
 * Прогон текста через редактора. Любой сбой LLM — не ошибка команды:
 * возвращаем исходник как есть, клиент не должен терять результат из-за редактуры.
 */
export async function editPass(text: string, label: string, clientContext = ""): Promise<string> {
  if (text.trim().length < 200) return text; // короткие ответы редактировать нечего
  try {
    const edited = await chat(
      "editing",
      editorSystem(),
      `${clientContext}Отредактируй текст (${label}). Верни только отредактированный текст.\n\n${text}`,
      { maxTokens: 1800, temperature: 0.3 },
    );
    return acceptEdited(text, edited);
  } catch (e) {
    console.warn(`[editor] проход не удался (${(e as Error).message}) — отдаю исходник`);
    return text;
  }
}
