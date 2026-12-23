// Задания мобильного приложения (/api/app/jobs).
// Тонкая обёртка над существующими tools/*: приложение — второй транспорт, а не вторая логика.
// Досье приходит снимком из приложения и живёт только на время задания; серверное досье не ведётся.
// Вход/выход задания хранится в памяти процесса с TTL 24 часа; в SQLite остаются только события выполнения.
import { randomUUID } from "node:crypto";

import { ensureOwnedAccount } from "./accounts.ts";
import { billingMode } from "./app-auth.ts";
import { notifyJobFinished } from "./app-push.ts";
import { deleteClientByKey, upsertClient, validateDossier } from "./clients.ts";
import { getDb } from "./db.ts";
import { execute, COMMAND_TITLES } from "./router.ts";
import { newRunId } from "./task-events.ts";
import {
  STAFF_CATALOG,
  STAFF_PRESETS,
  defaultEnabled,
  setClientStaff,
  staffPreset,
  type StaffPreset,
} from "./staff.ts";
import type { ReportDocument } from "./report-document.ts";
import type { CommandResult } from "./router.ts";
import type { ThreadContext } from "./context.ts";

export const APP_JOB_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_JOB_INPUT_CHARS = 6000;
const JOB_MAX_BODY_BYTES = 64 * 1024;

export const APP_JOB_KINDS = [
  "analyze",
  "brief",
  "cluster",
  "smm",
  "copywriter",
  "compare",
  "goal",
] as const;

export type AppJobKind = (typeof APP_JOB_KINDS)[number];
export type AppJobStatus = "queued" | "running" | "done" | "failed";

export type AppDossierInput = {
  name?: string;
  business?: string;
  region?: string;
  site?: string;
  contacts?: string;
  smm_platforms?: string;
  smm_topics?: string;
  smm_frequency?: string;
  tone?: string;
  notes?: string;
  competitors?: string;
};

export interface AppJobRequest {
  kind: AppJobKind;
  input: string;
  dossier: AppDossierInput;
  client_id?: string;
  project_id?: string;
  preset_id?: string;
}

export interface AppJobResult {
  text: string;
  full_text: string;
  html?: string;
  filename?: string;
  report_document?: ReportDocument;
  manual_checks: string[];
  failed: boolean;
}

export interface AppJobStep {
  title: string;
  status: "running" | "done" | "failed";
  detail?: string;
}

export interface AppJobView {
  id: string;
  kind: AppJobKind;
  status: AppJobStatus;
  client_id?: string;
  project_id?: string;
  created_at: number;
  started_at?: number;
  finished_at?: number;
  expires_at: number;
  progress: { percent: number; label: string };
  steps: AppJobStep[];
  result?: AppJobResult;
  error?: string;
}

interface InternalJob {
  id: string;
  userId: number;
  deviceId: string;
  runId: string;
  request: AppJobRequest;
  status: AppJobStatus;
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
  expiresAt: number;
  result?: AppJobResult;
  error?: string;
}

export class JobInputError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(code: string, status = 400, message?: string) {
    super(message ?? code);
    this.name = "JobInputError";
    this.status = status;
    this.code = code;
  }
}

const jobs = new Map<string, InternalJob>();
let threadSeq = 0;
let cleanupTimer: ReturnType<typeof setInterval> | null = null;

function ensureCleanupTimer(): void {
  if (cleanupTimer) return;
  cleanupTimer = setInterval(() => cleanupExpiredJobs(), 10 * 60 * 1000);
  cleanupTimer.unref?.();
}

export function cleanupExpiredJobs(now = Date.now()): void {
  for (const [id, job] of jobs) {
    if (job.expiresAt <= now) jobs.delete(id);
  }
}

/** Один и тот же app-пользователь всегда получает один технический аккаунт для логов/лимитов. */
function appActorId(userId: number): number {
  return -4_000_000_000 - userId;
}

function appChatId(userId: number): number {
  return -8_000_000_000 - userId;
}

