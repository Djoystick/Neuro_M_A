import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View, type ScrollViewInstance, type ViewInstance } from "react-native";
import { Feather } from "@expo/vector-icons";
import { setStringAsync } from "expo-clipboard";

import { Button } from "@/components/ui/Button";
import { MarkdownText } from "@/components/MarkdownText";
import { Divider, Kicker, Notice, Panel } from "@/components/ui/Surface";
import { filterSmmPublications, smmCalendar, smmFilterValues, type SavedReport, type SmmPublication } from "@/features/report-document";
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
  scrollRef?: React.RefObject<ScrollViewInstance | null>;
};

export function SmmReport({ report: { document, checked }, saveChecks, exportPanel, scrollRef }: Props) {
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("calendar");
  const [channel, setChannel] = useState<string | null>(null);
  const [rubric, setRubric] = useState<string | null>(null);
  const [format, setFormat] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [reviewError, setReviewError] = useState(false);
  const [showMaterials, setShowMaterials] = useState(false);
  const [pendingPost, setPendingPost] = useState<number | null>(null);
  const postRefs = useRef<Record<number, ViewInstance | null>>({});
  const { publications, manualChecks, brief } = document;
  const filterValues = useMemo(() => smmFilterValues(publications), [publications]);
  const filtered = useMemo(() => filterSmmPublications(publications, { platform: channel, rubric, format }), [publications, channel, rubric, format]);
  const calendar = useMemo(() => smmCalendar(filtered, null), [filtered]);
  const allCalendar = useMemo(() => smmCalendar(publications, null), [publications]);
  const nextPost = publications.find((post) => post.review.length > 0) ?? publications[0];

  const scrollToPost = useCallback((id: number, onDone?: () => void) => {
    const target = postRefs.current[id];
    const scroll = scrollRef?.current;
    const relativeTo = scroll?.getInnerViewRef();
    if (!target || !scroll || !relativeTo) return;
    target.measureLayout(
      relativeTo,
      (_left, top) => {
        scroll.scrollTo({ y: Math.max(0, top - spacing.md), animated: true });
        onDone?.();
      },
      () => {},
    );
  }, [scrollRef]);

  const jumpToPost = useCallback((id: number) => {
    const visibleInCalendar = tab === "calendar" && open === id
      && channel === null && rubric === null && format === null;
    setChannel(null);
    setRubric(null);
    setFormat(null);
    setTab("calendar");
    setOpen(id);
    if (visibleInCalendar) {
      requestAnimationFrame(() => scrollToPost(id));
    } else {
      setPendingPost(id);
    }
  }, [tab, open, channel, rubric, format, scrollToPost]);

  const handlePostLayout = useCallback((id: number) => {
    if (pendingPost !== id) return;
    setPendingPost(null);
    scrollToPost(id);
  }, [pendingPost, scrollToPost]);

  useEffect(() => {
    if (tab !== "calendar" || pendingPost == null) return;
    const target = pendingPost;
    const timer = setTimeout(() => {
      scrollToPost(target, () => setPendingPost((current) => current === target ? null : current));
    }, 80);
    return () => clearTimeout(timer);
  }, [tab, pendingPost, scrollToPost]);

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
            onPress={() => { setTab(id); setPendingPost(null); }}
            style={[styles.tab, tab === id && styles.tabSelected]}
          >
            <Text style={[styles.tabLabel, tab === id && styles.tabLabelSelected]}>{label}</Text>
          </Pressable>
        ))}
      </View>

      {tab === "calendar" ? (
        <>
          <Panel style={styles.overview}>
            <Kicker>Цель</Kicker>
            <Text style={styles.summaryTitle}>{brief ? (brief.goal.trim() || "Цель не указана") : "Цель не указана"}</Text>
            <View style={styles.summary}>
              <Text style={styles.total}>{publications.length}</Text>
              <View style={styles.summaryText}>
                <Text style={styles.summaryTitle}>{postsPhrase(publications.length)} · {weeksPhrase(allCalendar.weeks.length)}</Text>
                <Text style={styles.meta}>
                  {allCalendar.needsReview > 0
                    ? `${allCalendar.needsReview} с пометками · ${allCalendar.withoutReviewFlags} без пометок`
                    : "Пометок к проверке нет · факты всё равно нужно сверить"}
                </Text>
              </View>
            </View>
            {nextPost ? (
              <Pressable accessibilityRole="button" onPress={() => jumpToPost(nextPost.id)}>
                <Text style={styles.link}>Открыть пост для проверки: №{nextPost.id} · {nextPost.topic}</Text>
              </Pressable>
            ) : null}
            {brief ? (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: showMaterials }}
                onPress={() => setShowMaterials((value) => !value)}
                style={styles.materialsToggle}
              >
                <Text style={styles.materialsLink}>Материалы задания{brief.sources.length ? ` · ${brief.sources.length}` : ""}</Text>
                <Feather name={showMaterials ? "chevron-up" : "chevron-down"} size={16} color={colors.accent} />
              </Pressable>
            ) : null}
            {showMaterials && brief ? (
              <View style={styles.materials}>
                {brief.notes.trim() ? <Text style={styles.meta}>{brief.notes.trim()}</Text> : null}
                {brief.sources.length ? brief.sources.map((source, index) => (
                  <Text key={`${source.kind}-${index}`} style={styles.meta}>
                    {sourceKindLabel(source.kind)}: {source.label}{source.url ? ` · ${source.url}` : ""}
                  </Text>
                )) : <Text style={styles.warning}>Источники не указаны.</Text>}
                <Text style={styles.meta}>Источники относятся ко всему заданию, а не подтверждают каждый факт.</Text>
              </View>
            ) : null}
            {(filterValues.rubrics.length > 1 || filterValues.formats.length > 1) ? (
              <View style={styles.filters}>
                {filterValues.rubrics.length > 1 ? <FilterRow title="Рубрика" values={filterValues.rubrics} selected={rubric} onSelect={setRubric} /> : null}
                {filterValues.formats.length > 1 ? <FilterRow title="Формат" values={filterValues.formats} selected={format} onSelect={setFormat} /> : null}
              </View>
            ) : null}
            {calendar.weeks.length === 0 ? <Text style={styles.meta}>Нет публикаций для выбранных фильтров.</Text> : null}
            {filterValues.platforms.length > 1 ? (
              <>
                <Divider />
                <View style={styles.inline}>
                  <Kicker>По площадкам</Kicker>
                  {channel !== null ? <Button title="Сбросить фильтр" variant="ghost" small onPress={() => setChannel(null)} /> : null}
                </View>
                <View style={styles.channelList}>
                  {allCalendar.channels.map(({ label, count }) => {
                    const percent = publications.length ? Math.round((count / publications.length) * 100) : 0;
                    const barWidth = `${Math.max(8, percent)}%` as `${number}%`;
                    return (
                      <Pressable
                        key={label}
                        accessibilityRole="button"
                        accessibilityLabel={`${label} · ${count} публикаций, ${percent}%`}
                        accessibilityState={{ selected: channel === label }}
                        onPress={() => setChannel(channel === label ? null : label)}
                        style={({ pressed }) => [styles.channel, channel === label && styles.channelSelected, pressed && styles.pressed]}
                      >
                        <View style={styles.inline}>
                          <Text style={styles.channelLabel}>{label}</Text>
                          <Text style={styles.count}>{count} · {percent}%</Text>
                        </View>
                        <View style={styles.track}><View style={[styles.bar, { width: barWidth }]} /></View>
                      </Pressable>
                    );
                  })}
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
                <View
                  key={post.id}
                  ref={(node) => {
                    if (node) postRefs.current[post.id] = node;
                    else delete postRefs.current[post.id];
                  }}
                  onLayout={() => handlePostLayout(post.id)}
                  collapsable={false}
                >
                  <PostCard
                    post={post}
                    expanded={open === post.id}
                    onPress={() => setOpen(open === post.id ? null : post.id)}
                  />
                </View>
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
          {publications.some((post) => post.review.length > 0) ? (
            <View style={styles.reviewQueue}>
              <Kicker>Очередь постов к проверке</Kicker>
              {publications.filter((post) => post.review.length > 0).map((post) => (
                <Pressable key={post.id} accessibilityRole="button" onPress={() => jumpToPost(post.id)} style={styles.queueItem}>
                  <Text style={styles.status}>Пост №{post.id} · {post.platform} · {post.topic}</Text>
                  <Text style={styles.meta}>{post.review.join(" · ")}</Text>
                </Pressable>
              ))}
            </View>
          ) : <Text style={styles.meta}>Постов с пометками к проверке нет; это не означает фактологическую проверку.</Text>}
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

function readablePostBody(body: string): string {
  return body
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/blockquote)\b[^>]*>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "• ")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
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
            <Text style={styles.status}>{post.review.length > 0 ? "Готовый текст · требует проверки" : "Готовый текст · факты нужно сверить"}</Text>
        </View>
        <Feather name={expanded ? "chevron-up" : "chevron-down"} size={18} color={colors.inkDim} />
      </Pressable>
      {expanded ? (
        <>
          <Divider />
          <View style={styles.postContent}>
            <Text style={styles.warning}>Готовый текст для публикации. Сверьте факты и внесите правки перед размещением.</Text>
            {post.review.length > 0 ? (
              <Notice title="Требует проверки">{post.review.join("\n")}</Notice>
            ) : <Text style={styles.meta}>Пометок нет; это не подтверждает факты в тексте.</Text>}
            <Button variant="secondary" title="Скопировать текст" onPress={() => void copy()} />
            {feedback === "copied" ? (
              <Text accessibilityLiveRegion="polite" style={styles.copied}>Текст скопирован</Text>
            ) : feedback === "error" ? (
              <Notice tone="danger">Не удалось скопировать. Выделите текст ниже вручную.</Notice>
            ) : null}
            <MarkdownText selectable>{readablePostBody(post.body)}</MarkdownText>
            {post.cta ? <Text style={styles.cta}>CTA по плану: {post.cta}</Text> : null}
          </View>
        </>
      ) : null}
    </Panel>
  );
}

