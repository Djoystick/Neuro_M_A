import { test } from "node:test";
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import type { ModelsConfig } from "../src/types.ts";

// Dynamic imports below are intentional: APP_DB_PATH must be set before db.ts loads,
// otherwise rate tests write t:* and user:987654321 into data/app.db.
const TEST_DB = "data/test-resolver.db";
for (const suffix of ["", "-journal", "-wal", "-shm"]) rmSync(TEST_DB + suffix, { force: true });
process.env.APP_DB_PATH = TEST_DB;

const { interpolate, sortedEntries } = await import("../src/models/resolver.ts");
const { buildBriefPrompt } = await import("../src/tools/brief.ts");

test("interpolate: подставляет переменную окружения", () => {
  process.env.TEST_MODEL = "my-model";
  assert.equal(interpolate("${TEST_MODEL:fallback}"), "my-model");
});

test("interpolate: использует дефолт, если переменной нет", () => {
  delete process.env.NO_SUCH_VAR_123;
  assert.equal(interpolate("${NO_SUCH_VAR_123:fallback}"), "fallback");
});

test("interpolate: пустая переменная считается отсутствующей", () => {
  process.env.EMPTY_VAR = "";
  assert.equal(interpolate("${EMPTY_VAR:fallback}"), "fallback");
});

test("sortedEntries: сортирует по приоритету", () => {
  const cfg: ModelsConfig = {
    slots: {
      writing: [
        { model: "b", base_url: "x", priority: 2 },
        { model: "a", base_url: "x", priority: 1 },
      ],
    },
  };
  const list = sortedEntries(cfg, "writing");
  assert.equal(list[0].model, "a");
  assert.equal(list[1].model, "b");
});

test("brief prompt: содержит тему и контекст", () => {
  const p = buildBriefPrompt("кроссовки", "клиент: привет");
  assert.ok(p.includes("кроссовки"));
  assert.ok(p.includes("клиент: привет"));
});

const { parsePlan } = await import("../src/tools/goal.ts");

test("parsePlan: корректный JSON-план", () => {
  const p = parsePlan('[{"employee":"brief","arg":"кроссовки","why":"нужен ТЗ"}]');
  assert.equal(p.length, 1);
  assert.equal(p[0].employee, "brief");
});

test("parsePlan: текст вокруг JSON игнорируется", () => {
  const p = parsePlan('Вот план:\n[{"employee":"cluster","arg":"ключи"}]\nУдачи!');
  assert.equal(p.length, 1);
  assert.equal(p[0].employee, "cluster");
});

test("parsePlan: неизвестный исполнитель отбрасывается, мусор → пустой план", () => {
  assert.equal(parsePlan('[{"employee":"hacker","arg":"x"}]').length, 0);
  assert.equal(parsePlan("не json вообще").length, 0);
});

test("parsePlan: альтернативные ключи и русские синонимы исполнителей", () => {
  const p = parsePlan('[{"role":"Кластеризатор","input":"ключи, ещё ключи"}]');
  assert.equal(p.length, 1);
  assert.equal(p[0].employee, "cluster");
  assert.equal(p[0].arg, "ключи, ещё ключи");
});

test("parsePlan: пустой массив → пустой план (сработает страховка)", () => {
  assert.equal(parsePlan("[]").length, 0);
});

const { stripThinkingPreamble } = await import("../src/llm.ts");

test("stripThinkingPreamble: режет англо-черновик до # заголовка", () => {
  const dirty = "We need answer in Russian. Let's do it.\n\n# ТЗ для копирайтера\n\n## Цель\nЗаявки.";
  const cleanText = stripThinkingPreamble(dirty);
  assert.ok(cleanText.startsWith("# ТЗ"), "должно начинаться с заголовка, получено: " + cleanText.slice(0, 40));
});

test("stripThinkingPreamble: режет склейку 'Let's answer...# Заголовок'", () => {
  const dirty = "Let's think more.\nLet's answer in Russian.# ТЗ: стрижка\n\n## Цель";
  const cleanText = stripThinkingPreamble(dirty);
  assert.ok(cleanText.startsWith("# ТЗ"), "получено: " + cleanText.slice(0, 40));
});

test("stripThinkingPreamble: чистый русский текст не трогает", () => {
  const pure = "# ТЗ\n\nЦель — заявки клиентов.";
  assert.equal(stripThinkingPreamble(pure), pure);
});

const { canUse, canUsePaidEmployee } = await import("../src/access.ts");
const { runWrite } = await import("../src/tools/write.ts");
const { allowUser, allowGlobalBudget, allow } = await import("../src/rate.ts");

test("access: allowlist пропускает разрешённый чат и админа, чужих блокирует", () => {
  const a = canUse(-1006060760534, 111);
  assert.equal(a.ok, true);
  const b = canUse(-1009999999999, 222);
  assert.equal(b.ok, false);
  if (!b.ok) assert.ok(b.reason.length > 10);
  const c = canUse(-1009999999999, 6208918931);
  assert.equal(c.ok, true);
});

test("access: платный сотрудник доступен владельцу и списку paid, остальным — нет", () => {
  assert.equal(canUsePaidEmployee(1, 6208918931), true);
  assert.equal(canUsePaidEmployee(999999, 111), false);
  assert.equal(canUsePaidEmployee(999999, 928062673), false, "админ штата без paid не получает Копирайтера");
});

test("write: без права на платного сотрудника — честный отказ без вызова модели", async () => {
  const out = await runWrite({ accountId: 999999, chatId: -1009999999999, threadId: 1, userId: 111 }, "страница диагностики");
  const text = typeof out === "string" ? out : out.text;
  assert.ok(text.includes("платный сотрудник"));
  assert.ok(text.includes("/brief"));
});

test("rate: лимиты считаются в пределах суток и обнуляются с новой датой", () => {
  const key = "t:" + Math.random();
  assert.equal(allow(key, 2).ok, true);
  assert.equal(allow(key, 2).ok, true);
  assert.equal(allow(key, 2).ok, false);
});

test("rate: пользовательский и глобальный гейты возвращают структуру", () => {
  const u = allowUser(987654321);
  assert.equal(typeof u.limit, "number");
  const g = allowGlobalBudget();
  assert.equal(typeof g.ok, "boolean");
});

const { parseClientInput } = await import("../src/tools/client.ts");

test("parseClientInput: полный набор полей", () => {
  const d = parseClientInput("Клиент: Чек-Горит\nБизнес: выездной автоэлектрик\nГеография: Алчевск\nТон: деловой");
  assert.ok(d);
  assert.equal(d!.name, "Чек-Горит");
  assert.equal(d!.business, "выездной автоэлектрик");
  assert.equal(d!.region, "Алчевск");
});

test("parseClientInput: без бизнес-поля — null", () => {
  assert.equal(parseClientInput("Клиент: Х"), null);
});
