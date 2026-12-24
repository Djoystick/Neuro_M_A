import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";

import { BackButton } from "@/components/ui/BackButton";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Screen } from "@/components/ui/Screen";
import {
  Heading,
  Kicker,
  Lead,
  Notice,
  Panel,
} from "@/components/ui/Surface";
import { useLocalData } from "@/db/LocalDataProvider";
import type { LocalReport, LocalRun } from "@/db/types";
import { runKindTitle, runTimestamp } from "@/features/runs";
import { colors, fonts, spacing } from "@/theme";
import { TourTarget } from "@/tour/TourTarget";

export default function FilesScreen() {
  const router = useRouter();
  const { loading, clients, runsVersion, getReports, getRuns } = useLocalData();
  const [reports, setReports] = useState<LocalReport[]>([]);
  const [runs, setRuns] = useState<LocalRun[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [nextReports, nextRuns] = await Promise.all([
        getReports(),
        getRuns(),
      ]);
      setReports(nextReports);
      setRuns(nextRuns);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Не удалось загрузить файлы",
      );
    } finally {
      setReady(true);
    }
  }, [getReports, getRuns]);

  useEffect(() => {
    if (!loading) void load();
  }, [load, loading, runsVersion]);

  const runsById = useMemo(
    () => new Map(runs.map((run) => [run.id, run])),
    [runs],
  );
  const clientName = (report: LocalReport) =>
    report.clientId
      ? clients.find((client) => client.id === report.clientId)?.name ??
        "Клиент"
      : "Без клиента";

  const exportOnlyRuns = useMemo(
    () =>
      runs.filter(
        (run) =>
          run.status === "done" &&
          run.resultText &&
          !reports.some((report) => report.runId === run.id),
      ),
    [reports, runs],
  );

  return (
    <Screen>
      <BackButton label="Назад" onPress={() => router.back()} />

      <TourTarget id="files-header">
        <View style={styles.header}>
          <Kicker>Файлы</Kicker>
          <Heading>Отчёты и экспорт</Heading>
          <Lead>
            Сохранённые HTML-отчёты открываются офлайн. PDF, Word, Excel и JSON
            собираются из них в один тап.
          </Lead>
        </View>
      </TourTarget>

      {error ? (
        <Notice tone="danger" style={styles.notice}>
          {error}
        </Notice>
      ) : null}

      {ready && reports.length === 0 && exportOnlyRuns.length === 0 ? (
        <EmptyState
          icon="file-text"
          title="Файлов пока нет"
          description="Завершите первый прогон в Студии — отчёт появится здесь."
          action={
            <Button title="Открыть Студию" onPress={() => router.push("/studio")} />
          }
        />
      ) : (
        <View style={styles.list}>
          {reports.map((report) => {
            const run = report.runId ? runsById.get(report.runId) : undefined;
            return (
              <Pressable
                key={report.id}
                onPress={() => {
                  if (report.runId) router.push(`/report/${report.runId}`);
                  else if (run) router.push(`/run/${run.id}`);
                }}
                accessibilityRole="button"
                accessibilityLabel={`Открыть отчёт ${report.title}`}
              >
                <Panel style={styles.card}>
                  <View style={styles.cardHead}>
                    <View style={styles.cardTitleBlock}>
                      <Text style={styles.cardTitle} numberOfLines={2}>
                        {report.title}
                      </Text>
                      <Text style={styles.cardMeta} numberOfLines={1}>
                        {clientName(report)} · {run ? runKindTitle(run.kind) : report.kind} ·{" "}
                        {runTimestamp(report.createdAt)}
                      </Text>
                    </View>
                    <Feather name="chevron-right" size={18} color={colors.muted} />
                  </View>
                  <View style={styles.cardFoot}>
                    <Text style={styles.badgeText}>
                      {report.html ? "HTML + экспорт" : "Экспорт текста"}
                    </Text>
                  </View>
                </Panel>
              </Pressable>
            );
          })}

          {exportOnlyRuns.map((run) => (
            <Pressable
              key={run.id}
              onPress={() => router.push(`/report/${run.id}`)}
              accessibilityRole="button"
              accessibilityLabel={`Открыть результат ${runKindTitle(run.kind)}`}
            >
              <Panel style={styles.card}>
                <View style={styles.cardHead}>
                  <View style={styles.cardTitleBlock}>
                    <Text style={styles.cardTitle} numberOfLines={2}>
                      {runKindTitle(run.kind)}
                    </Text>
                    <Text style={styles.cardMeta} numberOfLines={1}>
                      {run.clientId
                        ? clients.find((client) => client.id === run.clientId)?.name ??
                          "Клиент"
                        : "Без клиента"}{" "}
                      · {runTimestamp(run.finishedAt ?? run.createdAt)}
                    </Text>
                  </View>
                  <Feather name="chevron-right" size={18} color={colors.muted} />
                </View>
                <View style={styles.cardFoot}>
                  <Text style={styles.badgeText}>Текст + экспорт</Text>
                </View>
              </Panel>
            </Pressable>
          ))}
        </View>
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
  list: {
    gap: spacing.sm,
  },
  card: {
    gap: spacing.xs,
  },
  cardHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  cardTitleBlock: {
    flex: 1,
    gap: 3,
  },
  cardTitle: {
    fontFamily: fonts.sans,
    fontSize: 15,
    fontWeight: "700",
    color: colors.ink,
  },
  cardMeta: {
    fontFamily: fonts.mono,
    fontSize: 9,
    letterSpacing: 0.4,
    textTransform: "uppercase",
    color: colors.muted,
  },
  cardFoot: {
    alignItems: "flex-start",
  },
  badgeText: {
    fontFamily: fonts.mono,
    fontSize: 9,
    letterSpacing: 0.5,
    textTransform: "uppercase",
    color: colors.accent,
  },
});
