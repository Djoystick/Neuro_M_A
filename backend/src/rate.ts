// Лимиты на SQLite (A3): переживают рестарт процесса. API сохранён 1:1.
import { getDb, todayStr } from './db.ts';

export function allow(key: string, limit: number): { ok: boolean; used: number } {
  const db = getDb();
  const day = todayStr();
  const row = db.prepare('SELECT used FROM limits WHERE day = ? AND key = ?').get(day, key) as { used: number } | undefined;
  const used = row?.used ?? 0;
  if (used >= limit) return { ok: false, used };
  db.prepare('INSERT INTO limits (day, key, used) VALUES (?, ?, 1) ON CONFLICT(day, key) DO UPDATE SET used = used + 1').run(day, key);
  return { ok: true, used: used + 1 };
}

/** Лимит команд на человека в сутки (по user_id, суммарно по всем ботам и чатам). */
export function allowUser(userId: number): { ok: boolean; used: number; limit: number } {
  const limit = Number(process.env.FREE_USER_DAILY ?? 15);
  const r = allow('user:' + String(userId), limit);
  return { ...r, limit };
}

/** Глобальный дневной бюджет исполнений на всю армию (защита токенов). */
export function allowGlobalBudget(): { ok: boolean; used: number; limit: number } {
  const limit = Number(process.env.GLOBAL_DAILY_LIMIT ?? 300);
  const r = allow('global', limit);
  return { ...r, limit };
}
