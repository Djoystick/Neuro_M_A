import { and, desc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/op-sqlite";
import * as Crypto from "expo-crypto";
import { isSQLCipher, open } from "@op-engineering/op-sqlite";
import {
  decodeDossierSource,
  encodeDossierSource,
  isDossierField,
  normalizeDossierValue,
  type DossierAnswer,
  type DossierAnswerInput,
} from "@/features/dossier";
import {
  buildClientTree,
  DEMO_CLIENT_ID,
  DEMO_PROJECT_SITE_ID,
  DEMO_PROJECT_SOCIAL_ID,
} from "@/features/clients";
import type {
  DocumentFormat,
  ImportedDocumentSummary,
  LocalImportedDocument,
  NormalizedDocument,
} from "@/features/documents";
import { createBackupData } from "@/features/backup";
import {
  initialOnboarding,
  normalizeOnboarding,
  type OnboardingSnapshot,
} from "@/features/onboarding";
import { getSecret, setSecret, SECURE_KEYS } from "@/lib/secure-storage";

import { adaptClientForDrizzle } from "./drizzle-client";
import { applyLocalMigrations } from "./migrator";
import {
  clients,
  dossierAnswers,
  importedDocuments,
  onboardingState,
  profiles,
  projects,
  reports,
  runs,
  schema,
} from "./schema";
import type {
  ClientInput,
  CreateDocumentInput,
  CreateRunInput,
  DocumentFilter,
  LocalBackupData,
  LocalChecklist,
  LocalClient,
  LocalProfile,
  LocalProject,
  LocalReport,
  LocalRun,
  LocalRunStep,
  LocalStore,
  UpdateRunInput,
} from "./types";

const DB_NAME = "marketologai.db";
const DB_KEY_PATTERN = /^[0-9a-f]{64}$/;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function newId(prefix: string): string {
  return `${prefix}_${bytesToHex(Crypto.getRandomBytes(8))}`;
}

type ClientRow = typeof clients.$inferSelect;
type ProjectRow = typeof projects.$inferSelect;
type DocumentRow = typeof importedDocuments.$inferSelect;
type DossierRow = typeof dossierAnswers.$inferSelect;
type RunRow = typeof runs.$inferSelect;
type ReportRow = typeof reports.$inferSelect;
function mapClient(row: ClientRow): LocalClient {
  return { ...row, isDemo: row.id === DEMO_CLIENT_ID };
}
function mapProject(row: ProjectRow): LocalProject {
  return { ...row };
}
function parseExcludedIds(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((item): item is string => typeof item === "string");
    }
  } catch {
    // fall through to empty list
  }
  return [];
}
function mapDocumentSummary(row: DocumentRow): ImportedDocumentSummary {
  return {
    id: row.id,
    clientId: row.clientId,
    projectId: row.projectId,
    fileName: row.fileName,
    format: (row.format || "html") as DocumentFormat,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    sha256: row.sha256,
    title: row.title,
    status: row.status,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt || row.createdAt,
  };
}
function mapDossierAnswer(row: DossierRow): DossierAnswer | null {
  if (!isDossierField(row.question)) return null;
  return {
    field: row.question,
    value: row.answer,
    source: decodeDossierSource(row.source),
    updatedAt: row.updatedAt,
  };
}
function parseSteps(raw: string): LocalRunStep[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const record = item as Record<string, unknown>;
      const title = typeof record.title === "string" ? record.title : "";
      const status = record.status;
      if (!title || (status !== "running" && status !== "done" && status !== "failed")) return [];
      return [
        {
          title,
          status,
          ...(typeof record.detail === "string" && record.detail
            ? { detail: record.detail }
            : {}),
        },
      ];
    });
  } catch {
    return [];
  }
}

function parseStringList(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}

function mapRun(row: RunRow): LocalRun {
  return {
    id: row.id,
    serverJobId: row.serverJobId,
    clientId: row.clientId ?? null,
    projectId: row.projectId ?? null,
    agent: row.agent,
    kind: row.kind || row.agent,
    status:
      row.status === "running" ||
      row.status === "done" ||
      row.status === "failed"
        ? row.status
        : "queued",
    input: row.input,
    steps: parseSteps(row.stepsJson),
    progressPercent: row.progressPercent,
    progressLabel: row.progressLabel,
    error: row.error,
    resultText: row.resultText,
    fullText: row.fullText,
    manualChecks: parseStringList(row.manualChecksJson),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt || row.createdAt,
    finishedAt: row.finishedAt ?? null,
  };
}

