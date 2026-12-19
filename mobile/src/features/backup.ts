import {
  decodeDossierSource,
  isDossierField,
  normalizeDossierValue,
} from "./dossier";
import type { DossierAnswer, DossierSource } from "./dossier";
import type {
  DocumentBlock,
  DocumentFormat,
  LocalImportedDocument,
  NormalizedDocument,
} from "./documents";
import { normalizeOnboarding } from "./onboarding";
import type {
  LocalBackupData,
  LocalClient,
  LocalProfile,
  LocalProject,
  LocalReport,
  LocalRun,
  LocalRunStatus,
  LocalRunStep,
} from "@/db/types";

export const BACKUP_DATA_FORMAT = "marketologai-backup-data";
export const BACKUP_DATA_VERSION = 1;
export const MIN_BACKUP_PASSPHRASE = 8;

export class BackupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BackupError";
  }
}

export function validateBackupPassphrase(value: string): string | null {
  if (value.trim().length < MIN_BACKUP_PASSPHRASE) {
    return `Парольная фраза — не короче ${MIN_BACKUP_PASSPHRASE} символов`;
  }
  return null;
}

export type BackupInput = Omit<
  LocalBackupData,
  "format" | "version" | "exportedAt"
> & { exportedAt?: number };

export function createBackupData(input: BackupInput): LocalBackupData {
  return {
    format: BACKUP_DATA_FORMAT,
    version: BACKUP_DATA_VERSION,
    exportedAt: input.exportedAt ?? Date.now(),
    onboarding: normalizeOnboarding(input.onboarding),
    profile: input.profile,
    clients: input.clients,
    projects: input.projects,
    documents: input.documents,
    dossierAnswers: input.dossierAnswers,
    runs: input.runs,
    reports: input.reports,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function text(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function timestamp(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.trunc(value)
    : fallback;
}

function optionalId(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function sanitizeDocumentBlock(raw: unknown): DocumentBlock | null {
  if (!isRecord(raw)) return null;
  const id = text(raw.id).trim();
  if (!id) return null;
  const kind = raw.kind;
  if (kind === "heading") {
    return {
      id,
      kind,
      level:
        typeof raw.level === "number" && Number.isFinite(raw.level)
          ? Math.min(6, Math.max(1, Math.trunc(raw.level)))
          : 1,
      text: text(raw.text),
    };
  }
  if (kind === "paragraph") {
    return { id, kind, text: text(raw.text) };
  }
  if (kind === "list") {
    return {
      id,
      kind,
      ordered: raw.ordered === true,
      items: Array.isArray(raw.items)
        ? raw.items.filter((item): item is string => typeof item === "string")
        : [],
    };
  }
  if (kind === "table" || kind === "sheet") {
    const rows = Array.isArray(raw.rows)
      ? raw.rows
          .filter((row): row is unknown[] => Array.isArray(row))
          .slice(0, 2000)
          .map((row) =>
            row
              .slice(0, 100)
              .map((cell) =>
                typeof cell === "string"
                  ? cell
                  : typeof cell === "number" || typeof cell === "boolean"
                    ? String(cell)
                    : "",
              ),
          )
      : [];
    if (kind === "table") return { id, kind, rows };
    return { id, kind, name: text(raw.name, "Лист"), rows };
  }
  return null;
}

function sanitizeDocument(raw: unknown): NormalizedDocument | null {
  if (!isRecord(raw)) return null;
  const format = raw.format;
  if (format !== "html" && format !== "docx" && format !== "xlsx") {
    return null;
  }
  const blocks = Array.isArray(raw.blocks)
    ? raw.blocks
        .slice(0, 5000)
        .map(sanitizeDocumentBlock)
        .filter((block): block is DocumentBlock => block !== null)
    : [];
  const metadata = isRecord(raw.metadata) ? raw.metadata : {};
  const stats = isRecord(raw.stats) ? raw.stats : {};
  const numeric = (value: unknown) =>
    typeof value === "number" && Number.isFinite(value) ? value : 0;
  return {
    version: numeric(raw.version) || 1,
    fileName: text(raw.fileName, "document"),
    format: format as DocumentFormat,
    sizeBytes: numeric(raw.sizeBytes),
    sha256: text(raw.sha256),
    title: text(raw.title, text(raw.fileName, "Документ")),
    metadata: {
      title: typeof metadata.title === "string" ? metadata.title : null,
      author: typeof metadata.author === "string" ? metadata.author : null,
      createdAt:
        typeof metadata.createdAt === "string" ? metadata.createdAt : null,
      sheets: Array.isArray(metadata.sheets)
        ? metadata.sheets.filter((item): item is string => typeof item === "string")
        : [],
    },
    blocks,
    warnings: Array.isArray(raw.warnings)
      ? raw.warnings.filter((item): item is string => typeof item === "string")
      : [],
    truncated: raw.truncated === true,
    stats: {
      blocks: numeric(stats.blocks),
      chars: numeric(stats.chars),
      headings: numeric(stats.headings),
      paragraphs: numeric(stats.paragraphs),
      lists: numeric(stats.lists),
      tables: numeric(stats.tables),
      sheets: numeric(stats.sheets),
    },
  };
}

function sanitizeRunStep(raw: unknown): LocalRunStep | null {
  if (!isRecord(raw)) return null;
  const title = text(raw.title).trim();
  const status = raw.status;
  if (!title || (status !== "running" && status !== "done" && status !== "failed")) {
    return null;
  }
  return {
    title,
    status,
    ...(typeof raw.detail === "string" && raw.detail
      ? { detail: raw.detail }
      : {}),
  };
}

function sanitizeRun(raw: unknown, knownClients: Set<string>, knownProjects: Set<string>): LocalRun | null {
  if (!isRecord(raw)) return null;
  const id = optionalId(raw.id);
  if (!id) return null;
  const status = raw.status;
  const safeStatus: LocalRunStatus =
    status === "running" ||
    status === "done" ||
    status === "failed" ||
    status === "queued"
      ? status
      : "queued";
  const createdAt = timestamp(raw.createdAt, Date.now());
  const clientId = optionalId(raw.clientId);
  const projectId = optionalId(raw.projectId);
  const steps = Array.isArray(raw.steps)
    ? raw.steps
        .map(sanitizeRunStep)
        .filter((step): step is LocalRunStep => step !== null)
    : [];
  return {
    id,
    serverJobId: text(raw.serverJobId),
    clientId: clientId && knownClients.has(clientId) ? clientId : null,
    projectId: projectId && knownProjects.has(projectId) ? projectId : null,
    agent: text(raw.agent, text(raw.kind, "task")),
    kind: text(raw.kind, text(raw.agent, "task")),
    status: safeStatus,
    input: text(raw.input),
    steps,
    progressPercent: Math.max(0, Math.min(100, timestamp(raw.progressPercent, 0))),
    progressLabel: text(raw.progressLabel),
    error: text(raw.error),
    resultText: text(raw.resultText),
    fullText: text(raw.fullText),
    manualChecks: Array.isArray(raw.manualChecks)
      ? raw.manualChecks.filter((item): item is string => typeof item === "string")
      : [],
    createdAt,
    updatedAt: timestamp(raw.updatedAt, createdAt),
    finishedAt:
      typeof raw.finishedAt === "number" && Number.isFinite(raw.finishedAt)
        ? Math.trunc(raw.finishedAt)
        : null,
  };
}

/**
 * Validates a decrypted backup payload and removes dangling references so
 * restoring into the local SQLite database cannot fail on foreign keys.
 */
export function parseBackupData(raw: unknown): LocalBackupData {
  if (!isRecord(raw)) {
    throw new BackupError("Файл не похож на резервную копию Маркетолог.AI.");
  }
  if (raw.format !== BACKUP_DATA_FORMAT) {
    throw new BackupError("Файл не похож на резервную копию Маркетолог.AI.");
  }
  if (raw.version !== BACKUP_DATA_VERSION) {
    throw new BackupError(
      "Версия резервной копии не поддерживается. Обновите приложение.",
    );
  }

  const clients: LocalClient[] = [];
  const clientIds = new Set<string>();
  for (const item of Array.isArray(raw.clients) ? raw.clients.slice(0, 5000) : []) {
    if (!isRecord(item)) continue;
    const id = optionalId(item.id);
    const name = text(item.name).trim();
    if (!id || !name || clientIds.has(id)) continue;
    const createdAt = timestamp(item.createdAt, Date.now());
    clientIds.add(id);
    clients.push({
      id,
      name: name.slice(0, 300),
      industry: text(item.industry).slice(0, 300),
      city: text(item.city).slice(0, 300),
      notes: text(item.notes).slice(0, 5000),
      isDemo: item.isDemo === true,
      createdAt,
      updatedAt: timestamp(item.updatedAt, createdAt),
    });
  }

  const projects: LocalProject[] = [];
  const projectIds = new Set<string>();
  for (const item of Array.isArray(raw.projects) ? raw.projects.slice(0, 20_000) : []) {
    if (!isRecord(item)) continue;
    const id = optionalId(item.id);
    const clientId = optionalId(item.clientId);
    const name = text(item.name).trim();
    if (!id || !clientId || !name || !clientIds.has(clientId) || projectIds.has(id)) {
      continue;
    }
    const createdAt = timestamp(item.createdAt, Date.now());
    projectIds.add(id);
    projects.push({
      id,
      clientId,
      name: name.slice(0, 300),
      status: text(item.status, "active") || "active",
      createdAt,
      updatedAt: timestamp(item.updatedAt, createdAt),
    });
  }

  const documents: LocalImportedDocument[] = [];
  const documentIds = new Set<string>();
  for (const item of Array.isArray(raw.documents) ? raw.documents.slice(0, 10_000) : []) {
    if (!isRecord(item)) continue;
    const id = optionalId(item.id);
    if (!id || documentIds.has(id)) continue;
    const document = sanitizeDocument(item.document);
    if (!document) continue;
    const createdAt = timestamp(item.createdAt, Date.now());
    const clientId = optionalId(item.clientId);
    const projectId = optionalId(item.projectId);
    documentIds.add(id);
    documents.push({
      id,
      clientId: clientId && clientIds.has(clientId) ? clientId : null,
      projectId: projectId && projectIds.has(projectId) ? projectId : null,
      fileName: text(item.fileName, document.fileName).slice(0, 300),
      format: document.format,
      mimeType: text(item.mimeType, "application/octet-stream"),
      sizeBytes: timestamp(item.sizeBytes, document.sizeBytes),
      sha256: text(item.sha256, document.sha256),
      title: text(item.title, document.title).slice(0, 500),
      status: text(item.status, "parsed") || "parsed",
      createdAt,
      updatedAt: timestamp(item.updatedAt, createdAt),
      document,
      excludedBlockIds: Array.isArray(item.excludedBlockIds)
        ? item.excludedBlockIds.filter((value): value is string => typeof value === "string")
        : [],
    });
  }

  const dossierAnswers: (DossierAnswer & { clientId: string })[] = [];
  const seenAnswers = new Set<string>();
  for (const item of Array.isArray(raw.dossierAnswers)
    ? raw.dossierAnswers.slice(0, 100_000)
    : []) {
    if (!isRecord(item)) continue;
    const clientId = optionalId(item.clientId);
    const field = item.field;
    if (!clientId || !clientIds.has(clientId) || !isDossierField(field)) continue;
    const value = normalizeDossierValue(field, text(item.value));
    if (!value) continue;
    const key = `${clientId}:${field}`;
    if (seenAnswers.has(key)) continue;
    seenAnswers.add(key);
    let source: DossierSource;
    try {
      const rawSource = isRecord(item.source)
        ? JSON.stringify(item.source)
        : text(item.source);
      source = decodeDossierSource(rawSource);
    } catch {
      source = { kind: "manual" };
    }
    dossierAnswers.push({
      clientId,
      field,
      value,
      source,
      updatedAt: timestamp(item.updatedAt, Date.now()),
    });
  }

  const runs: LocalRun[] = [];
  const runIds = new Set<string>();
  for (const item of Array.isArray(raw.runs) ? raw.runs.slice(0, 50_000) : []) {
    const run = sanitizeRun(item, clientIds, projectIds);
    if (!run || runIds.has(run.id)) continue;
    runIds.add(run.id);
    runs.push(run);
  }

  const reports: LocalReport[] = [];
  const reportIds = new Set<string>();
  for (const item of Array.isArray(raw.reports) ? raw.reports.slice(0, 50_000) : []) {
    if (!isRecord(item)) continue;
    const id = optionalId(item.id);
    if (!id || reportIds.has(id)) continue;
    const runId = optionalId(item.runId);
    if (!runId || !runIds.has(runId)) continue;
    const createdAt = timestamp(item.createdAt, Date.now());
    const clientId = optionalId(item.clientId);
    reportIds.add(id);
    reports.push({
      id,
      runId,
      clientId: clientId && clientIds.has(clientId) ? clientId : null,
      title: text(item.title, "Отчёт").slice(0, 500),
      kind: text(item.kind, "report").slice(0, 100),
      html: text(item.html),
      json: text(item.json),
      createdAt,
    });
  }

  let profile: LocalProfile | null = null;
  if (isRecord(raw.profile)) {
    profile = {
      displayName: text(raw.profile.displayName).slice(0, 200),
      role: text(raw.profile.role).slice(0, 200),
      updatedAt: timestamp(raw.profile.updatedAt, Date.now()),
    };
  }

  return {
    format: BACKUP_DATA_FORMAT,
    version: BACKUP_DATA_VERSION,
    exportedAt: timestamp(raw.exportedAt, Date.now()),
    onboarding: normalizeOnboarding(raw.onboarding),
    profile,
    clients,
    projects,
    documents,
    dossierAnswers,
    runs,
    reports,
  };
}

export function backupSummary(data: LocalBackupData): {
  clients: number;
  projects: number;
  documents: number;
  runs: number;
  reports: number;
} {
  return {
    clients: data.clients.length,
    projects: data.projects.length,
    documents: data.documents.length,
    runs: data.runs.length,
    reports: data.reports.length,
  };
}

export function backupErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return "Не удалось обработать резервную копию";
}
