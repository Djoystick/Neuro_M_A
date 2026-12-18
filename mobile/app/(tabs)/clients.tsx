import React from "react";
import { StyleSheet, View } from "react-native";

import { EmptyState } from "@/components/ui/EmptyState";
import { Screen } from "@/components/ui/Screen";
import { Heading, Kicker, Lead } from "@/components/ui/Surface";
import { spacing } from "@/theme";

export default function ClientsScreen() {
  return (
    <Screen>
      <View style={styles.header}>
        <Kicker>Клиенты</Kicker>
        <Heading>Клиентская база</Heading>
        <Lead>
          Дерево клиентов и проектов с карточками и досье. Данные хранятся
          только на этом устройстве.
        </Lead>
      </View>
      <EmptyState
        icon="users"
        title="Клиентов пока нет"
        description="Добавление клиентов и импорт документов появятся на следующем этапе."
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
