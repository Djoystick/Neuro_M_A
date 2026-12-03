// Изоляция контекста: тема (message_thread_id) = клиент. История в SQLite (A3), переживает рестарт.
import { getDb } from './db.ts';

const MAX_MSGS = 12;

export function addMsg(threadId: number, role: 'user' | 'bot', text: string): void {
  const db = getDb();
  db.prepare('INSERT INTO thread_history (thread_id, role, text, created_at) VALUES (?, ?, ?, ?)').run(threadId, role, text, Date.now());
  db.prepare('DELETE FROM thread_history WHERE thread_id = ? AND id NOT IN (SELECT id FROM thread_history WHERE thread_id = ? ORDER BY id DESC LIMIT ?)').run(threadId, threadId, MAX_MSGS);
}

export function getThread(threadId: number): { role: 'user' | 'bot'; text: string }[] {
  const rows = getDb().prepare('SELECT role, text FROM thread_history WHERE thread_id = ? ORDER BY id ASC LIMIT ?').all(threadId, MAX_MSGS) as Array<{ role: 'user' | 'bot'; text: string }>;
  return rows;
}
