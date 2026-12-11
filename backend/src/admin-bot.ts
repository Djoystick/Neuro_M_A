// Скрытый админ-бот @AdmnSet_Bot: отдельный BotFather-бот, только для владельца.
// Не в группе, без публичного меню команд. Вход — кнопкой Mini App: Telegram подписывает
// initData токеном этого бота, сервер проверяет подпись и Telegram ID владельца. Код не нужен.
// Чужой — молча игнорируется, без ответа и без подсказок.
import { Bot, InlineKeyboard, type Context } from "grammy";
import { isProjectOwner } from "./miniapp.ts";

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

export function createAdminBot(token: string): Bot {
  const bot = new Bot(token);
  bot.command("start", (ctx) => sendAdminButton(ctx));
  bot.command("admin", (ctx) => sendAdminButton(ctx));
  void setOwnerMenu(bot.api, OWNER_ID);
  return bot;
}
