// SMM-контент (/smm) — виртуальный сотрудник каталога staff.ts, а не отдельный Telegram-бот.
// Контент-план и готовые посты под площадки клиента из досье; факты — только из досье и материалов цепочки.
import { chat } from "../llm.ts";
import { canUsePaidEmployee } from "../access.ts";
import { addMsg, type ThreadContext } from "../context.ts";
import { getClientContext, resolveActiveClient } from "../clients.ts";
import { gatherWebContext, dossierUrls } from "../research.ts";
import { extractCompetitorVkTargets, fetchVkCompetitors, formatCompetitorList, formatVkCompetitors } from "../vk.ts";
import { loadSkill } from "../skills.ts";
import { editPass } from "../editor.ts";
import { factcheckPass } from "../factcheck.ts";
import { cleanDangling, markCaseRows, markUnsourcedStats, stripInventedUrls } from "../cleanup.ts";
import { recordTaskEvent } from "../task-events.ts";
import { buildReport, type ReportSection } from "../format.ts";
import { chartsFromContentPlan } from "../charts.ts";
import { contentPlanItemsFromMarkdown, summarizeContentPlanMarkdown } from "../content-plan.ts";
import { generatePlanPosts } from "../content-posts.ts";
import { parseFrequency } from "./compare.ts";
import { collapseTableBlankLines, fixSiteMentions } from "../cleanup.ts";
import type { WidgetData } from "../widget.ts";
import type { CommandResult } from "../router.ts";

