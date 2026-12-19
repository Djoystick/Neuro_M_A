import React, { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Feather } from "@expo/vector-icons";

import { Button } from "@/components/ui/Button";
import { Notice, Panel } from "@/components/ui/Surface";
import {
  appApi,
  errorMessage,
  type CompetitorCandidate,
  type CompetitorSearchInput,
} from "@/lib/api";
import { colors, fonts, radius, spacing } from "@/theme";

type Props = {
  token: string | null;
  input: CompetitorSearchInput;
  onAdd: (candidates: CompetitorCandidate[]) => void;
  autoRunKey?: string | null;
  disabled?: boolean;
  testID?: string;
};

export function CompetitorFinder({
  token,
  input,
  onAdd,
  autoRunKey = null,
  disabled = false,
  testID = "competitors",
}: Props) {
  const [candidates, setCandidates] = useState<CompetitorCandidate[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const inputRef = useRef(input);
  inputRef.current = input;
  const lastAutoKey = useRef<string | null>(null);

  const runSearch = useCallback(async () => {
    const current = inputRef.current;
    const name = current.name?.trim() ?? "";
    const business = current.business?.trim() ?? "";
    if (!name && !business) {
      setError("Сначала укажите название или сферу клиента.");
      return;
    }
    if (!token) {
      setError("Нужно войти в аккаунт, чтобы искать конкурентов.");
      return;
    }
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      const response = await appApi.findCompetitors(token, current);
      const list = response.candidates ?? [];
      setCandidates(list);
      setPicked(list.map((candidate) => candidate.url));
      if (list.length === 0) {
        setNote("Конкуренты не найдены — уточните сферу и город.");
      }
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }, [token]);

  useEffect(() => {
    if (!autoRunKey || disabled || lastAutoKey.current === autoRunKey) return;
    lastAutoKey.current = autoRunKey;
    void runSearch();
  }, [autoRunKey, disabled, runSearch]);

  const toggle = (url: string) => {
    setPicked((previous) =>
      previous.includes(url)
        ? previous.filter((item) => item !== url)
        : [...previous, url],
    );
  };

  const addSelected = () => {
    const selected = candidates.filter((candidate) =>
      picked.includes(candidate.url),
    );
    if (selected.length === 0) return;
    onAdd(selected);
    setCandidates([]);
    setPicked([]);
    setNote(`Добавлено конкурентов: ${selected.length}.`);
  };

  return (
    <Panel style={styles.panel}>
      <View style={styles.head}>
        <Text style={styles.title}>Конкуренты</Text>
        <Text style={styles.hint}>
          Поиск по названию, сфере и городу. Выберите похожих и добавьте в
          досье.
        </Text>
      </View>
      {error ? <Notice tone="danger">{error}</Notice> : null}
      {note ? <Text style={styles.note}>{note}</Text> : null}
      <Button
        title={candidates.length > 0 ? "Найти заново" : "Найти конкурентов"}
        variant="secondary"
        small
        onPress={() => void runSearch()}
        loading={busy}
        disabled={busy || disabled}
        testID={`${testID}-search`}
      />
      {candidates.length > 0 ? (
        <View style={styles.list}>
          {candidates.map((candidate) => {
            const selected = picked.includes(candidate.url);
            return (
              <Pressable
                key={candidate.url}
                onPress={() => toggle(candidate.url)}
                style={[
                  styles.row,
                  selected && styles.rowSelected,
                ]}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: selected }}
              >
                <Feather
                  name={selected ? "check-square" : "square"}
                  size={17}
                  color={selected ? colors.accent : colors.muted}
                />
                <View style={styles.rowMain}>
                  <Text style={styles.name} numberOfLines={1}>
                    {candidate.name || candidate.url}
                  </Text>
                  <Text style={styles.url} numberOfLines={1}>
                    {candidate.url}
                  </Text>
                  {candidate.reasons.length > 0 ? (
                    <Text style={styles.reason} numberOfLines={2}>
                      {candidate.reasons.join(" · ")}
                    </Text>
                  ) : null}
                </View>
              </Pressable>
            );
          })}
          <Button
            title={`Добавить выбранных (${picked.length})`}
            onPress={addSelected}
            disabled={picked.length === 0}
            testID={`${testID}-add`}
          />
        </View>
      ) : null}
    </Panel>
  );
}

const styles = StyleSheet.create({
  panel: {
    gap: spacing.sm,
  },
  head: {
    gap: 2,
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
  note: {
    fontFamily: fonts.sans,
    fontSize: 12,
    lineHeight: 17,
    color: colors.inkDim,
  },
  list: {
    gap: spacing.xs,
  },
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.md,
    backgroundColor: colors.panel2,
  },
  rowSelected: {
    borderColor: "rgba(255, 90, 31, 0.45)",
    backgroundColor: colors.accentSoft,
  },
  rowMain: {
    flex: 1,
    gap: 1,
  },
  name: {
    fontFamily: fonts.sans,
    fontSize: 13,
    fontWeight: "700",
    color: colors.ink,
  },
  url: {
    fontFamily: fonts.mono,
    fontSize: 10,
    color: colors.muted,
  },
  reason: {
    fontFamily: fonts.sans,
    fontSize: 11,
    lineHeight: 15,
    color: colors.muted,
  },
});
