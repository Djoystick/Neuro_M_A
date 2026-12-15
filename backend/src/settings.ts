// Настройки пульта: единый источник правды для лимитов, доступа, кэша, уведомлений
// и выбора моделей. Хранятся посекционно в SQLite (таблица settings), значения по
// умолчанию берутся из .env — настройка из пульта перекрывает переменную окружения.
import { getDb } from "./db.ts";
import { existsSync, readFileSync } from "node:fs";

export interface Settings {
  limits: { free_user_daily: number; global_daily_limit: number; goal_per_day: number; brief_per_day: number; user_tokens_daily: number; user_tokens_monthly: number; global_tokens_daily: number; global_tokens_monthly: number };
  access: { mode: "open" | "allowlist"; allowed_chats: number[]; admin_users: number[]; beta_users?: number[]; beta_message: string };
  cache: { ttl_hours: number };
  notify: { daily_report: boolean; time: string };
  models: { overrides: Record<string, string> };
}

export function defaultSettings(): Settings {
  let access: Settings["access"] = { mode: "open", allowed_chats: [], admin_users: [], beta_users: [], beta_message: "Доступ закрыт: идёт закрытая бета." };
  try {
    if (existsSync("config/access.json")) {
      const a = JSON.parse(readFileSync("config/access.json", "utf8")) as Partial<Settings["access"]>;
      if (a.mode === "open" || a.mode === "allowlist") access = { ...access, ...a };
    }
  } catch {
    // неисправный файл не должен останавливать backend
  }
  return {
    limits: {
      free_user_daily: Number(process.env.FREE_USER_DAILY ?? 15),
      global_daily_limit: Number(process.env.GLOBAL_DAILY_LIMIT ?? 300),
      goal_per_day: Number(process.env.GOAL_LIMIT_PER_DAY ?? 3),
      brief_per_day: Number(process.env.BRIEF_LIMIT_PER_DAY ?? 10),
      user_tokens_daily: Number(process.env.USER_TOKENS_DAILY ?? 60000),
      user_tokens_monthly: Number(process.env.USER_TOKENS_MONTHLY ?? 3000000),
      global_tokens_daily: Number(process.env.GLOBAL_TOKENS_DAILY ?? 1500000),
      global_tokens_monthly: Number(process.env.GLOBAL_TOKENS_MONTHLY ?? 1500000000),
    },
    access,
    cache: { ttl_hours: 24 },
    notify: { daily_report: false, time: "09:00" },
    models: { overrides: {} },
  };
}

type Section = keyof Settings;

let cache: { value: Settings; at: number } | null = null;
const CACHE_MS = 250;

function readStored(): Partial<Settings> {
  const rows = getDb().prepare("SELECT key, value FROM settings").all() as Array<{ key: string; value: string }>;
  const out: Record<string, unknown> = {};
  for (const r of rows) {
    try {
      out[r.key] = JSON.parse(r.value);
    } catch {
      // битую секцию игнорируем: пусть работает значение по умолчанию
    }
  }
  return out as Partial<Settings>;
}

function mergeSection<T extends object>(base: T, patch: unknown): T {
  if (!patch || typeof patch !== "object") return base;
  return { ...base, ...(patch as T) };
}

/** Секция, реально сохранённая в БД (без умолчаний). Нужна там, где умолчание не должно перекрывать файл. */
export function getStoredSection<K extends Section>(key: K): Settings[K] | null {
  const row = getDb().prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | undefined;
  if (!row) return null;
  try {
    return JSON.parse(row.value) as Settings[K];
  } catch {
    return null;
  }
}

export function getSettings(force = false): Settings {
  if (!force && cache && Date.now() - cache.at < CACHE_MS) return cache.value;
  const d = defaultSettings();
  const stored = readStored();
  const value: Settings = {
    limits: mergeSection(d.limits, stored.limits),
    access: mergeSection(d.access, stored.access),
    cache: mergeSection(d.cache, stored.cache),
    notify: mergeSection(d.notify, stored.notify),
    models: mergeSection(d.models, stored.models),
  };
  cache = { value, at: Date.now() };
  return value;
}

