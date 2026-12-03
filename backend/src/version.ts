// Маркер версии: виден в /status и в футере каждого HTML-отчёта.
// Без него старый и новый ответ в Telegram отличить нечем.
// При каждом релизе обновлять APP_VERSION и BUILD_COMMIT под CHANGELOG и git log.
export const APP_VERSION = "0.4.6";
export const BUILD_COMMIT = "db446dd";
export const STARTED_AT = new Date().toLocaleString("ru-RU");

export function versionLine(): string {
  return `Версия: ${APP_VERSION} · коммит ${BUILD_COMMIT} · старт инстанса: ${STARTED_AT}`;
}
