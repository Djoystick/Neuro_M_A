import React from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";

import { colors, fonts, spacing } from "@/theme";

import { Wordmark } from "./Wordmark";

export function LoadingScreen({ label = "Загрузка" }: { label?: string }) {
  return (
    <View style={styles.wrap} accessibilityLabel={label}>
      <Wordmark size="md" />
      <ActivityIndicator color={colors.accent} size="small" />
      <Text style={styles.label}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    backgroundColor: colors.bg,
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.lg,
  },
  label: {
    fontFamily: fonts.mono,
    fontSize: 10,
    letterSpacing: 1.4,
    textTransform: "uppercase",
    color: colors.muted,
  },
});
