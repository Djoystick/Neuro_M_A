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
  { id: "cluster", title: "Кластеризатор", does: "Кластеры ключей по интенту и структура страниц", command: "/cluster", slot: "writing", requires: [], conflicts: [], chain_cost: { seconds: 70, tokens: 9000 }, available: true, tier: "paid" },
  { id: "brief", title: "Брифёр", does: "Готовое ТЗ копирайтеру по теме или товару", command: "/brief", slot: "writing", requires: [], conflicts: [], chain_cost: { seconds: 90, tokens: 12000 }, available: true, tier: "free" },
  { id: "smm", title: "SMM-контент", does: "Контент-план и посты под площадки клиента: рубрики, хуки, CTA", command: "/smm", slot: "writing", requires: [], conflicts: [], chain_cost: { seconds: 80, tokens: 10000 }, available: true, tier: "paid" },
  { id: "copywriter", title: "Копирайтер", does: "Готовый текст по брифу: статья, лендинг, карточка товара", command: "/write", slot: "writing", requires: ["brief"], conflicts: [], chain_cost: { seconds: 120, tokens: 16000 }, available: true, tier: "paid" },
  { id: "compare", title: "Сравнение с конкурентами", does: "Стены ВК и сайты конкурентов: частота и темы постов, цены, CTA, что забрать", command: "/compare", slot: "research", requires: [], conflicts: [], chain_cost: { seconds: 20, tokens: 1500 }, available: true, tier: "free" },
];

export interface StaffPreset {
  id: string;
  title: string;
  hint: string;
  enabled: string[];
  // Пресет — это воркфлоу, а не просто набор включённых ботов:
  chain: string[]; // шаблон и порядок цепочки /goal для этого пресета
  deliverable: string; // что владелец получает на выходе одного /goal
  requires_dossier: string[]; // поля досье, без которых пресет деградирует
  manager_hint: string; // инструкция менеджеру-диспетчеру именно под этот воркфлоу
  goal_example: string; // пример цели под этот пресет для пульта и обучения
}

