// Лицензии, сроки и привязка устройств для мобильного приложения.
// Код лицензии показывается один раз, в БД хранится только SHA-256.
// Подписанный access-token (EdDSA/Ed25519) позволяет проверять доступ офлайн.
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  randomBytes,
  sign,
  verify,
  type KeyObject,
} from "node:crypto";
import { getDb } from "./db.ts";
import { billingMode } from "./app-auth.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
const LICENSE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const LICENSE_PREFIX = "MKT";
const MAX_AMOUNT_RUB = 10_000_000;
const MAX_DURATION_DAYS = 3650;
const MAX_DEVICES_LIMIT = 20;

export class AppLicenseError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message?: string) {
    super(message ?? code);
    this.name = "AppLicenseError";
    this.status = status;
    this.code = code;
  }
}

export interface AppPlanRow {
  id: string;
  title: string;
  description: string;
  duration_days: number;
  max_devices: number;
  price_rub: number;
  active: number;
  created_at: number;
}

export interface AppAccessPlan {
  id: string;
  title: string;
  description: string;
}

export interface AppEntitlementView {
  id: number;
  plan_id: string;
  plan_title: string;
  source: string;
  status: "active" | "expired" | "revoked";
  starts_at: string;
  expires_at: string;
  max_devices: number;
  devices_used: number;
  current_device: boolean;
}

export interface AppAccessView {
  mode: "beta" | "paid";
  allowed: boolean;
  unlimited: boolean;
  reason: "beta" | "ok" | "license_required" | "device_limit";
  plan: AppAccessPlan | null;
  expires_at: string | null;
  entitlements: AppEntitlementView[];
  token: string | null;
  token_expires_at: string | null;
  public_key: string;
  server_time: string;
}

export interface LicenseCodeView {
  id: number;
  hint: string;
  plan_id: string;
  plan_title: string;
  duration_days: number;
  max_devices: number;
  amount_rub: number;
  payment_note: string;
  status: "unused" | "active" | "expired" | "revoked";
  created_at: string;
  activated_at: string | null;
  activated_by_user_id: number | null;
  activated_by_login: string | null;
  entitlement_id: number | null;
  expires_at: string | null;
  revoked_at: string | null;
  revoke_reason: string;
  devices_used: number;
}

export interface LicenseOverview {
  server_time: string;
  billing_mode: "beta" | "paid";
  plans: AppPlanRow[];
  codes: LicenseCodeView[];
  entitlements: Array<{
    id: number;
    user_id: number;
    login: string;
    plan_id: string;
    status: "active" | "expired" | "revoked";
    starts_at: string;
    expires_at: string;
    max_devices: number;
    devices_used: number;
    source: string;
  }>;
}

interface EntitlementRow {
  id: number;
  user_id: number;
  plan_id: string;
  source: string;
  license_code_id: number | null;
  starts_at: number;
  expires_at: number;
  max_devices: number;
  status: string;
  created_at: number;
  revoked_at: number | null;
  revoked_by: string | null;
  revoke_reason: string;
  plan_title?: string | null;
  plan_description?: string | null;
}

interface CodeRow {
  id: number;
  code_hash: string;
  code_hint: string;
  plan_id: string;
  duration_days: number;
  max_devices: number;
  amount_rub: number;
  payment_note: string;
  status: string;
  created_by: string;
  created_at: number;
  activated_at: number | null;
  activated_by_user_id: number | null;
  revoked_at: number | null;
  revoked_by: string | null;
  revoke_reason: string;
  plan_title?: string | null;
}

let cachedSigning: { privateKey: KeyObject; publicKeyPem: string } | null = null;

function iso(value: number | null | undefined): string | null {
  return typeof value === "number" && Number.isFinite(value) ? new Date(value).toISOString() : null;
}

function randomCodeBody(): string {
  const bytes = randomBytes(12);
  let body = "";
  for (const byte of bytes) body += LICENSE_ALPHABET[byte % LICENSE_ALPHABET.length];
  return body;
}

