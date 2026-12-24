import { createContext, useContext } from "react";
import type { ViewInstance } from "react-native";

import type { TourState, TourStep } from "@/features/tour";

export type TourContextValue = {
  ready: boolean;
  active: boolean;
  state: TourState;
  steps: TourStep[];
  stepIndex: number;
  currentStep: TourStep | null;
  targetsVersion: number;
  startTour: (options?: { fromStart?: boolean }) => Promise<void>;
  resumeTour: () => Promise<void>;
  skipTour: () => Promise<void>;
  completeTour: () => Promise<void>;
  goNext: () => Promise<void>;
  goBack: () => Promise<void>;
  registerTarget: (
    id: string,
    node: ViewInstance,
    scrollIntoView?: () => void,
  ) => void;
  unregisterTarget: (id: string, node: ViewInstance) => void;
  getTargetNode: (id: string) => ViewInstance | null;
  scrollTargetIntoView: (id: string) => boolean;
  refreshTargets: () => void;
};

export const TourContext = createContext<TourContextValue | null>(null);

export function useOptionalTour(): TourContextValue | null {
  return useContext(TourContext);
}

export function useTour(): TourContextValue {
  const context = useContext(TourContext);
  if (!context) {
    throw new Error("useTour must be used inside TourProvider");
  }
  return context;
}
