// Сравнение с конкурентами (0.25.0): разбор досье, метрики ВК и сайта, выводы — без сети.
import { test } from "node:test";
import assert from "node:assert/strict";
const { parseCompetitors, parseFrequency, vkStats, siteFacts, buildTakeaways } = await import("../src/tools/compare.ts");

test("конкуренты из досье: имя | ссылка | комментарий, голые ссылки и дедуп", () => {
  const refs = parseCompetitors("Гараж | vk.com/garage_i81 | ремонт стартеров\nhttps://master-starter.ru/\nГараж | https://vk.com/garage_i81 | дубль\nбез ссылки");
  assert.equal(refs.length, 2);
  assert.equal(refs[0].name, "Гараж");
  assert.ok(refs[0].url.includes("garage_i81"));
  assert.equal(refs[1].url, "https://master-starter.ru/");
});

test("частота постов из досье", () => {
  assert.equal(parseFrequency("3 раза в неделю"), 3);
  assert.equal(parseFrequency("каждый день"), 7);
  assert.equal(parseFrequency("2 в месяц"), 0.5);
  assert.equal(parseFrequency(""), null);
});

test("метрики стены ВК: частота, лайки, CTA, частые слова", () => {
  const posts = [
    { group: "domain:x", link: "l1", date: "2026-12-01", text: "Ремонт стартеров Алчевск — позвоните нам", likes: 10, views: 100 },
    { group: "domain:x", link: "l2", date: "2026-12-03", text: "Диагностика генератора и стартеров", likes: 20, views: 200 },
    { group: "domain:x", link: "l3", date: "2026-12-08", text: "Записаться на диагностику стартера, 79591839984", likes: 30, views: 300 },
  ];
  const m = vkStats(posts);
  assert.equal(m.count, 3);
  assert.equal(m.avgLikes, 20);
  assert.equal(m.avgViews, 200);
  assert.equal(m.ctaShare, 67);
  assert.ok(m.topWords.includes("стартеров") || m.topWords.includes("стартера"));
  assert.ok(!m.topWords.some((w) => /^\d+$/.test(w)), "номера телефонов не попадают в темы");
  assert.ok(m.perWeek >= 2 && m.perWeek <= 3);
});

test("факты сайта: заголовки, цены и призывы", () => {
  const html = `<html><head><title>Автоэлектрик Алчевск</title><meta name="description" content="Выездная диагностика"></head><body><h1>Ремонт стартеров</h1><h2>Цены</h2><p>Диагностика 2 500 ₽, ремонт от 1 200 руб.</p><p>Позвоните или оставьте заявку</p></body></html>`;
  const f = siteFacts(html);
  assert.equal(f.title, "Автоэлектрик Алчевск");
  assert.equal(f.h1, "Ремонт стартеров");
  assert.equal(f.description, "Выездная диагностика");
  assert.equal(f.hasPrices, true);
  assert.ok(f.priceSamples.length >= 1);
  assert.ok(f.ctaCount >= 2);
});

test("выводы: чаще публикует и показывает цены", () => {
  const rows = [
    { ref: { name: "Гараж", url: "vk.com/g" }, kind: "vk" as const, vk: { count: 12, days: 14, perWeek: 6, avgLikes: 5, avgViews: null, avgLen: 200, ctaShare: 10, topWords: ["стартеры"] } },
    { ref: { name: "Мастер", url: "master.ru" }, kind: "site" as const, site: { title: "Мастер", description: "", h1: "x", h2Count: 3, hasPrices: true, priceSamples: ["2500 ₽"], ctaCount: 4, textChars: 900 } },
  ];
  const out = buildTakeaways({ freq: 3, site: null }, rows).join(" ");
  assert.ok(out.includes("публикует чаще"));
  assert.ok(out.includes("показаны цены"));
  assert.ok(out.includes("пустой description"));
});
