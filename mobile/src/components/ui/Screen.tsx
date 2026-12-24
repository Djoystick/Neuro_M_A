import React, { useCallback, useMemo, useRef } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
  type StyleProp,
  type ViewInstance,
  type ViewStyle,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

import { colors, layout, spacing } from "@/theme";
import { TourScrollContext } from "@/tour/TourTarget";

type Props = {
  children: React.ReactNode;
  footer?: React.ReactNode;
  scroll?: boolean;
  scrollRef?: React.RefObject<ScrollViewInstance | null>;
  contentStyle?: StyleProp<ViewStyle>;
  testID?: string;
};

export function Screen({ children, footer, scroll = true, scrollRef, contentStyle, testID }: Props) {
  const insets = useSafeAreaInsets();
  const localScrollRef = useRef<ScrollViewInstance>(null);
  const activeScrollRef = scrollRef ?? localScrollRef;
  const scrollOffsetRef = useRef(0);

  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      scrollOffsetRef.current = event.nativeEvent.contentOffset.y;
    },
    [],
  );

  const handleScrollIntoView = useCallback(
    (node: ViewInstance) => {
      const scroll = (scrollRef ?? localScrollRef).current;
      if (!scroll) return;
      node.measureInWindow((targetX, targetY, targetWidth, targetHeight) => {
        if (targetWidth <= 0 || targetHeight <= 0) return;
        scroll.measureInWindow((scrollX, scrollY, scrollWidth, scrollHeight) => {
          if (scrollWidth <= 0 || scrollHeight <= 0) return;
          const margin = 24;
          let delta = 0;
          if (targetHeight > scrollHeight - margin * 2) {
            delta =
              targetY + targetHeight / 2 - (scrollY + scrollHeight / 2);
          } else if (targetY < scrollY + margin) {
            delta = targetY - (scrollY + margin);
          } else if (
            targetY + targetHeight >
            scrollY + scrollHeight - margin
          ) {
            delta =
              targetY + targetHeight - (scrollY + scrollHeight - margin);
          }
          if (Math.abs(delta) < 2) return;
          const nextOffset = Math.max(0, scrollOffsetRef.current + delta);
          scrollOffsetRef.current = nextOffset;
          scroll.scrollTo({ y: nextOffset, animated: false });
        });
      });
    },
    [scrollRef],
  );

  const scrollContextValue = useMemo(
    () => ({ scrollIntoView: handleScrollIntoView }),
    [handleScrollIntoView],
  );

  const content = scroll ? (
    <ScrollView
      ref={activeScrollRef}
      onScroll={handleScroll}
      scrollEventThrottle={16}
      contentContainerStyle={[styles.content, contentStyle]}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      showsVerticalScrollIndicator={false}
      testID={testID}
    >
      <TourScrollContext.Provider value={scrollContextValue}>
        {children}
      </TourScrollContext.Provider>
    </ScrollView>
  ) : (
    <View style={[styles.content, styles.fill, contentStyle]} testID={testID}>
      {children}
    </View>
  );

  return (
    <SafeAreaView style={styles.safe} edges={["top", "left", "right"]}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        {content}
        {footer ? (
          <View
            style={[
              styles.footer,
              { paddingBottom: Math.max(insets.bottom, spacing.md) },
            ]}
          >
            {footer}
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  flex: {
    flex: 1,
  },
  fill: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.lg,
    width: "100%",
    maxWidth: layout.maxContentWidth,
    alignSelf: "center",
  },
  footer: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    borderTopWidth: layout.hairline,
    borderTopColor: colors.line,
    backgroundColor: colors.bg,
    width: "100%",
    maxWidth: layout.maxContentWidth,
    alignSelf: "center",
  },
});
