import { test } from "node:test";
import assert from "node:assert/strict";
import { attachmentCaption, buildReport, mdToHtml, mdToPlainText, mdToTelegramHtml, splitMarkdownForTelegram, stripSelfIntro } from "../src/format.ts";
import { summarizeContentPlanMarkdown } from "../src/content-plan.ts";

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

test("html report: редакционный документ, ссылки и человеческие подтверждения", () => {
  const html = buildReport({
    title: "Разбор <сайта>",
    plan: ["SEO-аналитик", "Брифёр"],
    sections: [{ label: "Итог", markdown: "**Готово:** [сайт](https://example.com). Цена — [подтвердить у клиента]." }],
    stats: [{ label: "Коммерческий", value: 3 }],
  });
  assert.ok(html.includes('class="eyebrow"'));
  assert.ok(!html.includes('class="kpis"'));
  assert.ok(!html.includes('class="sidebar"'));
  assert.ok(html.includes("Разбор &lt;сайта&gt;"));
  assert.ok(html.includes('<a href="https://example.com"'));
  assert.ok(html.includes("⚠ подтвердить у клиента"));
  assert.ok(!html.includes("[подтвердить"));
  assert.ok(mdToHtml("> цитата").includes("<blockquote>цитата</blockquote>"));
});

test("html report: обложка с реальными цифрами, бары с долей, печать, без внешних ресурсов", () => {
  const html = buildReport({
    title: "Отчёт",
    plan: ["SEO-аналитик", "Брифёр"],
    sections: [{ label: "Итог", markdown: "Текст" }],
    stats: [{ label: "Коммерческий", value: 3 }, { label: "Информационный", value: 1 }],
  });
  assert.ok(html.includes('class="glance-num" data-count="4"'), "всего запросов в цифрах обложки");
  assert.ok(html.includes('data-count="2"'), "шаги цепочки");
  assert.ok(html.includes("75%") && html.includes("25%"), "доля категорий");
  assert.ok(html.includes('id="print-btn"'));
  assert.ok(html.includes("@media print"));
  assert.ok(html.includes('class="check-progress"') === false, "чип прогресса создаёт скрипт, не шаблон");
  assert.ok(!html.includes("<img") && !html.includes("cdn.") && !html.includes("fonts.googleapis"), "файл офлайн");
});

test("html report: два вида — приборный EVA и простой, переключатель в шапке", () => {
  const html = buildReport({ title: "Отчёт", plan: ["SEO-аналитик"], sections: [{ label: "Итог", markdown: "Текст" }] });
  assert.ok(html.includes('id="view-btn"'), "кнопка переключения вида");
  assert.ok(html.includes('id="theme-btn"'), "переключатель Original/Mono");
  assert.ok(html.includes('[data-view="simple"]'), "простой вид описан в CSS");
  assert.ok(html.includes("report-view"), "выбор вида запоминается");
  assert.ok(html.includes('class="topbar"') && html.includes('class="plate"'), "приборная оболочка по умолчанию");
});

const CONTENT_PLAN = [
  "### Контент-план на 2 недели",
  "| Дата | Площадка | Рубрика | Тема | Формат | CTA |",
  "|---|---|---|---|---|---|",
  "| Неделя 1, Пн | Telegram | Обучающее | Стартер щёлкает, но не крутит: чек-лист проверки | Чек-лист | Позвонить: +7 (959) 299-31-30 |",
  "| Неделя 1, Ср | ВКонтакте | Разборы ошибок | 3 ошибки при прикуривании | Разбор ошибки | Написать в личные сообщения vk.com/chekgorit |",
  "| Неделя 2, Пт | ВКонтакте | Кейсы | Реальный случай ремонта проводки [подтвердить: нужен реальный кейс] | Кейс | Написать в личные сообщения vk.com/chekgorit |",
].join("\n");

test("content plan: Telegram-сводка по неделям без сплющенной таблицы и повтора телефона", () => {
  const summary = summarizeContentPlanMarkdown(CONTENT_PLAN)!;
  assert.ok(summary.includes("Контент-план на 2 недели"));
  assert.ok(summary.includes("**Неделя 1**"));
  assert.ok(summary.includes("**Пн · Telegram · Обучающее**"));
  assert.ok(summary.includes("CTA: Позвонить"));
  assert.ok(!summary.includes("Дата · Площадка"));
  assert.ok(!summary.includes("299-31-30"));
  assert.ok(!/CTA: [^\n]*:\s*(,|$)/m.test(summary), "нет висящего «Позвонить: ,»");
  assert.ok(summary.includes("нужен реальный кейс"));
  const html = mdToTelegramHtml(CONTENT_PLAN);
  assert.ok(html.includes("<b>Пн · Telegram · Обучающее</b>"));
  assert.ok(!html.includes("Дата · Площадка"));
});

