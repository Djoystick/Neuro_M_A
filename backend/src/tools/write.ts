// Копирайтер (/write) — первый платный сотрудник каталога staff.ts, а не отдельный Telegram-бот.
// Пишет ГОТОВЫЙ текст по ТЗ Брифёра (в цепочке /goal) или по задаче и досье (самостоятельно).
// Факты — только из досье и материалов цепочки; проходы качества — как у /brief и /smm.
import { chatRetry } from "../text/retry.ts";
import { addMsg, getThread, type ThreadContext } from "../context.ts";
import { getClientContext, resolveActiveClient } from "../clients.ts";
import { gatherWebContext, dossierUrls } from "../research.ts";
import { canUsePaidEmployee } from "../access.ts";
import { loadSkill } from "../skills.ts";
import { editPass } from "../editor.ts";
import { factcheckPass } from "../factcheck.ts";
import { cleanDangling, extractConfirmNotes, markUnsourcedStats, stripInventedUrls, unwrapModelJson } from "../cleanup.ts";
import { buildReport } from "../format.ts";
import { parseLanding, renderLandingSections, countWords } from "../landing.ts";
import type { WidgetData } from "../widget.ts";
import type { CommandResult } from "../router.ts";

const writeSystem = (): string => loadSkill("copywriting") || `Ты — копирайтер. Напиши готовый текст страницы по задаче и досье клиента: H1, структура по услугам и болям, один главный CTA. Опора только на досье; цифры без источника помечай [подтвердить у клиента]. На русском, без воды и AI-штампов.`;

export function buildWritePrompt(topic: string, history = "", client = ""): string {
  const ctx = client ? `${client}\n` : "";
  const hist = history
    ? `\n\nНедавний контекст этой темы (подтверждённые факты из разбора сайта и прошлых ответов штата — используй их в тексте):\n${history}`
    : "";
  return `${ctx}Задача: напиши готовый текст — ${topic}${hist}`;
}

