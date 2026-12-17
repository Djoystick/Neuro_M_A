// Брифёр (/brief) — free-гейт продукта. Шаблон ТЗ копирайтеру.
import { chat } from "../llm.ts";
import { chatRetry } from "../text/retry.ts";
import { addMsg, getThread, type ThreadContext } from "../context.ts";
import { allow } from "../rate.ts";
import { getSettings, limitOrInfinity } from "../settings.ts";

/** Дневной лимит брифов: из настроек пульта, 0 — без ограничения. */
function briefLimitPerDay(): number {
  return limitOrInfinity(getSettings().limits.brief_per_day);
}
import { getClientContext, resolveActiveClient } from "../clients.ts";
import { gatherWebContext, dossierUrls } from "../research.ts";
import { loadSkill } from "../skills.ts";
import { enforceMarkers } from "../repair.ts";
import { editPass } from "../editor.ts";
import { factcheckPass } from "../factcheck.ts";
import { cleanDangling, collapseTableBlankLines, fixSiteMentions, markUnsourcedStats, stripInventedUrls, unwrapModelJson } from "../cleanup.ts";
import { buildReport } from "../format.ts";
import { parseBriefSections, enrichBriefBlocks } from "../content-brief.ts";
import type { WidgetData } from "../widget.ts";
import type { CommandResult } from "../router.ts";

// Скилл читаем при КАЖДОМ вызове: правка skills/copywriting-brief.md применяется без рестарта (кэш в skills.ts — по mtime)
const briefSystem = (): string => loadSkill("copywriting-brief") || `Ты — брифёр. ТЗ копирайтеру: цель+ЦА, структура, LSI, тон, заголовки, объём и CTA.`;

const BRIEF_SECTIONS = ["### 1", "### 2", "### 3", "### 4", "### 5", "### 6"];

/** Разделы, которых не хватает в ответе модели: длинный бриф обрывался на третьем. */
export function missingBriefSections(text: string): string[] {
  return BRIEF_SECTIONS.filter((m) => !text.includes(m));
}

export function buildBriefPrompt(topic: string, history: string, client = ""): string {
  const ctx = client ? `\n\n${client}` : "";
  const hist = history
    ? `\n\nНедавний контекст этой темы (учитывай, если релевантно):\n${history}`
    : "";
  return `Тема/товар: ${topic}${ctx}${hist}`;
}

