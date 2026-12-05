// Каталог сотрудников и гибкие цепочки /goal.
// Личность сотрудника — запись каталога (persona, slot, requires, conflicts, chain_cost),
// а не обязательно отдельный Telegram-бот. Физических ботов остаётся 4-6,
// каталог может расти без новых токенов BotFather.
// Жёсткие правила качества проверяются кодом, а не надеждой на план менеджера:
// активный состав аккаунта — до 8, одна цепочка /goal — до 4 исполнителей.
import { getDb } from "./db.ts";

export const STAFF_LIMITS = { maxActive: 8, maxChain: 4 } as const;

export interface ChainCost { seconds: number; tokens: number; }

export interface StaffRole {
  id: string; // id команды-исполнителя в COMMANDS (analyze, cluster, brief, smm, ...)
  title: string;
  does: string;
  command: string;
  slot: string;
  requires: string[]; // роли, которые обязаны идти раньше в той же цепочке
  conflicts: string[]; // роли, несовместимые в одном активном составе
  chain_cost: ChainCost; // оценка одного шага: время и токены
  always_on?: boolean; // невидимые проходы качества (редактор, фактчек) — не выключаются
  available: boolean; // false — роль в каталоге, но ещё не реализована как исполнитель
  tier: "free" | "paid";
}

export const STAFF_CATALOG: StaffRole[] = [
  { id: "analyze", title: "SEO-аналитик", does: "Разбор страницы конкурента: мета, заголовки, рекомендации", command: "/analyze", slot: "research", requires: [], conflicts: [], chain_cost: { seconds: 60, tokens: 8000 }, available: true, tier: "free" },
  { id: "cluster", title: "Кластеризатор", does: "Кластеры ключей по интенту и структура страниц", command: "/cluster", slot: "writing", requires: [], conflicts: [], chain_cost: { seconds: 70, tokens: 9000 }, available: true, tier: "free" },
  { id: "brief", title: "Брифёр", does: "Готовое ТЗ копирайтеру по теме или товару", command: "/brief", slot: "writing", requires: [], conflicts: [], chain_cost: { seconds: 90, tokens: 12000 }, available: true, tier: "free" },
  { id: "smm", title: "SMM-контент", does: "Контент-план и посты под площадки клиента: рубрики, хуки, CTA", command: "/smm", slot: "writing", requires: [], conflicts: [], chain_cost: { seconds: 80, tokens: 10000 }, available: true, tier: "free" },
  { id: "copywriter", title: "Копирайтер", does: "Готовый текст по брифу: статья, лендинг, карточка товара", command: "/write", slot: "writing", requires: ["brief"], conflicts: [], chain_cost: { seconds: 120, tokens: 16000 }, available: false, tier: "paid" },
];

export interface StaffPreset { id: string; title: string; hint: string; enabled: string[]; }

export const STAFF_PRESETS: StaffPreset[] = [
  { id: "seo", title: "SEO-продвижение", hint: "Анализ, семантика и ТЗ под поисковый трафик", enabled: ["analyze", "cluster", "brief"] },
  { id: "content", title: "Контент-завод", hint: "ТЗ и соцсети: статьи плюс распределение в площадки", enabled: ["brief", "smm"] },
  { id: "social", title: "Соцсети", hint: "Контент-план, рубрики и посты под площадки клиента", enabled: ["smm", "brief"] },
  { id: "full", title: "Полный штат", hint: "Все доступные сотрудники бесплатного ядра", enabled: ["analyze", "cluster", "brief", "smm"] },
];

export function staffRole(id: string): StaffRole | undefined {
  return STAFF_CATALOG.find((r) => r.id === id);
}

export function defaultEnabled(): string[] {
  // Дефолт сохраняет текущее поведение прода: три проверенных исполнителя.
  return ["analyze", "cluster", "brief"];
}

export interface SelectionCheck { ok: boolean; errors: string[]; warnings: string[]; enabled: string[]; }

/** Проверка активного состава: лимит 8, только доступные роли, конфликты, зависимости состава. */
export function validateStaffSelection(input: unknown): SelectionCheck {
  const errors: string[] = [];
  const warnings: string[] = [];
  const raw = Array.isArray(input) ? input.map((x) => String(x)) : [];
  const enabled: string[] = [];
  for (const id of raw) {
    const role = staffRole(id);
    if (!role) { errors.push(`Неизвестный сотрудник: ${id}`); continue; }
    if (!role.available) { errors.push(`${role.title} ещё не запущен и не включается в состав`); continue; }
    if (!enabled.includes(id)) enabled.push(id);
  }
  if (enabled.length > STAFF_LIMITS.maxActive) errors.push(`Активный состав — максимум ${STAFF_LIMITS.maxActive} сотрудников, выбрано ${enabled.length}`);
  if (enabled.length === 0) errors.push("Состав пуст: включи хотя бы одного сотрудника");
  for (const id of enabled) {
    const role = staffRole(id)!;
    for (const c of role.conflicts) if (enabled.includes(c)) errors.push(`${role.title} конфликтует с ${staffRole(c)?.title ?? c}`);
    for (const req of role.requires) if (!enabled.includes(req)) warnings.push(`${role.title} работает по брифу: в цепочку автоматически встанет ${staffRole(req)?.title ?? req}`);
  }
  return { ok: errors.length === 0, errors, warnings, enabled };
}

