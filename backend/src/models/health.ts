// Состояние здоровья моделей: классы отказов, паузы, «самовосстановление».
//
// Зачем: раньше любая ошибка считалась одинаковой смертью модели на 60 секунд.
// Из-за этого 429 (лимит частоты) выключал живую модель, а 403 (модель закрыта для ключа)
// проверялся заново каждые 60 с, зря тратя запросы. Здесь отказ получает класс и свою паузу,
// а после паузы модель автоматически снова участвует в выборе — «оживёт» без вмешательства.
//
// Состояние живёт в памяти процесса: перезапуск = свежие пробы. Этого достаточно,
// потому что источник правды всё равно рантайм-проверка, а не исторический файл.

export type FailKind = "rate_limit" | "overload" | "timeout" | "auth" | "missing" | "empty" | "unknown";

export interface HealthState {
  /** Сколько значимых отказов подряд (429 не считается — это не смерть). */
  fails: number;
  /** До какого времени модель не выбирается первой. */
  downUntil: number;
  /** Последний успешный ответ. */
  lastOk: number;
  lastKind?: FailKind;
  lastErr?: string;
}

const states = new Map<string, HealthState>();
// Карантин по итогам L1-проверки: две неудачи подряд — модель уходит из ротации
// на 10 минут; успешный L1 снимает карантин сразу («самовосстановление»).
const CHECK_QUARANTINE_MS = 10 * 60_000;
const checkPauses = new Map<string, { fails: number; until: number }>();
export function applyCheckStatus(key: string, alive: boolean, now = Date.now()): void {
  if (alive) {
    checkPauses.delete(key);
    return;
  }
  const cur = checkPauses.get(key) ?? { fails: 0, until: 0 };
  cur.fails += 1;
  if (cur.fails >= 2) cur.until = now + CHECK_QUARANTINE_MS;
  checkPauses.set(key, cur);
}
export function checkQuarantinedUntil(key: string): number {
  return checkPauses.get(key)?.until ?? 0;
}
const state = (key: string): HealthState => {
  let s = states.get(key);
  if (!s) {
    s = { fails: 0, downUntil: 0, lastOk: 0 };
    states.set(key, s);
  }
  return s;
};

/** Паузы после N значимых отказов: 1 мин, 5 мин, 15 мин, дальше 30 мин. */
const BACKOFF_MS = [60_000, 300_000, 900_000, 1_800_000];
/** 429 — не смерть: короткая пауза, счётчик отказов не растёт. */
export const RATE_LIMIT_PAUSE_MS = 60_000;
/** Модель закрыта для ключа (403) или исчезла из каталога (404/«модель не найдена») — редкая проба. */
export const UNAVAILABLE_PAUSE_MS = 30 * 60_000;

export function classifyFail(message: string): FailKind {
  const m = message.toLowerCase();
  if (/429|слишком много запросов|rate limit|too many requests/.test(m)) return "rate_limit";
  if (/401|403|invalid api key|unauthorized|forbidden|недоступна для .*ключ|модель недоступна|нет ключа/.test(m)) return "auth";
  if (/404|model not found|модель не найдена|нет такой модели|слишком длинный|prompt is too long/.test(m)) return "missing";
  if (/таймаут|timeout|aborted|etimedout|econnreset|сокет/.test(m)) return "timeout";
  if (/5\d\d|overload|перегруз|no available|нет рабочих каналов|отказ провайдера/.test(m)) return "overload";
  if (/пустой ответ|пустой content|бюджет .*токенов/.test(m)) return "empty";
  return "unknown";
}

/** Успешный ответ: модель снова в строю, счётчик обнулён. */
export function recordOk(key: string, now = Date.now()): void {
  const s = state(key);
  s.fails = 0;
  s.downUntil = 0;
  s.lastOk = now;
}

/** Отказ: класс определяет паузу. Возвращает класс и паузу для журнала. */
export function recordFail(
  key: string,
  message: string,
  now = Date.now(),
): { kind: FailKind; downUntil: number; fails: number } {
  const s = state(key);
  const kind = classifyFail(message);
  s.lastKind = kind;
  s.lastErr = message.slice(0, 200);
  if (kind === "rate_limit") {
    s.downUntil = now + RATE_LIMIT_PAUSE_MS;
  } else if (kind === "auth" || kind === "missing") {
    s.downUntil = now + UNAVAILABLE_PAUSE_MS;
  } else {
    s.fails += 1;
    const pause = BACKOFF_MS[Math.min(s.fails, BACKOFF_MS.length) - 1];
    s.downUntil = now + pause;
  }
  return { kind, downUntil: s.downUntil, fails: s.fails };
}

/** Модель на паузе прямо сейчас. */
export function isBlocked(key: string, now = Date.now()): boolean {
  return state(key).downUntil > now || checkQuarantinedUntil(key) > now;
}

/** Состояние одной модели (для админки и журнала). */
export function healthOf(key: string): Readonly<HealthState> {
  return { ...state(key) };
}

/** Снимок всех известных моделей: ключ -> состояние. */
export function healthSnapshot(): Array<{ key: string; state: Readonly<HealthState>; blocked: boolean }> {
  const now = Date.now();
  const keys = new Set([...states.keys(), ...checkPauses.keys()]);
  return [...keys].map((key) => ({ key, state: { ...state(key) }, blocked: isBlocked(key, now) }));
}

/** Сброс состояния (тесты и ручное «разблокировать» из админки). */
export function resetHealth(key?: string): void {
  if (key) { states.delete(key); checkPauses.delete(key); }
  else { states.clear(); checkPauses.clear(); }
}

/**
 * Порядок выбора: сначала не заблокированные по качеству, затем заблокированные по качеству.
 * Заблокированные не выкидываются: если все живые откажут, задача обязана дойти до них
 * (после паузы они и есть кандидаты на «оживление»).
 */
export function orderByHealth<T>(list: T[], keyOf: (item: T) => string, prioOf: (item: T) => number, now = Date.now()): T[] {
  const live = list.filter((i) => !isBlocked(keyOf(i), now)).sort((a, b) => prioOf(a) - prioOf(b));
  const blocked = list.filter((i) => isBlocked(keyOf(i), now)).sort((a, b) => prioOf(a) - prioOf(b));
  return [...live, ...blocked];
}
