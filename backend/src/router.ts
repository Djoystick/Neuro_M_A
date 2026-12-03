// Роутер команд → инструменты. Бот отвечает только на свои команды.
import { runBrief } from "./tools/brief.ts";
import { runAnalyze } from "./tools/analyze.ts";
import { runCluster } from "./tools/cluster.ts";
import { runGoal } from "./tools/goal.ts";
import { runClient } from "./tools/client.ts";

import type { WidgetData } from "./widget.ts";

export interface Attachment {
  filename: string;
  html: string;
}

export interface CommandResult {
  text: string;
  attachments?: Attachment[];
  report?: WidgetData; // структурированные данные — в личке бот покажет их виджетом
}

export interface CommandDef {
  slot: string;
  run: (threadId: number, arg: string, opts?: { skipPasses?: boolean }) => Promise<string | CommandResult>;
  help: string;
  progress?: string; // если задано — бот сразу пишет «в работе», пока считает
}

export const COMMANDS: Record<string, CommandDef> = {
  brief: {
    slot: "writing",
    run: runBrief,
    help: "/brief <товар/тема> — готовое ТЗ копирайтеру (бесплатно, 10/день на тему)",
  },
  analyze: {
    slot: "research",
    run: runAnalyze,
    help: "/analyze <url> — разбор страницы конкурента: мета, заголовки, рекомендации",
  },
  cluster: {
    slot: "writing",
    run: runCluster,
    help: "/cluster <тема или ключи> — кластеризация ключей по интенту",
  },
  goal: {
    slot: "orchestration",
    run: runGoal,
    help: "/goal <цель> — менеджер разложит цель на задачи штата и соберёт результат (3/день бесплатно)",
    progress: "📋 Менеджер принял цель в работу: раскладываю на задачи, собираю материалы… (обычно 2–3 мин, с анализом сайта — до 4 мин)",
  },
  client: {
    slot: "orchestration",
    run: runClient,
    help: "/client — досье клиента темы (память штата): его читают все команды", // показываем в /help, но не в меню
  },
};

export async function execute(command: string, threadId: number, arg: string): Promise<CommandResult> {
  const cmd = COMMANDS[command];
  if (!cmd) {
    return { text: "Неизвестная команда. Доступно: /brief, /analyze, /cluster, /goal, /help, /status" };
  }
  try {
    const out = await cmd.run(threadId, arg);
    return typeof out === "string" ? { text: out } : out;
  } catch (err) {
    return { text: `⚠️ Ошибка: ${(err as Error).message}\nЕсли повторяется — проверь настройки LLM в .env и /status.` };
  }
}

export function helpText(): string {
  return ["Команды агентства:", ...Object.values(COMMANDS).map((c) => c.help), "", "/status — состояние моделей"].join("\n");
}
