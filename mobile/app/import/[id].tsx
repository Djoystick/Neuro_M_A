import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";

import { BackButton } from "@/components/ui/BackButton";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { LoadingScreen } from "@/components/ui/LoadingScreen";
import { Screen } from "@/components/ui/Screen";
import { Heading, Kicker, Notice, Panel } from "@/components/ui/Surface";
import { useLocalData } from "@/db/LocalDataProvider";
import {
  blockKindLabel,
  documentErrorMessage,
  formatBytes,
  formatLabel,
  type DocumentBlock,
  type LocalImportedDocument,
} from "@/features/documents";
import { colors, fonts, radius, spacing } from "@/theme";
import { TourTarget } from "@/tour/TourTarget";

const PREVIEW_TEXT_LIMIT = 900;

function param(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

function clampText(text: string, limit = PREVIEW_TEXT_LIMIT): string {
  if (text.length <= limit) return text;
  return `${text.slice(0, limit).trimEnd()}…`;
}

function TablePreview({ rows }: { rows: string[][] }) {
  const columns = Math.max(1, ...rows.map((row) => row.length));
  const visibleRows = rows.slice(0, 6);
  const visibleColumns = Math.min(columns, 6);
  const hiddenRows = rows.length - visibleRows.length;
  if (rows.length === 0) {
    return <Text style={styles.blockEmpty}>Пустая таблица</Text>;
  }
  return (
    <View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.tableScroll}
      >
        <View style={styles.table}>
          {visibleRows.map((row, rowIndex) => (
            <View
              key={rowIndex}
              style={[styles.tableRow, rowIndex === 0 && styles.tableRowHead]}
            >
              {Array.from({ length: visibleColumns }, (_, columnIndex) => (
                <Text
                  key={columnIndex}
                  style={[
                    styles.tableCell,
                    rowIndex === 0 && styles.tableCellHead,
                  ]}
                  numberOfLines={3}
                >
                  {clampText(row[columnIndex] ?? "", 140) || "—"}
                </Text>
              ))}
            </View>
          ))}
        </View>
      </ScrollView>
      {hiddenRows > 0 || columns > visibleColumns ? (
        <Text style={styles.blockMore}>
          {[
            hiddenRows > 0 ? `ещё ${hiddenRows} строк` : null,
            columns > visibleColumns ? `ещё ${columns - visibleColumns} столбцов` : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </Text>
      ) : null}
    </View>
  );
}

function BlockPreview({ block }: { block: DocumentBlock }) {
  switch (block.kind) {
    case "heading":
      return (
        <Text
          style={[
            styles.blockHeading,
            block.level <= 1 ? styles.blockHeadingH1 : null,
          ]}
        >
          {clampText(block.text)}
        </Text>
      );
    case "paragraph":
      return <Text style={styles.blockParagraph}>{clampText(block.text)}</Text>;
    case "list": {
      const visible = block.items.slice(0, 8);
      const hidden = block.items.length - visible.length;
      return (
        <View style={styles.list}>
          {visible.map((item, index) => (
            <View key={index} style={styles.listItem}>
              <Text style={styles.listMarker}>
                {block.ordered ? `${index + 1}.` : "·"}
              </Text>
              <Text style={styles.listText}>{clampText(item, 260)}</Text>
            </View>
          ))}
          {hidden > 0 ? (
            <Text style={styles.blockMore}>ещё {hidden} пунктов</Text>
          ) : null}
        </View>
      );
    }
    case "table":
      return <TablePreview rows={block.rows} />;
    case "sheet":
      return <TablePreview rows={block.rows} />;
  }
}

export default function DocumentPreviewScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    id: string;
    from?: string;
    clientId?: string;
    projectId?: string;
  }>();
  const documentId = param(params.id);
  const from = param(params.from);
  const clientId = param(params.clientId);
  const projectId = param(params.projectId);

  const { getDocument, saveDocumentExclusions } = useLocalData();
  const [document, setDocument] = useState<LocalImportedDocument | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [excluded, setExcluded] = useState<string[]>([]);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!documentId) {
      setLoadError("Документ не найден");
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const loaded = await getDocument(documentId);
      if (!loaded) {
        setLoadError("Документ не найден");
      } else {
        setDocument(loaded);
        setExcluded(loaded.excludedBlockIds);
      }
    } catch (cause) {
      setLoadError(documentErrorMessage(cause));
    } finally {
      setLoading(false);
    }
  }, [documentId, getDocument]);

  useEffect(() => {
    void load();
  }, [load]);

  const initialExcluded = document?.excludedBlockIds ?? [];
  const dirty = useMemo(() => {
    if (excluded.length !== initialExcluded.length) return true;
    const initialSet = new Set(initialExcluded);
    return excluded.some((id) => !initialSet.has(id));
  }, [excluded, initialExcluded]);

  const toggleBlock = (blockId: string) => {
    setSaved(false);
    setSaveError(null);
    setExcluded((previous) =>
      previous.includes(blockId)
        ? previous.filter((id) => id !== blockId)
        : [...previous, blockId],
    );
  };

  const persist = async (): Promise<boolean> => {
    if (!document) return false;
    if (!dirty) return true;
    setBusy(true);
    setSaveError(null);
    try {
      await saveDocumentExclusions(document.id, excluded);
      setDocument({ ...document, excludedBlockIds: excluded });
      setSaved(true);
      return true;
    } catch (cause) {
      setSaveError(documentErrorMessage(cause));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const goBack = () => {
    if (from === "onboarding") {
      router.replace("/onboarding");
      return;
    }
    if (from === "project" && projectId) {
      router.replace(`/project/${projectId}`);
      return;
    }
    if (from === "client" && clientId) {
      router.replace(`/client/${clientId}`);
      return;
    }
    if (router.canGoBack()) router.back();
    else router.replace("/clients");
  };

  const finish = async () => {
    const ok = await persist();
    if (ok) goBack();
  };
  const openDossier = async () => {
    if (!document) return;
    const remaining = document.document.blocks.filter(
      (block) => !excluded.includes(block.id),
    ).length;
    if (remaining === 0) {
      setSaveError("Оставьте хотя бы один блок для разбора в досье");
      return;
    }
    const ok = await persist();
    if (!ok) return;
    const linkedClientId = document.clientId ?? clientId;
    if (linkedClientId) {
      router.push({
        pathname: "/dossier/[id]",
        params: {
          id: linkedClientId,
          documentId: document.id,
        },
      });
      return;
    }
    router.push({
      pathname: "/client/new",
      params: {
        documentId: document.id,
        ...(from === "onboarding" ? { onboarding: "1" } : {}),
      },
    });
  };

  if (loading) {
    return <LoadingScreen label="Открываем документ" />;
  }

  if (loadError || !document) {
    return (
      <Screen>
        <BackButton label="Назад" onPress={goBack} />
        <EmptyState
          icon="alert-circle"
          title="Не удалось открыть документ"
          description={loadError ?? "Документ не найден"}
          action={<Button title="Повторить" onPress={() => void load()} />}
        />
      </Screen>
    );
  }

  const source = document.document;
  const excludedSet = new Set(excluded);
  const includedCount = source.blocks.filter(
    (block) => !excludedSet.has(block.id),
  ).length;
  const metadata = source.metadata ?? { sheets: [] };
  const metaLine = [
    formatLabel(source.format),
    formatBytes(source.sizeBytes),
    `${source.stats.blocks} блоков`,
    `${source.stats.chars.toLocaleString("ru-RU")} символов`,
  ].join(" · ");
  const extraMeta = [
    source.title && source.title !== document.fileName
      ? source.title
      : null,
    metadata.author ? `Автор: ${metadata.author}` : null,
    metadata.createdAt
      ? `Создан: ${new Date(metadata.createdAt).toLocaleDateString("ru-RU")}`
      : null,
    metadata.sheets && metadata.sheets.length > 0
      ? `Листы: ${metadata.sheets.join(", ")}`
      : null,
  ].filter(Boolean) as string[];

  return (
    <Screen
      footer={
        <View style={styles.footer}>
          {saveError ? <Notice tone="danger">{saveError}</Notice> : null}
          {saved && !dirty ? (
            <Notice tone="success">
              Выбор сохранён. В досье войдут {includedCount} из{" "}
              {source.blocks.length} блоков.
            </Notice>
          ) : null}
          {from === "onboarding" ? (
            <Button
              title="Разобрать в досье"
              onPress={() => void openDossier()}
              loading={busy}
              disabled={busy}
              testID="document-dossier"
            />
          ) : (
            <>
              <Button
                title="Сохранить и продолжить"
                onPress={() => void finish()}
                loading={busy}
                disabled={busy}
                testID="document-save"
              />
              <Button
                title="Разобрать в досье"
                variant="secondary"
                onPress={() => void openDossier()}
                loading={busy}
                disabled={busy}
                testID="document-dossier"
              />
            </>
          )}
          {dirty ? (
            <Button
              title="Отменить изменения"
              variant="ghost"
              onPress={() => {
                setExcluded(initialExcluded);
                setSaveError(null);
                setSaved(false);
              }}
              disabled={busy}
            />
          ) : null}
        </View>
      }
    >
      <BackButton label="Назад" onPress={goBack} />

      <TourTarget id="document-header">
        <View style={styles.header}>
          <Kicker>Что прочитано</Kicker>
          <Heading>{document.fileName}</Heading>
          <Text style={styles.meta}>{metaLine}</Text>
        </View>
      </TourTarget>

      {extraMeta.length > 0 ? (
        <View style={styles.metaList}>
          {extraMeta.map((line) => (
            <Text key={line} style={styles.metaItem}>
              {line}
            </Text>
          ))}
        </View>
      ) : null}

      {document.sha256 ? (
        <Text style={styles.hash}>SHA-256 · {document.sha256.slice(0, 16)}…</Text>
      ) : null}

      {source.truncated ? (
        <View style={styles.notice}>
          <Notice tone="warning" title="Документ обрезан">
            Файл слишком большой для полного разбора. В досье попадёт только
            прочитанная часть.
          </Notice>
        </View>
      ) : null}

      {source.warnings.map((warning) => (
        <View key={warning} style={styles.notice}>
          <Notice tone="warning" title="Замечание парсера">
            {warning}
          </Notice>
        </View>
      ))}

      <Panel style={styles.summary}>
        <Text style={styles.summaryText}>
          Отключите блоки и листы, которые не нужны для досье. Сейчас выбрано{" "}
          {includedCount} из {source.blocks.length}.
        </Text>
      </Panel>

      {source.blocks.length === 0 ? (
        <EmptyState
          icon="file-text"
          title="В документе не найден текст"
          description="Проверьте, что файл не пустой и не состоит только из изображений."
        />
      ) : (
        <View style={styles.blocks}>
          {source.blocks.map((block) => {
            const isExcluded = excludedSet.has(block.id);
            const meta =
              block.kind === "heading"
                ? `H${block.level}`
                : block.kind === "paragraph"
                  ? `${block.text.length} симв.`
                  : block.kind === "list"
                    ? `${block.items.length} пункт.`
                    : `${block.rows.length} строк`;
            return (
              <Pressable
                key={block.id}
                onPress={() => toggleBlock(block.id)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: !isExcluded }}
                accessibilityLabel={`${blockKindLabel(block)}. ${
                  isExcluded ? "Исключён из досье" : "Включён в досье"
                }`}
                style={({ pressed }) => [
                  styles.block,
                  isExcluded && styles.blockExcluded,
                  pressed && styles.blockPressed,
                ]}
              >
                <View style={styles.blockHead}>
                  <View
                    style={[
                      styles.checkbox,
                      !isExcluded && styles.checkboxChecked,
                    ]}
                  >
                    {!isExcluded ? (
                      <Feather name="check" size={12} color={colors.accentInk} />
                    ) : null}
                  </View>
                  <Text style={styles.blockKind}>{blockKindLabel(block)}</Text>
                  <Text style={styles.blockMeta}>{meta}</Text>
                </View>
                <View style={isExcluded ? styles.blockBodyOff : undefined}>
                  <BlockPreview block={block} />
                </View>
              </Pressable>
            );
          })}
        </View>
      )}

      {source.blocks.length > 0 ? (
        <Text style={styles.footnote}>
          Нажмите на карточку, чтобы включить или исключить блок.
        </Text>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  footer: {
    gap: spacing.sm,
  },
  header: {
    gap: spacing.xs,
    marginTop: spacing.sm,
  },
  meta: {
    fontFamily: fonts.mono,
    fontSize: 10,
    lineHeight: 15,
    letterSpacing: 0.4,
    color: colors.muted,
  },
  metaList: {
    marginTop: spacing.sm,
    gap: 2,
  },
  metaItem: {
    fontFamily: fonts.sans,
    fontSize: 12,
    lineHeight: 17,
    color: colors.inkDim,
  },
  hash: {
    marginTop: spacing.sm,
    fontFamily: fonts.mono,
    fontSize: 9,
    letterSpacing: 0.4,
    color: colors.muted,
  },
  notice: {
    marginTop: spacing.sm,
  },
  summary: {
    marginTop: spacing.md,
    marginBottom: spacing.md,
  },
  summaryText: {
    fontFamily: fonts.sans,
    fontSize: 12,
    lineHeight: 18,
    color: colors.inkDim,
  },
  blocks: {
    gap: spacing.sm,
  },
  block: {
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.md,
    backgroundColor: colors.panel,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  blockExcluded: {
    opacity: 0.52,
    borderColor: colors.line,
    backgroundColor: colors.bg,
  },
  blockPressed: {
    borderColor: colors.lineStrong,
  },
  blockHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  checkbox: {
    width: 18,
    height: 18,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    alignItems: "center",
    justifyContent: "center",
  },
  checkboxChecked: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  blockKind: {
    flex: 1,
    fontFamily: fonts.mono,
    fontSize: 9,
    letterSpacing: 1.1,
    textTransform: "uppercase",
    color: colors.accent,
  },
  blockMeta: {
    fontFamily: fonts.mono,
    fontSize: 9,
    color: colors.muted,
  },
  blockBodyOff: {
    opacity: 0.8,
  },
  blockHeading: {
    fontFamily: fonts.sans,
    fontSize: 15,
    lineHeight: 21,
    fontWeight: "700",
    color: colors.ink,
  },
  blockHeadingH1: {
    fontSize: 18,
    lineHeight: 24,
  },
  blockParagraph: {
    fontFamily: fonts.sans,
    fontSize: 13,
    lineHeight: 19,
    color: colors.inkDim,
  },
  blockEmpty: {
    fontFamily: fonts.sans,
    fontSize: 12,
    color: colors.muted,
  },
  blockMore: {
    marginTop: spacing.xs,
    fontFamily: fonts.mono,
    fontSize: 9,
    letterSpacing: 0.4,
    color: colors.muted,
  },
  list: {
    gap: spacing.xs,
  },
  listItem: {
    flexDirection: "row",
    gap: spacing.sm,
    alignItems: "flex-start",
  },
  listMarker: {
    fontFamily: fonts.mono,
    fontSize: 11,
    color: colors.accent,
    minWidth: 16,
  },
  listText: {
    flex: 1,
    fontFamily: fonts.sans,
    fontSize: 13,
    lineHeight: 19,
    color: colors.inkDim,
  },
  tableScroll: {
    marginHorizontal: -spacing.sm,
  },
  table: {
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.sm,
    marginHorizontal: spacing.sm,
  },
  tableRow: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  tableRowHead: {
    backgroundColor: colors.panel2,
  },
  tableCell: {
    width: 120,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.sm,
    borderRightWidth: 1,
    borderRightColor: colors.line,
    fontFamily: fonts.sans,
    fontSize: 11,
    lineHeight: 15,
    color: colors.inkDim,
  },
  tableCellHead: {
    fontFamily: fonts.mono,
    fontSize: 9,
    letterSpacing: 0.5,
    color: colors.ink,
  },
  footnote: {
    marginTop: spacing.md,
    fontFamily: fonts.sans,
    fontSize: 11,
    lineHeight: 16,
    color: colors.muted,
  },
});