function mapReport(row: ReportRow): LocalReport {
  return {
    id: row.id,
    runId: row.runId ?? null,
    clientId: row.clientId ?? null,
    title: row.title,
    kind: row.kind,
    html: row.html,
    json: row.json,
    createdAt: row.createdAt,
  };
}

function mapDocument(row: DocumentRow): LocalImportedDocument {
  let document: NormalizedDocument;
  try {
    document = JSON.parse(row.documentJson) as NormalizedDocument;
  } catch {
    throw new Error("Сохранённый документ повреждён");
  }
  return {
    ...mapDocumentSummary(row),
    document,
    excludedBlockIds: parseExcludedIds(row.excludedBlockIds),
  };
}

function normalizeClientInput(input: ClientInput) {
  return {
    name: input.name.trim(),
    industry: input.industry.trim(),
    city: input.city.trim(),
    notes: input.notes.trim(),
  };
}

async function getOrCreateDbKey(): Promise<string> {
  const existing = await getSecret(SECURE_KEYS.dbKey);
  if (existing && DB_KEY_PATTERN.test(existing)) return existing;
  const created = bytesToHex(Crypto.getRandomBytes(32));
  await setSecret(SECURE_KEYS.dbKey, created);
  return created;
}

async function createNativeStore(): Promise<LocalStore> {
  if (!isSQLCipher()) {
    throw new Error(
      "В этой сборке недоступно шифрование базы (SQLCipher). Установите APK, собранный в CI.",
    );
  }
  const encryptionKey = await getOrCreateDbKey();
  const client = open({ name: DB_NAME, encryptionKey });
  await client.execute("PRAGMA foreign_keys = ON");
  await applyLocalMigrations(client);

  const db = drizzle(adaptClientForDrizzle(client), { schema });

  const store: LocalStore = {
    encrypted: true,

    async getOnboarding(): Promise<OnboardingSnapshot> {
      const row = await db
        .select()
        .from(onboardingState)
        .where(eq(onboardingState.id, 1))
        .get();
      if (!row) return initialOnboarding();
      let completedSteps: unknown = [];
      try {
        completedSteps = JSON.parse(row.completedSteps);
      } catch {
        completedSteps = [];
      }
      return normalizeOnboarding({
        currentStep: row.currentStep,
        completedSteps,
        completed: row.completed,
      });
    },

    async saveOnboarding(snapshot: OnboardingSnapshot): Promise<void> {
      const now = Date.now();
      const values = {
        currentStep: snapshot.currentStep,
        completedSteps: JSON.stringify(snapshot.completedSteps),
        completed: snapshot.completed,
        updatedAt: now,
      };
      await db
        .insert(onboardingState)
        .values({ id: 1, ...values })
        .onConflictDoUpdate({ target: onboardingState.id, set: values });
    },

    async getProfile(): Promise<LocalProfile | null> {
      const row = await db.select().from(profiles).where(eq(profiles.id, 1)).get();
      if (!row) return null;
      return {
        displayName: row.displayName,
        role: row.role,
        updatedAt: row.updatedAt,
      };
    },

    async saveProfile(profile): Promise<void> {
      const now = Date.now();
      await db
        .insert(profiles)
        .values({
          id: 1,
          displayName: profile.displayName,
          role: profile.role,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: profiles.id,
          set: {
            displayName: profile.displayName,
            role: profile.role,
            updatedAt: now,
          },
        });
    },

    async resetOnboarding(): Promise<void> {
      await store.saveOnboarding(initialOnboarding());
    },

    async getClients() {
      const [clientRows, projectRows] = await Promise.all([
        db.select().from(clients),
        db.select().from(projects),
      ]);
      return buildClientTree(clientRows.map(mapClient), projectRows.map(mapProject));
    },

    async createClient(input: ClientInput): Promise<LocalClient> {
      const now = Date.now();
      const id = newId("client");
      const values = normalizeClientInput(input);
      await db.insert(clients).values({
        id,
        ...values,
        createdAt: now,
        updatedAt: now,
      });
      return { id, ...values, isDemo: false, createdAt: now, updatedAt: now };
    },

    async updateClient(id: string, input: ClientInput): Promise<void> {
      const existing = await db
        .select({ id: clients.id })
        .from(clients)
        .where(eq(clients.id, id))
        .get();
      if (!existing) throw new Error("Клиент не найден");
      const values = normalizeClientInput(input);
      await db
        .update(clients)
        .set({ ...values, updatedAt: Date.now() })
        .where(eq(clients.id, id));
    },

    async deleteClient(id: string): Promise<void> {
      await db.delete(clients).where(eq(clients.id, id));
    },

    async createProject(clientId: string, name: string): Promise<LocalProject> {
      const client = await db
        .select({ id: clients.id })
        .from(clients)
        .where(eq(clients.id, clientId))
        .get();
      if (!client) throw new Error("Клиент не найден");
      const now = Date.now();
      const id = newId("project");
      const values = {
        id,
        clientId,
        name: name.trim(),
        status: "active",
        createdAt: now,
        updatedAt: now,
      };
      await db.insert(projects).values(values);
      return mapProject(values);
    },

    async deleteProject(id: string): Promise<void> {
      await db.delete(projects).where(eq(projects.id, id));
    },

    async createDemoClient(): Promise<LocalClient> {
      const now = Date.now();
      const existing = await db
        .select()
        .from(clients)
        .where(eq(clients.id, DEMO_CLIENT_ID))
        .get();
      if (!existing) {
        await db.insert(clients).values({
          id: DEMO_CLIENT_ID,
          name: "Демо-клиент",
          industry: "Сеть кофеен",
          city: "Москва",
          notes: "Демонстрационные данные: можно изменить или удалить.",
          createdAt: now,
          updatedAt: now,
        });
      }

      const existingProjects = await db
        .select({ id: projects.id })
        .from(projects)
        .where(eq(projects.clientId, DEMO_CLIENT_ID));
      const projectIds = new Set(existingProjects.map((row) => row.id));
      if (!projectIds.has(DEMO_PROJECT_SITE_ID)) {
        await db.insert(projects).values({
          id: DEMO_PROJECT_SITE_ID,
          clientId: DEMO_CLIENT_ID,
          name: "Сайт и SEO",
          status: "active",
          createdAt: now + 1,
          updatedAt: now + 1,
        });
      }
      if (!projectIds.has(DEMO_PROJECT_SOCIAL_ID)) {
        await db.insert(projects).values({
          id: DEMO_PROJECT_SOCIAL_ID,
          clientId: DEMO_CLIENT_ID,
          name: "Соцсети",
          status: "active",
          createdAt: now + 2,
          updatedAt: now + 2,
        });
      }

      const row =
        existing ??
        (await db
          .select()
          .from(clients)
          .where(eq(clients.id, DEMO_CLIENT_ID))
          .get());
      if (!row) throw new Error("Не удалось создать демо-клиента");
      return mapClient(row);
    },

    async getImportedDocuments(
      filter?: DocumentFilter,
    ): Promise<ImportedDocumentSummary[]> {
      const conditions = [];
      if (filter?.clientId) {
        conditions.push(eq(importedDocuments.clientId, filter.clientId));
      }
      if (filter?.projectId) {
        conditions.push(eq(importedDocuments.projectId, filter.projectId));
      }
      const query = db.select().from(importedDocuments);
      const rows =
        conditions.length > 0
          ? await query
              .where(conditions.length === 1 ? conditions[0] : and(...conditions))
              .orderBy(desc(importedDocuments.createdAt))
          : await query.orderBy(desc(importedDocuments.createdAt));
      return rows.map(mapDocumentSummary);
    },

    async getImportedDocument(id: string): Promise<LocalImportedDocument | null> {
      const row = await db
        .select()
        .from(importedDocuments)
        .where(eq(importedDocuments.id, id))
        .get();
      return row ? mapDocument(row) : null;
    },

    async createImportedDocument(
      input: CreateDocumentInput,
    ): Promise<LocalImportedDocument> {
      let clientId = input.clientId ?? null;
      const projectId = input.projectId ?? null;
      if (projectId) {
        const project = await db
          .select({ clientId: projects.clientId })
          .from(projects)
          .where(eq(projects.id, projectId))
          .get();
        if (!project) throw new Error("Проект не найден");
        clientId = project.clientId;
      }
      if (clientId) {
        const client = await db
          .select({ id: clients.id })
          .from(clients)
          .where(eq(clients.id, clientId))
          .get();
        if (!client) throw new Error("Клиент не найден");
      }
      const now = Date.now();
      const document = input.document;
      const row: DocumentRow = {
        id: newId("doc"),
        clientId,
        projectId,
        fileName: input.fileName,
        format: document.format,
        mimeType: input.mimeType,
        sizeBytes: document.sizeBytes,
        sha256: document.sha256,
        title: document.title || input.fileName,
        documentJson: JSON.stringify(document),
        excludedBlockIds: "[]",
        status: "parsed",
        createdAt: now,
        updatedAt: now,
      };
      await db.insert(importedDocuments).values(row);
      return mapDocument(row);
    },

    async updateDocumentExclusions(
      id: string,
      excludedBlockIds: string[],
    ): Promise<void> {
      await db
        .update(importedDocuments)
        .set({
          excludedBlockIds: JSON.stringify(excludedBlockIds),
          updatedAt: Date.now(),
        })
        .where(eq(importedDocuments.id, id));
    },

    async deleteImportedDocument(id: string): Promise<void> {
      await db.delete(importedDocuments).where(eq(importedDocuments.id, id));
    },

    async linkImportedDocument(id: string, clientId: string): Promise<void> {
      const [documentRow, clientRow] = await Promise.all([
        db
          .select({ id: importedDocuments.id })
          .from(importedDocuments)
          .where(eq(importedDocuments.id, id))
          .get(),
        db
          .select({ id: clients.id })
          .from(clients)
          .where(eq(clients.id, clientId))
          .get(),
      ]);
      if (!clientRow) throw new Error("Клиент не найден");
      if (!documentRow) throw new Error("Документ не найден");
      await db
        .update(importedDocuments)
        .set({ clientId, updatedAt: Date.now() })
        .where(eq(importedDocuments.id, id));
    },

    async getDossierAnswers(clientId: string): Promise<DossierAnswer[]> {
      const rows = await db
        .select()
        .from(dossierAnswers)
        .where(eq(dossierAnswers.clientId, clientId));
      return rows
        .map(mapDossierAnswer)
        .filter((answer): answer is DossierAnswer => answer !== null);
    },

    async saveDossierAnswers(
      clientId: string,
      answers: DossierAnswerInput[],
    ): Promise<void> {
      const clientRow = await db
        .select({ id: clients.id })
        .from(clients)
        .where(eq(clients.id, clientId))
        .get();
      if (!clientRow) throw new Error("Клиент не найден");
      const now = Date.now();
      for (const answer of answers) {
        if (!isDossierField(answer.field)) continue;
        const value = normalizeDossierValue(answer.field, answer.value);
        const existing = await db
          .select({ id: dossierAnswers.id })
          .from(dossierAnswers)
          .where(
            and(
              eq(dossierAnswers.clientId, clientId),
              eq(dossierAnswers.question, answer.field),
            ),
          )
          .get();
        if (!value) {
          if (existing) {
            await db
              .delete(dossierAnswers)
              .where(eq(dossierAnswers.id, existing.id));
          }
          continue;
        }
        const source = encodeDossierSource(answer.source);
        if (existing) {
          await db
            .update(dossierAnswers)
            .set({ answer: value, source, updatedAt: now })
            .where(eq(dossierAnswers.id, existing.id));
        } else {
          await db.insert(dossierAnswers).values({
            id: `${clientId}:${answer.field}`,
            clientId,
            question: answer.field,
            answer: value,
            source,
            updatedAt: now,
          });
        }
      }
    },

    async createRun(input: CreateRunInput): Promise<LocalRun> {
      const now = Date.now();
      const row: RunRow = {
        id: newId("run"),
        projectId: input.projectId ?? null,
        clientId: input.clientId ?? null,
        agent: input.agent ?? input.kind,
        kind: input.kind,
        status: input.status ?? "queued",
        model: "",
        input: input.input,
        serverJobId: input.serverJobId,
        stepsJson: "[]",
        progressPercent: 0,
        progressLabel: "В очереди",
        error: "",
        resultText: "",
        fullText: "",
        manualChecksJson: "[]",
        createdAt: now,
        updatedAt: now,
        finishedAt: null,
      };
      await db.insert(runs).values(row);
      return mapRun(row);
    },

    async getRuns(): Promise<LocalRun[]> {
      const rows = await db
        .select()
        .from(runs)
        .orderBy(desc(runs.createdAt));
      return rows.map(mapRun);
    },

    async getRun(id: string): Promise<LocalRun | null> {
      const row = await db.select().from(runs).where(eq(runs.id, id)).get();
      return row ? mapRun(row) : null;
    },

    async updateRun(id: string, patch: UpdateRunInput): Promise<void> {
      const now = Date.now();
      const set: Partial<RunRow> = { updatedAt: now };
      if (patch.status !== undefined) {
        set.status = patch.status;
        if (patch.status === "done" || patch.status === "failed") {
          set.finishedAt = patch.finishedAt ?? now;
        }
      }
      if (patch.steps !== undefined) set.stepsJson = JSON.stringify(patch.steps);
      if (patch.progressPercent !== undefined) set.progressPercent = patch.progressPercent;
      if (patch.progressLabel !== undefined) set.progressLabel = patch.progressLabel;
      if (patch.error !== undefined) set.error = patch.error;
      if (patch.resultText !== undefined) set.resultText = patch.resultText;
      if (patch.fullText !== undefined) set.fullText = patch.fullText;
      if (patch.manualChecks !== undefined) {
        set.manualChecksJson = JSON.stringify(patch.manualChecks);
      }
      if (patch.finishedAt !== undefined) set.finishedAt = patch.finishedAt;
      await db.update(runs).set(set).where(eq(runs.id, id));
    },

    async saveRunReport(
      runId: string,
      input: { title: string; kind: string; html: string; json: string },
    ): Promise<LocalReport> {
      const run = await db
        .select({ clientId: runs.clientId })
        .from(runs)
        .where(eq(runs.id, runId))
        .get();
      if (!run) throw new Error("Прогон не найден");
      await db.delete(reports).where(eq(reports.runId, runId));
      const now = Date.now();
      const row: ReportRow = {
        id: newId("report"),
        runId,
        clientId: run.clientId ?? null,
        title: input.title,
        kind: input.kind,
        html: input.html,
        json: input.json,
        createdAt: now,
      };
      await db.insert(reports).values(row);
      return mapReport(row);
    },

    async updateReportJson(id: string, json: string): Promise<void> {
      await db.update(reports).set({ json }).where(eq(reports.id, id));
    },

    async getReports(): Promise<LocalReport[]> {
      const rows = await db.select().from(reports).orderBy(desc(reports.createdAt));
      return rows.map(mapReport);
    },

    async getReportByRun(runId: string): Promise<LocalReport | null> {
      const row = await db
        .select()
        .from(reports)
        .where(eq(reports.runId, runId))
        .get();
      return row ? mapReport(row) : null;
    },

    async exportBackupData(): Promise<LocalBackupData> {
      const [
        onboarding,
        profile,
        clientRows,
        projectRows,
        documentRows,
        dossierRows,
        runRows,
        reportRows,
      ] = await Promise.all([
        store.getOnboarding(),
        store.getProfile(),
        db.select().from(clients),
        db.select().from(projects),
        db.select().from(importedDocuments),
        db.select().from(dossierAnswers),
        db.select().from(runs),
        db.select().from(reports),
      ]);
      const documents: LocalBackupData["documents"] = [];
      for (const row of documentRows) {
        try {
          documents.push(mapDocument(row));
        } catch {
          // Skip corrupted document rows instead of failing the whole backup.
        }
      }
      const backupAnswers: LocalBackupData["dossierAnswers"] = [];
      for (const row of dossierRows) {
        if (!isDossierField(row.question)) continue;
        const value = normalizeDossierValue(row.question, row.answer);
        if (!value) continue;
        backupAnswers.push({
          clientId: row.clientId,
          field: row.question,
          value,
          source: decodeDossierSource(row.source),
          updatedAt: row.updatedAt,
        });
      }
      return createBackupData({
        onboarding,
        profile,
        clients: clientRows.map(mapClient),
        projects: projectRows.map(mapProject),
        documents,
        dossierAnswers: backupAnswers,
        runs: runRows.map(mapRun),
        reports: reportRows.map(mapReport),
      });
    },

    async restoreBackupData(data: LocalBackupData): Promise<void> {
      // One transaction: a failed insert must not leave the user with a half-deleted base.
      await client.execute("BEGIN IMMEDIATE");
      try {
        await client.execute("DELETE FROM reports");
        await client.execute("DELETE FROM runs");
        await client.execute("DELETE FROM dossier_answers");
        await client.execute("DELETE FROM imported_documents");
        await client.execute("DELETE FROM projects");
        await client.execute("DELETE FROM clients");
        await client.execute("DELETE FROM profiles");
        await client.execute("DELETE FROM onboarding_state");

        await db.insert(onboardingState).values({
          id: 1,
          currentStep: data.onboarding.currentStep,
          completedSteps: JSON.stringify(data.onboarding.completedSteps),
          completed: data.onboarding.completed,
          updatedAt: Date.now(),
        });
        if (data.profile) {
          await db.insert(profiles).values({
            id: 1,
            displayName: data.profile.displayName,
            role: data.profile.role,
            createdAt: data.profile.updatedAt || Date.now(),
            updatedAt: data.profile.updatedAt || Date.now(),
          });
        }
        for (const row of data.clients) {
          await db.insert(clients).values({
            id: row.id,
            name: row.name,
            industry: row.industry,
            city: row.city,
            notes: row.notes,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
          });
        }
        for (const row of data.projects) {
          await db.insert(projects).values({
            id: row.id,
            clientId: row.clientId,
            name: row.name,
            status: row.status,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
          });
        }
        for (const row of data.dossierAnswers) {
          await db.insert(dossierAnswers).values({
            id: `${row.clientId}:${row.field}`,
            clientId: row.clientId,
            question: row.field,
            answer: row.value,
            source: encodeDossierSource(row.source),
            updatedAt: row.updatedAt,
          });
        }
        for (const row of data.documents) {
          await db.insert(importedDocuments).values({
            id: row.id,
            clientId: row.clientId,
            projectId: row.projectId,
            fileName: row.fileName,
            format: row.format,
            mimeType: row.mimeType,
            sizeBytes: row.sizeBytes,
            sha256: row.sha256,
            title: row.title,
            documentJson: JSON.stringify(row.document),
            excludedBlockIds: JSON.stringify(row.excludedBlockIds),
            status: row.status,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
          });
        }
        for (const row of data.runs) {
          await db.insert(runs).values({
            id: row.id,
            projectId: row.projectId,
            clientId: row.clientId,
            agent: row.agent,
            kind: row.kind,
            status: row.status,
            model: "",
            input: row.input,
            serverJobId: row.serverJobId,
            stepsJson: JSON.stringify(row.steps),
            progressPercent: row.progressPercent,
            progressLabel: row.progressLabel,
            error: row.error,
            resultText: row.resultText,
            fullText: row.fullText,
            manualChecksJson: JSON.stringify(row.manualChecks),
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
            finishedAt: row.finishedAt,
          });
        }
        for (const row of data.reports) {
          await db.insert(reports).values({
            id: row.id,
            runId: row.runId,
            clientId: row.clientId,
            title: row.title,
            kind: row.kind,
            html: row.html,
            json: row.json,
            createdAt: row.createdAt,
          });
        }
        await client.execute("COMMIT");
      } catch (cause) {
        try {
          await client.execute("ROLLBACK");
        } catch {
          // Keep the original restore error; rollback is best-effort.
        }
        throw cause;
      }
    },

    async getChecklist(): Promise<LocalChecklist> {
      const [clientRows, dossierRows, documentRows, runRows, reportRows] =
        await Promise.all([
          db.select({ id: clients.id }).from(clients),
          db.select({ id: dossierAnswers.id }).from(dossierAnswers),
          db
            .select({ id: importedDocuments.id })
            .from(importedDocuments)
            .where(eq(importedDocuments.status, "parsed")),
          db.select({ id: runs.id }).from(runs),
          db.select({ id: reports.id }).from(reports),
        ]);
      return {
        hasClient: clientRows.length > 0,
        hasDossier: dossierRows.length > 0,
        hasDocument: documentRows.length > 0,
        hasRun: runRows.length > 0,
        hasReport: reportRows.length > 0,
      };
    },

    async close(): Promise<void> {
      await client.closeAsync();
    },
  };

  return store;
}

let storePromise: Promise<LocalStore> | null = null;

export function getLocalStore(): Promise<LocalStore> {
  if (!storePromise) {
    storePromise = createNativeStore().catch((error: unknown) => {
      storePromise = null;
      throw error;
    });
  }
  return storePromise;
}
