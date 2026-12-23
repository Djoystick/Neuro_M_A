// SMM-контент (/smm) — виртуальный сотрудник каталога staff.ts, а не отдельный Telegram-бот.
// Контент-план и готовые посты под площадки клиента из досье; факты — только из досье и материалов цепочки.
import { chat } from "../llm.ts";
import { canUsePaidEmployee } from "../access.ts";
import { addMsg, type ThreadContext } from "../context.ts";
import { getClientContext, resolveActiveClient } from "../clients.ts";
import type { ClientDossier } from "../clients.ts";
import { gatherWebContextWithSources, dossierUrls } from "../research.ts";
import { extractCompetitorVkTargets, fetchVkCompetitors, formatCompetitorList, formatVkCompetitors } from "../vk.ts";
import { loadSkill } from "../skills.ts";
import { editPass } from "../editor.ts";
import { factcheckPass } from "../factcheck.ts";
import { cleanDangling, markCaseRows, markUnsourcedStats, stripInventedUrls } from "../cleanup.ts";
import { recordTaskEvent } from "../task-events.ts";
import { renderSmmReport } from "../smm-report.ts";
import { buildSmmReportDocument, contentPlanItemsFromMarkdown, summarizeContentPlanMarkdown } from "../content-plan.ts";
import { generatePlanPosts } from "../content-posts.ts";
import { parseFrequency } from "./compare.ts";
import { collapseTableBlankLines, fixSiteMentions } from "../cleanup.ts";
import type { WidgetData } from "../widget.ts";
import type { CommandResult } from "../router.ts";
import type { SmmSource } from "../report-document.ts";

function smmSources(
  dossier: ClientDossier | undefined,
  webSources: Array<{ kind: "page" | "search"; label: string; url?: string }>,
  vkPosts: Array<{ link: string; group: string }>,
): SmmSource[] {
  const sources: SmmSource[] = [];
  if (dossier && [dossier.name, dossier.business, dossier.region, dossier.site, dossier.contacts, dossier.smm_platforms, dossier.smm_topics, dossier.smm_frequency, dossier.tone, dossier.notes, dossier.competitors].some((value) => value?.trim())) {
    sources.push({ kind: "dossier", label: dossier.name?.trim() || dossier.business?.trim() || "Досье клиента" });
  }
  for (const source of webSources) sources.push(source);
  for (const post of vkPosts) sources.push({ kind: "vk", label: `VK: ${post.group}`, url: post.link });
  const seen = new Set<string>();
  return sources.filter((source) => {
    const key = `${source.kind}|${source.url ?? source.label}`;
    if (seen.has(key) || !source.label.trim()) return false;
    seen.add(key);
    return true;
  });
}

function extractAdditionalSmmMaterial(markdown: string): string {
  const lines = markdown.split("\n");
  const kept: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (/^\s*\|.*(?:дата|день).*\|.*(?:площад|канал).*\|.*(?:тема|заголов).*\|/i.test(line)) {
      i++;
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) i++;
      continue;
    }
    if (/^\s*#{1,6}\s*что подтвердить(?: у клиента)?\s*$/i.test(line)) {
      i++;
      while (i < lines.length && !/^\s*#{1,6}\s+/.test(lines[i])) i++;
      continue;
    }
    kept.push(line);
    i++;
  }
  return kept.join("\n")
    .replace(/^\s*#{1,6}\s*контент-план[^\n]*\n(?=\s*$|\s*[^\n]*\n)/gim, "")
    .replace(/^\s+|\s+$/g, "")
    .replace(/\n{3,}/g, "\n\n");
}

