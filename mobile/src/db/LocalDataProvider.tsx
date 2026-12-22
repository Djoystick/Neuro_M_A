import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { useAuth } from "@/auth/AuthProvider";
import { getLocalStore } from "@/db/store";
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
} from "@/db/types";
import { EMPTY_CHECKLIST } from "@/features/clients";
import type {
  DossierAnswer,
  DossierAnswerInput,
} from "@/features/dossier";
import {
  pickAndParseDocument,
  type ImportedDocumentSummary,
  type LocalImportedDocument,
} from "@/features/documents";
import type { OnboardingSnapshot } from "@/features/onboarding";
import type { DocumentFilter } from "@/db/types";

type LocalDataState = {
  loading: boolean;
  error: string | null;
  snapshot: OnboardingSnapshot | null;
  profile: LocalProfile | null;
  clients: ClientWithProjects[];
  checklist: LocalChecklist;
  encrypted: boolean;
  runsVersion: number;
};

type LocalDataContextValue = LocalDataState & {
  retry: () => void;
  saveOnboarding: (snapshot: OnboardingSnapshot) => Promise<void>;
  saveProfile: (profile: { displayName: string; role: string }) => Promise<void>;
  resetOnboarding: () => Promise<void>;
  createClient: (input: ClientInput) => Promise<LocalClient>;
  updateClient: (id: string, input: ClientInput) => Promise<void>;
  deleteClient: (id: string) => Promise<void>;
  createProject: (clientId: string, name: string) => Promise<LocalProject>;
  deleteProject: (id: string) => Promise<void>;
  createDemoClient: () => Promise<LocalClient>;
  importDocument: (
    clientId?: string | null,
    projectId?: string | null,
  ) => Promise<LocalImportedDocument | null>;
  listDocuments: (filter?: DocumentFilter) => Promise<ImportedDocumentSummary[]>;
  getDocument: (id: string) => Promise<LocalImportedDocument | null>;
  saveDocumentExclusions: (id: string, excludedBlockIds: string[]) => Promise<void>;
  deleteDocument: (id: string) => Promise<void>;
  linkDocument: (id: string, clientId: string) => Promise<void>;
  getDossierAnswers: (clientId: string) => Promise<DossierAnswer[]>;
  saveDossierAnswers: (
    clientId: string,
    answers: DossierAnswerInput[],
  ) => Promise<void>;
  createRun: (input: CreateRunInput) => Promise<LocalRun>;
  getRuns: () => Promise<LocalRun[]>;
  getRun: (id: string) => Promise<LocalRun | null>;
  updateRun: (id: string, patch: UpdateRunInput) => Promise<void>;
  saveRunReport: (
    runId: string,
    input: { title: string; kind: string; html: string; json: string },
  ) => Promise<LocalReport>;
  updateReportJson: (id: string, json: string) => Promise<void>;
  getReports: () => Promise<LocalReport[]>;
  getReportByRun: (runId: string) => Promise<LocalReport | null>;
  exportBackupData: () => Promise<LocalBackupData>;
  restoreBackupData: (data: LocalBackupData) => Promise<void>;
};

function localDataErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    const cause = (error as { cause?: unknown }).cause;
    if (cause instanceof Error && cause.message) return cause.message;
    if (typeof cause === "string" && cause) return cause;
    return error.message;
  }
  return "Не удалось открыть локальную базу";
}

const INITIAL_STATE: LocalDataState = {
  loading: false,
  error: null,
  snapshot: null,
  profile: null,
  clients: [],
  checklist: EMPTY_CHECKLIST,
  encrypted: false,
  runsVersion: 0,
};

const LocalDataContext = createContext<LocalDataContextValue | null>(null);

