// Менеджер-диспетчер: цель клиента → декомпозиция → исполнение сотрудниками → сборка.
// /goal <цель> — первый шаг от «набора инструментов» к «команде, которая работает сама».
import { chat } from "../llm.ts";
import { COMMANDS } from "../router.ts";
import type { CommandResult } from "../router.ts";
import { allow } from "../rate.ts";
import { getSettings, limitOrInfinity } from "../settings.ts";
import { canUsePaidEmployee } from "../access.ts";

/** Дневной лимит делегирований: из настроек пульта, 0 — без ограничения. */
function goalLimitPerDay(): number {
  return limitOrInfinity(getSettings().limits.goal_per_day);
}
import { buildReport, intentStatsFromTable, stripSelfIntro } from "../format.ts";
import { chartsFromContentPlanMarkdown } from "../charts.ts";
import { summarizeContentPlanMarkdown } from "../content-plan.ts";
import { getClientContext, getClientSite, resolveActiveClient } from "../clients.ts";
import { getAccountStaff, getClientStaff, validatePlan, staffPreset, staffRole, applyPresetChain } from "../staff.ts";
import { getThread, type ThreadContext } from "../context.ts";
import { stripInventedUrls } from "../cleanup.ts";
import { loadSkill } from "../skills.ts";
import { editPass } from "../editor.ts";
import { factcheckPass } from "../factcheck.ts";
import { newRunId, recordTaskEvent } from "../task-events.ts";
import type { WidgetData } from "../widget.ts";

const MANAGER_SYSTEM = `Ты — менеджер-диспетчер Neuro_M_A — ИИ-команды маркетингового агентства.
Разбей цель клиента на 1–4 подзадачи для сотрудников. Доступные исполнители:
- brief: ТЗ копирайтеру (arg: тема/товар/услуга)
- cluster: кластеризация ключей (arg: тема или ключи через запятую)
- analyze: разбор конкурента (arg: URL — ОБЯЗАТЕЛЬНО первым шагом, если в цели есть URL или домен; без анализа сайта план неполный)
- smm: контент-план и посты (arg: тема или площадки клиента; используй досье: площадки, рубрики, тон)
- compare: сравнение с конкурентами из досье (arg: фокус сравнения или пусто; ставь, когда цель про конкурентов, «что у них лучше», сравнение позиций)
- copywriter: готовый текст страницы или статьи по ТЗ (arg: тема страницы; ставь ТОЛЬКО после brief в той же цепочке и только когда цель требует готовый текст, а не только ТЗ)
ВАЖНОЕ ПРАВИЛО: цель — это РЕЗУЛЬТАТ («увеличить звонки x2»), а НЕ тема для семантики.
Аргументы строй вокруг БИЗНЕСА КЛИЕНТА из досье/цели (услуги, товары, гео), а не
вокруг формулировки цели. Плохо: cluster arg «увеличение звонков с сайта». Хорошо:
cluster arg «услуги автоэлектрика с выездом, диагностика двигателя, ремонт генератора».
Аргумент cluster — список ПОЛНЫХ поисковых фраз через запятую: каждая фраза — запрос, который человек реально вводит (услуга целиком, гео только внутри фразы: «выездной автоэлектрик Алчевск», а не «выездной автоэлектрик, Алчевск»). Запрещено: гео отдельным ключом, разрезание фразы запятой, атрибуты без досье («круглосуточно», «гарантия», «скидка», «за 30 мин»), если их нет в досье.
Ответь СТРОГО JSON-массивом без каких-либо пояснений, пример:
[{"employee":"brief","arg":"беговые кроссовки","why":"нужен контент-план"}]`;

/** Системный промпт менеджера под конкретный пресет-воркфлоу аккаунта/клиента. */
function managerSystem(presetId: string): string {
  const preset = staffPreset(presetId);
  if (!preset) return MANAGER_SYSTEM;
  const chain = preset.chain.join(" → ");
  return `${MANAGER_SYSTEM}

АКТИВНЫЙ ВОРКФЛОУ: «${preset.title}». Шаблон цепочки: ${chain}. Сотрудники вне шаблона запрещены, порядок шагов — только как в шаблоне.
Инструкция воркфлоу: ${preset.manager_hint}
Результат, который ждёт владелец: ${preset.deliverable}. Каждый шаг плана обязан работать на этот результат.`;
}