function nextThreadId(): number {
  threadSeq = (threadSeq + 1) % 1_000;
  return -(Date.now() * 1_000 + threadSeq);
}

function normalizeKind(raw: unknown): AppJobKind {
  const kind = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  const aliased = kind === "write" ? "copywriter" : kind;
  if (!(APP_JOB_KINDS as readonly string[]).includes(aliased)) {
    throw new JobInputError("invalid_kind");
  }
  return aliased as AppJobKind;
}

function cleanText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .trim()
    .slice(0, max);
}

function sanitizeDossier(raw: unknown): AppDossierInput {
  if (raw === undefined || raw === null) return {};
  if (typeof raw !== "object" || Array.isArray(raw)) throw new JobInputError("invalid_dossier");
  const source = raw as Record<string, unknown>;
  const limits = {
    name: 80,
    business: 240,
    region: 120,
    site: 200,
    contacts: 120,
    smm_platforms: 120,
    smm_topics: 240,
    smm_frequency: 80,
    tone: 80,
    notes: 1000,
    competitors: 600,
  } as const;
  const out: Record<string, string> = {};
  for (const [key, limit] of Object.entries(limits)) {
    const value = cleanText(source[key], limit);
    if (value) out[key] = value;
  }
  return out;
}

function parsePresetId(raw: unknown): string | undefined {
  if (raw === undefined || raw === null || raw === "") return undefined;
  if (typeof raw !== "string") throw new JobInputError("invalid_preset");
  const preset = staffPreset(raw.trim());
  if (!preset) throw new JobInputError("invalid_preset");
  return preset.id;
}

export function parseAppJobRequest(body: Record<string, unknown>): AppJobRequest {
  const kind = normalizeKind(body.kind);
  const input = cleanText(body.input, MAX_JOB_INPUT_CHARS);
  if (typeof body.input === "string" && body.input.length > MAX_JOB_INPUT_CHARS) {
    throw new JobInputError("input_too_long", 400);
  }
  const dossier = sanitizeDossier(body.dossier);
  try {
    mapDossierForStorage(dossier);
  } catch (err) {
    throw new JobInputError("invalid_dossier", 400, (err as Error).message);
  }
  if (kind !== "compare" && kind !== "analyze" && !input) {
    throw new JobInputError("empty_input");
  }
  if (kind === "analyze" && !input && !dossier.site) {
    throw new JobInputError("empty_input");
  }
  if (kind === "goal" && !input) throw new JobInputError("empty_input");
  const presetId = parsePresetId(body.preset_id);
  const clientId = cleanText(body.client_id, 100) || undefined;
  const projectId = cleanText(body.project_id, 100) || undefined;
  return {
    kind,
    input,
    dossier,
    ...(clientId ? { client_id: clientId } : {}),
    ...(projectId ? { project_id: projectId } : {}),
    ...(presetId ? { preset_id: presetId } : {}),
  };
}

function mapDossierForStorage(dossier: AppDossierInput) {
  // validateDossier проверяет формат сайта и пределы; пустые поля допустимы для свободных сотрудников.
  const input: Record<string, unknown> = { ...dossier };
  if (!input.tone) input.tone = "деловой, на «вы»";
  return validateDossier(input, undefined, { requireCore: false });
}

function setupClientForJob(ctx: ThreadContext, request: AppJobRequest) {
  let dossier;
  try {
    dossier = mapDossierForStorage(request.dossier);
  } catch (err) {
    throw new JobInputError("invalid_dossier", 400, (err as Error).message);
  }
  const client = upsertClient(ctx, dossier, ctx.userId);
  if (request.preset_id && client.id) {
    const preset = staffPreset(request.preset_id);
    if (preset) {
      try {
        setClientStaff(ctx.accountId, client.id, preset.id, preset.enabled);
      } catch {
        // некорректный пресет не должен ронять уже созданное задание; /goal применит дефолт
      }
    }
  }
  return client;
}

