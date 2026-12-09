// Фабрика ботов: один токен = один сотрудник с длинным поллингом.
// Ответы строго в ту же тему (message_thread_id); на чужие сообщения бот молчит.
// Команды парсятся вручную (без привязки к entities/CommandPlugin grammY):
// работают /cmd, /cmd@BotName и /cmd@BotName аргументы — в любой теме.
// Боты — только инструменты маркетинга. Обучение, досье и настройки живут в пульте (TMA).
import { Bot, BotError, InlineKeyboard, InputFile, type Context } from "grammy";
import type { BotDef } from "./types.ts";
import { COMMANDS, execute, type CommandResult } from "./router.ts";
import { addMsg, type ThreadContext } from "./context.ts";
import { slotsOverview } from "./llm.ts";
import { mdToTelegramHtml } from "./format.ts";
import { richFromResult, type RichBlocks } from "./rich.ts";
import { canUse } from "./access.ts";
import { activateShopPayment, revokeShopPayment, validateShopPayment } from "./payments.ts";
import { allowUser, allowGlobalBudget, checkTokenBudgets } from "./rate.ts";
import { isProjectOwner, issueLoginCode } from "./miniapp.ts";
import { resolveBotAccount, type TgUserLike } from "./accounts.ts";
import { ensureDraftClient, getClientByKey, upsertClient } from "./clients.ts";
import { buildDraft, clearDraft, formatDraft, getDraft, parseOnboardingInput, setDraft } from "./onboarding.ts";
import { versionLine } from "./version.ts";

const MAX_TG_MESSAGE = 3500;
const LEAD_USERNAME = "NeuroMarketLeadBot";

