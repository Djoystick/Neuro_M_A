import React from "react";
import { StyleSheet, Text, View } from "react-native";

import { colors, fonts, layout, spacing } from "@/theme";

type Props = {
  current: number;
  total: number;
  label: string;
};

export function OnboardingProgress({ current, total, label }: Props) {
  const bars = Array.from({ length: total }, (_, index) => index + 1);
  return (
    <View style={styles.wrap} accessibilityLabel={label}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.track}>
        {bars.map((step) => (
          <View
            key={step}
            style={[styles.bar, step <= current ? styles.barActive : null]}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: spacing.sm,
  },
  label: {
    fontFamily: fonts.mono,
    fontSize: 10,
    letterSpacing: 1.4,
    textTransform: "uppercase",
    color: colors.muted,
  },
  track: {
    flexDirection: "row",
    gap: spacing.xs,
  },
  bar: {
    flex: 1,
    height: 2,
    backgroundColor: colors.line,
  },
  barActive: {
    backgroundColor: colors.accent,
  },
  hairline: {
    height: layout.hairline,
  },
});