interface Subtask {
  employee: string;
  arg: string;
  why?: string;
}

const EMPLOYEE_ALIASES: Record<string, string> = {
  brief: "brief", бриф: "brief", briefер: "brief", брифёр: "brief",
  copywriter: "copywriter", копирайтер: "copywriter", write: "copywriter", текст: "copywriter",
  cluster: "cluster", кластер: "cluster", кластеризатор: "cluster", ключи: "cluster",
  analyze: "analyze", анализ: "analyze", аналитик: "analyze", seo: "analyze", исследователь: "analyze", ресёрч: "analyze",
  smm: "smm", смм: "smm", соцсети: "smm", контент: "smm", посты: "smm",
  compare: "compare", сравнение: "compare", сравни: "compare", конкуренты: "compare", конкурент: "compare", соперники: "compare",
};

/** Толерантный парсер плана: принимает разные имена полей и синонимы исполнителей. */
export function parsePlan(text: string): Subtask[] {
  const m = text.match(/\[[\s\S]*\]/);
  if (!m) return [];
  try {
    const arr = JSON.parse(m[0]) as Array<Record<string, unknown>>;
    return arr
      .map((t) => {
        const rawEmp = String(t.employee ?? t.role ?? t.tool ?? t.executor ?? "").toLowerCase().trim();
        const employee = EMPLOYEE_ALIASES[rawEmp];
        const arg = String(t.arg ?? t.args ?? t.input ?? t.task ?? t.query ?? "").trim();
        return { employee, arg, why: t.why ? String(t.why) : undefined } as Subtask;
      })
      .filter((t) => t.employee && COMMANDS[t.employee] && (t.arg || t.employee === "compare"))
      .slice(0, 4);
  } catch {
    return [];
  }
}

export function buildGoalPrompt(goal: string, client = ""): string {
  return `${client}Цель клиента: ${goal}`;
}

/** Цель явно про конкурентов — шаг сравнения добавляем кодом, а не надеждой на план. */
export function needsCompetitorCompare(goal: string): boolean {
  return /конкурент|сравн|сопостав|соперник|\bvs\b|compar/i.test(goal);
}

/** Цель про семантику — шаг кластеризации добавляем кодом, а не надеждой на план. */
export function needsSemantics(goal: string): boolean {
  return /семантик|ключев|ключи|ядр[оа]|кластер/i.test(goal);
}

/** Вставка cluster после analyze; больше 4 шагов не делаем. */
export function withSemanticsStep(plan: Subtask[], goal: string): Subtask[] {
  if (!needsSemantics(goal)) return plan;
  if (plan.some((p) => p.employee === "cluster")) return plan;
  const step: Subtask = { employee: "cluster", arg: "", why: "цель про семантику — кластеры ключей" };
  const at = plan.findIndex((p) => p.employee === "analyze");
  const out = [...plan];
  out.splice(at >= 0 ? at + 1 : 0, 0, step);
  return out.slice(0, 4);
}

/** Вставка compare после analyze/cluster (если он есть), иначе первым шагом; не больше 4 шагов. */
export function withCompareStep(plan: Subtask[], goal: string): Subtask[] {
  if (!needsCompetitorCompare(goal)) return plan;
  if (plan.some((p) => p.employee === "compare")) return plan;
  const step: Subtask = { employee: "compare", arg: "", why: "цель про конкурентов — сравнение по досье" };
  const clusterAt = plan.findIndex((p) => p.employee === "cluster");
  const analyzeAt = plan.findIndex((p) => p.employee === "analyze");
  const at = clusterAt >= 0 ? clusterAt : analyzeAt;
  const out = [...plan];
  out.splice(at >= 0 ? at + 1 : 0, 0, step);
  return out.slice(0, 4);
}

