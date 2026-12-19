// Фабрика ботов: один токен = один сотрудник с длинным поллингом.
// Ответы строго в ту же тему (message_thread_id); на чужие сообщения бот молчит.
// Команды парсятся вручную (без привязки к entities/CommandPlugin grammY):
// работают /cmd, /cmd@BotName и /cmd@BotName аргументы — в любой теме.
// Боты — только инструменты маркетинга. Обучение, досье и настройки живут в пульте (TMA).
import { Bot, BotError, InlineKeyboard, InputFile, type Context } from "grammy";
import type { BotDef } from "./types.ts";
import { COMMANDS, COMMAND_TITLES, execute, type CommandResult } from "./router.ts";
import { runClient } from "./tools/client.ts";
import { addMsg, type ThreadContext } from "./context.ts";
import { slotsOverview } from "./llm.ts";
import { attachmentCaption, mdToPlainText, mdToTelegramHtml, splitMarkdownForTelegram } from "./format.ts";
import { richFromResult, type RichBlocks } from "./rich.ts";
import { canUse, canUsePaidEmployee, planForAccount, ownerId } from "./access.ts";
import { createBetaRequest, notifyAdminAboutBeta, hasPendingRequest, betaWelcomeText } from "./beta-requests.ts";
import { activateShopPayment, revokeShopPayment, validateShopPayment } from "./payments.ts";
import { allowUser, allowGlobalBudget, checkTokenBudgets } from "./rate.ts";
import { isProjectOwner, issueLoginCode } from "./miniapp.ts";
import { resolveBotAccount, type TgUserLike } from "./accounts.ts";
import { dossierCompleteness, ensureDraftClient, getClientById, getClientByKey, resolveActiveClient, setActiveClient, upsertClient, listClients } from "./clients.ts";
import { buildDraft, clearDraft, formatDraft, getDraft, parseOnboardingInput, setDraft } from "./onboarding.ts";
import type { EnrichResult } from "./enrich.ts";
import { listTaskEvents, newRunId, recentTaskRuns, recordTaskEvent } from "./task-events.ts";
import {
  STARTER_TASKS, routeStarterIntent, starterGoal, formatTaskConfirmation, isDossierReady,
  looksLikeTask, isBareSiteInput, shouldAutoConfirmDraft, setPendingFacade, getPendingFacade, clearPendingFacade,
  formatLiveStatus, formatHowResult, type RoutedTask, type StarterTaskId,
} from "./facade.ts";
import { versionLine } from "./version.ts";
import { getUserSettings, updateUserSettings } from "./settings.ts";
import { STAFF_CATALOG, STAFF_PRESETS, getAccountStaff, setAccountStaff, staffPreset } from "./staff.ts";
import {
  accessiblePresetEnabled, formatControlHome, formatHistoryPanel, formatOutputPanel,
  formatPresetsPanel, formatStaffPanel, previewMarkdown, toggleStaffSelection,
} from "./control.ts";

const MAX_TG_MESSAGE = 3500;
const LEAD_USERNAME = "NeuroMarketLeadBot";

function splitText(text: string): string[] {
  // 2600 символов Markdown оставляют запас под HTML-entities в лимите Telegram.
  return splitMarkdownForTelegram(text, 2600);
}

async function replyInThread(ctx: Context, raw: string): Promise<void> {
  const thread = ctx.message?.message_thread_id;
  for (const chunk of splitText(raw)) {
    const text = mdToTelegramHtml(chunk);
    try {
      await ctx.reply(text, { message_thread_id: thread, parse_mode: "HTML" });
    } catch (e) {
      try {
        await ctx.reply(mdToPlainText(chunk).slice(0, MAX_TG_MESSAGE), { message_thread_id: thread });
      } catch (e2) {
        console.error(`[reply] ${(e2 as Error).message}`);
      }
    }
  }
}

const betaWelcomeDay = new Map<number, string>();

/** Экран закрытой беты: показываем его вместо сухого «доступ закрыт», но не чаще раза в день. */
async function sendBetaWelcome(ctx: Context, uid: number): Promise<void> {
  const today = new Date().toISOString().slice(0, 10);
  if (betaWelcomeDay.get(uid) !== today) {
    betaWelcomeDay.set(uid, today);
    recordTaskEvent({ userId: uid, chatId: ctx.chat?.id, taskType: "beta", event: "beta_welcome", title: "Показан экран закрытой беты" });
  }
  const pending = hasPendingRequest(uid);
  const kb = pending ? undefined : new InlineKeyboard().text("📝 Подать заявку", "beta:apply");
  await ctx.reply(betaWelcomeText(pending), kb ? { reply_markup: kb } : undefined);
}

async function sendAttachments(ctx: Context, atts: CommandResult["attachments"], threadOverride?: number, uid?: number, manualChecks?: string[]): Promise<void> {
  if (!atts?.length || !ctx.chat) return;
  if (uid && !getUserSettings(uid).report_file) return;
  const thread = threadOverride ?? ctx.message?.message_thread_id;
  const caption = attachmentCaption(manualChecks);
  for (const a of atts) {
    try {
      await ctx.api.sendDocument(ctx.chat.id, new InputFile(Buffer.from(a.html, "utf8"), a.filename), {
        caption,
        message_thread_id: thread,
      });
    } catch (e) {
      console.error(`[attach] ${(e as Error).message}`);
    }
  }
}

const START_TEXT = "Команды: /goal, /brief, /analyze, /cluster.\nДосье, обучение и настройки — в пульте.";

export const GOAL_TEMPLATES: Record<string, { label: string; goal: string }> = {
  calls: { label: "📞 Увеличить звонки", goal: "увеличить количество звонков с сайта в 2 раза за 2 месяца" },
  newpage: { label: "📄 Новая страница", goal: "создать новую страницу услуги под спрос: подобрать ключи, структуру страницы и ТЗ копирайтеру" },
  competitor: { label: "🔍 Разобрать конкурента", goal: "" },
  custom: { label: "✍️ Своя цель", goal: "" },
};

export function goalTemplatesKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text(GOAL_TEMPLATES.calls.label, "goal:calls")
    .text(GOAL_TEMPLATES.newpage.label, "goal:newpage")
    .row()
    .text(GOAL_TEMPLATES.competitor.label, "goal:competitor")
    .text(GOAL_TEMPLATES.custom.label, "goal:custom");
}

async function statusText(): Promise<string> {
  try {
    const lines = await slotsOverview();
    return [`🧩 ${versionLine()}`, "📊 Состояние моделей (слоты → провайдеры):", ...lines].join("\n");
  } catch (err) {
    return `⚠️ Не удалось прочитать реестр моделей: ${(err as Error).message}`;
  }
}

function parseCommand(text: string): { cmd: string; arg: string; mention: string | null } | null {
  const m = text.match(/^\/([A-Za-z0-9_]+)(?:@([A-Za-z0-9_]+))?(?:\s+([\s\S]*))?$/);
  if (!m) return null;
  return { cmd: m[1].toLowerCase(), mention: m[2]?.toLowerCase() ?? null, arg: (m[3] ?? "").trim() };
}

function userLike(ctx: Context): TgUserLike {
  return { id: ctx.from?.id ?? 0, first_name: ctx.from?.first_name, username: ctx.from?.username };
}

function threadContext(ctx: Context, accountId: number): ThreadContext {
  return {
    accountId,
    chatId: ctx.chat?.id ?? 0,
    threadId: ctx.message?.message_thread_id ?? ctx.callbackQuery?.message?.message_thread_id ?? 0,
    userId: ctx.from?.id ?? 0,
  };
}

