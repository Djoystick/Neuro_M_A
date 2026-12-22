import {
  buildClientTree,
  DEMO_CLIENT_ID,
  DEMO_PROJECT_SITE_ID,
  DEMO_PROJECT_SOCIAL_ID,
  EMPTY_CHECKLIST,
} from "@/features/clients";
import {
  decodeDossierSource,
  encodeDossierSource,
  isDossierField,
  normalizeDossierValue,
  type DossierAnswer,
  type DossierAnswerInput,
} from "@/features/dossier";
import type {
  ImportedDocumentSummary,
  LocalImportedDocument,
} from "@/features/documents";
import { createBackupData } from "@/features/backup";
import {
  initialOnboarding,
  normalizeOnboarding,
  type OnboardingSnapshot,
} from "@/features/onboarding";

import type {
  ClientInput,
  ClientWithProjects,
  CreateRunInput,
  LocalBackupData,
  LocalChecklist,
  LocalClient,
  LocalProfile,
  LocalProject,
  LocalReport,
  LocalRun,
  LocalStore,
  UpdateRunInput,
} from "./types";

/**
 * Design-preview fallback for `expo start --web` only.
 * Android/iOS use store.ts with SQLCipher; this file stores data unencrypted in localStorage.
 */
const STORAGE_KEY = "marketologai.web-preview.v1";

type PreviewDossierAnswer = {
  id: string;
  clientId: string;
  question: string;
  answer: string;
  source: string;
  updatedAt: number;
};

type PreviewState = {
  onboarding: OnboardingSnapshot;
  profile: LocalProfile | null;
  clients: LocalClient[];
  projects: LocalProject[];
  documents: LocalImportedDocument[];
  dossierAnswers: PreviewDossierAnswer[];
  runs: LocalRun[];
  reports: LocalReport[];
};

type WebStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

function webStorage(): WebStorage | null {
  const scope = globalThis as unknown as { localStorage?: WebStorage };
  return scope.localStorage ?? null;
}

function emptyState(): PreviewState {
  return {
    onboarding: initialOnboarding(),
    profile: null,
    clients: [],
    projects: [],
    documents: [],
    dossierAnswers: [],
    runs: [],
    reports: [],
  };
}

function loadState(): PreviewState {
  const raw = webStorage()?.getItem(STORAGE_KEY);
  if (!raw) return emptyState();
  try {
    const parsed = JSON.parse(raw) as Partial<PreviewState>;
    return {
      onboarding: normalizeOnboarding(parsed.onboarding),
      profile: parsed.profile ?? null,
    clients: Array.isArray(parsed.clients) ? parsed.clients : [],
    projects: Array.isArray(parsed.projects) ? parsed.projects : [],
    documents: Array.isArray(parsed.documents) ? parsed.documents : [],
    dossierAnswers: Array.isArray(parsed.dossierAnswers)
      ? parsed.dossierAnswers
      : [],
    runs: Array.isArray(parsed.runs) ? parsed.runs : [],
    reports: Array.isArray(parsed.reports) ? parsed.reports : [],
  };
  } catch {
    return emptyState();
  }
}

function saveState(state: PreviewState): void {
  webStorage()?.setItem(STORAGE_KEY, JSON.stringify(state));
}

function newId(prefix: string): string {
  return `${prefix}_${Math.random().toString(16).slice(2, 10)}${Date.now()
    .toString(16)
    .slice(-4)}`;
}

function normalizeInput(input: ClientInput): ClientInput {
  return {
    name: input.name.trim(),
    industry: input.industry.trim(),
    city: input.city.trim(),
    notes: input.notes.trim(),
  };
}

function toClientWithProjects(
  client: LocalClient,
  projects: LocalProject[],
): ClientWithProjects {
  return {
    ...client,
    isDemo: client.id === DEMO_CLIENT_ID,
    projects: projects.filter((project) => project.clientId === client.id),
  };
}

