import React, { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";

import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Screen } from "@/components/ui/Screen";
import {
  Badge,
  Divider,
  Heading,
  Kicker,
  Lead,
  Notice,
  Panel,
} from "@/components/ui/Surface";
import { useLocalData } from "@/db/LocalDataProvider";
import { colors, fonts, spacing } from "@/theme";

export default function ClientsScreen() {
  const router = useRouter();
  const { clients, createDemoClient } = useLocalData();
  const [demoBusy, setDemoBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const openDemo = async () => {
    if (demoBusy) return;
    setDemoBusy(true);
    setError(null);
    try {
      const demo = await createDemoClient();
      router.push(`/client/${demo.id}`);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Не удалось открыть демо-клиента",
      );
    } finally {
      setDemoBusy(false);
    }
  };

  return (
    <Screen>
      <View style={styles.header}>
        <Kicker>Клиенты</Kicker>
        <Heading>Клиентская база</Heading>
        <Lead>
          Клиенты и проекты на этом устройстве. Нажмите на клиента, чтобы
          открыть карточку, или на проект, чтобы перейти в него.
        </Lead>
      </View>

      {error ? (
        <View style={styles.notice}>
          <Notice tone="danger">{error}</Notice>
        </View>
      ) : null}

      {clients.length === 0 ? (
        <EmptyState
          icon="users"
          title="Клиентов пока нет"
          description="Создайте первого клиента или посмотрите, как устроено дерево, на демо-клиенте."
          action={
            <View style={styles.emptyActions}>
              <Button
                title="Создать клиента"
                onPress={() => router.push("/client/new")}
                testID="clients-new"
                tourId="clients-new"
              />
              <Button
                title="Посмотреть на демо-клиенте"
                variant="secondary"
                onPress={() => void openDemo()}
                loading={demoBusy}
                disabled={demoBusy}
              />
            </View>
          }
        />
      ) : (
        <>
          <Button
            title="Новый клиент"
            small
            onPress={() => router.push("/client/new")}
            style={styles.newButton}
            testID="clients-new"
            tourId="clients-new"
          />

          <View style={styles.list}>
            {clients.map((client) => {
              const meta = [client.industry, client.city]
                .filter(Boolean)
                .join(" · ");
              return (
                <Panel key={client.id} padded={false} style={styles.card}>
                  <Pressable
                    style={styles.clientHead}
                    onPress={() => router.push(`/client/${client.id}`)}
                    accessibilityRole="button"
                    accessibilityLabel={`Открыть клиента ${client.name}`}
                  >
                    <View style={styles.clientInfo}>
                      <View style={styles.clientTitleRow}>
                        <Text style={styles.clientName} numberOfLines={1}>
                          {client.name}
                        </Text>
                        {client.isDemo ? (
                          <Badge label="Демо" tone="muted" />
                        ) : null}
                      </View>
                      <Text style={styles.muted} numberOfLines={1}>
                        {meta || "Без сферы и города"}
                      </Text>
                    </View>
                    <Feather
                      name="chevron-right"
                      size={17}
                      color={colors.muted}
                    />
                  </Pressable>

                  {client.projects.length > 0 ? (
                    <View style={styles.projects}>
                      <Divider />
                      {client.projects.map((project) => (
                        <Pressable
                          key={project.id}
                          style={styles.projectRow}
                          onPress={() => router.push(`/project/${project.id}`)}
                          accessibilityRole="button"
                          accessibilityLabel={`Открыть проект ${project.name}`}
                        >
                          <View style={styles.branch} />
                          <Feather
                            name="folder"
                            size={13}
                            color={colors.muted}
                          />
                          <Text style={styles.projectName} numberOfLines={1}>
                            {project.name}
                          </Text>
                          <Feather
                            name="chevron-right"
                            size={14}
                            color={colors.muted}
                          />
                        </Pressable>
                      ))}
                    </View>
                  ) : (
                    <View style={styles.projectsEmpty}>
                      <Divider />
                      <Text style={styles.noProjects}>
                        Проектов пока нет
                      </Text>
                    </View>
                  )}
                </Panel>
              );
            })}
          </View>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  notice: {
    marginBottom: spacing.sm,
  },
  emptyActions: {
    gap: spacing.sm,
  },
  newButton: {
    alignSelf: "flex-start",
    marginBottom: spacing.md,
  },
  list: {
    gap: spacing.sm,
  },
  card: {
    overflow: "hidden",
  },
  clientHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    padding: spacing.lg,
  },
  clientInfo: {
    flex: 1,
    gap: 2,
  },
  clientTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  clientName: {
    flexShrink: 1,
    fontFamily: fonts.sans,
    fontSize: 16,
    fontWeight: "700",
    color: colors.ink,
  },
  muted: {
    fontFamily: fonts.sans,
    fontSize: 12,
    lineHeight: 17,
    color: colors.muted,
  },
  projects: {
    paddingBottom: spacing.xs,
  },
  projectRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    paddingRight: spacing.lg,
    paddingLeft: spacing.lg,
  },
  branch: {
    position: "absolute",
    left: spacing.lg + 6,
    top: 0,
    bottom: 0,
    width: 1,
    backgroundColor: colors.line,
  },
  projectName: {
    flex: 1,
    fontFamily: fonts.sans,
    fontSize: 13,
    fontWeight: "600",
    color: colors.inkDim,
  },
  projectsEmpty: {
    paddingBottom: spacing.sm,
  },
  noProjects: {
    fontFamily: fonts.sans,
    fontSize: 12,
    color: colors.muted,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
  },
});
