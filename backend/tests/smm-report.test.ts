import assert from "node:assert/strict";
import test from "node:test";
import { renderSmmReport } from "../src/smm-report.ts";
import type { ReportDocument } from "../src/report-document.ts";

const body = `Первый абзац. ${"Подробности без сокращения. ".repeat(180)}\n\n**Как есть** & <конец>\nФинал`;
const publication = { id: 1, week: "Неделя 1", day: "Пн", platform: 'Канал\" onclick=\"нет', rubric: "Совет", topic: "Подготовка", format: "Разбор", cta: "Записаться <сюда>", body, review: ["Какую цену указывать?"] };
const doc: ReportDocument = {
  version: 1, kind: "smm", title: "План <мастерской>",
  brief: { goal: "Объяснить & показать", sources: [
    { kind: "search", label: "Заголовок <поиска>", url: "https://example.org/?a=1&b=2" },
    { kind: "vk", label: "Запись", url: 'javascript:alert("нет")' },
  ], notes: "Совет вне плана\n\nЕщё <один>" },
  publications: [publication, { ...publication, id: 2, platform: "Телеграм", topic: "Финальный разбор", body: "Текст второй публикации", review: [] }],
  manualChecks: ["Уточнить <контакт>", "Сверить даты & условия"],
};

test("Автономный SMM: календарь ведёт к полному тексту, вопросы и источники читаются без JS", () => {
  const html = renderSmmReport(doc);
  const page = html.split("<script>")[0];
  assert.ok(page.includes("Цель: Объяснить &amp; показать"));
  assert.ok(page.includes('data-count="2">2</span>'));
  assert.ok(page.includes('href="#post-1"') && page.includes('id="post-1"'));
  assert.ok(page.includes(`${body.replace("& <конец>", "&amp; &lt;конец&gt;")}</div>`));
  assert.ok(page.includes('data-copy="body-1">Скопировать черновик') && page.includes('id="body-1"'));
  assert.ok(page.includes('data-copy="body-2">Скопировать текст') && page.includes('id="body-2">Текст второй публикации'));
  for (const text of ["Рубрика: Совет", "Формат: Разбор", "Записаться &lt;сюда&gt;", "Какую цену указывать?", "Без пометок", "Поисковый фрагмент", "Заголовок &lt;поиска&gt;", "Совет вне плана\n\nЕщё &lt;один&gt;", "Что проверить вручную", "Уточнить &lt;контакт&gt;", "Сверить даты &amp; условия"]) assert.ok(page.includes(text), text);
  assert.ok(page.includes('href="https://example.org/?a=1&amp;b=2"'));
  assert.ok(!page.includes('href="javascript:') && !page.includes(' onclick="'));
  assert.ok(!/<(?:script|link|img)\b[^>]+(?:src|href)=/i.test(html));
  assert.ok(page.includes("Публикации по площадкам") && page.includes("50%"));
});

test("Старый SMM: отсутствие брифа не заменяется выдуманной целью, одна площадка — без графика", () => {
  const html = renderSmmReport({ ...doc, brief: undefined, publications: [publication] });
  assert.ok(html.includes("Цель: не указана в документе"));
  assert.ok(html.includes("Источники не указаны."));
  assert.ok(!html.includes("Публикации по площадкам"));
  assert.ok(!html.includes("Дополнительные материалы"));
});

test("SMM report: ритм по неделям и платформенные классы карточек", () => {
  const posts = [
    { ...publication, id: 1, platform: "Telegram", review: [] },
    { ...publication, id: 2, platform: "Telegram", review: [] },
    { ...publication, id: 3, week: "Неделя 2", platform: "ВКонтакте", body: "Пост ВК", review: [] },
    { ...publication, id: 4, week: "Неделя 2", platform: "ВКонтакте", body: "Пост ВК 2", review: [] },
  ];
  const html = renderSmmReport({ ...doc, publications: posts });
  assert.ok(html.includes("Ритм публикаций"));
  assert.ok(html.includes("публикаций по неделям · всего 4"));
  assert.ok(html.includes("нед. 1") && html.includes("нед. 2"));
  assert.ok(html.includes('id="post-1" data-platform="telegram"'));
  assert.ok(html.includes('id="post-3" data-platform="vk"'));
  assert.ok(html.includes("Публикации по площадкам") && html.includes("50%"));
});
