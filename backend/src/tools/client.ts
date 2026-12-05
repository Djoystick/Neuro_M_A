// /client — досье клиента на тему (память штата): его читают /brief, /analyze, /cluster и /goal.
// 0.7.9: 3 вопроса вместо 5, ввод одной строкой, правка одного поля без повторного онбординга,
// сайт/телефон/цены — сразу в примечания; свободный текст при готовом досье дописывается в примечания.
import { setClient, getClient, getOnboarding, setOnboarding, type ClientDossier } from "../clients.ts";

const DEFAULT_TONE = "деловой, на «вы»";
const DEFAULT_REGION = "не указана";

const ONBOARDING_STEPS = [
  { field: "who", question: "1/3. Кто клиент и чем занимается? Одной строкой: «Название — услуги».\nНапример: Чек-Горит — выездной автоэлектрик: диагностика, генераторы, стартеры" },
  { field: "region", question: "2/3. Где работает? Город и радиус выезда. Напиши «-», если не важно" },
  { field: "notes", question: "3/3. Что ещё знать штату: сайт, телефон, цены, тон общения. Напиши «-», если пока нечего — дополнить можно в любой момент" },
] as const;

const FIELD_LABELS: Record<string, string> = { name: "клиент", business: "бизнес", region: "география", tone: "тон", notes: "примечания" };
const EDIT_HINT = "Поправить одно поле: /client География: Алчевск +35 км (поля: Клиент, Бизнес, География, Тон, Сайт, Телефон, Примечания). Заполнить заново: /client заново";
const NOTE_KEYS = /^(сайт|телефон|тел|цены|цена|адрес|контакт)/;

type Dossier = Omit<ClientDossier, "updated_at">;

function mergeDossier(existing: ClientDossier | undefined, patch: Partial<ClientDossier>): Dossier {
  return {
    name: patch.name ?? existing?.name ?? "",
    business: patch.business ?? existing?.business ?? "",
    region: patch.region ?? existing?.region ?? DEFAULT_REGION,
    tone: patch.tone ?? existing?.tone ?? DEFAULT_TONE,
    notes: patch.notes ?? existing?.notes,
  };
}

function showDossier(c: Dossier): string {
  const lines = ["Досье этой темы:", `Клиент: ${c.name}`, `Бизнес: ${c.business}`, `География: ${c.region}`, `Тон: ${c.tone}`];
  if (c.notes) lines.push(`Примечания: ${c.notes}`);
  return `${lines.join("\n")}\n\n${EDIT_HINT}`;
}

function savedText(d: Dossier): string {
  const geo = d.region && d.region !== DEFAULT_REGION ? `, ${d.region}` : "";
  const nextHint = d.region === DEFAULT_REGION ? "\nДобавь географию — штат будет точнее: /client География: город и радиус" : "";
  return `💾 Досье сохранено: ${d.name} — ${d.business}${geo}.\nТеперь /brief, /analyze, /cluster и /goal в этой теме работают с этим контекстом.${nextHint}\n${EDIT_HINT}`;
}

/** «Название — чем занимается», «Название: услуги» или «Название, услуги». */
export function parseFreeform(text: string): { name: string; business: string } | null {
  const t = text.trim().replace(/\s+/g, " ");
  const m = t.match(/^(.{2,80}?)\s*(?:\s[—–-]\s|:\s|,\s)\s*(.{3,})$/);
  if (!m) return null;
  const name = m[1].trim().replace(/^[«"]|[»"]$/g, "");
  const business = m[2].trim();
  if (!name || !business) return null;
  return { name: name.slice(0, 120), business: business.slice(0, 300) };
}

/** Поля «Ключ: значение». При готовом досье достаточно одного поля; для нового нужны клиент и бизнес. */
export function parseClientInput(input: string, existing?: ClientDossier): Partial<ClientDossier> | null {
  const out: Partial<ClientDossier> = {};
  const extra: string[] = [];
  for (const line of input.split("\n")) {
    const m = line.match(/^\s*([А-Яа-яЁёA-Za-z]+)\s*[:\-]\s*(.+)$/);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    if (key.startsWith("клиент") || key.startsWith("назван") || key.startsWith("компан")) out.name = val;
    else if (key.startsWith("бизнес") || key.startsWith("услуг")) out.business = val;
    else if (key.startsWith("гео") || key.startsWith("регион") || key.startsWith("город")) out.region = val;
    else if (key.startsWith("тон")) out.tone = val;
    else if (key.startsWith("примеч") || key.startsWith("замет")) out.notes = val;
    else if (NOTE_KEYS.test(key)) extra.push(`${m[1]}: ${val}`);
  }
  if (extra.length) {
    const base = out.notes ?? existing?.notes ?? "";
    out.notes = [base, ...extra.filter((e) => !base.includes(e))].filter(Boolean).join("; ").slice(0, 2000);
  }
  if (Object.keys(out).length === 0) return null;
  if (!existing && (!out.name || !out.business)) return null;
  return out;
}

