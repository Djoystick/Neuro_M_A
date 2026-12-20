// Auth/devices для мобильного приложения (/api/app).
// Пароли — argon2id (встроенный node:crypto), токены и коды восстановления в БД только как SHA-256.
import { argon2Sync, createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { getDb } from "./db.ts";

export type AppUserStatus = "active" | "blocked";
export type AppPlatform = "android" | "ios" | "unknown";
export type BillingMode = "beta" | "paid";

export interface AppUserRow {
  id: number;
  login: string;
  password_hash: string;
  status: string;
  created_at: number;
  updated_at: number;
}

export interface AppDeviceRow {
  id: string;
  user_id: number;
  name: string;
  platform: string;
  token_hash: string;
  created_at: number;
  last_seen_at: number;
  revoked_at: number | null;
}

export interface AppRecoveryCodeRow {
  id: number;
  user_id: number;
  code_hash: string;
  created_at: number;
  used_at: number | null;
}

export interface PublicUser {
  id: number;
  login: string;
  status: AppUserStatus;
  created_at: string;
}

export interface PublicDevice {
  id: string;
  name: string;
  platform: AppPlatform;
  created_at: string;
  last_seen_at: string;
  current?: boolean;
}

export type ServiceErrorCode =
  | "invalid_login"
  | "invalid_password"
  | "invalid_current_password"
  | "login_taken"
  | "registration_closed"
  | "invalid_credentials"
  | "account_blocked"
  | "invalid_recovery_code"
  | "not_found";

export type ServiceResult<T> = ({ ok: true } & T) | { ok: false; status: number; error: ServiceErrorCode };

const ARGON_MEMORY = 65536;
const ARGON_PASSES = 2;
const ARGON_PARALLELISM = 1;
const ARGON_TAG_LENGTH = 32;
const ARGON_SALT_BYTES = 16;

/** Регистрация открыта, если APP_REGISTRATION_OPEN не равен "0"/"false". */
export function registrationOpen(): boolean {
  const raw = process.env.APP_REGISTRATION_OPEN;
  if (raw === undefined) return true;
  const v = raw.trim().toLowerCase();
  return v !== "0" && v !== "false";
}

/** Режим оплаты: "paid" только при явном APP_BILLING_MODE=paid, иначе "beta". */
export function billingMode(): BillingMode {
  return (process.env.APP_BILLING_MODE ?? "").trim().toLowerCase() === "paid" ? "paid" : "beta";
}

export function normalizeLogin(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export function isValidLogin(login: string): boolean {
  return login.length >= 3 && login.length <= 32 && /^[a-z0-9_.-]+$/.test(login);
}

export function isValidPassword(value: unknown): value is string {
  return typeof value === "string" && value.length >= 8 && value.length <= 128;
}

function parsePlatform(value: unknown): AppPlatform {
  return value === "android" || value === "ios" ? value : "unknown";
}

function parseDeviceName(value: unknown): string {
  if (typeof value !== "string") return "Устройство";
  const name = value.trim().slice(0, 64);
  return name || "Устройство";
}

export function hashPassword(password: string): string {
  const salt = randomBytes(ARGON_SALT_BYTES);
  const hash = argon2Sync("argon2id", {
    message: Buffer.from(password, "utf8"),
    nonce: salt,
    parallelism: ARGON_PARALLELISM,
    tagLength: ARGON_TAG_LENGTH,
    memory: ARGON_MEMORY,
    passes: ARGON_PASSES,
  });
  return `argon2id$v=19$m=${ARGON_MEMORY},t=${ARGON_PASSES},p=${ARGON_PARALLELISM}$${salt.toString("hex")}$${hash.toString("hex")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  if (typeof stored !== "string") return false;
  const parts = stored.split("$");
  if (parts.length !== 5 || parts[0] !== "argon2id" || parts[1] !== "v=19") return false;
  const m = /^m=(\d+),t=(\d+),p=(\d+)$/.exec(parts[2] ?? "");
  if (!m) return false;
  const saltHex = parts[3] ?? "";
  const hashHex = parts[4] ?? "";
  if (!/^[0-9a-f]{32}$/i.test(saltHex) || !/^[0-9a-f]{64}$/i.test(hashHex)) return false;
  try {
    const expected = Buffer.from(hashHex, "hex");
    const actual = argon2Sync("argon2id", {
      message: Buffer.from(password, "utf8"),
      nonce: Buffer.from(saltHex, "hex"),
      parallelism: Number(m[3]),
      tagLength: expected.length,
      memory: Number(m[1]),
      passes: Number(m[2]),
    });
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function issueSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

export function normalizeRecoveryCode(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const compact = value.trim().toUpperCase().replace(/[\s-]/g, "");
  if (!/^[0-9A-F]{12}$/.test(compact)) return null;
  return `${compact.slice(0, 4)}-${compact.slice(4, 8)}-${compact.slice(8, 12)}`;
}

export function hashRecoveryCode(code: string): string {
  const normalized = normalizeRecoveryCode(code) ?? code.trim().toUpperCase();
  return createHash("sha256").update(normalized, "utf8").digest("hex");
}

export function generateRecoveryCodes(count = 8): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  while (out.length < count) {
    const hex = randomBytes(6).toString("hex").toUpperCase();
    const code = `${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}`;
    if (seen.has(code)) continue;
    seen.add(code);
    out.push(code);
  }
  return out;
}

function iso(ms: number): string {
  return new Date(Number(ms)).toISOString();
}

export function publicUser(row: AppUserRow): PublicUser {
  return {
    id: Number(row.id),
    login: String(row.login),
    status: row.status === "blocked" ? "blocked" : "active",
    created_at: iso(row.created_at),
  };
}

export function publicDevice(row: AppDeviceRow, current?: boolean): PublicDevice {
  const device: PublicDevice = {
    id: String(row.id),
    name: String(row.name),
    platform: row.platform === "android" || row.platform === "ios" ? row.platform : "unknown",
    created_at: iso(row.created_at),
    last_seen_at: iso(row.last_seen_at),
  };
  if (current !== undefined) device.current = current;
  return device;
}

function withTransaction<T>(fn: () => T): T {
  const db = getDb();
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // транзакция могла быть уже отменена
    }
    throw err;
  }
}

function isUniqueError(err: unknown): boolean {
  return /UNIQUE constraint failed/i.test(String((err as Error)?.message ?? err));
}

export function findUserByLogin(loginInput: unknown): AppUserRow | null {
  const login = normalizeLogin(loginInput);
  if (!login) return null;
  const row = getDb().prepare(`SELECT * FROM app_users WHERE login = ?`).get(login) as AppUserRow | undefined;
  return row ?? null;
}

export function findSessionByToken(token: string): { user: AppUserRow; device: AppDeviceRow } | null {
  if (!token) return null;
  const db = getDb();
  const device = db.prepare(`SELECT * FROM app_devices WHERE token_hash = ? AND revoked_at IS NULL`).get(hashToken(token)) as AppDeviceRow | undefined;
  if (!device) return null;
  const user = db.prepare(`SELECT * FROM app_users WHERE id = ?`).get(device.user_id) as AppUserRow | undefined;
  if (!user) return null;
  return { user, device };
}

export interface RegisterResult {
  token: string;
  user: PublicUser;
  device: PublicDevice;
  recovery_codes: string[];
}

export function registerAppUser(input: Record<string, unknown>): ServiceResult<RegisterResult> {
  if (!registrationOpen()) return { ok: false, status: 403, error: "registration_closed" };
  const login = normalizeLogin(input.login);
  if (!isValidLogin(login)) return { ok: false, status: 400, error: "invalid_login" };
  if (!isValidPassword(input.password)) return { ok: false, status: 400, error: "invalid_password" };

  const db = getDb();
  if (db.prepare(`SELECT id FROM app_users WHERE login = ?`).get(login)) {
    return { ok: false, status: 409, error: "login_taken" };
  }

  const passwordHash = hashPassword(input.password);
  const now = Date.now();
  const deviceId = randomBytes(16).toString("hex");
  const token = issueSessionToken();
  const names = parseDeviceName(input.device_name);
  const platform = parsePlatform(input.platform);
  const recoveryCodes = generateRecoveryCodes(8);
  const recoveryHashes = recoveryCodes.map((code) => hashRecoveryCode(code));

  try {
    const created = withTransaction(() => {
      const info = db.prepare(`INSERT INTO app_users (login, password_hash, status, created_at, updated_at) VALUES (?, ?, 'active', ?, ?)`).run(login, passwordHash, now, now) as { lastInsertRowid: number | bigint };
      const userId = Number(info.lastInsertRowid);
      db.prepare(`INSERT INTO app_devices (id, user_id, name, platform, token_hash, created_at, last_seen_at, revoked_at) VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`).run(deviceId, userId, names, platform, hashToken(token), now, now);
      const insertCode = db.prepare(`INSERT INTO app_recovery_codes (user_id, code_hash, created_at, used_at) VALUES (?, ?, ?, NULL)`);
      for (const codeHash of recoveryHashes) insertCode.run(userId, codeHash, now);
      const userRow = db.prepare(`SELECT * FROM app_users WHERE id = ?`).get(userId) as AppUserRow;
      const deviceRow = db.prepare(`SELECT * FROM app_devices WHERE id = ?`).get(deviceId) as AppDeviceRow;
      return { userRow, deviceRow };
    });
    return {
      ok: true,
      token,
      user: publicUser(created.userRow),
      device: publicDevice(created.deviceRow, true),
      recovery_codes: recoveryCodes,
    };
  } catch (err) {
    if (isUniqueError(err)) return { ok: false, status: 409, error: "login_taken" };
    throw err;
  }
}

export interface LoginResult {
  token: string;
  user: PublicUser;
  device: PublicDevice;
}

export function loginAppUser(input: Record<string, unknown>): ServiceResult<LoginResult> {
  const login = normalizeLogin(input.login);
  const password = typeof input.password === "string" ? input.password : "";
  if (!login || password.length < 8 || password.length > 128) {
    return { ok: false, status: 401, error: "invalid_credentials" };
  }
  const user = findUserByLogin(login);
  if (!user || !verifyPassword(password, user.password_hash)) {
    return { ok: false, status: 401, error: "invalid_credentials" };
  }
  if (user.status !== "active") return { ok: false, status: 403, error: "account_blocked" };

  const db = getDb();
  const now = Date.now();
  const deviceId = randomBytes(16).toString("hex");
  const token = issueSessionToken();
  db.prepare(`INSERT INTO app_devices (id, user_id, name, platform, token_hash, created_at, last_seen_at, revoked_at) VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`).run(
    deviceId,
    user.id,
    parseDeviceName(input.device_name),
    parsePlatform(input.platform),
    hashToken(token),
    now,
    now,
  );
  const deviceRow = db.prepare(`SELECT * FROM app_devices WHERE id = ?`).get(deviceId) as AppDeviceRow;
  return { ok: true, token, user: publicUser(user), device: publicDevice(deviceRow, true) };
}

export function logoutSession(token: string): boolean {
  const info = getDb().prepare(`UPDATE app_devices SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL`).run(Date.now(), hashToken(token)) as { changes: number | bigint };
  return Number(info.changes) > 0;
}

export interface RecoverResult extends RegisterResult {}

class RecoveryConsumedError extends Error {}

export function recoverAppUser(input: Record<string, unknown>): ServiceResult<RecoverResult> {
  if (!isValidPassword(input.new_password)) return { ok: false, status: 400, error: "invalid_password" };
  const login = normalizeLogin(input.login);
  const normalizedCode = normalizeRecoveryCode(input.recovery_code);
  if (!login || !normalizedCode) return { ok: false, status: 401, error: "invalid_recovery_code" };

  const db = getDb();
  const user = findUserByLogin(login);
  if (!user) return { ok: false, status: 401, error: "invalid_recovery_code" };
  if (user.status !== "active") return { ok: false, status: 403, error: "account_blocked" };

  const codeHash = hashRecoveryCode(normalizedCode);
  const codeRow = db.prepare(`SELECT * FROM app_recovery_codes WHERE user_id = ? AND code_hash = ? AND used_at IS NULL`).get(user.id, codeHash) as AppRecoveryCodeRow | undefined;
  if (!codeRow) return { ok: false, status: 401, error: "invalid_recovery_code" };

  const passwordHash = hashPassword(input.new_password);
  const now = Date.now();
  const deviceId = randomBytes(16).toString("hex");
  const token = issueSessionToken();
  const deviceName = parseDeviceName(input.device_name);
  const platform = parsePlatform(input.platform);
  const recoveryCodes = generateRecoveryCodes(8);
  const recoveryHashes = recoveryCodes.map((code) => hashRecoveryCode(code));

  try {
    withTransaction(() => {
      const consumed = db.prepare(`UPDATE app_recovery_codes SET used_at = ? WHERE id = ? AND used_at IS NULL`).run(now, codeRow.id) as { changes: number | bigint };
      if (Number(consumed.changes) !== 1) throw new RecoveryConsumedError("recovery code already used");
      db.prepare(`UPDATE app_users SET password_hash = ?, updated_at = ? WHERE id = ?`).run(passwordHash, now, user.id);
      db.prepare(`UPDATE app_devices SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL`).run(now, user.id);
      db.prepare(`DELETE FROM app_recovery_codes WHERE user_id = ?`).run(user.id);
      const insertCode = db.prepare(`INSERT INTO app_recovery_codes (user_id, code_hash, created_at, used_at) VALUES (?, ?, ?, NULL)`);
      for (const hash of recoveryHashes) insertCode.run(user.id, hash, now);
      db.prepare(`INSERT INTO app_devices (id, user_id, name, platform, token_hash, created_at, last_seen_at, revoked_at) VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`).run(deviceId, user.id, deviceName, platform, hashToken(token), now, now);
    });
  } catch (err) {
    if (err instanceof RecoveryConsumedError) return { ok: false, status: 401, error: "invalid_recovery_code" };
    throw err;
  }

  const userRow = db.prepare(`SELECT * FROM app_users WHERE id = ?`).get(user.id) as AppUserRow;
  const deviceRow = db.prepare(`SELECT * FROM app_devices WHERE id = ?`).get(deviceId) as AppDeviceRow;
  return { ok: true, token, user: publicUser(userRow), device: publicDevice(deviceRow, true), recovery_codes: recoveryCodes };
}

export function countUnusedRecoveryCodes(userId: number): number {
  const row = getDb()
    .prepare(`SELECT COUNT(*) AS count FROM app_recovery_codes WHERE user_id = ? AND used_at IS NULL`)
    .get(userId) as { count: number | bigint } | undefined;
  return Number(row?.count ?? 0);
}

export function rotateRecoveryCodes(
  userId: number,
  passwordInput: unknown,
): ServiceResult<{ recovery_codes: string[] }> {
  const password = typeof passwordInput === "string" ? passwordInput : "";
  const db = getDb();
  const user = db.prepare(`SELECT * FROM app_users WHERE id = ?`).get(userId) as AppUserRow | undefined;
  if (!user) return { ok: false, status: 404, error: "not_found" };
  if (user.status !== "active") return { ok: false, status: 403, error: "account_blocked" };
  if (!password || !verifyPassword(password, user.password_hash)) {
    return { ok: false, status: 403, error: "invalid_current_password" };
  }
  const recoveryCodes = generateRecoveryCodes(8);
  const recoveryHashes = recoveryCodes.map((code) => hashRecoveryCode(code));
  const now = Date.now();
  withTransaction(() => {
    db.prepare(`DELETE FROM app_recovery_codes WHERE user_id = ?`).run(userId);
    const insertCode = db.prepare(
      `INSERT INTO app_recovery_codes (user_id, code_hash, created_at, used_at) VALUES (?, ?, ?, NULL)`,
    );
    for (const codeHash of recoveryHashes) insertCode.run(userId, codeHash, now);
  });
  return { ok: true, recovery_codes: recoveryCodes };
}

export function touchDevice(deviceId: string, at = Date.now()): number {
  getDb().prepare(`UPDATE app_devices SET last_seen_at = ? WHERE id = ?`).run(at, deviceId);
  return at;
}

export function listAppDevices(userId: number, currentDeviceId: string): PublicDevice[] {
  const rows = getDb().prepare(`SELECT * FROM app_devices WHERE user_id = ? AND revoked_at IS NULL`).all(userId) as AppDeviceRow[];
  rows.sort((a, b) => {
    const ac = a.id === currentDeviceId ? 0 : 1;
    const bc = b.id === currentDeviceId ? 0 : 1;
    if (ac !== bc) return ac - bc;
    if (b.created_at !== a.created_at) return b.created_at - a.created_at;
    return a.id.localeCompare(b.id);
  });
  return rows.map((row) => publicDevice(row, row.id === currentDeviceId));
}

export function revokeAppDevice(userId: number, deviceId: string): boolean {
  const info = getDb().prepare(`UPDATE app_devices SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL`).run(Date.now(), deviceId, userId) as { changes: number | bigint };
  return Number(info.changes) > 0;
}

// ---------- админские операции (CLI) ----------

export function revokeDeviceByIdAdmin(deviceId: string): boolean {
  const info = getDb().prepare(`UPDATE app_devices SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL`).run(Date.now(), deviceId) as { changes: number | bigint };
  return Number(info.changes) > 0;
}

export function listAdminUsersDevices(loginInput?: string): Array<{ user: AppUserRow; devices: AppDeviceRow[] }> {
  const db = getDb();
  let users: AppUserRow[];
  if (loginInput !== undefined) {
    const login = normalizeLogin(loginInput);
    const user = db.prepare(`SELECT * FROM app_users WHERE login = ?`).get(login) as AppUserRow | undefined;
    users = user ? [user] : [];
  } else {
    users = db.prepare(`SELECT * FROM app_users ORDER BY created_at DESC, id DESC`).all() as AppUserRow[];
  }
  return users.map((user) => ({
    user,
    devices: db.prepare(`SELECT * FROM app_devices WHERE user_id = ? AND revoked_at IS NULL ORDER BY created_at DESC, id ASC`).all(user.id) as AppDeviceRow[],
  }));
}

export function setUserBlocked(loginInput: string, blocked: boolean): { found: boolean; changed: boolean; revokedDevices: number } {
  const login = normalizeLogin(loginInput);
  const db = getDb();
  const user = login ? (db.prepare(`SELECT * FROM app_users WHERE login = ?`).get(login) as AppUserRow | undefined) : undefined;
  if (!user) return { found: false, changed: false, revokedDevices: 0 };
  const status: AppUserStatus = blocked ? "blocked" : "active";
  const now = Date.now();
  let revokedDevices = 0;
  withTransaction(() => {
    db.prepare(`UPDATE app_users SET status = ?, updated_at = ? WHERE id = ?`).run(status, now, user.id);
    if (blocked) {
      const info = db.prepare(`UPDATE app_devices SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL`).run(now, user.id) as { changes: number | bigint };
      revokedDevices = Number(info.changes);
    }
  });
  return { found: true, changed: user.status !== status, revokedDevices };
}

// ---------- in-memory rate limiting ----------

interface RateBucket {
  count: number;
  resetAt: number;
}

const rateBuckets = new Map<string, RateBucket>();

export function hitRateLimit(key: string, max: number, windowMs: number): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  if (rateBuckets.size > 5000) {
    for (const [k, bucket] of rateBuckets) {
      if (bucket.resetAt <= now) rateBuckets.delete(k);
    }
  }
  const current = rateBuckets.get(key);
  if (!current || current.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSec: 0 };
  }
  if (current.count >= max) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((current.resetAt - now) / 1000)) };
  }
  current.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

export function clearRateLimit(key: string): void {
  rateBuckets.delete(key);
}
