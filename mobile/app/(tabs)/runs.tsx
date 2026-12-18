import React from "react";
import { StyleSheet, View } from "react-native";

import { EmptyState } from "@/components/ui/EmptyState";
import { Screen } from "@/components/ui/Screen";
import { Heading, Kicker, Lead } from "@/components/ui/Surface";
import { spacing } from "@/theme";

export default function RunsScreen() {
  return (
    <Screen>
      <View style={styles.header}>
        <Kicker>Прогоны</Kicker>
        <Heading>Задачи и отчёты</Heading>
        <Lead>
          Здесь будут запускаться мини-агенты: контент-план, аудит, стратегия
          — и собираться готовые отчёты.
        </Lead>
      </View>
      <EmptyState
        icon="play-circle"
        title="Прогонов пока нет"
        description="Запуск задач появится после подключения клиентов и досье."
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
});