async function createWebStore(): Promise<LocalStore> {
  return {
    encrypted: false,

    async getOnboarding() {
      return loadState().onboarding;
    },

    async saveOnboarding(snapshot) {
      const state = loadState();
      saveState({ ...state, onboarding: snapshot });
    },

    async getProfile() {
      return loadState().profile;
    },

    async saveProfile(profile) {
      const state = loadState();
      saveState({
        ...state,
        profile: {
          displayName: profile.displayName,
          role: profile.role,
          updatedAt: Date.now(),
        },
      });
    },

    async resetOnboarding() {
      const state = loadState();
      saveState({ ...state, onboarding: initialOnboarding() });
    },

    async getClients() {
      const state = loadState();
      return buildClientTree(
        state.clients.map((client) => ({
          ...client,
          isDemo: client.id === DEMO_CLIENT_ID,
        })),
        state.projects,
      );
    },

    async createClient(input) {
      const state = loadState();
      const now = Date.now();
      const client: LocalClient = {
        id: newId("client"),
        ...normalizeInput(input),
        isDemo: false,
        createdAt: now,
        updatedAt: now,
      };
      saveState({ ...state, clients: [...state.clients, client] });
      return client;
    },

    async updateClient(id, input) {
      const state = loadState();
      if (!state.clients.some((client) => client.id === id)) {
        throw new Error("Клиент не найден");
      }
      saveState({
        ...state,
        clients: state.clients.map((client) =>
          client.id === id
            ? { ...client, ...normalizeInput(input), updatedAt: Date.now() }
            : client,
        ),
      });
    },

    async deleteClient(id) {
      const state = loadState();
      const removedProjects = new Set(
        state.projects
          .filter((project) => project.clientId === id)
          .map((project) => project.id),
      );
      saveState({
        ...state,
        clients: state.clients.filter((client) => client.id !== id),
        projects: state.projects.filter((project) => project.clientId !== id),
        documents: state.documents.map((document) => ({
          ...document,
          clientId: document.clientId === id ? null : document.clientId,
          projectId:
            document.projectId && removedProjects.has(document.projectId)
              ? null
              : document.projectId,
        })),
        dossierAnswers: state.dossierAnswers.filter(
          (answer) => answer.clientId !== id,
        ),
      });
    },

    async createProject(clientId, name) {
      const state = loadState();
      if (!state.clients.some((client) => client.id === clientId)) {
        throw new Error("Клиент не найден");
      }
      const now = Date.now();
      const project: LocalProject = {
        id: newId("project"),
        clientId,
        name: name.trim(),
        status: "active",
        createdAt: now,
        updatedAt: now,
      };
      saveState({ ...state, projects: [...state.projects, project] });
      return project;
    },

    async deleteProject(id) {
      const state = loadState();
      saveState({
        ...state,
        projects: state.projects.filter((project) => project.id !== id),
        documents: state.documents.map((document) =>
          document.projectId === id ? { ...document, projectId: null } : document,
        ),
      });
    },

    async createDemoClient() {
      const state = loadState();
      const now = Date.now();
      let client = state.clients.find((item) => item.id === DEMO_CLIENT_ID);
      let clients = state.clients;
      if (!client) {
        client = {
          id: DEMO_CLIENT_ID,
          name: "Демо-клиент",
          industry: "Сеть кофеен",
          city: "Москва",
          notes: "Демонстрационные данные: можно изменить или удалить.",
          isDemo: true,
          createdAt: now,
          updatedAt: now,
        };
        clients = [...clients, client];
      }

      const projects = [...state.projects];
      if (!projects.some((project) => project.id === DEMO_PROJECT_SITE_ID)) {
        projects.push({
          id: DEMO_PROJECT_SITE_ID,
          clientId: DEMO_CLIENT_ID,
          name: "Сайт и SEO",
          status: "active",
          createdAt: now + 1,
          updatedAt: now + 1,
        });
      }
      if (!projects.some((project) => project.id === DEMO_PROJECT_SOCIAL_ID)) {
        projects.push({
          id: DEMO_PROJECT_SOCIAL_ID,
          clientId: DEMO_CLIENT_ID,
          name: "Соцсети",
          status: "active",
          createdAt: now + 2,
          updatedAt: now + 2,
        });
      }
      saveState({ ...state, clients, projects });
      return { ...client, isDemo: true };
    },

    async getImportedDocuments(filter) {
      const state = loadState();
      return state.documents
        .filter((document) => {
          if (filter?.clientId && document.clientId !== filter.clientId) return false;
          if (filter?.projectId && document.projectId !== filter.projectId) return false;
          return true;
        })
        .sort((a, b) => b.createdAt - a.createdAt)
        .map(({ document: _document, excludedBlockIds: _excluded, ...summary }) => summary);
    },

    async getImportedDocument(id) {
      return loadState().documents.find((document) => document.id === id) ?? null;
    },

    async createImportedDocument(input) {
      const state = loadState();
      let clientId = input.clientId ?? null;
      const projectId = input.projectId ?? null;
      if (projectId) {
        const project = state.projects.find((item) => item.id === projectId);
        if (!project) throw new Error("Проект не найден");
        clientId = project.clientId;
      }
      if (clientId && !state.clients.some((client) => client.id === clientId)) {
        throw new Error("Клиент не найден");
      }
      const now = Date.now();
      const document: LocalImportedDocument = {
        id: newId("doc"),
        clientId,
        projectId,
        fileName: input.fileName,
        format: input.document.format,
        mimeType: input.mimeType,
        sizeBytes: input.document.sizeBytes,
        sha256: input.document.sha256,
        title: input.document.title || input.fileName,
        status: "parsed",
        createdAt: now,
        updatedAt: now,
        document: input.document,
        excludedBlockIds: [],
      };
      saveState({ ...state, documents: [...state.documents, document] });
      return document;
    },

    async updateDocumentExclusions(id, excludedBlockIds) {
      const state = loadState();
      if (!state.documents.some((document) => document.id === id)) {
        throw new Error("Документ не найден");
      }
      saveState({
        ...state,
        documents: state.documents.map((document) =>
          document.id === id
            ? { ...document, excludedBlockIds, updatedAt: Date.now() }
            : document,
        ),
      });
    },

    async deleteImportedDocument(id) {
      const state = loadState();
      saveState({
        ...state,
        documents: state.documents.filter((document) => document.id !== id),
      });
    },

    async linkImportedDocument(id, clientId) {
      const state = loadState();
      if (!state.clients.some((client) => client.id === clientId)) {
        throw new Error("Клиент не найден");
      }
      if (!state.documents.some((document) => document.id === id)) {
        throw new Error("Документ не найден");
      }
      saveState({
        ...state,
        documents: state.documents.map((document) =>
          document.id === id
            ? { ...document, clientId, updatedAt: Date.now() }
            : document,
        ),
      });
    },

    async getDossierAnswers(clientId): Promise<DossierAnswer[]> {
      const state = loadState();
      return state.dossierAnswers.flatMap((row) => {
        if (row.clientId !== clientId || !isDossierField(row.question)) {
          return [];
        }
        return [
          {
            field: row.question,
            value: row.answer,
            source: decodeDossierSource(row.source),
            updatedAt: row.updatedAt,
          },
        ];
      });
    },

    async saveDossierAnswers(
      clientId: string,
      answers: DossierAnswerInput[],
    ): Promise<void> {
      const state = loadState();
      if (!state.clients.some((client) => client.id === clientId)) {
        throw new Error("Клиент не найден");
      }
      const next = [...state.dossierAnswers];
      const now = Date.now();
      for (const answer of answers) {
        if (!isDossierField(answer.field)) continue;
        const value = normalizeDossierValue(answer.field, answer.value);
        const index = next.findIndex(
          (row) =>
            row.clientId === clientId && row.question === answer.field,
        );
        if (!value) {
          if (index >= 0) next.splice(index, 1);
          continue;
        }
        const row: PreviewDossierAnswer = {
          id: `${clientId}:${answer.field}`,
          clientId,
          question: answer.field,
          answer: value,
          source: encodeDossierSource(answer.source),
          updatedAt: now,
        };
        if (index >= 0) next[index] = row;
        else next.push(row);
      }
      saveState({ ...state, dossierAnswers: next });
    },

    async createRun(input: CreateRunInput): Promise<LocalRun> {
      const state = loadState();
      const now = Date.now();
      const run: LocalRun = {
        id: newId("run"),
        serverJobId: input.serverJobId,
        clientId: input.clientId ?? null,
        projectId: input.projectId ?? null,
        agent: input.agent ?? input.kind,
        kind: input.kind,
        status: input.status ?? "queued",
        input: input.input,
        steps: [],
        progressPercent: 0,
        progressLabel: "В очереди",
        error: "",
        resultText: "",
        fullText: "",
        manualChecks: [],
        createdAt: now,
        updatedAt: now,
        finishedAt: null,
      };
      saveState({ ...state, runs: [run, ...state.runs] });
      return run;
    },

    async getRuns(): Promise<LocalRun[]> {
      return [...loadState().runs].sort((a, b) => b.createdAt - a.createdAt);
    },

    async getRun(id: string): Promise<LocalRun | null> {
      return loadState().runs.find((run) => run.id === id) ?? null;
    },

    async updateRun(id: string, patch: UpdateRunInput): Promise<void> {
      const state = loadState();
      if (!state.runs.some((run) => run.id === id)) return;
      const now = Date.now();
      saveState({
        ...state,
        runs: state.runs.map((run) =>
          run.id === id
            ? {
                ...run,
                ...patch,
                steps: patch.steps ?? run.steps,
                manualChecks: patch.manualChecks ?? run.manualChecks,
                updatedAt: now,
                finishedAt:
                  patch.finishedAt !== undefined
                    ? patch.finishedAt
                    : patch.status === "done" || patch.status === "failed"
                      ? now
                      : run.finishedAt,
              }
            : run,
        ),
      });
    },

    async saveRunReport(
      runId: string,
      input: { title: string; kind: string; html: string; json: string },
    ): Promise<LocalReport> {
      const state = loadState();
      const run = state.runs.find((item) => item.id === runId);
      if (!run) throw new Error("Прогон не найден");
      const report: LocalReport = {
        id: newId("report"),
        runId,
        clientId: run.clientId,
        title: input.title,
        kind: input.kind,
        html: input.html,
        json: input.json,
        createdAt: Date.now(),
      };
      saveState({
        ...state,
        reports: [...state.reports.filter((item) => item.runId !== runId), report],
      });
      return report;
    },

    async updateReportJson(id: string, json: string): Promise<void> {
      const state = loadState();
      saveState({
        ...state,
        reports: state.reports.map((report) => report.id === id ? { ...report, json } : report),
      });
    },

    async getReports(): Promise<LocalReport[]> {
      return [...loadState().reports].sort((a, b) => b.createdAt - a.createdAt);
    },

    async getReportByRun(runId: string): Promise<LocalReport | null> {
      return loadState().reports.find((report) => report.runId === runId) ?? null;
    },

    async exportBackupData(): Promise<LocalBackupData> {
      const state = loadState();
      const dossierAnswers = state.dossierAnswers.flatMap((row) => {
        if (!isDossierField(row.question)) return [];
        const value = normalizeDossierValue(row.question, row.answer);
        if (!value) return [];
        return [
          {
            clientId: row.clientId,
            field: row.question,
            value,
            source: decodeDossierSource(row.source),
            updatedAt: row.updatedAt,
          },
        ];
      });
      return createBackupData({
        onboarding: state.onboarding,
        profile: state.profile,
        clients: state.clients,
        projects: state.projects,
        documents: state.documents,
        dossierAnswers,
        runs: state.runs,
        reports: state.reports,
      });
    },

    async restoreBackupData(data: LocalBackupData): Promise<void> {
      saveState({
        onboarding: data.onboarding,
        profile: data.profile,
        clients: data.clients,
        projects: data.projects,
        documents: data.documents,
        dossierAnswers: data.dossierAnswers.map((answer) => ({
          id: `${answer.clientId}:${answer.field}`,
          clientId: answer.clientId,
          question: answer.field,
          answer: answer.value,
          source: encodeDossierSource(answer.source),
          updatedAt: answer.updatedAt,
        })),
        runs: data.runs,
        reports: data.reports,
      });
    },

    async getChecklist(): Promise<LocalChecklist> {
      const state = loadState();
      return {
        ...EMPTY_CHECKLIST,
        hasClient: state.clients.length > 0,
        hasDossier: state.dossierAnswers.length > 0,
        hasDocument: state.documents.some((document) => document.status === "parsed"),
        hasRun: state.runs.length > 0,
        hasReport: state.reports.length > 0,
      };
    },

    async close() {
      // localStorage has nothing to close.
    },
  };
}

let storePromise: Promise<LocalStore> | null = null;

export function getLocalStore(): Promise<LocalStore> {
  if (!storePromise) storePromise = createWebStore();
  return storePromise;
}