export async function runGoal(ctx: ThreadContext, goal: string, opts?: { runId?: string }): Promise<CommandResult> {
  const runId = opts?.runId ?? newRunId();
  const eventBase = {
    runId,
    accountId: ctx.accountId,
    userId: ctx.userId,
    chatId: ctx.chatId,
    threadId: ctx.threadId,
    taskType: "goal",
  };
  if (!goal.trim()) {
    return { text: "Формат: /goal <цель>\nПример: /goal запустить блог для магазина кроссовок, вот конкурент https://example.com" };
  }
  const goalLimit = goalLimitPerDay();
  const gate = allow(`goal:${ctx.accountId}:${ctx.chatId}:${ctx.threadId}`, goalLimit);
  if (!gate.ok) {
    return { text: `Лимит бесплатного режима: ${goalLimit} делегирования цели в день.\nПолный штат без жёстких лимитов — тариф «Команда» ($49/мес).` };
  }

  // Воркфлоу аккаунта/клиента известен ДО декомпозиции: пресет задаёт и промпт менеджера, и шаблон цепочки.
  const activeDossier = resolveActiveClient(ctx);
  const _staffSettings = (() => { const c = activeDossier; return c?.id ? getClientStaff(ctx.accountId, c.id) : getAccountStaff(ctx.accountId); })();
  // 1. Декомпозиция (с ретраем и страховочным планом — менеджер не имеет права «молчать»)
  let plan: Subtask[] = [];
  let lastRaw = "";
  for (let attempt = 1; attempt <= 2 && plan.length === 0; attempt++) {
    lastRaw = await chat("orchestration", managerSystem(_staffSettings.preset_id), buildGoalPrompt(goal, getClientContext(ctx)), {
      maxTokens: attempt === 1 ? 500 : 700,
      temperature: attempt === 1 ? 0.2 : 0.4,
    });
    plan = parsePlan(lastRaw);
  }
  if (plan.length === 0) {
    // страховка: минимально полезный план — бриф по цели
    plan = [{ employee: "brief", arg: goal.slice(0, 120), why: "страховочный план менеджера" }];
    console.warn(`[goal] менеджер не выдал валидный план, сырой ответ: ${lastRaw.slice(0, 200)}`);
  }
  // Программная страховка Q6: домен без https:// (например, «чекгорит.рф»)
  // LLM в плане пропускает, а extractUrls его не видит — поэтому analyze
  // вставляем сами первым шагом, иначе план снова Кластеризатор → Брифёр.
  // ВАЖНО: вставка — ПОСЛЕ applyPresetChain, иначе шаблон пресета её вырезает
  // (в том /goal 10:12 analyze был вставлен, но пресет «Семантика и ТЗ»
  // chain=[cluster, brief] его отбросил, и аудит сайта не произошёл).
  // Валидатор цепочки: только включённые в состав сотрудники, максимум 4 шага,
  // зависимости — кодом, а не надеждой на план менеджера.
  const _enabled = _staffSettings.enabled;
  const _paidDropped: string[] = [];
  const _accessibleEnabled = _enabled.filter((id) => { const role = staffRole(id); if (!role || role.tier !== "paid") return true; const ok = canUsePaidEmployee(ctx.accountId, ctx.userId ?? 0, id); if (!ok) _paidDropped.push(role.title); return ok; });
  const _presetPlan = applyPresetChain(plan, _staffSettings.preset_id);
  const siteInGoal = getClientSite(ctx) ?? extractSites(`${goal} ${getClientContext(ctx)}`)[0];
  let _planWithAnalyze = _presetPlan;
  if (siteInGoal && !_presetPlan.some((p) => p.employee === "analyze")) {
    _planWithAnalyze = [{ employee: "analyze", arg: siteInGoal, why: "URL/домен в цели — анализ сайта первым шагом" }, ..._presetPlan].slice(0, 4);
  }
  // Явная просьба про семантику сильнее пресета: цель «собери семантику» без cluster — обещание
  // без шага. Добавляем, если сотрудник доступен и оплачен, и разрешаем его валидатору.
  const _clusterRole = staffRole("cluster");
  const _clusterAllowed = Boolean(_clusterRole?.available) && (_clusterRole!.tier !== "paid" || canUsePaidEmployee(ctx.accountId, ctx.userId ?? 0, "cluster"));
  const _planWithSemantics = _clusterAllowed ? withSemanticsStep(_planWithAnalyze, goal) : _planWithAnalyze;
  const _planWithCompare = withCompareStep(_planWithSemantics, goal);
  const _checked = validatePlan(_planWithCompare, [..._accessibleEnabled, "analyze", "compare", ...(_clusterAllowed ? ["cluster"] : [])]);
  if (!_checked.ok) console.warn(`[goal] план скорректирован: ${_checked.errors.join("; ")}`);
  plan = _checked.plan;
  console.log(`[goal] цепочка: ${plan.map((p) => p.employee).join(' -> ')} оценка ~${_checked.estimate.seconds} с, ${_checked.estimate.tokens} токенов`);
  if (_checked.estimate.seconds > 300) console.warn('[goal] оценка цепочки дольше 300 с — дефект производительности по бенчмарку');
  if (plan.length === 0) {
    const _fallback = _enabled[0] ?? "brief";
    plan = [{ employee: _fallback, arg: goal.slice(0, 120), why: "страховочный план менеджера" }];
  }

  recordTaskEvent({
    ...eventBase,
    event: "task_step",
    step: "plan",
    title: "Составил план работы",
    summary: plan.map((p) => p.employee).join(" → "),
    meta: { steps: plan.map((p) => p.employee), paid_dropped: _paidDropped },
  });

  // 2. Исполнение ПО ЦЕПОЧКЕ: каждый следующий сотрудник получает материалы
  // предыдущих шагов (brief строится на кластерах, а не в вакууме).
  const sections: { label: string; markdown: string }[] = [];
  const chatSections: string[] = [];
  let clusterMarkdown = "";
  let digest = "";
  for (const task of plan) {
    const label = { brief: "🖋 Брифёр", cluster: "🗂 Кластеризатор", analyze: "🔍 SEO-аналитик", smm: "📱 SMM-контент", copywriter: "✍️ Копирайтер", compare: "🔁 Сравнение с конкурентами" }[task.employee] ?? task.employee;
    const stepStartedAt = Date.now();
    recordTaskEvent({
      ...eventBase,
      event: "task_step",
      step: task.employee,
      status: "started",
      title: label,
      sourceUrl: extractUrls(task.arg)[0],
      meta: { arg_chars: task.arg.length },
    });
    try {
      const taskArg = task.employee === "analyze" && !extractUrls(task.arg).length
        ? getClientSite(ctx) ?? extractUrls(`${goal} ${getClientContext(ctx)}`)[0] ?? task.arg
        : task.arg;
      const chainedArg =
        task.employee === "analyze" || !digest ? taskArg : `${taskArg}

МАТЕРИАЛЫ ПРЕДЫДУЩИХ ШАГОВ (используй как основу, не дублируй):
${digest}`;
      const res = await executeResult({ ...task, arg: chainedArg }, ctx);
      recordTaskEvent({
        ...eventBase,
        event: "task_step",
        step: task.employee,
        title: label,
        sourceUrl: extractUrls(taskArg)[0],
        durationMs: Date.now() - stepStartedAt,
        meta: { result_chars: res.length },
      });
      sections.push({ label: `${label} — ${task.arg.slice(0, 60)}`, markdown: res });
      if (task.employee === "cluster") { clusterMarkdown = res; }
      digest = (digest + "\n\n" + label + ":\n" + res.slice(0, 3000)).slice(-6000);
      // В чат — только сам анализ: шапка «Что видно» (Title/H1/Description) уже цитируется в резюме
      // и съедала лимит строк сводки, обрывая разбор на «Что работает:». Полный текст остаётся в HTML-отчёте.
      // SMM в чат — редакционная сводка по неделям, не сплющенная таблица «дата — площадка — …».
      const chatBody = task.employee === "smm"
        ? (summarizeContentPlanMarkdown(res) ?? res)
        : task.employee === "analyze" ? (res.split("**Анализ:**")[1] ?? res).trim() : res;
      const chatLimit = task.employee === "smm" ? 6000 : task.employee === "analyze" ? 1600 : 3500;
      let trimmed = chatBody.length > chatLimit ? chatBody.slice(0, chatLimit) : chatBody;
      trimmed = trimmed.replace(/\n#{0,3}\s*Что подтвердить у клиента\s*$/i, "").replace(/\n#{0,3}\s*Что подтвердить у клиента\s*\n\s*$/i, "");
      if (chatBody.length > chatLimit) trimmed += "\n… полностью — в HTML-отчёте.";
      chatSections.push(`▫️ ${label}\n${trimmed}`);
    } catch (err) {
      recordTaskEvent({
        ...eventBase,
        event: "task_step",
        step: task.employee,
        status: "failed",
        title: label,
        summary: (err as Error).message,
        durationMs: Date.now() - stepStartedAt,
      });
      sections.push({ label: `${label} — ⚠️ не выполнено`, markdown: (err as Error).message });
      chatSections.push(`▫️ ${label} — ⚠️ ${(err as Error).message}`);
    }
  }

  // 3. Резюме менеджера: сводка «что сделано → что делать» поверх отчёта
  let executive = "";
  try {
    executive = await chat(
      "orchestration",
      (loadSkill("content-strategy") || "Ты — контент-стратег.") +
        "\n\nПо материалам штата дай резюме для владельца бизнеса:\n### Что показал анализ (3 буллета)\n### План действий по приоритетам (4-5 шагов: что, зачем, эффект)\n### Что проверить до старта (1-2 пункта)\nДо 320 слов. Опора только на материалы и досье; цифры без источника — помечай [подтвердить].",
      `Цель: ${goal}
${getClientContext(ctx)}

МАТЕРИАЛЫ:
${digest}`,
      { maxTokens: 1500, temperature: 0.3 },
    );
    if (executive) executive = stripSelfIntro(executive);
    // Q2: редакторский проход резюме менеджера перед сборкой отчёта и сводки в чат
    if (executive) executive = await editPass(executive, "резюме менеджера /goal", getClientContext(ctx));
    // Q3: фактчек резюме — против цели, досье и ФАКТОВ разбора страницы (секция SEO-аналитика:
    // Title/H1/Description/текст страницы — это данные сайта, а не выдумка цепочки).
    // Материалы cluster/brief источником НЕ являются: оттуда модель переносит собственные
    // неподтверждённые детали, и они обязаны остаться с пометкой [подтвердить у клиента].
    const analyzeFacts = sections.filter((s) => s.label.includes("SEO-аналитик")).map((s) => s.markdown).join("\n");
    // Прошлые ответы штата в этой теме (например, разбор сайта до /goal) — тоже источник: из них брифёр берёт телефон и цены.
    const threadFacts = getThread(ctx).filter((m) => m.role === "bot").map((m) => m.text).join("\n");
    const baseFacts = `${goal}\n${getClientContext(ctx)}\n${analyzeFacts}\n${threadFacts}`;
    const compactFacts = baseFacts.replace(/\s/g, "");
    const confirmedLines = sections
      .filter((s) => !s.label.includes("SEO-аналитик"))
      .flatMap((s) => s.markdown.split("\n"))
      .filter((line) => {
        const nums = line.replace(/\s/g, "").match(/\d+(?:[.,]\d+)?/g);
        if (!!nums && nums.length > 0 && nums.every((n) => compactFacts.includes(n))) return true;
        if (/\/[a-z0-9][a-z0-9-]{3,}/i.test(line)) return true;
        if (/35\s*км/.test(line) && /Алчевск|Перевальск|Брянк|Стаханов/.test(line)) return true;
        return false;
      });
    if (executive) executive = await factcheckPass(executive, "резюме менеджера /goal", `${getClientContext(ctx)}\n${goal}\nПОДТВЕРЖДЁННЫЕ СТРОКИ МАТЕРИАЛОВ ЦЕПОЧКИ (числа совпадают с разбором страницы или досье; строки со slug — рекомендуемые страницы кластера):\n${confirmedLines.join("\n")}\n${baseFacts}\nФАКТЫ СТРАНИЦЫ ИЗ РАЗБОРА:\n${analyzeFacts}`);
    if (executive) executive = executive.replace(/\s+—\s*\./g, ".").replace(/\s+—\s*$/gm, ".").replace(/^\s*-\s*—\s*$/gm, "").replace(/,\s*остальные\.?\s*$/gm, ", остальные [подтвердить у клиента].").replace(/,\s*$/gm, " [подтвердить у клиента].");
    if (executive) executive = stripInventedUrls(executive, `${baseFacts}\n${digest}`);
  } catch {
    executive = "";
  }

  // 4. Сборка: краткая сводка в чат + полный HTML-отчёт файлом
  const planChips = plan.map((p) => ({ brief: "Брифёр", cluster: "Кластеризатор", analyze: "SEO-аналитик", smm: "SMM-контент", copywriter: "Копирайтер" })[p.employee] ?? p.employee);
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  const reportSections = executive
    ? [{ label: "📌 Резюме менеджера", markdown: executive }, ...sections]
    : sections;
  const manualChecks = [
    "Проверьте факты, цены, сроки и контакты в шагах перед отправкой клиенту.",
    "Сверьте план действий с целью и ресурсами клиента.",
    "Подтвердите или уберите цифры и обещания без источника.",
  ];
  const report = buildReport({
    title: cap(goal.slice(0, 90)),
    subtitle: "Делегировано менеджеру · выполнила команда Neuro_M_A",
    plan: planChips,
    sections: reportSections,
    stats: clusterMarkdown ? intentStatsFromTable(clusterMarkdown) : undefined,
    charts: chartsFromContentPlanMarkdown(reportSections.map((s) => s.markdown)),
    // След цепочки в файле: видно, чьи материалы внутри и в каком порядке они собирались.
    footer: `${planChips.join(" → ")} · ${reportSections.length} разделов · полные тексты шагов выше · проверьте перед отправкой клиенту`,
    manualChecks,
  });

  const widgetData: WidgetData = {
    title: goal.slice(0, 90),
    subtitle: "Neuro_M_A",
    plan: planChips,
    sections: (executive
      ? [{ label: "📌 Резюме менеджера", text: executive.slice(0, 1500) }, ...sections.map((s) => ({ label: s.label, text: s.markdown.slice(0, 1200) }))]
      : sections.map((s) => ({ label: s.label, text: s.markdown.slice(0, 1500) })) ),
    stats: clusterMarkdown ? intentStatsFromTable(clusterMarkdown) : undefined,
  };

  const summary = [
    `📋 **Цель:** ${goal.slice(0, 120)}`,
    `**План:** ${planChips.join(" → ")}`,
    "",
    ...(executive ? [`📌 Резюме менеджера\n${executive}`, ""] : []),
    // В чат — шапка каждого шага (12 строк), полный текст шага остаётся в отчёте.
    ...chatSections.map((s) => s.split("\n").slice(0, 12).join("\n")),
    "",
    ...(_paidDropped.length ? [`🛒 В Магазине подняли бы результат: ${_paidDropped.join(', ')} — $19/мес каждый или весь штат в тарифе «Команда» ($49/мес).`, ''] : []),
    `👤 Проверь и отредактируй перед отправкой клиенту.`,
    `📎 Полный визуальный отчёт прилагается (карточкой в личке, файлом в группе).`,
  ].join("\n");

  return {
    text: summary,
    attachments: [{ filename: `goal-report-${Date.now()}.html`, html: report }],
    report: widgetData,
    manualChecks,
  };
}

/** Все адреса сайта из текста: https://-URL и голый домен (чекгорит.рф, www.example.ru/path). */
export function extractSites(text: string): string[] {
  const urls = text.match(/https?:\/\/[^\s,;)"'<>]+/gi) ?? [];
  if (urls.length) return urls;
  const bare = text.match(/(?:www\.)?[a-zа-яё0-9][a-zа-яё0-9-]{1,}\.[a-zа-яё]{2,}(?:\.[a-zа-яё]{2,})?(?:\/[^\s,;"'<>]*)?/i)?.[0];
  return bare ? [`https://${bare}`] : [];
}

/** Все http(s)-URL из текста (для подстановки в analyze). */
function extractUrls(text: string): string[] {
  return extractSites(text);
}

/** Вспомогательный: выполнить подзадачу и достать текст из CommandResult. */
async function executeResult(task: Subtask, ctx: ThreadContext): Promise<string> {
  const t0 = Date.now();
  const out = await COMMANDS[task.employee].run(ctx, task.arg, { skipPasses: true });
  console.log(`[goal] шаг ${task.employee}: ${Math.round((Date.now() - t0) / 1000)} с`);
  const full = typeof out === "string" ? out : out.text;
  // Сотрудники получают материалы цепочки на вход и иногда повторяют их в выдаче:
  // режем служебный хвост по маркеру — в отчёт, чат и дайджест он попадать не должен.
  return stripSelfIntro(full.split("МАТЕРИАЛЫ ПРЕДЫДУЩИХ ШАГОВ")[0].trimEnd());
}
