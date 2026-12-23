// Готовые посты к контент-плану: план — темы, посты — сам контент для копипаста.
// Генерируем партиями по 4: это удерживает качество и не даёт длинному ответу обрезаться.
import { chat } from "./llm.ts";
import type { ContentPlanItem } from "./content-plan.ts";

export interface PlanPost {
  /** Номер публикации в плане, с 1. */
  index: number;
  item: ContentPlanItem;
  body: string;
}

const BATCH_SIZE = 4;

/** Посты по плану: партиями, с точной нумерацией и прогрессом (сколько текстов готово). */
export async function generatePlanPosts(
  items: ContentPlanItem[],
  dossierContext: string,
  skill: string,
  web = "",
  onProgress?: (done: number, total: number) => void,
): Promise<PlanPost[]> {
  const result: PlanPost[] = [];
  for (let start = 0; start < items.length; start += BATCH_SIZE) {
    const batch = items.slice(start, start + BATCH_SIZE);
    const plan = batch.map((it, i) => `${start + i + 1}. ${it.date} | ${it.platform} | ${it.rubric || "—"} | ${it.topic} | ${it.format || "—"} | ${it.cta || "—"}`).join("\n");
    const raw = await chat("writing", skill, postPrompt(dossierContext, web, plan, start + 1, start + batch.length, items.length, batch.length), { maxTokens: 8000, temperature: 0.55 });
    const parsed = parsePosts(raw);
    for (let i = 0; i < batch.length; i++) {
      const index = start + i + 1;
      let body = parsed.get(index);
      if (!isUsablePost(body, batch[i].platform)) {
        const retry = await chat("writing", skill, postPrompt(dossierContext, web, `${index}. ${batch[i].date} | ${batch[i].platform} | ${batch[i].rubric || "—"} | ${batch[i].topic} | ${batch[i].format || "—"} | ${batch[i].cta || "—"}`, index, index, items.length, 1), { maxTokens: 8000, temperature: 0.45 });
        const reparsed = parsePosts(retry);
        body = reparsed.get(index) ?? (reparsed.size === 1 ? reparsed.values().next().value : undefined);
      }
      if (!isUsablePost(body, batch[i].platform)) throw new Error(`Не сгенерирован полный текст публикации №${index} («${batch[i].topic.slice(0, 80)}»); отчёт не сформирован. Повторите /smm.`);
      result.push({ index, item: batch[i], body: body! });
    }
    onProgress?.(result.length, items.length);
  }
  return result;
}

function postPrompt(dossierContext: string, web: string, plan: string, from: number, to: number, total: number, count: number): string {
  return `${dossierContext}${web ? `\n\n${web}` : ""}

ПЛАН ПУБЛИКАЦИЙ (${from}–${to} из ${total}):
${plan}

Напиши полный самостоятельный пост для каждой публикации из этого фрагмента. Это не аннотации и не тезисы: текст пригоден к публикации без дописывания. Формат:
#### Пост N
<пост целиком>

N — номер публикации в полном плане, указан слева. Напиши ровно ${count} поста, не пропускай строки. Никаких пояснений.

Структура: конкретный хук; краткий контекст; полезная основная часть с фактами, шагами или критериями; что делать читателю; один CTA в последней строке. Каждый абзац добавляет пользу. Чек-лист — 4–6 пунктов с действием и пояснением; разбор ошибки — безопасный порядок действий и почему он важен; ответ — практический ответ, границы самостоятельной проверки и когда нужен специалист; оффер — услуга и подтверждённые отличия без рекламных штампов.

CTA и контакт: последняя строка должна повторять CTA из плана и подходить площадке публикации. Для ВКонтакте не ставь Telegram-ссылку или Telegram-ник, если план не требует этого; для Telegram не веди в VK. Контакт, ссылку и телефон не меняй и не придумывай.

Факты: не придумывай город, адрес, доставку, самовывоз, бронь, цены, скидки, состав, часы работы, сроки, гарантии, отзывы и кейсы, если их нет в досье или переданных материалах. Не обещай «продуктивность», «лучший результат» или другие преимущества без подтверждения. Если в досье нет города — пиши без города. Если в досье нет доставки — не упоминай доставку.

Полнота: Telegram ориентир 600–1000 знаков, максимум 1200; ВКонтакте ориентир 900–1600, максимум 2000. Не растягивай повторами, но и не сокращай до лозунга. Пиши естественными абзацами, удобно для телефона. Для списков — обычная нумерация или маркер •. Без Markdown/HTML-разметки, таблиц и хештегов; умеренные Unicode-символы допустимы. Хук — первая строка, CTA — последняя. Факты строго из досье/материалов; технические инструкции — только если уверен в точности и безопасности.`;
}

function isUsablePost(body: string | undefined, platform: string): body is string {
  if (!body) return false;
  const min = /telegram|телеграм/i.test(platform) ? 350 : 500;
  return body.length >= min && !/^нейросеть не может обработать/i.test(body.trim());
}

/** Разбор ответа модели на посты. Устойчив к «Пост 1», «## Пост 1», «**Пост 1**». */
export function parsePosts(raw: string): Map<number, string> {
  const out = new Map<number, string>();
  const re = /^[ \t]*(?:#{2,6}[ \t]*)?(?:\*\*)?[ \t]*Пост[ \t]*(\d+)[ \t]*(?:\*\*)?[ \t]*:?[ \t]*$/gim;
  const marks: Array<{ n: number; start: number; end: number }> = [];
  for (const m of raw.matchAll(re)) {
    const n = Number(m[1]);
    if (n > 0) marks.push({ n, start: m.index ?? 0, end: (m.index ?? 0) + m[0].length });
  }
  marks.forEach((mark, i) => {
    const body = raw.slice(mark.end, i + 1 < marks.length ? marks[i + 1].start : raw.length).trim();
    if (body) out.set(mark.n, cleanPostBody(body));
  });
  return out;
}

/** Пост копируют как есть: убираем markdown-обёртки, которые попадут в текст публикации. */
function cleanPostBody(body: string): string {
  return body
    .replace(/^[ \t]*(?:-{3,}|\*{3,})[ \t]*$/gm, "")
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, "")
    .replace(/\*\*([^*\n]+)\*\*/g, "$1")
    .replace(/__([^_\n]+)__/g, "$1")
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
