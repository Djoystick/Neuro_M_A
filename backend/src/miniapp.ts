// Mini App v1 (STRATEGY §12.5): HTTP-сервер пульта в том же процессе, что и боты.
// Авторизация — проверка подписи Telegram WebApp initData по токену Тимлида (LEAD_BOT_TOKEN).
// Данные — только реальные: SQLite (usage_log, limits, clients, thread_history),
// bots.json и реестр моделей. Никаких выдуманных метрик: чего нет в БД — того нет в API.
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";
import { getDb, todayStr } from "./db.ts";
import { loadArmy } from "./config.ts";
import { listClients, listAllClients, updateClientById, deleteClientById, validateDossier, dossierCompleteness, upsertClient, getClientById, getActiveClientId, setActiveClient, type ClientDossier } from "./clients.ts";
import { prefillDossier } from "./prefill.ts";
import { readHealth, checkJob, startCheckJob, poolTargets, type Target } from "./models/checks.ts";
import { addToRegistry, catalogRows, hostOf, probeState, providerCatalog, startProbe } from "./models/catalog.ts";
import { discoverCompetitors } from "./competitors.ts";
import { saveSerperKey, searchStatus, testSearch } from "./search-admin.ts";
import { loadAccess, listEntitlements, grantTrial, hasUsedTrial, switchStartEmployee, startEmployeeForAccount, planForAccount, ownerId } from "./access.ts";
import { applyRun, latestRun, onekeyPerModel, runState, startRun, stopRun } from "./quality/console.ts";
import { createShopInvoiceLink, SHOP_STARS, shopStarsFor } from "./payments.ts";
import { resolveActiveAccount, setActiveAccount, listMembers, setMemberStatus, listGroups, getAccount } from "./accounts.ts";
import { STAFF_CATALOG, STAFF_PRESETS, STAFF_LIMITS, getAccountStaff, setAccountStaff, getClientStaff, setClientStaff, validateStaffSelection } from "./staff.ts";
import { accountTokenUsage, allow, quotaStatus } from "./rate.ts";
import { getSettings, getStoredSection, updateSettings, resetSettings, getUserSettings, updateUserSettings } from "./settings.ts";
import { loadModels, sortedEntries } from "./models/resolver.ts";
import { healthSnapshot } from "./models/health.ts";
import { applyRanking, loadRanking, modelKey } from "./models/ranking.ts";
import { slotsOverview } from "./llm.ts";
import { recentTaskRuns, recordTaskEvent } from "./task-events.ts";
import { APP_VERSION, BUILD_COMMIT, STARTED_AT } from "./version.ts";
import { handleAppApi } from "./app-api.ts";
import {
  AppLicenseError,
  generateLicenseCode,
  listLicenseOverview,
  revokeLicenseCode,
} from "./app-licenses.ts";

interface TgUser { id: number; first_name?: string; last_name?: string; username?: string }

const sessions = new Map<string, { user: TgUser; exp: number }>();
const SESSION_TTL = 12 * 60 * 60 * 1000;
// Одноразовые коды входа из ссылки бота (/pult): живут 10 минут, хранятся в SQLite,
// чтобы ссылка переживала рестарт и обмен шёл между процессами/проверками.
const LOGIN_TTL = 10 * 60 * 1000;
// Алфавит без похожих символов (0/O, 1/I/L): код диктуют и вводят руками.
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function shortCode(len = 8): string {
  const bytes = randomBytes(len);
  let out = "";
  for (let i = 0; i < len; i++) out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return `${out.slice(0, 4)}-${out.slice(4)}`;
}

function normCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** Выдаёт одноразовый код входа и ссылку с ним. path — только "/" или "/admin". */
export function issueLoginLink(user: TgUser, path = "/"): string {
  const code = normCode(shortCode());
  const db = getDb();
  db.prepare(`DELETE FROM login_tokens WHERE expires_at < ?`).run(Date.now());
  db.prepare(`INSERT INTO login_tokens (code, user_json, expires_at) VALUES (?, ?, ?)`).run(code, JSON.stringify(user), Date.now() + LOGIN_TTL);
  const base = process.env.MINIAPP_PUBLIC_URL ?? "https://vercel-frontend-three-sandy.vercel.app";
  const safePath = path === "/admin" ? "/admin" : "/";
  return `${base.replace(/\/$/, "")}${safePath}?token=${code}`;
}

/** Код для ручного ввода (его же принимает ссылка). */
export function issueLoginCode(user: TgUser, path = "/"): { code: string; url: string } {
  const url = issueLoginLink(user, path);
  return { code: new URL(url).searchParams.get("token") as string, url };
}

/** Владелец проекта: только OWNER_TG_ID. Админы из access.json owner-прав не получают. */
export function isProjectOwner(userId: number): boolean {
  return userId === ownerId();
}

/** Гасит одноразовый код и возвращает пользователя, если код валиден и не истёк. */
export function redeemLoginCode(code: string): TgUser | null {
  const db = getDb();
  const key = normCode(code);
  const row = db.prepare(`SELECT user_json, expires_at FROM login_tokens WHERE code = ?`).get(key) as { user_json: string; expires_at: number } | undefined;
  if (!row) return null;
  db.prepare(`DELETE FROM login_tokens WHERE code = ?`).run(key);
  if (row.expires_at < Date.now()) return null;
  try {
    return JSON.parse(row.user_json) as TgUser;
  } catch {
    return null;
  }
}

function issueSession(user: TgUser): string {
  const token = randomBytes(24).toString("hex");
  sessions.set(token, { user, exp: Date.now() + SESSION_TTL });
  return token;
}

function sessionUser(token: string | undefined): TgUser | null {
  if (!token) return null;
  const s = sessions.get(token);
  if (!s || s.exp < Date.now()) { sessions.delete(token); return null; }
  return s.user;
}

/**
 * Разбор авторизации запроса: сначала подпись initData (мобильный клиент), затем session-токен.
 * Порядок важен: в 0.5.10 проверка «нет initData → отказ» стояла до валидации и роняла всё.
 */
export function resolveUser(headers: Record<string, string | string[] | undefined>, botToken: string | string[]): TgUser | null {
  const initData = headers["x-telegram-init-data"];
  const tokens = (Array.isArray(botToken) ? botToken : [botToken]).filter(Boolean);
  let user: TgUser | null = null;
  if (typeof initData === "string" && initData) {
    for (const t of tokens) { user = validateInitData(initData, t); if (user) break; }
  }
  if (!user) {
    const t = headers["x-pult-token"];
    user = sessionUser(typeof t === "string" ? t : undefined);
  }
  return user;
}

/** Выдаёт session-токен. Экспортирован для тестов. */
export { issueSession };

