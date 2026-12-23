import type { LocalReport, LocalRun } from "@/db/types";
import { readSavedReport, type ReportDocument } from "./report-document";
import { runKindTitle } from "./runs";

export type ReportExportFormat = "html" | "pdf" | "docx" | "xlsx" | "json";

export type ReportExportPayload = {
  title: string;
  client: string | null;
  kind: string;
  createdAt: string;
  text: string;
  fullText: string | null;
  manualChecks: string[];
  html: string | null;
  document?: ReportDocument;
  /** У старого SMM отдельно храним только материалы, которых нет в документе. */
  legacyNotes?: string;
};

export class ReportExportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReportExportError";
  }
}

export const REPORT_EXPORT_FORMATS: {
  format: ReportExportFormat;
  label: string;
  hint: string;
}[] = [
  { format: "html", label: "HTML", hint: "Открыть в браузере или отправить" },
  { format: "pdf", label: "PDF", hint: "Для печати и документов" },
  { format: "docx", label: "Word", hint: "Редактируемый документ" },
  { format: "xlsx", label: "Excel", hint: "Таблицы и чек-лист" },
  { format: "json", label: "JSON", hint: "Структурированные данные" },
];

const BASE64_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function decodeBase64(base64: string): Uint8Array {
  const clean = base64.replace(/\s+/g, "");
  if (clean.length % 4 !== 0) {
    throw new ReportExportError("Повреждённые данные файла");
  }
  const lookup = new Int16Array(128).fill(-1);
  for (let index = 0; index < BASE64_ALPHABET.length; index += 1) {
    lookup[BASE64_ALPHABET.charCodeAt(index)] = index;
  }
  let padding = 0;
  if (clean.endsWith("==")) padding = 2;
  else if (clean.endsWith("=")) padding = 1;
  const byteLength = (clean.length / 4) * 3 - padding;
  const bytes = new Uint8Array(byteLength);
  let out = 0;
  for (let index = 0; index < clean.length; index += 4) {
    const c0 = clean.charCodeAt(index);
    const c1 = clean.charCodeAt(index + 1);
    const c2 = clean.charCodeAt(index + 2);
    const c3 = clean.charCodeAt(index + 3);
    const v0 = c0 < 128 ? lookup[c0] : -1;
    const v1 = c1 < 128 ? lookup[c1] : -1;
    const v2 = c2 === 61 ? 0 : c2 < 128 ? lookup[c2] : -1;
    const v3 = c3 === 61 ? 0 : c3 < 128 ? lookup[c3] : -1;
    if (v0 < 0 || v1 < 0 || v2 < 0 || v3 < 0) {
      throw new ReportExportError("Повреждённые данные файла");
    }
    const chunk = (v0 << 18) | (v1 << 12) | (v2 << 6) | v3;
    if (out < byteLength) bytes[out++] = (chunk >> 16) & 0xff;
    if (out < byteLength) bytes[out++] = (chunk >> 8) & 0xff;
    if (out < byteLength) bytes[out++] = chunk & 0xff;
  }
  return bytes;
}

export function reportDateLabel(value: number): string {
  try {
    return new Intl.DateTimeFormat("ru-RU", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    }).format(new Date(value));
  } catch {
    return "";
  }
}

function legacySmmNotes(text: string, checks: readonly string[]): string {
  const remaining: string[] = [];
  const lines = text.split(/\r?\n/);
  const checklist = new Set(checks);
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (/^\s*\|.*(?:дата|день).*\|/i.test(line) && /\|[^|]*(?:площадка|канал)[^|]*\|/i.test(line)
      && /\|[^|]*(?:тема|заголовок)[^|]*\|/i.test(line) && /^\s*\|/.test(lines[index + 1] ?? "")) {
      while (remaining.length && !remaining.at(-1)?.trim()) remaining.pop();
      if (/^#{1,6}\s+(?:контент[- ]план|календарь публикаций)/i.test(remaining.at(-1) ?? "")) remaining.pop();
      while (index + 1 < lines.length && /^\s*\|/.test(lines[index + 1])) index++;
    } else if (!checklist.has(line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
      && !/^\s*#{1,6}\s+Что (?:подтвердить у клиента|проверить вручную)\s*[:.]?\s*$/i.test(line)) {
      remaining.push(line);
    }
  }
  return remaining.join("\n").trim();
}

export function buildReportPayload(
  run: LocalRun,
  report: LocalReport | null,
  clientName: string | null,
): ReportExportPayload {
  const document = readSavedReport(report?.json)?.document;
  const legacyNotes = document && !document.brief
    ? legacySmmNotes(run.fullText || run.resultText || "", document.manualChecks) : "";
  return {
    title: document?.title || report?.title?.trim() || runKindTitle(run.kind),
    client: clientName?.trim() || null,
    kind: runKindTitle(run.kind),
    createdAt: reportDateLabel(run.finishedAt ?? run.createdAt),
    text: document ? "" : run.resultText || "",
    fullText: document ? null : run.fullText || null,
    manualChecks: document?.manualChecks ?? run.manualChecks,
    html: report?.html || null,
    ...(document ? { document } : {}),
    ...(legacyNotes ? { legacyNotes } : {}),
  };
}

export function exportErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return "Не удалось выполнить экспорт";
}