/** Проверка патча: возвращает нормализованный патч или бросает Error с текстом для человека. */
export function validateSettings(patch: unknown): Partial<Settings> {
  if (!patch || typeof patch !== "object") throw new Error("Ожидался объект настроек");
  const p = patch as Record<string, unknown>;
  const out: Partial<Settings> = {};
  const int = (v: unknown, min: number, max: number, name: string): number => {
    const n = Number(v);
    if (!Number.isFinite(n) || !Number.isInteger(n) || n < min || n > max) throw new Error(`${name}: нужно целое от ${min} до ${max}`);
    return n;
  };

  if (p.limits !== undefined) {
    const l = p.limits as Record<string, unknown>;
    const base = getSettings().limits;
    out.limits = {
      free_user_daily: l.free_user_daily === undefined ? base.free_user_daily : int(l.free_user_daily, 0, 10000, "Лимит на человека"),
      global_daily_limit: l.global_daily_limit === undefined ? base.global_daily_limit : int(l.global_daily_limit, 0, 100000, "Глобальный лимит"),
      goal_per_day: l.goal_per_day === undefined ? base.goal_per_day : int(l.goal_per_day, 0, 1000, "Лимит /goal"),
      brief_per_day: l.brief_per_day === undefined ? base.brief_per_day : int(l.brief_per_day, 0, 1000, "Лимит /brief"),
      user_tokens_daily: l.user_tokens_daily === undefined ? base.user_tokens_daily : int(l.user_tokens_daily, 0, 10000000, "Токены на человека в сутки"),
      user_tokens_monthly: l.user_tokens_monthly === undefined ? base.user_tokens_monthly : int(l.user_tokens_monthly, 0, 200000000, "Токены на человека в месяц"),
      global_tokens_daily: l.global_tokens_daily === undefined ? base.global_tokens_daily : int(l.global_tokens_daily, 0, 50000000, "Глобальные токены в сутки"),
      global_tokens_monthly: l.global_tokens_monthly === undefined ? base.global_tokens_monthly : int(l.global_tokens_monthly, 0, 2000000000, "Глобальные токены в месяц"),
    };
  }

  if (p.access !== undefined) {
    const a = p.access as Record<string, unknown>;
    const base = getSettings().access;
    const mode = a.mode === undefined ? base.mode : a.mode;
    if (mode !== "open" && mode !== "allowlist") throw new Error("Режим доступа: open или allowlist");
    const ids = (v: unknown, name: string): number[] => {
      if (v === undefined) return [];
      if (!Array.isArray(v)) throw new Error(`${name}: нужен список чисел`);
      return v.map((x) => {
        const n = Number(x);
        if (!Number.isInteger(n)) throw new Error(`${name}: «${String(x)}» не похоже на id`);
        return n;
      }).slice(0, 200);
    };
    out.access = {
      mode,
      allowed_chats: a.allowed_chats === undefined ? base.allowed_chats : ids(a.allowed_chats, "Разрешённые чаты"),
      admin_users: (() => {
        if (a.admin_users !== undefined) throw new Error("Список администраторов меняется только вручную владельцем на сервере");
        return base.admin_users;
      })(),
      beta_users: a.beta_users === undefined ? (base.beta_users ?? []) : ids(a.beta_users, "Личные доступы беты"),
      beta_message: a.beta_message === undefined ? base.beta_message : String(a.beta_message).slice(0, 400),
    };
  }

  if (p.cache !== undefined) {
    const c = p.cache as Record<string, unknown>;
    const base = getSettings().cache;
    out.cache = { ttl_hours: c.ttl_hours === undefined ? base.ttl_hours : int(c.ttl_hours, 0, 720, "TTL кэша, ч") };
  }

  if (p.notify !== undefined) {
    const n = p.notify as Record<string, unknown>;
    const base = getSettings().notify;
    const time = n.time === undefined ? base.time : String(n.time);
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error("Время отчёта: формат ЧЧ:ММ");
    out.notify = {
      daily_report: n.daily_report === undefined ? base.daily_report : Boolean(n.daily_report),
      time,
    };
  }

  if (p.models !== undefined) {
    const m = p.models as Record<string, unknown>;
    const base = getSettings().models;
    const ov = m.overrides === undefined ? base.overrides : m.overrides;
    if (!ov || typeof ov !== "object" || Array.isArray(ov)) throw new Error("Модели: нужен объект слот → модель");
    const clean: Record<string, string> = {};
    for (const [slot, model] of Object.entries(ov as Record<string, unknown>)) {
      if (!/^[a-z0-9_-]{1,32}$/i.test(slot)) throw new Error(`Слот «${slot}» не похож на имя слота`);
      clean[slot] = String(model).slice(0, 80);
    }
    out.models = { overrides: clean };
  }

  return out;
}

