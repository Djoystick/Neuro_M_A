import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";

import { useAuth } from "@/auth/AuthProvider";
import { CompetitorFinder } from "@/components/CompetitorFinder";
import { PrefillCard } from "@/components/PrefillCard";
import { BackButton } from "@/components/ui/BackButton";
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
import { TextField } from "@/components/ui/TextField";
import { useLocalData } from "@/db/LocalDataProvider";
import {
  appendCompetitorLines,
  extractedFieldsFromPrefill,
} from "@/features/client-prefill";
import {
  DOSSIER_FIELDS,
  DOSSIER_META,
  buildDossierDiff,
  buildExtractPayloadForDocument,
  dossierProgress,
  dossierSourceLabel,
  interviewAnswer,
  normalizeDossierValue,
  normalizeExtractedFields,
  selectedDossierAnswers,
  valuesFromClient,
  valuesFromDossierAnswers,
  type DossierAnswer,
  type DossierAnswerInput,
  type DossierDiffItem,
  type DossierField,
  type DossierValues,
} from "@/features/dossier";
import type { LocalImportedDocument } from "@/features/documents";
import {
  appApi,
  errorMessage,
  type CompetitorCandidate,
  type PrefillClientResponse,
} from "@/lib/api";
import { colors, fonts, radius, spacing } from "@/theme";
import { TourTarget } from "@/tour/TourTarget";

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function snippetForBlock(block: LocalImportedDocument["document"]["blocks"][number]): string {
  let text = "";
  switch (block.kind) {
    case "heading":
    case "paragraph":
      text = block.text;
      break;
    case "list":
      text = block.items.join(" · ");
      break;
    case "table":
    case "sheet":
      text = block.rows
        .slice(0, 3)
        .map((row) => row.filter(Boolean).join(" · "))
        .join(" / ");
      break;
  }
  const normalized = text.replace(/\s+/g, " ").trim();
  return normalized.length > 180 ? `${normalized.slice(0, 177)}...` : normalized;
}