export async function runBrief(ctx: ThreadContext, topic: string, opts: { skipPasses?: boolean } = {}): Promise<string | CommandResult> {
  if (!topic.trim()) {
    return "Формат: /brief <товар или тема>\nПример: /brief беговые кроссовки";
  }
  const briefLimit = briefLimitPerDay();
  const gate = allow(`brief:${ctx.accountId}:${ctx.chatId}:${ctx.threadId}`, briefLimit);
  if (!gate.ok) {
    return `Достигнут бесплатный лимит: ${briefLimit} брифов в день на эту тему.\nПолный штат и повышенные лимиты — на тарифе «Команда» ($49/мес).`;
  }
  const history = getThread(ctx)
    .slice(-8)
    .map((m) => `${m.role === "user" ? "клиент" : "бот"}: ${m.text.slice(0, 300)}`)
    .join("\n");
  const dossier = resolveActiveClient(ctx);
  const web = await gatherWebContext([topic.trim(), `${topic.trim()} ${dossier?.region ?? ""}`.trim(), `${dossier?.business ?? ""} ${dossier?.region ?? ""}`.trim()], dossierUrls(dossier));
  const briefPrompt = buildBriefPrompt(topic, history, getClientContext(ctx) + (web ? `\n\n${web}` : ""));
  // Шесть разделов одним вызовом не проходят: бюджет 3600 токенов упирается в таймаут шлюза.
  // Два запроса по три раздела — каждый укладывается, склейка даёт тот же документ.
  const partOf = async (labels: string[]): Promise<string> => {
    const ask = `${briefPrompt}\n\nВерни ТОЛЬКО разделы ${labels.map((l) => l.replace("### ", "")).join(", ")}`
      + ` — каждый начинается строкой «### N. Название» с тем же номером. Остальные разделы не пиши.`;
    const out = await chatRetry("writing", briefSystem(), ask, { maxTokens: 1700, temperature: 0.6 });
    return unwrapModelJson(out.split("МАТЕРИАЛЫ ПРЕДЫДУЩИХ ШАГОВ")[0].trimEnd());
  };
  let raw = "";
  try {
    const [head, tailParts] = [await partOf(["### 1", "### 2", "### 3"]), await partOf(["### 4", "### 5", "### 6"])];
    raw = `${head.trim()}\n\n${tailParts.trim()}`;
  } catch (e) {
    // Один из двух запросов не прошёл — добираем одним полным вызовом и чиним разделами ниже.
    console.warn(`[brief] нарезка не удалась (${(e as Error).message}) — полный вызов`);
    raw = unwrapModelJson((await chatRetry("writing", briefSystem(), briefPrompt, { maxTokens: 3000, temperature: 0.6 })).split("МАТЕРИАЛЫ ПРЕДЫДУЩИХ ШАГОВ")[0].trimEnd());
  }
  // Обрыв на третьем разделе: дописываем недостающие разделы вторым вызовом, а не обрезаем ТЗ.
  const missingSections = missingBriefSections(raw);
  if (missingSections.length) {
    try {
      const tail = await chat(
        "writing",
        briefSystem(),
        `${briefPrompt}\n\nУже готово (не повторяй эти разделы):\n${raw.slice(-1400)}\n\n`
          + `Допиши ТОЛЬКО недостающие разделы ${missingSections.join(", ")} в том же формате «### N. Название». `
          + `Без вступлений, извинений и повторения готового.`,
        { maxTokens: 2600, temperature: 0.4 },
      );
      raw = `${raw.trimEnd()}\n\n${unwrapModelJson(tail).trim()}`;
      console.log(`[brief] дописаны разделы: было ${missingSections.join(", ")}`);
    } catch (e) {
      console.warn(`[brief] дописать разделы не удалось: ${(e as Error).message}`);
    }
  }
  raw = await enforceMarkers("writing", briefSystem(), raw, ["### 1", "### 2", "### 3", "### 4", "### 5", "### 6"], `бриф по теме «${topic}»`, { maxTokens: 2600, temperature: 0.3 });
  // 0.8.6: обрывки «Цифры —.», доли без источника и URL вне материалов чистит код, а не модель.
  const briefSource = buildBriefPrompt(topic, history, getClientContext(ctx) + (web ? `\n\n${web}` : ""));
  raw = markUnsourcedStats(stripInventedUrls(cleanDangling(raw), briefSource), briefSource);
  // Q2+Q3: редактор и фактчек — только для самостоятельной команды.
  // Внутри /goal (skipPasses) это материалы, а не финальная выдача: финальные
  // проходы делаются на резюме менеджера, иначе цепочка платит +2 вызова на шаг.
  const edited = opts.skipPasses ? raw : await editPass(raw, "ТЗ копирайтеру /brief", getClientContext(ctx));
  const checked = opts.skipPasses ? edited : await factcheckPass(edited, "ТЗ копирайтеру /brief", briefSource);
  // Финальная чистка ПОСЛЕ фактчека: снятая пометка не должна оставлять обрывок «—.».
  const text = collapseTableBlankLines(fixSiteMentions(
    opts.skipPasses ? checked : markUnsourcedStats(stripInventedUrls(cleanDangling(checked), briefSource), briefSource),
    dossier?.site,
  ));
  addMsg(ctx, "bot", text.slice(0, 500));
  // Внутри /goal (skipPasses) нужен полный текст строкой — это материалы цепочки.
  if (opts.skipPasses) return text;
  // Самостоятельный /brief: в чат — rich-превью + короткая сводка от бота,
  // полный текст — презентабельным HTML-файлом, а не простынёй на 6 000 знаков,
  // которую Telegram режет на куски посреди разделов.
  // Разделы 1–6 — отдельными карточками; структура деревом, заголовки с длиной.
  const blocks = parseBriefSections(text);
  const reportSections = blocks.length >= 4
    ? enrichBriefBlocks(blocks)
    : [{ label: "ТЗ копирайтеру", markdown: text }];
  const report = buildReport({
    title: `ТЗ копирайтеру: ${topic.slice(0, 80)}`,
    subtitle: "Брифёр · Neuro_M_A — проверьте и отредактируйте перед отправкой клиенту",
    plan: blocks.length >= 4 ? blocks.map((b) => `${b.num}. ${b.label}`) : undefined,
    sections: reportSections,
  });
  const widgetData: WidgetData = {
    title: `ТЗ: ${topic.slice(0, 90)}`,
    subtitle: "Брифёр · Neuro_M_A",
    sections: blocks.length >= 3
      ? blocks.slice(0, 3).map((b) => ({ label: b.label, text: b.markdown.slice(0, 700) }))
      : [{ label: "ТЗ копирайтеру", text: text.slice(0, 1200) }],
  };
  return {
    text,
    attachments: [{ filename: `brief-${Date.now()}.html`, html: report }],
    report: widgetData,
  };
}
