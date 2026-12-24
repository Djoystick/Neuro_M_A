import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { usePathname, useRouter, type Href } from "expo-router";
import type { ViewInstance } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { useAppLock } from "@/auth/LockProvider";
import { useLocalData } from "@/db/LocalDataProvider";
import {
  beginTourState,
  buildTourSteps,
  completeTourState,
  initialTourState,
  nextTourStep,
  normalizeTourState,
  previousTourStep,
  resolveTourStepIndex,
  routePathname,
  skipTourState,
  type TourData,
  type TourState,
  type TourStep,
} from "@/features/tour";
import { getSecretJson, SECURE_KEYS, setSecretJson } from "@/lib/secure-storage";

import { TourOverlay } from "./TourOverlay";
import { TourContext, type TourContextValue } from "./tourContext";

export { useOptionalTour, useTour } from "./tourContext";

export function TourProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { status: authStatus } = useAuth();
  const { ready: lockReady, locked } = useAppLock();
  const { snapshot, clients, getRuns, getReports, listDocuments } =
    useLocalData();

  const [ready, setReady] = useState(false);
  const [state, setState] = useState<TourState>(() => initialTourState());
  const [active, setActive] = useState(false);
  const [steps, setSteps] = useState<TourStep[]>([]);
  const [stepIndex, setStepIndex] = useState(0);
  const [targetsVersion, setTargetsVersion] = useState(0);

  const stateRef = useRef<TourState>(state);
  const activeRef = useRef(false);
  const stepsRef = useRef<TourStep[]>([]);
  const stepIndexRef = useRef(0);
  const startingRef = useRef(false);
  const autoResumeRef = useRef(false);
  const wasSignedInRef = useRef(false);
  const targetsRef = useRef(
    new Map<string, { node: ViewInstance; scrollIntoView?: () => void }>(),
  );
  const writeChainRef = useRef<Promise<void>>(Promise.resolve());

  const applyState = useCallback((next: TourState) => {
    stateRef.current = next;
    setState(next);
    writeChainRef.current = writeChainRef.current
      .catch(() => undefined)
      .then(async () => {
        await setSecretJson(SECURE_KEYS.tourState, stateRef.current);
      })
      .catch(() => undefined);
    return writeChainRef.current;
  }, []);

  const setActiveSafe = useCallback((next: boolean) => {
    activeRef.current = next;
    setActive(next);
  }, []);

  const updateSteps = useCallback((next: TourStep[]) => {
    stepsRef.current = next;
    setSteps(next);
  }, []);

  const updateIndex = useCallback((next: number) => {
    stepIndexRef.current = next;
    setStepIndex(next);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const raw = await getSecretJson<unknown>(SECURE_KEYS.tourState);
        if (cancelled) return;
        const normalized = normalizeTourState(raw);
        stateRef.current = normalized;
        setState(normalized);
      } catch {
        if (!cancelled) {
          const initial = initialTourState();
          stateRef.current = initial;
          setState(initial);
        }
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (authStatus === "signedIn") {
      wasSignedInRef.current = true;
      return;
    }
    if (authStatus !== "signedOut") return;
    if (wasSignedInRef.current && activeRef.current) {
      setActiveSafe(false);
      updateSteps([]);
      updateIndex(0);
      void applyState(initialTourState());
    }
    wasSignedInRef.current = false;
  }, [applyState, authStatus, setActiveSafe, updateIndex, updateSteps]);

  const buildStepsForData = useCallback(async () => {
    const [runs, reports, documents] = await Promise.all([
      getRuns().catch(() => []),
      getReports().catch(() => []),
      listDocuments().catch(() => []),
    ]);
    const latestClient = [...clients].sort(
      (a, b) => b.updatedAt - a.updatedAt,
    )[0];
    const latestProject = clients
      .flatMap((client) => client.projects)
      .sort(
        (a, b) =>
          b.updatedAt - a.updatedAt || b.createdAt - a.createdAt,
      )[0];
    const latestRun = runs[0];
    const latestReport = reports.find(
      (report) =>
        report.runId && runs.some((run) => run.id === report.runId),
    );
    const latestDocument = documents[0];
    const data: TourData = {
      latestClientId: latestClient?.id,
      latestProjectId: latestProject?.id,
      latestRunId: latestRun?.id,
      latestReportRunId: latestReport?.runId,
      latestDocumentId: latestDocument?.id,
    };
    return buildTourSteps(data);
  }, [clients, getReports, getRuns, listDocuments]);

  const startTour = useCallback(
    async (options?: { fromStart?: boolean }) => {
      if (startingRef.current) return;
      startingRef.current = true;
      try {
        const tourSteps = await buildStepsForData();
        if (tourSteps.length === 0) return;
        const fromStart = options?.fromStart ?? true;
        const savedStepId =
          stateRef.current.status === "in_progress"
            ? stateRef.current.stepId
            : null;
        const index = fromStart
          ? 0
          : resolveTourStepIndex(tourSteps, savedStepId);
        const step = tourSteps[index];
        if (!step) return;
        updateSteps(tourSteps);
        updateIndex(index);
        setActiveSafe(true);
        await applyState(beginTourState(step.id));
      } finally {
        startingRef.current = false;
      }
    },
    [applyState, buildStepsForData, setActiveSafe, updateIndex, updateSteps],
  );

  const resumeTour = useCallback(
    () => startTour({ fromStart: false }),
    [startTour],
  );

  const skipTour = useCallback(async () => {
    setActiveSafe(false);
    updateSteps([]);
    updateIndex(0);
    if (pathname !== "/") {
      router.replace("/");
    }
    await applyState(skipTourState());
  }, [applyState, pathname, router, setActiveSafe, updateIndex, updateSteps]);

  const completeTour = useCallback(async () => {
    setActiveSafe(false);
    updateSteps([]);
    updateIndex(0);
    await applyState(completeTourState());
  }, [applyState, setActiveSafe, updateIndex, updateSteps]);

  const goNext = useCallback(async () => {
    const currentSteps = stepsRef.current;
    if (currentSteps.length === 0) return;
    const result = nextTourStep(currentSteps, stepIndexRef.current);
    if (result.completed) {
      await completeTour();
      return;
    }
    const nextStep = currentSteps[result.index];
    if (!nextStep) return;
    updateIndex(result.index);
    await applyState(beginTourState(nextStep.id));
  }, [applyState, completeTour, updateIndex]);

  const goBack = useCallback(async () => {
    const currentSteps = stepsRef.current;
    if (currentSteps.length === 0) return;
    const currentIndex = stepIndexRef.current;
    if (currentIndex <= 0) return;
    const nextIndex = previousTourStep(currentIndex);
    const nextStep = currentSteps[nextIndex];
    if (!nextStep) return;
    updateIndex(nextIndex);
    await applyState(beginTourState(nextStep.id));
  }, [applyState, updateIndex]);

  const registerTarget = useCallback(
    (id: string, node: ViewInstance, scrollIntoView?: () => void) => {
      const previous = targetsRef.current.get(id);
      if (
        previous?.node === node &&
        previous.scrollIntoView === scrollIntoView
      ) {
        return;
      }
      targetsRef.current.set(id, { node, scrollIntoView });
      setTargetsVersion((version) => version + 1);
    },
    [],
  );

  const unregisterTarget = useCallback((id: string, node: ViewInstance) => {
    if (targetsRef.current.get(id)?.node !== node) return;
    targetsRef.current.delete(id);
    setTargetsVersion((version) => version + 1);
  }, []);

  const getTargetNode = useCallback(
    (id: string) => targetsRef.current.get(id)?.node ?? null,
    [],
  );

  const scrollTargetIntoView = useCallback((id: string) => {
    const target = targetsRef.current.get(id);
    if (!target?.scrollIntoView) return false;
    target.scrollIntoView();
    return true;
  }, []);

  const refreshTargets = useCallback(() => {
    setTargetsVersion((version) => version + 1);
  }, []);

  const overlayAllowed =
    authStatus === "signedIn" && lockReady && !locked;

  useEffect(() => {
    if (!ready || !overlayAllowed) return;
    if (autoResumeRef.current || activeRef.current) return;
    if (!snapshot?.completed) return;
    if (stateRef.current.status !== "in_progress") return;
    autoResumeRef.current = true;
    void resumeTour();
  }, [overlayAllowed, ready, resumeTour, snapshot?.completed]);

  const currentStep =
    active && steps[stepIndex] ? steps[stepIndex] : null;

  useEffect(() => {
    if (!ready || !active || !overlayAllowed || !currentStep) return;
    if (pathname === routePathname(currentStep.route)) return;
    router.navigate(currentStep.route as Href);
  }, [active, currentStep, overlayAllowed, pathname, ready, router]);

  const value = useMemo<TourContextValue>(
    () => ({
      ready,
      active,
      state,
      steps,
      stepIndex,
      currentStep,
      targetsVersion,
      startTour,
      resumeTour,
      skipTour,
      completeTour,
      goNext,
      goBack,
      registerTarget,
      unregisterTarget,
      getTargetNode,
      scrollTargetIntoView,
      refreshTargets,
    }),
    [
      active,
      completeTour,
      currentStep,
      getTargetNode,
      goBack,
      goNext,
      ready,
      refreshTargets,
      registerTarget,
      resumeTour,
      scrollTargetIntoView,
      skipTour,
      startTour,
      state,
      stepIndex,
      steps,
      targetsVersion,
      unregisterTarget,
    ],
  );

  return (
    <TourContext.Provider value={value}>
      {children}
      {overlayAllowed ? <TourOverlay /> : null}
    </TourContext.Provider>
  );
}
