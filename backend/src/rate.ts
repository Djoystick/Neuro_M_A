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

function tokensSinceAccount(accountId: number, sinceMs: number): number {
  const row = getDb().prepare('SELECT COALESCE(SUM(total_tokens), 0) AS total FROM usage_log WHERE created_at >= ? AND cached = 0 AND account_id = ?').get(sinceMs, accountId) as { total: number };
  return Number(row?.total ?? 0);
}

function tokensSinceGlobal(sinceMs: number): number {
  const row = getDb().prepare('SELECT COALESCE(SUM(total_tokens), 0) AS total FROM usage_log WHERE created_at >= ? AND cached = 0').get(sinceMs) as { total: number };
  return Number(row?.total ?? 0);
}

function periodStarts(): { dayStart: number; monthStart: number } {
  const now = new Date();
  return { dayStart: Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()), monthStart: Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1) };
}

export function accountTokenUsage(accountId: number): { today: number; month: number; daily_limit: number; monthly_limit: number } {
  const limits = getSettings().limits;
  const { dayStart, monthStart } = periodStarts();
  return { today: tokensSinceAccount(accountId, dayStart), month: tokensSinceAccount(accountId, monthStart), daily_limit: limits.user_tokens_daily, monthly_limit: limits.user_tokens_monthly };
}

/** Предпроверка токен-бюджетов аккаунта до запуска команды: 0 в настройке — без ограничения. */
export function checkTokenBudgets(accountId: number): { ok: boolean; reason?: string } {
  const limits = getSettings().limits;
  const { dayStart, monthStart } = periodStarts();
  if (limits.user_tokens_daily > 0 && tokensSinceAccount(accountId, dayStart) >= limits.user_tokens_daily) return { ok: false, reason: `🛑 Дневной бюджет токенов аккаунта исчерпан: ${limits.user_tokens_daily.toLocaleString('ru-RU')} токенов. Завтра обновится; без таких ограничений — тариф «Команда».` };
  if (limits.user_tokens_monthly > 0 && tokensSinceAccount(accountId, monthStart) >= limits.user_tokens_monthly) return { ok: false, reason: `🛑 Месячный бюджет токенов аккаунта исчерпан: ${limits.user_tokens_monthly.toLocaleString('ru-RU')} токенов. Без таких ограничений — тариф «Команда».` };
  if (limits.global_tokens_daily > 0 && tokensSinceGlobal(dayStart) >= limits.global_tokens_daily) return { ok: false, reason: '🏦 Дневной бюджет токенов агентства исчерпан. Попробуйте завтра — подписчикам приоритетный бюджет.' };
  if (limits.global_tokens_monthly > 0 && tokensSinceGlobal(monthStart) >= limits.global_tokens_monthly) return { ok: false, reason: '🏦 Месячный бюджет токенов агентства исчерпан. Подписчикам — приоритетный бюджет.' };
  return { ok: true };
}
