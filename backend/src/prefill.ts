// Черновик досье из одной строки: «ссылка на сайт» или «Название, Город».
// Тот же сборщик, что и онбординг бота (parseOnboardingInput + enrichDossier).
// В БД ничего не пишет: клиент появляется только после «Сохранить» в пульте.
import { buildDraft, parseOnboardingInput } from "./onboarding.ts";
import type { EnrichInput, EnrichResult } from "./enrich.ts";

export interface PrefillPayload {
  dossier: EnrichResult["dossier"];
  confidence: Record<string, number>;
  sources: string[];
  socials: EnrichResult["socials"];
}

export type DraftBuilder = (input: EnrichInput) => Promise<EnrichResult>;

export type PrefillResult = { ok: true; cached: boolean; payload: PrefillPayload } | { ok: false; reason: string };

const TTL_MS = 10 * 60_000;
const MAX_ENTRIES = 50;
const cache = new Map<string, { at: number; payload: PrefillPayload }>();

export function prefillCacheKey(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, " ");
}

function payloadOf(draft: EnrichResult): PrefillPayload {
  return { dossier: draft.dossier, confidence: draft.confidence ?? {}, sources: draft.sources ?? [], socials: draft.socials ?? [] };
}

function evictOldest(): void {
  if (cache.size <= MAX_ENTRIES) return;
  const ordered = [...cache.entries()].sort((a, b) => a[1].at - b[1].at);
  for (const [key] of ordered.slice(0, cache.size - MAX_ENTRIES)) cache.delete(key);
}

/** Сборка черновика: повтор той же строки в течение 10 минут берётся из кэша. */
export async function prefillDossier(text: string, opts: { build?: DraftBuilder; now?: () => number } = {}): Promise<PrefillResult> {
  const input = parseOnboardingInput(text);
  if (!input) return { ok: false, reason: "Пришли ссылку на сайт или «Название, Город»" };
  const now = opts.now ?? Date.now;
  const key = prefillCacheKey(text);
  const hit = cache.get(key);
  if (hit && now() - hit.at < TTL_MS) return { ok: true, cached: true, payload: hit.payload };
  const draft = await (opts.build ?? buildDraft)(input);
  const payload = payloadOf(draft);
  cache.set(key, { at: now(), payload });
  evictOldest();
  return { ok: true, cached: false, payload };
}
