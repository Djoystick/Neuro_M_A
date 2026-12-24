import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";

import { useAuth } from "@/auth/AuthProvider";
import { Button } from "@/components/ui/Button";
import { LoadingScreen } from "@/components/ui/LoadingScreen";
import { Screen } from "@/components/ui/Screen";
import {
  Heading,
  Kicker,
  Lead,
  Notice,
  Panel,
} from "@/components/ui/Surface";
import { useLocalData } from "@/db/LocalDataProvider";
import {
  appApi,
  errorMessage,
  isAccessDeniedError,
  isUnauthorizedError,
  type StudioEmployee,
  type StudioResponse,
} from "@/lib/api";
import { colors, fonts, spacing } from "@/theme";
import { TourTarget } from "@/tour/TourTarget";

const EMPLOYEE_ICONS: Record<string, React.ComponentProps<typeof Feather>["name"]> = {
  analyze: "search",
  cluster: "layers",
  brief: "edit-3",
  smm: "share-2",
  copywriter: "file-text",
  compare: "repeat",
};

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default function StudioScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ clientId?: string | string[]; projectId?: string | string[] }>();
  const { token, handleUnauthorized } = useAuth();
  const { clients, loading: localLoading } = useLocalData();
  const [catalog, setCatalog] = useState<StudioResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [accessBlocked, setAccessBlocked] = useState(false);

  const paramClientId = firstParam(params.clientId);
  const paramProjectId = firstParam(params.projectId);
  const selectedClient = useMemo(() => {
    const chosen = clients.find((client) => client.id === paramClientId);
    if (chosen) return chosen;
    return clients.reduce<(typeof clients)[number] | undefined>((best, client) => {
      if (!best) return client;
      return client.updatedAt > best.updatedAt ? client : best;
    }, undefined);
  }, [clients, paramClientId]);

  const loadCatalog = useCallback(async () => {
    if (!token) {
      setLoading(false);
      setError("Нужно войти в аккаунт");
      return;
    }
    setLoading(true);
    setError(null);
    setAccessBlocked(false);
    try {
      setCatalog(await appApi.studio(token));
    } catch (cause) {
      if (isUnauthorizedError(cause)) {
        await handleUnauthorized();
        return;
      }
      if (isAccessDeniedError(cause)) setAccessBlocked(true);
      setError(errorMessage(cause));
    } finally {
      setLoading(false);
    }
  }, [handleUnauthorized, token]);

  useFocusEffect(
    useCallback(() => {
      void loadCatalog();
    }, [loadCatalog]),
  );

  const launch = (kind: string, presetId?: string) => {
    router.push({
      pathname: "/run/new",
      params: {
        kind,
        ...(selectedClient ? { clientId: selectedClient.id } : {}),
        ...(paramProjectId ? { projectId: paramProjectId } : {}),
        ...(presetId ? { preset: presetId } : {}),
      },
    });
  };

  if (loading && !catalog && !localLoading) {
    return <LoadingScreen label="Открываем студию" />;
  }

  const iconFor = (id: string) => EMPLOYEE_ICONS[id] ?? "user";

  return (
    <Screen>
      <View style={styles.header}>
        <Kicker>Студия</Kicker>
        <Heading>Сотрудники</Heading>
        <Lead>
          Выберите сотрудника и сформулируйте задачу. Досье клиента подставится
          в работу автоматически.
        </Lead>
      </View>

      {selectedClient ? (
        <View style={styles.context}>
          <Feather name="briefcase" size={13} color={colors.muted} />
          <Text style={styles.contextLabel} numberOfLines={1}>
            Клиент: {selectedClient.name}
          </Text>
        </View>
      ) : null}

      {error ? (
        <View style={styles.notice}>
          <Notice tone="danger">{error}</Notice>
          {accessBlocked ? (
            <Button
              title="Открыть доступ"
              small
              onPress={() => router.push("/access")}
              testID="studio-open-access"
            />
          ) : null}
          <Button
            title="Повторить"
            variant="secondary"
            small
            onPress={() => void loadCatalog()}
          />
        </View>
      ) : null}

      {catalog ? (
        <>
          <TourTarget id="studio-employees">
            <View style={styles.cards}>
              {catalog.employees.map((employee) => (
                <EmployeeCard
                  key={employee.id}
                  employee={employee}
                  icon={iconFor(employee.id)}
                  onPress={() => launch(employee.id)}
                />
              ))}
            </View>
          </TourTarget>

          <TourTarget id="studio-manager">
            <View style={styles.managerWrap}>
            <View style={styles.sectionHead}>
              <Kicker>Команда</Kicker>
              <Text style={styles.count}>{catalog.presets.length} сценариев</Text>
            </View>
            <Panel style={styles.managerCard}>
              <View style={styles.employeeRow}>
                <View style={styles.employeeIcon}>
                  <Feather name="compass" size={17} color={colors.accent} />
                </View>
                <View style={styles.employeeBody}>
                  <Text style={styles.employeeTitle}>{catalog.manager.title}</Text>
                  <Text style={styles.employeeDoes}>{catalog.manager.does}</Text>
                </View>
                <Feather name="chevron-right" size={17} color={colors.muted} />
              </View>
              <Pressable
                onPress={() => launch("goal")}
                accessibilityRole="button"
                accessibilityLabel="Поставить цель Тимлиду"
                style={styles.managerAction}
              >
                <Text style={styles.managerActionText}>Цель для команды</Text>
                <Feather name="arrow-right" size={14} color={colors.accent} />
              </Pressable>
            </Panel>

            <Text style={styles.presetsLabel}>Готовые сценарии</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.presets}
            >
              {catalog.presets.map((preset) => (
                <Pressable
                  key={preset.id}
                  onPress={() => launch("goal", preset.id)}
                  style={styles.presetChip}
                  accessibilityRole="button"
                  accessibilityLabel={`Сценарий ${preset.title}`}
                >
                  <Text style={styles.presetTitle} numberOfLines={1}>
                    {preset.title}
                  </Text>
                  <Text style={styles.presetHint} numberOfLines={2}>
                    {preset.hint}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
            </View>
          </TourTarget>
        </>
      ) : null}
    </Screen>
  );
}

function EmployeeCard({
  employee,
  icon,
  onPress,
}: {
  employee: StudioEmployee;
  icon: React.ComponentProps<typeof Feather>["name"];
  onPress: () => void;
}) {
  const minutes = Math.max(1, Math.round(employee.estimate.seconds / 60));
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Запустить ${employee.title}`}
    >
      <Panel style={styles.employeeCard}>
        <View style={styles.employeeRow}>
          <View style={styles.employeeIcon}>
            <Feather name={icon} size={17} color={colors.accent} />
          </View>
          <View style={styles.employeeBody}>
            <View style={styles.titleRow}>
              <Text style={styles.employeeTitle}>{employee.title}</Text>
              <Text style={styles.estimate}>~{minutes} мин</Text>
            </View>
            <Text style={styles.employeeDoes}>{employee.does}</Text>
          </View>
          <Feather name="chevron-right" size={17} color={colors.muted} />
        </View>
      </Panel>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: {
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  context: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    marginBottom: spacing.sm,
  },
  contextLabel: {
    flex: 1,
    fontFamily: fonts.mono,
    fontSize: 10,
    letterSpacing: 0.6,
    color: colors.muted,
    textTransform: "uppercase",
  },
  notice: {
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  cards: {
    gap: spacing.sm,
  },
  employeeCard: {
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
  },
  employeeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  employeeIcon: {
    width: 34,
    height: 34,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.bg,
    alignItems: "center",
    justifyContent: "center",
  },
  employeeBody: {
    flex: 1,
    gap: 3,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  employeeTitle: {
    flexShrink: 1,
    fontFamily: fonts.sans,
    fontSize: 15,
    fontWeight: "700",
    color: colors.ink,
  },
  estimate: {
    fontFamily: fonts.mono,
    fontSize: 9,
    letterSpacing: 0.4,
    color: colors.muted,
  },
  employeeDoes: {
    fontFamily: fonts.sans,
    fontSize: 12,
    lineHeight: 17,
    color: colors.muted,
  },
  managerWrap: {
    marginTop: spacing.lg,
    gap: spacing.sm,
  },
  sectionHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  count: {
    fontFamily: fonts.mono,
    fontSize: 9,
    letterSpacing: 0.5,
    color: colors.muted,
    textTransform: "uppercase",
  },
  managerCard: {
    padding: 0,
    overflow: "hidden",
  },
  managerAction: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderTopWidth: 1,
    borderTopColor: colors.line,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  managerActionText: {
    fontFamily: fonts.mono,
    fontSize: 10,
    letterSpacing: 0.8,
    textTransform: "uppercase",
    color: colors.accent,
  },
  presetsLabel: {
    marginTop: spacing.xs,
    fontFamily: fonts.mono,
    fontSize: 9,
    letterSpacing: 1,
    textTransform: "uppercase",
    color: colors.muted,
  },
  presets: {
    gap: spacing.sm,
    paddingBottom: spacing.xs,
  },
  presetChip: {
    width: 164,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 10,
    backgroundColor: colors.panel,
    padding: spacing.sm,
    gap: 4,
  },
  presetTitle: {
    fontFamily: fonts.sans,
    fontSize: 13,
    fontWeight: "700",
    color: colors.ink,
  },
  presetHint: {
    fontFamily: fonts.sans,
    fontSize: 11,
    lineHeight: 15,
    color: colors.muted,
  },
});
