// Фасад новичка (0.13.0): одна точка входа поверх существующих команд.
// Здесь только чистая логика маршрутизации и рендера прозрачности;
// исполнение по-прежнему идёт через router.execute и цепочки /goal.
import type { TaskEventRow } from "./task-events.ts";

export type StarterTaskId = "competitor" | "calls" | "content";

export const STARTER_TASKS: Array<{ id: StarterTaskId; label: string; hint: string }> = [
  { id: "competitor", label: "🔍 Разобрать конкурента", hint: "один сайт: что работает и что перенять" },
  { id: "calls", label: "📞 Больше звонков и заявок", hint: "план роста обращений с сайта" },
  { id: "content", label: "📱 Контент на 2 недели", hint: "план и готовые посты под площадки" },
];

export interface RoutedTask {
  id: StarterTaskId | "custom";
  command: "analyze" | "goal" | "smm" | "brief" | "cluster" | "write" | "copywriter";
  arg: string;
  title: string;
}

const URL_RE = /https?:\/\/[^\s,;)"'<>]+/i;

/** Свободный текст новичка -> существующая команда. Никакой магии: выбор показывается до запуска. */
export function routeStarterIntent(text: string): RoutedTask {
  const t = text.trim();
  const url = t.match(URL_RE)?.[0];
  const low = t.toLowerCase();
  if (url && (/конкурент|разбер|анализ|сравн/.test(low) || t.replace(url, "").trim().length < 3)) {
    return { id: "competitor", command: "analyze", arg: url, title: "Разбор одного конкурента" };
  }
  if (/контент|пост|соцсет|smm|смм|телеграм|telegram|\bвк\b|рубрик/.test(low)) {
    return { id: "content", command: "smm", arg: t, title: "Контент-план и посты" };
  }
  if (/звонк|заявк|обращени|продаж|клиентов больше|больше клиентов/.test(low)) {
    return { id: "calls", command: "goal", arg: t, title: "Рост звонков и заявок" };
  }
  if (/страниц|стать|текст|\bтз\b|лендинг/.test(low)) {
    return { id: "custom", command: "brief", arg: t, title: "ТЗ на страницу или текст" };
  }
  return { id: "custom", command: "goal", arg: t, title: "Ваша задача" };
}

export function starterGoal(id: StarterTaskId): RoutedTask | null {
  if (id === "calls") return { id, command: "goal", arg: "увеличить количество звонков и заявок с сайта в 2 раза за 2 месяца", title: "Рост звонков и заявок" };
  if (id === "content") return { id, command: "smm", arg: "контент-план и готовые посты на 2 недели под площадки клиента из досье", title: "Контент на 2 недели" };
  return null; // competitor сначала просит ссылку на одного конкурента
}

export function formatTaskConfirmation(task: RoutedTask): string {
  const detail = task.command === "analyze" ? `\nСайт: ${task.arg}` : `\nЗадача: ${task.arg.slice(0, 180)}`;
  return `Делаю: ${task.title}.${detail}\n\nВсё верно?`;
}

const PLACEHOLDER_NAMES: Record<string, true> = { "мой первый клиент": true, "новый клиент": true, "клиент": true };

/** Досье готово к работе, когда есть настоящий бизнес, а не черновик из /start. */
export function isDossierReady(c: { name?: string; business?: string } | undefined | null): boolean {
  if (!c?.business?.trim()) return false;
  return !PLACEHOLDER_NAMES[(c.name ?? "").trim().toLowerCase()];
}

/** Голая ссылка/домен без пояснений: сайт бизнеса для досье, а не задача. */
export function isBareSiteInput(text: string): boolean {
  const t = text.trim();
  return /^https?:\/\/\S+$/i.test(t) || /^(?:www\.)?[a-zа-яё0-9][a-zа-яё0-9-]{1,}\.[a-zа-яё]{2,}(?:\/\S*)?$/i.test(t);
}

/** Первое сообщение новичка: задача, а не ссылка/название бизнеса. */
export function looksLikeTask(text: string): boolean {
  const t = text.trim();
  if (!t) return false;
  const low = t.toLowerCase();
  if (/конкурент|разбер|звонк|заявк|контент|пост|соцсет|smm|смм|страниц|стать|лендинг|больше клиентов|выйти в/.test(low)) return true;
  if (URL_RE.test(t)) return t.replace(URL_RE, "").trim().split(/\s+/).filter(Boolean).length >= 3;
  if (t.includes(",")) return false;
  return t.split(/\s+/).length >= 4;
}

/** Авто-подтверждение досье только при уверенных названии и услугах. */
export function shouldAutoConfirmDraft(d: { dossier: { name: string; business: string }; confidence: Record<string, number> }): boolean {
  if (!d.dossier.name.trim() || !d.dossier.business.trim()) return false;
  return (d.confidence.name ?? 1) >= 0.7 && (d.confidence.business ?? 1) >= 0.7;
}

