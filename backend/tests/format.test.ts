import { test } from "node:test";
import assert from "node:assert/strict";
import { buildReport, mdToHtml, mdToPlainText, mdToTelegramHtml, splitMarkdownForTelegram } from "../src/format.ts";

test("telegram html: заголовки, ссылки, списки и цитаты без сырого markdown", () => {
  const html = mdToTelegramHtml("# План\n\n**Важно:** [сайт](https://example.com) и `код`\n\n- первый\n- [ ] проверить\n\n> цитата");
  assert.ok(html.includes("<b>План</b>"));
  assert.ok(html.includes('<a href="https://example.com">сайт</a>'));
  assert.ok(html.includes("<code>код</code>"));
  assert.ok(html.includes("• первый"));
  assert.ok(html.includes("☐ проверить"));
  assert.ok(html.includes("<blockquote>цитата</blockquote>"));
  assert.ok(!html.includes("**"));
});

test("telegram html: таблица и code-fence не ломают entities", () => {
  const html = mdToTelegramHtml("| Запрос | Интент |\n|---|---|\n| ремонт стартера | коммерческий |\n\n```ts\nconst x = 1 < 2;\n```");
  assert.ok(html.includes("<b>Запрос · Интент</b>"));
  assert.ok(html.includes("• <b>ремонт стартера</b> — коммерческий"));
  assert.ok(html.includes('<pre><code class="language-ts">const x = 1 &lt; 2;</code></pre>'));
  assert.ok(!html.includes("|---"));
});

test("telegram html: технический маркер становится человеческим предупреждением", () => {
  assert.equal(mdToTelegramHtml("Цена — [подтвердить у клиента]."), "Цена — ⚠ подтвердить у клиента.");
});

test("plain fallback: markdown не уходит пользователю сырым", () => {
  const text = mdToPlainText("## Итог\n\n**Готово:** [отчёт](https://example.com)");
  assert.equal(text, "Итог\n\nГотово: отчёт (https://example.com)");
});

test("html report: dashboard, ссылки и человеческие подтверждения", () => {
  const html = buildReport({
    title: "Разбор <сайта>",
    plan: ["SEO-аналитик", "Брифёр"],
    sections: [{ label: "Итог", markdown: "**Готово:** [сайт](https://example.com). Цена — [подтвердить у клиента]." }],
    stats: [{ label: "Коммерческий", value: 3 }],
  });
  assert.ok(html.includes('class="layout"'));
  assert.ok(html.includes('class="sidebar"'));
  assert.ok(html.includes('class="kpis"'));
  assert.ok(html.includes("Разбор &lt;сайта&gt;"));
  assert.ok(html.includes('<a href="https://example.com"'));
  assert.ok(html.includes("⚠ подтвердить у клиента"));
  assert.ok(!html.includes("[подтвердить"));
  assert.ok(mdToHtml("> цитата").includes("<blockquote>цитата</blockquote>"));
});

test("split: длинный ответ режется по блокам и не разрывает таблицу", () => {
  const table = "| A | B |\n|---|---|\n" + Array.from({ length: 20 }, (_, i) => `| строка ${i} | значение ${i} |`).join("\n");
  const chunks = splitMarkdownForTelegram(`${"Абзац. ".repeat(80)}\n\n${table}\n\n${"Финал. ".repeat(80)}`, 900);
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every((c) => c.length <= 900));
  assert.ok(chunks.some((c) => c.includes("| строка 19 | значение 19 |")));
});
