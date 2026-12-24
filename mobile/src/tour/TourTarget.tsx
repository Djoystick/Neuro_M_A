import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  type ReactNode,
} from "react";
import {
  View,
  type StyleProp,
  type ViewInstance,
  type ViewStyle,
} from "react-native";

import { useOptionalTour } from "./tourContext";

export type TourScrollController = {
  scrollIntoView: (node: ViewInstance) => void;
};

export const TourScrollContext = createContext<TourScrollController | null>(
  null,
);

export function useTourTarget(id?: string) {
  const tour = useOptionalTour();
  const scrollController = useContext(TourScrollContext);
  const ref = useRef<ViewInstance>(null);
  const registerTarget = tour?.registerTarget;
  const unregisterTarget = tour?.unregisterTarget;
  const refreshTargets = tour?.refreshTargets;

  useEffect(() => {
    if (!id || !registerTarget || !unregisterTarget) return;
    const node = ref.current;
    if (!node) return;
    registerTarget(
      id,
      node,
      scrollController
        ? () => scrollController.scrollIntoView(node)
        : undefined,
    );
    return () => unregisterTarget(id, node);
  }, [id, registerTarget, scrollController, unregisterTarget]);

  const onLayout = useCallback(() => {
    if (id) refreshTargets?.();
  }, [id, refreshTargets]);

  return { ref, onLayout };
}

export function TourTarget({
  id,
  children,
  style,
}: {
  id: string;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const { ref, onLayout } = useTourTarget(id);
  return (
    <View
      ref={ref}
      onLayout={onLayout}
      collapsable={false}
      style={style}
    >
      {children}
    </View>
  );
}
