import React, { useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { setStringAsync } from "expo-clipboard";

import { Button } from "@/components/ui/Button";
import { Divider, Kicker, Notice, Panel } from "@/components/ui/Surface";
import { smmCalendar, type SavedReport, type SmmPublication } from "@/features/report-document";
import { colors, fonts, spacing } from "@/theme";

const TABS = [
  { id: "calendar", label: "Календарь" },
  { id: "review", label: "Проверка" },
  { id: "export", label: "Экспорт" },
] as const;

type Props = {
  report: SavedReport;
  saveChecks: (checked: number[]) => Promise<void>;
  exportPanel: React.ReactNode;
};

export function SmmReport({ report: { document, checked }, saveChecks, exportPanel }: Props) {
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("calendar");
  const [channel, setChannel] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [reviewError, setReviewError] = useState(false);
  const { publications, manualChecks } = document;
  const calendar = useMemo(() => smmCalendar(publications, channel), [publications, channel]);

  const toggleCheck = async (index: number) => {
    if (saving) return;
    const next = checked.includes(index) ? checked.filter((item) => item !== index) : [...checked, index];
    setSaving(true);
    setReviewError(false);
    try {
      await saveChecks(next);
    } catch {
      setReviewError(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={styles.workspace}>
      <View style={styles.tabs} accessibilityRole="tablist">
        {TABS.map(({ id, label }) => (
          <Pressable
            key={id}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === id }}
            onPress={() => setTab(id)}
            style={[styles.tab, tab === id && styles.tabSelected]}
          >
            <Text style={[styles.tabLabel, tab === id && styles.tabLabelSelected]}>{label}</Text>
          </Pressable>
        ))}
      </View>

      {tab === "calendar" ? (
        <>
          <Panel style={styles.overview}>
            <View style={styles.summary}>
              <Text style={styles.total}>{publications.length}</Text>
              <View style={styles.summaryText}>
                <Text style={styles.summaryTitle}>Публикации в плане</Text>
                {calendar.needsReview > 0 ? (
                  <Text style={styles.warning}>С пометками к проверке: {calendar.needsReview}</Text>
                ) : (
                  <Text style={styles.meta}>Тексты можно открыть и скопировать без сети</Text>
                )}
              </View>
            </View>
            {calendar.channels.length > 1 ? (
              <>
                <Divider />
                <View style={styles.inline}>
                  <Kicker>По площадкам</Kicker>
                  {channel !== null ? (
                    <Button title="Сбросить фильтр" variant="ghost" small onPress={() => setChannel(null)} />
                  ) : null}
                </View>
                <View style={styles.channelList}>
                  {calendar.channels.map(({ label, count }) => (
                    <Pressable
                      key={label}
                      accessibilityRole="button"
                      accessibilityLabel={label + " · " + count + " в плане"}
                      accessibilityState={{ selected: channel === label }}
                      onPress={() => setChannel(channel === label ? null : label)}
                      style={({ pressed }) => [
                        styles.channel,
                        channel === label && styles.channelSelected,
                        pressed && styles.pressed,
                      ]}
                    >
                      <View style={styles.inline}>
                        <Text style={styles.channelLabel}>{label}</Text>
                        <Text style={styles.count}>{count}</Text>
                      </View>
                      <View style={styles.track}>
                        <View style={[styles.bar, { width: `${100 * count / publications.length}%` }]} />
                      </View>
                    </Pressable>
                  ))}
                </View>
              </>
            ) : null}
          </Panel>
          {calendar.weeks.map(({ label, posts }) => (
            <View style={styles.week} key={label}>
              <View style={styles.inline}>
                <Text accessibilityRole="header" style={styles.sectionTitle}>{label}</Text>
                <Text style={styles.meta}>{posts.length} в плане</Text>
              </View>
              {posts.map((post) => (
                <PostCard
                  key={post.id}
                  post={post}
                  expanded={open === post.id}
                  onPress={() => setOpen(open === post.id ? null : post.id)}
                />
              ))}
            </View>
          ))}
        </>
      ) : null}

      {tab === "review" ? (
        <View style={styles.week}>
          <View style={styles.inline}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>Что проверить вручную</Text>
            <Text accessibilityLiveRegion="polite" style={styles.count}>{checked.length} из {manualChecks.length}</Text>
          </View>
          <Text style={styles.meta}>Отметки сохраняются на этом устройстве.</Text>
          {reviewError ? <Notice tone="danger">Не удалось сохранить отметку. Попробуйте ещё раз.</Notice> : null}
          <Panel padded={false}>
            {manualChecks.map((text: string, index: number) => {
              const done = checked.includes(index);
              return (
                <React.Fragment key={index}>
                  {index > 0 ? <Divider /> : null}
                  <Pressable
                    accessibilityRole="checkbox"
                    accessibilityLabel={text}
                    accessibilityState={{ checked: done, disabled: saving }}
                    disabled={saving}
                    onPress={() => void toggleCheck(index)}
                    style={({ pressed }) => [styles.check, pressed && styles.pressed]}
                  >
                    <Feather
                      name={done ? "check-square" : "square"}
                      size={19}
                      color={done ? colors.success : colors.muted}
                    />
                    <Text style={styles.checkLabel}>{text}</Text>
                  </Pressable>
                </React.Fragment>
              );
            })}
          </Panel>
        </View>
      ) : null}

      {tab === "export" ? exportPanel : null}
    </View>
  );
}

function PostCard({ post, expanded, onPress }: {
  post: SmmPublication;
  expanded: boolean;
  onPress: () => void;
}) {
  const [feedback, setFeedback] = useState<"copied" | "error" | null>(null);
  const copy = async () => {
    try {
      setFeedback(await setStringAsync(post.body) ? "copied" : "error");
    } catch {
      setFeedback("error");
    }
  };
  const date = post.day || "Без даты";
  const platform = post.platform || "Площадка не указана";

  return (
    <Panel padded={false}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`№${post.id} · ${date} · ${platform} · ${post.topic}`}
        accessibilityState={{ expanded }}
        onPress={() => {
          setFeedback(null);
          onPress();
        }}
        style={({ pressed }) => [styles.postHeader, pressed && styles.pressed]}
      >
        <View style={styles.postHeading}>
          <Text style={styles.postMeta}>№{post.id} · {date} · {platform}</Text>
          <Text style={styles.postTitle}>{post.topic}</Text>
          {post.rubric || post.format ? (
            <Text style={styles.meta}>{[post.rubric, post.format].filter(Boolean).join(" · ")}</Text>
          ) : null}
          {post.review.length > 0 ? <Text style={styles.warning}>Проверить перед публикацией</Text> : null}
        </View>
        <Feather name={expanded ? "chevron-up" : "chevron-down"} size={18} color={colors.inkDim} />
      </Pressable>
      {expanded ? (
        <>
          <Divider />
          <View style={styles.postContent}>
            {post.review.length > 0 ? (
              <Notice title="Требует проверки">{post.review.join("\n")}</Notice>
            ) : null}
            <Button variant="secondary" title="Скопировать текст" onPress={() => void copy()} />
            {feedback === "copied" ? (
              <Text accessibilityLiveRegion="polite" style={styles.copied}>Текст скопирован</Text>
            ) : feedback === "error" ? (
              <Notice tone="danger">Не удалось скопировать. Выделите текст ниже вручную.</Notice>
            ) : null}
            <Text selectable style={styles.postBody}>{post.body}</Text>
            {post.cta ? <Text style={styles.meta}>Действие по плану: {post.cta}</Text> : null}
          </View>
        </>
      ) : null}
    </Panel>
  );
}

