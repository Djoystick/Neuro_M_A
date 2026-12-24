import React, { useEffect, useMemo, useState } from "react";
import { Feather } from "@expo/vector-icons";
import { usePathname } from "expo-router";
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/ui/Button";
import { routePathname, tourProgress } from "@/features/tour";
import { colors, fonts, radius, spacing } from "@/theme";

import { useOptionalTour } from "./tourContext";

type Rect = { x: number; y: number; width: number; height: number };
type MeasureStatus = "pending" | "found" | "missing";
type Measurement = {
  stepId: string | null;
  status: MeasureStatus;
  rect: Rect | null;
};

const EMPTY_MEASUREMENT: Measurement = {
  stepId: null,
  status: "pending",
  rect: null,
};

const CARD_MAX_WIDTH = 420;
const CARD_ESTIMATED_HEIGHT = 236;
const TARGET_MARGIN = 6;
const CARD_GAP = 14;
const TAB_BAR_HEIGHT = 56;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function computeCardTop(
  hole: Rect | null,
  screenHeight: number,
  safeTop: number,
  safeBottom: number,
  cardHeight: number,
): number {
  const maxTop = Math.max(safeTop, safeBottom - cardHeight);
  if (hole) {
    const below = hole.y + hole.height + CARD_GAP;
    if (below <= maxTop) return clamp(below, safeTop, maxTop);
    const above = hole.y - CARD_GAP - cardHeight;
    if (above >= safeTop) return clamp(above, safeTop, maxTop);
  }
  return clamp((screenHeight - cardHeight) / 2, safeTop, maxTop);
}