const SOURCE_KIND_LABELS: Record<string, string> = {
  dossier: "Досье клиента",
  page: "Страница сайта",
  search: "Поисковый фрагмент",
  vk: "Публикации ВКонтакте",
};

function sourceKindLabel(kind: string): string {
  return SOURCE_KIND_LABELS[kind] ?? kind;
}

function postsPhrase(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  const word = mod10 === 1 && mod100 !== 11 ? "публикация"
    : mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14) ? "публикации" : "публикаций";
  return `${count} ${word}`;
}

function weeksPhrase(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  const word = mod10 === 1 && mod100 !== 11 ? "неделя"
    : mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14) ? "недели" : "недель";
  return `${count} ${word}`;
}

function FilterRow({ title, values, selected, onSelect }: {
  title: string;
  values: string[];
  selected: string | null;
  onSelect: (value: string | null) => void;
}) {
  return (
    <View style={styles.filterRow}>
      <Text style={styles.meta}>{title}</Text>
      <View style={styles.filterOptions}>
        {[{ value: null, label: "Все" }, ...values.map((value) => ({ value, label: value }))].map(({ value, label }) => (
          <Pressable key={label} accessibilityRole="button" accessibilityState={{ selected: selected === value }} onPress={() => onSelect(selected === value ? null : value)} style={[styles.filter, selected === value && styles.channelSelected]}>
            <Text style={styles.meta}>{label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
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
  materialsToggle: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm, minHeight: 40, borderTopWidth: 1, borderTopColor: colors.line, paddingTop: spacing.sm },
  materialsLink: { fontFamily: fonts.sans, fontSize: 13, fontWeight: "700", color: colors.accent },
  materials: { gap: spacing.xs, padding: spacing.sm, backgroundColor: colors.panel2 },
  filters: { gap: spacing.sm },
  filterRow: { gap: spacing.xs },
  filterOptions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
  filter: { minHeight: 36, justifyContent: "center", paddingHorizontal: spacing.sm, borderWidth: 1, borderColor: colors.line },
  link: { fontFamily: fonts.sans, fontSize: 13, fontWeight: "700", color: colors.accent },
  status: { fontFamily: fonts.sans, fontSize: 12, fontWeight: "700", color: colors.inkDim },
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
  reviewQueue: { gap: spacing.xs },
  queueItem: { gap: spacing.xs, padding: spacing.sm, borderWidth: 1, borderColor: colors.line },
  sectionTitle: { flexShrink: 1, fontFamily: fonts.sans, fontWeight: "700", fontSize: 16, color: colors.ink },
  meta: { fontFamily: fonts.sans, fontSize: 12, lineHeight: 17, color: colors.inkDim },
  postHeader: { flexDirection: "row", alignItems: "center", gap: spacing.sm, padding: spacing.md },
  postHeading: { flex: 1, gap: spacing.xs },
  postMeta: { fontFamily: fonts.mono, fontSize: 11, color: colors.inkDim },
  postTitle: { fontFamily: fonts.sans, fontWeight: "700", fontSize: 15, lineHeight: 20, color: colors.ink },
  warning: { fontFamily: fonts.sans, fontSize: 12, color: colors.accent },
  cta: { fontFamily: fonts.sans, fontSize: 13, lineHeight: 19, fontWeight: "600", color: colors.ink },
  postContent: { gap: spacing.md, padding: spacing.md },
  postBody: { fontFamily: fonts.sans, fontSize: 15, lineHeight: 23, color: colors.ink },
  copied: { fontFamily: fonts.sans, fontSize: 12, color: colors.success },
  pressed: { backgroundColor: colors.panel2 },
  check: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm, padding: spacing.md, minHeight: 44 },
  checkLabel: { flex: 1, fontFamily: fonts.sans, fontSize: 14, lineHeight: 19, color: colors.ink },
});
