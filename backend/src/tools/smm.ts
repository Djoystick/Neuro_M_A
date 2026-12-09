// SMM-контент (/smm) — виртуальный сотрудник каталога staff.ts, а не отдельный Telegram-бот.
// Контент-план и готовые посты под площадки клиента из досье; факты — только из досье и материалов цепочки.
import { chat } from "../llm.ts";
import { canUsePaidEmployee } from "../access.ts";
import { addMsg, type ThreadContext } from "../context.ts";
import { getClientContext, getClientByKey } from "../clients.ts";
import { gatherWebContext, dossierUrls } from "../research.ts";
import { loadSkill } from "../skills.ts";
import { editPass } from "../editor.ts";
import { factcheckPass } from "../factcheck.ts";
import { cleanDangling, markCaseRows, markUnsourcedStats, stripInventedUrls } from "../cleanup.ts";
import { buildReport } from "../format.ts";
import type { WidgetData } from "../widget.ts";
import type { CommandResult } from "../router.ts";

export function cleanSmmArtifacts(text: string): string {
  return cleanDangling(text
    .replace(/([^.\n]*?(?:Стоимость|Цена)[^.\n]*?)—\s*\./g, "$1— [подтвердить у клиента].")
    .replace(/—\s*\.\s*$/gm, " — [подтвердить у клиента].")
    .replace(/\n#{0,3}\s*Что подтвердить у клиента\s*$/i, "")
    .replace(/\n(#{0,3}\s*Что подтвердить у клиента\s*\n)(?=#{1,3}\s)/i, "\n"));
}

const smmSystem = (): string => loadSkill("smm-content") || `Ты — SMM-специалист. Составь контент-план на 2 недели (таблица: дата, площадка, рубрика, тема, формат, CTA) и 3 готовых поста. Опора только на досье клиента; цифры без источника помечай [подтвердить у клиента]. На русском, без воды.`;

export async function runSmm(ctx: ThreadContext, topic: string, opts: { skipPasses?: boolean } = {}): Promise<string | CommandResult> {
  const arg = topic.trim();
  if (!canUsePaidEmployee(ctx.accountId, ctx.userId ?? 0, "smm")) {
    return "📱 SMM-контент — платный сотрудник: $19/мес или весь штат в тарифе «Команда» ($49/мес). Откроется после оплаты в Магазине пульта. Бесплатная альтернатива: Брифёр (/brief) — ТЗ на статью, посты по нему можно написать самому.";
  }
  const dossier = getClientByKey(ctx);
  const web = await gatherWebContext([arg || dossier?.business || "", `${arg || dossier?.business || ""} ${dossier?.region ?? ""}`.trim(), `${dossier?.smm_topics ?? ""} тренды`.trim()], dossierUrls(dossier));
  const prompt = `${getClientContext(ctx)}${web ? `\n\n${web}` : ""}${arg ? `Задача: ${arg}` : "Задача: контент-план и первые посты для этого клиента по его досье."}`;
  const raw = await chat("writing", smmSystem(), prompt, { maxTokens: 1700, temperature: 0.6 });
  const cleaned = markUnsourcedStats(stripInventedUrls(markCaseRows(cleanSmmArtifacts(raw)), prompt), prompt);
  const edited = opts.skipPasses ? cleaned : await editPass(cleaned, "SMM-контент /smm", getClientContext(ctx));
  const checked = opts.skipPasses ? edited : await factcheckPass(edited, "SMM-контент /smm", prompt);
  // Финальная чистка ПОСЛЕ фактчека и редактора: их проходы возвращали обрывки «—.» и теряли пометку кейса.
  const text = opts.skipPasses ? checked : markUnsourcedStats(stripInventedUrls(markCaseRows(cleanSmmArtifacts(checked)), prompt), prompt);
  addMsg(ctx, "bot", text.slice(0, 500));
  if (opts.skipPasses) return text;
  const report = buildReport({
    title: `SMM: ${arg.slice(0, 80) || "контент-план"}`,
    subtitle: "SMM-контент · Нейро-штат агентства — проверьте и отредактируйте перед публикацией (HITL 0–1)",
    sections: [{ label: "Контент-план и посты", markdown: text }],
  });
  const widgetData: WidgetData = {
    title: `SMM: ${(arg || "контент-план").slice(0, 90)}`,
    subtitle: "SMM-контент · Нейро-штат",
    sections: [{ label: "Контент-план и посты", text: text.slice(0, 1200) }],
  };
  return { text, attachments: [{ filename: `smm-${Date.now()}.html`, html: report }], report: widgetData };
}