export interface PlanStep { employee: string; arg: string; why?: string; }
export interface PlanCheck { ok: boolean; errors: string[]; plan: PlanStep[]; estimate: ChainCost; }

/**
 * Валидатор плана /goal. Правила:
 * - исполнитель входит в активный состав аккаунта/клиента;
 * - шагов не больше maxChain (4);
 * - requires роли стоят раньше в той же цепочке — недостающий шаг вставляется кодом, а не отбрасывается;
 * - оценка времени и токенов считается по chain_cost и возвращается вызывающему коду.
 */
export function validatePlan(plan: PlanStep[], enabled: string[]): PlanCheck {
  const errors: string[] = [];
  const active = new Set(enabled);
  const out: PlanStep[] = [];
  const seen = new Set<string>();
  for (const step of plan) {
    const role = staffRole(step.employee);
    if (!role || !role.available) { errors.push(`Исполнитель ${step.employee} недоступен`); continue; }
    if (!active.has(step.employee)) { errors.push(`${role.title} выключен в составе — шаг пропущен`); continue; }
    for (const req of role.requires) {
      if (!seen.has(req) && active.has(req)) {
        out.push({ employee: req, arg: step.arg, why: `автоматически: требуется для ${role.title}` });
        seen.add(req);
      }
    }
    if (!seen.has(step.employee)) { out.push(step); seen.add(step.employee); }
  }
  if (out.length > STAFF_LIMITS.maxChain) errors.push(`Цепочка длиннее ${STAFF_LIMITS.maxChain} шагов: ${out.length}. Сократи состав или разбей цель на две`);
  const estimate = out.reduce((acc, s) => { const c = staffRole(s.employee)?.chain_cost ?? { seconds: 0, tokens: 0 }; return { seconds: acc.seconds + c.seconds, tokens: acc.tokens + c.tokens }; }, { seconds: 0, tokens: 0 });
  return { ok: errors.length === 0 && out.length > 0, errors, plan: out.slice(0, STAFF_LIMITS.maxChain), estimate };
}

export interface StaffSettings { preset_id: string; enabled: string[]; }

function readStaff(scope: "account" | "client", accountId: number, clientId: number): StaffSettings | null {
  const row = getDb().prepare("SELECT preset_id, enabled_json FROM staff_settings WHERE scope = ? AND account_id = ? AND client_id = ?").get(scope, accountId, clientId) as { preset_id: string; enabled_json: string } | undefined;
  if (!row) return null;
  try { return { preset_id: row.preset_id, enabled: JSON.parse(row.enabled_json) as string[] }; } catch { return null; }
}

function writeStaff(scope: "account" | "client", accountId: number, clientId: number, s: StaffSettings): void {
  getDb().prepare("INSERT INTO staff_settings (scope, account_id, client_id, preset_id, enabled_json, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(scope, account_id, client_id) DO UPDATE SET preset_id = excluded.preset_id, enabled_json = excluded.enabled_json, updated_at = excluded.updated_at").run(scope, accountId, clientId, s.preset_id, JSON.stringify(s.enabled), Date.now());
}

export function getAccountStaff(accountId: number): StaffSettings {
  return readStaff("account", accountId, 0) ?? { preset_id: "seo", enabled: defaultEnabled() };
}

export function setAccountStaff(accountId: number, presetId: string, enabled: string[]): StaffSettings {
  const check = validateStaffSelection(enabled);
  if (!check.ok) throw new Error(check.errors.join("; "));
  const s = { preset_id: presetId, enabled: check.enabled };
  writeStaff("account", accountId, 0, s);
  return s;
}

/** Состав клиента: свой пресет поверх аккаунта; нет своего — наследуется аккаунт. */
export function getClientStaff(accountId: number, clientId: number): StaffSettings {
  return readStaff("client", accountId, clientId) ?? getAccountStaff(accountId);
}

export function setClientStaff(accountId: number, clientId: number, presetId: string, enabled: string[]): StaffSettings {
  const check = validateStaffSelection(enabled);
  if (!check.ok) throw new Error(check.errors.join("; "));
  const s = { preset_id: presetId, enabled: check.enabled };
  writeStaff("client", accountId, clientId, s);
  return s;
}
