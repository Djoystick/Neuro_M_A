// Роутер команд → инструменты. Бот отвечает только на свои команды.
// Каждая команда получает ThreadContext: аккаунт + чат + тема + пользователь.
// Голый thread_id больше не ключ: номера тем повторяются в разных группах.
import { runBrief } from "./tools/brief.ts";
import { runAnalyze } from "./tools/analyze.ts";
import { runCluster } from "./tools/cluster.ts";
import { runGoal } from "./tools/goal.ts";
import { runClient } from "./tools/client.ts";
import { runSmm } from "./tools/smm.ts";
import { runWrite } from "./tools/write.ts";
import { withUsageContext } from "./llm.ts";
import type { ThreadContext } from "./context.ts";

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
  run: (ctx: ThreadContext, arg: string, opts?: { skipPasses?: boolean }) => Promise<string | CommandResult>;
  help: string;
  progress?: string; // если задано — бот сразу пишет «в работе», пока считает
}

export const COMMANDS: Record<string, CommandDef> = {
  brief: {
    slot: "writing",
    run: runBrief,
    help: "/brief <товар/тема> — готовое ТЗ копирайтеру",
    progress: "⏳ Брифёр работает: собираю ТЗ, редактор и фактчек… (обычно 1–2 мин)",
  },
  analyze: {
    slot: "research",
    run: runAnalyze,
    help: "/analyze <url> — разбор страницы конкурента: мета, заголовки, рекомендации",
    progress: "⏳ SEO-аналитик работает: загружаю страницу и разбираю… (обычно 20–40 с)",
  },
  cluster: {
    slot: "writing",
    run: runCluster,
    help: "/cluster <тема или ключи> — кластеризация ключей по интенту",
    progress: "⏳ Кластеризатор работает: группирую ключи по интенту… (обычно 30–60 с)",
  },
  smm: {
    slot: "writing",
    run: runSmm,
    help: "/smm <тема или задача> — контент-план и готовые посты под площадки клиента",
    progress: "⏳ SMM работает: собираю контент-план и посты… (обычно 1–2 мин)",
  },
  copywriter: {
    slot: "writing",
    run: runWrite,
    help: "/write <тема страницы или статьи> — готовый текст по ТЗ Брифёра (платный сотрудник)",
    progress: "⏳ Копирайтер работает: пишу текст по ТЗ, редактор и фактчек… (обычно 1,5–2,5 мин)",
  },
  write: {
    slot: "writing",
    run: runWrite,
    help: "/write <тема страницы или статьи> — готовый текст по ТЗ Брифёра (платный сотрудник)",
    progress: "⏳ Копирайтер работает: пишу текст по ТЗ, редактор и фактчек… (обычно 1,5–2,5 мин)",
  },
  goal: {
    slot: "orchestration",
    run: runGoal,
    help: "/goal <цель> — менеджер разложит цель на задачи штата и соберёт результат",
    progress: "📋 Менеджер принял цель в работу: раскладываю на задачи, собираю материалы… (обычно 2–3 мин, с анализом сайта — до 4 мин)",
  },
  client: {
    slot: "orchestration",
    run: runClient,
    help: "/client Название — услуги — быстрый черновик досье; полное досье — в пульте",
  },
};

export async function execute(command: string, ctx: ThreadContext, arg: string): Promise<CommandResult> {
  const cmd = COMMANDS[command];
  if (!cmd) {
    return { text: "Неизвестная команда. Доступно: /brief, /analyze, /cluster, /smm, /write, /goal, /help, /status" };
  }
  try {
    const t0 = Date.now();
    const out = await withUsageContext(
      { userId: ctx.userId, accountId: ctx.accountId, chatId: ctx.chatId, threadId: ctx.threadId },
      () => cmd.run(ctx, arg),
    );
    console.log(`[cmd] /${command} a${ctx.accountId}: ${Math.round((Date.now() - t0) / 1000)} с`);
    return typeof out === "string" ? { text: out } : out;
  } catch (err) {
    return { text: `⚠️ Ошибка: ${(err as Error).message}\nЕсли повторяется — проверь /status.` };
  }
}

export function helpText(): string {
  return ["Команды агентства:", ...Object.values(COMMANDS).map((c) => c.help), "", "/status — состояние моделей", "Обучение, досье и настройки — в пульте."].join("\n");
}
