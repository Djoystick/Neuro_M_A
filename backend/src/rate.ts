// Лимиты: дневной на пользователя, дневной бюджет на всю армию, плюс старый per-thread.
// В проде заменим на SQLite (A3) — интерфейс функций останется тем же.
const counts = new Map<string, number>();

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

export function allow(key: string, limit: number): { ok: boolean; used: number } {
  const k = `${today()}:${key}`;
  const used = counts.get(k) ?? 0;
  if (used >= limit) return { ok: false, used };
  counts.set(k, used + 1);
  return { ok: true, used: used + 1 };
}

/** Лимит команд на человека в сутки (по user_id, суммарно по всем ботам и чатам). */
export function allowUser(userId: number): { ok: boolean; used: number; limit: number } {
  const limit = Number(process.env.FREE_USER_DAILY ?? 15);
  const r = allow(`user:${userId}`, limit);
  return { ...r, limit };
}

/** Глобальный дневной бюджет исполнений на всю армию (защита токенов). */
export function allowGlobalBudget(): { ok: boolean; used: number; limit: number } {
  const limit = Number(process.env.GLOBAL_DAILY_LIMIT ?? 300);
  const r = allow("global", limit);
  return { ...r, limit };
}
