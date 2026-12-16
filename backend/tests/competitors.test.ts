// Автопоиск конкурентов (0.24.0): запросы, отсев каталогов и своих ссылок, дедуп, ранжирование.
import { test } from "node:test";
import assert from "node:assert/strict";
const { competitorQueries, scoreCandidate, discoverCompetitors, platformOf } = await import("../src/competitors.ts");

const ctx = { ownHost: "chekgorit.ru", businessTokens: ["стартер", "автоэлектрик", "генератор"], regionTokens: ["алчевск"], name: "Чек-Горит" };
const row = (url: string, title = "", snippet = ""): { title: string; url: string; snippet: string } => ({ title, url, snippet });

test("запросы: короткое ядро услуга+город, отзывы, группы ВК и vk.ru", () => {
  const q = competitorQueries({ business: "выездной автоэлектрик: диагностика, стартер", region: "Алчевск +35 км" });
  assert.equal(q[0], "выездной автоэлектрик Алчевск");
  assert.ok(q.some((x) => x.startsWith("site:vk.com")));
  assert.ok(q.some((x) => x.startsWith("site:vk.ru")));
  assert.ok(q.some((x) => /вконтакте/i.test(x)));
  assert.ok(q.every((x) => !x.includes(":") || x.startsWith("site:")), "двоеточия из досье не попадают в запрос");
});

test("свой сайт и каталоги не предлагаются", () => {
  assert.equal(scoreCandidate(row("https://chekgorit.ru/uslugi", "Чек-Горит"), ctx), null);
  assert.equal(scoreCandidate(row("https://avito.ru/alchevsk/remont", "Ремонт стартеров"), ctx), null);
  assert.equal(scoreCandidate(row("https://alchevsk.jsprav.ru/avtoelektriki/", "Автоэлектрики в Алчевске"), ctx), null);
  assert.equal(scoreCandidate(row("https://vk.com/id1026006670", "Авто-диагностика Алчевск"), ctx), null);
  assert.equal(scoreCandidate(row("https://avtoelektrikoff.ru/locations/", "Выездной автоэлектрик"), ctx), null);
  assert.equal(scoreCandidate(row("https://ok.ru/group/1/actualtopics", "Автодиагностика Алчевск"), ctx), null);
  assert.equal(scoreCandidate(row("https://yandex.ru/maps/org/x/1", "Автоэлектрик Алчевск"), ctx), null);
  assert.equal(scoreCandidate(row("https://vk.com/wall-123_45", "Ремонт стартеров Алчевск"), ctx), null);
  assert.equal(scoreCandidate(row("https://vkvideo.ru/video-1_2", "Автоэлектрик Алчевск"), ctx), null);
});

test("группа ВК с той же услугой и городом получает высокий счёт", () => {
  const c = scoreCandidate(row("https://vk.com/avtoelektrik_alchevsk", "Автоэлектрик Алчевск — стартеры, генераторы", "Ремонт стартеров"), ctx);
  assert.ok(c);
  assert.equal(c!.platform, "vk");
  assert.ok(c!.score >= 7);
  assert.ok(c!.reasons.some((r) => r.includes("регион")));
  assert.ok(c!.reasons.some((r) => r.includes("ВК")));
});

test("нерелевантная ссылка отбрасывается", () => {
  assert.equal(scoreCandidate(row("https://example.com", "Доставка цветов"), ctx), null);
});

test("дедуп по хосту и сортировка по счёту", async () => {
  const search = async (q: string) => q.startsWith("site:vk") ? [
    row("https://vk.com/avtoelektrik_alchevsk", "Автоэлектрик Алчевск", "стартеры генераторы"),
    row("https://vk.com/avtoelektrik_alchevsk?w=wall1", "Автоэлектрик Алчевск", "стартеры"),
  ] : [
    row("https://master-starter.ru/", "Ремонт стартеров Алчевск", "автоэлектрик генератор"),
    row("https://vk.com/avtoelektrik_alchevsk", "Автоэлектрик Алчевск", "стартеры генераторы"),
  ];
  const list = await discoverCompetitors({ business: "ремонт стартеров", region: "Алчевск", site: "chekgorit.ru" }, { search });
  assert.equal(list.length, 2, "дубликат одной группы не повторяется");
  assert.deepEqual(list.map((c) => c.platform).sort(), ["site", "vk"]);
  assert.ok(list[0].score >= list[1].score);
});

test("сбой поиска не роняет подбор", async () => {
  const list = await discoverCompetitors({ business: "ремонт стартеров", region: "Алчевск" }, { search: async () => { throw new Error("402"); } });
  assert.deepEqual(list, []);
});

test("платформа определяется по адресу", () => {
  assert.equal(platformOf("https://vk.com/foo"), "vk");
  assert.equal(platformOf("https://t.me/foo"), "tg");
  assert.equal(platformOf("https://2gis.ru/alchevsk"), "map");
  assert.equal(platformOf("https://master.ru/"), "site");
});
