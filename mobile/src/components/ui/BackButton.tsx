import React from "react";
import { Pressable, StyleSheet, Text } from "react-native";
import { Feather } from "@expo/vector-icons";

import { colors, fonts, spacing } from "@/theme";

type Props = {
  label: string;
  onPress: () => void;
};

export function BackButton({ label, onPress }: Props) {
  return (
    <Pressable
      onPress={onPress}
      style={styles.wrap}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Feather name="arrow-left" size={16} color={colors.muted} />
      <Text style={styles.text}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    alignSelf: "flex-start",
    marginBottom: spacing.sm,
  },
  text: {
    fontFamily: fonts.mono,
    fontSize: 9,
    letterSpacing: 1.1,
    textTransform: "uppercase",
    color: colors.muted,
  },
});