function cleanupJobRuntime(ctx: ThreadContext, clientId?: number, staffClientId?: number, entitlementId?: number): void {
  try {
    if (staffClientId !== undefined) {
      getDb()
        .prepare("DELETE FROM staff_settings WHERE scope = 'client' AND account_id = ? AND client_id = ?")
        .run(ctx.accountId, staffClientId);
    }
  } catch {}
  try {
    deleteClientByKey(ctx);
  } catch {}
  try {
    getDb()
      .prepare("DELETE FROM thread_history WHERE account_id = ? AND chat_id = ? AND thread_id = ?")
      .run(ctx.accountId, ctx.chatId, ctx.threadId);
  } catch {}
  try {
    getDb()
      .prepare("DELETE FROM active_client WHERE account_id = ? AND chat_id = ? AND thread_id = ?")
      .run(ctx.accountId, ctx.chatId, ctx.threadId);
  } catch {}
  if (entitlementId !== undefined) {
    try {
      getDb().prepare("DELETE FROM entitlements WHERE id = ?").run(entitlementId);
    } catch {}
  }
  void clientId;
}

function insertBetaEntitlement(accountId: number, actorId: number): number | undefined {
  if (billingMode() !== "beta") return undefined;
  try {
    const now = Date.now();
    const info = getDb()
      .prepare(
        `INSERT INTO entitlements
          (account_id, user_id, kind, employee_id, starts_at, expires_at, status, telegram_payment_charge_id, created_at)
         VALUES (?, ?, 'team', NULL, ?, ?, 'active', NULL, ?)`,
      )
      .run(accountId, actorId, now, now + 60 * 60 * 1000, now) as { lastInsertRowid?: number | bigint };
    return Number(info.lastInsertRowid);
  } catch {
    return undefined;
  }
}

interface TaskEventRow {
  event: string;
  step: string | null;
  status: string;
  title: string | null;
  summary: string | null;
  meta_json: string | null;
}

function deriveProgress(job: InternalJob): { steps: AppJobStep[]; percent: number; label: string } {
  const rows = getDb()
    .prepare("SELECT event, step, status, title, summary, meta_json FROM task_events WHERE run_id = ? ORDER BY id ASC")
    .all(job.runId) as TaskEventRow[];
  const active: Array<{ key: string; title: string; status: AppJobStep["status"]; detail?: string }> = [];
  let planned: string[] = [];
  for (const row of rows) {
    if (row.event !== "task_step") continue;
    const key = row.step ?? "";
    const title = row.title ?? key;
    if (key === "plan") {
      try {
        const meta = JSON.parse(row.meta_json ?? "{}") as { steps?: unknown };
        if (Array.isArray(meta.steps)) planned = meta.steps.map(String);
      } catch {}
      continue;
    }
    const existing = [...active].reverse().find((step) => step.key === key);
    if (row.status === "started") {
      active.push({ key, title, status: "running" });
    } else if (row.status === "failed") {
      if (existing) {
        existing.status = "failed";
        existing.detail = row.summary ?? undefined;
      } else {
        active.push({ key, title, status: "failed", detail: row.summary ?? undefined });
      }
    } else if (existing) {
      existing.status = "done";
    } else {
      active.push({ key, title, status: "done" });
    }
  }

  const command = job.request.kind === "goal" ? "goal" : job.request.kind;
  const defaultTitle = COMMAND_TITLES[command] ?? job.request.kind;
  if (active.length === 0) {
    if (job.status === "queued") {
      return { steps: [], percent: 0, label: "В очереди" };
    }
    return {
      steps: [
        {
          title: defaultTitle,
          status: job.status === "done" ? "done" : job.status === "failed" ? "failed" : "running",
          ...(job.error ? { detail: job.error } : {}),
        },
      ],
      percent: job.status === "done" || job.status === "failed" ? 100 : 35,
      label: job.status === "done" ? "Готово" : job.status === "failed" ? "Ошибка" : defaultTitle,
    };
  }

  const steps: AppJobStep[] = active.map(({ title, status, detail }) => ({
    title,
    status,
    ...(detail ? { detail } : {}),
  }));
  if (job.status === "failed" && steps.length > 0 && !steps.some((s) => s.status === "failed")) {
    const last = steps[steps.length - 1]!;
    last.status = "failed";
    if (job.error) last.detail = job.error;
  }
  if (job.status === "done" && steps.length > 0) {
    for (const step of steps) if (step.status === "running") step.status = "done";
  }
  const total = Math.max(steps.length, 1 + planned.length);
  const done = steps.filter((s) => s.status === "done").length + (planned.length ? 1 : 0);
  let percent = 10 + Math.round((75 * Math.min(done, total)) / total);
  percent = Math.max(5, Math.min(95, percent));
  if (job.status === "done" || job.status === "failed") percent = 100;
  const running = [...steps].reverse().find((s) => s.status === "running");
  const label =
    job.status === "done"
      ? "Готово"
      : job.status === "failed"
        ? "Ошибка"
        : running?.title ?? defaultTitle;
  return { steps, percent, label };
}

