import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";

import { useAuth } from "@/auth/AuthProvider";
import { Button } from "@/components/ui/Button";
import { Screen } from "@/components/ui/Screen";
import { Badge, Heading, Kicker, Lead, Panel } from "@/components/ui/Surface";
import { Wordmark } from "@/components/ui/Wordmark";
import { useLocalData } from "@/db/LocalDataProvider";
import { colors, fonts, spacing } from "@/theme";

const ROADMAP = [
  {
    title: "Клиенты",
    description: "Дерево клиентов и проектов, карточка и досье.",
    when: "Следующий этап",
  },
  {
    title: "Прогоны",
    description: "Команда мини-агентов и готовые отчёты по задачам.",
    when: "После клиентов",
  },
  {
    title: "Импорт",
    description: "Документы HTML, Excel и Word — в структуру досье.",
    when: "В плане",
  },
];

export default function HomeScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const { profile, encrypted } = useLocalData();

  const displayName = profile?.displayName?.trim();
  const role = profile?.role?.trim();
  const greeting = displayName
    ? `Здравствуйте, ${displayName}`
    : user?.login
      ? `Здравствуйте, ${user.login}`
      : "Здравствуйте";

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
          Профиль, досье и отчёты хранятся только на устройстве.
        </Text>
      </Panel>

      <View style={styles.roadmap}>
        <Kicker>Дальше</Kicker>
        <Panel>
          {ROADMAP.map((item, index) => (
            <View key={item.title}>
              {index > 0 ? <View style={styles.divider} /> : null}
              <View style={styles.roadmapRow}>
                <View style={styles.roadmapText}>
                  <Text style={styles.roadmapTitle}>{item.title}</Text>
                  <Text style={styles.muted}>{item.description}</Text>
                </View>
                <Text style={styles.when}>{item.when}</Text>
              </View>
            </View>
          ))}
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
  roadmap: {
    marginTop: spacing.xs,
    gap: spacing.sm,
  },
  roadmapRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  roadmapText: {
    flex: 1,
    gap: 1,
  },
  roadmapTitle: {
    fontFamily: fonts.sans,
    fontSize: 14,
    fontWeight: "700",
    color: colors.ink,
  },
  when: {
    fontFamily: fonts.mono,
    fontSize: 9,
    letterSpacing: 0.8,
    textTransform: "uppercase",
    color: colors.muted,
    marginTop: 2,
  },
  divider: {
    height: 1,
    backgroundColor: colors.line,
    marginVertical: spacing.sm,
  },
});
