// Кластеризатор (/cluster) — группировка и расширение ключей по интенту.
// Качество проверяется кодом: потерянные и разрезанные ключи, неподтверждённые атрибуты
// («круглосуточно» без досье) ловятся программно и чинятся одним ремонтным вызовом.
import { chat } from "../llm.ts";
import { canUsePaidEmployee } from "../access.ts";
import { addMsg, type ThreadContext } from "../context.ts";
import { buildReport, intentStatsFromTable } from "../format.ts";
import { getClientContext, resolveActiveClient } from "../clients.ts";
import { gatherWebContext, dossierUrls } from "../research.ts";
import { loadSkill } from "../skills.ts";
import { enforceMarkers } from "../repair.ts";
import { cleanDangling, collapseTableBlankLines, fixSiteMentions, markUnsourcedStats, stripInventedUrls } from "../cleanup.ts";
import type { WidgetData } from "../widget.ts";
import type { CommandResult } from "../router.ts";

const clusterSystem = (): string => loadSkill("keyword-research") || `Ты — senior SEO-специалист по семантике. Сгруппируй ключи по интенту таблицей: Кластер | Ключи | Интент | Каннибализация-риск | Рекомендуемая страница. Каждый ключ — полная фраза, гео только внутри фразы с услугой. Все входные ключи распределяй без потерь, новые помечай «+», после таблицы — 4 рекомендации с приоритетом. На русском, без воды.`;

/** Входные ключи (список через запятую или точку с запятой), которых нет в выдаче дословно. Разрезанная фраза считается потерянной. */
export function findMissingKeys(input: string, output: string): string[] {
  if (!/[,;]/.test(input)) return [];
  const out = output.toLowerCase();
  return input.split(/[,;]/).map((s) => s.trim()).filter((k) => k.length >= 3).filter((k) => !out.includes(k.toLowerCase()));
}

/** Ключи из таблицы выдачи: вторая колонка, разделитель «;», маркер «+» снимается. */
export function extractClusterKeys(output: string): string[] {
  const keys: string[] = [];
  for (const line of output.split("\n")) {
    const t = line.trim();
    if (!t.startsWith("|")) continue;
    const cells = t.split("|").map((c) => c.trim());
    const keyCell = cells[2] ?? "";
    if (!keyCell || /^-+$/.test(keyCell) || keyCell === "Ключи") continue;
    for (const k of keyCell.split(";")) {
      const key = k.trim().replace(/^\+\s*/, "");
      if (key) keys.push(key);
    }
  }
  return keys;
}

const ATTR_PATTERNS: Array<[RegExp, string]> = [
  [/круглосуточ/i, "круглосуточно"],
  [/24\s*\/\s*7/, "24/7"],
  [/без выходных/i, "без выходных"],
  [/гаранти/i, "гарантия"],
  [/скидк/i, "скидка"],
  [/бесплатн/i, "бесплатно"],
  [/лучш(ий|ая|ее|ие)/i, "лучший"],
  [/дешевле всех/i, "дешевле всех"],
  [/за\s+\d+\s*мин/i, "срок в минутах"],
];

function geoWordsFrom(allowedText: string): Set<string> {
  const words = new Set<string>();
  const m = allowedText.match(/География:\s*([^\n]+)/i);
  if (m) for (const w of m[1].toLowerCase().split(/[^a-zа-яё0-9]+/i)) if (w.length >= 4) words.add(w);
  return words;
}

/** Дефекты выдачи кластера: разрезанные ключи (гео без услуги) и атрибуты без подтверждения во входе/досье. */
export function findClusterDefects(output: string, allowedText: string): string[] {
  const defects: string[] = [];
  const allowed = allowedText.toLowerCase();
  const geo = geoWordsFrom(allowedText);
  for (const key of extractClusterKeys(output)) {
    const words = key.toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length === 1 && geo.has(words[0])) {
      defects.push(`разрезанный ключ «${key}»: гео без услуги — склей с услугой в полную фразу`);
    }
    for (const [re, label] of ATTR_PATTERNS) {
      if (re.test(key) && !re.test(allowed)) defects.push(`неподтверждённый атрибут «${label}» в ключе «${key}»`);
    }
  }
  return [...new Set(defects)];
}

/** Таблица кластеров без строки-разделителя markdown получает её кодом, а заголовок — ведущий и замыкающий |. */
export function ensureClusterTableSeparator(text: string): string {
  const lines = text.split("\n");
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    out.push(lines[i]);
    const t = lines[i].trim();
    if (!(/Кластер/.test(t) && /Ключи/.test(t) && /Интент/.test(t))) continue;
    const next = (lines[i + 1] ?? "").trim();
    if (/^\|?[\s:|-]+\|?$/.test(next) && next.includes("-")) continue;
    const cols = t.replace(/^\||\|$/g, "").split("|").length;
    if (!t.startsWith("|")) out[out.length - 1] = `| ${t} |`;
    out.push(`| ${Array.from({ length: cols }, () => "---").join(" | ")} |`);
  }
  return out.join("\n");
}

