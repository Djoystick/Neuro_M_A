// LLM-клиент: ходит только через резолвер (OpenAI-совместимый endpoint).
// Провайдер под маской невидим; fallback перебирает список слота.
import { currentRequestContext, withRequestContext, type RequestContext } from "./request-context.ts";
import { apiKeyFor, probeRanked, entryKey, loadModels } from "./models/resolver.ts";
import { recordFail, recordOk, isBlocked } from "./models/health.ts";
import { cacheGet, cacheSet, cacheKey, logUsage } from "./db.ts";
import { getSettings } from "./settings.ts";
import { isUnbounded } from "./testing.ts";

/** TTL кэша ответов из настроек пульта (часы). */
function cacheTtlMs(): number {
  return Math.max(0, getSettings().cache.ttl_hours) * 60 * 60 * 1000;
}
import type { ModelEntry } from "./types.ts";

export interface ChatOpts {
  maxTokens?: number;
  temperature?: number;
}

export type UsageContext = RequestContext;
export const withUsageContext = withRequestContext;
export const currentUsageContext = currentRequestContext;

export async function chat(
  slot: string,
  system: string,
  user: string,
  opts: ChatOpts = {},
): Promise<string> {
  const ctx = currentRequestContext();
  // Рейтинг-опрос сначала: кэш ключуется по аккаунту и фактической модели, иначе ответ
  // одного аккаунта или старой модели после hot-swap мог попасть другому запросу.
  const list = await probeRanked(slot);
  if (list.length === 0) {
    throw new Error(`Слот «${slot}» не описан в config/models.yaml`);
  }

  // Один канал = один поставщик: параллельные вызовы упираются в его лимит («Все каналы под лимитом»)
  // и превращаются в таймауты. Сериализуем запросы процесса и держим паузу между ними.
  return llmSlots(async () => {
  const errors: string[] = [];
  // Повторы цепочки, если все модели отказали по временной причине: у шлюза отказы-заглушки
  // и таймауты идут пачками (перегрузка/анти-абуз), а через несколько секунд тот же запрос проходит.
  // Постоянные ошибки (нет ключа, HTTP 400/401) не повторяем — это не лечится паузой.
  const transient = (e: string) => /отказ провайдера|таймаут|HTTP (429|5\d\d)|пустой ответ модели|бюджет .* токенов/.test(e);
  const RETRY_DELAYS_MS = [REFUSAL_RETRY_MS, 20_000];
  for (let pass = 0; pass <= RETRY_DELAYS_MS.length; pass++) {
    if (pass > 0) {
      const allTransient = errors.length > 0 && errors.every(transient);
      if (!allTransient) break;
      await new Promise((r) => setTimeout(r, RETRY_DELAYS_MS[pass - 1]));
      errors.length = 0;
    }
    for (let i = 0; i < list.length; i++) {
      const entry = list[i];
      const isLast = i === list.length - 1;
      // Модель с пределом размера промпта: на длинном запросе она всё равно уйдёт в таймаут,
      // поэтому не тратим время и сразу передаём следующей.
      // На стенде «потолок» предел промпта снят: иначе измеряем свой конфиг, а не модель.
      if (!isUnbounded() && entry.max_prompt_chars && system.length + user.length > entry.max_prompt_chars) {
        errors.push(`${entry.model}: промпт ${system.length + user.length} > лимита ${entry.max_prompt_chars}`);
        continue;
      }
      const key = apiKeyFor(entry);
      if (!key) {
        errors.push(`нет ключа (${entry.api_key_env ?? "не задан"}) для ${entry.base_url}`);
        continue;
      }
      const cKey = slot === "orchestration" || !ctx.accountId ? null : cacheKey({ accountId: ctx.accountId, model: entry.model, baseUrl: entry.base_url }, slot, system, user, opts.maxTokens, opts.temperature);
      if (cKey) {
        const hit = cacheGet(cKey);
        if (hit) { logUsage(slot, "cache", undefined, {}, true, ctx); return hit; }
      }
      try {
        const out = await callOnce(entry, key, slot, system, user, opts, isLast);
        // Отказ фильтра провайдера — не результат: пробуем следующую модель слота.
        if (isProviderRefusal(out)) {
          const msg = `${entry.model}: отказ провайдера вместо ответа`;
          recordFail(entryKey(entry), msg);
          errors.push(msg);
          continue;
        }
        recordOk(entryKey(entry));
        if (cKey) cacheSet(cKey, out, cacheTtlMs());
        return out;
      } catch (err) {
        const msg = `${entry.model}: ${(err as Error).message}`;
        // Класс отказа определяет паузу: 429 — минута без учёта «смерти», 403/404 — полчаса,
        // серия таймаутов — 1→5→15→30 мин. После паузы модель снова участвует в выборе.
        recordFail(entryKey(entry), msg);
        errors.push(msg);
      }
    }
  }
  throw new Error("LLM недоступен. " + errors.join("; "));
  });
}