function publicJob(job: InternalJob): AppJobView {
  const progress = deriveProgress(job);
  return {
    id: job.id,
    kind: job.request.kind,
    status: job.status,
    ...(job.request.client_id ? { client_id: job.request.client_id } : {}),
    ...(job.request.project_id ? { project_id: job.request.project_id } : {}),
    created_at: job.createdAt,
    ...(job.startedAt ? { started_at: job.startedAt } : {}),
    ...(job.finishedAt ? { finished_at: job.finishedAt } : {}),
    expires_at: job.expiresAt,
    progress: { percent: progress.percent, label: progress.label },
    steps: progress.steps,
    ...(job.result && (job.status === "done" || job.status === "failed") ? { result: job.result } : {}),
    ...(job.error ? { error: job.error } : {}),
  };
}

function toAppResult(output: CommandResult): AppJobResult {
  const attachment = output.attachments?.[0];
  return {
    text: output.text,
    full_text: output.fullText ?? output.text,
    ...(attachment?.html ? { html: attachment.html } : {}),
    ...(attachment?.filename ? { filename: attachment.filename } : {}),
    ...(output.reportDocument ? { report_document: output.reportDocument } : {}),
    manual_checks: output.manualChecks ?? [],
    failed: Boolean(output.failed),
  };
}

async function runJob(job: InternalJob): Promise<void> {
  const actorId = appActorId(job.userId);
  let account;
  try {
    account = ensureOwnedAccount({ id: actorId, first_name: `app-${job.userId}` });
  } catch (err) {
    job.status = "failed";
    job.error = "Не удалось подготовить рабочий аккаунт";
    job.finishedAt = Date.now();
    console.error(`[app-jobs] account ${job.id}: ${(err as Error).message}`);
    void notifyJobFinished(job.userId, job.deviceId, job.id, "failed");
    return;
  }
  const threadId = nextThreadId();
  const ctx: ThreadContext = {
    accountId: account.id,
    chatId: appChatId(job.userId),
    threadId,
    userId: actorId,
  };
  let clientId: number | undefined;
  let entitlementId: number | undefined;
  try {
    job.status = "running";
    job.startedAt = Date.now();
    const client = setupClientForJob(ctx, job.request);
    clientId = client.id;
    entitlementId = insertBetaEntitlement(account.id, actorId);

    const command = job.request.kind === "goal" ? "goal" : job.request.kind;
    let arg = job.request.input;
    if (!arg && job.request.kind === "analyze") arg = job.request.dossier.site ?? "";
    if (!arg && job.request.kind === "goal") throw new JobInputError("empty_input");

    const output = await execute(command, ctx, arg, { runId: job.runId });
    const result = toAppResult(output);
    job.result = result;
    if (result.failed) {
      job.status = "failed";
      job.error = result.text.replace(/^[⚠️🛑🏦]\s*/u, "").slice(0, 500) || "Задание не выполнено";
    } else {
      job.status = "done";
    }
  } catch (err) {
    job.status = "failed";
    job.error =
      err instanceof JobInputError
        ? err.code === "invalid_dossier"
          ? (err.message || "Проверьте поля досье")
          : "Проверьте параметры задания"
        : (err as Error).message.slice(0, 500) || "Внутренняя ошибка задания";
    console.error(`[app-jobs] ${job.id}: ${(err as Error).message}`);
  } finally {
    job.finishedAt = Date.now();
    // События выполнения могли записаться после завершения; TTL входа/выхода остаётся 24 часа.
    cleanupJobRuntime(ctx, clientId, clientId, entitlementId);
    void notifyJobFinished(job.userId, job.deviceId, job.id, job.status === "done" ? "done" : "failed");
  }
}