test("content plan: HTML — календарь, полный CTA, предупреждение и копируемый текст поста", () => {
  const body = "Стартер щёлкает, но двигатель не крутит.\n\n1. Проверьте клеммы и массу.\n\nПозвонить: +7 959 299-31-30";
  const html = buildReport({ title: "Контент-план", sections: [{
    label: "Календарь публикаций",
    markdown: CONTENT_PLAN,
    posts: new Map([[1, body]]),
  }] });
  assert.ok(html.includes('class="content-calendar"'));
  assert.ok(html.includes('class="post-card" data-platform="telegram"'));
  assert.ok(html.includes('class="post-card" data-platform="vk"'));
  assert.ok(html.includes("Неделя 2"));
  assert.ok(html.includes("+7 (959) 299-31-30"));
  assert.ok(html.includes("Подтвердить: нужен реальный кейс"));
  assert.ok(html.includes('class="copy-btn" type="button" data-copy="copy-1"'));
  assert.ok(html.includes('<textarea class="copy-source" id="copy-1" hidden readonly>'));
  assert.ok(html.includes("Проверьте клеммы и массу."));
  assert.ok(!html.includes("<table>"));
});

test("split: длинный ответ режется по блокам и не разрывает таблицу", () => {
  const table = "| A | B |\n|---|---|\n" + Array.from({ length: 20 }, (_, i) => `| строка ${i} | значение ${i} |`).join("\n");
  const chunks = splitMarkdownForTelegram(`${"Абзац. ".repeat(80)}\n\n${table}\n\n${"Финал. ".repeat(80)}`, 900);
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every((c) => c.length <= 900));
  assert.ok(chunks.some((c) => c.includes("| строка 19 | значение 19 |")));
});

test("каждый отчёт и подпись файла содержат «Что проверить вручную»", () => {
  const custom = buildReport({
    title: "Проверка",
    sections: [{ label: "Вывод", markdown: "- пункт" }],
    manualChecks: ["Сверьте цены с досье.", "Проверьте ссылки."],
  });
  assert.ok(custom.includes("<h2>Что проверить вручную</h2>"));
  assert.ok(custom.includes("Сверьте цены с досье."));
  assert.ok(custom.includes("Проверьте ссылки."));

  const fallback = buildReport({ title: "Проверка", sections: [{ label: "Вывод", markdown: "- пункт" }] });
  assert.ok(fallback.includes("<h2>Что проверить вручную</h2>"));
  assert.ok(fallback.includes("Сверьте факты, цены, сроки и контакты с досье и материалами клиента."));

  const caption = attachmentCaption(["Сверьте цены с досье.", "Проверьте ссылки."]);
  assert.ok(caption.includes("Что проверить вручную:"));
  assert.ok(caption.includes("• Сверьте цены с досье."));
  assert.ok(caption.length <= 1024);
  assert.ok(attachmentCaption().includes("Что проверить вручную:"));
});

test("самопрезентация модели срезается, содержательный текст не трогается", () => {
  const leak = "Я — DeepSeek V4.1 Flash (DeepSeek). По материалам вижу: досье клиента пустое, поэтому план качественный.";
  assert.equal(stripSelfIntro(leak).startsWith("По материалам"), true);
  assert.equal(stripSelfIntro("Как ИИ-ассистент, я вижу три проблемы. Первая — сниппет.").startsWith("Первая") || stripSelfIntro("Как ИИ-ассистент, я вижу три проблемы. Первая — сниппет.").startsWith("я вижу"), true);

  const clean = "По материалам вижу три проблемы: сниппет, H1 и скорость.";
  assert.equal(stripSelfIntro(clean), clean);
  // Короткий остаток не считается содержательным: лучше оставить исходный текст, чем пустоту.
  assert.equal(stripSelfIntro("Я — GPT-6. Astra. ок"), "Я — GPT-6. Astra. ок");
});
