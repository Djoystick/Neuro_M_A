// Поиск из админки (0.23.2): ключ Serper пишется в .env, заменяет старый и не дублируется.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "srx-"));
process.env.ENV_PATH = join(dir, ".env");
writeFileSync(process.env.ENV_PATH, "BOT_TOKEN=abc\nSERPER_KEY=old-key-old-key-old-key\n", "utf8");
delete process.env.SERPER_KEY;

const { saveSerperKey, searchStatus } = await import("../src/search-admin.ts");

test("неверный ключ отклоняется, файл не меняется", () => {
  const before = readFileSync(process.env.ENV_PATH!, "utf8");
  assert.throws(() => saveSerperKey("коротко"), /20–120/);
  assert.equal(readFileSync(process.env.ENV_PATH!, "utf8"), before);
});

test("валидный ключ заменяет строку .env и сразу виден процессу", () => {
  const key = "a".repeat(32);
  saveSerperKey(key);
  const text = readFileSync(process.env.ENV_PATH!, "utf8");
  assert.equal(text.match(/^SERPER_KEY=/gm)?.length, 1, "строка ровно одна");
  assert.ok(text.includes(`SERPER_KEY=${key}`));
  assert.ok(text.includes("BOT_TOKEN=abc"), "остальные строки не тронуты");
  assert.equal(process.env.SERPER_KEY, key);
  assert.equal(searchStatus().serper, true);
  assert.equal(searchStatus().engine, "serper");
});

test("ключ без пробелов по краям и повторная запись не плодит строки", () => {
  saveSerperKey("  " + "b".repeat(20) + "  ");
  const text = readFileSync(process.env.ENV_PATH!, "utf8");
  assert.equal(text.match(/^SERPER_KEY=/gm)?.length, 1);
  assert.ok(text.includes("SERPER_KEY=" + "b".repeat(20)));
});