export function LocalDataProvider({ children }: { children: React.ReactNode }) {
  const { status } = useAuth();
  const storeRef = useRef<LocalStore | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const [state, setState] = useState<LocalDataState>(INITIAL_STATE);

  useEffect(() => {
    if (status !== "signedIn") {
      storeRef.current = null;
      setState(INITIAL_STATE);
      return;
    }

    let cancelled = false;
    setState((previous) => ({ ...previous, loading: true, error: null }));

    (async () => {
      try {
        const store = await getLocalStore();
        const [snapshot, profile, clients, checklist] = await Promise.all([
          store.getOnboarding(),
          store.getProfile(),
          store.getClients(),
          store.getChecklist(),
        ]);
        if (cancelled) return;
        storeRef.current = store;
        setState((previous) => ({
          loading: false,
          error: null,
          snapshot,
          profile,
          clients,
          checklist,
          encrypted: store.encrypted,
          runsVersion: previous.runsVersion,
        }));
      } catch (error) {
        if (cancelled) return;
        storeRef.current = null;
        setState((previous) => ({
          loading: false,
          error: localDataErrorMessage(error),
          snapshot: null,
          profile: null,
          clients: [],
          checklist: EMPTY_CHECKLIST,
          encrypted: false,
          runsVersion: previous.runsVersion,
        }));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [status, retryKey]);

  const requireStore = useCallback((): LocalStore => {
    if (!storeRef.current) {
      throw new Error("Локальная база ещё не готова");
    }
    return storeRef.current;
  }, []);

  const retry = useCallback(() => {
    setRetryKey((value) => value + 1);
  }, []);

  const saveOnboarding = useCallback(
    async (snapshot: OnboardingSnapshot) => {
      const store = requireStore();
      await store.saveOnboarding(snapshot);
      setState((previous) => ({ ...previous, snapshot }));
    },
    [requireStore],
  );

  const saveProfile = useCallback(
    async (profile: { displayName: string; role: string }) => {
      const store = requireStore();
      await store.saveProfile(profile);
      const saved = await store.getProfile();
      setState((previous) => ({ ...previous, profile: saved }));
    },
    [requireStore],
  );

  const resetOnboarding = useCallback(async () => {
    const store = requireStore();
    await store.resetOnboarding();
    const snapshot = await store.getOnboarding();
    setState((previous) => ({ ...previous, snapshot }));
  }, [requireStore]);

  const reloadClients = useCallback(async (store: LocalStore) => {
    const [clients, checklist] = await Promise.all([
      store.getClients(),
      store.getChecklist(),
    ]);
    setState((previous) => ({ ...previous, clients, checklist }));
  }, []);

  const createClient = useCallback(
    async (input: ClientInput) => {
      const store = requireStore();
      const client = await store.createClient(input);
      await reloadClients(store);
      return client;
    },
    [reloadClients, requireStore],
  );

  const updateClient = useCallback(
    async (id: string, input: ClientInput) => {
      const store = requireStore();
      await store.updateClient(id, input);
      await reloadClients(store);
    },
    [reloadClients, requireStore],
  );

  const deleteClient = useCallback(
    async (id: string) => {
      const store = requireStore();
      await store.deleteClient(id);
      await reloadClients(store);
    },
    [reloadClients, requireStore],
  );

  const createProject = useCallback(
    async (clientId: string, name: string) => {
      const store = requireStore();
      const project = await store.createProject(clientId, name);
      await reloadClients(store);
      return project;
    },
    [reloadClients, requireStore],
  );

  const deleteProject = useCallback(
    async (id: string) => {
      const store = requireStore();
      await store.deleteProject(id);
      await reloadClients(store);
    },
    [reloadClients, requireStore],
  );

  const createDemoClient = useCallback(async () => {
    const store = requireStore();
    const client = await store.createDemoClient();
    await reloadClients(store);
    return client;
  }, [reloadClients, requireStore]);

  const importDocument = useCallback(
    async (clientId?: string | null, projectId?: string | null) => {
      const picked = await pickAndParseDocument();
      if (!picked) return null;
      const store = requireStore();
      const imported = await store.createImportedDocument({
        clientId: clientId ?? null,
        projectId: projectId ?? null,
        fileName: picked.fileName,
        mimeType: picked.mimeType,
        document: picked.document,
      });
      await reloadClients(store);
      return imported;
    },
    [reloadClients, requireStore],
  );

  const listDocuments = useCallback(
    async (filter?: DocumentFilter) => {
      return requireStore().getImportedDocuments(filter);
    },
    [requireStore],
  );

  const getDocument = useCallback(
    async (id: string) => requireStore().getImportedDocument(id),
    [requireStore],
  );

  const saveDocumentExclusions = useCallback(
    async (id: string, excludedBlockIds: string[]) => {
      await requireStore().updateDocumentExclusions(id, excludedBlockIds);
    },
    [requireStore],
  );

  const deleteDocument = useCallback(
    async (id: string) => {
      const store = requireStore();
      await store.deleteImportedDocument(id);
      await reloadClients(store);
    },
    [reloadClients, requireStore],
  );

  const linkDocument = useCallback(
    async (id: string, clientId: string) => {
      const store = requireStore();
      await store.linkImportedDocument(id, clientId);
      await reloadClients(store);
    },
    [reloadClients, requireStore],
  );

  const getDossierAnswers = useCallback(
    async (clientId: string) => requireStore().getDossierAnswers(clientId),
    [requireStore],
  );

  const saveDossierAnswers = useCallback(
    async (clientId: string, answers: DossierAnswerInput[]) => {
      const store = requireStore();
      await store.saveDossierAnswers(clientId, answers);
      await reloadClients(store);
    },
    [reloadClients, requireStore],
  );

  const reloadChecklist = useCallback(async (store: LocalStore) => {
    const checklist = await store.getChecklist();
    setState((previous) => ({ ...previous, checklist }));
  }, []);

  const createRun = useCallback(
    async (input: CreateRunInput) => {
      const store = requireStore();
      const run = await store.createRun(input);
      await reloadChecklist(store);
      setState((previous) => ({ ...previous, runsVersion: previous.runsVersion + 1 }));
      return run;
    },
    [reloadChecklist, requireStore],
  );

  const getRuns = useCallback(async () => requireStore().getRuns(), [requireStore]);

  const getRun = useCallback(
    async (id: string) => requireStore().getRun(id),
    [requireStore],
  );

  const updateRun = useCallback(
    async (id: string, patch: UpdateRunInput) => {
      const store = requireStore();
      await store.updateRun(id, patch);
      if (patch.status === "done" || patch.status === "failed" || patch.progressPercent !== undefined) {
        await reloadChecklist(store);
      }
      setState((previous) => ({ ...previous, runsVersion: previous.runsVersion + 1 }));
    },
    [reloadChecklist, requireStore],
  );

  const saveRunReport = useCallback(
    async (
      runId: string,
      input: { title: string; kind: string; html: string; json: string },
    ) => {
      const store = requireStore();
      const report = await store.saveRunReport(runId, input);
      await reloadChecklist(store);
      return report;
    },
    [reloadChecklist, requireStore],
  );

  const updateReportJson = useCallback(
    (id: string, json: string) => requireStore().updateReportJson(id, json),
    [requireStore],
  );

  const getReports = useCallback(
    async () => requireStore().getReports(),
    [requireStore],
  );

  const getReportByRun = useCallback(
    async (runId: string) => requireStore().getReportByRun(runId),
    [requireStore],
  );

  const exportBackupData = useCallback(
    async () => requireStore().exportBackupData(),
    [requireStore],
  );

  const restoreBackupData = useCallback(
    async (data: LocalBackupData) => {
      const store = requireStore();
      await store.restoreBackupData(data);
      const [snapshot, profile, clients, checklist] = await Promise.all([
        store.getOnboarding(),
        store.getProfile(),
        store.getClients(),
        store.getChecklist(),
      ]);
      setState((previous) => ({
        ...previous,
        snapshot,
        profile,
        clients,
        checklist,
        runsVersion: previous.runsVersion + 1,
      }));
    },
    [requireStore],
  );

  const value = useMemo<LocalDataContextValue>(
    () => ({
      ...state,
      retry,
      saveOnboarding,
      saveProfile,
      resetOnboarding,
      createClient,
      updateClient,
      deleteClient,
      createProject,
      deleteProject,
      createDemoClient,
      importDocument,
      listDocuments,
      getDocument,
      saveDocumentExclusions,
      deleteDocument,
      linkDocument,
      getDossierAnswers,
      saveDossierAnswers,
      createRun,
      getRuns,
      getRun,
      updateRun,
      saveRunReport,
      updateReportJson,
      getReports,
      getReportByRun,
      exportBackupData,
      restoreBackupData,
    }),
    [
      createClient,
      createDemoClient,
      createProject,
      deleteClient,
      deleteDocument,
      deleteProject,
      getDocument,
      getDossierAnswers,
      importDocument,
      linkDocument,
      listDocuments,
      resetOnboarding,
      retry,
      saveDocumentExclusions,
      saveDossierAnswers,
      saveOnboarding,
      saveProfile,
      state,
      updateClient,
      createRun,
      getRuns,
      getRun,
      updateRun,
      saveRunReport,
      updateReportJson,
      getReports,
      getReportByRun,
      exportBackupData,
      restoreBackupData,
    ],
  );

  return (
    <LocalDataContext.Provider value={value}>{children}</LocalDataContext.Provider>
  );
}

export function useLocalData(): LocalDataContextValue {
  const value = useContext(LocalDataContext);
  if (!value) throw new Error("useLocalData must be used inside LocalDataProvider");
  return value;
}
