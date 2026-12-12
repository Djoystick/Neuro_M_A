// /client — быстрый инструмент досье: черновик одной строкой и правка полей.
// Обучение и полная форма досье — в пульте (TMA). Опроса из вопросов в боте больше нет.
import { getClientByKey, resolveActiveClient, listClients, setActiveClient, updateClientById, upsertClient, ensureDraftClient, validateDossier, dossierCompleteness, DOSSIER_LABELS, DOSSIER_LIMITS, type ClientDossier } from "../clients.ts";
import type { ThreadContext } from "../context.ts";

const EDIT_HINT = "Полная форма — в пульте: Клиенты → карточка клиента. Здесь быстро: /client Название — услуги; поле: /client Конкуренты: Имя | vk.com/группа | чем отличается";
const NOTE_KEYS = /^(цены|цена|адрес)/;

function showDossier(c: ClientDossier): string {
  const lines = ["Досье этой темы:", `Клиент: ${c.name || "—"}`, `Бизнес: ${c.business || "—"}`];
  if (c.region) lines.push(`География: ${c.region}`);
  if (c.site) lines.push(`Сайт: ${c.site}`);
  if (c.contacts) lines.push(`Контакты: ${c.contacts}`);
  lines.push(`Тон: ${c.tone}`);
  if (c.competitors) lines.push(`Конкуренты: ${c.competitors}`);
  if (c.notes) lines.push(`Примечания: ${c.notes}`);
  const comp = dossierCompleteness(c);
  lines.push(`Заполнено: ${comp.filled}/${comp.total}${comp.missing.length ? ` · не хватает: ${comp.missing.join(", ")}` : ""}`);
  return `${lines.join("\n")}\n\n${EDIT_HINT}`;
}

function savedText(d: ClientDossier): string {
  const comp = dossierCompleteness(d);
  const next = comp.missing.length ? `\nДозаполнить в пульте: не хватает — ${comp.missing.join(", ")}.` : "";
  return `💾 Досье сохранено: ${d.name} — ${d.business}.\nТеперь /brief, /analyze, /cluster и /goal в этой теме работают с этим контекстом.${next}\n${EDIT_HINT}`;
}

/** «Название — чем занимается», «Название: услуги» или «Название, услуги». */
export function parseFreeform(text: string): { name: string; business: string } | null {
  const t = text.trim().replace(/\s+/g, " ");
  const m = t.match(/^(.{2,80}?)\s*(?:\s[—–-]\s|:\s|,\s)\s*(.{3,})$/);
  if (!m) return null;
  const name = m[1].trim().replace(/^[«"]|[»"]$/g, "");
  const business = m[2].trim();
  if (!name || !business) return null;
  return { name: name.slice(0, DOSSIER_LIMITS.name), business: business.slice(0, DOSSIER_LIMITS.business) };
}

/** Поля «Ключ: значение». Сайт и контакты — отдельные поля досье, а не примечания. */
export function parseClientInput(input: string, existing?: ClientDossier): Partial<ClientDossier> | null {
  const out: Partial<ClientDossier> = {};
  const extra: string[] = [];
  const contactAdds: string[] = [];
  const competitorLines: string[] = [];
  let competitorOpen = false;
  for (const line of input.split("\n")) {
    const m = line.match(/^\s*([А-Яа-яЁёA-Za-z]+)\s*[:\-]\s*(.+)$/);
    if (competitorOpen && !m) { competitorLines.push(line.trim()); continue; }
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    competitorOpen = key.startsWith("конкурент");
    if (key.startsWith("клиент") || key.startsWith("назван") || key.startsWith("компан")) out.name = val;
    else if (key.startsWith("бизнес") || key.startsWith("услуг")) out.business = val;
    else if (key.startsWith("гео") || key.startsWith("регион") || key.startsWith("город")) out.region = val;
    else if (key.startsWith("сайт") || key === "url" || key.startsWith("домен")) out.site = val;
    else if (key.startsWith("контакт")) out.contacts = val;
    else if (key.startsWith("телефон") || key.startsWith("тел") || key.startsWith("почта") || key === "email") contactAdds.push(`${m[1]}: ${val}`);
    else if (key.startsWith("тон")) out.tone = val;
    else if (key.startsWith("примеч") || key.startsWith("замет")) out.notes = val;
    else if (key.startsWith("конкурент")) competitorLines.push(val);
    else if (NOTE_KEYS.test(key)) extra.push(`${m[1]}: ${val}`);
  }
  if (competitorLines.length) {
    const base = out.competitors ?? existing?.competitors ?? "";
    out.competitors = [base, ...competitorLines].filter(Boolean).join("\n").slice(0, DOSSIER_LIMITS.competitors);
  }
  if (contactAdds.length) {
    const base = out.contacts ?? existing?.contacts ?? "";
    out.contacts = [base, ...contactAdds.filter((e) => !base.includes(e))].filter(Boolean).join("; ");
  }
  if (extra.length) {
    const base = out.notes ?? existing?.notes ?? "";
    out.notes = [base, ...extra.filter((e) => !base.includes(e))].filter(Boolean).join("; ").slice(0, DOSSIER_LIMITS.notes);
  }
  if (Object.keys(out).length === 0) return null;
  if (!existing && (!out.name || !out.business)) return null;
  return out;
}

