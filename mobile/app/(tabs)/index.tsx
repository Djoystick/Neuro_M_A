import React, { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";

import { useAuth } from "@/auth/AuthProvider";
import { Button } from "@/components/ui/Button";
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
import { Wordmark } from "@/components/ui/Wordmark";
import { useLocalData } from "@/db/LocalDataProvider";
import {
  buildChecklist,
  type ChecklistItemId,
} from "@/features/clients";
import { documentErrorMessage } from "@/features/documents";
import { colors, fonts, spacing } from "@/theme";

export default function HomeScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const { profile, checklist, encrypted, clients, importDocument } =
    useLocalData();
  const [actionError, setActionError] = useState<string | null>(null);

  const displayName = profile?.displayName?.trim();
  const role = profile?.role?.trim();
  const greeting = displayName
    ? `Здравствуйте, ${displayName}`
    : user?.login
      ? `Здравствуйте, ${user.login}`
      : "Здравствуйте";

  const items = buildChecklist(checklist);
  const doneCount = items.filter((item) => item.done).length;

  const openChecklistItem = async (id: ChecklistItemId) => {
    setActionError(null);
    if (id === "client") {
      router.push("/client/new");
      return;
    }
    const active = clients.reduce<
      (typeof clients)[number] | undefined
    >((best, client) => {
      if (!best) return client;
      return client.updatedAt > best.updatedAt ? client : best;
    }, undefined);
    if (!active) return;
    if (id === "dossier") {
      router.push(`/dossier/${active.id}`);
      return;
    }
    if (id === "document") {
      try {
        const imported = await importDocument(active.id, null);
        if (!imported) return;
        router.push({
          pathname: "/import/[id]",
          params: { id: imported.id, from: "client", clientId: active.id },
        });
      } catch (cause) {
        setActionError(documentErrorMessage(cause));
      }
      return;
    }
    if (id === "run") {
      router.push({
        pathname: "/studio",
        params: { clientId: active.id },
      });
    }
  };

  return (
    <Screen>
      <View style={styles.wordmark}>
        <Wordmark size="sm" />
      </View>

      <View style={styles.header}>
        <Kicker>Главная</Kicker>
        <Heading>{greeting}</Heading>
        <Lead>
          Клиенты, досье и отчёты — всё в одном личном контуре на устройстве.
        </Lead>
      </View>

      {actionError ? (
        <View style={styles.notice}>
          <Notice tone="danger">{actionError}</Notice>
        </View>
      ) : null}

      <Panel style={styles.panel}>
        <View style={styles.profileRow}>
          <View style={styles.profileInfo}>
            <Kicker>Профиль</Kicker>
            <Text style={styles.profileName}>
              {displayName || "Не заполнен"}
            </Text>
            <Text style={styles.muted}>
              {role || "Сфера не указана"}
            </Text>
          </View>
          <Button
            title={profile ? "Изменить" : "Заполнить"}
            variant="secondary"
            small
            onPress={() => router.push("/settings")}
          />
        </View>
      </Panel>

      <Panel style={styles.panel}>
        <View style={styles.rowBetween}>
          <Kicker>Локальные данные</Kicker>
          <Badge
            label={encrypted ? "SQLCipher" : "Предпросмотр"}
            tone={encrypted ? "success" : "muted"}
          />
        </View>
        <Text style={styles.body}>
          Профиль, клиенты, досье и отчёты хранятся только на устройстве.
        </Text>
      </Panel>

      <View style={styles.checklist}>
        <View style={styles.rowBetween}>
          <Kicker>Первые шаги</Kicker>
          <Text style={styles.progressText}>
            {doneCount} из {items.length}
          </Text>
        </View>
        <Panel padded={false}>
          {items.map((item, index) => {
            const clickable = item.available && !item.done;
            return (
              <View key={item.id}>
                {index > 0 ? <Divider /> : null}
                <Pressable
                  disabled={!clickable}
                  onPress={() => void openChecklistItem(item.id)}
                  style={styles.checkRow}
                  accessibilityRole={clickable ? "button" : undefined}
                  accessibilityState={{ disabled: !clickable }}
                  accessibilityLabel={item.title}
                >
                  <View
                    style={[
                      styles.checkBox,
                      item.done && styles.checkBoxDone,
                    ]}
                  >
                    {item.done ? (
                      <Feather name="check" size={12} color={colors.accentInk} />
                    ) : null}
                  </View>
                  <Text
                    style={[
                      styles.checkTitle,
                      !item.available && !item.done && styles.checkTitlePending,
                      item.done && styles.checkTitleDone,
                    ]}
                  >
                    {item.title}
                  </Text>
                  {clickable ? (
                    <Feather
                      name="chevron-right"
                      size={16}
                      color={colors.muted}
                    />
                  ) : !item.available && !item.done ? (
                    <Text style={styles.when}>Скоро</Text>
                  ) : null}
                </Pressable>
              </View>
            );
          })}
        </Panel>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  wordmark: {
    marginBottom: spacing.md,
  },
  header: {
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  notice: {
    marginBottom: spacing.sm,
  },
  panel: {
    marginBottom: spacing.sm,
    gap: spacing.xs,
  },
  rowBetween: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  profileRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  profileInfo: {
    flex: 1,
    gap: 2,
  },
  profileName: {
    fontFamily: fonts.sans,
    fontSize: 17,
    fontWeight: "700",
    color: colors.ink,
  },
  muted: {
    fontFamily: fonts.sans,
    fontSize: 12,
    lineHeight: 17,
    color: colors.muted,
  },
  body: {
    fontFamily: fonts.sans,
    fontSize: 13,
    lineHeight: 18,
    color: colors.inkDim,
  },
  checklist: {
    marginTop: spacing.xs,
    gap: spacing.sm,
  },
  progressText: {
    fontFamily: fonts.mono,
    fontSize: 10,
    letterSpacing: 0.6,
    color: colors.muted,
  },
  checkRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
  },
  checkBox: {
    width: 18,
    height: 18,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    alignItems: "center",
    justifyContent: "center",
  },
  checkBoxDone: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  checkTitle: {
    flex: 1,
    fontFamily: fonts.sans,
    fontSize: 14,
    fontWeight: "600",
    color: colors.ink,
  },
  checkTitlePending: {
    color: colors.muted,
  },
  checkTitleDone: {
    color: colors.muted,
  },
  when: {
    fontFamily: fonts.mono,
    fontSize: 9,
    letterSpacing: 0.8,
    textTransform: "uppercase",
    color: colors.muted,
  },
});