const styles = StyleSheet.create({
  workspace: { gap: spacing.lg },
  tabs: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: colors.line },
  tab: { flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center", borderBottomWidth: 2, borderBottomColor: "transparent", paddingHorizontal: spacing.xs },
  tabSelected: { borderBottomColor: colors.accent, backgroundColor: colors.accentSoft },
  tabLabel: { fontFamily: fonts.sans, fontWeight: "600", fontSize: 13, color: colors.inkDim, textAlign: "center" },
  tabLabelSelected: { color: colors.ink },
  overview: { gap: spacing.md },
  summary: { flexDirection: "row", gap: spacing.md, alignItems: "center" },
  summaryText: { flex: 1, gap: spacing.xs },
  total: { fontFamily: fonts.mono, fontSize: 34, color: colors.accent, fontWeight: "700" },
  summaryTitle: { fontFamily: fonts.sans, fontWeight: "700", fontSize: 15, color: colors.ink },
  inline: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm },
  channelList: { gap: spacing.xs },
  channel: { gap: spacing.xs, padding: spacing.sm, borderWidth: 1, borderColor: "transparent", minHeight: 44 },
  channelSelected: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
  channelLabel: { flexShrink: 1, fontFamily: fonts.sans, fontSize: 13, color: colors.ink },
  count: { fontFamily: fonts.mono, fontSize: 12, color: colors.inkDim },
  track: { height: 4, backgroundColor: colors.line },
  bar: { height: 4, backgroundColor: colors.accent },
  week: { gap: spacing.sm },
  sectionTitle: { flexShrink: 1, fontFamily: fonts.sans, fontWeight: "700", fontSize: 16, color: colors.ink },
  meta: { fontFamily: fonts.sans, fontSize: 12, lineHeight: 17, color: colors.inkDim },
  postHeader: { flexDirection: "row", alignItems: "center", gap: spacing.sm, padding: spacing.md },
  postHeading: { flex: 1, gap: spacing.xs },
  postMeta: { fontFamily: fonts.mono, fontSize: 11, color: colors.inkDim },
  postTitle: { fontFamily: fonts.sans, fontWeight: "700", fontSize: 15, lineHeight: 20, color: colors.ink },
  warning: { fontFamily: fonts.sans, fontSize: 12, color: colors.accent },
  postContent: { gap: spacing.md, padding: spacing.md },
  postBody: { fontFamily: fonts.sans, fontSize: 15, lineHeight: 23, color: colors.ink },
  copied: { fontFamily: fonts.sans, fontSize: 12, color: colors.success },
  pressed: { backgroundColor: colors.panel2 },
  check: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm, padding: spacing.md, minHeight: 44 },
  checkLabel: { flex: 1, fontFamily: fonts.sans, fontSize: 14, lineHeight: 19, color: colors.ink },
});
