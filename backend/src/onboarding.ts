// DM-онбординг 0.11.0: вход за 3 минуты — ссылка/название+город -> черновик досье.
// Черновик живёт в памяти по user_id до подтверждения; в БД попадает только после «Верно».
import { enrichDossier, type EnrichInput, type EnrichResult } from "./enrich.ts";

const drafts = new Map<number, EnrichResult>();

export function setDraft(userId: number, draft: EnrichResult): void { drafts.set(userId, draft); }
export function getDraft(userId: number): EnrichResult | undefined { return drafts.get(userId); }
export function clearDraft(userId: number): void { drafts.delete(userId); }

export function parseOnboardingInput(text: string): EnrichInput | null {
  const t = text.trim();
  if (!t || t.length > 200) return null;
  const urlM = t.match(/https?:\/\/[^\s]+/i);
  if (urlM) return { site: urlM[0] };
  const bare = t.match(/^(?:www\.)?[a-zа-яё0-9][a-zа-яё0-9-]{1,}\.[a-zа-яё]{2,}(?:\/\S*)?$/i);
  if (bare && !t.includes(" ")) return { site: bare[0] };
  const parts = t.split(",").map((s) => s.trim()).filter(Boolean);
  if (parts.length >= 2) return { name: parts[0], city: parts.slice(1).join(", ") };
  if (parts.length === 1 && parts[0].length >= 2) return { name: parts[0] };
  return null;
}

export async function buildDraft(input: EnrichInput): Promise<EnrichResult> {
  return enrichDossier(input);
}

export function formatDraft(r: EnrichResult): string {
  const d = r.dossier;
  const low = (k: string): string => {
    const v = (d as unknown as Record<string, string | undefined>)[k];
    return r.confidence[k] !== undefined && r.confidence[k] < 0.7 && v ? " [уточнить]" : "";
  };
  const lines = [
    "📋 Черновик досье — проверь, что я нашёл:",
    "",
    `Название: ${d.name || "—"}${low("name")}`,
    `Услуги: ${d.business || "—"}${low("business")}`,
    `География: ${d.region || "—"}${low("region")}`,
    `Сайт: ${d.site || "—"}`,
    `Контакты: ${d.contacts || "—"}${low("contacts")}`,
    `Площадки: ${d.smm_platforms || "—"}${low("smm_platforms")}`,
    ...(r.socials?.length ? ['', '🌐 Соцсети — что внутри:', ...(r.socials ?? []).flatMap((s) => [
      '• ' + s.platform + ': ' + (s.title || s.url) + (s.followers ? ' — ' + s.followers : ''),
      '  ' + s.url,
      ...(s.description ? ['  ' + s.description.slice(0, 600)] : []),
      ...(s.contacts ? ['  Контакты на странице: ' + s.contacts] : []),
      ...((s as { posts?: string[] }).posts?.length ? ['  Последние посты:', ...((s as { posts?: string[] }).posts ?? []).map((p) => '  — ' + p.slice(0, 200))] : []),
    ])] : []),
    d.notes ? `Примечания: ${d.notes}` : "",
    "",
    "Всё верно? Жми «Верно» — создам клиента и предложу первую цель.",
    "Если что-то не так — жми «Заново» и пришли ссылку/название ещё раз.",
  ].filter((l) => l !== "");
  return lines.join("\n");
}
