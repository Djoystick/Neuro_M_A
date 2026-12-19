import type { AppJob, AppJobKind } from "@/lib/api";
import type { LocalRun } from "@/db/types";
import type { DossierValues } from "./dossier";

export const RUN_KIND_TITLES: Record<string, string> = {
  analyze: "SEO-аналитик",
  brief: "Брифёр",
  cluster: "Кластеризатор",
  smm: "SMM-контент",
  copywriter: "Копирайтер",
  compare: "Сравнение с конкурентами",
  goal: "Тимлид",
};

export function runKindTitle(kind: string): string {
  return RUN_KIND_TITLES[kind] ?? kind;
}

export function runStatusLabel(status: LocalRun["status"]): string {
  if (status === "queued") return "В очереди";
  if (status === "running") return "В работе";
  if (status === "done") return "Готово";
  return "Ошибка";
}

export function runStatusTone(
  status: LocalRun["status"],
): "success" | "accent" | "muted" {
  if (status === "done") return "success";
  if (status === "running" || status === "failed") return "accent";
  return "muted";
}

/** Снимок досье для API: только непустые поля, без локальных id и служебных метаданных. */
export function buildDossierPayload(values: DossierValues): Record<string, string> {
  const payload: Record<string, string> = {};
  for (const [key, raw] of Object.entries(values)) {
    if (typeof raw === "string" && raw.trim()) payload[key] = raw.trim();
  }
  return payload;
}

export function displayRunText(run: LocalRun, limit = 40_000): string {
  const text = (run.fullText || run.resultText || "").trim();
  if (!text) return "";
  if (text.length <= limit) return text;
  return `${text.slice(0, limit)}\n\n… Текст длиннее ${limit.toLocaleString("ru-RU")} символов; полная версия сохранена в HTML-отчёте.`;
}

export function jobIsActive(job: Pick<AppJob, "status">): boolean {
  return job.status === "queued" || job.status === "running";
}

export function jobKindKnown(kind: string): kind is AppJobKind {
  return kind in RUN_KIND_TITLES;
}

export function runTimestamp(value: number): string {
  try {
    return new Intl.DateTimeFormat("ru-RU", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(value));
  } catch {
    return "";
  }
}
