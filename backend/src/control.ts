// Панель управления в боте: чистая логика поверх существующих штата, пресетов,
// личных настроек выдачи и журнала задач. Telegram-кнопки собирает bot.ts.
import type { StaffPreset, StaffRole } from "./staff.ts";
import type { UserSettings } from "./settings.ts";
import type { RecentTaskRun } from "./task-events.ts";

export function planLabel(plan: string): string {
  return ({ free: "Бесплатный", start: "Старт", team: "Команда", trial: "Пробный период" } as Record<string, string>)[plan] ?? plan;
}

export function outputLabel(s: UserSettings): string {
  return `${s.result_detail === "full" ? "полный текст в чате" : "короткий итог + файл"}, ход работы ${s.show_how ? "показываю" : "скрываю"}, файл отчёта ${s.report_file ? "присылаю" : "не присылаю"}`;
}

export function formatControlHome(input: {
  accountName: string;
  plan: string;
  presetTitle: string;
  enabledTitles: string[];
  dossier?: { name: string; filled: number; total: number; missing: string[] };
  recentCount: number;
  settings: UserSettings;
}): string {
  const lines = [
    "⚙️ Управление",
    "",
    `Аккаунт: ${input.accountName} · тариф «${planLabel(input.plan)}»`,
    `Режим работы: ${input.presetTitle}`,
    `В команде: ${input.enabledTitles.join(", ") || "никого"}`,
  ];
  if (input.dossier) {
    lines.push(`Досье «${input.dossier.name}»: заполнено ${input.dossier.filled}/${input.dossier.total}${input.dossier.missing.length ? ` · не хватает: ${input.dossier.missing.join(", ")}` : ""}`);
  } else {
    lines.push("Досье: пока нет — пришли сайт бизнеса или «Название, Город».");
  }
  lines.push(`Последних задач в истории: ${input.recentCount}`);
  lines.push(`Выдача: ${outputLabel(input.settings)}.`);
  lines.push("", "Выбери, что настроить. Изменения применяются сразу.");
  return lines.join("\n");
}

export function formatStaffPanel(catalog: StaffRole[], enabled: string[], canUsePaid: (id: string) => boolean): string {
  const lines = ["👥 Команда", "", "Нажимай на сотрудника, чтобы включить или выключить его. Платные без доступа не включатся — их можно открыть в пульте → Магазин.", ""];
  for (const role of catalog) {
    const on = enabled.includes(role.id);
    const locked = role.tier === "paid" && !canUsePaid(role.id);
    lines.push(`${on ? "✅" : locked ? "🔒" : "⬜"} ${role.title} — ${role.does}${role.tier === "paid" ? " · платный" : " · бесплатный"}`);
  }
  return lines.join("\n");
}

export function toggleStaffSelection(
  catalog: StaffRole[],
  enabled: string[],
  roleId: string,
  canUsePaid: (id: string) => boolean,
): { enabled: string[]; error?: string } {
  const role = catalog.find((r) => r.id === roleId);
  if (!role) return { enabled, error: "Такого сотрудника нет." };
  if (enabled.includes(roleId)) {
    let next = enabled.filter((id) => id !== roleId);
    // Зависимый сотрудник без обязательного предшественника не работает.
    next = next.filter((id) => !(catalog.find((r) => r.id === id)?.requires ?? []).includes(roleId));
    if (next.length === 0) return { enabled, error: "Нельзя выключить всех: оставь хотя бы одного сотрудника." };
    return { enabled: next };
  }
  if (role.tier === "paid" && !canUsePaid(role.id)) {
    return { enabled, error: `${role.title} — платный сотрудник. Открой доступ в пульте → Магазин или возьми пробный период.` };
  }
  const next = [...enabled];
  for (const req of role.requires) if (!next.includes(req)) next.push(req);
  next.push(roleId);
  return { enabled: next };
}

export function accessiblePresetEnabled(preset: StaffPreset, catalog: StaffRole[], canUsePaid: (id: string) => boolean): { enabled: string[]; dropped: string[] } {
  const enabled: string[] = [];
  const dropped: string[] = [];
  for (const id of preset.enabled) {
    const role = catalog.find((r) => r.id === id);
    if (!role) continue;
    if (role.tier === "paid" && !canUsePaid(id)) dropped.push(role.title);
    else enabled.push(id);
  }
  return { enabled, dropped };
}

export function formatPresetsPanel(presets: StaffPreset[], currentId: string): string {
  const lines = ["🧭 Режимы работы", "", "Режим задаёт состав команды и порядок шагов для цели. Текущий отмечен точкой.", ""];
  for (const p of presets) lines.push(`${p.id === currentId ? "●" : "○"} ${p.title} — ${p.hint}`);
  return lines.join("\n");
}

export function formatOutputPanel(s: UserSettings): string {
  return [
    "📄 Как присылать результат",
    "",
    `Сейчас: ${outputLabel(s)}.`,
    "",
    "• Короткий итог — в чате главное, полная версия файлом.",
    "• Полный текст — весь результат сообщениями в чат.",
    "• Ход работы — короткий блок «Как получен результат» с источниками.",
    "• Файл отчёта — визуальный HTML, который удобно открыть и переслать.",
  ].join("\n");
}

export function formatHistoryPanel(runs: RecentTaskRun[]): string {
  if (!runs.length) return "🕘 История\n\nПока пусто. Поставь первую задачу — здесь появятся её шаги и источники.";
  const icon = { delivered: "✅", completed: "✅", failed: "⚠", running: "⏳" } as const;
  const lines = ["🕘 Последние задачи", ""];
  for (const run of runs) {
    const when = new Date(run.started_at).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
    const secs = run.duration_ms ? ` · ${Math.max(1, Math.round(run.duration_ms / 1000))} с` : "";
    lines.push(`${icon[run.status]} ${run.title} — ${when}${secs}`);
    const steps = run.steps.map((s) => `${s.status === "failed" ? "⚠" : "✓"} ${s.title}`).join(" · ");
    if (steps) lines.push(`   ${steps}`);
    if (run.sources.length) lines.push(`   Источники: ${run.sources.join(", ")}`);
  }
  return lines.join("\n");
}

/** Короткий итог для чата: режем по абзацу/предложению, полную версию не теряем — она в файле. */
export function previewMarkdown(text: string, max = 1400): { text: string; truncated: boolean } {
  const clean = text.trim();
  if (clean.length <= max) return { text: clean, truncated: false };
  let cut = clean.lastIndexOf("\n\n", max);
  if (cut < max * 0.45) cut = clean.lastIndexOf(". ", max);
  if (cut < max * 0.45) cut = clean.lastIndexOf("\n", max);
  if (cut <= 0) cut = max;
  return { text: clean.slice(0, cut).trimEnd() + "\n\n…", truncated: true };
}
