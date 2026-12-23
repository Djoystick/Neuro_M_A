import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { colors, fonts, spacing } from "@/theme";

type Props = { children: string; selectable?: boolean };

type InlinePart = { text: string; style?: "bold" | "italic" | "code" };

function inlineParts(value: string): InlinePart[] {
  const parts: InlinePart[] = [];
  const pattern = /(\*\*[^*]+\*\*|__[^_]+__|\*[^*]+\*|_[^_]+_|\`[^\`]+\`)/g;
  let cursor = 0;
  for (const match of value.matchAll(pattern)) {
    const start = match.index ?? cursor;
    if (start > cursor) parts.push({ text: value.slice(cursor, start) });
    const token = match[0];
    const code = token.startsWith("\`");
    const bold = token.startsWith("**") || token.startsWith("__");
    parts.push({
      text: token.slice(code ? 1 : 2, code ? -1 : -2),
      style: code ? "code" : bold ? "bold" : "italic",
    });
    cursor = start + token.length;
  }
  if (cursor < value.length) parts.push({ text: value.slice(cursor) });
  return parts.length ? parts : [{ text: value }];
}

function InlineText({ value, selectable, style }: { value: string; selectable?: boolean; style?: object }) {
  return (
    <Text selectable={selectable} style={style}>
      {inlineParts(value).map((part, index) => (
        <Text key={index} style={part.style ? styles[part.style] : undefined}>
          {part.text}
        </Text>
      ))}
    </Text>
  );
}

function isTableSeparator(line: string): boolean {
  return line.includes("|") && /^[\s|:\-]+$/.test(line);
}

export function MarkdownText({ children, selectable = false }: Props) {
  const lines = children.replace(/\r\n/g, "\n").split("\n");
  const rows: React.ReactNode[] = [];
  let table: string[][] = [];

  const flushTable = () => {
    if (!table.length) return;
    const columns = Math.max(1, ...table.map((cells) => cells.length));
    const normalized = table.map((cells) =>
      Array.from({ length: columns }, (_, index) => cells[index] ?? ""),
    );
    const header = normalized[0];
    const records = normalized.slice(1);

    // Широкие таблицы на телефоне превращаются в карточки записей:
    // колонки не сжимаются до нескольких символов и остаются читаемыми.
    if (columns > 3 && records.length > 0) {
      rows.push(
        <View key={`table-${rows.length}`} style={styles.records}>
          {records.map((cells, rowIndex) => (
            <View key={rowIndex} style={styles.record}>
              {cells.map((cell, cellIndex) =>
                cell ? (
                  <View key={cellIndex} style={styles.recordField}>
                    {header[cellIndex] ? (
                      <Text style={styles.recordLabel}>{header[cellIndex]}</Text>
                    ) : null}
                    <View style={styles.recordValue}>
                      <InlineText value={cell} selectable={selectable} style={styles.body} />
                    </View>
                  </View>
                ) : null,
              )}
            </View>
          ))}
        </View>,
      );
      table = [];
      return;
    }

    rows.push(
      <View key={`table-${rows.length}`} style={styles.table}>
        {normalized.map((cells, rowIndex) => (
          <View
            key={rowIndex}
            style={[
              styles.tableRow,
              rowIndex === 0 && styles.tableHead,
              rowIndex === normalized.length - 1 && styles.tableRowLast,
            ]}
          >
            {cells.map((cell, cellIndex) => (
              <View
                key={cellIndex}
                style={[
                  styles.tableCell,
                  cellIndex === columns - 1 && styles.tableCellLast,
                ]}
              >
                <InlineText
                  value={cell}
                  selectable={selectable}
                  style={rowIndex === 0 ? styles.tableHeadText : styles.body}
                />
              </View>
            ))}
          </View>
        ))}
      </View>,
    );
    table = [];
  };

  lines.forEach((raw, index) => {
    const line = raw.trim();
    if (!line) {
      flushTable();
      rows.push(<View key={`gap-${index}`} style={styles.gap} />);
      return;
    }
    if (isTableSeparator(line)) return;
    if (line.startsWith("|") && line.endsWith("|") && line.length > 2) {
      table.push(line.slice(1, -1).split("|").map((cell) => cell.trim()));
      return;
    }
    flushTable();

    const heading = line.match(/^(#{1,4})\s+(.+)$/);
    const bullet = line.match(/^[-*+•]\s+(.+)$/);
    const numbered = line.match(/^(\d+)[.)]\s+(.+)$/);
    const quote = line.match(/^>\s?(.+)$/);
    if (heading) {
      rows.push(<InlineText key={index} value={heading[2]} selectable={selectable} style={heading[1].length === 1 ? styles.h1 : styles.h2} />);
    } else if (bullet || numbered) {
      rows.push(
        <View key={index} style={styles.listRow}>
          <Text style={styles.marker}>{numbered ? `${numbered[1]}.` : "•"}</Text>
          <InlineText value={bullet?.[1] ?? numbered?.[2] ?? ""} selectable={selectable} style={styles.body} />
        </View>,
      );
    } else if (quote) {
      rows.push(
        <View key={index} style={styles.quote}>
          <InlineText value={quote[1]} selectable={selectable} style={styles.body} />
        </View>,
      );
    } else if (/^---+$/.test(line)) {
      rows.push(<View key={index} style={styles.rule} />);
    } else {
      rows.push(<InlineText key={index} value={line} selectable={selectable} style={styles.body} />);
    }
  });
  flushTable();
  return <View style={styles.root}>{rows}</View>;
}

const styles = StyleSheet.create({
  root: { gap: 0 },
  gap: { height: spacing.sm },
  body: { fontFamily: fonts.sans, fontSize: 14, lineHeight: 21, color: colors.inkDim },
  h1: { marginTop: spacing.sm, marginBottom: spacing.xs, fontFamily: fonts.sans, fontSize: 20, lineHeight: 26, fontWeight: "800", color: colors.ink },
  h2: { marginTop: spacing.sm, marginBottom: spacing.xs, fontFamily: fonts.sans, fontSize: 16, lineHeight: 22, fontWeight: "700", color: colors.ink },
  bold: { fontWeight: "700", color: colors.ink },
  italic: { fontStyle: "italic", color: colors.inkDim },
  code: { fontFamily: fonts.mono, fontSize: 12, color: colors.accent },
  listRow: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
  marker: { width: 24, fontFamily: fonts.mono, fontSize: 13, lineHeight: 21, color: colors.accent },
  quote: { borderLeftWidth: 2, borderLeftColor: colors.accent, paddingLeft: spacing.md, marginVertical: spacing.xs },
  rule: { height: 1, backgroundColor: colors.line, marginVertical: spacing.md },
  table: { borderWidth: 1, borderColor: colors.line, marginVertical: spacing.sm },
  tableRow: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: colors.line },
  tableRowLast: { borderBottomWidth: 0 },
  tableHead: { backgroundColor: colors.panel2 },
  tableCell: { flex: 1, minWidth: 0, padding: spacing.sm, borderRightWidth: 1, borderRightColor: colors.line },
  tableCellLast: { borderRightWidth: 0 },
  tableHeadText: { fontFamily: fonts.sans, fontSize: 12, lineHeight: 17, fontWeight: "700", color: colors.ink },
  records: { gap: spacing.sm, marginVertical: spacing.sm },
  record: { borderWidth: 1, borderColor: colors.line, backgroundColor: colors.panel, padding: spacing.md, gap: spacing.xs },
  recordField: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
  recordLabel: {
    width: 92,
    fontFamily: fonts.sans,
    fontSize: 10,
    lineHeight: 16,
    fontWeight: "700",
    letterSpacing: 0.4,
    textTransform: "uppercase",
    color: colors.muted,
    paddingTop: 3,
  },
  recordValue: { flex: 1, minWidth: 0 },
});
