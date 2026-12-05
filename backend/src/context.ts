// Изоляция контекста: аккаунт + чат + тема = клиент. История в SQLite, переживает рестарт.
import { getDb } from './db.ts';
import type { ClientKey } from './clients.ts';

export interface ThreadContext extends ClientKey {
  userId?: number;
}

const MAX_MSGS = 12;

export function addMsg(ctx: ThreadContext, role: 'user' | 'bot', text: string): void {
  const db = getDb();
  db.prepare('INSERT INTO thread_history (account_id, chat_id, thread_id, user_id, role, text, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(ctx.accountId, ctx.chatId, ctx.threadId, ctx.userId ?? null, role, text, Date.now());
  db.prepare('DELETE FROM thread_history WHERE account_id = ? AND chat_id = ? AND thread_id = ? AND id NOT IN (SELECT id FROM thread_history WHERE account_id = ? AND chat_id = ? AND thread_id = ? ORDER BY id DESC LIMIT ?)').run(ctx.accountId, ctx.chatId, ctx.threadId, ctx.accountId, ctx.chatId, ctx.threadId, MAX_MSGS);
}

export function getThread(ctx: ThreadContext): { role: 'user' | 'bot'; text: string }[] {
  const rows = getDb().prepare('SELECT role, text FROM thread_history WHERE account_id = ? AND chat_id = ? AND thread_id = ? ORDER BY id ASC LIMIT ?').all(ctx.accountId, ctx.chatId, ctx.threadId, MAX_MSGS) as Array<{ role: 'user' | 'bot'; text: string }>;
  return rows;
}
