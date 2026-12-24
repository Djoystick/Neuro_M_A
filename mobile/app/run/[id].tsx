import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";

import { useAuth } from "@/auth/AuthProvider";
import { BackButton } from "@/components/ui/BackButton";
import { MarkdownText } from "@/components/MarkdownText";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { LoadingScreen } from "@/components/ui/LoadingScreen";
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
import type { LocalRun, LocalRunStep, LocalReport } from "@/db/types";
import { completeOnboardingStep } from "@/features/onboarding";
import { readSavedReport } from "@/features/report-document";
import {
  displayRunText,
  runKindTitle,
  runStatusLabel,
  runStatusTone,
  runTimestamp,
} from "@/features/runs";
import {
  appApi,
  errorMessage,
  isAccessDeniedError,
  isUnauthorizedError,
} from "@/lib/api";
import { colors, fonts, spacing } from "@/theme";
import { TourTarget } from "@/tour/TourTarget";

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function StepIcon({ status }: { status: LocalRunStep["status"] }) {
  if (status === "running") {
    return <ActivityIndicator size="small" color={colors.accent} />;
  }
  if (status === "done") {
    return <Feather name="check-circle" size={15} color={colors.success} />;
  }
  return <Feather name="alert-circle" size={15} color={colors.danger} />;
}

