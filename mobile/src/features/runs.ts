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

function stripInlineMarkdown(value: string): string {
  const protectedTokens: string[] = [];
  const protect = (token: string) => {
    protectedTokens.push(token);
    return `\u0000${protectedTokens.length - 1}\u0000`;
  };
  let text = value
    .replace(/(`+)([^`]*?)\1/g, (_, _ticks, inner: string) => protect(inner))
    .replace(/@[A-Za-z0-9_]*[A-Za-z0-9]/g, (token) => protect(token))
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__)([^*_]+?)\1/g, "$2")
    .replace(/~~([^~]+?)~~/g, "$1")
    .replace(/(\*|_)([^*_]+?)\1/g, "$2")
    .replace(/\*\*|__|~~|`/g, "");
  text = text.replace(/\u0000(\d+)\u0000/g, (_, index) => protectedTokens[Number(index)]);
  return text;
}

/** Короткий plain-text анонс результата для карточки в списке прогонов. */
export function runPreviewText(
  run: Pick<LocalRun, "fullText" | "resultText">,
  limit = 320,
): string {
  const source = (run.fullText || run.resultText || "").trim();
  if (!source) return "";
  const lines: string[] = [];
  for (const rawLine of source.slice(0, 1200).replace(/\r\n?/g, "\n").split("\n")) {
    let line = rawLine.trim();
    if (!line) continue;
    if (line.includes("|") && /^[\s|:\-]+$/.test(line)) continue;
    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(line)) continue;
    if (line.includes("|")) {
      line = line
        .replace(/^\|/, "")
        .replace(/\|$/, "")
        .split("|")
        .map((cell) => cell.trim())
        .filter(Boolean)
        .join(" · ");
    }
    line = stripInlineMarkdown(
      line
        .replace(/^#{1,6}\s+/, "")
        .replace(/^>\s?/, "")
        .replace(/^[-*+•]\s+/, "")
        .replace(/\s+/g, " "),
    ).trim();
    if (line) lines.push(line);
    if (lines.join("\n").length >= limit) break;
  }
  const text = lines.join("\n").trim();
  if (text.length <= limit) return text;
  return `${text.slice(0, limit).replace(/\s+\S*$/, "").trimEnd()}…`;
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
