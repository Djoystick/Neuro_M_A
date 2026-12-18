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
          Личный контур Маркетолог.AI. Здесь появятся клиенты, досье и
          отчёты — всё на этом устройстве.
        </Lead>
      </View>

      <Panel style={styles.panel}>
        <View style={styles.rowBetween}>
          <Kicker>Профиль</Kicker>
          <View style={styles.dot} />
        </View>
        <Text style={styles.profileName}>
          {displayName || "Профиль не заполнен"}
        </Text>
        <Text style={styles.muted}>
          {role || "Сфера не указана"}
        </Text>
        <Button
          title="Настройки и безопасность"
          variant="secondary"
          onPress={() => router.push("/settings")}
          style={styles.panelButton}
        />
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
          База на устройстве готова. Профиль, досье и отчёты не уходят на
          сервер.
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
    marginBottom: spacing.xl,
  },
  header: {
    gap: spacing.sm,
    marginBottom: spacing.xl,
  },
  panel: {
    marginBottom: spacing.md,
    gap: spacing.sm,
  },
  rowBetween: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  dot: {
    width: 6,
    height: 6,
    backgroundColor: colors.accent,
  },
  profileName: {
    fontFamily: fonts.sans,
    fontSize: 19,
    fontWeight: "700",
    color: colors.ink,
  },
  muted: {
    fontFamily: fonts.sans,
    fontSize: 13,
    lineHeight: 19,
    color: colors.muted,
  },
  body: {
    fontFamily: fonts.sans,
    fontSize: 14,
    lineHeight: 21,
    color: colors.inkDim,
  },
  panelButton: {
    marginTop: spacing.sm,
  },
  roadmap: {
    marginTop: spacing.md,
    gap: spacing.md,
  },
  roadmapRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  roadmapText: {
    flex: 1,
    gap: 2,
  },
  roadmapTitle: {
    fontFamily: fonts.sans,
    fontSize: 15,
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
    marginVertical: spacing.lg,
  },
});
