import { Platform } from "react-native";

/**
 * EVA UI tokens shared with the project site (mono theme).
 * One accent, white reserved for the primary action, hairlines instead of shadows.
 */
export const colors = {
  bg: "#06090a",
  panel: "#0d1214",
  panel2: "#12191c",
  line: "rgba(205, 227, 222, 0.12)",
  lineStrong: "rgba(205, 227, 222, 0.24)",
  grid: "rgba(205, 227, 222, 0.04)",
  ink: "#e1ece9",
  inkDim: "#bccbc8",
  muted: "#7d918d",
  accent: "#ff5a1f",
  accentSoft: "rgba(255, 90, 31, 0.10)",
  accentInk: "#0a0c0d",
  danger: "#ff6b5e",
  dangerSoft: "rgba(255, 107, 94, 0.10)",
  success: "#43d6a3",
  successSoft: "rgba(67, 214, 163, 0.10)",
  white: "#ffffff",
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  xxxl: 48,
} as const;

export const radius = {
  sm: 2,
  md: 4,
  lg: 8,
} as const;

const monoFamily = Platform.select({
  ios: "Menlo",
  android: "monospace",
  web: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
  default: "monospace",
});

const sansFamily = Platform.select({
  ios: "System",
  android: "sans-serif",
  web: "system-ui, -apple-system, BlinkMacSystemFont, sans-serif",
  default: "System",
});

export const fonts = {
  sans: sansFamily,
  mono: monoFamily,
} as const;

export const layout = {
  screenPadding: spacing.xl,
  maxContentWidth: 560,
  hairline: 1,
} as const;
