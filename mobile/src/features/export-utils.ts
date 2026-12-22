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

export function buildReportPayload(
  run: LocalRun,
  report: LocalReport | null,
  clientName: string | null,
): ReportExportPayload {
  const document = readSavedReport(report?.json)?.document;
  let fullText = run.fullText || null;
  if (document) {
    const posts = document.publications.map((post: ReportDocument["publications"][number]) =>
      `### №${post.id} · ${post.topic}\n\n${[post.week, post.day, post.platform].filter(Boolean).join(" · ")}\n\n${post.body}`,
    );
    fullText = [run.fullText, "## Тексты для публикации", ...posts].filter(Boolean).join("\n\n");
  }
  return {
    title: document?.title || report?.title?.trim() || runKindTitle(run.kind),
    client: clientName?.trim() || null,
    kind: runKindTitle(run.kind),
    createdAt: reportDateLabel(run.finishedAt ?? run.createdAt),
    text: run.resultText || "",
    fullText,
    manualChecks: document?.manualChecks ?? run.manualChecks,
    html: report?.html || null,
    ...(document ? { document } : {}),
  };
}

export function exportErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return "Не удалось выполнить экспорт";
}
