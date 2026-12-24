import React, { useCallback, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";

import { useAuth } from "@/auth/AuthProvider";
import { ClientForm, type ClientFormValues } from "@/components/ClientForm";
import { CompetitorFinder } from "@/components/CompetitorFinder";
import { PrefillCard } from "@/components/PrefillCard";
import { BackButton } from "@/components/ui/BackButton";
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
  appendCompetitorLines,
  dossierValuesFromPrefill,
  lowConfidenceFields,
  prefillCoreValues,
  prefillExtraAnswers,
} from "@/features/client-prefill";
import {
  DOSSIER_FIELDS,
  DOSSIER_META,
  type DossierField,
  type DossierValues,
} from "@/features/dossier";
import { completeOnboardingStep } from "@/features/onboarding";
import type {
  CompetitorCandidate,
  PrefillClientResponse,
} from "@/lib/api";
import { colors, fonts, spacing } from "@/theme";
import { TourTarget } from "@/tour/TourTarget";

const SUMMARY_FIELDS: DossierField[] = [
  "site",
  "contacts",
  "smm_platforms",
  "smm_topics",
  "tone",
];

export default function NewClientScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    onboarding?: string;
    documentId?: string;
  }>();
  const onboarding = Array.isArray(params.onboarding)
    ? params.onboarding[0]
    : params.onboarding;
  const documentId = Array.isArray(params.documentId)
    ? params.documentId[0]
    : params.documentId;
  const { token } = useAuth();
  const {
    createClient,
    linkDocument,
    snapshot,
    saveOnboarding,
    saveDossierAnswers,
  } = useLocalData();

  const [prefillResult, setPrefillResult] =
    useState<PrefillClientResponse | null>(null);
  const [prefillValues, setPrefillValues] = useState<DossierValues>({});
  const [competitorsText, setCompetitorsText] = useState("");
  const [formSeed, setFormSeed] = useState<Partial<ClientFormValues>>({});
  const [liveCore, setLiveCore] = useState<ClientFormValues>({
    name: "",
    industry: "",
    city: "",
    notes: "",
  });
  const [formRevision, setFormRevision] = useState(0);
  const [prefillNonce, setPrefillNonce] = useState(0);

  const handlePrefillResult = useCallback((response: PrefillClientResponse) => {
    const values = dossierValuesFromPrefill(response);
    const seed = prefillCoreValues(values);
    setPrefillResult(response);
    setPrefillValues(values);
    setCompetitorsText(values.competitors ?? "");
    setFormSeed(seed);
    setLiveCore(seed);
    setFormRevision((previous) => previous + 1);
    setPrefillNonce((previous) => previous + 1);
  }, []);

  const handleFormChange = useCallback((values: ClientFormValues) => {
    setLiveCore(values);
  }, []);

  const addCompetitors = useCallback((candidates: CompetitorCandidate[]) => {
    setCompetitorsText((previous) =>
      appendCompetitorLines(previous, candidates),
    );
  }, []);

  const lowFields = useMemo(
    () =>
      prefillResult
        ? lowConfidenceFields(prefillResult.confidence, prefillValues)
        : [],
    [prefillResult, prefillValues],
  );

  const filledPrefillCount = useMemo(
    () => DOSSIER_FIELDS.filter((field) => prefillValues[field]).length,
    [prefillValues],
  );

  const competitorInput = useMemo(
    () => ({
      name: liveCore.name.trim() || prefillValues.name || "",
      business: liveCore.industry.trim() || prefillValues.business || "",
      region: liveCore.city.trim() || prefillValues.region || "",
      site: prefillValues.site ?? "",
    }),
    [liveCore, prefillValues],
  );

  const competitorAutoKey = prefillResult
    ? `${prefillNonce}:${prefillValues.name ?? ""}|${prefillValues.business ?? ""}|${prefillValues.region ?? ""}|${prefillValues.site ?? ""}`
    : null;

  const create = async (values: ClientFormValues) => {
    const client = await createClient(values);
    if (documentId) {
      await linkDocument(documentId, client.id);
    }
    const finalValues: DossierValues = {
      ...prefillValues,
      name: values.name,
      business: values.industry,
      region: values.city,
      notes: values.notes,
      competitors: competitorsText.trim() || undefined,
    };
    const answers = prefillExtraAnswers(finalValues, Date.now());
    if (answers.length > 0) {
      await saveDossierAnswers(client.id, answers);
    }
    if (onboarding === "1" && snapshot) {
      await saveOnboarding(completeOnboardingStep(snapshot, "first_client"));
    }
    if (documentId || onboarding === "1" || answers.length > 0) {
      router.replace({
        pathname: "/dossier/[id]",
        params: {
          id: client.id,
          ...(documentId ? { documentId } : {}),
          ...(onboarding === "1" ? { onboarding: "1" } : {}),
        },
      });
      return;
    }
    router.replace(`/client/${client.id}`);
  };

  const lowLabels = lowFields
    .map((field) => DOSSIER_META[field].label.toLowerCase())
    .join(", ");

  return (
    <Screen>
      <BackButton
        label={onboarding === "1" ? "Назад" : "Клиенты"}
        onPress={() => {
          if (router.canGoBack()) router.back();
          else router.replace(onboarding === "1" ? "/onboarding" : "/clients");
        }}
      />

      <View style={styles.header}>
        <Kicker>Клиент</Kicker>
        <Heading>Новый клиент</Heading>
        <Lead>
          Вставьте сайт или «Название, Город» — Тимлид заполнит досье и
          предложит конкурентов. Или заполните поля вручную.
        </Lead>
      </View>

      <TourTarget id="client-prefill">
        <PrefillCard
          token={token}
          onResult={handlePrefillResult}
          testID="client-prefill"
        />
      </TourTarget>

      {prefillResult ? (
        <Panel style={styles.summary}>
          <Kicker>Черновик досье</Kicker>
          <Text style={styles.summaryLead}>
            Заполнено полей: {filledPrefillCount}.
            {lowLabels
              ? ` Стоит перепроверить: ${lowLabels}.`
              : " Данные перенесены в форму ниже."}
          </Text>
          {SUMMARY_FIELDS.some((field) => prefillValues[field]) ? (
            <View style={styles.summaryRows}>
              {SUMMARY_FIELDS.filter((field) => prefillValues[field]).map(
                (field) => (
                  <View key={field} style={styles.summaryRow}>
                    <Text style={styles.summaryLabel}>
                      {DOSSIER_META[field].label}
                    </Text>
                    <Text style={styles.summaryValue} numberOfLines={3}>
                      {prefillValues[field]}
                    </Text>
                  </View>
                ),
              )}
            </View>
          ) : null}
          {lowFields.length > 0 ? (
            <Notice tone="warning">
              Поля с низкой уверенностью лучше сверить с сайтом клиента после
              создания карточки.
            </Notice>
          ) : null}
        </Panel>
      ) : null}

      <CompetitorFinder
        token={token}
        input={competitorInput}
        onAdd={addCompetitors}
        autoRunKey={competitorAutoKey}
        testID="client-competitors"
      />

      <TextField
        label="Ближайшие конкуренты"
        value={competitorsText}
        onChangeText={setCompetitorsText}
        hint="Необязательно · каждый с новой строки; можно поправить"
        placeholder="Название | ссылка | чем похож"
        multiline
        numberOfLines={3}
        inputStyle={styles.competitorsInput}
        maxLength={DOSSIER_META.competitors.limit}
      />

      <ClientForm
        key={`client-form-${formRevision}`}
        initial={formSeed}
        submitLabel="Создать клиента"
        onSubmit={create}
        onChange={handleFormChange}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  summary: {
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  summaryLead: {
    fontFamily: fonts.sans,
    fontSize: 12,
    lineHeight: 17,
    color: colors.inkDim,
  },
  summaryRows: {
    gap: spacing.xs,
  },
  summaryRow: {
    gap: 2,
  },
  summaryLabel: {
    fontFamily: fonts.mono,
    fontSize: 9,
    letterSpacing: 1,
    textTransform: "uppercase",
    color: colors.muted,
  },
  summaryValue: {
    fontFamily: fonts.sans,
    fontSize: 13,
    lineHeight: 18,
    color: colors.ink,
  },
  competitorsInput: {
    minHeight: 76,
    textAlignVertical: "top",
    paddingTop: 8,
  },
});