export const STAFF_PRESETS: StaffPreset[] = [
  { id: "seo", title: "SEO-продвижение", hint: "Сайт и поиск: разбор, семантика, ТЗ под трафик и звонки", enabled: ["analyze", "cluster", "brief"], chain: ["analyze", "cluster", "brief"], deliverable: "Разбор сайта, кластеры ключей и ТЗ на главную страницу", requires_dossier: ["site", "business", "region"], manager_hint: "Цель про сайт и поисковый трафик. Если в досье или цели есть сайт — analyze строго первым шагом. cluster строй по услугам и гео из досье, brief — на главную или самую денежную услугу.", goal_example: "Увеличить звонки с сайта в 2 раза за 2 месяца" },
  { id: "audit", title: "Аудит и главная", hint: "Быстрый вход: только разбор сайта и ТЗ на главную, без семантики", enabled: ["analyze", "brief"], chain: ["analyze", "brief"], deliverable: "Разбор сайта и ТЗ на переработку главной страницы", requires_dossier: ["site", "business"], manager_hint: "Цель — быстро понять, что не так с сайтом, и переписать главную. cluster НЕ ставь даже если просят ключи: семантика — отдельный пресет. brief пиши строго по находкам analyze.", goal_example: "Разобрать сайт и подготовить ТЗ на новую главную" },
  { id: "semantics", title: "Семантика и ТЗ", hint: "Без разбора сайта: кластеры по услугам и ТЗ на страницы услуг", enabled: ["cluster", "brief"], chain: ["cluster", "brief"], deliverable: "Кластеры ключей по услугам и ТЗ на приоритетную страницу", requires_dossier: ["business", "region"], manager_hint: "Сайта в работе нет или он не нужен. cluster — по услугам и гео из досье, ключи целиком, без разрезания фраз. brief — на страницу услуги с самым сильным транзакционным интентом.", goal_example: "Собрать семантику по услугам и ТЗ на страницу диагностики" },
  { id: "social", title: "Соцсети", hint: "Только соцсети: контент-план и посты, без SEO и без ТЗ", enabled: ["smm"], chain: ["smm"], deliverable: "Контент-план на 2 недели и 3 готовых поста под площадки клиента", requires_dossier: ["smm_platforms", "smm_topics", "smm_frequency", "contacts"], manager_hint: "Цель — только соцсети. Единственный шаг — smm. brief и cluster НЕ добавляй: ТЗ копирайтеру здесь не результат. arg для smm строй из рубрик и услуг досье.", goal_example: "Вести Telegram и ВК: план и посты на 2 недели" },
  { id: "content", title: "Контент-завод", hint: "Семантика → ТЗ на статью → посты-анонсы по этой же теме", enabled: ["cluster", "brief", "smm"], chain: ["cluster", "brief", "smm"], deliverable: "Кластер темы, ТЗ на статью и посты-анонсы под площадки", requires_dossier: ["business", "smm_platforms", "smm_topics"], manager_hint: "Конвейер одной темы: cluster даёт тему и ключи, brief — ТЗ на статью по этому кластеру, smm — посты-анонсы именно этой статьи, а не общий контент-план. arg каждого следующего шага опирай на результат предыдущего.", goal_example: "Запустить рубрику советов: тема, ТЗ на статью и посты-анонсы" },
  { id: "express", title: "Экспресс-аудит", hint: "Только разбор сайта: быстро найти, что теряет заявки", enabled: ["analyze"], chain: ["analyze"], deliverable: "Разбор страницы: интент, находки с цитатами и 3 приоритетных действия", requires_dossier: ["site", "business"], manager_hint: "Цель — только диагностика. Единственный шаг — analyze. cluster, brief и smm НЕ добавляй: семантика, ТЗ и посты — отдельные пресеты.", goal_example: "Быстро разобрать главную и понять, почему мало звонков" },
  { id: "keywords", title: "Семантика", hint: "Только кластеры: структура сайта и приоритеты страниц, без ТЗ", enabled: ["cluster"], chain: ["cluster"], deliverable: "Кластеры ключей по интенту и рекомендуемая структура страниц", requires_dossier: ["business", "region"], manager_hint: "Цель — только семантика и структура. Единственный шаг — cluster, ключи полными фразами по услугам и гео из досье. brief НЕ добавляй.", goal_example: "Собрать семантику по услугам и разложить по страницам" },
  { id: "page", title: "Одна страница", hint: "Только ТЗ: одна страница или статья, без разбора и семантики", enabled: ["brief"], chain: ["brief"], deliverable: "Одно ТЗ копирайтеру на страницу или статью по теме из цели", requires_dossier: ["business", "region"], manager_hint: "Цель — одно ТЗ по готовой теме. Единственный шаг — brief. Тему и угол бери из цели и досье, кластеры не выдумывай.", goal_example: "Нужно ТЗ на страницу ремонта стартеров" },
  { id: "diag-semantics", title: "Диагностика и семантика", hint: "Разбор сайта + кластеры: что чинить и под какие запросы строить страницы", enabled: ["analyze", "cluster"], chain: ["analyze", "cluster"], deliverable: "Разбор сайта и кластеры ключей под структуру после аудита", requires_dossier: ["site", "business", "region"], manager_hint: "analyze первым: его находки задают услуги и гео для cluster. brief и smm НЕ добавляй: ТЗ — следующий шаг отдельным пресетом.", goal_example: "Разобрать сайт и собрать семантику под новую структуру" },
  { id: "article", title: "Статья и анонсы", hint: "ТЗ на статью → посты-анонсы этой же статьи, без кластеризации", enabled: ["brief", "smm"], chain: ["brief", "smm"], deliverable: "ТЗ на статью и посты-анонсы именно этой статьи под площадки", requires_dossier: ["business", "smm_platforms", "smm_topics"], manager_hint: "Тема статьи уже задана целью. brief — ТЗ на неё, smm — только анонсы этой статьи, а не общий контент-план на 2 недели.", goal_example: "Статья про зимний запуск и анонсы в Telegram и ВК" },
  { id: "topics-social", title: "Семантика в соцсети", hint: "Кластеры поискового спроса → темы и посты для соцсетей, без статьи", enabled: ["cluster", "smm"], chain: ["cluster", "smm"], deliverable: "Кластеры тем из поиска и контент-план с постами по этим темам", requires_dossier: ["business", "region", "smm_platforms", "smm_topics"], manager_hint: "cluster даёт темы из реального спроса, smm превращает транзакционные и информационные кластеры в рубрики и посты. brief НЕ добавляй: статьи в этом воркфлоу нет.", goal_example: "Темы из поиска превратить в посты на 2 недели" },
  { id: "full", title: "Полный рост", hint: "Всё ядро одной целью: сайт, семантика, ТЗ и соцсети", enabled: ["analyze", "cluster", "brief", "smm"], chain: ["analyze", "cluster", "brief", "smm"], deliverable: "Разбор сайта, кластеры, ТЗ на главную и контент-план соцсетей", requires_dossier: ["site", "business", "region", "smm_platforms", "smm_topics"], manager_hint: "Максимальная цепочка из 4 шагов. analyze первым при наличии сайта, smm последним и только по темам из кластеров и брифа, а не из головы.", goal_example: "Комплексно поднять заявки: сайт, поиск и соцсети" },
  { id: "writing", title: "Готовый текст", hint: "Платный воркфлоу: ТЗ Брифёра → готовый текст Копирайтера по этому ТЗ", enabled: ["brief", "copywriter"], chain: ["brief", "copywriter"], deliverable: "ТЗ и готовый текст страницы или статьи по нему, готовый к публикации после проверки", requires_dossier: ["business", "region", "site"], manager_hint: "Цель требует ГОТОВЫЙ текст, а не только ТЗ. brief — первым шагом по теме из цели и досье, copywriter — строго по этому ТЗ: структура, семантика, объём и CTA берутся из брифа, факты — только из досье и материалов цепочки.", goal_example: "Написать готовый текст страницы выездной диагностики" },
  { id: "site-text", title: "Страница под ключ", hint: "Платный воркфлоу: разбор сайта → семантика → ТЗ → готовый текст главной страницы", enabled: ["analyze", "cluster", "brief", "copywriter"], chain: ["analyze", "cluster", "brief", "copywriter"], deliverable: "Разбор сайта, кластеры, ТЗ и готовый текст главной страницы по этому ТЗ", requires_dossier: ["site", "business", "region"], manager_hint: "Максимальный платный конвейер одной страницы. analyze первым при наличии сайта, cluster — по услугам и гео из находок, brief — ТЗ на главную, copywriter — финальный готовый текст строго по ТЗ и только на фактах досье и цепочки.", goal_example: "Переписать главную сайта под ключ: от разбора до готового текста" },
];

export function staffPreset(id: string): StaffPreset | undefined {
  return STAFF_PRESETS.find((p) => p.id === id);
}

/**
 * Порядок цепочки по пресету: план менеджера переупорядочивается под шаблон воркфлоу,
 * шаги вне шаблона пресета отбрасываются. Пресет, а не вкус модели, задаёт сценарий.
 */
export function applyPresetChain(plan: PlanStep[], presetId: string): PlanStep[] {
  const preset = staffPreset(presetId);
  if (!preset) return plan;
  const byEmployee = new Map(plan.map((s) => [s.employee, s]));
  return preset.chain.filter((id) => byEmployee.has(id)).map((id) => byEmployee.get(id)!);
}

export function staffRole(id: string): StaffRole | undefined {
  return STAFF_CATALOG.find((r) => r.id === id);
}

export function defaultEnabled(): string[] {
  // 0.9.7: free-ядро — analyze + brief; cluster и smm ушли в paid.
  return ["analyze", "brief"];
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
  return readStaff("account", accountId, 0) ?? { preset_id: "audit", enabled: defaultEnabled() };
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
