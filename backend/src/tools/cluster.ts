// Кластеризатор (/cluster) — группировка и расширение ключей по интенту.
import { chat } from "../llm.ts";
import { addMsg } from "../context.ts";
import { buildReport, intentStatsFromTable } from "../format.ts";
import { getClientContext } from "../clients.ts";
import type { WidgetData } from "../widget.ts";
import type { CommandResult } from "../router.ts";

const CLUSTER_SYSTEM = `Ты — senior SEO-специалист по семантике. Получаешь тему или список ключевых слов.
Сгруппируй кластеры по интенту и смыслу; выведи таблицей:
Кластер | Ключи | Интент | Каннибализация-риск | Рекомендуемая страница
Правила: 1) ключи из входа распределяй полностью, без потерь; 2) добавь 3–5 новых запросов в каждый кластер (помечай «+»); 3) после таблицы — 4 рекомендации по структуре сайта С ПРИОРИТЕТОМ (что запустить первым и почему).
До 180 слов после таблицы. На русском, без воды.`;

export async function runCluster(threadId: number, input: string): Promise<CommandResult> {
  if (!input.trim()) {
    return { text: "Формат: /cluster <тема> или /cluster ключ1, ключ2, ключ3\nПример: /cluster беговые кроссовки" };
  }
  const text = await chat("writing", CLUSTER_SYSTEM, getClientContext(threadId) + input.trim(), {
    maxTokens: 950,
    temperature: 0.4,
  });
  addMsg(threadId, "bot", text.slice(0, 500));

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
