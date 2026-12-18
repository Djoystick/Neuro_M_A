import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";

import { BackButton } from "@/components/ui/BackButton";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Screen } from "@/components/ui/Screen";
import { Heading, Kicker, Lead, Panel } from "@/components/ui/Surface";
import { useLocalData } from "@/db/LocalDataProvider";
import { colors, fonts, spacing } from "@/theme";

export default function ProjectDetailScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id: string }>();
  const projectId = Array.isArray(params.id) ? params.id[0] : params.id;
  const { clients } = useLocalData();

  const client = clients.find((item) =>
    item.projects.some((project) => project.id === projectId),
  );
  const project = client?.projects.find((item) => item.id === projectId);

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else if (client) router.replace(`/client/${client.id}`);
    else router.replace("/clients");
  };

  if (!client || !project) {
    return (
      <Screen>
        <BackButton label="Клиенты" onPress={goBack} />
        <EmptyState
          icon="alert-circle"
          title="Проект не найден"
          description="Возможно, он был удалён."
          action={
            <Button
              title="К списку клиентов"
              onPress={() => router.replace("/clients")}
            />
          }
        />
      </Screen>
    );
  }

  return (
    <Screen>
      <BackButton label={client.name} onPress={goBack} />

      <View style={styles.header}>
        <Kicker>{client.name}</Kicker>
        <Heading>{project.name}</Heading>
        <Lead>Проект создан. Данные проекта хранятся на этом устройстве.</Lead>
      </View>

      <Panel style={styles.panel}>
        <Kicker>Следующие шаги</Kicker>
        <Text style={styles.body}>
          Досье, импорт документов, запуск сотрудников и отчёты появятся в
          следующих обновлениях приложения.
        </Text>
      </Panel>

      <View style={styles.actions}>
        <Button
          title="К клиенту"
          variant="secondary"
          onPress={() => router.replace(`/client/${client.id}`)}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  panel: {
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  body: {
    fontFamily: fonts.sans,
    fontSize: 13,
    lineHeight: 19,
    color: colors.inkDim,
  },
  actions: {
    gap: spacing.sm,
  },
});
