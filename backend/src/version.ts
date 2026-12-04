// Маркер версии: виден в /status и в футере каждого HTML-отчёта.
// Единственный источник — файл VERSION в корне /opt/neuro-army.
// Его пишет деплой с ПК: одна строка "<версия>:<коммит>".
// Инстанс стартует уже с готовыми значениями — расхождение невозможно.
import { readFileSync } from "node:fs";

export const APP_VERSION = "0.5.6";
export const BUILD_COMMIT = "deploy";

function parseVersion(): string {
  try {
    const raw = readFileSync("VERSION", "utf8").trim();
    const [version, commit] = raw.split(":");
    if (!version) return APP_VERSION;
    return version;
  } catch {
    return APP_VERSION;
  }
}

function parseCommit(): string {
  try {
    const raw = readFileSync("VERSION", "utf8").trim();
    const [, commit] = raw.split(":");
    return commit || "unknown";
  } catch {
    return "unknown";
  }
}

const MARKER_VERSION = parseVersion();
const MARKER_COMMIT = parseCommit();
export const STARTED_AT = new Date().toLocaleString("ru-RU");

export function versionLine(): string {
  return `Версия: ${MARKER_VERSION} · коммит ${MARKER_COMMIT} · старт инстанса: ${STARTED_AT}`;
}