export function updateSettings(patch: unknown): Settings {
  const clean = validateSettings(patch);
  const db = getDb();
  for (const [section, value] of Object.entries(clean)) {
    db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(section as Section, JSON.stringify(value));
  }
  cache = null;
  return getSettings(true);
}

/** Сброс к значениям из .env. */
export function resetSettings(): Settings {
  getDb().prepare("DELETE FROM settings").run();
  cache = null;
  return getSettings(true);
}

/** Лимит из настроек; 0 — без ограничения. */
export function limitOrInfinity(value: number): number {
  return value <= 0 ? Number.MAX_SAFE_INTEGER : value;
}
// ---------------------------------------------------------------------------
// Личные настройки пользователя. Только то, что касается его самого: вид,
// уведомления, тема по умолчанию. Никаких лимитов, моделей и доступа —
// это глобальные настройки владельца, они в другой секции и другом эндпоинте.
// ---------------------------------------------------------------------------

export interface UserSettings {
  display_name: string;
  appearance: "system" | "light" | "dark";
  language: "ru" | "en";
  compact_mode: boolean;
  // Управление выдачей бота: пользователь сам выбирает глубину и шум результата.
  result_detail: "short" | "full";
  show_how: boolean;
  report_file: boolean;
}

export function defaultUserSettings(firstName?: string): UserSettings {
  return {
    display_name: (firstName ?? "").slice(0, 60),
    appearance: "system",
    language: "ru",
    compact_mode: false,
    result_detail: "short",
    show_how: true,
    report_file: true,
  };
}

export function getUserSettings(userId: number, firstName?: string): UserSettings {
  const row = getDb().prepare("SELECT value FROM user_settings WHERE user_id = ?").get(userId) as { value: string } | undefined;
  const base = defaultUserSettings(firstName);
  if (!row) return base;
  try {
    const parsed = JSON.parse(row.value) as Partial<UserSettings>;
    // Миграция старых персональных полей: наружу отдаём только whitelisted UI prefs.
    return {
      display_name: typeof parsed.display_name === "string" ? parsed.display_name.slice(0, 60) : base.display_name,
      appearance: parsed.appearance === "light" || parsed.appearance === "dark" ? parsed.appearance : "system",
      language: parsed.language === "en" ? "en" : "ru",
      compact_mode: parsed.compact_mode === true,
      result_detail: parsed.result_detail === "full" ? "full" : "short",
      show_how: parsed.show_how !== false,
      report_file: parsed.report_file !== false,
    };
  } catch {
    return base;
  }
}

export function validateUserSettings(patch: unknown): Partial<UserSettings> {
  if (!patch || typeof patch !== "object") throw new Error("Ожидался объект настроек");
  const p = patch as Record<string, unknown>;
  const allowed = new Set(["display_name", "appearance", "language", "compact_mode", "result_detail", "show_how", "report_file"]);
  for (const key of Object.keys(p)) {
    if (!allowed.has(key)) throw new Error(`Поле «${key}» нельзя менять в личных настройках`);
  }
  const out: Partial<UserSettings> = {};
  if (p.display_name !== undefined) {
    const name = String(p.display_name).trim();
    if (name.length > 60) throw new Error("Имя: максимум 60 символов");
    out.display_name = name;
  }
  if (p.appearance !== undefined) {
    const v = String(p.appearance);
    if (v !== "system" && v !== "light" && v !== "dark") throw new Error("Оформление: system, light или dark");
    out.appearance = v;
  }
  if (p.language !== undefined) {
    const v = String(p.language);
    if (v !== "ru" && v !== "en") throw new Error("Язык: ru или en");
    out.language = v;
  }
  if (p.compact_mode !== undefined) out.compact_mode = Boolean(p.compact_mode);
  if (p.result_detail !== undefined) {
    const v = String(p.result_detail);
    if (v !== "short" && v !== "full") throw new Error("Выдача результата: short или full");
    out.result_detail = v;
  }
  if (p.show_how !== undefined) out.show_how = Boolean(p.show_how);
  if (p.report_file !== undefined) out.report_file = Boolean(p.report_file);
  return out;
}

export function updateUserSettings(userId: number, patch: unknown, firstName?: string): UserSettings {
  const clean = validateUserSettings(patch);
  const next = { ...getUserSettings(userId, firstName), ...clean };
  getDb().prepare("INSERT INTO user_settings (user_id, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
    .run(userId, JSON.stringify(next), Date.now());
  return next;
}