export function normalizeLicenseCode(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const clean = value.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!clean.startsWith(LICENSE_PREFIX) || clean.length !== LICENSE_PREFIX.length + 12) return null;
  const body = clean.slice(LICENSE_PREFIX.length);
  for (const char of body) {
    if (!LICENSE_ALPHABET.includes(char)) return null;
  }
  return `${LICENSE_PREFIX}-${body.slice(0, 4)}-${body.slice(4, 8)}-${body.slice(8, 12)}`;
}

export function maskLicenseCode(canonical: string): string {
  const body = canonical.slice(LICENSE_PREFIX.length + 1).replace(/-/g, "");
  return `${LICENSE_PREFIX}-****-****-${body.slice(-4)}`;
}

function hashCode(canonical: string): string {
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

function publicKeyFromPrivate(privateKey: KeyObject): string {
  return createPublicKey(privateKey).export({ type: "spki", format: "pem" }).toString();
}

function signingMaterial(): { privateKey: KeyObject; publicKeyPem: string } {
  if (cachedSigning) return cachedSigning;
  const envPem = (process.env.APP_LICENSE_PRIVATE_KEY ?? "").replace(/\\n/g, "\n").trim();
  if (envPem) {
    let privateKey: KeyObject;
    try {
      privateKey = createPrivateKey(envPem);
    } catch {
      throw new Error("APP_LICENSE_PRIVATE_KEY is not a valid private key");
    }
    cachedSigning = { privateKey, publicKeyPem: publicKeyFromPrivate(privateKey) };
    return cachedSigning;
  }

  const db = getDb();
  let row = db.prepare("SELECT private_key_pem, public_key_pem FROM app_signing_keys WHERE id = 1").get() as
    | { private_key_pem: string; public_key_pem: string }
    | undefined;
  if (!row) {
    const pair = generateKeyPairSync("ed25519");
    const privatePem = pair.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    const publicPem = pair.publicKey.export({ type: "spki", format: "pem" }).toString();
    try {
      db.prepare(
        "INSERT OR IGNORE INTO app_signing_keys (id, public_key_pem, private_key_pem, created_at) VALUES (1, ?, ?, ?)",
      ).run(publicPem, privatePem, Date.now());
    } catch {
      // параллельный запрос уже создал ключ — перечитаем ниже
    }
    row = db.prepare("SELECT private_key_pem, public_key_pem FROM app_signing_keys WHERE id = 1").get() as
      | { private_key_pem: string; public_key_pem: string }
      | undefined;
  }
  if (!row) throw new Error("signing key is unavailable");
  cachedSigning = {
    privateKey: createPrivateKey(row.private_key_pem),
    publicKeyPem: row.public_key_pem,
  };
  return cachedSigning;
}

function b64urlJson(value: unknown): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

function signAccessToken(payload: Record<string, unknown>): string {
  const material = signingMaterial();
  const header = b64urlJson({ alg: "EdDSA", typ: "JWT" });
  const body = b64urlJson(payload);
  const data = `${header}.${body}`;
  const signature = sign(null, Buffer.from(data, "utf8"), material.privateKey).toString("base64url");
  return `${data}.${signature}`;
}

export function verifyAccessToken(token: string, publicKeyPem: string): Record<string, unknown> | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const data = `${parts[0]}.${parts[1]}`;
    const key = createPublicKey(publicKeyPem);
    const ok = verify(null, Buffer.from(data, "utf8"), key, Buffer.from(parts[2] ?? "", "base64url"));
    if (!ok) return null;
    const parsed = JSON.parse(Buffer.from(parts[1] ?? "", "base64url").toString("utf8")) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function entitlementStatus(row: Pick<EntitlementRow, "status" | "expires_at">, now: number): "active" | "expired" | "revoked" {
  if (row.status === "revoked") return "revoked";
  if (row.expires_at <= now) return "expired";
  return "active";
}

function devicesUsed(db: any, entitlementId: number, userId: number): number {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS n
         FROM app_entitlement_devices b
         JOIN app_devices d ON d.id = b.device_id AND d.user_id = ?
        WHERE b.entitlement_id = ? AND d.revoked_at IS NULL`,
    )
    .get(userId, entitlementId) as { n: number } | undefined;
  return Number(row?.n ?? 0);
}

function entitlementCurrentDevice(db: any, entitlementId: number, deviceId: string): boolean {
  const row = db
    .prepare("SELECT 1 AS ok FROM app_entitlement_devices WHERE entitlement_id = ? AND device_id = ?")
    .get(entitlementId, deviceId);
  return Boolean(row);
}

function withTransaction<T>(fn: () => T): T {
  const db = getDb();
  db.exec("BEGIN IMMEDIATE");
  try {
    const value = fn();
    db.exec("COMMIT");
    return value;
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // игнорируем ошибку отката, исходная ошибка важнее
    }
    throw err;
  }
}

function logAudit(
  db: any,
  entry: {
    codeId?: number | null;
    entitlementId?: number | null;
    userId?: number | null;
    action: string;
    actor: string;
    detail?: string;
    now: number;
  },
): void {
  db.prepare(
    "INSERT INTO app_license_audit (code_id, entitlement_id, user_id, action, actor, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
  ).run(
    entry.codeId ?? null,
    entry.entitlementId ?? null,
    entry.userId ?? null,
    entry.action,
    entry.actor,
    entry.detail ?? "",
    entry.now,
  );
}

function packagePublicKey(): string {
  try {
    return signingMaterial().publicKeyPem;
  } catch {
    return "";
  }
}

export function checkAppAccess(userId: number, deviceId: string, now = Date.now()): AppAccessView {
  const db = getDb();
  const mode = billingMode();
  const serverTime = iso(now) as string;
  const publicKey = packagePublicKey();
  const rows = db
    .prepare(
      `SELECT e.*, p.title AS plan_title, p.description AS plan_description
         FROM app_entitlements e
         LEFT JOIN app_plans p ON p.id = e.plan_id
        WHERE e.user_id = ?
        ORDER BY e.expires_at DESC, e.id DESC`,
    )
    .all(userId) as EntitlementRow[];

  const device = db
    .prepare("SELECT id FROM app_devices WHERE id = ? AND user_id = ? AND revoked_at IS NULL")
    .get(deviceId, userId) as { id: string } | undefined;

  const entitlementViews = (): AppEntitlementView[] =>
    rows.map((row) => ({
      id: row.id,
      plan_id: row.plan_id,
      plan_title: row.plan_title ?? row.plan_id,
      source: row.source,
      status: entitlementStatus(row, now),
      starts_at: iso(row.starts_at) as string,
      expires_at: iso(row.expires_at) as string,
      max_devices: row.max_devices,
      devices_used: devicesUsed(db, row.id, userId),
      current_device: entitlementCurrentDevice(db, row.id, deviceId),
    }));

  if (mode === "beta") {
    return {
      mode,
      allowed: true,
      unlimited: true,
      reason: "beta",
      plan: null,
      expires_at: null,
      entitlements: entitlementViews(),
      token: null,
      token_expires_at: null,
      public_key: publicKey,
      server_time: serverTime,
    };
  }

  let chosen: EntitlementRow | null = null;
  let chosenBound = false;
  let deviceLimitHit = false;
  for (const row of rows) {
    if (entitlementStatus(row, now) !== "active") continue;
    const bound = entitlementCurrentDevice(db, row.id, deviceId);
    if (bound) {
      chosen = row;
      chosenBound = true;
      break;
    }
    const used = devicesUsed(db, row.id, userId);
    if (used < row.max_devices) {
      if (device) {
        db.prepare(
          "INSERT OR IGNORE INTO app_entitlement_devices (entitlement_id, device_id, bound_at) VALUES (?, ?, ?)",
        ).run(row.id, deviceId, now);
        chosen = row;
        chosenBound = true;
        break;
      }
    } else {
      deviceLimitHit = true;
    }
  }

  if (!chosen || !chosenBound) {
    return {
      mode,
      allowed: false,
      unlimited: false,
      reason: deviceLimitHit ? "device_limit" : "license_required",
      plan: null,
      expires_at: null,
      entitlements: entitlementViews(),
      token: null,
      token_expires_at: null,
      public_key: publicKey,
      server_time: serverTime,
    };
  }

  const expiresAtSec = Math.floor(chosen.expires_at / 1000);
  const token = signAccessToken({
    sub: userId,
    ent: chosen.id,
    plan: chosen.plan_id,
    dev: deviceId,
    iat: Math.floor(now / 1000),
    exp: expiresAtSec,
  });
  return {
    mode,
    allowed: true,
    unlimited: false,
    reason: "ok",
    plan: {
      id: chosen.plan_id,
      title: chosen.plan_title ?? chosen.plan_id,
      description: chosen.plan_description ?? "",
    },
    expires_at: iso(chosen.expires_at),
    entitlements: entitlementViews(),
    token,
    token_expires_at: iso(expiresAtSec * 1000),
    public_key: publicKey,
    server_time: serverTime,
  };
}

export function activateLicenseCode(
  userId: number,
  rawCode: unknown,
  deviceId: string,
  now = Date.now(),
): { access: AppAccessView; entitlement_id: number } {
  if (typeof rawCode !== "string" || !rawCode.trim()) {
    throw new AppLicenseError(400, "invalid_request");
  }
  const canonical = normalizeLicenseCode(rawCode);
  if (!canonical) throw new AppLicenseError(400, "invalid_license_code");
  const hash = hashCode(canonical);
  const db = getDb();
  const device = db
    .prepare("SELECT id FROM app_devices WHERE id = ? AND user_id = ? AND revoked_at IS NULL")
    .get(deviceId, userId) as { id: string } | undefined;
  if (!device) throw new AppLicenseError(404, "device_not_found");

  const entitlementId = withTransaction(() => {
    const code = db.prepare("SELECT * FROM app_license_codes WHERE code_hash = ?").get(hash) as CodeRow | undefined;
    if (!code) throw new AppLicenseError(404, "invalid_license_code");
    if (code.status === "revoked") throw new AppLicenseError(403, "license_code_revoked");
    if (code.status !== "unused") throw new AppLicenseError(409, "license_code_used");

    const claimed = db
      .prepare(
        "UPDATE app_license_codes SET status = 'active', activated_at = ?, activated_by_user_id = ? WHERE id = ? AND status = 'unused'",
      )
      .run(now, userId, code.id);
    if (Number(claimed.changes) !== 1) throw new AppLicenseError(409, "license_code_used");

    const info = db
      .prepare(
        `INSERT INTO app_entitlements
           (user_id, plan_id, source, license_code_id, starts_at, expires_at, max_devices, status, created_at)
         VALUES (?, ?, 'license_code', ?, ?, ?, ?, 'active', ?)`,
      )
      .run(
        userId,
        code.plan_id,
        code.id,
        now,
        now + code.duration_days * DAY_MS,
        code.max_devices,
        now,
      ) as { lastInsertRowid: number | bigint };
    const id = Number(info.lastInsertRowid);
    db.prepare(
      "INSERT OR IGNORE INTO app_entitlement_devices (entitlement_id, device_id, bound_at) VALUES (?, ?, ?)",
    ).run(id, deviceId, now);
    logAudit(db, {
      codeId: code.id,
      entitlementId: id,
      userId,
      action: "activated",
      actor: `user:${userId}`,
      detail: `${code.plan_id} · ${code.duration_days} дн · max ${code.max_devices} устр.`,
      now,
    });
    return id;
  });

  return { access: checkAppAccess(userId, deviceId, now), entitlement_id: entitlementId };
}

function intField(value: unknown, fallback: number, min: number, max: number, field: string): number {
  if (value === undefined || value === null || value === "") return fallback;
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new AppLicenseError(400, "invalid_request", `Поле ${field} вне допустимого диапазона`);
  }
  return parsed;
}

function cleanText(value: unknown, maxLength: number): string {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, maxLength);
}

export function generateLicenseCode(input: Record<string, unknown>, now = Date.now()): { code: string; license: LicenseCodeView } {
  const db = getDb();
  const planId = typeof input.plan_id === "string" && input.plan_id.trim() ? input.plan_id.trim().slice(0, 64) : "team";
  const plan = db.prepare("SELECT * FROM app_plans WHERE id = ? AND active = 1").get(planId) as AppPlanRow | undefined;
  if (!plan) throw new AppLicenseError(400, "invalid_plan");

  const durationDays = intField(input.duration_days, plan.duration_days, 1, MAX_DURATION_DAYS, "duration_days");
  const maxDevices = intField(input.max_devices, plan.max_devices, 1, MAX_DEVICES_LIMIT, "max_devices");
  const amountRub = intField(input.amount_rub, plan.price_rub, 0, MAX_AMOUNT_RUB, "amount_rub");
  const paymentNote = cleanText(input.payment_note, 300);
  const actor = cleanText(input.actor, 80) || "owner";

  let canonical = "";
  let hint = "";
  let hash = "";
  for (let attempt = 0; attempt < 5; attempt++) {
    canonical = normalizeLicenseCode(`${LICENSE_PREFIX}${randomCodeBody()}`) as string;
    hint = maskLicenseCode(canonical);
    hash = hashCode(canonical);
    const exists = db.prepare("SELECT 1 AS x FROM app_license_codes WHERE code_hash = ?").get(hash);
    if (!exists) break;
    hash = "";
  }
  if (!hash) throw new AppLicenseError(500, "code_generation_failed");

  const info = db
    .prepare(
      `INSERT INTO app_license_codes
         (code_hash, code_hint, plan_id, duration_days, max_devices, amount_rub, payment_note, status, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'unused', ?, ?)`,
    )
    .run(hash, hint, plan.id, durationDays, maxDevices, amountRub, paymentNote, actor, now) as {
    lastInsertRowid: number | bigint;
  };
  const id = Number(info.lastInsertRowid);
  logAudit(db, {
    codeId: id,
    action: "generated",
    actor,
    detail: `${plan.id} · ${durationDays} дн · max ${maxDevices} устр. · ${amountRub} ₽`,
    now,
  });
  const row = db.prepare("SELECT * FROM app_license_codes WHERE id = ?").get(id) as CodeRow;
  return { code: canonical, license: codeView(row, null, id, now) };
}

function codeView(
  code: CodeRow,
  linked: { entitlement?: EntitlementRow | null; login?: string | null; devices_used?: number } | null,
  id: number,
  now: number,
): LicenseCodeView {
  const entitlement = linked?.entitlement ?? null;
  let status: LicenseCodeView["status"];
  if (code.status === "revoked") status = "revoked";
  else if (code.status === "unused") status = "unused";
  else if (entitlement) status = entitlementStatus(entitlement, now);
  else status = "active";
  return {
    id,
    hint: code.code_hint,
    plan_id: code.plan_id,
    plan_title: code.plan_title ?? code.plan_id,
    duration_days: code.duration_days,
    max_devices: code.max_devices,
    amount_rub: code.amount_rub,
    payment_note: code.payment_note,
    status,
    created_at: iso(code.created_at) as string,
    activated_at: iso(code.activated_at),
    activated_by_user_id: code.activated_by_user_id,
    activated_by_login: linked?.login ?? null,
    entitlement_id: entitlement?.id ?? null,
    expires_at: iso(entitlement?.expires_at ?? null),
    revoked_at: iso(code.revoked_at),
    revoke_reason: code.revoke_reason,
    devices_used: linked?.devices_used ?? 0,
  };
}

export function listLicenseOverview(now = Date.now()): LicenseOverview {
  const db = getDb();
  const plans = db.prepare("SELECT * FROM app_plans ORDER BY active DESC, created_at ASC, id ASC").all() as AppPlanRow[];
  const codeRows = db
    .prepare(
      `SELECT c.*, p.title AS plan_title
         FROM app_license_codes c
         LEFT JOIN app_plans p ON p.id = c.plan_id
        ORDER BY c.created_at DESC, c.id DESC
        LIMIT 200`,
    )
    .all() as CodeRow[];
  const entRows = db
    .prepare(
      `SELECT e.*, p.title AS plan_title, u.login AS user_login
         FROM app_entitlements e
         LEFT JOIN app_plans p ON p.id = e.plan_id
         LEFT JOIN app_users u ON u.id = e.user_id
        ORDER BY e.created_at DESC, e.id DESC
        LIMIT 200`,
    )
    .all() as Array<EntitlementRow & { user_login?: string | null }>;

  const byCode = new Map<number, EntitlementRow>();
  for (const ent of entRows) {
    if (ent.license_code_id && !byCode.has(ent.license_code_id)) byCode.set(ent.license_code_id, ent);
  }
  const byId = new Map<number, EntitlementRow>();
  for (const ent of entRows) byId.set(ent.id, ent);
  const loginByUser = new Map<number, string>();
  for (const ent of entRows) {
    if (ent.user_id && ent.user_login) loginByUser.set(ent.user_id, ent.user_login);
  }

  return {
    server_time: iso(now) as string,
    billing_mode: billingMode(),
    plans,
    codes: codeRows.map((code) => {
      const entitlement = byCode.get(code.id) ?? null;
      return codeView(
        code,
        {
          entitlement,
          login: entitlement ? loginByUser.get(entitlement.user_id) ?? null : null,
          devices_used: entitlement ? devicesUsed(db, entitlement.id, entitlement.user_id) : 0,
        },
        code.id,
        now,
      );
    }),
    entitlements: entRows.map((ent) => ({
      id: ent.id,
      user_id: ent.user_id,
      login: ent.user_login ?? `#${ent.user_id}`,
      plan_id: ent.plan_id,
      status: entitlementStatus(ent, now),
      starts_at: iso(ent.starts_at) as string,
      expires_at: iso(ent.expires_at) as string,
      max_devices: ent.max_devices,
      devices_used: devicesUsed(db, ent.id, ent.user_id),
      source: ent.source,
    })),
  };
}