export function cleanSmmArtifacts(text: string): string {
  return cleanDangling(text
    .replace(/([^.\n]*?(?:Стоимость|Цена)[^.\n]*?)—\s*\./g, "$1— [подтвердить у клиента].")
    .replace(/—\s*\.\s*$/gm, " — [подтвердить у клиента].")
    .replace(/\n#{0,3}\s*Что подтвердить у клиента\s*$/i, "")
    .replace(/\n(#{0,3}\s*Что подтвердить у клиента\s*\n)(?=#{1,3}\s)/i, "\n"));
}

const smmSystem = (): string => loadSkill("smm-content") || `Ты SMM-специалист. Составь таблицу плана: Дата | Площадка | Рубрика | Тема | Формат | CTA. Не пиши посты на этапе плана; факты не выдумывай.`;

export async function runSmm(ctx: ThreadContext, topic: string, opts: { skipPasses?: boolean; runId?: string } = {}): Promise<string | CommandResult> {
  const arg = topic.trim();
  if (!canUsePaidEmployee(ctx.accountId, ctx.userId ?? 0, "smm")) {
    return "📱 SMM-контент — платный сотрудник: $19/мес или весь штат в тарифе «Команда» ($49/мес). Откроется после оплаты в Магазине пульта. Бесплатная альтернатива: Брифёр (/brief) — ТЗ на статью, посты по нему можно написать самому.";
  }
  const eventBase = { runId: opts.runId, accountId: ctx.accountId, userId: ctx.userId, chatId: ctx.chatId, threadId: ctx.threadId, taskType: "smm" };
  const progress = (step: string, status: "started" | "ok" | "failed", title: string) => recordTaskEvent({ ...eventBase, event: "task_step", step, status, title });
  progress("research", "started", "Собираю материалы сайта и темы");
  const dossier = resolveActiveClient(ctx);
  const vkTargets = extractCompetitorVkTargets(arg, dossier);
  const vkPosts = vkTargets.length ? await fetchVkCompetitors(vkTargets) : [];
  const web = await gatherWebContext([arg || dossier?.business || "", `${arg || dossier?.business || ""} ${dossier?.region ?? ""}`.trim(), `${dossier?.smm_topics ?? ""} тренды`.trim()], dossierUrls(dossier));
  const webBlock = [vkPosts.length ? formatVkCompetitors(vkPosts) : "", web].filter(Boolean).join("\n\n");
  if (vkTargets.length && !vkPosts.length) console.log(`[smm] VK-конкуренты запрошены (${vkTargets.join(", ")}), но посты не получены — проверь VK_SERVICE_TOKEN`);
  const dossierContext = [getClientContext(ctx), formatCompetitorList(dossier)].filter(Boolean).join("\n");
  // Число строк плана — из частоты в досье, а не «сколько придумает модель» (5 вместо 6 при 3/нед).
  const perWeek = parseFrequency(dossier?.smm_frequency ?? "");
  const requiredPosts = perWeek ? Math.min(12, Math.max(4, Math.round(perWeek * 2))) : null;
  const prompt = `${dossierContext}${webBlock ? `\n\n${webBlock}` : ""}${arg ? `Задача: ${arg}` : "Задача: контент-план публикаций для этого клиента по его досье."}

Сформируй план на 2 недели. Верни ТОЛЬКО markdown-таблицу с шестью колонками строго в этом порядке: Дата | Площадка | Рубрика | Тема | Формат | CTA. Каждая строка — одна публикация; дата строго «Неделя 1, Пн» / «Неделя 2, Ср» и т. п. Не сокращай и не переименовывай колонки. ${requiredPosts ? `Строк строго ${requiredPosts} — это частота из досье (${perWeek} в неделю × 2 недели). ` : ""}Строки плана нужны для автоматической генерации полного текста каждой публикации.`;
  progress("plan", "started", "Составляю календарь публикаций");
  const raw = await chat("writing", smmSystem(), prompt, { maxTokens: 3200, temperature: 0.4 });
  progress("plan", "ok", "Календарь публикаций готов");
  const cleaned = markUnsourcedStats(stripInventedUrls(markCaseRows(cleanSmmArtifacts(raw)), prompt), prompt);
  progress("editor", "started", "Проверяю стиль и факты");
  const edited = opts.skipPasses ? cleaned : await editPass(cleaned, "SMM-контент /smm", dossierContext);
  const checked = opts.skipPasses ? edited : await factcheckPass(edited, "SMM-контент /smm", prompt);
  progress("editor", "ok", "План проверен");
  // Финальная чистка ПОСЛЕ фактчека и редактора: их проходы возвращали обрывки «—.» и теряли пометку кейса.
  const text = collapseTableBlankLines(fixSiteMentions(
    opts.skipPasses ? checked : markUnsourcedStats(stripInventedUrls(markCaseRows(cleanSmmArtifacts(checked)), prompt), prompt),
    dossier?.site,
  ));
  addMsg(ctx, "bot", text.slice(0, 500));
  if (opts.skipPasses) return text;
  // План — темы. Посты — сам контент для публикации: отдельный вызов на весь план.
  const planItems = contentPlanItemsFromMarkdown(text);
  const postTotal = planItems.length;
  progress("posts", "started", `Пишу тексты публикаций (0/${postTotal})`);
  const planPosts = postTotal
    ? await generatePlanPosts(planItems, dossierContext, smmSystem(), webBlock, (done, total) => {
      recordTaskEvent({ ...eventBase, event: "task_step", step: "posts", status: "started", title: `Пишу тексты публикаций (${done}/${total})`, meta: { done, total } });
    })
    : [];
  progress("posts", "ok", `Тексты публикаций готовы (${planPosts.length}/${postTotal})`);
  const postBodies = new Map(planPosts.map((p) => [p.index, p.body]));
  /** Результат SMM — отдельные рабочие блоки, а не одна безликая секция со всем markdown. */
  function splitSmmSections(t: string): { sections: ReportSection[]; confirm: string } {
    const parts = t.split(/\n(?=#{2,4}\s+)/).map((p) => p.trim()).filter(Boolean);
    let plan = ""; let posts = ""; let confirm = ""; const rest: string[] = [];
    for (const part of parts) {
      const head = part.split("\n", 1)[0].toLowerCase();
      if (!plan && (/контент-план/.test(head) || /дата\s*\|\s*площадка/i.test(part))) plan = part;
      else if (!posts && /готовые посты|посты/.test(head)) posts = part;
      else if (!confirm && /подтвердить/.test(head)) confirm = part;
      else rest.push(part);
    }
    if (!plan) return { sections: [{ label: "Контент-план и посты", markdown: t, posts: postBodies }], confirm };
    const sections: ReportSection[] = [{ label: "Календарь публикаций", markdown: plan, posts: postBodies }];
    const postsMarkdown = [posts, ...rest].filter(Boolean).join("\n\n");
    if (postsMarkdown) sections.push({ label: "Дополнительные материалы", markdown: postsMarkdown });
    return { sections, confirm };
  }
  const smmParts = splitSmmSections(text);
  const confirmLines = smmParts.confirm
    .split("\n")
    .map((l) => l.replace(/^\s*#{1,6}\s*/, "").replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
    .filter((l) => l && !/^что подтвердить/i.test(l));
  const planConfirmLines = planItems
    .filter((i) => i.needsConfirmation)
    .map((i) => `Подтвердить: ${i.confirmNote || i.topic} (${i.date}).`);
  const manualChecks = [...new Set([
    ...confirmLines,
    ...planConfirmLines,
    "Сверьте даты, площадки и рубрики с договорённостями по контенту.",
    "Проверьте цены, контакты и CTA перед публикацией.",
    "Уберите или подтвердите факты и обещания без источника.",
  ])];
  const summary = summarizeContentPlanMarkdown(text);
  const smmTitle = `Контент-план${dossier?.name ? ` — ${dossier.name}` : ""}`;
  const report = buildReport({
    title: smmTitle,
    subtitle: `SMM-контент · ${planPosts.length} готовых постов с текстом, календарь и ручная проверка`,
    sections: smmParts.sections,
    charts: chartsFromContentPlan(planItems),
    manualChecks,
  });
  const widgetData: WidgetData = {
    kind: "content-plan",
    title: smmTitle,
    subtitle: "SMM-контент · Neuro_M_A",
    sections: [{ label: "Календарь публикаций", text: summary ?? text.slice(0, 1200) }],
  };
  const chatText = summary
    ? `${summary}\n\n📎 В файле: ${planPosts.length ? `${planPosts.length} готовых постов с полным текстом (кнопка «Скопировать»), ` : ""}календарь по неделям и список «Что проверить вручную».`
    : text;
  return { text: chatText, fullText: text, noPreview: !!summary, attachments: [{ filename: `smm-${Date.now()}.html`, html: report }], report: widgetData, manualChecks };
}
