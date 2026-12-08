// Лимиты на SQLite (A3): переживают рестарт процесса. API сохранён 1:1.
import { getDb, todayStr } from './db.ts';
import { getSettings, limitOrInfinity } from './settings.ts';
import { hasEntitlement, ownerId, planForAccount, PLAN_QUOTAS } from './access.ts';

// Пул 2 млрд токенов/мес: 1,5 млрд — всем пользователям, 500 млн — резерв разработки и админа (владелец).
// Приоритет подписчикам: 20% глобального пула зарезервировано за ними — бесплатные блокируются на 80%.
export const OWNER_MONTHLY_TOKENS = 500_000_000;
export const SUBSCRIBER_GLOBAL_RESERVE = 0.2;

export function allow(key: string, limit: number): { ok: boolean; used: number } {
  const db = getDb();
  const day = todayStr();
  const row = db.prepare('SELECT used FROM limits WHERE day = ? AND key = ?').get(day, key) as { used: number } | undefined;
  const used = row?.used ?? 0;
  if (used >= limit) return { ok: false, used };
  db.prepare('INSERT INTO limits (day, key, used) VALUES (?, ?, 1) ON CONFLICT(day, key) DO UPDATE SET used = used + 1').run(day, key);
  return { ok: true, used: used + 1 };
}

/** Лимит команд на человека в сутки (по user_id, суммарно по всем ботам и чатам). Подписчикам — без дневного лимита команд. */
export function allowUser(userId: number, accountId?: number): { ok: boolean; used: number; limit: number } {
  if (accountId !== undefined && hasEntitlement(accountId, userId)) return { ok: true, used: 0, limit: 0 };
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
  // Глобальный пул пользователей — без владельца: его расход идёт из резерва 500 млн, а не из 1,5 млрд.
  const row = getDb().prepare('SELECT COALESCE(SUM(total_tokens), 0) AS total FROM usage_log WHERE created_at >= ? AND cached = 0 AND (user_id IS NULL OR user_id != ?)').get(sinceMs, ownerId()) as { total: number };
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

/** Предпроверка токен-бюджетов аккаунта до запуска команды: 0 в настройке — без ограничения.
 * Владелец — из резерва 500 млн/мес, не из пользовательского пула 1,5 млрд.
 * Подписчики — приоритет: бесплатные блокируются на 80% глобального лимита, подписчики — на 100%. */
export function quotaStatus(accountId: number, userId?: number): { plan: string; used_month: number; quota: number; pct: number; warn: boolean; hard_stop: boolean } {
  const { monthStart } = periodStarts();
  const plan = userId !== undefined ? planForAccount(accountId, userId) : 'free';
  const quota = PLAN_QUOTAS[plan as keyof typeof PLAN_QUOTAS] ?? PLAN_QUOTAS.free;
  const used = tokensSinceAccount(accountId, monthStart);
  const pct = quota > 0 ? used / quota : 0;
  const isSubscriber = plan !== 'free';
  return { plan, used_month: used, quota, pct, warn: pct >= 1, hard_stop: isSubscriber ? pct >= 1.5 : pct >= 1 };
}

export function checkTokenBudgets(accountId: number, userId?: number): { ok: boolean; reason?: string } {
  const limits = getSettings().limits;
  const { dayStart, monthStart } = periodStarts();
  if (userId !== undefined && userId === ownerId()) {
    if (tokensSinceAccount(accountId, monthStart) >= OWNER_MONTHLY_TOKENS) return { ok: false, reason: `🛑 Месячный резерв разработки и админа исчерпан: ${OWNER_MONTHLY_TOKENS.toLocaleString('ru-RU')} токенов.` };
    return { ok: true };
  }
  const planNow = userId !== undefined ? planForAccount(accountId, userId) : 'free';
  if (planNow === 'free' && limits.user_tokens_daily > 0 && tokensSinceAccount(accountId, dayStart) >= limits.user_tokens_daily) return { ok: false, reason: `🛑 Дневной бюджет токенов аккаунта исчерпан: ${limits.user_tokens_daily.toLocaleString('ru-RU')} токенов. Завтра обновится; без таких ограничений — тариф «Команда».` };
  const quota = quotaStatus(accountId, userId);
  if (quota.hard_stop) return { ok: false, reason: quota.plan === 'free' ? `🛑 Месячный бюджет токенов аккаунта исчерпан: ${quota.quota.toLocaleString('ru-RU')} токенов. Без таких ограничений — тариф «Команда».` : `🛑 Месячная квота тарифа исчерпана: ${quota.used_month.toLocaleString('ru-RU')} из ${quota.quota.toLocaleString('ru-RU')} токенов (150%). Пополнить можно в следующем месяце или апгрейдом до «Команды».` };
  const isSubscriber = userId !== undefined && hasEntitlement(accountId, userId);
  const freeFactor = 1 - SUBSCRIBER_GLOBAL_RESERVE;
  if (limits.global_tokens_daily > 0 && tokensSinceGlobal(dayStart) >= Math.floor(limits.global_tokens_daily * (isSubscriber ? 1 : freeFactor))) return { ok: false, reason: isSubscriber ? '🏦 Дневной бюджет токенов агентства исчерпан. Попробуйте завтра.' : '🏦 Дневной бюджет токенов агентства исчерпан. Попробуйте завтра — у подписчиков приоритетный доступ.' };
  if (limits.global_tokens_monthly > 0 && tokensSinceGlobal(monthStart) >= Math.floor(limits.global_tokens_monthly * (isSubscriber ? 1 : freeFactor))) return { ok: false, reason: isSubscriber ? '🏦 Месячный бюджет токенов агентства исчерпан. Попробуйте в следующем месяце.' : '🏦 Месячный бюджет токенов агентства исчерпан. У подписчиков — приоритетный доступ, оформите тариф «Команда».' };
  return { ok: true };
}
