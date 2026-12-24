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
import { BackButton } from "@/components/ui/BackButton";
import { Button } from "@/components/ui/Button";
import { Screen } from "@/components/ui/Screen";
import {
  Heading,
  Kicker,
  Lead,
  Notice,
  Panel,
} from "@/components/ui/Surface";
import { TextField } from "@/components/ui/TextField";
import { useLocalData } from "@/db/LocalDataProvider";
import {
  valuesFromClient,
  valuesFromDossierAnswers,
} from "@/features/dossier";
import { completeOnboardingStep } from "@/features/onboarding";
import {
  buildDossierPayload,
  jobKindKnown,
  runKindTitle,
} from "@/features/runs";
import {
  appApi,
  errorMessage,
  isAccessDeniedError,
  isUnauthorizedError,
  type AppJobKind,
  type StudioResponse,
} from "@/lib/api";
import { colors, fonts, spacing } from "@/theme";
import { TourTarget } from "@/tour/TourTarget";

const INPUT_META: Record<string, { label: string; placeholder: string }> = {
  analyze: {
    label: "Ссылка на страницу",
    placeholder: "https://example.ru или сайт из досье",
  },
  brief: {
    label: "Тема или товар",
    placeholder: "Например: выездная диагностика автоэлектрика",
  },
  cluster: {
    label: "Тема или ключевые фразы",
    placeholder: "Услуги и география клиента, через запятую",
  },
  smm: {
    label: "Тема или задача",
    placeholder: "Например: контент-план и посты на 2 недели",
  },
  copywriter: {
    label: "Тема страницы или статьи",
    placeholder: "Что нужно написать",
  },
  compare: {
    label: "Фокус сравнения",
    placeholder: "Необязательно: что именно сравнить",
  },
  goal: {
    label: "Цель клиента",
    placeholder: "Например: увеличить заявки с сайта и соцсетей",
  },
};

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default function NewRunScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    kind?: string | string[];
    clientId?: string | string[];
    projectId?: string | string[];
    preset?: string | string[];
  }>();
  const kindParam = firstParam(params.kind) ?? "";
  const paramClientId = firstParam(params.clientId);
  const paramProjectId = firstParam(params.projectId);
  const paramPreset = firstParam(params.preset);

  const { token, handleUnauthorized } = useAuth();
  const {
    loading,
    clients,
    getDossierAnswers,
    createRun,
    snapshot,
    saveOnboarding,
  } = useLocalData();

  const [catalog, setCatalog] = useState<StudioResponse | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [selectedClientId, setSelectedClientId] = useState<string | null>(null);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [presetId, setPresetId] = useState("audit");
  const [input, setInput] = useState("");
  const [dossier, setDossier] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [accessError, setAccessError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const kind = kindParam;
  const knownKind = jobKindKnown(kind);
  const meta = INPUT_META[kind] ?? INPUT_META.brief;
  const isGoal = kind === "goal";

  const selectedClient = useMemo(
    () => clients.find((client) => client.id === selectedClientId) ?? null,
    [clients, selectedClientId],
  );

  const loadCatalog = useCallback(async () => {
    if (!token) return;
    setCatalogError(null);
    setAccessError(null);
    try {
      const next = await appApi.studio(token);
      setCatalog(next);
      if (paramPreset && next.presets.some((preset) => preset.id === paramPreset)) {
        setPresetId(paramPreset);
      } else {
        setPresetId((current) =>
          next.presets.some((preset) => preset.id === current)
            ? current
            : next.default_preset,
        );
      }
    } catch (cause) {
      if (isUnauthorizedError(cause)) {
        await handleUnauthorized();
        return;
      }
      if (isAccessDeniedError(cause)) {
        setAccessError(errorMessage(cause));
        setCatalogError(null);
        return;
      }
      setCatalogError(errorMessage(cause));
    }
  }, [handleUnauthorized, paramPreset, token]);

  useFocusEffect(
    useCallback(() => {
      void loadCatalog();
    }, [loadCatalog]),
  );

  useEffect(() => {
    if (loading || selectedClientId !== null) return;
    if (paramClientId && clients.some((client) => client.id === paramClientId)) {
      setSelectedClientId(paramClientId);
      if (paramProjectId) setSelectedProjectId(paramProjectId);
      return;
    }
    if (clients.length > 0) {
      const latest = clients.reduce<(typeof clients)[number] | undefined>((best, client) => {
        if (!best) return client;
        return client.updatedAt > best.updatedAt ? client : best;
      }, undefined);
      if (latest) setSelectedClientId(latest.id);
    }
  }, [clients, loading, paramClientId, paramProjectId, selectedClientId]);

  useEffect(() => {
    if (!selectedClient) {
      setDossier({});
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const answers = await getDossierAnswers(selectedClient.id);
        if (cancelled) return;
        const values = valuesFromDossierAnswers(valuesFromClient(selectedClient), answers);
        const payload = buildDossierPayload(values);
        setDossier(payload);
        if (kind === "analyze" && payload.site) {
          setInput((current) => (current.trim() ? current : payload.site ?? ""));
        }
      } catch {
        if (!cancelled) {
          setDossier(buildDossierPayload(valuesFromClient(selectedClient)));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [getDossierAnswers, kind, selectedClient]);

  const employee = catalog?.employees.find((item) => item.id === kind);
  const title = isGoal
    ? catalog?.manager.title ?? runKindTitle("goal")
    : employee?.title ?? runKindTitle(kind);
  const description = isGoal
    ? catalog?.manager.does ??
      "Разложит цель на шаги команды, соберёт материалы и общий отчёт"
    : employee?.does ?? "Сотрудник выполнит задачу с учётом досье клиента.";
  const selectedPreset = catalog?.presets.find((preset) => preset.id === presetId);

  const selectClient = (id: string | null) => {
    setSelectedClientId(id);
    setSelectedProjectId(null);
    setFormError(null);
  };

  const submit = async () => {
    if (busy) return;
    setFormError(null);
    if (!knownKind) {
      setFormError("Сотрудник не выбран");
      return;
    }
    if (!token) {
      setFormError("Нужно войти в аккаунт");
      return;
    }
    const trimmed = input.trim();
    if (kind !== "compare" && kind !== "analyze" && !trimmed) {
      setFormError("Заполните, что именно нужно сделать");
      return;
    }
    if (kind === "analyze" && !trimmed && !dossier.site) {
      setFormError("Укажите ссылку на страницу или заполните сайт в досье");
      return;
    }
    setBusy(true);
    try {
      const { job } = await appApi.createJob(token, {
        kind: kind as AppJobKind,
        input: trimmed,
        dossier,
        ...(selectedClient ? { client_id: selectedClient.id } : {}),
        ...(selectedProjectId ? { project_id: selectedProjectId } : {}),
        ...(isGoal ? { preset_id: presetId } : {}),
      });
      const run = await createRun({
        serverJobId: job.id,
        kind,
        agent: kind,
        input: trimmed,
        clientId: selectedClient?.id ?? null,
        projectId: selectedProjectId,
        status: job.status === "running" ? "running" : "queued",
      });
      if (snapshot && !snapshot.completed && snapshot.currentStep === "first_run") {
        await saveOnboarding(completeOnboardingStep(snapshot, "first_run"));
      }
      router.replace(`/run/${run.id}`);
    } catch (cause) {
      if (isUnauthorizedError(cause)) {
        await handleUnauthorized();
        return;
      }
      if (isAccessDeniedError(cause)) {
        setAccessError(errorMessage(cause));
        return;
      }
      setFormError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  if (!kind || !knownKind) {
    return (
      <Screen>
        <BackButton
          label="Студия"
          onPress={() => router.replace("/studio")}
        />
        <View style={styles.header}>
          <Kicker>Запуск</Kicker>
          <Heading>Выберите сотрудника</Heading>
          <Lead>Откройте Студию и нажмите на карточку сотрудника.</Lead>
        </View>
        <Button
          title="Открыть Студию"
          onPress={() => router.replace("/studio")}
        />
      </Screen>
    );
  }

  return (
    <Screen
      footer={
        <Button
          title={isGoal ? "Передать Тимлиду" : "Запустить"}
          onPress={() => void submit()}
          loading={busy}
          disabled={busy}
          testID="run-submit"
          tourId="run-submit"
        />
      }
    >
      <BackButton
        label="Студия"
        onPress={() => {
          if (router.canGoBack()) router.back();
          else router.replace("/studio");
        }}
      />

      <TourTarget id="run-new-header">
        <View style={styles.header}>
          <Kicker>Новое задание</Kicker>
          <Heading>{title}</Heading>
          <Lead>{description}</Lead>
        </View>
      </TourTarget>

      {formError ? (
        <View style={styles.notice}>
          <Notice tone="danger">{formError}</Notice>
        </View>
      ) : null}

      {accessError ? (
        <View style={styles.notice}>
          <Notice tone="warning">{accessError}</Notice>
          <Button
            title="Открыть доступ"
            small
            onPress={() => router.push("/access")}
            testID="run-open-access"
          />
        </View>
      ) : null}

      {catalogError ? (
        <View style={styles.notice}>
          <Notice tone="warning">
            Не удалось обновить справочник сотрудников: {catalogError}. Запуск
            всё равно доступен.
          </Notice>
        </View>
      ) : null}

      <View style={styles.section}>
        <View style={styles.sectionHead}>
          <Kicker>Клиент</Kicker>
          {selectedClient ? (
            <Text style={styles.sectionMeta} numberOfLines={1}>
              {selectedClient.name}
            </Text>
          ) : null}
        </View>
        {clients.length === 0 ? (
          <Panel style={styles.emptyClient}>
            <Text style={styles.body}>
              Клиентов пока нет. Можно запустить без досье или сначала создать
              клиента.
            </Text>
            <Button
              title="Создать клиента"
              variant="secondary"
              small
              onPress={() => router.push("/client/new")}
            />
          </Panel>
        ) : (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chips}
          >
            <Pressable
              style={[styles.chip, selectedClientId === null && styles.chipActive]}
              onPress={() => selectClient(null)}
            >
              <Text
                style={[
                  styles.chipText,
                  selectedClientId === null && styles.chipTextActive,
                ]}
                numberOfLines={1}
              >
                Без клиента
              </Text>
            </Pressable>
            {clients.map((client) => {
              const active = selectedClientId === client.id;
              return (
                <Pressable
                  key={client.id}
                  style={[styles.chip, active && styles.chipActive]}
                  onPress={() => selectClient(client.id)}
                  accessibilityRole="button"
                  accessibilityLabel={`Клиент ${client.name}`}
                >
                  <Text
                    style={[styles.chipText, active && styles.chipTextActive]}
                    numberOfLines={1}
                  >
                    {client.name}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        )}
      </View>

      {selectedClient && selectedClient.projects.length > 0 ? (
        <View style={styles.section}>
          <Kicker>Проект</Kicker>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chips}
          >
            <Pressable
              style={[styles.chip, selectedProjectId === null && styles.chipActive]}
              onPress={() => setSelectedProjectId(null)}
            >
              <Text
                style={[
                  styles.chipText,
                  selectedProjectId === null && styles.chipTextActive,
                ]}
              >
                Без проекта
              </Text>
            </Pressable>
            {selectedClient.projects.map((project) => {
              const active = selectedProjectId === project.id;
              return (
                <Pressable
                  key={project.id}
                  style={[styles.chip, active && styles.chipActive]}
                  onPress={() => setSelectedProjectId(project.id)}
                >
                  <Text
                    style={[styles.chipText, active && styles.chipTextActive]}
                    numberOfLines={1}
                  >
                    {project.name}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      ) : null}

      {isGoal && catalog && catalog.presets.length > 0 ? (
        <View style={styles.section}>
          <View style={styles.sectionHead}>
            <Kicker>Сценарий</Kicker>
            <Text style={styles.sectionMeta}>
              {selectedPreset?.chain.map((id) => runKindTitle(id)).join(" → ") ?? ""}
            </Text>
          </View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chips}
          >
            {catalog.presets.map((preset) => {
              const active = preset.id === presetId;
              return (
                <Pressable
                  key={preset.id}
                  style={[styles.chip, active && styles.chipActive]}
                  onPress={() => setPresetId(preset.id)}
                >
                  <Text
                    style={[styles.chipText, active && styles.chipTextActive]}
                    numberOfLines={1}
                  >
                    {preset.title}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
          {selectedPreset ? (
            <Text style={styles.presetHint}>{selectedPreset.hint}</Text>
          ) : null}
        </View>
      ) : null}

      <View style={styles.section}>
        <TextField
          label={meta.label}
          value={input}
          onChangeText={(value) => {
            setInput(value);
            if (formError) setFormError(null);
          }}
          placeholder={selectedPreset?.goal_example ?? meta.placeholder}
          hint={
            kind === "compare"
              ? "Можно оставить пустым — сотрудник сравнит по досье"
              : "До 6000 символов"
          }
          multiline
          numberOfLines={4}
          inputStyle={styles.input}
          maxLength={6000}
          testID="run-input"
        />
      </View>

      <View style={styles.note}>
        <Feather name="shield" size={13} color={colors.muted} />
        <Text style={styles.noteText}>
          Досье уходит снимком только на время задания; результат и HTML-отчёт
          сохраняются на телефоне.
        </Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  notice: {
    marginBottom: spacing.md,
  },
  section: {
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  sectionHead: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  sectionMeta: {
    flexShrink: 1,
    fontFamily: fonts.mono,
    fontSize: 9,
    letterSpacing: 0.4,
    color: colors.muted,
    textAlign: "right",
  },
  chips: {
    gap: spacing.xs,
    paddingRight: spacing.sm,
  },
  chip: {
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 999,
    backgroundColor: colors.panel,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    maxWidth: 210,
  },
  chipActive: {
    borderColor: colors.accent,
    backgroundColor: colors.accentSoft,
  },
  chipText: {
    fontFamily: fonts.sans,
    fontSize: 12,
    color: colors.muted,
  },
  chipTextActive: {
    color: colors.accent,
    fontWeight: "700",
  },
  emptyClient: {
    gap: spacing.sm,
  },
  body: {
    fontFamily: fonts.sans,
    fontSize: 13,
    lineHeight: 18,
    color: colors.inkDim,
  },
  presetHint: {
    fontFamily: fonts.sans,
    fontSize: 12,
    lineHeight: 17,
    color: colors.muted,
  },
  input: {
    minHeight: 104,
    textAlignVertical: "top",
  },
  note: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  noteText: {
    flex: 1,
    fontFamily: fonts.sans,
    fontSize: 11,
    lineHeight: 16,
    color: colors.muted,
  },
});
