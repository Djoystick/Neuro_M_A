import type {
  ImportedDocumentSummary,
  LocalImportedDocument,
  NormalizedDocument,
} from "@/features/documents";
import type {
  DossierAnswer,
  DossierAnswerInput,
} from "@/features/dossier";
import type { OnboardingSnapshot } from "@/features/onboarding";

export type LocalProfile = {
  displayName: string;
  role: string;
  updatedAt: number;
};

export type LocalClient = {
  id: string;
  name: string;
  industry: string;
  city: string;
  notes: string;
  isDemo: boolean;
  createdAt: number;
  updatedAt: number;
};

export type LocalProject = {
  id: string;
  clientId: string;
  name: string;
  status: string;
  createdAt: number;
  updatedAt: number;
};

export type ClientWithProjects = LocalClient & {
  projects: LocalProject[];
};

export type ClientInput = {
  name: string;
  industry: string;
  city: string;
  notes: string;
};

export type LocalChecklist = {
  hasClient: boolean;
  hasDossier: boolean;
  hasDocument: boolean;
  hasRun: boolean;
  hasReport: boolean;
};

export type LocalRunStatus = "queued" | "running" | "done" | "failed";

export type LocalRunStepStatus = "running" | "done" | "failed";

export type LocalRunStep = {
  title: string;
  status: LocalRunStepStatus;
  detail?: string;
};

export type LocalRun = {
  id: string;
  serverJobId: string;
  clientId: string | null;
  projectId: string | null;
  agent: string;
  kind: string;
  status: LocalRunStatus;
  input: string;
  steps: LocalRunStep[];
  progressPercent: number;
  progressLabel: string;
  error: string;
  resultText: string;
  fullText: string;
  manualChecks: string[];
  createdAt: number;
  updatedAt: number;
  finishedAt: number | null;
};

export type CreateRunInput = {
  serverJobId: string;
  kind: string;
  agent?: string;
  input: string;
  clientId?: string | null;
  projectId?: string | null;
  status?: LocalRunStatus;
};

export type UpdateRunInput = {
  status?: LocalRunStatus;
  steps?: LocalRunStep[];
  progressPercent?: number;
  progressLabel?: string;
  error?: string;
  resultText?: string;
  fullText?: string;
  manualChecks?: string[];
  finishedAt?: number | null;
};

export type LocalReport = {
  id: string;
  runId: string | null;
  clientId: string | null;
  title: string;
  kind: string;
  html: string;
  json: string;
  createdAt: number;
};

export type LocalBackupDossierAnswer = DossierAnswer & {
  clientId: string;
};

export type LocalBackupData = {
  format: "marketologai-backup-data";
  version: 1;
  exportedAt: number;
  onboarding: OnboardingSnapshot;
  profile: LocalProfile | null;
  clients: LocalClient[];
  projects: LocalProject[];
  documents: LocalImportedDocument[];
  dossierAnswers: LocalBackupDossierAnswer[];
  runs: LocalRun[];
  reports: LocalReport[];
};

export type DocumentFilter = {
  clientId?: string;
  projectId?: string;
};

export type CreateDocumentInput = {
  clientId?: string | null;
  projectId?: string | null;
  fileName: string;
  mimeType: string;
  document: NormalizedDocument;
};

export interface LocalStore {
  /** True only when the database is actually encrypted with SQLCipher. */
  readonly encrypted: boolean;
  getOnboarding(): Promise<OnboardingSnapshot>;
  saveOnboarding(snapshot: OnboardingSnapshot): Promise<void>;
  getProfile(): Promise<LocalProfile | null>;
  saveProfile(profile: { displayName: string; role: string }): Promise<void>;
  resetOnboarding(): Promise<void>;
  getClients(): Promise<ClientWithProjects[]>;
  createClient(input: ClientInput): Promise<LocalClient>;
  updateClient(id: string, input: ClientInput): Promise<void>;
  deleteClient(id: string): Promise<void>;
  createProject(clientId: string, name: string): Promise<LocalProject>;
  deleteProject(id: string): Promise<void>;
  createDemoClient(): Promise<LocalClient>;
  getImportedDocuments(filter?: DocumentFilter): Promise<ImportedDocumentSummary[]>;
  getImportedDocument(id: string): Promise<LocalImportedDocument | null>;
  createImportedDocument(input: CreateDocumentInput): Promise<LocalImportedDocument>;
  updateDocumentExclusions(id: string, excludedBlockIds: string[]): Promise<void>;
  deleteImportedDocument(id: string): Promise<void>;
  linkImportedDocument(id: string, clientId: string): Promise<void>;
  getDossierAnswers(clientId: string): Promise<DossierAnswer[]>;
  saveDossierAnswers(
    clientId: string,
    answers: DossierAnswerInput[],
  ): Promise<void>;
  createRun(input: CreateRunInput): Promise<LocalRun>;
  getRuns(): Promise<LocalRun[]>;
  getRun(id: string): Promise<LocalRun | null>;
  updateRun(id: string, patch: UpdateRunInput): Promise<void>;
  saveRunReport(
    runId: string,
    input: { title: string; kind: string; html: string; json: string },
  ): Promise<LocalReport>;
  updateReportJson(id: string, json: string): Promise<void>;
  getReports(): Promise<LocalReport[]>;
  getReportByRun(runId: string): Promise<LocalReport | null>;
  exportBackupData(): Promise<LocalBackupData>;
  restoreBackupData(data: LocalBackupData): Promise<void>;
  getChecklist(): Promise<LocalChecklist>;
  close(): Promise<void>;
}
