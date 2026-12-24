import React from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  type StyleProp,
  type ViewStyle,
} from "react-native";

import { colors, fonts, radius, spacing } from "@/theme";
import { useTourTarget } from "@/tour/TourTarget";

type Variant = "primary" | "secondary" | "ghost" | "danger";

type Props = {
  title: string;
  onPress: () => void;
  variant?: Variant;
  loading?: boolean;
  disabled?: boolean;
  small?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  tourId?: string;
};

export function Button({
  title,
  onPress,
  variant = "primary",
  loading = false,
  disabled = false,
  small = false,
  style,
  testID,
  tourId,
}: Props) {
  const target = useTourTarget(tourId);
  const inactive = disabled || loading;
  const textColor =
    variant === "primary"
      ? colors.accentInk
      : variant === "danger"
        ? colors.danger
        : variant === "ghost"
          ? colors.muted
          : colors.ink;
  const spinnerColor = variant === "primary" ? colors.accentInk : textColor;

  return (
    <Pressable
      ref={target.ref}
      onLayout={target.onLayout}
      onPress={onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: inactive, busy: loading }}
      testID={testID}
      style={({ pressed }) => [
        styles.base,
        small && styles.small,
        variant === "primary" && styles.primary,
        variant === "secondary" && styles.secondary,
        variant === "ghost" && styles.ghost,
        variant === "danger" && styles.danger,
        pressed && !inactive && styles.pressed,
        inactive && styles.disabled,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={spinnerColor} size="small" />
      ) : (
        <Text style={[styles.label, small && styles.labelSmall, { color: textColor }]}>
          {title}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.lg,
    paddingVertical: 10,
  },
  small: {
    minHeight: 32,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
  },
  primary: {
    backgroundColor: colors.white,
    borderColor: colors.white,
  },
  secondary: {
    backgroundColor: "transparent",
    borderColor: colors.lineStrong,
  },
  ghost: {
    backgroundColor: "transparent",
    borderColor: "transparent",
  },
  danger: {
    backgroundColor: "transparent",
    borderColor: "rgba(255, 107, 94, 0.35)",
  },
  pressed: {
    opacity: 0.72,
  },
  disabled: {
    opacity: 0.4,
  },
  label: {
    fontFamily: fonts.mono,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.9,
    textTransform: "uppercase",
  },
  labelSmall: {
    fontSize: 10,
  },
});