function splitText(text: string): string[] {
  if (text.length <= MAX_TG_MESSAGE) return [text];
  const parts: string[] = [];
  let rest = text;
  while (rest.length > MAX_TG_MESSAGE) {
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
  for (const chunk of splitText(raw)) {
    const text = mdToTelegramHtml(chunk);
    try {
      await ctx.reply(text, { message_thread_id: thread, parse_mode: "HTML" });
    } catch (e) {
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

    // DM-онбординг (0.11.0): личка Тимлида, не команда — ссылка/название+город -> черновик досье.
    if (ctx.chat.type === "private" && def.id === "lead" && !text.startsWith("/")) {
      const access = canUse(ctx.chat.id, uid);
      if (!access.ok) return void ctx.reply(access.reason);
      const input = parseOnboardingInput(text);
      if (!input) {
        return void ctx.reply("Пришли ссылку на сайт компании или «Название, Город» — например:\nhttps://www.viantur.com/\nили: Виантур, Алчевск\n\nЯ сам соберу досье: название, услуги, контакты, площадки.");
      }
      try {
        await ctx.reply("🔍 Собираю досье: сайт + поиск…");
        const draft = await buildDraft(input);
        setDraft(uid, draft);
        await ctx.reply(formatDraft(draft), {
          reply_markup: new InlineKeyboard().text("✅ Верно — создать клиента", "onb:ok").row().text("🔄 Заново", "onb:redo"),
        });
      } catch (e) {
        await ctx.reply(`⚠️ Не собрал досье: ${(e as Error).message}\nПришли ссылку на сайт или «Название, Город» ещё раз.`);
      }
      return;
    }

    const parsed = parseCommand(text);
    if (!parsed) return; // не команда — молчим: опросов и обучения в чате нет
    const { cmd, arg, mention } = parsed;
    const isPrivate = ctx.chat.type === "private";

    const SERVICE = ["start", "help", "status", "pult", "bind"];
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

    const access = canUse(ctx.chat.id, uid);
    if (!access.ok) return void replyInThread(ctx, access.reason);

    // Аккаунт: в группе — аккаунт привязанной группы (первый запуск привязывает),
    // в личке — личный аккаунт по Telegram ID. Создаётся сам при первом обращении.
    const shouldBind = ["start", "pult", "bind", "client", "goal", "brief", "analyze", "cluster"].includes(cmd);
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

    if (cmd === "goal" && !arg && def.id === "lead") {
      try {
        await ctx.reply("🎯 Что нужно сделать? Выбери шаблон или напиши свою: /goal <цель>", { message_thread_id: ctx.message?.message_thread_id, reply_markup: goalTemplatesKeyboard() });
      } catch (e) {
        console.error(`[goal-templates] ${(e as Error).message}`);
        return void replyInThread(ctx, "Формат: /goal <цель>\nПример: /goal увеличить звонки с сайта в 2 раза за 2 месяца");
      }
      return;
    }

    if (cmd === "start") {
      if (isPrivate && def.id === "lead") {
        ensureDraftClient(tctx, "Мой первый клиент", uid);
        if (arg === "pult") return void sendPult(ctx, true);
        const { url: link } = issueLoginCode({ id: uid, first_name: ctx.from?.first_name, username: ctx.from?.username });
        const kb = new InlineKeyboard()
          .webApp("🖥 Открыть пульт", link)
          .row()
          .text(GOAL_TEMPLATES.calls.label, "goal:calls")
          .text(GOAL_TEMPLATES.newpage.label, "goal:newpage")
          .row()
          .text(GOAL_TEMPLATES.competitor.label, "goal:competitor")
          .text(GOAL_TEMPLATES.custom.label, "goal:custom");
        try {
          await ctx.reply("👔 Я Тимлид Нейро-штата.\n\nРабота — здесь командами: /goal, /brief, /analyze, /cluster.\nДосье, обучение и клиенты — в пульте. Черновик первого клиента уже создан, заполни его в пульте.", { reply_markup: kb });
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
      return void replyInThread(ctx, `Я ${def.username}.\n\n${mine}\n\nОбучение, досье и настройки — в пульте. В личке Тимлида: /pult`);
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
    if (COMMANDS[cmd].progress) await replyInThread(ctx, COMMANDS[cmd].progress!);
    const result = await execute(cmd, tctx, arg);
    addMsg(tctx, "bot", result.text.slice(0, 500));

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

  bot.on("callback_query:data", async (ctx) => {
    const data = ctx.callbackQuery.data ?? "";
    if (data.startsWith("onb:")) {
      if (def.id !== "lead") return void ctx.answerCallbackQuery();
      const uid = ctx.from?.id ?? 0;
      if (data === "onb:redo") {
        clearDraft(uid);
        await ctx.answerCallbackQuery();
        return void ctx.reply("Ок, пришли ссылку на сайт или «Название, Город» ещё раз.");
      }
      if (data === "onb:ok") {
        const draft = getDraft(uid);
        if (!draft) { await ctx.answerCallbackQuery(); return void ctx.reply("Черновик не найден — пришли ссылку на сайт или «Название, Город» ещё раз."); }
        const acctRes = resolveBotAccount({ chatId: ctx.chat?.id ?? 0, chatType: ctx.chat?.type, user: userLike(ctx), bindGroup: false });
        if (!acctRes.ok) { await ctx.answerCallbackQuery(); return void ctx.reply(acctRes.reason); }
        const tctx = threadContext(ctx, acctRes.account.id);
        const c = upsertClient(tctx, { name: draft.dossier.name, business: draft.dossier.business, region: draft.dossier.region, site: draft.dossier.site, contacts: draft.dossier.contacts, smm_platforms: draft.dossier.smm_platforms, smm_topics: draft.dossier.smm_topics, tone: draft.dossier.tone, notes: draft.dossier.notes }, uid);
        clearDraft(uid);
        await ctx.answerCallbackQuery({ text: "Клиент создан" });
        return void ctx.reply(`✅ Клиент «${c.name}» создан, досье готово.\n\n🎯 Что делаем первым?`, { reply_markup: goalTemplatesKeyboard() });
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
      await ctx.answerCallbackQuery();
      return void ctx.reply("🔍 Пришли ссылку одной командой:\n/goal разобрать конкурента https://example.com — анализ сайта встанет первым шагом плана.", { message_thread_id: thread });
    }
    if (templateId === "custom" || !GOAL_TEMPLATES[templateId]?.goal) {
      await ctx.answerCallbackQuery();
      return void ctx.reply("✍️ Напиши цель одной командой:\n/goal <что нужно получить, в какой срок>\nПример: /goal увеличить записи на шиномонтаж в 2 раза за месяц", { message_thread_id: thread });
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
    await ctx.reply(COMMANDS.goal.progress!, { message_thread_id: thread });
    console.log(`[run:${def.username}] /goal шаблон ${templateId} a${account.id}: "${goalText.slice(0, 60)}"`);
    const result = await execute("goal", tctx, goalText);
    for (const chunk of splitText(result.text)) {
      const html = mdToTelegramHtml(chunk);
      try { await ctx.reply(html, { message_thread_id: thread, parse_mode: "HTML" }); } catch { await ctx.reply(chunk.slice(0, MAX_TG_MESSAGE), { message_thread_id: thread }); }
    }
    if (result.attachments?.length && ctx.chat) {
      for (const a of result.attachments) {
        try { await ctx.api.sendDocument(ctx.chat.id, new InputFile(Buffer.from(a.html, "utf8"), a.filename), { caption: "📊 Полный визуальный отчёт — открой в браузере", message_thread_id: thread }); } catch (e) { console.error(`[attach] ${(e as Error).message}`); }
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
  void bot.api.setMyCommands(menu).catch(() => {});

  bot.catch((err: BotError) => {
    const msg = (err.error as Error | undefined)?.message ?? err.message;
    console.error(`[${def.id}]`, msg);
  });
  return bot;
}
