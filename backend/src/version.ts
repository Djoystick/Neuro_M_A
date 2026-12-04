// Маркер версии: виден в /status и в футере каждого HTML-отчёта.
// Единственный источник — файл VERSION в корне /opt/neuro-army.
// Его пишет деплой с ПК: одна строка "<версия>:<коммит>".
// Инстанс стартует уже с готовыми значениями — расхождение невозможно.
//
// ВАЖНО про путь: WorkingDirectory сервиса = /opt/neuro-army/backend,
// а VERSION лежит на уровень выше → '../VERSION'. Раньше искали 'VERSION'
// в backend/ — файла там нет, отсюда «unknown» при верной записи.
// APP_VERSION тоже из файла: константа в коде всегда отставала на версию.
import { readFileSync } from "node:fs";

function parseMarker(): { version: string; commit: string } {
  const fallback = { version: "0.5.6", commit: "unknown" };
  try {
    const raw = readFileSync("../VERSION", "utf8").trim();
    const [version, commit] = raw.split(":");
    if (!version) return fallback;
    return { version, commit: commit || "unknown" };
  } catch {
    return fallback;
  }
}

const { version: MARKER_VERSION, commit: MARKER_COMMIT } = parseMarker();
export const APP_VERSION = MARKER_VERSION;
export const BUILD_COMMIT = MARKER_COMMIT;
export const STARTED_AT = new Date().toLocaleString("ru-RU");

export function versionLine(): string {
  return `Версия: ${MARKER_VERSION} · коммит ${MARKER_COMMIT} · старт инстанса: ${STARTED_AT}`;
}
