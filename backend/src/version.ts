// Маркер версии: виден в /status и в футере каждого HTML-отчёта.
// Без него старый и новый ответ в Telegram отличить нечем.
// Было: BUILD_COMMIT — ручная константа, при подъёме до 0.4.6 её забыли обновить,
// поэтому /status показывал «0.4.6 · db446dd», хотя 0.4.6 — это коммит 876ab23.
// Теперь коммит берётся из git при старте — расхождение невозможно.
import { execSync } from "node:child_process";

export const APP_VERSION = "0.4.10";
function gitCommit(): string {
  try {
    return execSync("git rev-parse --short HEAD", { encoding: "utf8", timeout: 5000 }).trim() || "unknown";
  } catch {
    return "unknown";
  }
}
export const BUILD_COMMIT = gitCommit();
export const STARTED_AT = new Date().toLocaleString("ru-RU");

export function versionLine(): string {
  return `Версия: ${APP_VERSION} · коммит ${BUILD_COMMIT} · старт инстанса: ${STARTED_AT}`;
}