export function startOnboarding(threadId: number): string {
  setOnboarding(threadId, { step: 0, data: {} });
  return `Заполним досье клиента за 3 коротких вопроса — его будут читать все команды этой темы.\nМожно и одним сообщением: /client Чек-Горит — автоэлектрик\nОтмена: /client cancel\n\n${ONBOARDING_STEPS[0].question}`;
}

export function continueOnboarding(threadId: number, answerRaw: string): string | null {
  const session = getOnboarding(threadId);
  if (!session) return null;
  const answer = answerRaw.trim();
  if (/^\/?(client\s+)?cancel$/i.test(answer) || /^отмена$/i.test(answer)) {
    setOnboarding(threadId, null);
    return "Ок, отменил. Досье не сохранено — начать заново: /client";
  }
  // Пользователь вставил досье целиком полями — сохраняем сразу, без оставшихся вопросов.
  const labeled = parseClientInput(answer);
  if (labeled) {
    setOnboarding(threadId, null);
    const d = mergeDossier(undefined, labeled);
    setClient(threadId, d);
    return savedText(d);
  }
  const stepDef = ONBOARDING_STEPS[session.step];
  if (!stepDef) { setOnboarding(threadId, null); return null; }
  const data = { ...session.data } as Partial<ClientDossier>;
  if (stepDef.field === "who") {
    const who = parseFreeform(answer);
    if (!who) return "Не понял, где название, а где услуги. Напиши так: «Название — чем занимается».\nНапример: Чек-Горит — выездной автоэлектрик";
    data.name = who.name;
    data.business = who.business;
  } else {
    const value = answer === "-" ? "" : answer;
    if (stepDef.field === "region") data.region = value;
    else data.notes = value;
  }
  const nextStep = session.step + 1;
  if (nextStep < ONBOARDING_STEPS.length) {
    setOnboarding(threadId, { step: nextStep, data });
    return ONBOARDING_STEPS[nextStep].question;
  }
  setOnboarding(threadId, null);
  if (!data.name || !data.business) return "Не хватило названия и услуг клиента. Начать заново: /client";
  const d = mergeDossier(undefined, { name: data.name, business: data.business, region: data.region || undefined, notes: data.notes || undefined });
  setClient(threadId, d);
  return savedText(d);
}

export async function runClient(threadId: number, input: string): Promise<string> {
  const text = input.trim();
  const cur = getClient(threadId);
  if (!text) return cur ? showDossier(cur) : startOnboarding(threadId);
  if (/^(cancel|отмена)$/i.test(text)) { setOnboarding(threadId, null); return "Онбординг досье отменён."; }
  if (/^(reset|заново|сначала)$/i.test(text)) return startOnboarding(threadId);

  const labeled = parseClientInput(text, cur);
  if (labeled) {
    const d = mergeDossier(cur, labeled);
    setClient(threadId, d);
    if (!cur) return savedText(d);
    const changed = Object.keys(labeled).map((k) => FIELD_LABELS[k] ?? k).join(", ");
    return `💾 Обновил досье: ${changed}.\n\n${showDossier(d)}`;
  }

  if (!cur) {
    const who = parseFreeform(text);
    if (!who) return "Не понял формат. Напиши одной строкой: /client Название — чем занимается\nИли просто /client — задам 3 коротких вопроса.";
    setOnboarding(threadId, null);
    const d = mergeDossier(undefined, who);
    setClient(threadId, d);
    return savedText(d);
  }

  // Досье уже есть, текст без полей — дописываем в примечания, ничего не теряя.
  const notes = [cur.notes, text].filter(Boolean).join("; ").slice(0, 2000);
  setClient(threadId, mergeDossier(cur, { notes }));
  return `💾 Добавил в примечания досье: «${text.slice(0, 200)}».\n${EDIT_HINT}`;
}