export function createAppJob(userId: number, deviceId: string, request: AppJobRequest): AppJobView {
  ensureCleanupTimer();
  cleanupExpiredJobs();
  const now = Date.now();
  const job: InternalJob = {
    id: randomUUID(),
    userId,
    deviceId,
    runId: newRunId(),
    request,
    status: "queued",
    createdAt: now,
    expiresAt: now + APP_JOB_TTL_MS,
  };
  jobs.set(job.id, job);
  void runJob(job);
  return publicJob(job);
}

export function getAppJob(userId: number, jobId: string): AppJobView | null {
  ensureCleanupTimer();
  cleanupExpiredJobs();
  const job = jobs.get(jobId);
  if (!job || job.userId !== userId) return null;
  return publicJob(job);
}

export function listAppJobs(userId: number): AppJobView[] {
  ensureCleanupTimer();
  cleanupExpiredJobs();
  return [...jobs.values()]
    .filter((job) => job.userId === userId)
    .sort((a, b) => b.createdAt - a.createdAt)
    .map(publicJob);
}

export function retryAppJob(userId: number, deviceId: string, jobId: string): AppJobView | null {
  ensureCleanupTimer();
  cleanupExpiredJobs();
  const old = jobs.get(jobId);
  if (!old || old.userId !== userId) return null;
  return createAppJob(userId, deviceId, old.request);
}

// Для тестов: не ждать реальный LLM-вызов и не оставлять задания между тестами.
export function resetAppJobsForTests(): void {
  jobs.clear();
  if (cleanupTimer) {
    clearInterval(cleanupTimer);
    cleanupTimer = null;
  }
}

export function appJobMaxBodyBytes(): number {
  return JOB_MAX_BODY_BYTES;
}

export interface AppStudioCatalog {
  employees: Array<{
    id: string;
    title: string;
    does: string;
    command: string;
    tier: "free" | "paid";
    estimate: { seconds: number; tokens: number };
    requires: string[];
  }>;
  presets: Array<{
    id: string;
    title: string;
    hint: string;
    chain: string[];
    deliverable: string;
    requires_dossier: string[];
    goal_example: string;
  }>;
  manager: {
    id: "goal";
    title: string;
    command: string;
    does: string;
  };
  default_preset: string;
  default_enabled: string[];
}

export function getStudioCatalog(): AppStudioCatalog {
  const presets: StaffPreset[] = STAFF_PRESETS;
  return {
    employees: STAFF_CATALOG.filter((role) => role.available).map((role) => ({
      id: role.id,
      title: role.title,
      does: role.does,
      command: role.command,
      tier: role.tier,
      estimate: role.chain_cost,
      requires: role.requires,
    })),
    presets: presets.map((preset) => ({
      id: preset.id,
      title: preset.title,
      hint: preset.hint,
      chain: preset.chain,
      deliverable: preset.deliverable,
      requires_dossier: preset.requires_dossier,
      goal_example: preset.goal_example,
    })),
    manager: {
      id: "goal",
      title: "Тимлид",
      command: "/goal",
      does: "Разложит цель на шаги команды, соберёт материалы и общий отчёт",
    },
    default_preset: "audit",
    default_enabled: defaultEnabled(),
  };
}
