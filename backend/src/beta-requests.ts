// Заявки на бету: /beta в боте → запись в SQLite → карточка в админ-боте с кнопками.
// Доступ открывается только по нажатию владельца: заявка сама ничего не выдаёт.
import { getDb } from "./db.ts";

export interface BetaRequest {
  id: number;
  user_id: number;
  username: string | null;
  first_name: string | null;
  note: string | null;
  status: string;
  created_at: number;
  decided_at: number | null;
}

export interface BetaApplicant {
  id: number;
  username?: string;
  firstName?: string;
  note?: string;
}

/** Заявка создаётся один раз: повторный /beta не плодит дубликаты, а обновляет пометку. */
export function createBetaRequest(a: BetaApplicant, now = Date.now()): { request: BetaRequest; duplicate: boolean } {
  const db = getDb();
  const existing = db
    .prepare("SELECT * FROM beta_requests WHERE user_id = ? AND status = 'pending' ORDER BY id DESC LIMIT 1")
    .get(a.id) as BetaRequest | undefined;
  if (existing) {
    if (a.note && a.note !== existing.note) {
      db.prepare("UPDATE beta_requests SET note = ?, username = ?, first_name = ? WHERE id = ?").run(
        a.note.slice(0, 300),
        a.username ?? existing.username,
        a.firstName ?? existing.first_name,
        existing.id,
      );
    }
    return { request: { ...existing, note: a.note?.slice(0, 300) ?? existing.note }, duplicate: true };
  }
  const info = db
    .prepare("INSERT INTO beta_requests (user_id, username, first_name, note, status, created_at) VALUES (?, ?, ?, ?, 'pending', ?)")
    .run(a.id, a.username ?? null, a.firstName ?? null, a.note?.slice(0, 300) ?? null, now) as { lastInsertRowid: number | bigint };
  const request = getBetaRequest(Number(info.lastInsertRowid));
  if (!request) throw new Error("заявка не сохранилась");
  return { request, duplicate: false };
}

export function getBetaRequest(id: number): BetaRequest | null {
  const row = getDb().prepare("SELECT * FROM beta_requests WHERE id = ?").get(id) as BetaRequest | undefined;
  return row ?? null;
}

export function markBetaRequest(id: number, status: "approved" | "rejected", now = Date.now()): BetaRequest | null {
  const db = getDb();
  db.prepare("UPDATE beta_requests SET status = ?, decided_at = ? WHERE id = ? AND status = 'pending'").run(status, now, id);
  return getBetaRequest(id);
}

export function listPendingBetaRequests(limit = 20): BetaRequest[] {
  return getDb()
    .prepare("SELECT * FROM beta_requests WHERE status = 'pending' ORDER BY created_at ASC LIMIT ?")
    .all(limit) as BetaRequest[];
}

export function formatBetaRequest(r: BetaRequest): string {
  const who = r.username ? `@${r.username}` : "без username";
  const name = r.first_name ? `${r.first_name} · ` : "";
  const note = r.note ? `\nНиша: ${r.note}` : "";
  return `🆕 Заявка на бету №${r.id}\n${name}${who} · id ${r.user_id}${note}`;
}

/** Карточка владельцу в админ-бот: кнопки «Открыть доступ» / «Отклонить». */
export async function notifyAdminAboutBeta(token: string, ownerId: number, r: BetaRequest): Promise<boolean> {
  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      chat_id: ownerId,
      text: formatBetaRequest(r),
      disable_web_page_preview: true,
      reply_markup: {
        inline_keyboard: [[
          { text: "✅ Открыть доступ", callback_data: `breq:ok:${r.id}` },
          { text: "✖️ Отклонить", callback_data: `breq:no:${r.id}` },
        ]],
      },
    }),
  });
  if (!res.ok) throw new Error(`telegram ${res.status}: ${(await res.text()).slice(0, 160)}`);
  return true;
}

/** Сообщение человеку — через того бота, с которым он говорит (обычно Тимлид). */
export async function sendUserMessage(token: string, chatId: number, text: string): Promise<boolean> {
  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
  });
  return res.ok;
}

/** Есть ли у человека заявка, которую ещё не рассмотрели. */
export function hasPendingRequest(userId: number): boolean {
  const row = getDb().prepare("SELECT id FROM beta_requests WHERE user_id = ? AND status = 'pending' LIMIT 1").get(userId);
  return !!row;
}

export interface BetaStats { pending: number; requests: number; approved: number }

/** Счётчики для утренней воронки: активные заявки, новые и одобренные за период. */
export function betaStats(days = 7, now = Date.now()): BetaStats {
  const since = now - days * 24 * 60 * 60 * 1000;
  const row = getDb()
    .prepare(
      `SELECT
         SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending,
         SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS requests,
         SUM(CASE WHEN status = 'approved' AND decided_at >= ? THEN 1 ELSE 0 END) AS approved
       FROM beta_requests`,
    )
    .get(since, since) as { pending: number | null; requests: number | null; approved: number | null } | undefined;
  return { pending: Number(row?.pending ?? 0), requests: Number(row?.requests ?? 0), approved: Number(row?.approved ?? 0) };
}

/** Текст экрана закрытой беты: один и тот же в /start, в кнопке и после заявки. */
export function betaWelcomeText(pending: boolean): string {
  const head =
    "👋 Neuro M_A — ИИ-штат для агентств и малого бизнеса.\n\n" +
    "Сотрудники разбирают сайт, собирают семантику, пишут бриф и статью, планируют контент и сравнивают с конкурентами. Результат — отчёт файлом, задача — здесь.";
  if (pending) {
    return `${head}\n\n📝 Заявка уже отправлена. Открою доступ вручную и напишу в этот чат.`;
  }
  return `${head}\n\n🔒 Сейчас закрытая бета: доступ открываю вручную.\nНажми «Подать заявку» — пришлю ответ сюда.\n\nМожно добавить нишу и город: /beta салон красоты, Алчевск`;
}

/** Напоминание админу о заявке, которая висит слишком долго. */
export function formatBetaReminder(r: BetaRequest, hoursLeft: number): string {
  const who = r.username ? `@${r.username}` : `id ${r.user_id}`;
  return `⏳ Заявка на бету №${r.id} ждёт ${hoursLeft} ч: ${who}${r.note ? ` — ${r.note}` : ""}. Открой админ-бота и нажми «Открыть доступ» или «Отклонить».`;
}