function verifyHash(dataCheck: string, hash: string, botToken: string): boolean {
  const secret = createHmac("sha256", "WebAppData").update(botToken).digest();
  const calc = createHmac("sha256", secret).update(dataCheck).digest("hex");
  const a = Buffer.from(calc);
  const b = Buffer.from(hash);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Проверка подписи initData по документации Telegram WebApp. Возвращает user или null. */
export function validateInitData(initData: string, botToken: string): TgUser | null {
  try {
    const params = new URLSearchParams(initData);
    const hash = params.get("hash");
    if (!hash) return null;
    params.delete("hash");
    const dataCheck = [...params.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join("\n");
    const secret = createHmac("sha256", "WebAppData").update(botToken).digest();
    const calc = createHmac("sha256", secret).update(dataCheck).digest("hex");
    const a = Buffer.from(calc);
    const b = Buffer.from(hash);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    const authDate = Number(params.get("auth_date") ?? 0);
    if (!authDate || Date.now() / 1000 - authDate > 24 * 60 * 60) return null; // initData старше суток не принимаем
    const raw = params.get("user");
    if (!raw) return null;
    return JSON.parse(raw) as TgUser;
  } catch {
    return null;
  }
}

/** Проверка подписи initDataUnsafe-полей (десктоп-клиент). */
export function validateUnsafePayload(payload: Record<string, unknown>, botToken: string): TgUser | null {
  try {
    const user = payload.user as TgUser | undefined;
    const hash = typeof payload.hash === "string" ? payload.hash : "";
    const authDate = Number(payload.auth_date ?? 0);
    if (!user || !authDate) return null;
    if (Date.now() / 1000 - authDate > 24 * 60 * 60) return null;
    const entries: Array<[string, string]> = [["auth_date", String(authDate)]];
    for (const k of ["chat_instance", "chat_type", "start_param"]) {
      if (payload[k] !== undefined) entries.push([k, String(payload[k])]);
    }
    entries.push(["user", JSON.stringify(user)]);
    entries.sort(([a], [b]) => a.localeCompare(b));
    const dataCheck = entries.map(([k, v]) => `${k}=${v}`).join("\n");
    if (!hash || !verifyHash(dataCheck, hash, botToken)) return null;
    return user;
  } catch {
    return null;
  }
}

function usageSummary(days: number) {
  const since = Date.now() - days * 24 * 60 * 60 * 1000;
  const db = getDb();
  const rows = db.prepare(`SELECT slot, model, COUNT(*) AS calls, COALESCE(SUM(total_tokens),0) AS total, COALESCE(SUM(cached),0) AS cache_hits FROM usage_log WHERE created_at >= ? GROUP BY slot, model ORDER BY total DESC`).all(since) as Array<{ slot: string; model: string; calls: number; total: number; cache_hits: number }>;
  const totals = rows.reduce((acc, r) => ({ calls: acc.calls + r.calls, total: acc.total + r.total, cache_hits: acc.cache_hits + r.cache_hits }), { calls: 0, total: 0, cache_hits: 0 });
  const daily = db.prepare(`SELECT substr(datetime(created_at / 1000, 'unixepoch'), 1, 10) AS day, COUNT(*) AS calls, COALESCE(SUM(total_tokens),0) AS total FROM usage_log WHERE created_at >= ? GROUP BY day ORDER BY day`).all(since) as Array<{ day: string; calls: number; total: number }>;
  const byDay = new Map(daily.map((d) => [d.day, d]));
  const start = new Date(); start.setUTCHours(0, 0, 0, 0); start.setUTCDate(start.getUTCDate() - (days - 1));
  const series = Array.from({ length: days }, (_, i) => { const day = new Date(start.getTime() + i * 86400000).toISOString().slice(0, 10); const row = byDay.get(day); return { day, calls: row?.calls ?? 0, total: row?.total ?? 0 }; });
  const byProvider = db.prepare(`SELECT provider, COUNT(*) AS calls, COALESCE(SUM(total_tokens),0) AS total FROM usage_log WHERE created_at >= ? GROUP BY provider ORDER BY total DESC`).all(since) as Array<{ provider: string | null; calls: number; total: number }>;
  const bySlot = db.prepare(`SELECT slot, COUNT(*) AS calls, COALESCE(SUM(total_tokens),0) AS total, COALESCE(SUM(cached),0) AS cache_hits FROM usage_log WHERE created_at >= ? GROUP BY slot ORDER BY total DESC`).all(since) as Array<{ slot: string; calls: number; total: number; cache_hits: number }>;
  return { days, rows, totals, series, byProvider, bySlot };
}

/** Личный расход и остатки: только свои данные, без инфраструктуры проекта. */
function personalUsage(userId: number, accountId: number) {
  const db = getDb();
  const day = todayStr();
  const row = db.prepare(`SELECT used FROM limits WHERE day = ? AND key = ?`).get(day, `user:${userId}`) as { used: number } | undefined;
  const s = getSettings();
  const limit = s.limits.free_user_daily;
  const used = row?.used ?? 0;
  const tokens = accountTokenUsage(accountId);
  return {
    used_today: used,
    limit,
    left: limit <= 0 ? -1 : Math.max(0, limit - used),
    goal_limit: s.limits.goal_per_day,
    brief_limit: s.limits.brief_per_day,
    tokens_today: tokens.today,
    tokens_month: tokens.month,
    tokens_daily_limit: tokens.daily_limit,
    tokens_monthly_limit: tokens.monthly_limit,
  };
}

/**
 * Активность аккаунта по дням для графика в пульте.
 * История фильтруется по account_id на сервере: чужие аккаунты в график не попадают.
 */
function personalActivity(accountId: number, days = 7) {
  const span = days === 30 ? 30 : 7;
  const db = getDb();
  const since = new Date();
  since.setUTCHours(0, 0, 0, 0);
  since.setUTCDate(since.getUTCDate() - (span - 1));
  const from = since.getTime();
  const rows = db.prepare(`
    SELECT substr(datetime(created_at / 1000, 'unixepoch'), 1, 10) AS day,
           COUNT(DISTINCT chat_id || ':' || thread_id) AS clients,
           COUNT(*) AS messages
    FROM thread_history
    WHERE role = 'user' AND account_id = ? AND created_at >= ?
    GROUP BY day ORDER BY day
  `).all(accountId, from) as Array<{ day: string; clients: number; messages: number }>;
  const byDay = new Map(rows.map((r) => [r.day, r]));
  const series = Array.from({ length: span }, (_, i) => {
    const day = new Date(from + i * 86400000).toISOString().slice(0, 10);
    const row = byDay.get(day);
    return { day, clients: row?.clients ?? 0, messages: row?.messages ?? 0 };
  });
  return {
    days: span,
    series,
    total_messages: series.reduce((sum, d) => sum + d.messages, 0),
    active_days: series.filter((d) => d.messages > 0).length,
  };
}

function serializeClient(c: ClientDossier, withAccount = false) {
  return {
    id: c.id,
    account_id: c.account_id,
    chat_id: c.chat_id,
    thread_id: c.thread_id,
    name: c.name,
    business: c.business,
    region: c.region,
    site: c.site ?? "",
    contacts: c.contacts ?? "",
    smm_platforms: c.smm_platforms ?? "",
    smm_topics: c.smm_topics ?? "",
    smm_frequency: c.smm_frequency ?? "",
    tone: c.tone,
    notes: c.notes ?? "",
    competitors: c.competitors ?? "",
    updated_at: c.updated_at,
    completeness: dossierCompleteness(c),
    ...(withAccount ? { account_name: getAccount(c.account_id ?? 0)?.name ?? "" } : {}),
  };
}

function onboardingData(accountId: number) {
  const db = getDb();
  const clients = listClients(accountId);
  const groups = listGroups(accountId);
  const usage = db.prepare("SELECT COUNT(*) AS n FROM usage_log WHERE account_id = ?").get(accountId) as { n: number };
  const msgs = db.prepare("SELECT COUNT(*) AS n FROM thread_history WHERE account_id = ? AND role = 'user'").get(accountId) as { n: number };
  const steps = [
    { id: "account", title: "Аккаунт создан", done: true, hint: "Он создался сам по твоему Telegram ID при первом входе." },
    { id: "group", title: "Группа привязана", done: groups.length > 0, hint: "Создай супергруппу с темами, добавь ботов администраторами и напиши в группе /bind." },
    { id: "client", title: "Первый клиент создан", done: clients.length > 0, hint: "Создай тему в группе — черновик досье появится сам. Или добавь клиента здесь, в пульте." },
    { id: "dossier", title: "Досье заполнено", done: clients.some((c) => c.name && c.business), hint: "Открой клиента и заполни название и услуги: без них штат работает вслепую." },
    { id: "goal", title: "Первая цель поставлена", done: usage.n > 0 || msgs.n > 0, hint: "В теме клиента напиши Тимлиду: /goal увеличить заявки с сайта." },
  ];
  return { done: steps.filter((s) => s.done).length, total: steps.length, steps };
}

function dashboardData() {
  const db = getDb();
  const army = loadArmy();
  const all = listAllClients();
  const clientList = all.map((c) => serializeClient(c, true));
  const byKey = new Map(all.map((c) => [`${c.chat_id}:${c.thread_id}`, c]));
  const recent = db.prepare(`SELECT account_id, chat_id, thread_id, text, created_at FROM thread_history WHERE role = 'user' ORDER BY id DESC LIMIT 10`).all() as Array<{ account_id: number | null; chat_id: number | null; thread_id: number; text: string; created_at: number }>;
  const day = todayStr();
  const globalRow = db.prepare(`SELECT used FROM limits WHERE day = ? AND key = 'global'`).get(day) as { used: number } | undefined;
  const today = usageSummary(1).totals;
  const limitsNow = getSettings().limits;
  const accountsRow = db.prepare("SELECT COUNT(*) AS n FROM accounts").get() as { n: number };
  return {
    version: APP_VERSION,
    commit: BUILD_COMMIT,
    started_at: STARTED_AT,
    bots: army.bots.map((b) => ({ id: b.id, username: b.username, role: b.role, commands: b.commands })),
    clients: clientList,
    accounts_count: accountsRow.n,
    recent_tasks: recent.map((r) => ({ account_id: r.account_id, chat_id: r.chat_id, thread_id: r.thread_id, client: byKey.get(`${r.chat_id}:${r.thread_id}`)?.name ?? null, text: r.text, at: new Date(r.created_at).toISOString() })),
    limits: { global_used: globalRow?.used ?? 0, global_limit: limitsNow.global_daily_limit, free_user_daily: limitsNow.free_user_daily, goal_per_day: limitsNow.goal_per_day },
    usage_today: today,
  };
}

const EMPLOYEE_CARDS: Record<string, { title: string; does: string; command: string }> = {
  lead: { title: "Тимлид", does: "Принимает цели, ведёт досье клиента, раздаёт задачи сотрудникам", command: "/goal, /client" },
  brief: { title: "Брифёр", does: "Готовое ТЗ копирайтеру по теме или товару", command: "/brief" },
  seo: { title: "SEO-аналитик", does: "Разбор страницы конкурента: мета, заголовки, рекомендации", command: "/analyze" },
  cluster: { title: "Кластеризатор", does: "Кластеры ключей по интенту и структура страниц", command: "/cluster" },
};

function employeesData() {
  const army = loadArmy();
  const cards = army.bots.map((b) => ({ id: b.id, username: b.username, title: EMPLOYEE_CARDS[b.id]?.title ?? b.id, does: EMPLOYEE_CARDS[b.id]?.does ?? "", command: EMPLOYEE_CARDS[b.id]?.command ?? b.commands.map((c) => "/" + c).join(", "), slot: b.role, tier: b.id === "cluster" ? "paid" : "free", price_usd: b.id === "cluster" ? 19 : 0, available: true }));
  // SMM — виртуальный сотрудник каталога staff.ts: работает через Тимлида, отдельного Telegram-бота нет.
  cards.push({ id: "smm", username: army.bots.find((b) => b.id === "lead")?.username ?? "NeuroMarketLeadBot", title: "SMM-контент", does: "Контент-план и готовые посты под площадки клиента", command: "/smm", slot: "writing", tier: "paid", price_usd: 19, available: true });
  // Копирайтер — виртуальный платный сотрудник каталога staff.ts: работает через Тимлида, отдельного Telegram-бота нет.
  cards.push({ id: "copywriter", username: army.bots.find((b) => b.id === "lead")?.username ?? "NeuroMarketLeadBot", title: "Копирайтер", does: "Готовый текст по брифу: статья, лендинг, карточка товара", command: "/write", slot: "writing", tier: "paid", price_usd: 19, available: true });
  return cards;
}

/** Штат для админки: источник правды — STAFF_CATALOG (staff.ts) + реальный расход по слоту за 30 дней из usage_log. employees.json — legacy, не читается. */
function staffData() {
  const db = getDb();
  const since = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const usage = db.prepare(`SELECT slot, COUNT(*) AS calls, COALESCE(SUM(total_tokens),0) AS total FROM usage_log WHERE created_at >= ? GROUP BY slot`).all(since) as Array<{ slot: string; calls: number; total: number }>;
  const bySlot = new Map(usage.map((u) => [u.slot, u]));
  return STAFF_CATALOG.map((r) => ({ id: r.id, role: r.title, slot: r.slot, tools: [r.command], permissions: [], budget_tokens_per_month: 0, calls30: bySlot.get(r.slot)?.calls ?? 0, total30: bySlot.get(r.slot)?.total ?? 0, persona: r.does, tier: r.tier, available: r.available, chain_cost: r.chain_cost }));
}

function sendJson(res: ServerResponse, code: number, data: unknown): void {
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(data));
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  let body = "";
  for await (const chunk of req) body += chunk;
  if (!body) return {};
  try {
    const parsed = JSON.parse(body) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function isOwner(user: TgUser): boolean {
  // Только владелец проекта. Админы Telegram-группы и allowlist не получают права пульта.
  return user.id === ownerId();
}

/** Слоты и модели из models.yaml + что выбрано в пульте. */
function modelsMeta() {
  const cfg = loadModels();
  const settings = getSettings();
  return Object.keys(cfg.slots).map((slot) => {
    const entries = sortedEntries(cfg, slot);
    return {
      slot,
      current: settings.models.overrides[slot] ?? entries[0]?.model ?? null,
      models: entries.map((e) => ({ model: e.model, provider: e.provider ?? e.base_url, host: hostOf(e.base_url) })),
    };
  });
}

export function startMiniAppServer(): ReturnType<typeof createServer> {
  const tokens = [process.env.LEAD_BOT_TOKEN ?? "", process.env.ADMIN_SETTING_BOT ?? "", process.env.ADMIN_BOT_TOKEN ?? ""].filter(Boolean);
  const port = Number(process.env.MINIAPP_PORT ?? 8787);
  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    try {
      // Мобильное API /api/app/* живёт отдельно от Telegram-авторизации пульта.
      if (await handleAppApi(req, res, url)) return;
      // Два самостоятельных интерфейса: пульт пользователя на / и админка владельца на /admin.
      // Админка как страница доступна всем, но данные отдаются только владельцу (403 на /api/admin/*).
      if (url.pathname === "/" || url.pathname === "/app" || url.pathname === "/admin" || url.pathname === "/admin/") {
        const isAdminPage = url.pathname.startsWith("/admin");
        const candidates = isAdminPage ? ["webapp/index-admin.html"] : ["webapp/index-user.html"]; 
        const file = candidates.find((p) => existsSync(p));
        if (!file) { res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }); return void res.end(isAdminPage ? "Админка ещё не собрана: нет webapp/index-admin.html" : "Пульт ещё не собран: нет webapp/index-user.html"); }
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
        return void res.end(readFileSync(file, "utf8"));
      }
      // Официальный telegram-web-app.js отдаём со своего домена: telegram.org недоступен без VPN
      // (на ПК без VPN window.Telegram не появлялся вообще — пульт показывал «нужен вход»).
      if (url.pathname === "/telegram-web-app.js") {
        const jsPath = "webapp/telegram-web-app.js";
        if (!existsSync(jsPath)) { res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }); return void res.end("нет локальной копии telegram-web-app.js"); }
        res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "public, max-age=86400" });
        return void res.end(readFileSync(jsPath));
      }
      if (!url.pathname.startsWith("/api/")) return sendJson(res, 404, { error: "not_found" });

      // POST /api/auth/token: обмен одноразового кода из ссылки бота (/pult) на session-токен
      if (url.pathname === "/api/auth/token" && req.method === "POST") {
        let body = "";
        for await (const chunk of req) body += chunk;
        const { token: code } = JSON.parse(body || "{}") as { token?: string };
        const rec = code ? redeemLoginCode(code) : null;
        if (!rec) return sendJson(res, 401, { error: "unauthorized", detail: "Ссылка входа истекла — пришли /pult Тимлиду ещё раз." });
        return sendJson(res, 200, { token: issueSession(rec), user: rec });
      }

      // POST /api/auth/telegram-callback: десктоп-клиент (hash из initDataUnsafe).
      // Только подписанный payload: без валидного hash входа нет, админство тут не помогает —
      // иначе любой, знающий id админа, получил бы его сессию.
      if (url.pathname === "/api/auth/telegram-callback" && req.method === "POST") {
        const payload = await readJsonBody(req);
        let verified: TgUser | null = null;
        for (const t of tokens) { verified = validateUnsafePayload(payload, t); if (verified) break; }
        if (!verified) {
          console.log(`[miniapp] callback: подпись не прошла (user=${(payload.user as TgUser | undefined)?.id ?? "?"})`);
          return sendJson(res, 401, { error: "unauthorized", detail: "Подпись Telegram не прошла проверку" });
        }
        return sendJson(res, 200, { token: issueSession(verified), user: verified });
      }
      // --- auth: СНАЧАЛА подпись initData (мобильный), затем session-токен (десктоп, ссылка /pult) ---
      // Регрессия 0.5.10: проверка «нет initData → 401» стояла до validateInitData и роняла все запросы.
      let user: TgUser | null = resolveUser(req.headers, tokens);
      if (!user && process.env.MINIAPP_DEV === "1") user = { id: 0, first_name: "Dev", username: "dev" };
      if (!user) {
        const ua = String(req.headers["user-agent"] ?? "").slice(0, 70);
        const initLen = typeof req.headers["x-telegram-init-data"] === "string" ? (req.headers["x-telegram-init-data"] as string).length : 0;
        const hasTok = req.headers["x-pult-token"] ? "да" : "нет";
        console.log(`[miniapp] 401 ${url.pathname} init=${initLen} tok=${hasTok} ua="${ua}"`);
        const noInit = !req.headers["x-telegram-init-data"];
        if (noInit) return sendJson(res, 401, { error: "unauthorized", detail: "Нет Telegram initData. Пришли /pult Тимлиду — он даст ссылку входа на 10 минут." });
        return sendJson(res, 401, { error: "unauthorized", detail: "Подпись initData не прошла проверку. Пришли /pult Тимлиду — он даст ссылку входа." });
      }
      const acct = resolveActiveAccount(user);
      if (url.pathname === "/api/me") return sendJson(res, 200, { user, is_owner: isOwner(user), scope: isOwner(user) ? "owner" : "user", account: { id: acct.account.id, name: acct.account.name, plan: acct.account.plan, role: acct.role }, accounts: acct.memberships.map((m) => ({ id: m.account.id, name: m.account.name, plan: m.account.plan, role: m.role })) });

      // ---------- пульт пользователя: только личное, без инфраструктуры ----------
      if (url.pathname === "/api/me/dashboard" && req.method === "GET") {
        return sendJson(res, 200, {
          name: user.first_name ?? "",
          personal: personalUsage(user.id, acct.account.id),
          employees_count: loadArmy().bots.length,
          account: { id: acct.account.id, name: acct.account.name, plan: acct.account.plan, role: acct.role },
          accounts: acct.memberships.map((m) => ({ id: m.account.id, name: m.account.name, plan: m.account.plan, role: m.role })),
          clients_count: listClients(acct.account.id).length,
          groups: listGroups(acct.account.id),
          onboarding: onboardingData(acct.account.id),
        });
      }
      if (url.pathname === "/api/me/employees" && req.method === "GET") {
        // Карточки без слотов и технических статусов. 0.9.5 preview-магазин: tier, цена и доступность нужны витрине
        // (что бесплатно, что платно и сколько стоит). Invoice, Stars и entitlement не выдаются — это 1.0.
        return sendJson(res, 200, { employees: employeesData().map(({ id, username, title, does, command, tier, price_usd, available }) => ({ id, username, title, does, command, tier, price_usd, available })) });
      }
      if (url.pathname === "/api/me/shop" && req.method === "GET") {
        // 0.9.9: витрина + мои подписки. Оплата — POST /api/me/shop/invoice, подтверждение — из бота.
        const all = employeesData();
        return sendJson(res, 200, {
          team: { id: "team", title: "Команда", does: "Все платные сотрудники и повышенные лимиты", price_usd: 49, stars: shopStarsFor(SHOP_STARS.team, user.id), kind: "team" },
          products: all.filter((e) => e.tier === "paid").map((e) => ({ id: e.id, title: e.title, does: e.does, command: e.command, price_usd: e.price_usd, stars: shopStarsFor(SHOP_STARS.employee, user.id), kind: "employee" })),
          free: all.filter((e) => e.tier === "free").map((e) => ({ id: e.id, title: e.title, does: e.does, command: e.command })),
          entitlements: listEntitlements(acct.account.id).map((en) => ({ kind: en.kind, employee_id: en.employee_id, expires_at: en.expires_at, status: en.status })),
          trial_available: !hasUsedTrial(acct.account.id),
        });
      }
      if (url.pathname === "/api/me/shop/trial" && req.method === "POST") {
        if (acct.role === "viewer") return sendJson(res, 403, { error: "forbidden", detail: "Наблюдатель не активирует пробный период" });
        const trial = grantTrial(acct.account.id, user.id);
        if (!trial) {
          recordTaskEvent({ accountId: acct.account.id, userId: user.id, taskType: "shop", event: "trial_rejected", status: "failed", title: "Пробный период уже использован" });
          return sendJson(res, 400, { error: "invalid", detail: "Пробный период уже использован для этого аккаунта" });
        }
        recordTaskEvent({ accountId: acct.account.id, userId: user.id, taskType: "shop", event: "trial_started", title: "Пробный период активирован", meta: { expires_at: trial.expires_at } });
        const current = getAccountStaff(acct.account.id);
        const toAdd = STAFF_CATALOG.filter((r) => r.tier === "paid" && r.available).map((r) => r.id);
        const enabled = [...current.enabled];
        for (const id of toAdd) if (!enabled.includes(id)) enabled.push(id);
        if (enabled.length !== current.enabled.length) { try { setAccountStaff(acct.account.id, current.preset_id, enabled); } catch {} }
        return sendJson(res, 200, { kind: "trial", expires_at: trial.expires_at });
      }
      if (url.pathname === "/api/me/quota" && req.method === "GET") {
        return sendJson(res, 200, quotaStatus(acct.account.id, user.id));
      }
      if (url.pathname === "/api/me/shop/start-choice" && req.method === "POST") {
        if (acct.role === "viewer") return sendJson(res, 403, { error: "forbidden", detail: "Наблюдатель не меняет состав тарифа" });
        try {
          const body = await readJsonBody(req);
          const employeeId = String(body.employee_id ?? "");
          const role = STAFF_CATALOG.find((r) => r.id === employeeId && r.tier === "paid" && r.available);
          if (!role) return sendJson(res, 400, { error: "invalid", detail: "Сотрудник не найден в платных" });
          const old = startEmployeeForAccount(acct.account.id);
          const switched = switchStartEmployee(acct.account.id, user.id, employeeId);
          if (old) {
            const current = getAccountStaff(acct.account.id);
            const enabled = current.enabled.filter((id) => id !== old);
            if (!enabled.includes(employeeId)) enabled.push(employeeId);
            try { setAccountStaff(acct.account.id, current.preset_id, enabled); } catch {}
          }
          return sendJson(res, 200, { employee_id: switched.employee_id, switched_at: switched.switched_at });
        } catch (e) {
          return sendJson(res, 400, { error: "invalid", detail: (e as Error).message });
        }
      }
      if (url.pathname === "/api/me/shop/invoice" && req.method === "POST") {
        if (acct.role === "viewer") return sendJson(res, 403, { error: "forbidden", detail: "Наблюдатель не покупает подписки" });
        const invoiceGate = allow('invoice:' + String(user.id), 10);
        if (!invoiceGate.ok) return sendJson(res, 429, { error: "rate_limited", detail: "Слишком много запросов на оплату: попробуйте завтра" });
        try {
          const body = await readJsonBody(req);
          const productId = String(body.product_id ?? body.id ?? "");
          if (productId !== "team") {
            const plan = planForAccount(acct.account.id, user.id);
            const currentStart = startEmployeeForAccount(acct.account.id);
            if (plan === "team" && process.env.OWNER_TEST_BUY !== "1") throw new Error("У вас уже «Команда»: все платные сотрудники включены");
            if (plan === "start" && currentStart && currentStart !== productId) throw new Error("В «Старте» — один сотрудник. Смените выбор (1 раз в 30 дней) или берите «Команду»");
          }
          const invoice = await createShopInvoiceLink(acct.account.id, user.id, productId);
          return sendJson(res, 200, { invoice_link: invoice.invoice_link, stars: invoice.stars, price_usd: invoice.price_usd, kind: invoice.kind, employee_id: invoice.employee_id, title: invoice.title });
        } catch (e) {
          return sendJson(res, 400, { error: "invalid", detail: (e as Error).message });
        }
      }
      if (url.pathname === "/api/me/staff" && req.method === "GET") {
        return sendJson(res, 200, { catalog: STAFF_CATALOG, presets: STAFF_PRESETS, limits: STAFF_LIMITS, settings: getAccountStaff(acct.account.id) });
      }
      if (url.pathname === "/api/me/staff" && req.method === "PUT") {
        if (acct.role === "viewer") return sendJson(res, 403, { error: "forbidden", detail: "Наблюдатель не меняет состав штата" });
        try {
          const body = await readJsonBody(req);
          const preset = STAFF_PRESETS.find((p) => p.id === String(body.preset_id ?? "")) ?? STAFF_PRESETS[0];
          const settings = setAccountStaff(acct.account.id, preset.id, Array.isArray(body.enabled) ? body.enabled : preset.enabled);
          return sendJson(res, 200, { settings, warnings: validateStaffSelection(settings.enabled).warnings });
        } catch (e) {
          return sendJson(res, 400, { error: "invalid", detail: (e as Error).message });
        }
      }
      const clientStaffMatch = url.pathname.match(/^\/api\/me\/clients\/(\d+)\/staff$/);
      if (clientStaffMatch) {
        const id = Number(clientStaffMatch[1]);
        const client = listClients(acct.account.id).find((c) => c.id === id);
        if (!client) return sendJson(res, 404, { error: "not_found", detail: "Клиент не найден" });
        if (req.method === "GET") return sendJson(res, 200, { settings: getClientStaff(acct.account.id, id) });
        if (req.method === "PUT") {
          if (acct.role === "viewer") return sendJson(res, 403, { error: "forbidden", detail: "Наблюдатель не меняет состав штата" });
          try {
            const body = await readJsonBody(req);
            const settings = setClientStaff(acct.account.id, id, String(body.preset_id ?? "custom"), Array.isArray(body.enabled) ? body.enabled : []);
            return sendJson(res, 200, { settings });
          } catch (e) {
            return sendJson(res, 400, { error: "invalid", detail: (e as Error).message });
          }
        }
      }
      if (url.pathname === "/api/me/activity" && req.method === "GET") {
        const raw = Number(url.searchParams.get("days") ?? 7);
        return sendJson(res, 200, personalActivity(acct.account.id, raw === 30 ? 30 : 7));
      }
      if (url.pathname === "/api/me/tasks" && req.method === "GET") {
        return sendJson(res, 200, { tasks: recentTaskRuns(acct.account.id, 5) });
      }
      if (url.pathname === "/api/me/clients" && req.method === "GET") {
        const clients = listClients(acct.account.id).map((c) => serializeClient(c));
        const activeId = getActiveClientId({ accountId: acct.account.id, chatId: user.id, threadId: 0 });
        return sendJson(res, 200, { clients, active_client_id: activeId ?? null });
      }
      if (url.pathname.match(/^\/api\/me\/clients\/(\d+)\/activate$/) && req.method === "POST") {
        if (acct.role === "viewer") return sendJson(res, 403, { error: "forbidden", detail: "Наблюдатель не переключает клиентов" });
        const clientId = Number(url.pathname.match(/^\/api\/me\/clients\/(\d+)\/activate$/)![1]);
        try {
          setActiveClient({ accountId: acct.account.id, chatId: user.id, threadId: 0 }, clientId);
          const c = getClientById(acct.account.id, clientId);
          return sendJson(res, 200, { ok: true, active_client_id: clientId, name: c?.name ?? "" });
        } catch (e) {
          return sendJson(res, 400, { error: "invalid", detail: (e as Error).message });
        }
      }
      if (url.pathname === "/api/me/clients" && req.method === "POST") {
        if (acct.role === "viewer") return sendJson(res, 403, { error: "forbidden", detail: "Наблюдатель не создаёт клиентов" });
        const body = await readJsonBody(req);
        try {
          const bodyName = String(body.name ?? "").trim();
          const d = validateDossier({ ...body, name: bodyName || "Новый клиент" }, undefined, { requireCore: false });
          const maxRow = getDb().prepare("SELECT COALESCE(MAX(id), 0) AS m FROM clients").get() as { m: number };
          const created = upsertClient({ accountId: acct.account.id, chatId: 0, threadId: -(Number(maxRow.m) + 1) }, d, user.id);
          return sendJson(res, 201, { client: serializeClient(created) });
        } catch (e) {
          return sendJson(res, 400, { error: "invalid", detail: (e as Error).message });
        }
      }
      if (url.pathname === "/api/me/clients/competitors" && req.method === "POST") {
        const body = await readJsonBody(req);
        const candidates = await discoverCompetitors({ name: String(body.name ?? ""), business: String(body.business ?? ""), region: String(body.region ?? ""), site: String(body.site ?? "") });
        return sendJson(res, 200, { candidates });
      }
      if (url.pathname === "/api/me/clients/prefill" && req.method === "POST") {
        if (acct.role === "viewer") return sendJson(res, 403, { error: "forbidden", detail: "Наблюдатель не создаёт клиентов" });
        const body = await readJsonBody(req);
        try {
          const result = await prefillDossier(String(body.query ?? ""));
          if (!result.ok) return sendJson(res, 400, { error: "invalid", detail: result.reason });
          return sendJson(res, 200, { ...result.payload, cached: result.cached });
        } catch (e) {
          return sendJson(res, 502, { error: "enrich_failed", detail: (e as Error).message });
        }
      }
      const meClientMatch = url.pathname.match(/^\/api\/me\/clients\/(\d+)$/);
      if (meClientMatch) {
        const id = Number(meClientMatch[1]);
        if (req.method === "PUT") {
          if (acct.role === "viewer") return sendJson(res, 403, { error: "forbidden", detail: "Наблюдатель не меняет досье" });
          try {
            const updated = updateClientById(acct.account.id, id, await readJsonBody(req), user.id);
            return sendJson(res, 200, { client: serializeClient(updated) });
          } catch (e) {
            const msg = (e as Error).message;
            return sendJson(res, msg === "Клиент не найден" ? 404 : 400, { error: msg === "Клиент не найден" ? "not_found" : "invalid", detail: msg });
          }
        }
        if (req.method === "DELETE") {
          if (acct.role !== "owner") return sendJson(res, 403, { error: "forbidden", detail: "Удаляет клиента только владелец аккаунта" });
          return sendJson(res, 200, { ok: deleteClientById(acct.account.id, id) });
        }
      }
      if (url.pathname === "/api/me/onboarding" && req.method === "GET") {
        return sendJson(res, 200, onboardingData(acct.account.id));
      }
      if (url.pathname === "/api/me/account" && req.method === "GET") {
        return sendJson(res, 200, { account: { id: acct.account.id, name: acct.account.name, plan: acct.account.plan, role: acct.role }, accounts: acct.memberships.map((m) => ({ id: m.account.id, name: m.account.name, plan: m.account.plan, role: m.role })), members: listMembers(acct.account.id), groups: listGroups(acct.account.id) });
      }
      if (url.pathname === "/api/me/account/active" && req.method === "PUT") {
        const body = await readJsonBody(req);
        const target = Number(body.account_id);
        if (!target || !setActiveAccount(user.id, target)) return sendJson(res, 403, { error: "forbidden", detail: "Нет активного доступа к этому аккаунту" });
        return sendJson(res, 200, { ok: true, account_id: target });
      }
      const memberMatch = url.pathname.match(/^\/api\/me\/account\/members\/(\d+)$/);
      if (memberMatch && req.method === "PUT") {
        const body = await readJsonBody(req);
        const status = body.status === "disabled" ? "disabled" : "active";
        if (!setMemberStatus(acct.account.id, user.id, Number(memberMatch[1]), status)) return sendJson(res, 403, { error: "forbidden", detail: "Менять участников может только владелец аккаунта" });
        return sendJson(res, 200, { ok: true, members: listMembers(acct.account.id) });
      }
      // Старые смешанные эндпоинты удалены: данные только через /api/me/* и /api/admin/*.

      // ---------- личные настройки: доступны любому авторизованному ----------
      if (url.pathname === "/api/me/settings" && req.method === "GET") {
        return sendJson(res, 200, { settings: getUserSettings(user.id, user.first_name), is_owner: isOwner(user) });
      }
      if (url.pathname === "/api/me/settings" && req.method === "PUT") {
        try {
          return sendJson(res, 200, { ok: true, settings: updateUserSettings(user.id, await readJsonBody(req), user.first_name) });
        } catch (e) {
          return sendJson(res, 400, { error: "invalid", detail: (e as Error).message });
        }
      }

      // ---------- глобальные настройки: только владелец/админ ----------
      if (url.pathname.startsWith("/api/admin/") && !isOwner(user)) {
        return sendJson(res, 403, { error: "forbidden", detail: "Это настройки владельца проекта" });
      }

      // ---------- админка владельца: всё техническое только здесь ----------
      // Здоровье моделей: источник правды для «Системы → Модели». Читаем из БД, а не из памяти
      // вкладки: после перезагрузки статусы остаются на месте.
      if (url.pathname === "/api/admin/models/health" && req.method === "GET") {
        return sendJson(res, 200, {
          l1: readHealth("L1"),
          l2: readHealth("L2"),
          job: checkJob(),
          pool: poolTargets().map((t) => ({ model: t.model, host: t.host, key: Boolean(t.key_env && process.env[t.key_env]) })),
        });
      }
      if (url.pathname === "/api/admin/models/check" && req.method === "POST") {
        const body = await readJsonBody(req);
        const level = body.level === "L2" ? "L2" : "L1";
        const only = Array.isArray(body.models) ? body.models.map(String) : undefined;
        let targets: Target[] | undefined;
        if (only?.length) {
          // Проверять можно и модель из каталога, ещё не добавленную в пул.
          const known = poolTargets();
          const outside = only.filter((k) => !known.some((t) => `${t.model}@${t.host}` === k || t.model === k));
          if (outside.length) {
            const rows = await catalogRows(false);
            targets = [...known, ...rows
              .filter((r) => outside.includes(`${r.model}@${r.host}`))
              .map((r) => ({ model: r.model, host: r.host, base_url: r.base_url, key_env: r.key_env }))];
          }
        }
        return sendJson(res, 200, { job: startCheckJob(level, only, targets) });
      }
      if (url.pathname === "/api/admin/dashboard" && req.method === "GET") {
        const d = dashboardData();
        const models = await slotsOverview().catch(() => [] as string[]);
        return sendJson(res, 200, { ...d, models });
      }
      if (url.pathname === "/api/admin/usage" && req.method === "GET") {
        const raw = Number(url.searchParams.get("days") ?? 7);
        const days = raw === 1 || raw === 30 ? raw : 7;
        return sendJson(res, 200, usageSummary(days));
      }
      if (url.pathname === "/api/admin/staff" && req.method === "GET") {
        return sendJson(res, 200, { employees: staffData() });
      }
      // Состояние моделей для пульта качества: что на паузе, почему и до когда; рейтинг слотов.
      if (url.pathname === "/api/admin/models" && req.method === "GET") {
        const cfg = loadModels();
        const ranking = loadRanking();
        const health = healthSnapshot();
        const byKey = new Map(health.map((h) => [h.key, h]));
        const slots = Object.entries(cfg.slots).map(([slot, list]) => ({
          slot,
          order: applyRanking(sortedEntries(cfg, slot), slot, ranking, (e) => modelKey(e.model, e.base_url), (e) => e.priority).map((e) => {
            const key = modelKey(e.model, e.base_url);
            const h = byKey.get(e.base_url + "|" + e.model);
            return { model: e.model, host: key.split("@")[1], priority: e.priority, blocked: h?.blocked ?? false, kind: h?.state.lastKind ?? null, until: h?.state.downUntil ?? 0, fails: h?.state.fails ?? 0 };
          }),
        }));
        return sendJson(res, 200, { ranking: ranking ? { generatedAt: ranking.generatedAt, source: ranking.source } : null, slots });
      }
      if (url.pathname === "/api/admin/quality" && req.method === "GET") {
        const state = runState();
        const run = latestRun();
        return sendJson(res, 200, {
          ...state,
          available: onekeyPerModel(),
          run: run
            ? {
                label: run.label,
                date: run.date,
                tasks: run.tasks ?? [],
                judgeModel: run.judgeModel ?? null,
                summary: run.summary ?? [],
                cells: (run.cells ?? []).map((c) => ({ model: c.model, task: c.task, total: c.total, seconds: c.seconds, error: c.error ?? null })),
              }
            : null,
        });
      }
      if (url.pathname === "/api/admin/quality/run" && req.method === "POST") {
        const body = (await readJsonBody(req).catch(() => ({}))) as { models?: unknown; unbounded?: unknown };
        const picked = Array.isArray(body.models) ? body.models.map(String) : [];
        // На время тестов ограничения сняты (режим «потолок»); явный unbounded:false возвращает поставку.
        const started = startRun({ ...(picked.length ? { models: picked } : {}), unbounded: body.unbounded !== false });
        if (!started.ok) return sendJson(res, 409, { error: "busy", detail: started.reason });
        return sendJson(res, 200, { label: started.label });
      }
      if (url.pathname === "/api/admin/quality/stop" && req.method === "POST") {
        const stopped = stopRun();
        if (!stopped.ok) return sendJson(res, 409, { error: "idle", detail: stopped.reason });
        return sendJson(res, 200, { ok: true, label: stopped.label });
      }
      if (url.pathname === "/api/admin/quality/apply" && req.method === "POST") {
        const body = await readJsonBody(req);
        const applied = applyRun(String(body.label ?? ""));
        if (!applied.ok) return sendJson(res, 400, { error: "invalid", detail: applied.reason });
        return sendJson(res, 200, { order: applied.order, changed: applied.changed });
      }
      if (url.pathname === "/api/admin/app/licenses" && req.method === "GET") {
        return sendJson(res, 200, listLicenseOverview());
      }
      if (url.pathname === "/api/admin/app/licenses/generate" && req.method === "POST") {
        try {
          const body = await readJsonBody(req);
          const created = generateLicenseCode({ ...body, actor: `tg:${user.id}` });
          return sendJson(res, 201, created);
        } catch (err) {
          if (err instanceof AppLicenseError) return sendJson(res, err.status, { error: err.code });
          throw err;
        }
      }
      const adminLicenseRevoke = /^\/api\/admin\/app\/licenses\/(\d+)\/revoke$/.exec(url.pathname);
      if (adminLicenseRevoke && req.method === "POST") {
        try {
          const body: Record<string, unknown> = await readJsonBody(req).catch(() => ({}));
          const revoked = revokeLicenseCode(
            Number(adminLicenseRevoke[1]),
            `tg:${user.id}`,
            typeof body.reason === "string" ? body.reason : "",
          );
          return sendJson(res, 200, revoked);
        } catch (err) {
          if (err instanceof AppLicenseError) return sendJson(res, err.status, { error: err.code });
          throw err;
        }
      }
      if (url.pathname === "/api/admin/clients" && req.method === "GET") {
        return sendJson(res, 200, { clients: dashboardData().clients });
      }
      if (url.pathname === "/api/admin/diagnostics" && req.method === "GET") {
        const a = loadAccess();
        return sendJson(res, 200, {
          version: APP_VERSION,
          commit: BUILD_COMMIT,
          started_at: STARTED_AT,
          bots: loadArmy().bots.map((b) => ({ id: b.id, username: b.username, role: b.role, commands: b.commands })),
          access: { mode: a.mode, allowed_chats: a.allowed_chats.length, admin_count: a.admin_users.length },
          owner_id: ownerId(),
        });
      }
      if (url.pathname === "/api/settings" || url.pathname === "/api/cache/clear" || url.pathname === "/api/limits/reset" || url.pathname === "/api/models/probe") {
        return sendJson(res, 403, { error: "forbidden", detail: "Этот адрес устарел или доступен только владельцу" });
      }
      if (url.pathname === "/api/admin/settings" && req.method === "GET") {
        const s = getSettings();
        const storedAccess = getStoredSection("access");
        const a = loadAccess();
        const db = getDb();
        const cacheRow = db.prepare("SELECT COUNT(*) AS n FROM cache WHERE expires_at > ?").get(Date.now()) as { n: number };
        return sendJson(res, 200, {
          settings: {
            limits: s.limits,
            access: {
              mode: storedAccess?.mode ?? a.mode,
              allowed_chats: storedAccess?.allowed_chats ?? a.allowed_chats,
              admin_count: a.admin_users.length,
              beta_users: storedAccess?.beta_users ?? a.beta_users ?? [],
              beta_message: storedAccess?.beta_message ?? a.beta_message ?? "",
            },
            cache: s.cache,
            notify: s.notify,
            models: s.models,
          },
          meta: { models: modelsMeta(), cache_entries: cacheRow.n, owner_id: ownerId(), is_owner: isOwner(user) },
        });
      }
      if (url.pathname === "/api/admin/settings" && req.method === "PUT") {
        if (!isOwner(user)) return sendJson(res, 403, { error: "forbidden", detail: "Настройки меняет только владелец" });
        const body = await readJsonBody(req);
        try {
          return sendJson(res, 200, { ok: true, settings: updateSettings(body) });
        } catch (e) {
          return sendJson(res, 400, { error: "invalid", detail: (e as Error).message });
        }
      }
      if (url.pathname === "/api/admin/settings/reset" && req.method === "POST") {
        if (!isOwner(user)) return sendJson(res, 403, { error: "forbidden", detail: "Сброс настроек — только владельцу" });
        return sendJson(res, 200, { ok: true, settings: resetSettings() });
      }
      if (url.pathname === "/api/admin/search/status" && req.method === "GET") {
        return sendJson(res, 200, searchStatus());
      }
      if (url.pathname === "/api/admin/search/key" && req.method === "POST") {
        const body = await readJsonBody(req);
        try {
          saveSerperKey(String(body.key ?? ""));
          return sendJson(res, 200, { ok: true, status: searchStatus(), test: await testSearch() });
        } catch (e) {
          return sendJson(res, 400, { error: "invalid", detail: (e as Error).message });
        }
      }
      if (url.pathname === "/api/admin/search/test" && req.method === "POST") {
        return sendJson(res, 200, { ok: true, status: searchStatus(), test: await testSearch() });
      }
      if (url.pathname === "/api/admin/cache/clear" && req.method === "POST") {
        if (!isOwner(user)) return sendJson(res, 403, { error: "forbidden", detail: "Очистка кэша — только владельцу" });
        const r = getDb().prepare("DELETE FROM cache").run();
        return sendJson(res, 200, { ok: true, cleared: Number(r.changes ?? 0) });
      }
      if (url.pathname === "/api/admin/limits/reset" && req.method === "POST") {
        if (!isOwner(user)) return sendJson(res, 403, { error: "forbidden", detail: "Сброс счётчиков — только владельцу" });
        const r = getDb().prepare("DELETE FROM limits WHERE day = ?").run(todayStr());
        return sendJson(res, 200, { ok: true, reset: Number(r.changes ?? 0) });
      }
      // Проверка доступности — фоновым процессом: медленная модель отвечает дольше, чем живёт HTTP-запрос.
      if (url.pathname === "/api/admin/models/probe" && req.method === "POST") {
        if (!isOwner(user)) return sendJson(res, 403, { error: "forbidden", detail: "Проверка моделей — только владельцу" });
        const body = (await readJsonBody(req).catch(() => ({}))) as { models?: unknown };
        const picked = Array.isArray(body.models) ? body.models.map(String) : [];
        if (!picked.length) {
          const overview = await slotsOverview().catch((e) => [`ошибка: ${(e as Error).message}`]);
          return sendJson(res, 200, { ok: true, overview });
        }
        const started = startProbe(picked);
        if (!started.ok) return sendJson(res, 409, { error: "busy", detail: started.reason });
        return sendJson(res, 200, { ok: true, label: started.label });
      }
      if (url.pathname === "/api/admin/models/probe" && req.method === "GET") {
        if (!isOwner(user)) return sendJson(res, 403, { error: "forbidden", detail: "Проверка моделей — только владельцу" });
        const label = url.searchParams.get("label") ?? undefined;
        return sendJson(res, 200, probeState(Date.now, label ?? undefined));
      }
      if (url.pathname === "/api/admin/models/catalog" && req.method === "GET") {
        if (!isOwner(user)) return sendJson(res, 403, { error: "forbidden", detail: "Каталог моделей — только владельцу" });
        const refresh = url.searchParams.get("refresh") === "1";
        const providers = await providerCatalog(refresh);
        const rows = await catalogRows(false);
        const l1 = new Map(readHealth("L1").map((r) => [`${r.model}@${r.host}`, r]));
        return sendJson(res, 200, {
          providers: providers.map((p) => ({ id: p.id, name: p.name, host: hostOf(p.base_url), enabled: p.enabled, has_key: p.has_key, ms: p.ms, error: p.error ?? null, count: p.models.length })),
          rows: rows.map((r) => {
            const h = l1.get(`${r.model}@${r.host}`);
            return { model: r.model, host: r.host, in_pool: r.in_pool, status: h?.status ?? null, checked_at: h?.checked_at ?? null };
          }),
        });
      }
      if (url.pathname === "/api/admin/models/add" && req.method === "POST") {
        if (!isOwner(user)) return sendJson(res, 403, { error: "forbidden", detail: "Реестр — только владельцу" });
        const body = await readJsonBody(req);
        const items = Array.isArray(body.items) ? body.items.map((x: { model?: unknown; host?: unknown }) => ({ model: String(x.model ?? ""), host: String(x.host ?? "") })).filter((x: { model: string; host: string }) => x.model && x.host) : [];
        if (!items.length) return sendJson(res, 400, { error: "invalid", detail: "Пустой список моделей" });
        // В пул попадает только та модель, чья доступность подтверждена L1 (ok или limit).
        const l1 = new Map(readHealth("L1").map((r) => [`${r.model}@${r.host}`, r]));
        const unchecked = items.filter((it: { model: string; host: string }) => {
          const st = l1.get(`${it.model}@${it.host}`)?.status;
          return st !== "ok" && st !== "limit";
        });
        if (unchecked.length) {
          return sendJson(res, 400, { error: "invalid", detail: "Сначала проверьте доступность (L1): " + unchecked.map((x: { model: string; host: string }) => `${x.model}@${x.host}`).join(", ") });
        }
        const result = addToRegistry(items, Array.isArray(body.slots) ? body.slots.map(String) : undefined);
        return sendJson(res, 200, { ok: true, ...result });
      }

      // ---------- досье клиентов: только админка владельца платформы ----------
      const clientMatch = url.pathname.match(/^\/api\/admin\/clients\/(\d+)$/);
      if (clientMatch) {
        const id = Number(clientMatch[1]);
        const existing = listAllClients().find((c) => c.id === id);
        if (!existing) return sendJson(res, 404, { error: "not_found", detail: "Клиент не найден" });
        if (req.method === "PUT") {
          try {
            const updated = updateClientById(existing.account_id ?? 0, id, await readJsonBody(req), user.id);
            return sendJson(res, 200, { ok: true, client: serializeClient(updated, true) });
          } catch (e) {
            return sendJson(res, 400, { error: "invalid", detail: (e as Error).message });
          }
        }
        if (req.method === "DELETE") {
          return sendJson(res, 200, { ok: deleteClientById(existing.account_id ?? 0, id) });
        }
      }
      return sendJson(res, 404, { error: "not_found" });
    } catch (e) {
      return sendJson(res, 500, { error: "internal", detail: (e as Error).message });
    }
  });
  server.listen(port, process.env.MINIAPP_HOST ?? "127.0.0.1", () => console.log(`[miniapp] Пульт слушает 127.0.0.1:${port} (WebApp у Тимлида)`));
  server.on("error", (e) => console.error(`[miniapp] ${(e as Error).message}`));
  return server;
}