// Ожидание следующего сообщения/подтверждения в личке Тимлида. Живёт в памяти,
// как черновик онбординга: рестарт просто попросит прислать задачу ещё раз.
export type PendingFacade =
  | { kind: "awaiting_competitor" }
  | { kind: "awaiting_custom" }
  | { kind: "awaiting_business"; task?: RoutedTask }
  | { kind: "confirm"; task: RoutedTask };

const pending = new Map<number, PendingFacade>();
export function setPendingFacade(userId: number, p: PendingFacade): void { pending.set(userId, p); }
export function getPendingFacade(userId: number): PendingFacade | undefined { return pending.get(userId); }
export function clearPendingFacade(userId: number): void { pending.delete(userId); }

const STEP_LABELS: Record<string, string> = {
  plan: "Составил план работы",
  analyze: "Изучил сайт и источники",
  cluster: "Сгруппировал запросы по намерению",
  brief: "Собрал ТЗ",
  smm: "Подготовил контент",
  research: "Собрал материалы сайта и темы",
  editor: "Проверил стиль и факты",
  posts: "Написал тексты публикаций",
  write: "Написал текст",
};

function stepLabel(e: TaskEventRow): string {
  return (e.step && STEP_LABELS[e.step]) || e.title || e.step || "Шаг выполнен";
}

/** Живой статус одного редактируемого сообщения: план и фактические шаги из task_events. */
export function formatLiveStatus(title: string, events: TaskEventRow[], clientName?: string): string {
  const plan = events.find((e) => e.step === "plan");
  const planned = Array.isArray(plan?.meta.steps) ? (plan.meta.steps as string[]) : [];
  const finalByStep = new Map<string, TaskEventRow>();
  for (const e of events) if (e.event === "task_step" && e.step && e.step !== "plan") finalByStep.set(e.step, e);
  const steps = planned.length ? planned : [...finalByStep.keys()];
  const lines = [`⏳ ${title}`, ...(clientName ? [`👤 Клиент: ${clientName}`] : []), ""];
  if (!steps.length) lines.push("● Собираю данные и готовлю результат");
  let currentShown = false;
  for (const step of steps) {
    const e = finalByStep.get(step);
    const label = e?.title ?? STEP_LABELS[step] ?? step;
    if (e?.status === "ok") lines.push(`✓ ${label}`);
    else if (e?.status === "failed") lines.push(`⚠ ${label} — не удалось, продолжаю с доступными данными`);
    else if (!currentShown) { lines.push(`● ${label}`); currentShown = true; }
    else lines.push(`○ ${label}`);
  }
  lines.push("", "Обычно занимает 1–3 минуты. Результат придёт сюда же.");
  return lines.join("\n");
}

/** Короткий аудит после результата: наблюдаемые шаги и источники, без моделей и токенов. */
export function formatHowResult(events: TaskEventRow[]): string {
  if (!events.length) return "";
  const lines: string[] = ["🧭 Как получен результат"];
  const plan = events.find((e) => e.step === "plan");
  if (plan) lines.push(`• План: ${(Array.isArray(plan.meta.steps) ? (plan.meta.steps as string[]) : []).map((s) => STEP_LABELS[s] ?? s).join(" → ")}`);
  const finalByStep = new Map<string, TaskEventRow>();
  for (const e of events) if (e.event === "task_step" && e.step && e.step !== "plan") finalByStep.set(e.step, e);
  for (const e of finalByStep.values()) {
    if (e.status === "failed") lines.push(`• ⚠ ${stepLabel(e)}: источник или шаг недоступен${e.summary ? ` (${e.summary.slice(0, 120)})` : ""}`);
    else if (e.status === "ok") lines.push(`• ✓ ${stepLabel(e)}`);
  }
  const enrich = events.find((e) => e.event === "enrich_ok");
  if (enrich) lines.push(`• ✓ Досье собрано из сайта и поиска: источников ${Number(enrich.meta.sources ?? 0)}, соцсетей ${Number(enrich.meta.socials ?? 0)}`);
  const sources = [...new Set(events.map((e) => e.source_url).filter(Boolean) as string[])].slice(0, 5);
  if (sources.length) lines.push(`• Источники: ${sources.join(", ")}`);
  const done = [...events].reverse().find((e) => e.event === "task_completed" || e.event === "enrich_ok");
  if (done?.duration_ms) lines.push(`• Время работы: ${Math.max(1, Math.round(done.duration_ms / 1000))} с`);
  lines.push("• Цифры без источника в отчёте помечены [подтвердить].");
  return lines.join("\n");
}
