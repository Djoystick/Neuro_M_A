import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { Button } from "@/components/ui/Button";
import { Notice, Panel } from "@/components/ui/Surface";
import { TextField } from "@/components/ui/TextField";
import { appApi, errorMessage, type PrefillClientResponse } from "@/lib/api";
import { colors, fonts, spacing } from "@/theme";

type Props = {
  token: string | null;
  onResult: (response: PrefillClientResponse, query: string) => void;
  disabled?: boolean;
  testID?: string;
};

export function PrefillCard({
  token,
  onResult,
  disabled = false,
  testID = "prefill",
}: Props) {
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    const value = query.trim();
    if (!value || busy || disabled) return;
    if (!token) {
      setError("Нужно войти в аккаунт, чтобы собрать досье по сайту.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await appApi.prefillClient(token, value);
      onResult(response, value);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel style={styles.panel}>
      <Text style={styles.title}>Автозаполнение</Text>
      <Text style={styles.hint}>
        Сайт или «Название, Город» — Тимлид соберёт досье из сайта и открытых
        источников.
      </Text>
      <TextField
        label="Ссылка или запрос"
        value={query}
        onChangeText={(value) => {
          setQuery(value);
          if (error) setError(null);
        }}
        placeholder="example.ru или «Кофейня, Москва»"
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="send"
        onSubmitEditing={() => void run()}
        editable={!busy && !disabled}
        testID={`${testID}-input`}
      />
      {error ? <Notice tone="danger">{error}</Notice> : null}
      <Button
        title="Собрать досье"
        variant="secondary"
        onPress={() => void run()}
        loading={busy}
        disabled={busy || disabled || !query.trim()}
        testID={`${testID}-run`}
      />
    </Panel>
  );
}

const styles = StyleSheet.create({
  panel: {
    gap: spacing.sm,
  },
  title: {
    fontFamily: fonts.mono,
    fontSize: 9,
    letterSpacing: 1.1,
    textTransform: "uppercase",
    color: colors.muted,
  },
  hint: {
    fontFamily: fonts.sans,
    fontSize: 12,
    lineHeight: 17,
    color: colors.muted,
  },
});
