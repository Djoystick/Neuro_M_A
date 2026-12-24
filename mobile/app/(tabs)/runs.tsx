import React, { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";

import { Badge } from "@/components/ui/Surface";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Screen } from "@/components/ui/Screen";
import { Heading, Kicker, Lead, Notice, Panel } from "@/components/ui/Surface";
import { useLocalData } from "@/db/LocalDataProvider";
import type { LocalRun } from "@/db/types";
import {
  runKindTitle,
  runPreviewText,
  runStatusLabel,
  runStatusTone,
  runTimestamp,
} from "@/features/runs";
import { colors, fonts, spacing } from "@/theme";

export default function RunsScreen() {
  const router = useRouter();
  const { loading, clients, runsVersion, getRuns } = useLocalData();
  const [runs, setRuns] = useState<LocalRun[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setRuns(await getRuns());
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Не удалось загрузить прогоны",
      );
    } finally {
      setReady(true);
    }
  }, [getRuns]);

  useEffect(() => {
    if (!loading) void load();
  }, [load, loading, runsVersion]);

  const clientName = (run: LocalRun) =>
    run.clientId
      ? clients.find((client) => client.id === run.clientId)?.name ?? "Клиент"
      : "Без клиента";

  return (
    <Screen>
      <View style={styles.header}>
        <View style={styles.titleRow}>
          <View style={styles.titleBlock}>
            <Kicker>Прогоны</Kicker>
            <Heading>Задачи и результаты</Heading>
          </View>
          <View style={styles.headerActions}>
            <Button
              title="Файлы"
              variant="secondary"
              small
              onPress={() => router.push("/files")}
              testID="runs-files"
              tourId="runs-files"
            />
            <Button
              title="Студия"
              variant="secondary"
              small
              onPress={() => router.push("/studio")}
            />
          </View>
        </View>
        <Lead>
          История заданий сотрудникам. Прогресс, результат и HTML-отчёт
          сохраняются на устройстве.
        </Lead>
      </View>

      {error ? (
        <Notice tone="danger" style={styles.notice}>
          {error}
        </Notice>
      ) : null}

      {ready && runs.length === 0 ? (
        <EmptyState
          icon="play-circle"
          title="Прогонов пока нет"
          description="Откройте Студию, выберите сотрудника и запустите первое задание."
          action={
            <Button
              title="Открыть Студию"
              onPress={() => router.push("/studio")}
            />
          }
        />
      ) : (
        <View style={styles.list}>
          {runs.map((run) => {
            const active = run.status === "queued" || run.status === "running";
            const percent = Math.max(0, Math.min(100, run.progressPercent));
            return (
              <Pressable
                key={run.id}
                onPress={() => router.push(`/run/${run.id}`)}
                accessibilityRole="button"
                accessibilityLabel={`Открыть прогон ${runKindTitle(run.kind)}`}
              >
                <Panel style={styles.card}>
                  <View style={styles.cardHead}>
                    <View style={styles.cardTitleBlock}>
                      <Text style={styles.cardTitle} numberOfLines={1}>
                        {runKindTitle(run.kind)}
                      </Text>
                      <Text style={styles.cardMeta} numberOfLines={1}>
                        {clientName(run)} · {runTimestamp(run.createdAt)}
                      </Text>
                    </View>
                    <Badge
                      label={runStatusLabel(run.status)}
                      tone={runStatusTone(run.status)}
                    />
                  </View>
                  {run.input ? (
                    <Text style={styles.input} numberOfLines={2}>
                      {run.input}
                    </Text>
                  ) : null}
                  {active ? (
                    <View style={styles.progressWrap}>
                      <View style={styles.progressHead}>
                        <Text style={styles.progressLabel} numberOfLines={1}>
                          {run.progressLabel || "В работе"}
                        </Text>
                        <Text style={styles.progressPercent}>{percent}%</Text>
                      </View>
                      <View style={styles.track}>
                        <View style={[styles.fill, { width: `${percent}%` }]} />
                      </View>
                    </View>
                  ) : run.status === "failed" ? (
                    <Text style={styles.error} numberOfLines={2}>
                      {run.error || "Задание не выполнено"}
                    </Text>
                  ) : run.resultText ? (
                    <Text style={styles.result} numberOfLines={3}>
                      {runPreviewText(run)}
                    </Text>
                  ) : null}
                  <View style={styles.cardFoot}>
                    <Feather name="chevron-right" size={16} color={colors.muted} />
                  </View>
                </Panel>
              </Pressable>
            );
          })}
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
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  titleBlock: {
    flex: 1,
    gap: spacing.xs,
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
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
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  cardTitleBlock: {
    flex: 1,
    gap: 2,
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
  input: {
    fontFamily: fonts.sans,
    fontSize: 12,
    lineHeight: 17,
    color: colors.muted,
  },
  progressWrap: {
    gap: spacing.xs,
    marginTop: 2,
  },
  progressHead: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  progressLabel: {
    flex: 1,
    fontFamily: fonts.mono,
    fontSize: 9,
    letterSpacing: 0.5,
    textTransform: "uppercase",
    color: colors.muted,
  },
  progressPercent: {
    fontFamily: fonts.mono,
    fontSize: 9,
    color: colors.muted,
  },
  track: {
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.line,
    overflow: "hidden",
  },
  fill: {
    height: "100%",
    backgroundColor: colors.accent,
  },
  result: {
    fontFamily: fonts.sans,
    fontSize: 12,
    lineHeight: 17,
    color: colors.inkDim,
  },
  error: {
    fontFamily: fonts.sans,
    fontSize: 12,
    lineHeight: 17,
    color: colors.danger,
  },
  cardFoot: {
    alignItems: "flex-end",
  },
});