// 0.9.6: мягкий порог 60 с — первая модель, не ответившая за 60 с, уступает место следующей по рейтингу.
// Жёсткие 120 с остаются только для последней модели слота: 60 с не хватало при латентности канала 2026-12-05,
// /brief умирал по aborted на всех моделях слота, если резать все попытки под 60 с.
const SOFT_TIMEOUT_MS = 120_000;
const HARD_TIMEOUT_MS = 180_000;

/** Пауза перед повтором цепочки после пачки отказов провайдера. */
const REFUSAL_RETRY_MS = 7_000;

/** Ответы-заглушки провайдера приходят как обычный content: это не ответ модели, а отказ фильтра. */
const PROVIDER_REFUSAL = /^(нейросеть не может обработать|не могу обработать|я не могу помочь|i can(?:no|')t help|i'?m sorry,? but i can)/i;

export function isProviderRefusal(text: string): boolean {
  return PROVIDER_REFUSAL.test(text.trim());
}

/** Потолок повтора при усечённом reasoning-ответе: выше — уже не экономия, а риск таймаута. */
const MAX_TOKENS_CAP = 8000;
interface ChatResponse {
  choices?: Array<{ finish_reason?: string; message?: { content?: string; reasoning_content?: string } }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
}

async function postChat(
  entry: ModelEntry,
  key: string,
  system: string,
  user: string,
  opts: ChatOpts,
  signal: AbortSignal,
): Promise<ChatResponse> {
  const res = await fetch(`${entry.base_url}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: entry.model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      // В режиме «потолок» max_tokens не передаём вовсе: провайдер отдаёт свой максимум модели.
      ...(opts.maxTokens != null || !isUnbounded() ? { max_tokens: opts.maxTokens ?? 1200 } : {}),
      temperature: opts.temperature ?? 0.7,
      // reasoning-модели: ограничиваем «раздумья», иначе латентность x10 и пустой content.
      // reformboss-семейство понимает thinking.type=disabled (замер: 2,5 с вместо 16 с, reasoning 0).
      ...(entry.no_thinking ? { thinking: { type: "disabled" } } : {}),
      ...(!entry.no_thinking && entry.model.includes("deepseek") ? { reasoning_effort: "low" } : {}),
    }),
    signal,
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`HTTP ${res.status} ${body.slice(0, 200)}`);
  }
  return (await res.json()) as ChatResponse;
}

async function callOnce(
  entry: ModelEntry,
  key: string,
  slot: string,
  system: string,
  user: string,
  opts: ChatOpts,
  isLast = false,
): Promise<string> {
  const started = Date.now();
  const timeoutMs = isLast ? HARD_TIMEOUT_MS : SOFT_TIMEOUT_MS;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    // 0.15.3: reasoning-модели (gemini-3.8-flash, claude-sonnet-5, gpt-5.6-sol и др.)
    // тратят max_tokens на reasoning_content, а content приходит пустым с
    // finish_reason=length. Раньше это выглядело как «пустой ответ модели» на всех
    // моделях слота сразу и валило /smm. Теперь — один повтор с увеличенным бюджетом.

    let maxTokens: number | undefined = opts.maxTokens ?? (isUnbounded() ? undefined : 1200);
    for (let attempt = 0; ; attempt++) {
      const data = await postChat(entry, key, system, user, { ...opts, maxTokens }, ctrl.signal);
      logUsage(slot, entry.model, entry.provider, data.usage ?? {}, false, currentUsageContext(), Date.now() - started);
      const choice = data.choices?.[0];
      const text = choice?.message?.content?.trim();
      if (text) return stripThinkingPreamble(text);
      const reasoningChars = choice?.message?.reasoning_content?.length ?? 0;
      const truncated = choice?.finish_reason === "length";
      if (truncated && attempt === 0 && (maxTokens ?? MAX_TOKENS_CAP) < MAX_TOKENS_CAP) {
        maxTokens = MAX_TOKENS_CAP; // сразу к потолку: 4000 тоже съедает reasoning, 8000 даёт finish=stop
        console.log(`[llm] ${slot} ${entry.model}: content пуст при finish_reason=length (reasoning ${reasoningChars} симв.) — повтор с max_tokens=${maxTokens}`);
        continue;
      }
      throw new Error(truncated ? `бюджет ${maxTokens} токенов ушёл на рассуждения (${reasoningChars} симв.), ответа нет` : "пустой ответ модели");
    }
  } catch (err) {
    const durationMs = Date.now() - started;
    // Неудачные попытки тоже пишем в usage_log (0 токенов, длительность есть) — иначе в 093a
    // было не видно, где именно сгорел brief на 433 с: в генерации, ожидании или fallback.
    logUsage(slot, entry.model, entry.provider, {}, false, currentUsageContext(), durationMs);
    const aborted = (err as Error).name === "AbortError";
    console.log(`[llm] ${slot} ${entry.model}: ошибка за ${(durationMs / 1000).toFixed(1)} с (промпт ${system.length + user.length} симв.): ${aborted ? `таймаут ${timeoutMs / 1000} с${isLast ? "" : " (мягкий, переход к следующей модели)"}` : (err as Error).message}`);
    throw aborted ? new Error(`таймаут ${timeoutMs / 1000} с`) : err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * У моделей класса reasoning (zminimax и т.п.) в content иногда попадает
 * черновик рассуждений (латиница) перед настоящим ответом. Отрезаем его:
 * если первый абзац почти без кириллицы и в тексте есть заголовок/кириллическая
 * строка — начинаем с неё.
 */
export function stripThinkingPreamble(text: string): string {
  // У reasoning-моделей (zminimax) черновик рассуждений иногда приклеен к ответу
  // без разрыва строк («...Let's answer in Russian.# ТЗ...»). Эвристика: первый
  // markdown-заголовок, за которым текст с кириллицей, а ДО него доминирует
  // латиница, — это начало ответа; всё до него отсекаем.
  for (const m of text.matchAll(/#/g)) {
    const at = m.index;
    if (at === 0) return text;
    const after = text.slice(at);
    if (!/^#[^\n]{3}/.test(after)) continue;
    const before = text.slice(0, at);
    const cyr = (before.match(/[А-Яа-яЁё]/g) ?? []).length;
    const lat = (before.match(/[A-Za-z]/g) ?? []).length;
    if (lat > 20 && cyr * 4 < lat) return after;
  }
  return text;
}

// Глобальная очередь LLM-запросов: только один активный вызов на процесс + пауза.
const LLM_GAP_MS = 250;
let llmQueue: Promise<unknown> = Promise.resolve();
function llmSlots<T>(fn: () => Promise<T>): Promise<T> {
  const run = llmQueue.then(async () => {
    try {
      return await fn();
    } finally {
      await new Promise((r) => setTimeout(r, LLM_GAP_MS));
    }
  });
  llmQueue = run.catch(() => undefined);
  return run as Promise<T>;
}

/** Для /status: резолвим каждый слот без реальных вызовов — только известное состояние здоровья. */
export async function slotsOverview(): Promise<string[]> {
  const cfg = loadModels();
  const out: string[] = [];
  for (const [slot, entries] of Object.entries(cfg.slots)) {
    for (const e of entries) {
      const healthy = !isBlocked(entryKey(e));
      out.push(`${slot} → ${e.model} @ ${e.base_url} [${healthy ? "ok" : "down"}]`);
    }
  }
  return out;
}