async function sendPult(ctx: Context, isPrivate: boolean): Promise<void> {
  const thread = ctx.message?.message_thread_id;
  if (isPrivate) {
    const { code, url: link } = issueLoginCode({ id: ctx.from?.id ?? 0, first_name: ctx.from?.first_name, username: ctx.from?.username });
    const text = `🖥 Пульт\n\nКод входа: ${code}\nКод действует 10 минут и срабатывает один раз. В пульте: досье, обучение, клиенты и расход.`;
    try {
      await ctx.reply(text, { reply_markup: new InlineKeyboard().webApp("Открыть пульт", link) });
      return;
    } catch (e) {
      console.error(`[pult] webApp-кнопка не прошла: ${(e as Error).message}`);
    }
    await ctx.reply(`${text}\n\nСсылка: ${link}`);
    return;
  }
  await ctx.reply("🖥 Пульт открывается из лички Тимлида: нажми кнопку, пришлю вход туда. Код входа в группу не публикуем.", {
    message_thread_id: thread,
    reply_markup: new InlineKeyboard().url("Открыть личку Тимлида", `https://t.me/${LEAD_USERNAME}?start=pult`),
  });
}

export function createBot(def: BotDef, token: string): Bot {
  const bot = new Bot(token);

  function starterKeyboard(pultLink?: string): InlineKeyboard {
    const kb = new InlineKeyboard();
    for (const t of STARTER_TASKS) kb.text(t.label, `task:${t.id}`).row();
    kb.text("✍️ Своя задача", "task:custom").text("⚙️ Управление", "ctl:home");
    if (pultLink) kb.row().webApp("🖥 Открыть пульт", pultLink);
    return kb;
  }
  /** Живой статус: одно сообщение, которое редактируется по мере шагов задачи. */
  async function withLiveStatus(botCtx: Context, taskTitle: string, runId: string, thread: number | undefined, work: () => Promise<CommandResult>, clientName?: string): Promise<CommandResult> {
    let statusMsg: { message_id: number } | undefined;
    try { statusMsg = await botCtx.reply(formatLiveStatus(taskTitle, [], clientName), { message_thread_id: thread }); } catch { /* статус не должен блокировать задачу */ }
    let last = formatLiveStatus(taskTitle, [], clientName);
    const timer = statusMsg && botCtx.chat ? setInterval(() => {
      const next = formatLiveStatus(taskTitle, listTaskEvents(runId), clientName);
      if (next === last) return;
      last = next;
      void botCtx.api.editMessageText(botCtx.chat!.id, statusMsg!.message_id, next).catch(() => {});
    }, 5000) : undefined;
    try {
      return await work();
    } finally {
      clearInterval(timer);
      if (statusMsg && botCtx.chat) {
        const events = listTaskEvents(runId);
        const failed = events.some((e) => e.event === "task_failed");
        await botCtx.api.editMessageText(botCtx.chat.id, statusMsg.message_id, failed ? `⚠ ${taskTitle} — не получилось` : `✓ ${taskTitle} — готово`).catch(() => {});
      }
    }
  }


  async function showControl(ctx: Context, screen = "home", edit = false): Promise<void> {
    const thread = ctx.message?.message_thread_id ?? ctx.callbackQuery?.message?.message_thread_id;
    const uid = ctx.from?.id ?? 0;
    if (def.id !== "lead") {
      await ctx.reply("⚙️ Управление — у Тимлида: команда, режимы работы и выдача результата.", {
        message_thread_id: thread,
        reply_markup: new InlineKeyboard().url("Открыть Тимлида", `https://t.me/${LEAD_USERNAME}?start=pult`),
      });
      return;
    }
    const access = canUse(ctx.chat?.id ?? 0, uid);
    if (!access.ok) return void ctx.reply(access.reason, { message_thread_id: thread });
    const acctRes = resolveBotAccount({ chatId: ctx.chat?.id ?? 0, chatType: ctx.chat?.type, user: userLike(ctx), bindGroup: true });
    if (!acctRes.ok) return void ctx.reply(acctRes.reason, { message_thread_id: thread });
    const account = acctRes.account;
    const settings = getUserSettings(uid, ctx.from?.first_name);
    const staff = getAccountStaff(account.id);
    const canPaid = (id: string): boolean => canUsePaidEmployee(account.id, uid, id);
    const tctx = threadContext(ctx, account.id);
    const currentClient = resolveActiveClient(tctx);
    const client = currentClient;
    // Активный клиент — явный выбор (active_client) или досье темы. Молчаливый фолбэк на
    // «первый попавшийся клиент аккаунта» убран: не выбран — панели сами скажут об этом.
    let text = "";
    let kb = new InlineKeyboard();
    if (screen === "staff") {
      text = formatStaffPanel(STAFF_CATALOG, staff.enabled, canPaid);
      if (acctRes.role === "viewer") text += "\n\nНаблюдатель может смотреть состав, но не менять его.";
      for (const role of STAFF_CATALOG) {
        const locked = role.tier === "paid" && !canPaid(role.id);
        kb.text(`${staff.enabled.includes(role.id) ? "✅" : locked ? "🔒" : "⬜"} ${role.title}`, `ctl:staff:${role.id}`).row();
      }
      kb.text("← Управление", "ctl:home").text("🎯 Задачи", "ctl:tasks");
    } else if (screen === "presets") {
      text = formatPresetsPanel(STAFF_PRESETS, staff.preset_id);
      if (acctRes.role === "viewer") text += "\n\nНаблюдатель может смотреть режимы, но не менять их.";
      STAFF_PRESETS.forEach((preset, i) => {
        kb.text(`${preset.id === staff.preset_id ? "●" : "○"} ${preset.title}`, `ctl:preset:${preset.id}`);
        if (i % 2 === 1) kb.row();
      });
      if (STAFF_PRESETS.length % 2 === 1) kb.row();
      kb.text("← Управление", "ctl:home").text("🎯 Задачи", "ctl:tasks");
    } else if (screen === "output") {
      text = formatOutputPanel(settings);
      kb.text(`${settings.result_detail === "short" ? "●" : "○"} Короткий итог`, "ctl:out:short")
        .text(`${settings.result_detail === "full" ? "●" : "○"} Полный текст`, "ctl:out:full").row()
        .text(`Ход работы: ${settings.show_how ? "вкл" : "выкл"}`, "ctl:out:how")
        .text(`Файл отчёта: ${settings.report_file ? "вкл" : "выкл"}`, "ctl:out:file").row()
        .text("← Управление", "ctl:home").text("🎯 Задачи", "ctl:tasks");
    } else if (screen === "history") {
      text = formatHistoryPanel(recentTaskRuns(account.id, 5));
      kb.text("← Управление", "ctl:home").text("🎯 Задачи", "ctl:tasks");
    } else if (screen === "dossier") {
      if (client) {
        const comp = dossierCompleteness(client);
        text = [
          `📋 Досье «${client.name}»`,
          "",
          `Заполнено: ${comp.filled}/${comp.total}${comp.missing.length ? ` · не хватает: ${comp.missing.join(", ")}` : ""}`,
          client.business ? `Услуги: ${client.business}` : "Услуги: не указаны",
          client.region ? `География: ${client.region}` : "География: не указана",
          client.site ? `Сайт: ${client.site}` : "Сайт: не указан",
          client.contacts ? `Контакты: ${client.contacts}` : "Контакты: не указаны",
          `Тон: ${client.tone}`,
          "",
          "Полное редактирование — в пульте: Клиенты → карточка.",
        ].join("\n");
      } else {
        text = "📋 Досье\n\nПока нет. Пришли ссылку на сайт бизнеса или «Название, Город» — соберу досье автоматически.";
      }
      kb.text("🖥 Открыть пульт", "ctl:pult").text("← Управление", "ctl:home");
    } else if (screen === "tasks") {
      text = "🎯 Что делаем? Выбери задачу или напиши своими словами.";
      kb = starterKeyboard();
    } else {
      const comp = client ? dossierCompleteness(client) : undefined;
      text = formatControlHome({
        accountName: account.name,
        plan: planForAccount(account.id, uid),
        presetTitle: staffPreset(staff.preset_id)?.title ?? "Свой состав",
        enabledTitles: staff.enabled.map((id) => STAFF_CATALOG.find((r) => r.id === id)?.title ?? id),
        dossier: client && comp ? { name: client.name, filled: comp.filled, total: comp.total, missing: comp.missing } : undefined,
        recentCount: recentTaskRuns(account.id, 5).length,
        settings,
      });
      kb.text("👥 Команда", "ctl:staff").text("🧭 Режимы", "ctl:presets").row()
        .text("📄 Выдача", "ctl:output").text("🕘 История", "ctl:history").row()
        .text("📋 Досье", "ctl:dossier").text("🖥 Пульт", "ctl:pult").row()
        .text("🎯 Задачи", "ctl:tasks");
    }
    if (edit && ctx.callbackQuery?.message) {
      try {
        await ctx.editMessageText(text, { reply_markup: kb });
        return;
      } catch { /* сообщение могли удалить — пришлём панель заново */ }
    }
    await ctx.reply(text, { message_thread_id: thread, reply_markup: kb });
  }

  function recordSelected(uid: number, chatId: number | undefined, task: RoutedTask): void {
    recordTaskEvent({
      userId: uid, chatId, taskType: task.command, event: "task_selected", title: task.title,
      sourceUrl: task.command === "analyze" ? task.arg : undefined,
      meta: { starter_id: task.id, command: task.command },
    });
  }

  async function askTaskConfirmation(ctx: Context, uid: number, task: RoutedTask, record = true): Promise<void> {
    if (record) recordSelected(uid, ctx.chat?.id, task);
    setPendingFacade(uid, { kind: "confirm", task });
    const thread = ctx.message?.message_thread_id ?? ctx.callbackQuery?.message?.message_thread_id;
    await ctx.reply(formatTaskConfirmation(task), {
      message_thread_id: thread,
      reply_markup: new InlineKeyboard().text("✅ Делать", "task:run").text("↩️ Изменить", "task:change"),
    });
  }

/** Строки кнопок из CommandResult → InlineKeyboard. */
function keyboardFromRows(rows: Array<Array<{ text: string; callback: string }>>): InlineKeyboard {
  const kb = new InlineKeyboard();
  for (const row of rows) for (const b of row) kb.text(b.text, b.callback);
  return kb;
}

  async function deliverText(ctx: Context, thread: number | undefined, raw: string, uid?: number, attachments?: CommandResult["attachments"], noPreview = false, fullText?: string, replyMarkup?: InlineKeyboard): Promise<void> {
    const settings = uid ? getUserSettings(uid) : undefined;
    const effective = fullText && !(settings?.result_detail === "short" && settings.report_file) ? fullText : raw;
    const canPreview = !noPreview && !!settings && settings.result_detail === "short" && settings.report_file && !!attachments?.length;
    const preview = canPreview ? previewMarkdown(effective) : { text: effective, truncated: false };
    const text = preview.truncated ? `${preview.text}\n\nПолная версия — в файле ниже.` : preview.text;
    for (const [index, chunk] of splitText(text).entries()) {
      const options = { message_thread_id: thread, ...(replyMarkup && index === 0 ? { reply_markup: replyMarkup } : {}) };
      try {
        await ctx.reply(mdToTelegramHtml(chunk), { ...options, parse_mode: "HTML" });
      } catch {
        await ctx.reply(mdToPlainText(chunk).slice(0, MAX_TG_MESSAGE), options);
      }
    }
  }

  async function runFacadeTask(ctx: Context, uid: number, task: RoutedTask): Promise<void> {
    const thread = ctx.message?.message_thread_id ?? ctx.callbackQuery?.message?.message_thread_id;
    const acctRes = resolveBotAccount({ chatId: ctx.chat?.id ?? 0, chatType: ctx.chat?.type, user: userLike(ctx), bindGroup: true });
    if (!acctRes.ok) return void ctx.reply(acctRes.reason, { message_thread_id: thread });
    const account = acctRes.account;
    const tctx = threadContext(ctx, account.id);
    if (task.command !== "analyze" && !isDossierReady(resolveActiveClient(tctx))) {
      if (ctx.chat?.type === "private") {
        setPendingFacade(uid, { kind: "awaiting_business", task });
        await ctx.reply(`Понял: ${task.title.toLowerCase()}.\n\nСначала один шаг: пришли ссылку на сайт бизнеса или «Название, Город». Соберу досье и сразу перейду к задаче.`, { message_thread_id: thread });
      } else {
        await ctx.reply("Сначала заполни досье клиента в пульте или через /client — без него задача получится общей.", { message_thread_id: thread });
      }
      return;
    }
    const tokenGate = checkTokenBudgets(account.id, uid);
    if (!tokenGate.ok) return void ctx.reply(tokenGate.reason!, { message_thread_id: thread });
    const userGate = allowUser(uid, account.id);
    if (!userGate.ok) return void ctx.reply(`🛑 Дневной лимит исчерпан: ${userGate.limit} запросов на человека в сутки.\nЗавтра обновится. Подписчикам — без таких ограничений (тариф «Команда»).`, { message_thread_id: thread });
    const budget = allowGlobalBudget();
    if (!budget.ok) return void ctx.reply(`🏦 Дневной бюджет агентства исчерпан (${budget.limit} исполнений). Попробуйте завтра или станьте подписчиком — у подписчиков приоритетный бюджет.`, { message_thread_id: thread });

    addMsg(tctx, "user", task.arg.slice(0, 500));
    const runId = newRunId();
    const result = await withLiveStatus(ctx, task.title, runId, thread, () => execute(task.command, tctx, task.arg, { runId }), resolveActiveClient(tctx)?.name);
    addMsg(tctx, "bot", result.text.slice(0, 500));
    await deliverText(ctx, thread, result.text, uid, result.attachments, result.noPreview, result.fullText);
    await sendAttachments(ctx, result.attachments, thread, uid, result.manualChecks);
    if (!result.failed) {
      recordTaskEvent({
        runId, accountId: account.id, userId: uid, chatId: ctx.chat?.id, threadId: tctx.threadId,
        taskType: task.command, event: "task_delivered", title: "Результат доставлен",
        meta: { starter_id: task.id },
      });
      const how = getUserSettings(uid).show_how ? formatHowResult(listTaskEvents(runId)) : "";
      await ctx.reply(how || "Что делаем дальше?", { message_thread_id: thread, reply_markup: starterKeyboard() });
    } else {
      await ctx.reply("Можно выбрать другую задачу или написать своими словами.", { message_thread_id: thread, reply_markup: starterKeyboard() });
    }
  }

  async function confirmDraft(ctx: Context, uid: number, draft: EnrichResult, auto = false, summary?: string): Promise<void> {
    const thread = ctx.message?.message_thread_id ?? ctx.callbackQuery?.message?.message_thread_id;
    const acctRes = resolveBotAccount({ chatId: ctx.chat?.id ?? 0, chatType: ctx.chat?.type, user: userLike(ctx), bindGroup: true });
    if (!acctRes.ok) return void ctx.reply(acctRes.reason, { message_thread_id: thread });
    const tctx = threadContext(ctx, acctRes.account.id);
    const c = upsertClient(tctx, { name: draft.dossier.name, business: draft.dossier.business, region: draft.dossier.region, site: draft.dossier.site, contacts: draft.dossier.contacts, smm_platforms: draft.dossier.smm_platforms, smm_topics: draft.dossier.smm_topics, tone: draft.dossier.tone, notes: draft.dossier.notes }, uid);
    clearDraft(uid);
    recordTaskEvent({
      accountId: acctRes.account.id, userId: uid, chatId: ctx.chat?.id, threadId: tctx.threadId,
      taskType: "onboarding", event: "onboarding_confirmed", title: "Досье подтверждено",
      sourceUrl: draft.dossier.site, meta: { client_id: c.id, auto },
    });
    const pending = getPendingFacade(uid);
    const head = summary ? `${summary}\n\n✅ Досье готово: «${c.name}».` : `✅ Клиент «${c.name}» создан, досье готово.`;
    if (pending?.kind === "awaiting_business" && pending.task) {
      clearPendingFacade(uid);
      await ctx.reply(head, { message_thread_id: thread });
      await askTaskConfirmation(ctx, uid, pending.task, false);
      return;
    }
    if (pending?.kind === "awaiting_business") clearPendingFacade(uid);
    await ctx.reply(`${head}\n\n🎯 Что делаем первым?`, { message_thread_id: thread, reply_markup: starterKeyboard() });
  }

  // Оплата Stars — только Тимлид. pre_checkout сверяет payload, сумму XTR и плательщика; успешный платёж записывается в payments и идемпотентен по charge_id.
  bot.on("pre_checkout_query", async (ctx) => {
    if (def.id !== "lead") return;
    const q = ctx.preCheckoutQuery;
    if (!q) return;
    try {
      validateShopPayment(q.invoice_payload, q.total_amount, q.currency, q.from.id);
      await ctx.answerPreCheckoutQuery(true);
    } catch (e) {
      console.warn(`[pay] pre_checkout reject: ${(e as Error).message}`);
      try { await ctx.answerPreCheckoutQuery(false, (e as Error).message.slice(0, 200)); } catch {}
    }
  });

  bot.on("message:successful_payment", async (ctx) => {
    if (def.id !== "lead") return;
    const pay = ctx.message.successful_payment;
    if (!pay) return;
    try {
      const res = await activateShopPayment(pay.invoice_payload, pay.telegram_payment_charge_id, { amount: pay.total_amount, currency: pay.currency, payerId: ctx.from?.id ?? 0, providerChargeId: pay.provider_payment_charge_id ?? null });
      await ctx.reply(`✅ Оплата получена: ${res.title} — на месяц, до ${new Date(res.expires_at).toLocaleDateString("ru-RU")}. Сотрудник уже в Штате: открой пульт → Штат.`);
    } catch (e) {
      console.error(`[pay] successful_payment: ${(e as Error).message}`);
      await ctx.reply("⚠️ Оплата прошла, но доступ не открылся автоматически. Напиши владельцу — проверим по чеку.");
    }
  });

  bot.on("message:refunded_payment", async (ctx) => {
    if (def.id !== "lead") return;
    const chargeId = ctx.message.refunded_payment?.telegram_payment_charge_id ?? "";
    console.warn(`[pay] refund: ${chargeId || "?"}`);
    if (!chargeId) return;
    const revoked = revokeShopPayment(chargeId);
    if (revoked) await ctx.reply(`↩️ Возврат Stars получен. Подписка «${revoked.title}» отозвана, платные сотрудники вернулись в Магазин.`);
    else await ctx.reply("↩️ Возврат Stars получен. Подписка по этому чеку не найдена — напиши владельцу, проверим вручную.");
  });

  bot.on("message", async (ctx) => {
    const text = ctx.message.text ?? "";
    const uid = ctx.from?.id ?? 0;
    console.log(`[in:${def.username}] @${ctx.from?.username}: "${text.slice(0, 80)}" chat=${ctx.chat.id} thread=${ctx.message.message_thread_id ?? "—"}`);
    if (ctx.from?.is_bot) return;

    // Бо́та добавили в группу: Тимлид привязывает группу к аккаунту добавившего.
    const added = ctx.message.new_chat_members;
    if (added?.some((m) => m.id === ctx.me.id)) {
      if (def.id !== "lead") return;
      const access = canUse(ctx.chat.id, uid);
      if (!access.ok) return void replyInThread(ctx, access.reason);
      const res = resolveBotAccount({ chatId: ctx.chat.id, chatType: ctx.chat.type, user: userLike(ctx), bindGroup: true });
      if (!res.ok) return void replyInThread(ctx, res.reason);
      return void ctx.reply(`👔 Штат подключён. Группа привязана к аккаунту «${res.account.name}».\nСоздай тему под клиента — черновик досье появится сам. Досье и обучение — в пульте.`, {
        reply_markup: new InlineKeyboard().url("Пульт через Тимлида", `https://t.me/${LEAD_USERNAME}?start=pult`),
      });
    }

    // Новая тема = новый клиент: Тимлид сразу создаёт черновик досье с названием темы.
    const topicCreated = ctx.message.forum_topic_created;
    if (topicCreated) {
      if (def.id !== "lead") return;
      const access = canUse(ctx.chat.id, uid);
      if (!access.ok) return;
      const res = resolveBotAccount({ chatId: ctx.chat.id, chatType: ctx.chat.type, user: userLike(ctx), bindGroup: true });
      if (!res.ok) return;
      const tctx = threadContext(ctx, res.account.id);
      ensureDraftClient(tctx, topicCreated.name, uid);
      return void ctx.reply(`Черновик досье «${topicCreated.name}» создан. Заполни его в пульте: Клиенты → карточка. Быстрый вариант здесь: /client Название — услуги`, { message_thread_id: ctx.message.message_thread_id });
    }

    // Тему переименовали: пустой черновик подхватывает новое название.
    const topicEdited = ctx.message.forum_topic_edited;
    if (topicEdited?.name) {
      if (def.id !== "lead") return;
      const res = resolveBotAccount({ chatId: ctx.chat.id, chatType: ctx.chat.type, user: userLike(ctx), bindGroup: false });
      if (!res.ok) return;
      const tctx = threadContext(ctx, res.account.id);
      const c = getClientByKey(tctx);
      if (c && !c.business) upsertClient(tctx, { name: topicEdited.name, business: c.business, region: c.region, site: c.site, contacts: c.contacts, tone: c.tone, notes: c.notes }, uid);
      return;
    }

    // Фасад новичка (0.13.0): личка Тимлида — задача своими словами или один шаг онбординга.
    if (ctx.chat.type === "private" && def.id === "lead" && !text.startsWith("/")) {
      const access = canUse(ctx.chat.id, uid);
      if (!access.ok) return void ctx.reply(access.reason);
      const pending = getPendingFacade(uid);
      if (pending?.kind === "awaiting_competitor") {
        const task = routeStarterIntent(text);
        if (task.command !== "analyze") return void ctx.reply("Пришли ссылку на сайт одного конкурента — например: https://example.com");
        clearPendingFacade(uid);
        await runFacadeTask(ctx, uid, task);
        return;
      }
      if (pending?.kind === "awaiting_custom") {
        await askTaskConfirmation(ctx, uid, routeStarterIntent(text));
        return;
      }
      if (pending?.kind === "confirm") {
        recordTaskEvent({ userId: uid, chatId: ctx.chat.id, taskType: pending.task.command, event: "task_corrected", title: pending.task.title });
        await askTaskConfirmation(ctx, uid, routeStarterIntent(text));
        return;
      }
      if (pending?.kind === "awaiting_business" && looksLikeTask(text) && !parseOnboardingInput(text)?.site) {
        return void ctx.reply("Задача сохранена. Теперь пришли ссылку на сайт бизнеса или «Название, Город» — соберу досье и перейду к ней.");
      }
      if (pending?.kind !== "awaiting_business" && !isBareSiteInput(text)) {
        const acctRes = resolveBotAccount({ chatId: ctx.chat.id, chatType: ctx.chat.type, user: userLike(ctx), bindGroup: false });
        if (acctRes.ok && isDossierReady(getClientByKey(threadContext(ctx, acctRes.account.id)))) {
          await askTaskConfirmation(ctx, uid, routeStarterIntent(text));
          return;
        }
        if (looksLikeTask(text)) {
          const task = routeStarterIntent(text);
          recordSelected(uid, ctx.chat.id, task);
          if (task.command === "analyze") {
            await askTaskConfirmation(ctx, uid, task, false);
            return;
          }
          setPendingFacade(uid, { kind: "awaiting_business", task });
          return void ctx.reply(`Понял: ${task.title.toLowerCase()}.\n\nСначала один шаг: пришли ссылку на сайт бизнеса или «Название, Город». Соберу досье и сразу перейду к задаче.`);
        }
      }
      const input = parseOnboardingInput(text);
      if (!input) {
        return void ctx.reply("Пришли ссылку на сайт компании или «Название, Город» — например:\nhttps://www.viantur.com/\nили: Виантур, Алчевск\n\nЯ сам соберу досье: название, услуги, контакты, площадки.");
      }
      const runId = recordTaskEvent({
        userId: uid,
        chatId: ctx.chat.id,
        taskType: "onboarding",
        event: "onboarding_start",
        status: "started",
        title: "Собираю досье бизнеса",
        sourceUrl: input.site,
        meta: { input_kind: input.site ? "site" : input.city ? "name_city" : "name" },
      });
      const startedAt = Date.now();
      try {
        await ctx.reply("🔍 Собираю досье: сайт + поиск…");
        const draft = await buildDraft(input);
        setDraft(uid, draft);
        recordTaskEvent({
          runId,
          userId: uid,
          chatId: ctx.chat.id,
          taskType: "onboarding",
          event: "enrich_ok",
          title: "Досье собрано",
          sourceUrl: draft.dossier.site,
          durationMs: Date.now() - startedAt,
          meta: {
            sources: draft.sources.length,
            socials: draft.socials.length,
            low_confidence_fields: Object.values(draft.confidence).filter((v) => v < 0.7).length,
          },
        });
        if (shouldAutoConfirmDraft(draft)) {
          await confirmDraft(ctx, uid, draft, true, `📋 Нашёл бизнес: ${draft.dossier.name} — ${draft.dossier.business}${draft.dossier.region ? `, ${draft.dossier.region}` : ""}.\nИсточников проверено: ${draft.sources.length}. Если что-то не так, поправь досье в пульте.`);
        } else {
          await ctx.reply(formatDraft(draft), {
            reply_markup: new InlineKeyboard().text("✅ Верно — создать клиента", "onb:ok").row().text("🔄 Заново", "onb:redo"),
          });
        }
      } catch (e) {
        recordTaskEvent({
          runId,
          userId: uid,
          chatId: ctx.chat.id,
          taskType: "onboarding",
          event: "enrich_fail",
          status: "failed",
          title: "Не удалось собрать досье",
          summary: (e as Error).message,
          durationMs: Date.now() - startedAt,
        });
        await ctx.reply(`⚠️ Не собрал досье: ${(e as Error).message}\nПришли ссылку на сайт или «Название, Город» ещё раз.`);
      }
      return;
    }

    const parsed = parseCommand(text);
    if (!parsed) return; // не команда — молчим: опросов и обучения в чате нет
    const { cmd, arg, mention } = parsed;
    const isPrivate = ctx.chat.type === "private";

    const SERVICE = ["start", "help", "status", "pult", "bind", "control", "settings", "beta"];
    if (SERVICE.includes(cmd) && !isPrivate) {
      const isMentioned = mention === def.username.toLowerCase();
      const isPrimaryBot = def.id === "lead";
      if (!isMentioned && !(mention === null && isPrimaryBot)) return;
    }
    if (mention && mention !== def.username.toLowerCase()) return;
    if (COMMANDS[cmd] && cmd !== "client" && !def.commands.includes(cmd)) return;
    if (cmd === "client" && def.id !== "lead") return;
    if (cmd === "bind" && def.id !== "lead") return;
    if (!COMMANDS[cmd] && !SERVICE.includes(cmd)) return;

    // Заявка на бету: единственная команда, доступная БЕЗ доступа. Сайт ведёт сюда,
    // поэтому проверка canUse стоит ниже — иначе человек упирался бы в «Доступ закрыт».
    if (cmd === "beta") {
      if (!isPrivate) {
        return void replyInThread(ctx, "Заявка на бету — в личке Тимлида: напиши ему /beta.");
      }
      if (isProjectOwner(uid) || canUse(ctx.chat.id, uid).ok) {
        return void replyInThread(ctx, "✅ Доступ уже открыт. Пришли ссылку на сайт клиента или «Название, Город» — соберу досье.");
      }
      const { request, duplicate } = createBetaRequest({
        id: uid,
        username: ctx.from?.username,
        firstName: ctx.from?.first_name,
        note: arg.trim(),
      });
      if (!duplicate) {
        recordTaskEvent({ userId: uid, chatId: ctx.chat.id, taskType: "beta", event: "beta_request", title: "Заявка на бету", meta: { note: arg.trim().slice(0, 120) } });
      }
      const adminToken = process.env.ADMIN_SETTING_BOT ?? process.env.ADMIN_BOT_TOKEN;
      if (adminToken) {
        void notifyAdminAboutBeta(adminToken, ownerId(), request).catch((e: Error) => console.error(`[beta] уведомление админа: ${e.message}`));
      } else {
        console.warn("[beta] ADMIN_SETTING_BOT пуст — заявка сохранена, но владельцу не отправлена");
      }
      return void replyInThread(
        ctx,
        duplicate
          ? "Заявка уже у меня — открою доступ и напишу сюда."
          : "✅ Заявка принята. Открою доступ в порядке очереди и напишу в этот чат.\n\nМожно добавить нишу и город одним сообщением: /beta салон красоты, Алчевск — так я быстрее пойму, что показать.",
      );
    }

    const access = canUse(ctx.chat.id, uid);
    if (!access.ok) {
      // Закрытая бета — это не тупик: в личке Тимлида показываем экран с кнопкой «Подать заявку».
      if (isPrivate && def.id === "lead") return void sendBetaWelcome(ctx, uid);
      return void replyInThread(ctx, access.reason);
    }

    // Аккаунт: в группе — аккаунт привязанной группы (первый запуск привязывает),
    // в личке — личный аккаунт по Telegram ID. Создаётся сам при первом обращении.
    const shouldBind = ["start", "pult", "bind", "client", "goal", "brief", "analyze", "cluster", "control", "settings"].includes(cmd);
    const acctRes = resolveBotAccount({ chatId: ctx.chat.id, chatType: ctx.chat.type, user: userLike(ctx), bindGroup: shouldBind });
    if (!acctRes.ok) return void replyInThread(ctx, acctRes.reason);
    const account = acctRes.account;
    const tctx = threadContext(ctx, account.id);

    if (cmd === "bind") {
      if (isPrivate) return void replyInThread(ctx, "/bind работает в группе агентства: создай супергруппу с темами, добавь ботов администраторами и напиши /bind там.");
      if (acctRes.boundGroup) return void replyInThread(ctx, `✅ Группа привязана к аккаунту «${account.name}». Дальше: создай тему под клиента — черновик досье появится сам, заполни его в пульте.`);
      return void replyInThread(ctx, `Группа уже привязана к аккаунту «${account.name}». Участники группы работают в этом аккаунте, чужие аккаунты сюда не попадают.`);
    }

    if (cmd === "client") {
      const out = await COMMANDS.client.run(tctx, arg);
      return void replyInThread(ctx, typeof out === "string" ? out : out.text);
    }

    if (cmd === "pult") return void sendPult(ctx, isPrivate);
    if (cmd === "control" || cmd === "settings") return void showControl(ctx, "home", false);

    if (cmd === "goal" && !arg && def.id === "lead") {
      try {
        await ctx.reply("🎯 Что делаем? Выбери задачу или напиши своими словами в личке Тимлида.", { message_thread_id: ctx.message?.message_thread_id, reply_markup: starterKeyboard() });
      } catch (e) {
        console.error(`[goal-templates] ${(e as Error).message}`);
        return void replyInThread(ctx, "Формат: /goal <цель>\nПример: /goal увеличить звонки с сайта в 2 раза за 2 месяца");
      }
      return;
    }

    if (cmd === "start") {
      if (isPrivate && def.id === "lead") {
        if (arg === "pult") return void sendPult(ctx, true);
        const client = resolveActiveClient(tctx);
        const ready = isDossierReady(client);
        if (ready) clearPendingFacade(uid);
        else if (getPendingFacade(uid)?.kind !== "awaiting_business") setPendingFacade(uid, { kind: "awaiting_business" });
        const { url: link } = issueLoginCode({ id: uid, first_name: ctx.from?.first_name, username: ctx.from?.username });
        const text = ready
          ? `👔 Я Тимлид Neuro_M_A. Досье «${client!.name}» готово.\n\nЧто делаем? Выбери задачу или напиши своими словами.`
          : "👔 Я Тимлид Neuro_M_A.\n\nПришли ссылку на сайт бизнеса или «Название, Город» — соберу досье и предложу первую задачу. Или сразу выбери задачу ниже.";
        try {
          await ctx.reply(text, { reply_markup: starterKeyboard(link) });
        } catch {
          await sendPult(ctx, true);
        }
        return;
      }
      if (isPrivate) {
        return void ctx.reply(`Я ${def.username}. Моя команда: ${def.commands.map((c) => "/" + c).join(", ")}.\nПульт, досье и обучение — у Тимлида.`, {
          reply_markup: new InlineKeyboard().url("Открыть Тимлида", `https://t.me/${LEAD_USERNAME}?start=pult`),
        });
      }
      const boundNote = acctRes.boundGroup ? `\nГруппа привязана к аккаунту «${account.name}».` : "";
      return void ctx.reply(`👔 Штат на связи.${boundNote}\n${START_TEXT}`, {
        message_thread_id: ctx.message?.message_thread_id,
        reply_markup: new InlineKeyboard().url("Пульт через Тимлида", `https://t.me/${LEAD_USERNAME}?start=pult`),
      });
    }

    if (cmd === "status") {
      if (!isProjectOwner(uid)) return void replyInThread(ctx, "Состояние моделей доступно только владельцу проекта.");
      return void replyInThread(ctx, await statusText());
    }
    if (cmd === "help") {
      const mine = def.commands.map((c) => COMMANDS[c]?.help).filter(Boolean).join("\n");
      const facade = def.id === "lead" ? "Напиши задачу обычными словами или выбери: разбор одного конкурента, больше звонков и заявок, контент на 2 недели.\n\nРасширенный режим — командами:\n" : "";
      return void replyInThread(ctx, `Я ${def.username}.\n\n${facade}${mine}\n\n⚙️ Управление командой, режимами и выдачей: /control\nОбучение, досье и магазин — в пульте. В личке Тимлида: /pult`);
    }

    // Рабочие команды: токен-бюджет аккаунта, анти-спам на человека, глобальный бюджет.
    // Владелец — из резерва 500 млн/мес, подписчики — с приоритетом в глобальном пуле 1,5 млрд.
    const tokenGate = checkTokenBudgets(account.id, uid);
    if (!tokenGate.ok) return void replyInThread(ctx, tokenGate.reason!);
    const userGate = allowUser(uid, account.id);
    if (!userGate.ok) {
      return void replyInThread(ctx, `🛑 Дневной лимит исчерпан: ${userGate.limit} запросов на человека в сутки.\nЗавтра обновится. Подписчикам — без таких ограничений (тариф «Команда»).`);
    }
    const budget = allowGlobalBudget();
    if (!budget.ok) {
      return void replyInThread(ctx, `🏦 Дневной бюджет агентства исчерпан (${budget.limit} исполнений). Попробуйте завтра или станьте подписчиком — у подписчиков приоритетный бюджет.`);
    }

    ensureDraftClient(tctx, isPrivate ? "Мой первый клиент" : "Новый клиент", uid);
    addMsg(tctx, "user", `/${cmd} ${arg}`.slice(0, 500));
    console.log(`[run:${def.username}] /${cmd} a${account.id} "${arg.slice(0, 60)}"`);
    const runId = newRunId();
    const result = await withLiveStatus(ctx, COMMAND_TITLES[cmd] ?? `Выполняю /${cmd}`, runId, ctx.message?.message_thread_id, () => execute(cmd, tctx, arg, { runId }), resolveActiveClient(tctx)?.name);
    addMsg(tctx, "bot", result.text.slice(0, 500));

    const outputSettings = getUserSettings(uid);
    let richSent = false;
    if (result.report && result.report.kind !== "content-plan" && outputSettings.result_detail === "short" && outputSettings.report_file) {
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
      const short = `📋 ${result.report.title}\nПолная версия — файлом ниже (карточка = превью).\n👤 Проверь и отредактируй перед отправкой клиенту.`;
      await replyInThread(ctx, short);
      await sendAttachments(ctx, result.attachments, undefined, uid, result.manualChecks);
    } else {
      const kb = result.keyboard ? keyboardFromRows(result.keyboard) : undefined;
      await deliverText(ctx, ctx.message?.message_thread_id, result.text, uid, result.attachments, result.noPreview, result.fullText, kb);
      await sendAttachments(ctx, result.attachments, undefined, uid, result.manualChecks);
    }
    if (!result.failed) {
      recordTaskEvent({
        runId: result.runId,
        accountId: account.id,
        userId: uid,
        chatId: ctx.chat.id,
        threadId: tctx.threadId,
        taskType: cmd,
        event: "task_delivered",
        title: "Результат доставлен",
      });
      if (isPrivate && def.id === "lead" && result.runId) {
        const how = outputSettings.show_how ? formatHowResult(listTaskEvents(result.runId)) : "";
        await ctx.reply(how || "Что делаем дальше?", { reply_markup: starterKeyboard() });
      }
    }
  });

  bot.on("callback_query:data", async (ctx) => {
    const data = ctx.callbackQuery.data ?? "";
    // Кнопка с экрана беты: работает без доступа, иначе человек не смог бы подать заявку.
    if (data === "beta:apply") {
      if (def.id !== "lead") return void ctx.answerCallbackQuery();
      const uid = ctx.from?.id ?? 0;
      const { request, duplicate } = createBetaRequest({ id: uid, username: ctx.from?.username, firstName: ctx.from?.first_name });
      if (!duplicate) {
        recordTaskEvent({ userId: uid, chatId: ctx.chat?.id, taskType: "beta", event: "beta_request", title: "Заявка на бету (кнопка)" });
      }
      const adminToken = process.env.ADMIN_SETTING_BOT ?? process.env.ADMIN_BOT_TOKEN;
      if (adminToken) {
        void notifyAdminAboutBeta(adminToken, ownerId(), request).catch((e: Error) => console.error(`[beta] уведомление админа: ${e.message}`));
      }
      await ctx.answerCallbackQuery({ text: duplicate ? "Заявка уже отправлена" : "Заявка отправлена" });
      const chatId = ctx.callbackQuery.message?.chat.id;
      const msgId = ctx.callbackQuery.message?.message_id;
      if (chatId && msgId) await ctx.api.editMessageText(chatId, msgId, betaWelcomeText(true)).catch(() => {});
      return;
    }
    if (data.startsWith("onb:")) {
      if (def.id !== "lead") return void ctx.answerCallbackQuery();
      const uid = ctx.from?.id ?? 0;
      if (data === "onb:redo") {
        recordTaskEvent({ userId: uid, chatId: ctx.chat?.id, taskType: "onboarding", event: "onboarding_redo", title: "Пользователь запросил повторный сбор досье" });
        clearDraft(uid);
        await ctx.answerCallbackQuery();
        return void ctx.reply("Ок, пришли ссылку на сайт или «Название, Город» ещё раз.");
      }
      if (data === "onb:ok") {
        const draft = getDraft(uid);
        if (!draft) { await ctx.answerCallbackQuery(); return void ctx.reply("Черновик не найден — пришли ссылку на сайт или «Название, Город» ещё раз."); }
        await ctx.answerCallbackQuery({ text: "Клиент создан" });
        await confirmDraft(ctx, uid, draft);
        return;
      }
      return void ctx.answerCallbackQuery();
    }
    if (data.startsWith("ctl:")) {
      if (def.id !== "lead") return void ctx.answerCallbackQuery();
      const uid = ctx.from?.id ?? 0;
      const thread = ctx.callbackQuery.message?.message_thread_id;
      const access = canUse(ctx.chat?.id ?? 0, uid);
      if (!access.ok) {
        await ctx.answerCallbackQuery();
        return void ctx.reply(access.reason, { message_thread_id: thread });
      }
      const action = data.slice("ctl:".length);
      if (["home", "staff", "presets", "output", "history", "dossier", "tasks"].includes(action)) {
        await ctx.answerCallbackQuery();
        return void showControl(ctx, action, true);
      }
      if (action === "pult") {
        await ctx.answerCallbackQuery();
        return void sendPult(ctx, ctx.chat?.type === "private");
      }
      const acctRes = resolveBotAccount({ chatId: ctx.chat?.id ?? 0, chatType: ctx.chat?.type, user: userLike(ctx), bindGroup: true });
      if (!acctRes.ok) {
        await ctx.answerCallbackQuery();
        return void ctx.reply(acctRes.reason, { message_thread_id: thread });
      }
      const account = acctRes.account;
      try {
        if (action.startsWith("staff:")) {
          if (acctRes.role === "viewer") throw new Error("Наблюдатель не меняет состав команды.");
          const current = getAccountStaff(account.id);
          const toggled = toggleStaffSelection(STAFF_CATALOG, current.enabled, action.slice("staff:".length), (id) => canUsePaidEmployee(account.id, uid, id));
          if (toggled.error) throw new Error(toggled.error);
          setAccountStaff(account.id, "custom", toggled.enabled);
          await ctx.answerCallbackQuery({ text: "Состав обновлён" });
          return void showControl(ctx, "staff", true);
        }
        if (action.startsWith("preset:")) {
          if (acctRes.role === "viewer") throw new Error("Наблюдатель не меняет режим работы.");
          const preset = staffPreset(action.slice("preset:".length));
          if (!preset) throw new Error("Такого режима нет.");
          const accessible = accessiblePresetEnabled(preset, STAFF_CATALOG, (id) => canUsePaidEmployee(account.id, uid, id));
          if (!accessible.enabled.length) throw new Error("В этом режиме нет доступных сотрудников. Открой доступ в пульте → Магазин.");
          setAccountStaff(account.id, preset.id, accessible.enabled);
          await ctx.answerCallbackQuery({
            text: accessible.dropped.length ? `Включил доступное. Без доступа: ${accessible.dropped.join(", ")}`.slice(0, 190) : "Режим включён",
            show_alert: accessible.dropped.length > 0,
          });
          return void showControl(ctx, "presets", true);
        }
        if (action.startsWith("out:")) {
          const current = getUserSettings(uid, ctx.from?.first_name);
          const key = action.slice("out:".length);
          if (key === "short" || key === "full") updateUserSettings(uid, { result_detail: key }, ctx.from?.first_name);
          else if (key === "how") updateUserSettings(uid, { show_how: !current.show_how }, ctx.from?.first_name);
          else if (key === "file") updateUserSettings(uid, { report_file: !current.report_file }, ctx.from?.first_name);
          else throw new Error("Неизвестная настройка выдачи.");
          await ctx.answerCallbackQuery({ text: "Сохранено" });
          return void showControl(ctx, "output", true);
        }
      } catch (e) {
        await ctx.answerCallbackQuery({ text: (e as Error).message.slice(0, 190), show_alert: true });
        return;
      }
      return void ctx.answerCallbackQuery();
    }
    if (data.startsWith("aclp:")) {
      if (def.id !== "lead") return void ctx.answerCallbackQuery();
      const page = data.slice("aclp:".length);
      if (page === "noop") return void ctx.answerCallbackQuery();
      await ctx.answerCallbackQuery();
      const res = resolveBotAccount({ chatId: ctx.chat?.id ?? 0, chatType: ctx.chat?.type, user: userLike(ctx), bindGroup: false });
      if (!res.ok) { await ctx.answerCallbackQuery({ text: res.reason }); return; }
      const thread = ctx.callbackQuery.message?.message_thread_id ?? 0;
      const result = await runClient({ accountId: res.account.id, chatId: ctx.chat?.id ?? 0, threadId: thread, userId: ctx.from?.id ?? 0 }, `смени ${page}`);
      const payload = typeof result === "string" ? { text: result } : result;
      return void ctx.reply(payload.text, { message_thread_id: thread, ...(payload.keyboard ? { reply_markup: keyboardFromRows(payload.keyboard) } : {}) });
    }
    if (data.startsWith("acl:")) {
      if (def.id !== "lead") return void ctx.answerCallbackQuery();
      const thread = ctx.callbackQuery.message?.message_thread_id;
      const uid = ctx.from?.id ?? 0;
      const access = canUse(ctx.chat?.id ?? 0, uid);
      if (!access.ok) { await ctx.answerCallbackQuery({ text: access.reason }); return; }
      const res = resolveBotAccount({ chatId: ctx.chat?.id ?? 0, chatType: ctx.chat?.type, user: userLike(ctx), bindGroup: false });
      if (!res.ok) { await ctx.answerCallbackQuery({ text: res.reason }); return; }
      const tctx = threadContext(ctx, res.account.id);
      const clientId = Number(data.slice("acl:".length));
      try {
        const client = getClientById(res.account.id, clientId);
        if (!client) throw new Error("Клиент не найден");
        setActiveClient(tctx, clientId);
        await ctx.answerCallbackQuery({ text: `Работаю с: ${client.name}` });
        return void ctx.reply(`✅ Работаю с: ${client.name}${client.business ? ` — ${client.business}` : ""}.\nВсе задачи в ${thread && thread !== 0 ? "этой теме" : "личке"} теперь используют это досье.`, { message_thread_id: thread });
      } catch (e) {
        await ctx.answerCallbackQuery({ text: (e as Error).message.slice(0, 190), show_alert: true });
      }
      return;
    }
    if (data.startsWith("task:")) {
      if (def.id !== "lead") return void ctx.answerCallbackQuery();
      const uid = ctx.from?.id ?? 0;
      const thread = ctx.callbackQuery.message?.message_thread_id;
      const access = canUse(ctx.chat?.id ?? 0, uid);
      if (!access.ok) { await ctx.answerCallbackQuery(); return void ctx.reply(access.reason, { message_thread_id: thread }); }
      const action = data.slice("task:".length);
      if (action === "competitor") {
        if (ctx.chat?.type !== "private") {
          await ctx.answerCallbackQuery();
          return void ctx.reply("🔍 В группе пришли ссылку командой: /analyze https://example.com", { message_thread_id: thread });
        }
        setPendingFacade(uid, { kind: "awaiting_competitor" });
        await ctx.answerCallbackQuery();
        return void ctx.reply("🔍 Пришли ссылку на сайт одного конкурента — разберу, что у него работает и что стоит перенять.", { message_thread_id: thread });
      }
      if (action === "custom") {
        if (ctx.chat?.type !== "private") {
          await ctx.answerCallbackQuery();
          return void ctx.reply("✍️ В группе напиши задачу командой: /goal <что нужно получить и к какому сроку>", { message_thread_id: thread });
        }
        setPendingFacade(uid, { kind: "awaiting_custom" });
        await ctx.answerCallbackQuery();
        return void ctx.reply("✍️ Напиши задачу своими словами: что нужно получить и к какому сроку.", { message_thread_id: thread });
      }
      if (action === "calls" || action === "content") {
        const task = starterGoal(action as StarterTaskId);
        if (!task) return void ctx.answerCallbackQuery();
        recordSelected(uid, ctx.chat?.id, task);
        await ctx.answerCallbackQuery({ text: "Принял задачу" });
        await runFacadeTask(ctx, uid, task);
        return;
      }
      if (action === "run") {
        const pending = getPendingFacade(uid);
        if (pending?.kind !== "confirm") {
          await ctx.answerCallbackQuery();
          return void ctx.reply("Задача не выбрана — выбери ниже или напиши своими словами.", { message_thread_id: thread, reply_markup: starterKeyboard() });
        }
        clearPendingFacade(uid);
        recordTaskEvent({ userId: uid, chatId: ctx.chat?.id, taskType: pending.task.command, event: "task_confirmed", title: pending.task.title, meta: { starter_id: pending.task.id } });
        await ctx.answerCallbackQuery({ text: "Делаю" });
        await runFacadeTask(ctx, uid, pending.task);
        return;
      }
      if (action === "change") {
        const pending = getPendingFacade(uid);
        if (pending?.kind === "confirm") {
          recordTaskEvent({ userId: uid, chatId: ctx.chat?.id, taskType: pending.task.command, event: "task_corrected", title: pending.task.title });
        }
        setPendingFacade(uid, { kind: "awaiting_custom" });
        await ctx.answerCallbackQuery();
        return void ctx.reply("Хорошо. Напиши задачу своими словами или выбери другую:", { message_thread_id: thread, reply_markup: starterKeyboard() });
      }
      return void ctx.answerCallbackQuery();
    }
    if (!data.startsWith("goal:")) return;
    if (def.id !== "lead") return void ctx.answerCallbackQuery();
    const templateId = data.slice("goal:".length);
    const thread = ctx.callbackQuery.message?.message_thread_id;
    const uid = ctx.from?.id ?? 0;
    const access = canUse(ctx.chat?.id ?? 0, uid);
    if (!access.ok) { await ctx.answerCallbackQuery(); return void ctx.reply(access.reason, { message_thread_id: thread }); }
    if (templateId === "competitor") {
      if (ctx.chat?.type !== "private") {
        await ctx.answerCallbackQuery();
        return void ctx.reply("🔍 В группе пришли ссылку командой: /analyze https://example.com", { message_thread_id: thread });
      }
      setPendingFacade(uid, { kind: "awaiting_competitor" });
      await ctx.answerCallbackQuery();
      return void ctx.reply("🔍 Пришли ссылку на сайт одного конкурента — разберу, что у него работает и что стоит перенять.", { message_thread_id: thread });
    }
    if (templateId === "custom" || !GOAL_TEMPLATES[templateId]?.goal) {
      if (ctx.chat?.type !== "private") {
        await ctx.answerCallbackQuery();
        return void ctx.reply("✍️ В группе напиши задачу командой: /goal <что нужно получить и к какому сроку>", { message_thread_id: thread });
      }
      setPendingFacade(uid, { kind: "awaiting_custom" });
      await ctx.answerCallbackQuery();
      return void ctx.reply("✍️ Напиши задачу своими словами: что нужно получить и к какому сроку.", { message_thread_id: thread });
    }
    const acctRes = resolveBotAccount({ chatId: ctx.chat?.id ?? 0, chatType: ctx.chat?.type, user: userLike(ctx), bindGroup: true });
    if (!acctRes.ok) { await ctx.answerCallbackQuery(); return void ctx.reply(acctRes.reason, { message_thread_id: thread }); }
    const account = acctRes.account;
    const tctx = threadContext(ctx, account.id);
    const goalText = GOAL_TEMPLATES[templateId].goal;
    await ctx.answerCallbackQuery({ text: "Принял цель в работу" });
    if (!isProjectOwner(uid)) {
      const tokenGate = checkTokenBudgets(account.id);
      if (!tokenGate.ok) return void ctx.reply(tokenGate.reason!, { message_thread_id: thread });
    }
    const userGate = allowUser(uid);
    if (!userGate.ok) return void ctx.reply(`🛑 Дневной лимит исчерпан: ${userGate.limit} запросов на человека в сутки.`, { message_thread_id: thread });
    const budget = allowGlobalBudget();
    if (!budget.ok) return void ctx.reply(`🏦 Дневной бюджет агентства исчерпан (${budget.limit} исполнений).`, { message_thread_id: thread });
    ensureDraftClient(tctx, "Новый клиент", uid);
    console.log(`[run:${def.username}] /goal шаблон ${templateId} a${account.id}: "${goalText.slice(0, 60)}"`);
    const runId = newRunId();
    const result = await withLiveStatus(ctx, COMMAND_TITLES.goal, runId, thread, () => execute("goal", tctx, goalText, { runId }), resolveActiveClient(tctx)?.name);
    await deliverText(ctx, thread, result.text, uid, result.attachments, result.noPreview, result.fullText);
    await sendAttachments(ctx, result.attachments, thread, uid, result.manualChecks);
    if (!result.failed) {
      recordTaskEvent({
        runId: result.runId,
        accountId: account.id,
        userId: uid,
        chatId: ctx.chat?.id,
        threadId: tctx.threadId,
        taskType: "goal",
        event: "task_delivered",
        title: "Результат доставлен",
        meta: { template: templateId },
      });
      if (result.runId) {
        const how = getUserSettings(uid).show_how ? formatHowResult(listTaskEvents(result.runId)) : "";
        await ctx.reply(how || "Что делаем дальше?", { message_thread_id: thread, reply_markup: starterKeyboard() });
      }
    }
  });

  const menu = def.commands
    .filter((c) => COMMANDS[c])
    .map((c) => ({
      command: c,
      description: ({
        brief: "ТЗ копирайтеру за минуту",
        analyze: "Разбор конкурента по URL",
        cluster: "Кластеры ключей по интенту",
        smm: "Контент-план и посты под площадки",
        write: "Готовый текст по ТЗ (платный сотрудник)",
        goal: "Делегировать цель менеджеру",
        client: "Досье: быстрый черновик",
      })[c] ?? c,
    }));
  if (def.id === "lead") {
    menu.push({ command: "pult", description: "Пульт: досье и обучение" });
    menu.push({ command: "bind", description: "Привязать группу к аккаунту" });
  }
  menu.push({ command: "start", description: "Старт" });
  menu.push({ command: "help", description: "Команды" });
  menu.push({ command: "status", description: "Состояние моделей (владелец)" });
  const visibleMenu = def.id === "lead"
    ? [
        { command: "start", description: "Задачи: с чего начать" },
        { command: "goal", description: "Выбрать задачу" },
        { command: "control", description: "Управление: команда и выдача" },
        { command: "pult", description: "Пульт: досье и обучение" },
        { command: "bind", description: "Привязать группу к аккаунту" },
        { command: "help", description: "Помощь и расширенный режим" },
      ]
    : menu;
  void bot.api.setMyCommands(visibleMenu).catch(() => {});

  bot.catch((err: BotError) => {
    const msg = (err.error as Error | undefined)?.message ?? err.message;
    console.error(`[${def.id}]`, msg);
  });
  return bot;
}
