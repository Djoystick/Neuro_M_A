// Скрытый админ-бот @AdmnSet_Bot: отдельный BotFather-бот, только для владельца.
// Не в группе, без публичного меню команд. Вход — кнопкой Mini App: Telegram подписывает
// initData токеном этого бота, сервер проверяет подпись и Telegram ID владельца. Код не нужен.
// Чужой — молча игнорируется, без ответа и без подсказок.
import { Bot, InlineKeyboard, type Context } from "grammy";
import { isProjectOwner } from "./miniapp.ts";
import { getBetaRequest, markBetaRequest, sendUserMessage } from "./beta-requests.ts";
import { grantBetaUser } from "./access.ts";
import { recordTaskEvent } from "./task-events.ts";

export const ADMIN_APP_URL = "https://vercel-frontend-three-sandy.vercel.app/admin";
const OWNER_ID = Number(process.env.OWNER_TG_ID ?? 6208918931);

async function setOwnerMenu(api: Bot["api"], chatId: number): Promise<void> {
  try {
    await api.setChatMenuButton({ chat_id: chatId, menu_button: { type: "web_app", text: "Управление", web_app: { url: ADMIN_APP_URL } } });
  } catch (e) {
    console.error(`[admin-bot] кнопка меню не установилась: ${(e as Error).message}`);
  }
}

async function sendAdminButton(ctx: Context): Promise<void> {
  if (ctx.chat?.type !== "private") return;
  const uid = ctx.from?.id ?? 0;
  if (!isProjectOwner(uid)) return;
  await setOwnerMenu(ctx.api, ctx.chat.id);
  try {
    await ctx.reply("Управление — кнопка ниже открывает админку. Вход только по твоему Telegram ID, код не нужен.", { reply_markup: new InlineKeyboard().webApp("Открыть админку", ADMIN_APP_URL) });
  } catch (e) {
    console.error(`[admin-bot] webApp-кнопка не прошла: ${(e as Error).message}`);
    await ctx.reply(`Открой админку кнопкой «Управление» слева от поля ввода или по ссылке: ${ADMIN_APP_URL}`);
  }
}

const reqLabel = (r: { id: number; username: string | null; user_id: number }) => `${r.username ? "@" + r.username : r.user_id} (заявка ${r.id})`;

export function createAdminBot(token: string): Bot {
  const bot = new Bot(token);
  bot.command("start", (ctx) => sendAdminButton(ctx));
  bot.command("admin", (ctx) => sendAdminButton(ctx));

  // Заявки на бету: решает только владелец. Открытие доступа пишет в config/access.json
  // и в сохранённые настройки, затем отвечает человеку через Тимлида.
  bot.on("callback_query:data", async (ctx) => {
    const data = ctx.callbackQuery.data ?? "";
    if (!data.startsWith("breq:")) return void ctx.answerCallbackQuery();
    const uid = ctx.from?.id ?? 0;
    if (!isProjectOwner(uid)) return void ctx.answerCallbackQuery();
    const [, action, raw] = data.split(":");
    const id = Number(raw);
    const req = getBetaRequest(id);
    if (!req) return void ctx.answerCallbackQuery({ text: "Заявка не найдена" });
    if (req.status !== "pending") return void ctx.answerCallbackQuery({ text: `Уже обработана: ${req.status}` });
    if (action === "ok") {
      grantBetaUser(req.user_id);
      markBetaRequest(id, "approved");
      recordTaskEvent({ userId: req.user_id, chatId: req.user_id, taskType: "beta", event: "beta_approved", title: "Доступ к бете открыт" });
      const leadToken = process.env.LEAD_BOT_TOKEN;
      if (leadToken) {
        await sendUserMessage(leadToken, req.user_id, "✅ Доступ к бете открыт. Пришли ссылку на сайт клиента или «Название, Город» — соберу досье и покажу, что умеем.").catch((e: Error) => console.error(`[beta] ответ человеку: ${e.message}`));
      }
      await ctx.editMessageText(`✅ Доступ открыт: ${reqLabel(req)}`).catch(() => {});
      return void ctx.answerCallbackQuery({ text: "Доступ открыт" });
    }
    if (action === "no") {
      markBetaRequest(id, "rejected");
      await ctx.editMessageText(`✖️ Отклонена: ${reqLabel(req)}`).catch(() => {});
      return void ctx.answerCallbackQuery({ text: "Отклонена" });
    }
    return void ctx.answerCallbackQuery();
  });

  void setOwnerMenu(bot.api, OWNER_ID);
  return bot;
}
