// Роутер команд → инструменты. Бот отвечает только на свои команды.
// Каждая команда получает ThreadContext: аккаунт + чат + тема + пользователь.
// Голый thread_id больше не ключ: номера тем повторяются в разных группах.
import { runBrief } from "./tools/brief.ts";
import { runAnalyze } from "./tools/analyze.ts";
import { runCluster } from "./tools/cluster.ts";
import { runCompare } from "./tools/compare.ts";
import { runGoal } from "./tools/goal.ts";
import { runClient } from "./tools/client.ts";
import { runSmm } from "./tools/smm.ts";
import { runWrite } from "./tools/write.ts";
import { withUsageContext } from "./llm.ts";
import { newRunId, recordTaskEvent } from "./task-events.ts";
import type { ThreadContext } from "./context.ts";

import type { ReportDocument } from "./report-document.ts";
import type { WidgetData } from "./widget.ts";

export interface Attachment {
  filename: string;
  html: string;
}

export interface CommandResult {
  text: string;
  fullText?: string;
  noPreview?: boolean;
  attachments?: Attachment[];
  /** Что пользователю проверить вручную в результате; дублируется в HTML и подписи файла. */
  manualChecks?: string[];
  report?: WidgetData; // структурированные данные — в личке бот покажет их виджетом
  reportDocument?: ReportDocument; // нативный отчёт приложения, независимо от HTML и Telegram
  /** Inline-кнопки к ответу: выбор активного клиента и подобные действия. */
  keyboard?: Array<Array<{ text: string; callback: string }>>;
  runId?: string;
  failed?: boolean;
}

export interface CommandDef {
  slot: string;
  run: (ctx: ThreadContext, arg: string, opts?: { skipPasses?: boolean; runId?: string }) => Promise<string | CommandResult>;
  help: string;
  progress?: string; // если задано — бот сразу пишет «в работе», пока считает
}

export const COMMANDS: Record<string, CommandDef> = {
  brief: {
    slot: "writing",
    run: runBrief,
    help: "/brief <товар/тема> — готовое ТЗ копирайтеру",
    progress: "⏳ Брифёр работает: собираю ТЗ… (обычно 1–2 мин)",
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
    progress: "⏳ Копирайтер работает: пишу текст по ТЗ… (обычно 1,5–2,5 мин)",
  },
  write: {
    slot: "writing",
    run: runWrite,
    help: "/write <тема страницы или статьи> — готовый текст по ТЗ Брифёра (платный сотрудник)",
    progress: "⏳ Копирайтер работает: пишу текст по ТЗ… (обычно 1,5–2,5 мин)",
  },
  compare: {
    slot: "research",
    run: runCompare,
    help: "/compare — сравнение с конкурентами из досье: частота и темы постов, цены и CTA на сайтах",
    progress: "⏳ Сравниваю с конкурентами: читаю стены ВК и сайты из досье… (обычно 10–30 с)",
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

export const COMMAND_TITLES: Record<string, string> = {
  brief: "Готовлю ТЗ копирайтеру",
  analyze: "Разбираю конкурента",
  cluster: "Группирую ключевые запросы",
  smm: "Готовлю контент-план и посты",
  copywriter: "Пишу текст страницы",
  write: "Пишу текст страницы",
  goal: "Выполняю цель командой сотрудников",
  client: "Создаю черновик досье",
  compare: "Сравниваю с конкурентами",
};

export async function execute(command: string, ctx: ThreadContext, arg: string, opts?: { runId?: string }): Promise<CommandResult> {
  const cmd = COMMANDS[command];
  if (!cmd) {
    return { text: "Неизвестная команда. Доступно: /brief, /analyze, /cluster, /smm, /write, /compare, /goal, /help, /status", failed: true };
  }
  const runId = opts?.runId ?? newRunId();
  const startedAt = Date.now();
  const base = {
    runId,
    accountId: ctx.accountId,
    userId: ctx.userId,
    chatId: ctx.chatId,
    threadId: ctx.threadId,
    taskType: command,
  };
  recordTaskEvent({
    ...base,
    event: "task_started",
    status: "started",
    title: COMMAND_TITLES[command] ?? "Выполняю задачу",
    sourceUrl: arg.match(/https?:\/\/[^\s]+/i)?.[0],
    meta: { arg_chars: arg.length },
  });
  try {
    const out = await withUsageContext(
      { userId: ctx.userId, accountId: ctx.accountId, chatId: ctx.chatId, threadId: ctx.threadId },
      () => cmd.run(ctx, arg, { runId }),
    );
    const durationMs = Date.now() - startedAt;
    console.log(`[cmd] /${command} a${ctx.accountId}: ${Math.round(durationMs / 1000)} с`);
    const result = typeof out === "string" ? { text: out } : out;
    const failed = result.failed ?? /^(⚠️|🛑|🏦|Лимит)/.test(result.text.trimStart());
    recordTaskEvent({
      ...base,
      event: failed ? "task_failed" : "task_completed",
      status: failed ? "failed" : "ok",
      title: failed ? "Задача не выполнена" : "Результат готов",
      durationMs,
      meta: {
        result_chars: result.text.length,
        attachments: result.attachments?.length ?? 0,
        report: Boolean(result.report),
      },
    });
    return { ...result, runId, failed };
  } catch (err) {
    recordTaskEvent({
      ...base,
      event: "task_failed",
      status: "failed",
      title: "Задача не выполнена",
      summary: (err as Error).message,
      durationMs: Date.now() - startedAt,
    });
    return { text: `⚠️ Ошибка: ${(err as Error).message}\nЕсли повторяется — проверь /status.`, runId, failed: true };
  }
}
