// Скрытый админ-бот: отдельный BotFather-бот, только для владельца.
// Не в группе, без меню команд, без упоминаний в пульте и справке.
// Чужой — молча игнорируется, без ответа и без подсказок.
import { Bot, InlineKeyboard, type Context } from "grammy";
import { isProjectOwner, issueLoginCode } from "./miniapp.ts";

async function sendAdminLogin(ctx: Context): Promise<void> {
  if (ctx.chat?.type !== "private") return;
  const uid = ctx.from?.id ?? 0;
  if (!isProjectOwner(uid)) return;
  const { code, url: link } = issueLoginCode({ id: uid, first_name: ctx.from?.first_name, username: ctx.from?.username }, "/admin");
  const text = `Вход в админку\n\nКод: ${code}\nВведи его на странице управления — или нажми кнопку ниже.\nКод действует 10 минут и срабатывает один раз.`;
  try {
    await ctx.reply(text, { reply_markup: new InlineKeyboard().webApp("Открыть админку", link) });
  } catch (e) {
    console.error(`[admin-bot] webApp-кнопка не прошла: ${(e as Error).message}`);
    await ctx.reply(`${text}\n\nСсылка: ${link}`);
  }
}

export function createAdminBot(token: string): Bot {
  const bot = new Bot(token);
  bot.command("start", (ctx) => sendAdminLogin(ctx));
  bot.command("admin", (ctx) => sendAdminLogin(ctx));
  return bot;
}