export async function runWrite(ctx: ThreadContext, topic: string, opts: { skipPasses?: boolean } = {}): Promise<string | CommandResult> {
  const arg = topic.trim();
  if (!arg) {
    return "Формат: /write <тема страницы или статьи>\nПример: /write страница выездной диагностики автоэлектрика в Алчевске";
  }
  if (!canUsePaidEmployee(ctx.accountId, ctx.userId ?? 0, "copywriter")) {
    return "✍️ Копирайтер — платный сотрудник: $19/мес за сотрудника или весь штат в тарифе «Команда» ($49/мес). Оплата — в Магазине пульта (Stars), пока доступ открыт владельцу проекта и платным аккаунтам из списка. Бесплатный штат работает полностью: Брифёр (/brief) и SEO-аналитик (/analyze).";
  }
  // Как в /brief: недавняя история темы — контекст для текста.
  const thread = getThread(ctx);
  const history = thread
    .slice(-8)
    .map((m) => `${m.role === "user" ? "клиент" : "бот"}: ${m.text.slice(0, 500)}`)
    .join("\n");
  const dossier = resolveActiveClient(ctx);
  const web = await gatherWebContext([arg, `${arg} ${dossier?.region ?? ""}`.trim(), `${dossier?.business ?? ""} ${dossier?.region ?? ""}`.trim()], dossierUrls(dossier));
  const prompt0 = buildWritePrompt(arg, history, getClientContext(ctx) + (web ? `\n\n${web}` : ""));
  // Подтверждённые факты ищем по ВСЕЙ сохранённой истории темы, а не по окну последних 8:
  // в 092a разбор B1 с ценой и телефоном оказался вне окна /write, и блок фактов пришёл пустым.
  const factSource = thread.map((m) => m.text).join("\n");
  const facts = [...new Set(factSource.match(/\+7 \(\d{3}\) [\d-]+|от 2 500 ₽|от 30 мин|гаранти\w* от 14 дней/gi) ?? [])];
  const prompt = facts.length ? `${prompt0}\n\nПОДТВЕРЖДЁННЫЕ ФАКТЫ ИЗ ИСТОРИИ ТЕМЫ (используй дословно в тексте, НЕ помечай [подтвердить у клиента]):\n${facts.join("\n")}` : prompt0;
  // 4000 токенов одной генерации — это 130+ с, шлюз обрывает на ~120 с (HTTP 524).
  // Первый вызов укладывается в 2800, недостающие блоки дописывает второй (ниже).
  const raw0 = await chatRetry("writing", writeSystem(), prompt, { maxTokens: 2800, temperature: 0.6 });
  let raw = unwrapModelJson(raw0.split("МАТЕРИАЛЫ ПРЕДЫДУЩИХ ШАГОВ")[0].trimEnd());
  // 0.21: текст может обрезаться на бюджете — одна догенерация с хвостом как контекстом.
  if (!opts.skipPasses && countWords(raw) < 900) {
    try {
      const tail = raw.slice(-900);
      const more = await chatRetry(
        "writing",
        writeSystem(),
        `${prompt}\n\nТЕКСТ УЖЕ НАЧАТ (продолжи с места обрыва, начало не повторяй, сохраняй заголовки и тон). Доведи объём до 1200–1500 слов: добавь недостающие блоки — цена, этапы работы, FAQ из 4–6 вопросов, финальный CTA. Не повторяй написанное. Хвост текста:\n…${tail}`,
        { maxTokens: 2600, temperature: 0.5 },
      );
      const cont = unwrapModelJson(more.split("МАТЕРИАЛЫ ПРЕДЫДУЩИХ ШАГОВ")[0].trimEnd())
        .replace(/^#{1,3}\s*Текст:\s*.+\n?/i, "")
        .trim();
      if (countWords(cont) > 120) raw = `${raw.trimEnd()}\n\n${cont}`;
    } catch (e) {
      console.warn(`[write] догенерация не удалась (${(e as Error).message}) — отдаю как есть`);
    }
  }
  const cleaned = markUnsourcedStats(stripInventedUrls(cleanDangling(raw), prompt), prompt);
  const edited = opts.skipPasses ? cleaned : await editPass(cleaned, "Текст копирайтера /write", getClientContext(ctx));
  const checked = opts.skipPasses ? edited : await factcheckPass(edited, "Текст копирайтера /write", prompt);
  // Финальная чистка ПОСЛЕ фактчека и редактора — как в 0.8.8 для /brief и /smm:
  // снятая пометка не должна оставлять обрывок «—.», доли и URL вне материалов чистим повторно.
  // 0.9.4: \s захватывал перевод строки и склеивал строки таблицы (092a). Только пробелы/табы внутри строки,
  // lookahead — чтобы две пустые ячейки подряд закрывались обе.
  const noEmptyCells = checked.replace(/\|[ \t]*(?=\|)/g, "| [подтвердить у клиента] ");
  const text = opts.skipPasses ? checked : markUnsourcedStats(stripInventedUrls(cleanDangling(noEmptyCells), prompt), prompt);
  // Пометки «подтвердить» — служебные: в отчёт отдельным блоком, из тела статьи вон.
  const withNotes = opts.skipPasses ? { text, notes: [] as string[] } : extractConfirmNotes(text);
  addMsg(ctx, "bot", withNotes.text.slice(0, 500));
  if (opts.skipPasses) return withNotes.text;
  // Статья — документ: вступление и блоки H2 отдельными секциями, в шапке оглавление.
  const doc = parseLanding(withNotes.text);
  const landingSections = renderLandingSections(doc, text);
  const confirmSection = landingSections.find((sec) => /что подтвердить/i.test(sec.label));
  const sections = landingSections.filter((sec) => !/что подтвердить/i.test(sec.label));
  const confirmLines = (confirmSection?.markdown ?? "")
    .split("\n")
    .map((l) => l.replace(/^\s*#{1,6}\s*/, "").replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
    .filter((l) => l && !/^что подтвердить/i.test(l));
  const manualChecks = [...new Set([
    ...withNotes.notes.map((n) => n.replace(/\.$/, "")),
    ...confirmLines.map((l) => l.replace(/\.$/, "")),
    "Сверьте цены, сроки, гарантии и контакты с досье клиента.",
    "Проверьте заголовок, CTA и ссылки перед публикацией.",
  ])].map((l) => (l.endsWith(".") ? l : `${l}.`));
  const report = buildReport({
    title: `Текст: ${arg.slice(0, 80)}`,
    subtitle: `Копирайтер · Neuro_M_A — ${doc.words} слов, проверьте перед публикацией`,
    plan: sections.length > 2 ? sections.map((sec) => sec.label) : undefined,
    sections,
    manualChecks,
  });
  const widgetData: WidgetData = {
    title: `Текст: ${arg.slice(0, 90)}`,
    subtitle: "Копирайтер · Neuro_M_A",
    sections: sections.slice(0, 3).map((sec) => ({ label: sec.label, text: sec.markdown.slice(0, 700) })),
  };
  return { text: withNotes.text, attachments: [{ filename: `write-${Date.now()}.html`, html: report }], report: widgetData, manualChecks };
}
