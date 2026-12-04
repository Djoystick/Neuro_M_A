// Лимиты на SQLite (A3): переживают рестарт процесса. API сохранён 1:1.
import { getDb, todayStr } from './db.ts';
import { getSettings, limitOrInfinity } from './settings.ts';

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
  const setting = getSettings().limits.free_user_daily;
  const limit = setting <= 0 ? Number.MAX_SAFE_INTEGER : setting;
  const r = allow('user:' + String(userId), limit);
  return { ...r, limit: setting <= 0 ? 0 : limit };
}

/** Глобальный дневной бюджет исполнений на всю армию (защита токенов). */
export function allowGlobalBudget(): { ok: boolean; used: number; limit: number } {
  const setting = getSettings().limits.global_daily_limit;
  const limit = limitOrInfinity(setting);
  const r = allow('global', limit);
  return { ...r, limit: setting <= 0 ? 0 : limit };
}