export function revokeLicenseCode(
  codeId: number,
  actor: string,
  reason: string,
  now = Date.now(),
): { ok: true; changed: boolean } {
  if (!Number.isInteger(codeId) || codeId <= 0) throw new AppLicenseError(404, "license_not_found");
  const db = getDb();
  const actorText = cleanText(actor, 80) || "owner";
  const reasonText = cleanText(reason, 300);
  return withTransaction(() => {
    const code = db.prepare("SELECT * FROM app_license_codes WHERE id = ?").get(codeId) as CodeRow | undefined;
    if (!code) throw new AppLicenseError(404, "license_not_found");
    let changed = false;
    if (code.status !== "revoked") {
      db.prepare(
        "UPDATE app_license_codes SET status = 'revoked', revoked_at = ?, revoked_by = ?, revoke_reason = ? WHERE id = ?",
      ).run(now, actorText, reasonText, codeId);
      changed = true;
    }
    const activeEntitlements = db
      .prepare("SELECT * FROM app_entitlements WHERE license_code_id = ? AND status = 'active'")
      .all(codeId) as EntitlementRow[];
    for (const ent of activeEntitlements) {
      db.prepare(
        "UPDATE app_entitlements SET status = 'revoked', revoked_at = ?, revoked_by = ?, revoke_reason = ? WHERE id = ?",
      ).run(now, actorText, reasonText, ent.id);
      changed = true;
    }
    if (changed) {
      logAudit(db, {
        codeId,
        entitlementId: activeEntitlements[0]?.id ?? null,
        userId: code.activated_by_user_id ?? null,
        action: "revoked",
        actor: actorText,
        detail: reasonText,
        now,
      });
    }
    return { ok: true as const, changed };
  });
}
