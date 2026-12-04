// Тесты авторизации пульта. Закрывают регрессию 0.5.10: проверка «нет initData → 401»
// стояла до validateInitData, и валидные запросы с телефона получали отказ.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { rmSync } from "node:fs";

// Отдельная БД: иначе параллельные тестовые процессы ловят «database is locked».
// env читается в db.ts при импорте, поэтому импорт модуля — динамический, после установки пути.
const TEST_DB = "data/test-miniapp-auth.db";
for (const suffix of ["", "-journal", "-wal", "-shm"]) rmSync(TEST_DB + suffix, { force: true });
process.env.APP_DB_PATH = TEST_DB;
const { validateInitData, validateUnsafePayload, resolveUser, issueSession, issueLoginLink, redeemLoginCode } = await import("../src/miniapp.ts");

const BOT_TOKEN = "123456:TEST-TOKEN-NOT-REAL";
const USER = { id: 6208918931, first_name: "Тест", username: "tri_chasa_nazad" };

function sign(dataCheck: string, botToken = BOT_TOKEN): string {
  const secret = createHmac("sha256", "WebAppData").update(botToken).digest();
  return createHmac("sha256", secret).update(dataCheck).digest("hex");
}

function makeInitData(overrides: Record<string, string> = {}): string {
  const params = new URLSearchParams({
    auth_date: String(Math.floor(Date.now() / 1000)),
    query_id: "AAH-test",
    user: JSON.stringify(USER),
    ...overrides,
  });
  const dataCheck = [...params.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join("\n");
  params.set("hash", sign(dataCheck));
  return params.toString();
}

test("validateInitData принимает корректную подпись", () => {
  const user = validateInitData(makeInitData(), BOT_TOKEN);
  assert.equal(user?.id, USER.id);
});

test("validateInitData отвергает подпись чужим токеном", () => {
  assert.equal(validateInitData(makeInitData(), "999:OTHER"), null);
});

test("validateInitData отвергает просроченный auth_date", () => {
  const old = String(Math.floor(Date.now() / 1000) - 2 * 24 * 60 * 60);
  assert.equal(validateInitData(makeInitData({ auth_date: old }), BOT_TOKEN), null);
});

test("validateInitData отвергает подмену user после подписи", () => {
  const data = makeInitData();
  const params = new URLSearchParams(data);
  params.set("user", JSON.stringify({ id: 1, first_name: "Взлом" }));
  assert.equal(validateInitData(params.toString(), BOT_TOKEN), null);
});

test("validateUnsafePayload принимает подписанные поля десктоп-клиента", () => {
  const authDate = Math.floor(Date.now() / 1000);
  const entries: Array<[string, string]> = [
    ["auth_date", String(authDate)],
    ["chat_instance", "-100500"],
    ["chat_type", "private"],
    ["user", JSON.stringify(USER)],
  ];
  entries.sort(([a], [b]) => a.localeCompare(b));
  const hash = sign(entries.map(([k, v]) => `${k}=${v}`).join("\n"));
  const user = validateUnsafePayload({ auth_date: authDate, chat_instance: "-100500", chat_type: "private", user: USER, hash }, BOT_TOKEN);
  assert.equal(user?.id, USER.id);
});

test("validateUnsafePayload отвергает чужой hash", () => {
  const authDate = Math.floor(Date.now() / 1000);
  assert.equal(validateUnsafePayload({ auth_date: authDate, user: USER, hash: "deadbeef" }, BOT_TOKEN), null);
});

test("resolveUser: валидный initData авторизует даже без session-токена (регрессия 0.5.10)", () => {
  const user = resolveUser({ "x-telegram-init-data": makeInitData() }, BOT_TOKEN);
  assert.equal(user?.id, USER.id, "запрос с валидным initData обязан проходить");
});

test("resolveUser: session-токен работает, когда initData пустой (десктоп)", () => {
  const token = issueSession(USER);
  const user = resolveUser({ "x-telegram-init-data": "", "x-pult-token": token }, BOT_TOKEN);
  assert.equal(user?.id, USER.id);
});

test("resolveUser: без заголовков доступа нет", () => {
  assert.equal(resolveUser({}, BOT_TOKEN), null);
  assert.equal(resolveUser({ "x-pult-token": "неверный" }, BOT_TOKEN), null);
});

test("redeemLoginCode: код из /pult срабатывает один раз", () => {
  const link = issueLoginLink(USER);
  const code = new URL(link).searchParams.get("token");
  assert.ok(code, "ссылка должна содержать token");
  assert.equal(redeemLoginCode(code as string)?.id, USER.id);
  assert.equal(redeemLoginCode(code as string), null, "повторное использование кода запрещено");
});

test("redeemLoginCode: выдуманный код не проходит", () => {
  assert.equal(redeemLoginCode("0000000000000000"), null);
});