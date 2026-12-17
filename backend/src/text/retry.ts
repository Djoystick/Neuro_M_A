// Долгая генерация упирается в таймаут шлюза: один запрос длиннее ~120 с обрывается
// (HTTP 524 от Cloudflare, не наша настройка). Поэтому на таймауте повторяем с урезанным
// бюджетом — лучше неполный раздел, чем ошибка задачи целиком.
import { chat } from "../llm.ts";

export const isTimeoutError = (e: unknown): boolean => /таймаут|\b50[4]|\b52[04]\b/i.test((e as Error)?.message ?? "");

export async function chatRetry(
  slot: string,
  system: string,
  user: string,
  opts: { maxTokens?: number; temperature?: number } = {},
): Promise<string> {
  try {
    return await chat(slot, system, user, opts);
  } catch (e) {
    if (!isTimeoutError(e)) throw e;
    const tight = { ...opts, maxTokens: Math.max(600, Math.round((opts.maxTokens ?? 2000) * 0.55)) };
    console.warn(`[llm] ${slot}: таймаут, повтор с бюджетом ${tight.maxTokens} токенов`);
    return await chat(slot, system, user, tight);
  }
}
