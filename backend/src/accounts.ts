// Аккаунты по Telegram ID: первый вход в пульт или первая команда создают аккаунт.
// Группа привязывается к одному аккаунту; участники группы работают в этом аккаунте.
import { getDb } from "./db.ts";

export interface TgUserLike {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
}

export type AccountRole = "owner" | "member" | "viewer";

export interface Account {
  id: number;
  owner_tg_id: number;
  name: string;
  username?: string | null;
  plan: string;
  created_at: number;
  updated_at: number;
}

export interface AccountMembership {
  account: Account;
  role: AccountRole;
  status: string;
}

export interface AccountMemberRow {
  tg_user_id: number;
  role: AccountRole;
  status: string;
  first_name?: string | null;
  username?: string | null;
  created_at: number;
  updated_at: number;
}

function rowToAccount(r: any): Account {
  return { id: Number(r.id), owner_tg_id: Number(r.owner_tg_id), name: String(r.name ?? ""), username: r.username ?? null, plan: String(r.plan ?? "free"), created_at: Number(r.created_at), updated_at: Number(r.updated_at) };
}

export function getAccount(id: number): Account | undefined {
  const row = getDb().prepare("SELECT * FROM accounts WHERE id = ?").get(id) as any;
  return row ? rowToAccount(row) : undefined;
}

export function getOwnedAccount(userId: number): Account | undefined {
  const row = getDb().prepare("SELECT * FROM accounts WHERE owner_tg_id = ?").get(userId) as any;
  return row ? rowToAccount(row) : undefined;
}

export function listMemberships(userId: number, activeOnly = true): AccountMembership[] {
  const rows = getDb().prepare(`SELECT a.*, m.role AS m_role, m.status AS m_status FROM account_members m JOIN accounts a ON a.id = m.account_id WHERE m.tg_user_id = ? ${activeOnly ? "AND m.status = 'active'" : ""} ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'member' THEN 1 ELSE 2 END, a.id`).all(userId) as any[];
  return rows.map((r) => ({ account: rowToAccount(r), role: r.m_role as AccountRole, status: String(r.m_status) }));
}

export function getActiveAccountId(userId: number): number | undefined {
  const row = getDb().prepare("SELECT account_id FROM user_active_account WHERE user_id = ?").get(userId) as { account_id: number } | undefined;
  return row ? Number(row.account_id) : undefined;
}

export function setActiveAccount(userId: number, accountId: number): boolean {
  const m = getDb().prepare("SELECT status FROM account_members WHERE account_id = ? AND tg_user_id = ?").get(accountId, userId) as { status: string } | undefined;
  if (!m || m.status !== "active") return false;
  getDb().prepare("INSERT INTO user_active_account (user_id, account_id, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET account_id = excluded.account_id, updated_at = excluded.updated_at").run(userId, accountId, Date.now());
  return true;
}

export function ensureMembership(accountId: number, user: TgUserLike, role: AccountRole = "member"): { role: AccountRole; status: string; created: boolean } {
  const db = getDb();
  const now = Date.now();
  const existing = db.prepare("SELECT role, status FROM account_members WHERE account_id = ? AND tg_user_id = ?").get(accountId, user.id) as { role: AccountRole; status: string } | undefined;
  if (existing) {
    db.prepare("UPDATE account_members SET first_name = COALESCE(?, first_name), username = COALESCE(?, username), updated_at = ? WHERE account_id = ? AND tg_user_id = ?").run(user.first_name ?? null, user.username ?? null, now, accountId, user.id);
    return { role: existing.role, status: existing.status, created: false };
  }
  db.prepare("INSERT INTO account_members (account_id, tg_user_id, role, status, first_name, username, created_at, updated_at) VALUES (?, ?, ?, 'active', ?, ?, ?, ?)").run(accountId, user.id, role, user.first_name ?? null, user.username ?? null, now, now);
  return { role, status: "active", created: true };
}

export function ensureOwnedAccount(user: TgUserLike): Account {
  const db = getDb();
  const now = Date.now();
  const existing = getOwnedAccount(user.id);
  if (existing) {
    db.prepare("UPDATE accounts SET username = COALESCE(?, username), updated_at = ? WHERE id = ?").run(user.username ?? null, now, existing.id);
    ensureMembership(existing.id, user, "owner");
    return getAccount(existing.id)!;
  }
  const name = user.first_name ? `${user.first_name} — агентство` : `Аккаунт ${user.id}`;
  const info = db.prepare("INSERT INTO accounts (owner_tg_id, name, username, plan, created_at, updated_at) VALUES (?, ?, ?, 'free', ?, ?)").run(user.id, name, user.username ?? null, now, now) as any;
  const account = getAccount(Number(info.lastInsertRowid))!;
  ensureMembership(account.id, user, "owner");
  if (!getActiveAccountId(user.id)) setActiveAccount(user.id, account.id);
  return account;
}

