// Брифёр (/brief) — free-гейт продукта. Шаблон ТЗ копирайтеру.
import { chat } from "../llm.ts";
import { addMsg, getThread } from "../context.ts";
import { allow } from "../rate.ts";
import { getClientContext } from "../clients.ts";
import { loadSkill } from "../skills.ts";
import { editPass } from "../editor.ts";
import { factcheckPass } from "../factcheck.ts";

const FREE_LIMIT_PER_DAY = 10;

// Скилл читаем при КАЖДОМ вызове: правка skills/copywriting-brief.md применяется без рестарта (кэш в skills.ts — по mtime)
const briefSystem = (): string => loadSkill("copywriting-brief") || `Ты — брифёр. ТЗ копирайтеру: цель+ЦА, структура, LSI, тон, заголовки, объём и CTA.`;

export function buildBriefPrompt(topic: string, history: string, client = ""): string {
  const ctx = client ? `\n\n${client}` : "";
  const hist = history
    ? `\n\nНедавний контекст этой темы (учитывай, если релевантно):\n${history}`
    : "";
  return `Тема/товар: ${topic}${ctx}${hist}`;
}

export async function runBrief(threadId: number, topic: string, opts: { skipPasses?: boolean } = {}): Promise<string> {
  if (!topic.trim()) {
    return "Формат: /brief <товар или тема>\nПример: /brief беговые кроссовки";
  }
  const gate = allow(`brief:${threadId}`, FREE_LIMIT_PER_DAY);
  if (!gate.ok) {
    return `Достигнут бесплатный лимит: ${FREE_LIMIT_PER_DAY} брифов в день на эту тему.\nПолный штат и повышенные лимиты — на тарифе «Команда» ($49/мес).`;
  }
  const history = getThread(threadId)
    .slice(-8)
    .map((m) => `${m.role === "user" ? "клиент" : "бот"}: ${m.text.slice(0, 300)}`)
    .join("\n");
  const raw = await chat(
    "writing",
    briefSystem(),
    buildBriefPrompt(topic, history, getClientContext(threadId)),
    { maxTokens: 1300, temperature: 0.6 },
  );
  // Q2+Q3: редактор и фактчек — только для самостоятельной команды.
  // Внутри /goal (skipPasses) это материалы, а не финальная выдача: финальные
  // проходы делаются на резюме менеджера, иначе цепочка платит +2 вызова на шаг.
  const edited = opts.skipPasses ? raw : await editPass(raw, "ТЗ копирайтеру /brief", getClientContext(threadId));
  const text = opts.skipPasses ? edited : await factcheckPass(edited, "ТЗ копирайтеру /brief", buildBriefPrompt(topic, history, getClientContext(threadId)));
  addMsg(threadId, "bot", text.slice(0, 500));
  return text;
}
