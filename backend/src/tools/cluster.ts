// Кластеризатор (/cluster) — группировка и расширение ключей по интенту.
import { chat } from "../llm.ts";
import { addMsg, type ThreadContext } from "../context.ts";
import { buildReport, intentStatsFromTable } from "../format.ts";
import { getClientContext } from "../clients.ts";
import { loadSkill } from "../skills.ts";
import type { WidgetData } from "../widget.ts";
import type { CommandResult } from "../router.ts";

// Скилл читаем при КАЖДОМ вызове: правка skills/keyword-research.md применяется без рестарта (кэш в skills.ts — по mtime)
const clusterSystem = (): string => loadSkill("keyword-research") || `Ты — senior SEO-специалист по семантике. Сгруппируй ключи по интенту таблицей: Кластер | Ключи | Интент | Каннибализация-риск | Рекомендуемая страница. Все входные ключи распределяй без потерь, новые помечай «+», после таблицы — 4 рекомендации с приоритетом. На русском, без воды.`;

/** Q4: входные ключи (список через запятую), которых нет в выдаче. Тема без запятых не проверяется. */
export function findMissingKeys(input: string, output: string): string[] {
  if (!input.includes(",")) return [];
  const out = output.toLowerCase();
  return input.split(",").map((s) => s.trim()).filter((k) => k.length >= 3).filter((k) => !out.includes(k.toLowerCase()));
}

export async function runCluster(ctx: ThreadContext, input: string): Promise<CommandResult> {
  if (!input.trim()) {
    return { text: "Формат: /cluster <тема> или /cluster ключ1, ключ2, ключ3\nПример: /cluster беговые кроссовки" };
  }
  let raw = await chat("writing", clusterSystem(), getClientContext(ctx) + input.trim(), {
    maxTokens: 1500,
    temperature: 0.4,
  });
  // Q4: программная проверка полноты — модель не имеет права терять входные ключи молча.
  // При потере — одна попытка автоисправления вторым вызовом LLM.
  const originalInput = input.split("МАТЕРИАЛЫ ПРЕДЫДУЩИХ ШАГОВ")[0].trim();
  raw = raw.replace(/<br[^>]*>/gi, "; ").split("МАТЕРИАЛЫ ПРЕДЫДУЩИХ ШАГОВ")[0].trimEnd();
  let missing = findMissingKeys(originalInput, raw);
  if (missing.length) {
    console.warn(`[cluster] не распределены ключи: ${missing.join(", ")} — пробую автоисправление`);
    try {
      const repaired = await chat("writing", clusterSystem(), `${getClientContext(ctx)}Исходные ключи: ${input.trim()}\n\nПредыдущая кластеризация потеряла ключи: ${missing.join(", ")}.\nВерни ту же таблицу, добавив потерянные ключи в подходящие кластеры (гео-ключи — в гео-кластеры), без удаления остальных. После таблицы — те же 4 рекомендации.`, { maxTokens: 1500, temperature: 0.3 });
      const stillMissing = findMissingKeys(originalInput, repaired.replace(/<br[^>]*>/gi, "; "));
      if (stillMissing.length < missing.length) { raw = repaired; missing = stillMissing; console.warn(`[cluster] автоисправление: осталось не распределено: ${missing.join(", ") || "нет"}`); }
    } catch (e) {
      console.warn(`[cluster] автоисправление не удалось (${(e as Error).message}) — отдаю исходник с предупреждением`);
    }
  }
  raw = raw.replace(/<br[^>]*>/gi, "; ").split("МАТЕРИАЛЫ ПРЕДЫДУЩИХ ШАГОВ")[0].trimEnd();
  const text = missing.length ? `${raw}\n\n⚠️ Проверка полноты: не распределены ключи — ${missing.join(", ")}. Проверь вручную: модель потеряла их при кластеризации.` : raw;
  addMsg(ctx, "bot", text.slice(0, 500));

  const report = buildReport({
    title: "Кластеризация ключей",
    subtitle: `Вход: ${input.slice(0, 120)}`,
    sections: [{ label: "Кластеры и структура", markdown: text }],
    stats: intentStatsFromTable(text),
  });

  const widgetData: WidgetData = {
    title: "Кластеризация ключей",
    subtitle: input.slice(0, 90),
    sections: [{ label: "Кластеры", text: text.slice(0, 900) }],
    stats: intentStatsFromTable(text),
  };

  return {
    text,
    attachments: [{ filename: `cluster-${Date.now()}.html`, html: report }],
    report: widgetData,
  };
}
