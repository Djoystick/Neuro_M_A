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
import type { LocalProfile, LocalStore } from "@/db/types";
import type { OnboardingSnapshot } from "@/features/onboarding";

type LocalDataState = {
  loading: boolean;
  error: string | null;
  snapshot: OnboardingSnapshot | null;
  profile: LocalProfile | null;
  encrypted: boolean;
};

type LocalDataContextValue = LocalDataState & {
  retry: () => void;
  saveOnboarding: (snapshot: OnboardingSnapshot) => Promise<void>;
  saveProfile: (profile: { displayName: string; role: string }) => Promise<void>;
  resetOnboarding: () => Promise<void>;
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
  encrypted: false,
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
        const [snapshot, profile] = await Promise.all([
          store.getOnboarding(),
          store.getProfile(),
        ]);
        if (cancelled) return;
        storeRef.current = store;
        setState({
          loading: false,
          error: null,
          snapshot,
          profile,
          encrypted: store.encrypted,
        });
      } catch (error) {
        if (cancelled) return;
        storeRef.current = null;
        setState({
          loading: false,
          error: localDataErrorMessage(error),
          snapshot: null,
          profile: null,
          encrypted: false,
        });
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

  const value = useMemo<LocalDataContextValue>(
    () => ({
      ...state,
      retry,
      saveOnboarding,
      saveProfile,
      resetOnboarding,
    }),
    [resetOnboarding, retry, saveOnboarding, saveProfile, state],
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
