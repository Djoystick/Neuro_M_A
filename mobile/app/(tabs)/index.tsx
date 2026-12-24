import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";

import { useAuth } from "@/auth/AuthProvider";
import { Button } from "@/components/ui/Button";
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
import { Wordmark } from "@/components/ui/Wordmark";
import { useLocalData } from "@/db/LocalDataProvider";
import type { LocalRun } from "@/db/types";
import {
  buildChecklist,
  type ChecklistItemId,
} from "@/features/clients";
import { documentErrorMessage } from "@/features/documents";
import {
  runKindTitle,
  runStatusLabel,
  runStatusTone,
  runTimestamp,
} from "@/features/runs";
import { colors, fonts, spacing } from "@/theme";
import { useTour } from "@/tour/TourProvider";

export default function HomeScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const { startTour } = useTour();
  const {
    profile,
    checklist,
    encrypted,
    clients,
    importDocument,
    getRuns,
    getReports,
    runsVersion,
  } = useLocalData();
  const [actionError, setActionError] = useState<string | null>(null);
  const [desk, setDesk] = useState<{
    latestRun: LocalRun | null;
    runsCount: number;
    reportsCount: number;
  } | null>(null);

  const displayName = profile?.displayName?.trim();
  const role = profile?.role?.trim();
  const greeting = displayName
    ? `Здравствуйте, ${displayName}`
    : user?.login
      ? `Здравствуйте, ${user.login}`
      : "Здравствуйте";

  const items = buildChecklist(checklist);
  const doneCount = items.filter((item) => item.done).length;
  const allDone = items.length > 0 && items.every((item) => item.done);

  useEffect(() => {
    if (!allDone) {
      setDesk(null);
      return;
    }
    let cancelled = false;
    void Promise.all([getRuns(), getReports()])
      .then(([runs, reports]) => {
        if (cancelled) return;
        setDesk({
          latestRun: runs[0] ?? null,
          runsCount: runs.length,
          reportsCount: reports.length,
        });
      })
      .catch(() => {
        if (!cancelled) {
          setDesk({
            latestRun: null,
            runsCount: 0,
            reportsCount: 0,
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [allDone, getReports, getRuns, runsVersion]);

  const openChecklistItem = async (id: ChecklistItemId) => {
    setActionError(null);
    if (id === "client") {
      router.push("/client/new");
      return;
    }
    if (id === "report") {
      router.push("/files");
      return;
    }
    const active = clients.reduce<
      (typeof clients)[number] | undefined
    >((best, client) => {
      if (!best) return client;
      return client.updatedAt > best.updatedAt ? client : best;
    }, undefined);
    if (!active) return;
    if (id === "dossier") {
      router.push(`/dossier/${active.id}`);
      return;
    }
    if (id === "document") {
      try {
        const imported = await importDocument(active.id, null);
        if (!imported) return;
        router.push({
          pathname: "/import/[id]",
          params: { id: imported.id, from: "client", clientId: active.id },
        });
      } catch (cause) {
        setActionError(documentErrorMessage(cause));
      }
      return;
    }
    if (id === "run") {
      router.push({
        pathname: "/studio",
        params: { clientId: active.id },
      });
    }
  };

  const latestRun = desk?.latestRun ?? null;
  const latestRunClient = latestRun?.clientId
    ? clients.find((client) => client.id === latestRun.clientId)
    : undefined;

  return (
    <Screen>
      <View style={styles.topRow}>
        <Wordmark size="sm" />
        <Button
          title="Обучение"
          variant="secondary"
          small
          onPress={() => void startTour({ fromStart: true })}
          testID="home-tour"
          tourId="home-tour"
        />
      </View>

      <View style={styles.header}>
        <Kicker>Главная</Kicker>
        <Heading>{greeting}</Heading>
        <Lead>
          Клиенты, досье и отчёты — всё в одном личном контуре на устройстве.
        </Lead>
      </View>

      {actionError ? (
        <View style={styles.notice}>
          <Notice tone="danger">{actionError}</Notice>
        </View>
      ) : null}

      <Panel style={styles.panel} tourId="home-profile">
        <View style={styles.profileRow}>
          <View style={styles.profileInfo}>
            <Kicker>Профиль</Kicker>
            <Text style={styles.profileName}>
              {displayName || "Не заполнен"}
            </Text>
            <Text style={styles.muted}>
              {role || "Сфера не указана"}
            </Text>
          </View>
          <Button
            title={profile ? "Изменить" : "Заполнить"}
            variant="secondary"
            small
            onPress={() => router.push("/settings")}
          />
        </View>
      </Panel>

      <Panel style={styles.panel} tourId="home-local">
        <View style={styles.rowBetween}>
          <Kicker>Локальные данные</Kicker>
          <Badge
            label={encrypted ? "SQLCipher" : "Предпросмотр"}
            tone={encrypted ? "success" : "muted"}
          />
        </View>
        <Text style={styles.body}>
          Профиль, клиенты, досье и отчёты хранятся только на устройстве.
        </Text>
      </Panel>

      <View style={styles.checklist}>
        <View style={styles.rowBetween}>
          <Kicker>{allDone ? "Рабочий стол" : "Первые шаги"}</Kicker>
          {allDone ? (
            <Badge label="Маршрут пройден" tone="success" />
          ) : (
            <Text style={styles.progressText}>
              {doneCount} из {items.length}
            </Text>
          )}
        </View>
        {allDone ? (
          <Panel style={styles.deskPanel} tourId="home-steps">
            {latestRun ? (
              <>
                <View style={styles.deskHead}>
                  <View style={styles.deskInfo}>
                    <Text style={styles.deskLabel}>Последний прогон</Text>
                    <Text style={styles.deskTitle} numberOfLines={1}>
                      {runKindTitle(latestRun.kind)}
                    </Text>
                    <Text style={styles.muted} numberOfLines={1}>
                      {[
                        latestRunClient?.name,
                        runTimestamp(latestRun.createdAt),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </Text>
                  </View>
                  <Badge
                    label={runStatusLabel(latestRun.status)}
                    tone={runStatusTone(latestRun.status)}
                  />
                </View>
                <Button
                  title="Открыть прогон"
                  variant="secondary"
                  small
                  onPress={() => router.push(`/run/${latestRun.id}`)}
                  testID="desk-open-run"
                />
              </>
            ) : (
              <>
                <Text style={styles.deskTitle}>
                  {desk ? "Всё готово к работе" : "Собираем сводку…"}
                </Text>
                <Text style={styles.body}>
                  {desk
                    ? "Запустите сотрудника для следующей задачи или откройте сохранённые отчёты."
                    : "Загружаем последние прогоны и отчёты."}
                </Text>
              </>
            )}

            <Divider />

            <View style={styles.deskStats}>
              <View style={styles.deskStat}>
                <Text style={styles.deskStatValue}>{clients.length}</Text>
                <Text style={styles.deskStatLabel}>клиентов</Text>
              </View>
              <View style={styles.deskStat}>
                <Text style={styles.deskStatValue}>
                  {desk ? desk.runsCount : "—"}
                </Text>
                <Text style={styles.deskStatLabel}>прогонов</Text>
              </View>
              <View style={styles.deskStat}>
                <Text style={styles.deskStatValue}>
                  {desk ? desk.reportsCount : "—"}
                </Text>
                <Text style={styles.deskStatLabel}>отчётов</Text>
              </View>
            </View>

            <View style={styles.deskActions}>
              <Button
                title="Новый запуск"
                small
                onPress={() => router.push("/studio")}
                style={styles.deskAction}
                testID="desk-new-run"
              />
              <Button
                title="Отчёты и файлы"
                variant="secondary"
                small
                onPress={() => router.push("/files")}
                style={styles.deskAction}
                testID="desk-files"
              />
            </View>
          </Panel>
        ) : (
          <Panel padded={false} tourId="home-steps">
            {items.map((item, index) => {
              const clickable = item.available && !item.done;
              return (
                <View key={item.id}>
                  {index > 0 ? <Divider /> : null}
                  <Pressable
                    disabled={!clickable}
                    onPress={() => void openChecklistItem(item.id)}
                    style={styles.checkRow}
                    accessibilityRole={clickable ? "button" : undefined}
                    accessibilityState={{ disabled: !clickable }}
                    accessibilityLabel={item.title}
                  >
                    <View
                      style={[
                        styles.checkBox,
                        item.done && styles.checkBoxDone,
                      ]}
                    >
                      {item.done ? (
                        <Feather
                          name="check"
                          size={12}
                          color={colors.accentInk}
                        />
                      ) : null}
                    </View>
                    <Text
                      style={[
                        styles.checkTitle,
                        !item.available &&
                          !item.done &&
                          styles.checkTitlePending,
                        item.done && styles.checkTitleDone,
                      ]}
                    >
                      {item.title}
                    </Text>
                    {clickable ? (
                      <Feather
                        name="chevron-right"
                        size={16}
                        color={colors.muted}
                      />
                    ) : !item.available && !item.done ? (
                      <Text style={styles.when}>Скоро</Text>
                    ) : null}
                  </Pressable>
                </View>
              );
            })}
          </Panel>
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
    marginBottom: spacing.md,
  },
  header: {
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  notice: {
    marginBottom: spacing.sm,
  },
  panel: {
    marginBottom: spacing.sm,
    gap: spacing.xs,
  },
  rowBetween: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  profileRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  profileInfo: {
    flex: 1,
    gap: 2,
  },
  profileName: {
    fontFamily: fonts.sans,
    fontSize: 17,
    fontWeight: "700",
    color: colors.ink,
  },
  muted: {
    fontFamily: fonts.sans,
    fontSize: 12,
    lineHeight: 17,
    color: colors.muted,
  },
  body: {
    fontFamily: fonts.sans,
    fontSize: 13,
    lineHeight: 18,
    color: colors.inkDim,
  },
  checklist: {
    marginTop: spacing.xs,
    gap: spacing.sm,
  },
  deskPanel: {
    gap: spacing.sm,
  },
  deskHead: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
  },
  deskInfo: {
    flex: 1,
    gap: 2,
  },
  deskLabel: {
    fontFamily: fonts.mono,
    fontSize: 9,
    letterSpacing: 1,
    textTransform: "uppercase",
    color: colors.muted,
  },
  deskTitle: {
    fontFamily: fonts.sans,
    fontSize: 16,
    fontWeight: "700",
    color: colors.ink,
  },
  deskStats: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  deskStat: {
    flex: 1,
    gap: 2,
    paddingVertical: spacing.xs,
  },
  deskStatValue: {
    fontFamily: fonts.sans,
    fontSize: 20,
    fontWeight: "700",
    color: colors.ink,
  },
  deskStatLabel: {
    fontFamily: fonts.mono,
    fontSize: 9,
    letterSpacing: 0.8,
    textTransform: "uppercase",
    color: colors.muted,
  },
  deskActions: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  deskAction: {
    flex: 1,
  },
  progressText: {
    fontFamily: fonts.mono,
    fontSize: 10,
    letterSpacing: 0.6,
    color: colors.muted,
  },
  checkRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
  },
  checkBox: {
    width: 18,
    height: 18,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    alignItems: "center",
    justifyContent: "center",
  },
  checkBoxDone: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  checkTitle: {
    flex: 1,
    fontFamily: fonts.sans,
    fontSize: 14,
    fontWeight: "600",
    color: colors.ink,
  },
  checkTitlePending: {
    color: colors.muted,
  },
  checkTitleDone: {
    color: colors.muted,
  },
  when: {
    fontFamily: fonts.mono,
    fontSize: 9,
    letterSpacing: 0.8,
    textTransform: "uppercase",
    color: colors.muted,
  },
});
