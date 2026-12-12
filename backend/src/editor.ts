// Редакторский проход (Q2): слот editing правит выдачу перед отправкой клиенту.
// Редактор не добавляет фактов (см. skills/editor.md) и не имеет права «улучшить»
// текст до неузнаваемости: acceptEdited отбрасывает пустые, обрезанные и раздутые правки.
// Чистый текст (нет штампов и дублей) редакторский вызов не тратит — это главный резерв времени /brief и /smm.
import { chat } from "./llm.ts";
import { loadSkill } from "./skills.ts";

const editorSystem = (): string =>
  loadSkill("editor") ||
  `Ты — редактор. Верни тот же текст без воды, повторов и AI-штампов. Факты не добавляй, пометки [подтвердить] не удаляй, структуру сохраняй. Только сам текст, без пояснений.`;

/** Ответы-заглушки провайдера: приходят как обычный content и раньше затирали готовый результат. */
const PROVIDER_REFUSAL = /^(нейросеть не может обработать|не могу обработать|я не могу помочь|i can(?:no|')t help|i'?m sorry,? but i can)/i;

export function isProviderRefusal(text: string): boolean {
  return PROVIDER_REFUSAL.test(text.trim());
}

/** Защитное принятие правки: пустая, сильно обрезанная (<50%), раздутая (>250%) или отказ — не принимаем. */
export function acceptEdited(original: string, edited: string): string {
  const e = edited.trim();
  if (!e) return original;
  if (isProviderRefusal(e)) return original;
  if (e.length < original.length * 0.5) return original;
  if (e.length > original.length * 2.5) return original;
  return e;
}

const BANNED_STAMPS: RegExp[] = [
  /это не [^,.]{1,40}, а /i,
  /в современном мире/i,
  /представьте себе/i,
  /без [^,.]{1,30}, без [^,.]{1,30}, без /i,
  /индивидуальный подход/i,
  /широкий спектр/i,
  /команда профессионалов/i,
  /качественно и недорого/i,
];

/** Нужен ли редакторский вызов: штампы, дубли строк или рваная разметка. Чистый текст не трогаем. */
export function needsEdit(text: string): boolean {
  const prose = text.split("\n").filter((l) => !/запрещ|стоп-слов|не используем/i.test(l)).join("\n");
  if (BANNED_STAMPS.some((r) => r.test(prose))) return true;
  const seen = new Set<string>();
  for (const line of text.split("\n")) {
    const t = line.trim();
    if (t.length < 40) continue;
    if (seen.has(t)) return true;
    seen.add(t);
  }
  if (/\n{3,}/.test(text)) return true;
  return false;
}

/**
 * Прогон текста через редактора. Любой сбой LLM — не ошибка команды:
 * возвращаем исходник как есть, клиент не должен терять результат из-за редактуры.
 */
export async function editPass(text: string, label: string, clientContext = ""): Promise<string> {
  if (text.trim().length < 200) return text; // короткие ответы редактировать нечего
  if (!needsEdit(text)) return text; // чистый текст: экономим вызов и время команды
  try {
    const edited = await chat(
      "editing",
      editorSystem(),
      `${clientContext}Отредактируй текст (${label}). Верни только отредактированный текст.\n\n${text}`,
      { maxTokens: 1500, temperature: 0.3 },
    );
    return acceptEdited(text, edited);
  } catch (e) {
    console.warn(`[editor] проход не удался (${(e as Error).message}) — отдаю исходник`);
    return text;
  }
}
