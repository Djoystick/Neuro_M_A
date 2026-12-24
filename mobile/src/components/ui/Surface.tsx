import React from "react";
import {
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";

import { colors, fonts, layout, radius, spacing } from "@/theme";
import { useTourTarget } from "@/tour/TourTarget";

type PanelProps = {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  padded?: boolean;
  tourId?: string;
};

export function Panel({
  children,
  style,
  padded = true,
  tourId,
}: PanelProps) {
  const target = useTourTarget(tourId);
  return (
    <View
      ref={target.ref}
      onLayout={target.onLayout}
      collapsable={false}
      style={[styles.panel, padded && styles.panelPadded, style]}
    >
      {children}
    </View>
  );
}

type NoticeTone = "info" | "warning" | "danger" | "success";

type NoticeProps = {
  children: React.ReactNode;
  tone?: NoticeTone;
  title?: string;
  style?: StyleProp<ViewStyle>;
};

const TONES: Record<NoticeTone, { border: string; background: string; title: string }> = {
  info: {
    border: "rgba(255, 90, 31, 0.35)",
    background: colors.accentSoft,
    title: colors.accent,
  },
  warning: {
    border: "rgba(255, 90, 31, 0.35)",
    background: colors.accentSoft,
    title: colors.accent,
  },
  danger: {
    border: "rgba(255, 107, 94, 0.35)",
    background: colors.dangerSoft,
    title: colors.danger,
  },
  success: {
    border: "rgba(67, 214, 163, 0.3)",
    background: colors.successSoft,
    title: colors.success,
  },
};

export function Notice({ children, tone = "info", title, style }: NoticeProps) {
  const palette = TONES[tone];
  return (
    <View
      style={[
        styles.notice,
        { borderColor: palette.border, backgroundColor: palette.background },
        style,
      ]}
      accessibilityRole="alert"
    >
      {title ? <Text style={[styles.noticeTitle, { color: palette.title }]}>{title}</Text> : null}
      <Text style={styles.noticeBody}>{children}</Text>
    </View>
  );
}

export function Badge({
  label,
  tone = "accent",
}: {
  label: string;
  tone?: "accent" | "muted" | "success";
}) {
  return (
    <View
      style={[
        styles.badge,
        tone === "accent" && styles.badgeAccent,
        tone === "success" && styles.badgeSuccess,
      ]}
    >
      <Text
        style={[
          styles.badgeText,
          tone === "accent" && { color: colors.accent },
          tone === "success" && { color: colors.success },
        ]}
      >
        {label}
      </Text>
    </View>
  );
}

export function Divider({ style }: { style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.divider, style]} />;
}

export function Kicker({ children }: { children: React.ReactNode }) {
  return <Text style={styles.kicker}>{children}</Text>;
}

export function Heading({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: StyleProp<import("react-native").TextStyle>;
}) {
  return <Text style={[styles.heading, style]}>{children}</Text>;
}

export function Lead({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: StyleProp<import("react-native").TextStyle>;
}) {
  return <Text style={[styles.lead, style]}>{children}</Text>;
}

const styles = StyleSheet.create({
  panel: {
    borderWidth: layout.hairline,
    borderColor: colors.line,
    backgroundColor: colors.panel,
    borderRadius: radius.md,
  },
  panelPadded: {
    padding: spacing.md,
  },
  notice: {
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.xs,
  },
  noticeTitle: {
    fontFamily: fonts.mono,
    fontSize: 10,
    letterSpacing: 1.1,
    textTransform: "uppercase",
    fontWeight: "700",
  },
  noticeBody: {
    fontFamily: fonts.sans,
    fontSize: 13,
    lineHeight: 18,
    color: colors.inkDim,
  },
  badge: {
    alignSelf: "flex-start",
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  badgeAccent: {
    borderColor: "rgba(255, 90, 31, 0.35)",
    backgroundColor: colors.accentSoft,
  },
  badgeSuccess: {
    borderColor: "rgba(67, 214, 163, 0.3)",
    backgroundColor: colors.successSoft,
  },
  badgeText: {
    fontFamily: fonts.mono,
    fontSize: 9,
    letterSpacing: 1,
    textTransform: "uppercase",
    color: colors.muted,
  },
  divider: {
    height: layout.hairline,
    backgroundColor: colors.line,
  },
  kicker: {
    fontFamily: fonts.mono,
    fontSize: 9,
    letterSpacing: 1.3,
    textTransform: "uppercase",
    color: colors.muted,
  },
  heading: {
    fontFamily: fonts.sans,
    fontSize: 24,
    lineHeight: 29,
    fontWeight: "700",
    color: colors.ink,
  },
  lead: {
    fontFamily: fonts.sans,
    fontSize: 14,
    lineHeight: 20,
    color: colors.inkDim,
  },
});
