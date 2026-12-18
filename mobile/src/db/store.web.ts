import {
  buildClientTree,
  DEMO_CLIENT_ID,
  DEMO_PROJECT_SITE_ID,
  DEMO_PROJECT_SOCIAL_ID,
  EMPTY_CHECKLIST,
} from "@/features/clients";
import {
  initialOnboarding,
  normalizeOnboarding,
  type OnboardingSnapshot,
} from "@/features/onboarding";

import type {
  ClientInput,
  ClientWithProjects,
  LocalChecklist,
  LocalClient,
  LocalProfile,
  LocalProject,
  LocalStore,
} from "./types";

/**
 * Design-preview fallback for `expo start --web` only.
 * Android/iOS use store.ts with SQLCipher; this file stores data unencrypted in localStorage.
 */
const STORAGE_KEY = "marketologai.web-preview.v1";

type PreviewState = {
  onboarding: OnboardingSnapshot;
  profile: LocalProfile | null;
  clients: LocalClient[];
  projects: LocalProject[];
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
      saveState({
        ...state,
        clients: state.clients.filter((client) => client.id !== id),
        projects: state.projects.filter((project) => project.clientId !== id),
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

    async getChecklist(): Promise<LocalChecklist> {
      const state = loadState();
      return { ...EMPTY_CHECKLIST, hasClient: state.clients.length > 0 };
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
