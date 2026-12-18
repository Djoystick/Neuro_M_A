import {
  initialOnboarding,
  normalizeOnboarding,
  type OnboardingSnapshot,
} from "@/features/onboarding";

import type { LocalProfile, LocalStore } from "./types";

/**
 * Design-preview fallback for `expo start --web` only.
 * Android/iOS use store.ts with SQLCipher; this file stores data unencrypted in localStorage.
 */
const STORAGE_KEY = "marketologai.web-preview.v1";

type PreviewState = {
  onboarding: OnboardingSnapshot;
  profile: LocalProfile | null;
};

type WebStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

function webStorage(): WebStorage | null {
  const scope = globalThis as unknown as { localStorage?: WebStorage };
  return scope.localStorage ?? null;
}

function loadState(): PreviewState {
  const raw = webStorage()?.getItem(STORAGE_KEY);
  if (!raw) return { onboarding: initialOnboarding(), profile: null };
  try {
    const parsed = JSON.parse(raw) as Partial<PreviewState>;
    return {
      onboarding: normalizeOnboarding(parsed.onboarding),
      profile: parsed.profile ?? null,
    };
  } catch {
    return { onboarding: initialOnboarding(), profile: null };
  }
}

function saveState(state: PreviewState): void {
  webStorage()?.setItem(STORAGE_KEY, JSON.stringify(state));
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
