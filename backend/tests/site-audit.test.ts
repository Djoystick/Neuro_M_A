// Блоки аудита разъезжаются по карточкам отчёта: модель пишет одним полотном,
// отчёт должен читаться на телефоне.
import { test } from "node:test";
import assert from "node:assert/strict";
const { splitAuditSections } = await import("../src/site-audit.ts");

test("splitAuditSections режет аудит по жирным подзаголовкам", () => {
  const md = [
    "**Интент:** транзакционный локальный",
    "**Что работает:**",
    "- Title с гео «Алчевск»",
    "**Что теряет трафик/конверсии:**",
    "- H1 без гео → слабее релевантность",
    "**Приоритетные действия:**",
    "1. H1 → заменить",
    "### Было → стало",
    "| Поле | Сейчас | Предлагается |",
    "### Чек-лист внедрения",
    "- Правка H1",
  ].join("\n");
  const blocks = splitAuditSections(md);
  const labels = blocks.map((b) => b.label);
  assert.deepEqual(labels, ["Интент", "Что работает", "Что теряет трафик и конверсии", "Приоритетные действия", "Было → стало", "Чек-лист внедрения"]);
  assert.ok(blocks[0].markdown.includes("транзакционный"));
  assert.ok(blocks[1].markdown.includes("Алчевск"));
});

test("незнакомый формат не рассыпается", () => {
  assert.deepEqual(splitAuditSections("Просто текст без блоков"), []);
});