export async function runCluster(ctx: ThreadContext, input: string): Promise<CommandResult> {
  if (!input.trim()) {
    return { text: "Формат: /cluster <тема> или /cluster ключ1, ключ2, ключ3\nПример: /cluster беговые кроссовки" };
  }
  if (!canUsePaidEmployee(ctx.accountId, ctx.userId ?? 0, "cluster")) {
    return { text: "🗂 Кластеризатор — платный сотрудник: $19/мес или весь штат в тарифе «Команда» ($49/мес). Откроется после оплаты в Магазине пульта. Бесплатная альтернатива: Брифёр (/brief) — готовое ТЗ по вашей теме без семантики." };
  }
  const clientContext = getClientContext(ctx);
  const dossier = resolveActiveClient(ctx);
  const web = await gatherWebContext([input.trim(), `${input.trim()} ${dossier?.region ?? ""}`.trim(), `${dossier?.business ?? ""} ${dossier?.region ?? ""}`.trim()], dossierUrls(dossier));
  const webBlock = web ? `\n\n${web}` : "";
  let raw = await chat("writing", clusterSystem(), clientContext + input.trim() + webBlock, {
    maxTokens: 2600,
    temperature: 0.4,
  });
  const originalInput = input.split("МАТЕРИАЛЫ ПРЕДЫДУЩИХ ШАГОВ")[0].trim();
  const clean = (s: string) => ensureClusterTableSeparator(s.replace(/<br[^>]*>/gi, "; ").split("МАТЕРИАЛЫ ПРЕДЫДУЩИХ ШАГОВ")[0].trimEnd());
  raw = fixSiteMentions(collapseTableBlankLines(clean(raw)), dossier?.site);
  let missing = findMissingKeys(originalInput, raw);
  let defects = findClusterDefects(raw, `${originalInput}\n${clientContext}`);
  if (missing.length || defects.length) {
    console.warn(`[cluster] дефекты выдачи: потеряно=${missing.join(", ") || "нет"}; ${defects.join("; ") || "нет"} — пробую автоисправление`);
    try {
      const repaired = clean(await chat("writing", clusterSystem(), `${clientContext}${webBlock}\nИсходные ключи: ${input.trim()}\n\nПредыдущая кластеризация содержит дефекты:\n${[...missing.map((k) => `- потерян ключ: ${k}`), ...defects.map((d) => `- ${d}`)].join("\n")}\nВерни ту же таблицу исправленной: все входные ключи — дословно и целиком, разрезанные фразы склей (гео — внутри фразы с услугой), неподтверждённые атрибуты из ключей убери. Остальные ключи не удаляй. После таблицы — те же 4 рекомендации.`, { maxTokens: 2600, temperature: 0.3 }));
      const stillMissing = findMissingKeys(originalInput, repaired);
      const stillDefects = findClusterDefects(repaired, `${originalInput}\n${clientContext}`);
      if (stillMissing.length + stillDefects.length < missing.length + defects.length) {
        raw = repaired; missing = stillMissing; defects = stillDefects;
        console.warn(`[cluster] автоисправление: осталось потеряно=${missing.join(", ") || "нет"}, дефектов=${defects.length}`);
      }
    } catch (e) {
      console.warn(`[cluster] автоисправление не удалось (${(e as Error).message}) — отдаю исходник с предупреждением`);
    }
  }
  raw = await enforceMarkers("writing", clusterSystem(), raw, ["Каннибализация"], `кластеризация ключей: ${originalInput.slice(0, 200)}`, { maxTokens: 1800, temperature: 0.3 });
  // 0.22: цифры частотности и объёмов вне входного списка ключей — с пометкой, а не как факт.
  raw = markUnsourcedStats(stripInventedUrls(cleanDangling(raw), originalInput), originalInput);
  const issues = [...missing.map((k) => `не распределён ключ «${k}»`), ...defects];
  const text = issues.length ? `${raw}\n\n⚠️ Проверка качества: ${issues.join("; ")}. Проверь вручную.` : raw;
  addMsg(ctx, "bot", text.slice(0, 500));
  const manualChecks = [
    ...(issues.length ? [`Проверка кода нашла: ${issues.join("; ")}.`] : []),
    "Проверьте, что все входные ключи распределены без потерь.",
    "Сверьте частотность и рекомендуемые страницы с сайтом клиента.",
    "Убедитесь, что кластеры не конкурируют за одну страницу.",
  ];

  const report = buildReport({
    title: "Кластеризация ключей",
    subtitle: `Вход: ${input.slice(0, 120)}`,
    sections: [{ label: "Кластеры и структура", markdown: text }],
    stats: intentStatsFromTable(text),
    manualChecks,
  });

  const widgetData: WidgetData = {
    title: "Кластеризация ключей",
    subtitle: input.slice(0, 90),
    sections: [{ label: "Кластеры", text: text.slice(0, 900) }],
    stats: intentStatsFromTable(text),
  };

  return {
    text,
    attachments: [{ filename: `cluster-${Date.now()}.html`, html: report }],
    report: widgetData,
    manualChecks,
  };
}