function extractSmmConfirmations(markdown: string): string[] {
  const lines = markdown.split("\n");
  const out: string[] = [];
  let inSection = false;
  for (const line of lines) {
    const heading = line.match(/^\s*#{1,6}\s*(.*)$/);
    if (heading) {
      inSection = /^что подтвердить(?:\s+у клиента)?\s*$/i.test(heading[1].trim());
      continue;
    }
    if (!inSection) continue;
    const cleaned = line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim();
    if (cleaned) out.push(cleaned);
  }
  return out;
}

function weeksPhrase(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  const word = mod10 === 1 && mod100 !== 11 ? "неделю"
    : mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14) ? "недели" : "недель";
  return `${count} ${word}`;
}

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
  const gathered = await gatherWebContextWithSources([arg || dossier?.business || "", `${arg || dossier?.business || ""} ${dossier?.region ?? ""}`.trim(), `${dossier?.smm_topics ?? ""} тренды`.trim()], dossierUrls(dossier));
  const web = gathered.text;
  const webBlock = [vkPosts.length ? formatVkCompetitors(vkPosts) : "", web].filter(Boolean).join("\n\n");
  if (vkTargets.length && !vkPosts.length) console.log(`[smm] VK-конкуренты запрошены (${vkTargets.join(", ")}), но посты не получены — проверь VK_SERVICE_TOKEN`);
  const dossierContext = [getClientContext(ctx), formatCompetitorList(dossier)].filter(Boolean).join("\n");
  // Число строк плана — из частоты в досье, а не «сколько придумает модель» (5 вместо 6 при 3/нед).
  const perWeek = parseFrequency(dossier?.smm_frequency ?? "");
  const requiredPosts = perWeek ? Math.min(12, Math.max(4, Math.round(perWeek * 2))) : null;
  const prompt = `${dossierContext}${webBlock ? `\n\n${webBlock}` : ""}${arg ? `Задача: ${arg}` : "Задача: контент-план публикаций для этого клиента по его досье."}

Сформируй план на 2 недели. Верни ТОЛЬКО markdown-таблицу с шестью колонками строго в этом порядке: Дата | Площадка | Рубрика | Тема | Формат | CTA. Каждая строка — одна публикация; дата строго «Неделя 1, Пн» / «Неделя 2, Ср» и т. п. Не сокращай и не переименовывай колонки. ${requiredPosts ? `Строк строго ${requiredPosts} — это частота из досье (${perWeek} в неделю × 2 недели). ` : ""}CTA выбирай под площадку: не ставь Telegram-контакт в строку ВКонтакте, если в досье есть VK или сайт. Не выдумывай город, доставку, цены, сроки и обещания, если их нет в досье. Строки плана нужны для автоматической генерации полного текста каждой публикации.`;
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
  if (!postTotal) return { text: "Не удалось собрать календарь публикаций. Повторите запуск SMM.", failed: true };
  progress("posts", "started", `Пишу тексты публикаций (0/${postTotal})`);
  const planPosts = await generatePlanPosts(planItems, dossierContext, smmSystem(), webBlock, (done, total) => {
    recordTaskEvent({ ...eventBase, event: "task_step", step: "posts", status: "started", title: `Пишу тексты публикаций (${done}/${total})`, meta: { done, total } });
  });
  progress("posts", "ok", `Тексты публикаций готовы (${planPosts.length}/${postTotal})`);
  const postBodies = new Map(planPosts.map((p) => [p.index, p.body]));
  const confirmLines = extractSmmConfirmations(text);
  const summary = summarizeContentPlanMarkdown(text);
  const planWeeks = new Set(planItems.map((item) => item.date.match(/недел[яю]\s*(\d+)/i)?.[1]).filter(Boolean)).size;
  const smmTitle = `Контент-план${planWeeks ? ` на ${weeksPhrase(planWeeks)}` : ""}${dossier?.name ? ` — ${dossier.name}` : ""}`;
  const reportDocument = buildSmmReportDocument(smmTitle, planItems, postBodies, [
    ...confirmLines,
    "Сверьте даты, площадки и рубрики с договорённостями по контенту.",
    "Проверьте цены, контакты и CTA перед публикацией.",
    "Уберите или подтвердите факты и обещания без источника.",
  ], {
    goal: arg || "Контент-план публикаций для этого клиента по его досье.",
    sources: smmSources(dossier, gathered.sources, vkPosts),
    notes: extractAdditionalSmmMaterial(text),
  });
  const { manualChecks } = reportDocument;
  const report = renderSmmReport(reportDocument);
  const widgetData: WidgetData = {
    kind: "content-plan",
    title: smmTitle,
    subtitle: "Календарь и готовые посты",
    sections: [{ label: "Календарь публикаций", text: summary ?? text.slice(0, 1200) }],
  };
  const chatText = summary
    ? `${summary}\n\n📎 В файле: ${planPosts.length ? `${planPosts.length} готовых постов с полным текстом (кнопка «Скопировать»), ` : ""}календарь по неделям и список «Что проверить вручную».`
    : text;
  return { text: chatText, fullText: text, noPreview: !!summary, attachments: [{ filename: `smm-${Date.now()}.html`, html: report }], report: widgetData, reportDocument, manualChecks };
}
