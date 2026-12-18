import { Platform } from "react-native";

const MONTHS = [
  "янв",
  "фев",
  "мар",
  "апр",
  "мая",
  "июн",
  "июл",
  "авг",
  "сен",
  "окт",
  "ноя",
  "дек",
];

export function formatDate(value?: string | number | null): string {
  if (value === null || value === undefined) return "—";
  const ms =
    typeof value === "number"
      ? value < 1_000_000_000_000
        ? value * 1000
        : value
      : Date.parse(value);
  if (!Number.isFinite(ms)) return "—";
  const date = new Date(ms);
  return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

export function devicePlatformValue(): "android" | "ios" | "unknown" {
  if (Platform.OS === "android") return "android";
  if (Platform.OS === "ios") return "ios";
  return "unknown";
}

export function defaultDeviceName(): string {
  if (Platform.OS === "android") return "Android";
  if (Platform.OS === "ios") return "iPhone";
  return "Устройство";
}

export function platformLabel(value: string): string {
  if (value === "android") return "Android";
  if (value === "ios") return "iOS";
  return "Устройство";
}
