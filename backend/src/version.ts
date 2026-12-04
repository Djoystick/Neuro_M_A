// Маркер версии: виден в /status и в футере каждого HTML-отчёта.
// Без него старый и новый ответ в Telegram отличить нечем.
// Источник коммита по приоритету:
// 1) файл VERSION — его пишет деплой из git на ПК (на проде .git нет);
// 2) git rev-parse — если репозиторий есть локально;
// 3) unknown.
// Вручную BUILD_COMMIT не задаётся — расхождение версии и коммита невозможно.
import { existsSync, readFileSync } from "node:fs";
import { execSync } from "node:child_process";

export const APP_VERSION = "0.5.5";
function commitMarker(): string {
  if (existsSync("VERSION")) {
    const v = readFileSync("VERSION", "utf8").trim();
    if (v) return v;
  }
  if (existsSync(".git")) {
    try { return execSync("git rev-parse --short HEAD", { encoding: "utf8", timeout: 5000 }).trim() || "unknown"; } catch { /* нет git */ }
  }
  return "unknown";
}
export const BUILD_COMMIT = commitMarker();
export const STARTED_AT = new Date().toLocaleString("ru-RU");

export function versionLine(): string {
  return `Версия: ${APP_VERSION} · коммит ${BUILD_COMMIT} · старт инстанса: ${STARTED_AT}`;
}