function saveMerged(ctx: ThreadContext, patch: Partial<ClientDossier>, cur?: ClientDossier): ClientDossier {
  const candidate = {
    name: patch.name ?? cur?.name ?? "",
    business: patch.business ?? cur?.business ?? "",
    region: patch.region ?? cur?.region ?? "",
    site: patch.site ?? cur?.site ?? "",
    contacts: patch.contacts ?? cur?.contacts ?? "",
    tone: patch.tone ?? cur?.tone ?? "",
    notes: patch.notes ?? cur?.notes ?? "",
    competitors: patch.competitors ?? cur?.competitors ?? "",
  };
  const d = validateDossier(candidate, cur, { requireCore: false });
  return cur?.id ? updateClientById(ctx.accountId, cur.id, d, ctx.userId) : upsertClient(ctx, d, ctx.userId);
}

/** Результат /client: текст и, при выборе клиента, inline-клавиатура переключения. */
export interface ClientCommandResult { text: string; keyboard?: Array<Array<{ text: string; callback: string }>> }

export async function runClient(ctx: ThreadContext, input: string): Promise<ClientCommandResult | string> {
  const text = input.trim();
  const cur = resolveActiveClient(ctx);
  const switchMatch = text.match(/^(?:смени|сменить|выбрать|выбор|switch)(?:\s+(\d+))?$/i) || (text === "смена" ? [text, "1"] : null);
  if (switchMatch) {
    const clients = listClients(ctx.accountId).filter((c) => c.name && c.name !== "Новый клиент" && c.name !== "Мой первый клиент");
    if (!clients.length) return "Пока нет ни одного клиента. Создай: /client Название — чем занимается";
    const pageSize = 8;
    const pages = Math.max(1, Math.ceil(clients.length / pageSize));
    const page = Math.min(pages, Math.max(1, Number(switchMatch[1] ?? 1)));
    const currentId = cur?.id;
    const keyboard: Array<Array<{ text: string; callback: string }>> = clients.slice((page - 1) * pageSize, page * pageSize).map((c) => [{ text: `${c.id === currentId ? "✓ " : ""}${c.name}`.slice(0, 60), callback: `acl:${c.id}` }]);
    if (pages > 1) keyboard.push([{ text: page > 1 ? "← Назад" : "·", callback: page > 1 ? `aclp:${page - 1}` : "aclp:noop" }, { text: `${page}/${pages}`, callback: "aclp:noop" }, { text: page < pages ? "Вперёд →" : "·", callback: page < pages ? `aclp:${page + 1}` : "aclp:noop" }]);
    return { text: `Выбери клиента${cur ? ` (сейчас: ${cur.name})` : ""}: · ${page}/${pages}`, keyboard };
  }
  if (!text) {
    if (cur?.business) return showDossier(cur);
    const draft = cur ?? ensureDraftClient(ctx, "Новый клиент", ctx.userId);
    const nameNote = draft.name && draft.name !== "Новый клиент" ? `: «${draft.name}»` : "";
    return `Черновик досье создан${nameNote}.\nЗаполни его в пульте: Клиенты → карточка клиента. Там все поля с подсказками и счётчиками.\nБыстрый вариант здесь: /client Название — чем занимается`;
  }
  if (/^(cancel|отмена)$/i.test(text)) return "Ок, досье не трогаю. Полная форма — в пульте: /pult";
  if (/^(reset|заново|сначала)$/i.test(text)) {
    return "Заполнить заново можно в пульте: Клиенты → карточка → «Заполнить заново». Старое досье сохранится, пока не нажмёшь «Сохранить».\nЗдесь можно перезаписать одной строкой: /client Название — услуги";
  }
  const labeled = parseClientInput(text, cur);
  if (labeled) {
    try {
      const saved = saveMerged(ctx, labeled, cur);
      if (!cur?.business) return savedText(saved);
      const changed = Object.keys(labeled).map((k) => DOSSIER_LABELS[k] ?? k).join(", ");
      return `💾 Обновил досье: ${changed}.\n\n${showDossier(saved)}`;
    } catch (e) {
      return `⚠️ ${(e as Error).message}`;
    }
  }
  if (!cur?.business) {
    const who = parseFreeform(text);
    if (who) {
      try {
        return savedText(saveMerged(ctx, who, cur));
      } catch (e) {
        return `⚠️ ${(e as Error).message}`;
      }
    }
    if (!cur) return "Не понял формат. Напиши одной строкой: /client Название — чем занимается\nИли открой пульт: там форма досье с подсказками.";
  }
  const base = cur ?? ensureDraftClient(ctx, "Новый клиент", ctx.userId);
  const notes = [base.notes, text].filter(Boolean).join("; ").slice(0, DOSSIER_LIMITS.notes);
  try {
    saveMerged(ctx, { notes }, base);
  } catch (e) {
    return `⚠️ ${(e as Error).message}`;
  }
  return `💾 Добавил в примечания досье: «${text.slice(0, 200)}».\n${EDIT_HINT}`;
}
