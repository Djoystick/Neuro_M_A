import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Platform, StyleSheet, Text, View, type ScrollViewInstance } from "react-native";
import { WebView } from "react-native-webview";
import { useLocalSearchParams, useRouter } from "expo-router";
import { SmmReport } from "@/components/SmmReport";

import { BackButton } from "@/components/ui/BackButton";
import { MarkdownText } from "@/components/MarkdownText";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { LoadingScreen } from "@/components/ui/LoadingScreen";
import { Screen } from "@/components/ui/Screen";
import {
  Divider,
  Heading,
  Kicker,
  Lead,
  Notice,
  Panel,
} from "@/components/ui/Surface";
import { useLocalData } from "@/db/LocalDataProvider";
import type { LocalReport, LocalRun } from "@/db/types";
import { readSavedReport } from "@/features/report-document";
import {
  buildReportPayload,
  exportErrorMessage,
  REPORT_EXPORT_FORMATS,
  shareReportFile,
  type ReportExportFormat,
} from "@/features/report-export";
import { displayRunText, runKindTitle, runTimestamp } from "@/features/runs";
import { colors, fonts, spacing } from "@/theme";
import { TourTarget } from "@/tour/TourTarget";

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default function ReportScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ runId?: string | string[] }>();
  const runId = firstParam(params.runId);
  const { loading, clients, runsVersion, getRun, getReportByRun, updateReportJson } = useLocalData();

  const [run, setRun] = useState<LocalRun | null>(null);
  const [report, setReport] = useState<LocalReport | null>(null);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyFormat, setBusyFormat] = useState<ReportExportFormat | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const scrollRef = useRef<ScrollViewInstance>(null);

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
      setLoadError(null);
    } catch (cause) {
      setLoadError(
        cause instanceof Error
          ? cause.message
          : "Не удалось прочитать отчёт с устройства",
      );
    } finally {
      setReady(true);
    }
  }, [getReportByRun, getRun, runId]);

  useEffect(() => {
    if (!loading) void load();
  }, [load, loading, runsVersion]);

  const clientName = useMemo(
    () => clients.find((item) => item.id === run?.clientId)?.name ?? null,
    [clients, run?.clientId],
  );

  const saved = useMemo(() => readSavedReport(report?.json), [report?.json]);

  const share = async (
    format: ReportExportFormat,
    label: string,
  ) => {
    if (!run || busyFormat) return;
    setExportError(null);
    setExportNotice(null);
    setBusyFormat(format);
    try {
      const payload = buildReportPayload(run, report, clientName);
      const result = await shareReportFile(format, payload);
      setExportNotice(`${label} сформирован: ${result.fileName}`);
    } catch (cause) {
      setExportError(exportErrorMessage(cause));
    } finally {
      setBusyFormat(null);
    }
  };

  if (loading || !ready) {
    return <LoadingScreen label="Открываем отчёт" />;
  }

  if (loadError) {
    return (
      <Screen>
        <BackButton label="Прогон" onPress={() => router.back()} />
        <Notice tone="danger" title="Не удалось открыть отчёт">
          {loadError}
        </Notice>
        <Button
          title="Повторить"
          variant="secondary"
          onPress={() => {
            setReady(false);
            void load();
          }}
        />
      </Screen>
    );
  }

  if (!run) {
    return (
      <Screen>
        <BackButton label="Прогоны" onPress={() => router.replace("/runs")} />
        <EmptyState
          icon="alert-circle"
          title="Отчёт не найден"
          description="Возможно, прогон был удалён с устройства."
          action={
            <Button title="К прогонам" onPress={() => router.replace("/runs")} />
          }
        />
      </Screen>
    );
  }

  const title = saved?.document.title || report?.title?.trim() || runKindTitle(run.kind);
  const html = report?.html?.trim() || "";
  const stableHtml = html
    ? html.replace(
        /<head>/i,
        '<head><style>*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}html,body{max-width:100%;overflow-x:clip}body{margin:0!important}img,svg,table,pre{max-width:100%;height:auto}table{table-layout:fixed;word-break:break-word}pre{white-space:pre-wrap;overflow-wrap:anywhere}.tools,.copy-btn{display:none!important}.toc{flex-wrap:wrap!important;overflow-x:visible!important;gap:4px!important;padding:8px 0!important}.toc a{white-space:nowrap!important;padding:6px 8px!important;font-size:10px!important;letter-spacing:.05em!important}[data-view="simple"] .toc a{font-size:12px!important;padding:5px 9px!important}</style>',
      )
    : "";
  const exportPanel = (
    <View>
      {exportError ? (
        <Notice tone="danger" style={styles.notice}>
          {exportError}
        </Notice>
      ) : null}
      {exportNotice ? (
        <Notice tone="success" style={styles.notice}>
          {exportNotice}
        </Notice>
      ) : null}

      <Panel padded={false} style={styles.exportPanel}>
        {REPORT_EXPORT_FORMATS.map((item, index) => (
          <View key={item.format}>
            {index > 0 ? <Divider /> : null}
            <View style={styles.formatRow}>
              <View style={styles.formatInfo}>
                <Text style={styles.formatLabel}>{item.label}</Text>
                <Text style={styles.formatHint}>{item.hint}</Text>
              </View>
              <Button
                title={busyFormat === item.format ? "Готовим…" : "Поделиться"}
                variant="secondary"
                small
                onPress={() => void share(item.format, item.label)}
                loading={busyFormat === item.format}
                disabled={busyFormat !== null}
                testID={`export-${item.format}`}
              />
            </View>
          </View>
        ))}
      </Panel>

      <Notice tone="info" title="Файл уйдёт в меню «Поделиться»">
        Оттуда его можно отправить в мессенджер или сохранить в «Файлы».
        HTML, PDF, Word, Excel и JSON собираются локально в Rust-ядре.
      </Notice>
    </View>
  );

  if (report && saved) {
    return (
      <Screen testID="smm-report" scrollRef={scrollRef}>
        <BackButton label="Прогон" onPress={() => router.back()} />
        <TourTarget id="report-header">
          <View style={styles.header}>
            <Kicker>Студия / SMM-контент</Kicker>
            <Heading>{title}</Heading>
            <Lead>
              {runTimestamp(run.finishedAt ?? run.createdAt)} · доступно офлайн
            </Lead>
          </View>
        </TourTarget>
        <SmmReport
          key={report.id}
          report={saved}
          scrollRef={scrollRef}
          saveChecks={async (checked) => {
            const json = JSON.stringify({ document: saved.document, checked });
            await updateReportJson(report.id, json);
            setReport((current) => current?.id === report.id ? { ...current, json } : current);
          }}
          exportPanel={exportPanel}
        />
      </Screen>
    );
  }

  return (
    <Screen>
      <BackButton label="Прогон" onPress={() => router.back()} />

      <TourTarget id="report-header">
        <View style={styles.header}>
          <Kicker>
            {clientName ?? "Без клиента"} · {runKindTitle(run.kind)}
          </Kicker>
          <Heading>{title}</Heading>
          <Lead>
            {runTimestamp(run.finishedAt ?? run.createdAt)} · файлы формируются
            на телефоне без сети
          </Lead>
        </View>
      </TourTarget>

      <View style={styles.sectionHead}>
        <Kicker>Предпросмотр</Kicker>
        <Text style={styles.previewMeta}>офлайн</Text>
      </View>

      {html ? (
        <>
          {Platform.OS === "web" ? (
            <Notice tone="info">
              HTML-отчёт сохранён в приложении. Откройте его на Android для
              офлайн-просмотра.
            </Notice>
          ) : (
            <Panel padded={false} style={styles.preview}>
              <WebView
                source={{ html: stableHtml }}
                originWhitelist={["*"]}
                javaScriptEnabled={false}
                domStorageEnabled={false}
                scrollEnabled
                nestedScrollEnabled
                setSupportMultipleWindows={false}
                style={styles.webview}
                testID="report-webview"
              />
            </Panel>
          )}
          <Text style={styles.hint}>
            Отчёт открывается без интернета. Прокручивайте содержимое внутри
            блока предпросмотра: чек-лист доступен для чтения, а файлы — в
            разделе «Экспорт».
          </Text>
        </>
      ) : (
        <>
          <Notice tone="info" style={styles.notice}>
            Для этого прогона нет HTML-отчёта, но текст можно сохранить в PDF,
            Word, Excel или JSON.
          </Notice>
          <Panel style={styles.textPanel}>
            <MarkdownText selectable>
              {displayRunText(run) || "Текст результата пуст"}
            </MarkdownText>
          </Panel>
        </>
      )}

      <View style={styles.sectionHead}>
        <Kicker>Экспорт</Kicker>
      </View>
      {exportPanel}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  sectionHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  previewMeta: {
    fontFamily: fonts.mono,
    fontSize: 9,
    letterSpacing: 0.5,
    textTransform: "uppercase",
    color: colors.muted,
  },
  preview: {
    height: 680,
    overflow: "hidden",
    marginBottom: spacing.xs,
  },
  webview: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  hint: {
    fontFamily: fonts.sans,
    fontSize: 12,
    lineHeight: 17,
    color: colors.muted,
    marginBottom: spacing.md,
  },
  notice: {
    marginBottom: spacing.sm,
  },
  textPanel: {
    backgroundColor: colors.bg,
    marginBottom: spacing.md,
  },
  resultText: {
    fontFamily: fonts.sans,
    fontSize: 13,
    lineHeight: 19,
    color: colors.inkDim,
  },
  exportPanel: {
    overflow: "hidden",
    marginBottom: spacing.md,
  },
  formatRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  formatInfo: {
    flex: 1,
    gap: 2,
  },
  formatLabel: {
    fontFamily: fonts.sans,
    fontSize: 14,
    fontWeight: "700",
    color: colors.ink,
  },
  formatHint: {
    fontFamily: fonts.sans,
    fontSize: 11,
    lineHeight: 15,
    color: colors.muted,
  },
});
