import React from "react";
import { StyleSheet, Text, View } from "react-native";

import { colors, fonts } from "@/theme";

type Props = {
  size?: "sm" | "md" | "lg";
};

const SIZES = {
  sm: 11,
  md: 15,
  lg: 26,
} as const;

export function Wordmark({ size = "sm" }: Props) {
  return (
    <View style={styles.row} accessible accessibilityRole="text">
      <View style={[styles.mark, size === "lg" && styles.markLarge]} />
      <Text
        style={[
          styles.text,
          { fontSize: SIZES[size], letterSpacing: size === "lg" ? 2.4 : 1.6 },
        ]}
      >
        МАРКЕТОЛОГ
        <Text style={styles.accent}>.AI</Text>
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  mark: {
    width: 7,
    height: 7,
    backgroundColor: colors.accent,
  },
  markLarge: {
    width: 10,
    height: 10,
  },
  text: {
    fontFamily: fonts.mono,
    fontWeight: "700",
    color: colors.ink,
  },
  accent: {
    color: colors.accent,
  },
});
