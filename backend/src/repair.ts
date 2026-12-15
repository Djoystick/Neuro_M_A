// Страховка формата: если модель ответила не по шаблону (нет обязательных разделов),
// просим переписать ровно один раз и берём ответ, где разделов больше.
// Причина: разные модели шлюза по-разному держат markdown-разметку, а инструменты
// (бриф, разбор, кластер) обязаны отдавать одну и ту же структуру.
import { chat } from "./llm.ts";

export function missingMarkers(text: string, markers: string[]): string[] {
  return markers.filter((m) => !text.includes(m));
}

export function countMarkers(text: string, markers: string[]): number {
  return markers.filter((m) => text.includes(m)).length;
}

/** Переписывает ответ по шаблону, если обязательные маркеры потеряны. */
export async function enforceMarkers(
  slot: string,
  system: string,
  text: string,
  markers: string[],
  what: string,
  opts: { maxTokens?: number; temperature?: number } = {},
): Promise<string> {
  const missing = missingMarkers(text, markers);
  if (!missing.length) return text;
  try {
    const repaired = await chat(
      slot,
      `${system}\n\nФОРМАТ СТРОГО ОБЯЗАТЕЛЕН. Разделы, которые обязаны быть в ответе: ${markers.join(", ")}. Не меняй факты и не добавляй новых — только приведи текст к этому формату, сохранив всё содержательное.`,
      `Задание: ${what}\n\nЧерновик, который потерял разделы (${missing.join(", ")}):\n${text}`,
      { maxTokens: opts.maxTokens ?? 1600, temperature: opts.temperature ?? 0.2 },
    );
    return countMarkers(repaired, markers) > countMarkers(text, markers) ? repaired : text;
  } catch {
    return text;
  }
}