export default function RunDetailScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const runId = firstParam(params.id);
  const { token, handleUnauthorized } = useAuth();
  const {
    loading,
    clients,
    runsVersion,
    getRun,
    getReportByRun,
    createRun,
    snapshot,
    saveOnboarding,
  } = useLocalData();

  const [run, setRun] = useState<LocalRun | null>(null);
  const [report, setReport] = useState<LocalReport | null>(null);
  const [ready, setReady] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  const [accessError, setAccessError] = useState<string | null>(null);
  const [finishing, setFinishing] = useState(false);

  const load = useCallback(async () => {
    if (!runId) {
      setReady(true);
      return;
    }
    try {
      const [nextRun, nextReport] = await Promise.all([
        getRun(runId),
        getReportByRun(runId),
      ]);
      setRun(nextRun);
      setReport(nextReport);
    } finally {
      setReady(true);
    }
  }, [getReportByRun, getRun, runId]);

  useEffect(() => {
    if (!loading) void load();
  }, [load, loading, runsVersion]);

  const client = useMemo(
    () => clients.find((item) => item.id === run?.clientId) ?? null,
    [clients, run?.clientId],
  );

  const hasSmmReport = useMemo(
    () => Boolean(readSavedReport(report?.json)),
    [report?.json],
  );

  const onboardingActive = Boolean(
    snapshot && !snapshot.completed && snapshot.currentStep === "first_result",
  );

  const goBack = () => {
    if (onboardingActive) router.replace("/onboarding");
    else router.replace("/runs");
  };

  const retry = async () => {
    if (!run || retrying) return;
    setRetryError(null);
    setAccessError(null);
    if (!token) {
      setRetryError("Нужно войти в аккаунт");
      return;
    }
    setRetrying(true);
    try {
      const { job } = await appApi.retryJob(token, run.serverJobId);
      const next = await createRun({
        serverJobId: job.id,
        kind: run.kind,
        agent: run.agent,
        input: run.input,
        clientId: run.clientId,
        projectId: run.projectId,
        status: job.status === "running" ? "running" : "queued",
      });
      router.replace(`/run/${next.id}`);
    } catch (cause) {
      if (isUnauthorizedError(cause)) {
        await handleUnauthorized();
        return;
      }
      if (isAccessDeniedError(cause)) {
        setAccessError(errorMessage(cause));
        setRetryError(null);
        return;
      }
      setRetryError(errorMessage(cause));
    } finally {
      setRetrying(false);
    }
  };

  const restart = () => {
    if (!run) return;
    router.replace({
      pathname: "/run/new",
      params: {
        kind: run.kind,
        ...(run.clientId ? { clientId: run.clientId } : {}),
        ...(run.projectId ? { projectId: run.projectId } : {}),
      },
    });
  };

  const finishResult = async () => {
    if (finishing) return;
    setFinishing(true);
    try {
      if (onboardingActive && snapshot) {
        await saveOnboarding(completeOnboardingStep(snapshot, "first_result"));
        router.replace("/onboarding");
      } else {
        router.replace("/");
      }
    } catch (cause) {
      setRetryError(cause instanceof Error ? cause.message : "Не удалось завершить шаг");
    } finally {
      setFinishing(false);
    }
  };

  if (loading || !ready) {
    return <LoadingScreen label="Открываем прогон" />;
  }

  if (!run) {
    return (
      <Screen>
        <BackButton label="Прогоны" onPress={() => router.replace("/runs")} />
        <EmptyState
          icon="alert-circle"
          title="Прогон не найден"
          description="Возможно, он был удалён с устройства."
          action={
            <Button
              title="К прогонам"
              onPress={() => router.replace("/runs")}
            />
          }
        />
      </Screen>
    );
  }

  const title = runKindTitle(run.kind);
  const active = run.status === "queued" || run.status === "running";
  const resultText = hasSmmReport ? "" : displayRunText(run);
  const percent = Math.max(0, Math.min(100, run.progressPercent));
  const statusLabel = runStatusLabel(run.status);

  return (
    <Screen
      footer={
        onboardingActive ? (
          <Button
            title={run.status === "done" ? "Дальше: экскурсия" : "Продолжить"}
            onPress={() => void finishResult()}
            loading={finishing}
            disabled={finishing}
          />
        ) : run.status === "failed" ? (
          <Button
            title="Повторить запуск"
            onPress={() => void retry()}
            loading={retrying}
            disabled={retrying}
          />
        ) : undefined
      }
    >
      <BackButton label={onboardingActive ? "Обучение" : "Прогоны"} onPress={goBack} />

      <TourTarget id="run-header">
        <View style={styles.header}>
          <View style={styles.titleRow}>
            <Kicker>
              {run.clientId ? client?.name ?? "Клиент" : "Без клиента"}
            </Kicker>
            <Badge label={statusLabel} tone={runStatusTone(run.status)} />
          </View>
          <Heading>{title}</Heading>
          <Lead>
            {runTimestamp(run.createdAt)}
            {run.finishedAt ? ` · завершено ${runTimestamp(run.finishedAt)}` : ""}
          </Lead>
        </View>
      </TourTarget>

      {run.input ? (
        <Panel style={styles.inputPanel}>
          <Kicker>Задача</Kicker>
          <Text style={styles.inputText} selectable>
            {run.input}
          </Text>
        </Panel>
      ) : null}

      {retryError || accessError ? (
        <View style={[styles.notice, styles.errorActions]}>
          <Notice tone="danger">{retryError ?? accessError}</Notice>
          {accessError ? (
            <Button
              title="Открыть доступ"
              small
              onPress={() => router.push("/access")}
              testID="run-detail-open-access"
            />
          ) : null}
        </View>
      ) : null}

      <View style={styles.progressWrap}>
        <View style={styles.progressHead}>
          <Text style={styles.progressLabel} numberOfLines={1}>
            {run.progressLabel || (active ? "В работе" : statusLabel)}
          </Text>
          <Text style={styles.progressPercent}>{percent}%</Text>
        </View>
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${percent}%` }]} />
        </View>
      </View>

      {run.steps.length > 0 ? (
        <Panel padded={false} style={styles.stepsPanel}>
          {run.steps.map((step, index) => (
            <View key={`${step.title}-${index}`}>
              {index > 0 ? <Divider /> : null}
              <View style={styles.stepRow}>
                <View style={styles.stepIcon}>
                  <StepIcon status={step.status} />
                </View>
                <View style={styles.stepBody}>
                  <Text style={styles.stepTitle}>{step.title}</Text>
                  {step.detail ? (
                    <Text style={styles.stepDetail}>{step.detail}</Text>
                  ) : null}
                </View>
              </View>
            </View>
          ))}
        </Panel>
      ) : null}

      {active ? (
        <Notice tone="info" style={styles.notice}>
          Задание выполняется на сервере. Прогресс обновляется автоматически;
          можно свернуть приложение — Android пришлёт системное уведомление,
          если уведомления подключены в Настройках.
        </Notice>
      ) : null}

      {run.status === "failed" ? (
        <Notice tone="danger" title="Задание не выполнено" style={styles.notice}>
          {run.error || "Попробуйте повторить запуск или изменить задачу."}
        </Notice>
      ) : null}

      {hasSmmReport && run.status === "done" ? (
        <Panel style={styles.resultWrap}>
          <Button
            title="Открыть контент-план"
            onPress={() => router.push(`/report/${run.id}`)}
            testID="run-open-report"
          />
        </Panel>
      ) : resultText ? (
        <View style={styles.resultWrap}>
          <View style={styles.sectionHead}>
            <Kicker>Результат</Kicker>
            {run.status === "done" ? (
              <Button
                title="Открыть отчёт"
                variant="secondary"
                small
                onPress={() => router.push(`/report/${run.id}`)}
                testID="run-open-report"
              />
            ) : report ? (
              <View style={styles.reportBadge}>
                <Feather name="file-text" size={12} color={colors.muted} />
                <Text style={styles.reportText}>HTML сохранён</Text>
              </View>
            ) : null}
          </View>
          <Panel style={styles.resultPanel}>
            <MarkdownText selectable>{resultText}</MarkdownText>
          </Panel>
        </View>
      ) : null}

      {!hasSmmReport && run.manualChecks.length > 0 ? (
        <View style={styles.resultWrap}>
          <Kicker>Что проверить вручную</Kicker>
          <Panel style={styles.checksPanel}>
            {run.manualChecks.map((check, index) => (
              <View key={`${check}-${index}`} style={styles.checkRow}>
                <View style={styles.checkCircle} />
                <Text style={styles.checkText}>{check}</Text>
              </View>
            ))}
          </Panel>
        </View>
      ) : null}

      {!active && !onboardingActive ? (
        <View style={styles.actions}>
          {run.status === "done" ? (
            <Button
              title="Повторить запуск"
              variant="secondary"
              small
              onPress={() => void retry()}
              loading={retrying}
              disabled={retrying}
            />
          ) : (
            <Button
              title="Повторить запуск"
              onPress={() => void retry()}
              loading={retrying}
              disabled={retrying}
            />
          )}
          <Button
            title="Изменить задачу"
            variant="ghost"
            small
            onPress={restart}
            disabled={retrying}
          />
        </View>
      ) : null}

      {onboardingActive && run.status === "failed" ? (
        <View style={styles.actions}>
          <Button
            title="Повторить запуск"
            variant="secondary"
            small
            onPress={() => void retry()}
            loading={retrying}
            disabled={retrying || finishing}
          />
          <Button
            title="Изменить задачу"
            variant="ghost"
            small
            onPress={restart}
            disabled={retrying || finishing}
          />
        </View>
      ) : null}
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
  inputPanel: {
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  inputText: {
    fontFamily: fonts.sans,
    fontSize: 13,
    lineHeight: 18,
    color: colors.inkDim,
  },
  notice: {
    marginBottom: spacing.md,
  },
  errorActions: {
    gap: spacing.sm,
  },
  progressWrap: {
    gap: spacing.xs,
    marginBottom: spacing.md,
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
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: "uppercase",
    color: colors.muted,
  },
  progressPercent: {
    fontFamily: fonts.mono,
    fontSize: 10,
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
  stepsPanel: {
    marginBottom: spacing.md,
    overflow: "hidden",
  },
  stepRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  stepIcon: {
    marginTop: 1,
    width: 16,
    alignItems: "center",
  },
  stepBody: {
    flex: 1,
    gap: 2,
  },
  stepTitle: {
    fontFamily: fonts.sans,
    fontSize: 13,
    fontWeight: "600",
    color: colors.ink,
  },
  stepDetail: {
    fontFamily: fonts.sans,
    fontSize: 11,
    lineHeight: 16,
    color: colors.muted,
  },
  resultWrap: {
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  sectionHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  reportBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  reportText: {
    fontFamily: fonts.mono,
    fontSize: 9,
    letterSpacing: 0.5,
    textTransform: "uppercase",
    color: colors.muted,
  },
  resultPanel: {
    backgroundColor: colors.bg,
  },
  resultText: {
    fontFamily: fonts.sans,
    fontSize: 13,
    lineHeight: 19,
    color: colors.inkDim,
  },
  checksPanel: {
    gap: spacing.sm,
  },
  checkRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
  },
  checkCircle: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    marginTop: 2,
  },
  checkText: {
    flex: 1,
    fontFamily: fonts.sans,
    fontSize: 12,
    lineHeight: 17,
    color: colors.inkDim,
  },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    marginTop: spacing.sm,
    marginBottom: spacing.md,
  },
});
