import React, { useEffect, useRef } from "react";
import { Alert, AppState, Platform } from "react-native";
import * as Notifications from "expo-notifications";
import { useRootNavigationState, useRouter } from "expo-router";

import { useAuth } from "@/auth/AuthProvider";
import { useAppLock } from "@/auth/LockProvider";
import { useLocalData } from "@/db/LocalDataProvider";
import { readReportDocument } from "@/features/report-document";
import { runKindTitle } from "@/features/runs";
import { androidPushToken, jobIdFromNotificationData } from "@/features/notifications";
import { getDevicePushToken } from "@/lib/notifications";
import { ApiError, appApi, isUnauthorizedError } from "@/lib/api";

const POLL_MS = 3_000;

/**
 * Глобальный наблюдатель активных прогонов.
 * Пока приложение открыто, обновляет прогресс; Android доставляет FCM-уведомление,
 * когда приложение свернуто или закрыто.
 */
export function RunWatcher() {
  const router = useRouter();
  const navigationReady = Boolean(useRootNavigationState()?.key);
  const { status, token, device, handleUnauthorized } = useAuth();
  const { ready, locked } = useAppLock();
  const { loading, error: localError, snapshot, getRuns, updateRun, saveRunReport } = useLocalData();
  const deviceId = device?.id;
  const inFlight = useRef(new Set<string>());
  const busyRef = useRef(false);
  const notified = useRef(new Set<string>());
  const openingNotificationJob = useRef<string | null>(null);
  const handledNotificationId = useRef<string | null>(null);
  const canOpenNotification = navigationReady && status === "signedIn" &&
    Boolean(snapshot && !loading && !localError && ready && !locked);

  useEffect(() => {
    if (Platform.OS !== "android" || !deviceId || !canOpenNotification) return;
    let cancelled = false;
    let latestId: string | null = null;
    const consume = (identifier: string) => {
      handledNotificationId.current = identifier;
      openingNotificationJob.current = null;
      Notifications.clearLastNotificationResponse();
    };
    const openNotification = (response: Notifications.NotificationResponse) => {
      if (AppState.currentState !== "active") return;
      const { identifier, content } = response.notification.request;
      if (latestId === identifier || handledNotificationId.current === identifier) return;
      latestId = identifier;
      const jobId = response.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER
        ? jobIdFromNotificationData(content.data, deviceId)
        : null;
      openingNotificationJob.current = jobId;
      if (!jobId) {
        consume(identifier);
        return;
      }

      const canFinish = () => {
        if (cancelled || latestId !== identifier) return false;
        if (AppState.currentState === "active") return true;
        latestId = null;
        openingNotificationJob.current = null;
        return false;
      };
      void getRuns().then((runs) => {
        if (!canFinish()) return;
        const run = runs.find((item) => item.serverJobId === jobId);
        if (run) notified.current.add(run.id);
        consume(identifier);
        router.navigate(run ? { pathname: "/run/[id]", params: { id: run.id } } : "/runs");
      }, () => {
        if (!canFinish()) return;
        consume(identifier);
        Alert.alert("Не удалось открыть задание", "Откройте историю прогонов и выберите задание.");
      });
    };
    const openPendingNotification = () => {
      const pending = Notifications.getLastNotificationResponse();
      if (pending) openNotification(pending);
    };
    const subscription = Notifications.addNotificationResponseReceivedListener(openNotification);
    const appStateSub = AppState.addEventListener("change", (state) => {
      if (state === "active") openPendingNotification();
    });
    openPendingNotification();
    return () => {
      cancelled = true;
      subscription.remove();
      appStateSub.remove();
      openingNotificationJob.current = null;
    };
  }, [canOpenNotification, deviceId, getRuns, router]);

  useEffect(() => {
    if (Platform.OS !== "android" || status !== "signedIn" || !token) return;
    let cancelled = false;
    let refreshQueue = Promise.resolve();
    const refreshToken = (deviceToken?: string) => {
      // Сетевые запросы не должны записать старый токен после более нового.
      refreshQueue = refreshQueue.then(async () => {
        if (cancelled) return;
        try {
          let nextToken = deviceToken;
          if (!nextToken) {
            const push = await appApi.getPush(token);
            if (cancelled || !push.subscription) return;
            nextToken = (await getDevicePushToken(false)) ?? undefined;
          }
          if (!cancelled && nextToken) await appApi.refreshPush(token, nextToken);
        } catch (error) {
          if (!cancelled && isUnauthorizedError(error)) await handleUnauthorized();
        }
      });
    };
    refreshToken();
    const tokenSub = Notifications.addPushTokenListener((deviceToken) => {
      const nextToken = androidPushToken(deviceToken);
      if (nextToken) refreshToken(nextToken);
    });
    const appStateSub = AppState.addEventListener("change", (state) => {
      if (state === "active") refreshToken();
    });
    return () => {
      cancelled = true;
      tokenSub.remove();
      appStateSub.remove();
    };
  }, [handleUnauthorized, status, token]);

  useEffect(() => {
    if (status !== "signedIn" || !token || loading || localError || !ready || locked) return;
    let cancelled = false;

    const tick = async () => {
      if (busyRef.current || AppState.currentState !== "active") return;
      busyRef.current = true;
      try {
        const runs = await getRuns();
        if (cancelled) return;
        const active = runs.filter(
          (run) => run.status === "queued" || run.status === "running",
        );
        for (const run of active) {
          if (cancelled) return;
          if (!run.serverJobId || inFlight.current.has(run.id)) continue;
          inFlight.current.add(run.id);
          try {
            const { job } = await appApi.getJob(token, run.serverJobId);
            if (cancelled) return;
            if (job.status === "done" || job.status === "failed") {
              const result = job.result;
              const document = readReportDocument(result?.report_document);
              if (result && (document || result.html)) {
                await saveRunReport(run.id, {
                  title: document?.title ?? runKindTitle(run.kind),
                  kind: run.kind,
                  html: result.html ?? "",
                  json: JSON.stringify(document ? { document } : {
                    job_id: job.id,
                    kind: job.kind,
                    status: job.status,
                    text: result.text,
                    full_text: result.full_text,
                    manual_checks: result.manual_checks,
                  }),
                });
              }
              await updateRun(run.id, {
                status: job.status,
                steps: job.steps.map((step) => ({
                  title: step.title,
                  status: step.status,
                  ...(step.detail ? { detail: step.detail } : {}),
                })),
                progressPercent: job.progress.percent,
                progressLabel: job.progress.label,
                error: job.error ?? "",
                resultText: result?.text ?? "",
                fullText: result?.full_text ?? "",
                manualChecks: result?.manual_checks ?? [],
                finishedAt: job.finished_at ?? Date.now(),
              });
              if (cancelled) return;
              if (
                AppState.currentState === "active" &&
                openingNotificationJob.current !== job.id &&
                !notified.current.has(run.id)
              ) {
                notified.current.add(run.id);
                const gotError = job.status === "failed";
                Alert.alert(
                  gotError ? "Задание не выполнено" : "Задание готово",
                  gotError
                    ? job.error || "Откройте прогон, чтобы повторить."
                    : `${runKindTitle(run.kind)}: результат готов`,
                  [
                    { text: "Позже", style: "cancel" },
                    {
                      text: "Открыть",
                      onPress: () => router.push(`/run/${run.id}`),
                    },
                  ],
                );
              }
            } else {
              await updateRun(run.id, {
                status: job.status,
                steps: job.steps.map((step) => ({
                  title: step.title,
                  status: step.status,
                  ...(step.detail ? { detail: step.detail } : {}),
                })),
                progressPercent: job.progress.percent,
                progressLabel: job.progress.label,
              });
            }
          } catch (error) {
            if (cancelled) return;
            if (isUnauthorizedError(error)) {
              await handleUnauthorized();
              return;
            }
            if (error instanceof ApiError && error.status === 404) {
              await updateRun(run.id, {
                status: "failed",
                error: "Задание устарело на сервере — запустите его заново",
                progressPercent: 100,
                progressLabel: "Ошибка",
                finishedAt: Date.now(),
              });
              if (
                !cancelled && AppState.currentState === "active" &&
                openingNotificationJob.current !== run.serverJobId &&
                !notified.current.has(run.id)
              ) {
                notified.current.add(run.id);
                Alert.alert(
                  "Задание не найдено",
                  "Сервер уже удалил это задание. Откройте прогон и повторите запуск.",
                  [
                    { text: "Позже", style: "cancel" },
                    {
                      text: "Открыть",
                      onPress: () => router.push(`/run/${run.id}`),
                    },
                  ],
                );
              }
            }
          } finally {
            inFlight.current.delete(run.id);
          }
        }
      } catch (error) {
        if (!cancelled && isUnauthorizedError(error)) {
          await handleUnauthorized();
        }
      } finally {
        busyRef.current = false;
      }
    };

    void tick();
    const timer = setInterval(() => void tick(), POLL_MS);
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void tick();
    });
    return () => {
      cancelled = true;
      clearInterval(timer);
      sub.remove();
    };
  }, [
    getRuns,
    handleUnauthorized,
    loading,
    localError,
    locked,
    ready,
    router,
    saveRunReport,
    status,
    token,
    updateRun,
  ]);

  return null;
}
