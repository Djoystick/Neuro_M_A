// /client — досье клиента на тему. Память штата: все команды темы
// автоматически получают этот контекст (brief/analyze/cluster/goal).
import { setClient, getClient, getOnboarding, setOnboarding, type ClientDossier } from "../clients.ts";

const ONBOARDING_STEPS = [
  { field: "name", question: "1/5. Как называется клиент или компания? Например: Чек-Горит" },
  { field: "business", question: "2/5. Чем занимается бизнес? Услуги через запятую. Например: выездной автоэлектрик — диагностика, генераторы, стартеры, проводка" },
  { field: "region", question: "3/5. География работы? Город и радиус/города выезда. Напиши «-», если не важно" },
  { field: "tone", question: "4/5. Какой тон коммуникации нужен? Например: спокойный деловой, на «вы», конкретика и цены. Напиши «-» для делового по умолчанию" },
  { field: "notes", question: "5/5. Примечания: сайт, телефон, цены, ограничения — всё, что штат должен знать. Напиши «-», если пока пусто" },
] as const;

export function startOnboarding(threadId: number): string {
  setOnboarding(threadId, { step: 0, data: {} });
  return `Заполним досье клиента за 5 коротких вопросов — его будут читать все команды этой темы.\nОтмена в любой момент: /client cancel\n\n${ONBOARDING_STEPS[0].question}`;
}

export function continueOnboarding(threadId: number, answerRaw: string): string | null {
  const session = getOnboarding(threadId);
  if (!session) return null;
  const answer = answerRaw.trim();
  if (/^\/?(client\s+)?cancel$/i.test(answer) || answer === "отмена") { setOnboarding(threadId, null); return "Онбординг досье отменён. Досье не сохранено — начать заново: /client"; }
  const stepDef = ONBOARDING_STEPS[session.step];
  if (!stepDef) { setOnboarding(threadId, null); return null; }
  if (!answer && (stepDef.field === "name" || stepDef.field === "business")) return `Это обязательный вопрос.\n\n${stepDef.question}`;
  const value = answer === "-" ? "" : answer;
  const data = { ...session.data, [stepDef.field]: value } as Partial<ClientDossier>;
  const nextStep = session.step + 1;
  if (nextStep < ONBOARDING_STEPS.length) { setOnboarding(threadId, { step: nextStep, data }); return ONBOARDING_STEPS[nextStep].question; }
  setOnboarding(threadId, null);
  if (!data.name || !data.business) return "Не хватило обязательных полей (клиент и бизнес). Начать заново: /client";
  setClient(threadId, { name: data.name, business: data.business, region: data.region || "не указана", tone: data.tone || "деловой, на «вы»", notes: data.notes || undefined });
  return `💾 Досье сохранено: клиент ${data.name} — ${data.business}.\nТеперь /brief, /analyze, /cluster и /goal в этой теме работают с этим контекстом. Посмотреть или обновить: /client`;
}

const FIELDS = ["Клиент", "Бизнес", "География", "Тон", "Примечания"] as const;

export function parseClientInput(input: string): Partial<ClientDossier> | null {
  const out: Partial<ClientDossier> = {};
  for (const line of input.split("\n")) {
    const m = line.match(/^\s*([А-Яа-яЁёA-Za-z]+)\s*[:\-]\s*(.+)$/);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    if (key.startsWith("клиент")) out.name = val;
    else if (key.startsWith("бизнес") || key.startsWith("услуг")) out.business = val;
    else if (key.startsWith("гео")) out.region = val;
    else if (key.startsWith("тон")) out.tone = val;
    else if (key.startsWith("примеч") || key.startsWith("замет")) out.notes = val;
  }
  if (!out.name || !out.business) return null;
  return out;
}

export async function runClient(threadId: number, input: string): Promise<string> {
  if (!input.trim()) {
    const cur = getClient(threadId);
    if (!cur) return startOnboarding(threadId);
    return `Досье этой темы:\nКлиент: ${cur.name}\nБизнес: ${cur.business}\nГеография: ${cur.region}\nТон: ${cur.tone}${cur.notes ? `\nПримечания: ${cur.notes}` : ""}\n\n(обновить — /client с новыми полями)`;
  }
  if (input.trim().toLowerCase() === "cancel") { setOnboarding(threadId, null); return "Онбординг досье отменён."; }
  const parsed = parseClientInput(input);
  if (!parsed) {
    return `Не распознал обязательные поля «Клиент:» и «Бизнес:». Формат — как в /client без аргумента.`;
  }
  setClient(threadId, {
    name: parsed.name!,
    business: parsed.business!,
    region: parsed.region ?? "не указана",
    tone: parsed.tone ?? "деловой, на «вы»",
    notes: parsed.notes,
  });
  return `💾 Запомнил: клиент ${parsed.name} — ${parsed.business}. Все команды этой темы теперь работают с этим контекстом.`;
}
