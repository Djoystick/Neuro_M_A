import React from "react";
import { StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";

import { ClientForm, type ClientFormValues } from "@/components/ClientForm";
import { BackButton } from "@/components/ui/BackButton";
import { Screen } from "@/components/ui/Screen";
import { Heading, Kicker, Lead } from "@/components/ui/Surface";
import { useLocalData } from "@/db/LocalDataProvider";
import { completeOnboardingStep } from "@/features/onboarding";
import { spacing } from "@/theme";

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
  const { createClient, linkDocument, snapshot, saveOnboarding } =
    useLocalData();

  const create = async (values: ClientFormValues) => {
    const client = await createClient(values);
    if (documentId) {
      await linkDocument(documentId, client.id);
    }
    if (onboarding === "1" && snapshot) {
      await saveOnboarding(completeOnboardingStep(snapshot, "first_client"));
    }
    if (onboarding === "1") {
      router.replace({
        pathname: "/dossier/[id]",
        params: {
          id: client.id,
          ...(documentId
            ? { documentId, onboarding: "1" }
            : { onboarding: "1" }),
        },
      });
      return;
    }
    router.replace(`/client/${client.id}`);
  };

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
          Достаточно названия — сферу, город и заметки можно добавить позже.
        </Lead>
      </View>

      <ClientForm submitLabel="Создать клиента" onSubmit={create} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
});
