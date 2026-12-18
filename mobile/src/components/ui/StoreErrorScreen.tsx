import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { colors, fonts, spacing } from "@/theme";

import { Button } from "./Button";
import { Heading, Kicker, Lead } from "./Surface";
import { Wordmark } from "./Wordmark";

type Props = {
  message: string;
  onRetry: () => void;
};

export function StoreErrorScreen({ message, onRetry }: Props) {
  return (
    <SafeAreaView style={styles.safe} edges={["top", "left", "right", "bottom"]}>
      <View style={styles.wrap}>
        <Wordmark size="md" />
        <Kicker>Локальные данные</Kicker>
        <Heading>Не удалось открыть базу</Heading>
        <Lead>{message}</Lead>
        <Button title="Повторить" onPress={onRetry} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  wrap: {
    flex: 1,
    paddingHorizontal: spacing.xl,
    justifyContent: "center",
    gap: spacing.lg,
    maxWidth: 480,
    width: "100%",
    alignSelf: "center",
  },
  code: {
    fontFamily: fonts.mono,
    fontSize: 12,
    color: colors.muted,
  },
});
