// Судья по языку: отдельная модель читает готовый ответ и ставит 0–100.
// Правила: судья не пишет текст за сотрудника, не оценивает факты (их проверяет код),
// смотрит только язык — живость, конкретность, отсутствие воды и канцелярита.
// Модель судьи фиксирована и не участвует в рейтинге, иначе она оценивает сама себя.
import { chat } from "../llm.ts";

/** Модель-арбитр: та, что стабильно отвечает первой и не претендует на первые места по объёму. */
export const JUDGE_MODEL = process.env.LLM_JUDGE_MODEL ?? "qwen3.8";

export interface JudgeResult {
  score: number;
  issues: string[];
}

const RUBRIC = `Ты — редактор-арбитр. Оцени ТОЛЬКО язык готового текста, не содержание и не факты.
Шкала 0–100:
- 90–100: живой деловой русский, конкретные формулировки, ни одного штампа, нет воды.
- 70–89: понятно и по делу, но есть 1–2 общих места или канцелярит.
- 50–69: вода, шаблонные фразы, повторы, «в современном мире», «играет ключевую роль».
- 0–49: текст-заготовка, обрывки, бессмыслица, пересказ самого себя.
Ответ строго JSON без пояснений: {"score": <число>, "issues": ["<короткая причина>", ...]}
Пиши issues по-русски, максимум 3 пункта. Если текст хороший — "issues": [].`;

/** Оценка языка. Возвращает null, если судья не ответил — балл тогда считается из 80. */
export async function judgeLanguage(text: string, opts: { maxChars?: number; excludeModel?: string } = {}): Promise<JudgeResult | null> {
  const body = text.slice(0, opts.maxChars ?? 6000);
  const prev = process.env.LLM_FORCE_MODEL;
  // Самооценка исключена: если оцениваемая модель и есть судья, арбитром становится любой другой канал.
  const selfJudge = opts.excludeModel && opts.excludeModel.split("@")[0] === JUDGE_MODEL;
  if (!selfJudge) process.env.LLM_FORCE_MODEL = JUDGE_MODEL;
  const ask = async (): Promise<JudgeResult | null> => {
    try {
      const raw = await chat("orchestration", RUBRIC, `Текст для оценки:\n\n${body}`, { maxTokens: 300, temperature: 0 });
      const m = raw.match(/\{[\s\S]*\}/);
      if (!m) return null;
      const parsed = JSON.parse(m[0]) as { score?: unknown; issues?: unknown };
      const score = Math.max(0, Math.min(100, Number(parsed.score)));
      if (!Number.isFinite(score)) return null;
      const issues = Array.isArray(parsed.issues) ? parsed.issues.map(String).slice(0, 3) : [];
      return { score, issues };
    } catch {
      return null;
    }
  };
  try {
    const first = await ask();
    if (first) return first;
    // Судья не ответил (503/таймаут): вторая попытка без принуждения — любой живой канал слота.
    // Оценка хуже, чем отсутствие оценки: иначе модели выигрывают за счёт недоступного арбитра.
    delete process.env.LLM_FORCE_MODEL;
    return await ask();
  } finally {
    if (prev === undefined) delete process.env.LLM_FORCE_MODEL;
    else process.env.LLM_FORCE_MODEL = prev;
  }
}