export function TourOverlay() {
  const tour = useOptionalTour();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();

  const [measurement, setMeasurement] = useState<Measurement>(EMPTY_MEASUREMENT);
  const [cardLayout, setCardLayout] = useState<{
    stepId: string | null;
    height: number;
  }>({ stepId: null, height: 0 });

  const step = tour?.currentStep ?? null;
  const stepId = step?.id ?? null;
  const targetId = step?.targetId ?? null;
  const active = Boolean(tour?.active && step);
  const onRoute = Boolean(
    active && step && pathname === routePathname(step.route),
  );
  const targetsVersion = tour?.targetsVersion ?? 0;
  const getTargetNode = tour?.getTargetNode;
  const scrollTargetIntoView = tour?.scrollTargetIntoView;

  useEffect(() => {
    if (!active || !onRoute || !stepId || !targetId) {
      setMeasurement(EMPTY_MEASUREMENT);
      return;
    }
    if (targetId === "tab-bar") {
      const barHeight = TAB_BAR_HEIGHT + insets.bottom;
      setMeasurement({
        stepId,
        status: "found",
        rect: {
          x: 0,
          y: Math.max(0, height - barHeight),
          width,
          height: barHeight,
        },
      });
      return;
    }
    let cancelled = false;
    let attempts = 0;
    let requestedScroll = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    setMeasurement((previous) =>
      previous.stepId === stepId
        ? previous
        : { stepId, status: "pending", rect: null },
    );

    const retry = () => {
      if (cancelled) return;
      attempts += 1;
      if (attempts <= 8) {
        timer = setTimeout(measure, 80);
      } else {
        setMeasurement({ stepId, status: "missing", rect: null });
      }
    };

    const measure = () => {
      if (cancelled) return;
      const node = getTargetNode?.(targetId);
      if (!node) {
        retry();
        return;
      }
      node.measureInWindow((x, y, w, h) => {
        if (cancelled) return;
        if (
          Number.isFinite(x) &&
          Number.isFinite(y) &&
          Number.isFinite(w) &&
          Number.isFinite(h) &&
          w > 0 &&
          h > 0
        ) {
          const visibleTop = insets.top + 4;
          const visibleBottom = height - insets.bottom - 4;
          const offscreen = y < visibleTop || y + h > visibleBottom;
          if (offscreen && !requestedScroll) {
            requestedScroll = true;
            if (scrollTargetIntoView?.(targetId)) {
              timer = setTimeout(measure, 160);
              return;
            }
          }
          setMeasurement({
            stepId,
            status: "found",
            rect: { x, y, width: w, height: h },
          });
        } else {
          retry();
        }
      });
    };

    measure();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [
    active,
    getTargetNode,
    height,
    insets.bottom,
    insets.top,
    onRoute,
    pathname,
    scrollTargetIntoView,
    stepId,
    targetId,
    targetsVersion,
    width,
  ]);

  const currentMeasurement =
    measurement.stepId === stepId ? measurement : null;
  const measureStatus: MeasureStatus =
    currentMeasurement?.status ?? "pending";
  const rawRect = currentMeasurement?.rect ?? null;

  const hole = useMemo<Rect | null>(() => {
    if (!rawRect) return null;
    const x = Math.max(0, rawRect.x - TARGET_MARGIN);
    const y = Math.max(0, rawRect.y - TARGET_MARGIN);
    const right = Math.min(width, rawRect.x + rawRect.width + TARGET_MARGIN);
    const bottom = Math.min(
      height,
      rawRect.y + rawRect.height + TARGET_MARGIN,
    );
    if (right - x < 4 || bottom - y < 4) return null;
    return { x, y, width: right - x, height: bottom - y };
  }, [height, rawRect, width]);

  if (!tour || !active || !step || !onRoute) return null;

  const progress = tourProgress(tour.steps, tour.stepIndex);
  const isLast = tour.stepIndex >= tour.steps.length - 1;
  const measuredCardHeight =
    cardLayout.stepId === stepId ? cardLayout.height : 0;
  const effectiveCardHeight =
    measuredCardHeight > 0 ? measuredCardHeight : CARD_ESTIMATED_HEIGHT;
  const cardWidth = Math.min(
    Math.max(width - spacing.lg * 2, 200),
    CARD_MAX_WIDTH,
  );
  const cardLeft = Math.max(spacing.md, (width - cardWidth) / 2);
  const safeTop = insets.top + spacing.sm;
  const safeBottom = height - insets.bottom - spacing.sm;
  const cardTop = computeCardTop(
    hole,
    height,
    safeTop,
    safeBottom,
    effectiveCardHeight,
  );

  const onCardLayout = (event: LayoutChangeEvent) => {
    const nextHeight = event.nativeEvent.layout.height;
    setCardLayout((previous) =>
      previous.stepId === stepId &&
      Math.abs(previous.height - nextHeight) < 0.5
        ? previous
        : { stepId, height: nextHeight },
    );
  };

  const handleCloseRequest = () => {
    if (tour.stepIndex > 0) {
      void tour.goBack();
    } else {
      void tour.skipTour();
    }
  };

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      hardwareAccelerated
      onRequestClose={handleCloseRequest}
    >
      <View style={styles.root} testID="tour-overlay">
        {hole ? (
          <>
            <View
              pointerEvents="none"
              style={[
                styles.dim,
                { left: 0, top: 0, width, height: hole.y },
              ]}
            />
            <View
              pointerEvents="none"
              style={[
                styles.dim,
                {
                  left: 0,
                  top: hole.y + hole.height,
                  width,
                  height: Math.max(0, height - hole.y - hole.height),
                },
              ]}
            />
            <View
              pointerEvents="none"
              style={[
                styles.dim,
                {
                  left: 0,
                  top: hole.y,
                  width: hole.x,
                  height: hole.height,
                },
              ]}
            />
            <View
              pointerEvents="none"
              style={[
                styles.dim,
                {
                  left: hole.x + hole.width,
                  top: hole.y,
                  width: Math.max(0, width - hole.x - hole.width),
                  height: hole.height,
                },
              ]}
            />
            <View
              pointerEvents="none"
              style={[
                styles.highlight,
                {
                  left: hole.x,
                  top: hole.y,
                  width: hole.width,
                  height: hole.height,
                },
              ]}
            />
          </>
        ) : (
          <View
            pointerEvents="none"
            style={[
              styles.dim,
              { left: 0, top: 0, width, height },
            ]}
          />
        )}

        {measureStatus !== "pending" ? (
          <View
            testID="tour-card"
            onLayout={onCardLayout}
            style={[
              styles.card,
              {
                left: cardLeft,
                top: cardTop,
                width: cardWidth,
                opacity: measuredCardHeight > 0 ? 1 : 0,
              },
            ]}
          >
            <View style={styles.cardHeader}>
              <Text style={styles.kicker} numberOfLines={1}>
                {step.kicker.toUpperCase()} · {progress.label.toUpperCase()}
              </Text>
              <Pressable
                onPress={() => void tour.skipTour()}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Пропустить обучение"
                testID="tour-skip"
                style={styles.skipButton}
              >
                <Feather name="x" size={13} color={colors.muted} />
                <Text style={styles.skipText}>Пропустить</Text>
              </Pressable>
            </View>

            <Text style={styles.title}>{step.title}</Text>
            <Text style={styles.body}>{step.body}</Text>

            <View style={styles.actions}>
              {tour.stepIndex > 0 ? (
                <Button
                  title="Назад"
                  variant="secondary"
                  small
                  onPress={() => void tour.goBack()}
                  style={styles.actionButton}
                  testID="tour-back"
                />
              ) : (
                <View style={styles.actionSpacer} />
              )}
              <Button
                title={isLast ? "Готово" : "Далее"}
                small
                onPress={() => void tour.goNext()}
                style={styles.actionButton}
                testID="tour-next"
              />
            </View>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    backgroundColor: "transparent",
  },
  dim: {
    position: "absolute",
    backgroundColor: "rgba(3, 6, 7, 0.9)",
  },
  highlight: {
    position: "absolute",
    borderWidth: 2,
    borderColor: colors.accent,
    borderRadius: radius.md,
    backgroundColor: "rgba(255, 90, 31, 0.05)",
  },
  card: {
    position: "absolute",
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.accent,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.sm,
    shadowColor: "#000000",
    shadowOpacity: 0.45,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 18,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  kicker: {
    flex: 1,
    fontFamily: fonts.mono,
    fontSize: 9,
    letterSpacing: 0.9,
    color: colors.accent,
  },
  skipButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingVertical: 2,
    paddingLeft: spacing.sm,
  },
  skipText: {
    fontFamily: fonts.sans,
    fontSize: 12,
    color: colors.muted,
  },
  title: {
    fontFamily: fonts.sans,
    fontSize: 18,
    lineHeight: 24,
    fontWeight: "700",
    color: colors.ink,
  },
  body: {
    fontFamily: fonts.sans,
    fontSize: 13,
    lineHeight: 19,
    color: colors.inkDim,
  },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  actionButton: {
    flex: 1,
  },
  actionSpacer: {
    flex: 1,
  },
});
