// Фабрика ботов: один токен = один сотрудник с длинным поллингом.
// Ответы строго в ту же тему (message_thread_id); на чужие сообщения бот молчит.
// Команды парсятся вручную (без привязки к entities/CommandPlugin grammY):
// работают /cmd, /cmd@BotName и /cmd@BotName аргументы — в любой теме.
import { Bot, BotError, InputFile, type Context } from "grammy";
import type { BotDef } from "./types.ts";
import { COMMANDS, execute, helpText, type CommandResult } from "./router.ts";
import { addMsg } from "./context.ts";
import { slotsOverview } from "./llm.ts";
import { mdToTelegramHtml } from "./format.ts";
import { richFromResult, type RichBlocks } from "./rich.ts";
import { canUse } from "./access.ts";
import { continueOnboarding } from "./tools/client.ts";
import { getOnboarding } from "./clients.ts";
import { allowUser, allowGlobalBudget } from "./rate.ts";
import { versionLine } from "./version.ts";

const MAX_TG_MESSAGE = 3500;

function splitText(text: string): string[] {
  if (text.length <= MAX_TG_MESSAGE) return [text];
  const parts: string[] = [];
  let rest = text;
  while (rest.length > MAX_TG_MESSAGE) {
    // Режем по границе абзаца, затем строки, затем слова — никогда на полуслове и не внутри разметки
    let cut = rest.lastIndexOf("\n\n", MAX_TG_MESSAGE);
    if (cut < MAX_TG_MESSAGE * 0.5) cut = rest.lastIndexOf("\n", MAX_TG_MESSAGE);
    if (cut < MAX_TG_MESSAGE * 0.5) cut = rest.lastIndexOf(" ", MAX_TG_MESSAGE);
    if (cut <= 0) cut = MAX_TG_MESSAGE;
    parts.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  if (rest) parts.push(rest);
  return parts;
}

async function replyInThread(ctx: Context, raw: string): Promise<void> {
  const thread = ctx.message?.message_thread_id;
  // Режем СЫРОЙ markdown и конвертируем каждый кусок отдельно: раньше splitText
  // резал уже готовый HTML на 4000 символов — внутри тегов и сущностей, кусок
  // отклонялся или выглядел обрезанным посреди раздела.
  for (const chunk of splitText(raw)) {
    const text = mdToTelegramHtml(chunk);
    try {
      await ctx.reply(text, { message_thread_id: thread, parse_mode: "HTML" });
    } catch (e) {
      // если HTML не прошёл (редко) — отправляем как есть, без форматирования
      try {
        await ctx.reply(chunk.slice(0, MAX_TG_MESSAGE), { message_thread_id: thread });
      } catch (e2) {
        console.error(`[reply] ${(e2 as Error).message}`);
      }
    }
  }
}

async function sendAttachments(ctx: Context, atts: CommandResult["attachments"]): Promise<void> {
  if (!atts?.length || !ctx.chat) return;
  const thread = ctx.message?.message_thread_id;
  for (const a of atts) {
    try {
      await ctx.api.sendDocument(ctx.chat.id, new InputFile(Buffer.from(a.html, "utf8"), a.filename), {
        caption: "📊 Полный визуальный отчёт — открой в браузере",
        message_thread_id: thread,
      });
    } catch (e) {
      console.error(`[attach] ${(e as Error).message}`);
    }
  }
}

const START_TEXT = `👋 Привет! Я — сотрудник вашего агентства.\n\n${helpText()}\n\nБоты отвечают только на команды и не читают чужие темы: контекст каждого клиента изолирован.`;

async function statusText(): Promise<string> {
  try {
    const lines = await slotsOverview();
    return [`🧩 ${versionLine()}`, "📊 Состояние моделей (слоты → провайдеры):", ...lines].join("\n");
  } catch (err) {
    return `⚠️ Не удалось прочитать реестр моделей: ${(err as Error).message}`;
  }
}

// "/brief@Briefsz_Bot беговые кроссовки" → { cmd: "brief", arg: "беговые кроссовки", mention: "briefsz_bot" }
function parseCommand(text: string): { cmd: string; arg: string; mention: string | null } | null {
  const m = text.match(/^\/([A-Za-z0-9_]+)(?:@([A-Za-z0-9_]+))?(?:\s+([\s\S]*))?$/);
  if (!m) return null;
  return { cmd: m[1].toLowerCase(), mention: m[2]?.toLowerCase() ?? null, arg: (m[3] ?? "").trim() };
}

export function createBot(def: BotDef, token: string): Bot {
  const bot = new Bot(token);

  bot.on("message", async (ctx) => {
    const text = ctx.message.text ?? "";
    console.log(`[in:${def.username}] @${ctx.from?.username}: "${text.slice(0, 80)}" thread=${ctx.message.message_thread_id ?? "—"}`);

    if (ctx.from?.is_bot) return; // не отвечаем другим ботам
    const parsed = parseCommand(text);
    if (!parsed) {
      // Онбординг досье: обычные сообщения без команды — это ответы на вопросы /client,
      // но только пока по этой теме есть активная сессия диалога.
      const key0 = ctx.message.message_thread_id ?? ctx.chat.id;
      if (def.id !== "brief") return; // Тимлид: диалог онбординга ведёт только Briefsz_Bot, остальные боты на обычные сообщения молчат
      if (text.trim() && getOnboarding(key0)) {
        const out = continueOnboarding(key0, text);
        if (out) return void replyInThread(ctx, out);
      }
      return; // не команда — молчим
    }

    const { cmd, arg, mention } = parsed;
    const key = ctx.message.message_thread_id ?? ctx.chat.id;
    const isPrivate = ctx.chat.type === "private";

    // Служебные команды в группе: при явном обращении @thisBot отвечает только
    // этот бот; без @ отвечает ровно один основной бот армии (brief — Briefsz_Bot,
    // первый в bots.json). Раньше голый /status молчал у всех троих: mention=null
    // не совпадал ни с одним username, и пользователь оставался без ответа.
    const SERVICE = ["start", "help", "status"];
    if (SERVICE.includes(cmd) && !isPrivate) {
      const isMentioned = mention === def.username.toLowerCase();
      const isPrimaryBot = def.id === "brief";
      if (!isMentioned && !(mention === null && isPrimaryBot)) return;
    }
    // команда с @упомянутым другим ботом — наша или нет, молчим
    if (mention && mention !== def.username.toLowerCase()) return;

    // 0) Чужая рабочая команда — молчим ДО доступа и лимитов.
    // Иначе все 3 бота списывали лимит пользователя и глобальный бюджет за 1 запрос.
    if (COMMANDS[cmd] && cmd !== "client" && !def.commands.includes(cmd)) return;
    // Тимлид: /client и онбординг досье обрабатывает только Briefsz_Bot (id brief).
    // Раньше client был исключением из фильтра своих команд — все 3 бота одновременно
    // стартовали диалог и трижды отвечали на каждый ответ пользователя.
    if (cmd === "client" && def.id !== "brief") return;
    if (!COMMANDS[cmd] && !SERVICE.includes(cmd)) return;

    // 1) доступ: закрытая бета / публичный режим
    const access = canUse(ctx.chat.id, ctx.from?.id ?? 0);
    if (!access.ok) return void replyInThread(ctx, access.reason);

    if (cmd === "client") {
      const out = await COMMANDS.client.run(key, arg);
      return void replyInThread(ctx, typeof out === "string" ? out : out.text);
    }

    // Служебные команды — до лимитов и без списаний: start/help/status не должны жечь дневной лимит
    if (cmd === "start") return void replyInThread(ctx, `👋 Я — ${def.username}.\n\n${START_TEXT}`);
    if (cmd === "status") return void replyInThread(ctx, await statusText());
    if (cmd === "help") {
      const mine = def.commands.map((c) => COMMANDS[c]?.help).filter(Boolean).join("\n");
      return void replyInThread(ctx, `Я — ${def.username}.\n\nМои команды:\n${mine}\n\nОбщая справка по штату:\n${helpText()}`);
    }

    // 2) дневной лимит на человека (по всем ботам и чатам)
    const uid = ctx.from?.id ?? 0;
    const userGate = allowUser(uid);
    if (!userGate.ok) {
      return void replyInThread(ctx, `🛑 Дневной лимит исчерпан: ${userGate.limit} запросов на человека в сутки.
Завтра обновится. Подписчикам — без таких ограничений (тариф «Команда»).`);
    }

    // 3) глобальный дневной бюджет армии
    const budget = allowGlobalBudget();
    if (!budget.ok) {
      return void replyInThread(ctx, `🏦 Дневной бюджет агентства исчерпан (${budget.limit} исполнений). Попробуйте завтра или станьте подписчиком — у подписчиков приоритетный бюджет.`);
    }

    addMsg(key, "user", `/${cmd} ${arg}`.slice(0, 500));
    console.log(`[run:${def.username}] /${cmd} "${arg.slice(0, 60)}"`);
    if (COMMANDS[cmd].progress) await replyInThread(ctx, COMMANDS[cmd].progress!);
    const result = await execute(cmd, key, arg);
    addMsg(key, "bot", result.text.slice(0, 500));

    // Rich-карточка (Bot API 10.3): настоящие таблицы/заголовки прямо в чате —
    // работает и в группе. Widgets (10.4) сервер пока отклоняет все вызовы
    // (INPUT_MEDIA_WIDGET_NOT_ALLOWED, известный issue #947) — код виджетов ждёт rollout.
    let richSent = false;
    if (result.report) {
      const blocks: RichBlocks = [{ type: "heading", size: 2, text: result.report.title }];
      if (result.report.plan?.length) {
        blocks.push({ type: "paragraph", text: `План: ${result.report.plan.join(" → ")}` });
      }
      for (const s of result.report.sections) {
        const b = richFromResult(s.label, s.text);
        if (b) blocks.push(...b);
      }
      try {
        await ctx.replyWithRichMessage({ blocks });
        richSent = true;
      } catch (e) {
        console.warn(`[rich] sendRichMessage не прошёл (${(e as Error).message}) — отдаю текстом/файлом`);
      }
    }

    if (richSent && result.report) {
      const short = `📋 ${result.report.title}\nПолная версия — файлом ниже (карточка = превью).\n👤 Проверь и отредактируй перед отправкой клиенту (HITL 0–1).`;
      await replyInThread(ctx, short);
      await sendAttachments(ctx, result.attachments);
    } else {
      await replyInThread(ctx, result.text);
      await sendAttachments(ctx, result.attachments);
    }
  });

  // Меню команд в Telegram (появляется по кнопке "/" в поле ввода).
  const menu = def.commands
    .filter((c) => COMMANDS[c] && c !== "client")
    .map((c) => ({
      command: c,
      description: ({
        brief: "ТЗ копирайтеру за минуту",
        analyze: "Разбор конкурента по URL",
        cluster: "Кластеры ключей по интенту",
        goal: "Делегировать цель менеджеру",
      })[c] ?? c,
    }));
  menu.push({ command: "start", description: "Приветствие" });
  menu.push({ command: "help", description: "Справка по командам" });
  menu.push({ command: "status", description: "Состояние моделей" });
  void bot.api.setMyCommands(menu).catch(() => {});

  bot.catch((err: BotError) => {
    const msg = (err.error as Error | undefined)?.message ?? err.message;
    console.error(`[${def.id}]`, msg);
  });
  return bot;
}