export function resolveActiveAccount(user: TgUserLike): { account: Account; role: AccountRole; memberships: AccountMembership[] } {
  let memberships = listMemberships(user.id);
  if (memberships.length === 0) {
    const account = ensureOwnedAccount(user);
    memberships = listMemberships(user.id);
    const chosen = memberships.find((m) => m.account.id === account.id) ?? memberships[0];
    return { account: chosen.account, role: chosen.role, memberships };
  }
  const activeId = getActiveAccountId(user.id);
  const chosen = memberships.find((m) => m.account.id === activeId) ?? memberships.find((m) => m.role === "owner") ?? memberships[0];
  return { account: chosen.account, role: chosen.role, memberships };
}

export function getGroupBinding(chatId: number): { chat_id: number; account_id: number; bound_by_tg_id?: number | null; bound_at: number } | undefined {
  const row = getDb().prepare("SELECT * FROM group_bindings WHERE chat_id = ?").get(chatId) as any;
  return row ? { chat_id: Number(row.chat_id), account_id: Number(row.account_id), bound_by_tg_id: row.bound_by_tg_id ?? null, bound_at: Number(row.bound_at) } : undefined;
}

export function bindGroup(chatId: number, accountId: number, byUserId: number): { ok: true; created: boolean; account: Account } | { ok: false; reason: string; account?: Account } {
  const existing = getGroupBinding(chatId);
  if (existing) {
    if (existing.account_id !== accountId) return { ok: false, reason: "Эта группа уже привязана к другому аккаунту. Отвязку или перенос может сделать владелец того аккаунта.", account: getAccount(existing.account_id) };
    return { ok: true, created: false, account: getAccount(accountId)! };
  }
  getDb().prepare("INSERT INTO group_bindings (chat_id, account_id, bound_by_tg_id, bound_at) VALUES (?, ?, ?, ?)").run(chatId, accountId, byUserId, Date.now());
  return { ok: true, created: true, account: getAccount(accountId)! };
}

export function resolveBotAccount(input: { chatId: number; chatType?: string; user: TgUserLike; bindGroup: boolean }): { ok: true; account: Account; role: AccountRole; boundGroup?: boolean } | { ok: false; reason: string } {
  const isGroup = input.chatId < 0 || input.chatType === "group" || input.chatType === "supergroup";
  if (!isGroup) {
    const r = resolveActiveAccount(input.user);
    return { ok: true, account: r.account, role: r.role };
  }
  const binding = getGroupBinding(input.chatId);
  if (binding) {
    const m = ensureMembership(binding.account_id, input.user, "member");
    if (m.status !== "active") return { ok: false, reason: "Доступ к этому аккаунту отключён владельцем. Напиши владельцу агентства." };
    return { ok: true, account: getAccount(binding.account_id)!, role: m.role };
  }
  if (!input.bindGroup) {
    const r = resolveActiveAccount(input.user);
    return { ok: true, account: r.account, role: r.role };
  }
  const account = ensureOwnedAccount(input.user);
  const bound = bindGroup(input.chatId, account.id, input.user.id);
  if (!bound.ok) return { ok: false, reason: bound.reason };
  ensureMembership(account.id, input.user, "owner");
  setActiveAccount(input.user.id, account.id);
  return { ok: true, account, role: "owner", boundGroup: bound.created };
}

export function listMembers(accountId: number): AccountMemberRow[] {
  const rows = getDb().prepare("SELECT tg_user_id, role, status, first_name, username, created_at, updated_at FROM account_members WHERE account_id = ? ORDER BY CASE role WHEN 'owner' THEN 0 WHEN 'member' THEN 1 ELSE 2 END, tg_user_id").all(accountId) as any[];
  return rows.map((r) => ({ tg_user_id: Number(r.tg_user_id), role: r.role as AccountRole, status: String(r.status), first_name: r.first_name ?? null, username: r.username ?? null, created_at: Number(r.created_at), updated_at: Number(r.updated_at) }));
}

export function setMemberStatus(accountId: number, actorUserId: number, targetUserId: number, status: "active" | "disabled"): boolean {
  const account = getAccount(accountId);
  if (!account || account.owner_tg_id !== actorUserId || account.owner_tg_id === targetUserId) return false;
  const res = getDb().prepare("UPDATE account_members SET status = ?, updated_at = ? WHERE account_id = ? AND tg_user_id = ?").run(status, Date.now(), accountId, targetUserId) as any;
  return Number(res.changes ?? 0) > 0;
}

export function listGroups(accountId: number): Array<{ chat_id: number; bound_by_tg_id?: number | null; bound_at: number }> {
  const rows = getDb().prepare("SELECT chat_id, bound_by_tg_id, bound_at FROM group_bindings WHERE account_id = ? ORDER BY bound_at").all(accountId) as any[];
  return rows.map((r) => ({ chat_id: Number(r.chat_id), bound_by_tg_id: r.bound_by_tg_id ?? null, bound_at: Number(r.bound_at) }));
}
