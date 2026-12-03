// /client — досье клиента на тему. Память штата: все команды темы
// автоматически получают этот контекст (brief/analyze/cluster/goal).
import { setClient, getClient, type ClientDossier } from "../clients.ts";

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
    if (!cur) {
      return `Формат (многострочно, в теме клиента):\n/client\nКлиент: Чек-Горит\nБизнес: выездной автоэлектрик (диагностика, генераторы, стартеры, проводка)\nГеография: Алчевск и пригород до 35 км (Перевальск, Брянка, Стаханов)\nТон: спокойный деловой, на «вы», конкретика и цены\n\nДосье — память штата: его подхватят /brief, /analyze, /cluster и /goal в этой теме.`;
    }
    return `Досье этой темы:\nКлиент: ${cur.name}\nБизнес: ${cur.business}\nГеография: ${cur.region}\nТон: ${cur.tone}${cur.notes ? `\nПримечания: ${cur.notes}` : ""}\n\n(обновить — /client с новыми полями)`;
  }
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