export default function DossierScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    id?: string | string[];
    documentId?: string | string[];
    onboarding?: string | string[];
  }>();
  const clientId = firstParam(params.id);
  const documentId = firstParam(params.documentId);
  const onboarding = firstParam(params.onboarding) === "1";
  const { token } = useAuth();
  const {
    loading,
    clients,
    getDocument,
    linkDocument,
    updateClient,
    getDossierAnswers,
    saveDossierAnswers,
  } = useLocalData();
  const client = useMemo(
    () => clients.find((item) => item.id === clientId),
    [clients, clientId],
  );

  const [answers, setAnswers] = useState<DossierAnswer[]>([]);
  const [answersReady, setAnswersReady] = useState(false);
  const [mode, setMode] = useState<
    "overview" | "interview" | "edit" | "review"
  >("overview");
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [reviewSource, setReviewSource] = useState<"document" | "prefill">(
    "document",
  );
  const [prefillOpen, setPrefillOpen] = useState(false);

  const [document, setDocument] = useState<LocalImportedDocument | null>(null);
  const [extracting, setExtracting] = useState(Boolean(documentId));
  const [extractError, setExtractError] = useState<string | null>(null);
  const [extractTruncated, setExtractTruncated] = useState(false);
  const [diff, setDiff] = useState<DossierDiffItem[]>([]);

  const [interviewFields, setInterviewFields] = useState<DossierField[]>([]);
  const [interviewIndex, setInterviewIndex] = useState(0);
  const [interviewValue, setInterviewValue] = useState("");
  const [draft, setDraft] = useState<DossierValues>({});

  const extractStarted = useRef(false);

  const values = useMemo(
    () =>
      client
        ? valuesFromDossierAnswers(valuesFromClient(client), answers)
        : {},
    [answers, client],
  );
  const progress = useMemo(() => dossierProgress(values), [values]);
  const answersByField = useMemo(() => {
    const map = new Map<DossierField, DossierAnswer>();
    for (const answer of answers) map.set(answer.field, answer);
    return map;
  }, [answers]);

  const loadDossier = useCallback(async () => {
    if (!clientId) return;
    try {
      const rows = await getDossierAnswers(clientId);
      setAnswers(rows);
      setAnswersReady(true);
    } catch (cause) {
      setNotice(errorMessage(cause));
      setAnswersReady(true);
    }
  }, [clientId, getDossierAnswers]);

  useEffect(() => {
    if (loading || !clientId) return;
    void loadDossier();
  }, [clientId, loadDossier, loading]);

  const syncClientCore = useCallback(
    async (fresh: DossierAnswer[], draftOverride?: DossierValues) => {
      if (!client) return;
      const merged: DossierValues = {
        ...valuesFromDossierAnswers(valuesFromClient(client), fresh),
        ...(draftOverride ?? {}),
      };
      const name = normalizeDossierValue("name", merged.name ?? "") || client.name;
      const industry = normalizeDossierValue("business", merged.business ?? "");
      const city = normalizeDossierValue("region", merged.region ?? "");
      const notes = normalizeDossierValue("notes", merged.notes ?? "");
      if (
        name !== client.name ||
        industry !== client.industry ||
        city !== client.city ||
        notes !== client.notes
      ) {
        await updateClient(client.id, { name, industry, city, notes });
      }
    },
    [client, updateClient],
  );

  const saveAnswers = useCallback(
    async (inputs: DossierAnswerInput[], draftOverride?: DossierValues) => {
      if (!client) return;
      await saveDossierAnswers(client.id, inputs);
      const fresh = await getDossierAnswers(client.id);
      setAnswers(fresh);
      await syncClientCore(fresh, draftOverride);
      return fresh;
    },
    [client, getDossierAnswers, saveDossierAnswers, syncClientCore],
  );

  const runExtraction = useCallback(async () => {
    if (!client || !documentId) return;
    if (!token) {
      setExtracting(false);
      setExtractError("Нужно войти в аккаунт, чтобы Тимлид разобрал документ.");
      setMode("overview");
      return;
    }
    setExtracting(true);
    setExtractError(null);
    setNotice(null);
    try {
      const loaded = await getDocument(documentId);
      if (!loaded) throw new Error("Документ не найден на устройстве");
      if (loaded.clientId && loaded.clientId !== client.id) {
        throw new Error("Документ привязан к другому клиенту");
      }
      if (!loaded.clientId) {
        await linkDocument(loaded.id, client.id);
      }
      setDocument(loaded);
      const current = valuesFromDossierAnswers(
        valuesFromClient(client),
        await getDossierAnswers(client.id),
      );
      const payload = buildExtractPayloadForDocument(
        {
          fileName: loaded.fileName,
          format: loaded.format,
          sha256: loaded.sha256,
          document: loaded.document,
          excludedBlockIds: loaded.excludedBlockIds,
          values: current,
        },
        {},
      );
      if (payload.request.blocks.length === 0) {
        throw new Error(
          "В выбранных блоках нет текста. Включите нужные фрагменты в предпросмотре документа.",
        );
      }
      const response = await appApi.extractDossier(token, payload.request);
      const fields = normalizeExtractedFields(
        response.fields ?? [],
        payload.sourceMap,
      );
      const items = buildDossierDiff(current, fields);
      setReviewSource("document");
      setDiff(items);
      setExtractTruncated(response.truncated || payload.truncatedLocally);
      if (items.length > 0) {
        setMode("review");
      } else {
        setMode("overview");
        setNotice("Тимлид не нашёл новых данных в документе.");
      }
    } catch (cause) {
      setExtractError(errorMessage(cause));
      setMode("overview");
    } finally {
      setExtracting(false);
    }
  }, [
    client,
    documentId,
    getDocument,
    getDossierAnswers,
    linkDocument,
    token,
  ]);

  useEffect(() => {
    if (
      extractStarted.current ||
      loading ||
      !answersReady ||
      !client ||
      !documentId ||
      !token
    ) {
      return;
    }
    extractStarted.current = true;
    void runExtraction();
  }, [
    answersReady,
    client,
    documentId,
    extractStarted,
    loading,
    runExtraction,
    token,
  ]);

  const startInterview = useCallback(
    (sourceValues: DossierValues) => {
      const missing = dossierProgress(sourceValues).missing;
      if (missing.length === 0) {
        setNotice("Все поля уже заполнены. Нажмите «Изменить поля», чтобы поправить вручную.");
        return;
      }
      setInterviewFields(missing);
      setInterviewIndex(0);
      setInterviewValue("");
      setNotice(null);
      setMode("interview");
    },
    [],
  );

  if (loading || (!answersReady && clientId)) {
    return <LoadingScreen label="Открываем досье" />;
  }

  if (!client) {
    return (
      <Screen>
        <BackButton label="Клиенты" onPress={() => router.replace("/clients")} />
        <EmptyState
          icon="alert-circle"
          title="Клиент не найден"
          description="Возможно, он был удалён или данные ещё не загрузились."
          action={
            <Button
              title="К списку клиентов"
              onPress={() => router.replace("/clients")}
            />
          }
        />
      </Screen>
    );
  }

  const goToClient = () => {
    if (onboarding) {
      router.replace("/onboarding");
      return;
    }
    router.replace(`/client/${client.id}`);
  };

  const toggleDiff = (field: DossierField) => {
    setDiff((previous) =>
      previous.map((item) =>
        item.field === field ? { ...item, selected: !item.selected } : item,
      ),
    );
  };

  const applyDiff = async () => {
    if (saving) return;
    if (reviewSource === "document" && !document) return;
    const chosen =
      reviewSource === "prefill"
        ? diff
            .filter((item) => item.selected)
            .map<DossierAnswerInput>((item) => ({
              field: item.field,
              value: item.proposed,
              source: { kind: "prefill", at: Date.now() },
            }))
        : selectedDossierAnswers(diff, {
            fileName: document?.fileName ?? "",
            sha256: document?.sha256 ?? "",
          });
    if (chosen.length === 0) return;
    setSaving(true);
    setNotice(null);
    try {
      await saveAnswers(chosen);
      setDiff([]);
      setMode("overview");
      setNotice(
        `Досье обновлено: применено полей — ${chosen.length}.`,
      );
    } catch (cause) {
      setNotice(errorMessage(cause));
    } finally {
      setSaving(false);
    }
  };

  const applyPrefillResult = (response: PrefillClientResponse) => {
    const extracted = extractedFieldsFromPrefill(response);
    const items = buildDossierDiff(values, extracted);
    setReviewSource("prefill");
    setExtractError(null);
    setExtractTruncated(false);
    setPrefillOpen(false);
    setNotice(null);
    setDiff(items);
    if (items.length > 0) {
      setMode("review");
    } else {
      setMode("overview");
      setNotice("Новых данных не найдено — поля досье уже заполнены.");
    }
  };

  const addCompetitorsFromSearch = (candidates: CompetitorCandidate[]) => {
    void (async () => {
      const current = values.competitors ?? "";
      const next = appendCompetitorLines(current, candidates);
      if (next === current.trim()) return;
      setSaving(true);
      setNotice(null);
      try {
        await saveAnswers([
          {
            field: "competitors",
            value: next,
            source: { kind: "prefill", at: Date.now() },
          },
        ]);
        setNotice(`Добавлено конкурентов: ${candidates.length}.`);
      } catch (cause) {
        setNotice(errorMessage(cause));
      } finally {
        setSaving(false);
      }
    })();
  };

  const openManual = () => {
    setDraft({ ...values });
    setNotice(null);
    setMode("edit");
  };

  const saveManual = async () => {
    if (saving) return;
    const changed: DossierAnswerInput[] = [];
    for (const field of DOSSIER_FIELDS) {
      const next = normalizeDossierValue(field, draft[field]);
      const existing = normalizeDossierValue(field, values[field]);
      if (next === existing) continue;
      changed.push({
        field,
        value: next,
        source: { kind: "manual" },
      });
    }
    if (changed.length === 0) {
      setMode("overview");
      return;
    }
    setSaving(true);
    setNotice(null);
    try {
      const coreDraft: DossierValues = {
        name: draft.name ?? "",
        business: draft.business ?? "",
        region: draft.region ?? "",
        notes: draft.notes ?? "",
      };
      await saveAnswers(changed, coreDraft);
      setMode("overview");
      setNotice(`Сохранено изменений: ${changed.length}.`);
    } catch (cause) {
      setNotice(errorMessage(cause));
    } finally {
      setSaving(false);
    }
  };

  const currentInterviewField = interviewFields[interviewIndex];
  const currentFieldMeta = currentInterviewField
    ? DOSSIER_META[currentInterviewField]
    : null;

  const advanceInterview = async (saveValue: boolean) => {
    if (!currentInterviewField || !currentFieldMeta || saving) return;
    if (saveValue) {
      const value = normalizeDossierValue(currentInterviewField, interviewValue);
      if (!value) return;
      setSaving(true);
      setNotice(null);
      try {
        await saveAnswers([
          interviewAnswer(currentInterviewField, value),
        ]);
      } catch (cause) {
        setNotice(errorMessage(cause));
        setSaving(false);
        return;
      }
      setSaving(false);
    }
    if (interviewIndex + 1 >= interviewFields.length) {
      setMode("overview");
      setNotice(
        saveValue ? "Досье обновлено." : "Можно вернуться к вопросам позже.",
      );
      return;
    }
    setInterviewIndex((index) => index + 1);
    setInterviewValue("");
  };

  const snippetsFor = (item: DossierDiffItem): string[] => {
    if (!document) return [];
    const byId = new Map(
      document.document.blocks.map((block) => [block.id, block] as const),
    );
    const snippets: string[] = [];
    for (const id of item.sourceBlocks) {
      const block = byId.get(id);
      if (!block) continue;
      const snippet = snippetForBlock(block);
      if (snippet && !snippets.includes(snippet)) snippets.push(snippet);
      if (snippets.length >= 2) break;
    }
    return snippets;
  };

  if (extracting) {
    return <LoadingScreen label="Тимлид изучает документ" />;
  }

  const backLabel = mode === "overview" ? "Клиент" : "Досье";
  const handleBack = () => {
    if (mode !== "overview") {
      setMode("overview");
      setNotice(null);
      return;
    }
    goToClient();
  };

  let footer: React.ReactNode = null;
  if (mode === "review") {
    const selectedCount = diff.filter((item) => item.selected).length;
    footer = (
      <View style={styles.footerActions}>
        <Button
          title={
            selectedCount > 0
              ? `Применить выбранное (${selectedCount})`
              : "Выберите поля"
          }
          onPress={() => void applyDiff()}
          loading={saving}
          disabled={saving || selectedCount === 0}
        />
        <Button
          title="Заполнить вручную"
          variant="ghost"
          onPress={openManual}
          disabled={saving}
        />
      </View>
    );
  } else if (mode === "interview" && currentFieldMeta) {
    footer = (
      <View style={styles.footerActions}>
        <Button
          title={
            interviewIndex + 1 >= interviewFields.length
              ? "Сохранить и завершить"
              : "Сохранить и далее"
          }
          onPress={() => void advanceInterview(true)}
          loading={saving}
          disabled={saving || !interviewValue.trim()}
        />
        <Button
          title="Пропустить"
          variant="ghost"
          onPress={() => void advanceInterview(false)}
          disabled={saving}
        />
      </View>
    );
  } else if (mode === "edit") {
    footer = (
      <View style={styles.footerActions}>
        <Button
          title="Сохранить"
          onPress={() => void saveManual()}
          loading={saving}
          disabled={saving}
        />
        <Button
          title="Отмена"
          variant="ghost"
          onPress={() => setMode("overview")}
          disabled={saving}
        />
      </View>
    );
  }

  return (
    <Screen footer={footer}>
      <BackButton label={backLabel} onPress={handleBack} />

      {notice ? (
        <View style={styles.notice}>
          <Notice tone="info">{notice}</Notice>
        </View>
      ) : null}

      {mode === "overview" ? (
        <>
          <TourTarget id="dossier-header">
            <View style={styles.header}>
              <Kicker>Досье</Kicker>
              <Heading>{client.name}</Heading>
              <Lead>
                Заполнено {progress.filled} из {progress.total}. Тимлид
                использует эти данные в работе сотрудников.
              </Lead>
            </View>
          </TourTarget>

          {extractError ? (
            <View style={styles.notice}>
              <Notice tone="danger" title="Документ не разобран">
                {extractError}
              </Notice>
            </View>
          ) : null}
          {extractError && documentId ? (
            <View style={styles.actionRow}>
              <Button
                title="Попробовать снова"
                variant="secondary"
                small
                onPress={() => {
                  extractStarted.current = false;
                  void runExtraction();
                }}
              />
              <Button
                title="Заполнить вручную"
                variant="ghost"
                small
                onPress={openManual}
              />
            </View>
          ) : null}

          {extractTruncated ? (
            <View style={styles.notice}>
              <Notice tone="warning">
                Документ большой: Тимлид прочитал только первую часть. Остальное
                можно разобрать, отключив лишние блоки в предпросмотре.
              </Notice>
            </View>
          ) : null}

          <Panel padded={false} style={styles.fieldsPanel}>
            {DOSSIER_FIELDS.map((field, index) => {
              const meta = DOSSIER_META[field];
              const value = normalizeDossierValue(field, values[field]);
              const answer = answersByField.get(field);
              return (
                <View key={field}>
                  {index > 0 ? <Divider /> : null}
                  <View style={styles.fieldRow}>
                    <View style={styles.fieldMain}>
                      <Text style={styles.fieldLabel}>{meta.label}</Text>
                      <Text
                        style={[
                          styles.fieldValue,
                          !value && styles.fieldValueEmpty,
                        ]}
                      >
                        {value || "Не заполнено"}
                      </Text>
                      {answer ? (
                        <Text style={styles.fieldSource}>
                          {dossierSourceLabel(answer.source)}
                        </Text>
                      ) : null}
                    </View>
                  </View>
                </View>
              );
            })}
          </Panel>

          <View style={styles.actionRow}>
            <Button
              title={
                progress.missing.length > 0
                  ? "Пройти вопросы"
                  : "Все поля заполнены"
              }
              variant="secondary"
              onPress={() => startInterview(values)}
              disabled={progress.missing.length === 0}
              testID="dossier-interview"
            />
            <Button
              title="Собрать по сайту"
              variant="secondary"
              onPress={() => setPrefillOpen((previous) => !previous)}
              testID="dossier-prefill-toggle"
            />
            <Button
              title="Изменить поля"
              variant="ghost"
              onPress={openManual}
              testID="dossier-edit"
            />
          </View>

          {prefillOpen ? (
            <View style={styles.prefillBlock}>
              <PrefillCard
                token={token}
                onResult={applyPrefillResult}
                testID="dossier-prefill"
              />
            </View>
          ) : null}

          <View style={styles.competitorsBlock}>
            <CompetitorFinder
              token={token}
              input={{
                name: values.name ?? client.name,
                business: values.business ?? client.industry,
                region: values.region ?? client.city,
                site: values.site ?? "",
              }}
              onAdd={addCompetitorsFromSearch}
              disabled={saving}
              testID="dossier-competitors"
            />
          </View>

          {onboarding ? (
            <View style={styles.onboardingDone}>
              <Text style={styles.onboardingHint}>
                Досье можно дополнить позже — данные сохраняются на устройстве.
              </Text>
              <Button
                title="Перейти к сотруднику"
                onPress={goToClient}
                testID="dossier-onboarding-done"
              />
            </View>
          ) : null}
        </>
      ) : null}

      {mode === "interview" && currentFieldMeta && currentInterviewField ? (
        <>
          <View style={styles.header}>
            <Kicker>
              Вопрос {interviewIndex + 1} из {interviewFields.length}
            </Kicker>
            <Heading>{currentFieldMeta.question}</Heading>
            <Lead>{currentFieldMeta.hint}</Lead>
          </View>
          <TextField
            label={currentFieldMeta.label}
            value={interviewValue}
            onChangeText={setInterviewValue}
            placeholder="Введите ответ"
            hint={`До ${currentFieldMeta.limit} символов`}
            multiline={currentFieldMeta.multiline}
            inputStyle={
              currentFieldMeta.multiline ? styles.multilineInput : undefined
            }
            maxLength={currentFieldMeta.limit}
            autoFocus
            testID="dossier-interview-input"
          />
        </>
      ) : null}

      {mode === "edit" ? (
        <>
          <View style={styles.header}>
            <Kicker>Досье</Kicker>
            <Heading>Изменить поля</Heading>
            <Lead>
              Правьте только то, что нужно. Поля с данными из документов будут
              помечены как ручные после изменения.
            </Lead>
          </View>
          <View style={styles.form}>
            {DOSSIER_FIELDS.map((field) => {
              const meta = DOSSIER_META[field];
              return (
                <TextField
                  key={field}
                  label={meta.label}
                  value={draft[field] ?? ""}
                  onChangeText={(value) =>
                    setDraft((previous) => ({ ...previous, [field]: value }))
                  }
                  placeholder={meta.hint}
                  multiline={meta.multiline}
                  inputStyle={meta.multiline ? styles.multilineInput : undefined}
                  maxLength={meta.limit}
                />
              );
            })}
          </View>
        </>
      ) : null}

      {mode === "review" ? (
        <>
          <View style={styles.header}>
            <Kicker>
              {reviewSource === "document" ? "Разбор документа" : "Автозаполнение"}
            </Kicker>
            <Heading>
              {reviewSource === "document"
                ? "Что добавить в досье?"
                : "Что добавить из сайта?"}
            </Heading>
            <Lead>
              {reviewSource === "document"
                ? `${document ? `${document.fileName}. ` : ""}Новые поля отмечены заранее. Замены отмечены отдельно — отметьте только те, которые точно верны.`
                : "Данные собраны из сайта и открытых источников. Новые поля отмечены заранее, замены — отдельно."}
            </Lead>
          </View>

          {extractTruncated ? (
            <View style={styles.notice}>
              <Notice tone="warning">
                Документ большой: разобрана только первая часть.
              </Notice>
            </View>
          ) : null}

          <View style={styles.diffList}>
            {diff.map((item) => {
              const snippets = snippetsFor(item);
              return (
                <Pressable
                  key={item.field}
                  onPress={() => toggleDiff(item.field)}
                  style={[
                    styles.diffCard,
                    item.selected && styles.diffCardSelected,
                  ]}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: item.selected }}
                >
                  <View style={styles.diffHead}>
                    <Feather
                      name={item.selected ? "check-square" : "square"}
                      size={18}
                      color={
                        item.selected ? colors.accent : colors.muted
                      }
                    />
                    <Text style={styles.diffLabel}>{item.label}</Text>
                    <Badge
                      label={item.kind === "new" ? "Новое" : "Замена"}
                      tone={item.kind === "new" ? "success" : "muted"}
                    />
                  </View>
                  {item.kind === "replace" && item.current ? (
                    <View style={styles.diffCompare}>
                      <Text style={styles.diffOld}>{item.current}</Text>
                      <Feather
                        name="arrow-down"
                        size={13}
                        color={colors.muted}
                      />
                    </View>
                  ) : null}
                  <Text style={styles.diffNew}>{item.proposed}</Text>
                  {snippets.length > 0 ? (
                    <View style={styles.snippets}>
                      {snippets.map((snippet, index) => (
                        <View key={`${item.field}_${index}`} style={styles.quote}>
                          <Feather
                            name="file-text"
                            size={12}
                            color={colors.muted}
                          />
                          <Text style={styles.quoteText}>{snippet}</Text>
                        </View>
                      ))}
                    </View>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        </>
      ) : null}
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
  actionRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  prefillBlock: {
    marginTop: spacing.md,
  },
  competitorsBlock: {
    marginTop: spacing.md,
  },
  fieldsPanel: {
    overflow: "hidden",
  },
  fieldRow: {
    flexDirection: "row",
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  fieldMain: {
    flex: 1,
    gap: 3,
  },
  fieldLabel: {
    fontFamily: fonts.mono,
    fontSize: 9,
    letterSpacing: 1,
    textTransform: "uppercase",
    color: colors.muted,
  },
  fieldValue: {
    fontFamily: fonts.sans,
    fontSize: 14,
    lineHeight: 19,
    color: colors.ink,
  },
  fieldValueEmpty: {
    color: colors.muted,
  },
  fieldSource: {
    fontFamily: fonts.sans,
    fontSize: 11,
    color: colors.muted,
  },
  form: {
    gap: spacing.md,
  },
  multilineInput: {
    minHeight: 88,
    textAlignVertical: "top",
    paddingTop: 8,
  },
  footerActions: {
    gap: spacing.sm,
  },
  diffList: {
    gap: spacing.sm,
  },
  diffCard: {
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.md,
    backgroundColor: colors.panel,
    padding: spacing.md,
    gap: spacing.sm,
  },
  diffCardSelected: {
    borderColor: "rgba(255, 90, 31, 0.55)",
    backgroundColor: colors.accentSoft,
  },
  diffHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  diffLabel: {
    flex: 1,
    fontFamily: fonts.sans,
    fontSize: 14,
    fontWeight: "700",
    color: colors.ink,
  },
  diffCompare: {
    gap: 4,
    paddingLeft: 26,
  },
  diffOld: {
    fontFamily: fonts.sans,
    fontSize: 12,
    lineHeight: 17,
    color: colors.muted,
    textDecorationLine: "line-through",
  },
  diffNew: {
    fontFamily: fonts.sans,
    fontSize: 14,
    lineHeight: 20,
    color: colors.ink,
    paddingLeft: 26,
  },
  snippets: {
    gap: spacing.xs,
    paddingLeft: 26,
  },
  quote: {
    flexDirection: "row",
    gap: spacing.xs,
    paddingLeft: spacing.sm,
    borderLeftWidth: 2,
    borderLeftColor: colors.line,
  },
  quoteText: {
    flex: 1,
    fontFamily: fonts.sans,
    fontSize: 12,
    lineHeight: 17,
    color: colors.muted,
  },
  onboardingDone: {
    marginTop: spacing.lg,
    gap: spacing.sm,
  },
  onboardingHint: {
    fontFamily: fonts.sans,
    fontSize: 12,
    lineHeight: 17,
    color: colors.muted,
  },
});
