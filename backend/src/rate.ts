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

function tokensSince(userId: number | null, sinceMs: number): number {
  const db = getDb();
  const row = userId === null
    ? db.prepare('SELECT COALESCE(SUM(total_tokens), 0) AS total FROM usage_log WHERE created_at >= ? AND cached = 0').get(sinceMs) as { total: number }
    : db.prepare('SELECT COALESCE(SUM(total_tokens), 0) AS total FROM usage_log WHERE created_at >= ? AND cached = 0 AND user_id = ?').get(sinceMs, userId) as { total: number };
  return Number(row?.total ?? 0);
}

/** Предпроверка токен-бюджетов до запуска команды: 0 в настройке — без ограничения. */
export function checkTokenBudgets(userId: number): { ok: boolean; reason?: string } {
  const limits = getSettings().limits;
  const now = new Date();
  const dayStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const monthStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  if (limits.user_tokens_daily > 0 && tokensSince(userId, dayStart) >= limits.user_tokens_daily) return { ok: false, reason: `🛑 Дневной бюджет токенов исчерпан: ${limits.user_tokens_daily.toLocaleString('ru-RU')} токенов на человека. Завтра обновится; без таких ограничений — тариф «Команда».` };
  if (limits.user_tokens_monthly > 0 && tokensSince(userId, monthStart) >= limits.user_tokens_monthly) return { ok: false, reason: `🛑 Месячный бюджет токенов исчерпан: ${limits.user_tokens_monthly.toLocaleString('ru-RU')} токенов на человека. Без таких ограничений — тариф «Команда».` };
  if (limits.global_tokens_daily > 0 && tokensSince(null, dayStart) >= limits.global_tokens_daily) return { ok: false, reason: '🏦 Дневной бюджет токенов агентства исчерпан. Попробуйте завтра — подписчикам приоритетный бюджет.' };
  if (limits.global_tokens_monthly > 0 && tokensSince(null, monthStart) >= limits.global_tokens_monthly) return { ok: false, reason: '🏦 Месячный бюджет токенов агентства исчерпан. Подписчикам — приоритетный бюджет.' };
  return { ok: true };
}
