import React, { useEffect, useRef } from "react";
import { Alert, AppState } from "react-native";
import { useRouter } from "expo-router";

import { useAuth } from "@/auth/AuthProvider";
import { useLocalData } from "@/db/LocalDataProvider";
import { runKindTitle } from "@/features/runs";
import { ApiError, appApi, isUnauthorizedError } from "@/lib/api";

const POLL_MS = 3_000;

/**
 * Глобальный наблюдатель активных прогонов.
 * Пока приложение открыто, обновляет прогресс в локальной БД и показывает уведомление
 * о готовности/ошибке. При закрытом приложении уведомление приходит через ntfy.
 */
export function RunWatcher() {
  const router = useRouter();
  const { status, token, handleUnauthorized } = useAuth();
  const { loading, getRuns, updateRun, saveRunReport } = useLocalData();
  const inFlight = useRef(new Set<string>());
  const busyRef = useRef(false);
  const notified = useRef(new Set<string>());

  useEffect(() => {
    if (status !== "signedIn" || !token || loading) return;
    let cancelled = false;

    const tick = async () => {
      if (busyRef.current) return;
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
              if (result?.html) {
                await saveRunReport(run.id, {
                  title: runKindTitle(run.kind),
                  kind: run.kind,
                  html: result.html,
                  json: JSON.stringify({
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
              if (!notified.current.has(run.id)) {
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
              if (!notified.current.has(run.id)) {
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
    router,
    saveRunReport,
    status,
    token,
    updateRun,
  ]);

  return null;
}
