// Досье в аккаунтах: быстрый /client без опроса, сайт и контакты отдельными полями,
// полная форма и «Заполнить заново» — в пульте, старое досье бот не стирает.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rmSync } from "node:fs";

const TEST_DB = "data/test-client-dossier.db";
for (const suffix of ["", "-journal", "-wal", "-shm"]) rmSync(TEST_DB + suffix, { force: true });
process.env.APP_DB_PATH = TEST_DB;
const { parseFreeform, parseClientInput, runClient } = await import("../src/tools/client.ts");
const { getClientByKey } = await import("../src/clients.ts");
const { ensureOwnedAccount } = await import("../src/accounts.ts");

const account = ensureOwnedAccount({ id: 6208918931, first_name: "Владелец" });
const ctx = (threadId: number) => ({ accountId: account.id, chatId: -1006060760534, threadId, userId: 6208918931 });

test("parseFreeform: «Название — услуги»", () => {
  const r = parseFreeform("Чек-Горит — выездной автоэлектрик: диагностика");
  assert.equal(r?.name, "Чек-Горит");
  assert.match(r!.business, /автоэлектрик/);
});

test("parseFreeform: без разделителя — null", () => {
  assert.equal(parseFreeform("автоэлектрик"), null);
});

test("parseClientInput: при готовом досье достаточно одного поля", () => {
  const existing = { name: "Ч", business: "б", region: "x", tone: "t", updated_at: "" };
  assert.deepEqual(parseClientInput("География: Алчевск", existing), { region: "Алчевск" });
});

test("parseClientInput: сайт и телефон — отдельные поля, а не примечания", () => {
  const r = parseClientInput("Клиент: Ч\nБизнес: б\nСайт: https://чекгорит.рф\nТелефон: +7 959 299-31-30");
  assert.equal(r!.site, "https://чекгорит.рф");
  assert.match(r!.contacts!, /959/);
  assert.equal(r!.notes, undefined);
});

test("runClient: строка создаёт досье, правка поля и сайт не трогают остальное, текст — в примечания", async () => {
  await runClient(ctx(501), "Чек-Горит — выездной автоэлектрик");
  assert.equal(getClientByKey(ctx(501))?.business, "выездной автоэлектрик");
  await runClient(ctx(501), "География: Алчевск +35 км");
  await runClient(ctx(501), "Сайт: чекгорит.рф");
  const c = getClientByKey(ctx(501))!;
  assert.equal(c.region, "Алчевск +35 км");
  assert.equal(c.site, "чекгорит.рф");
  assert.equal(c.business, "выездной автоэлектрик");
  await runClient(ctx(501), "работает без выходных");
  assert.match(getClientByKey(ctx(501))!.notes ?? "", /без выходных/);
});

test("parseClientInput: «Конкуренты:» — отдельное поле досье, не примечания", () => {
  const r = parseClientInput("Клиент: Ч\nБизнес: б\nКонкуренты: АвтоСервис | vk.com/rival1 | та же география");
  assert.equal(r!.competitors, "АвтоСервис | vk.com/rival1 | та же география");
  assert.equal(r!.notes, undefined);
});

test("runClient: конкуренты сохраняются и видны в досье", async () => {
  await runClient(ctx(504), "Чек-Горит — выездной автоэлектрик");
  await runClient(ctx(504), "Конкуренты: Ремонт-ЛНР | vk.com/club999 | ремонт проводки\nАвтоДиагност | vk.com/club888 | компьютерная диагностика");
  const c = getClientByKey(ctx(504))!;
  assert.match(c.competitors ?? "", /club999/);
  assert.match(c.competitors ?? "", /АвтоДиагност/);
  const shown = String(await runClient(ctx(504), ""));
  assert.match(shown, /Конкуренты:/);
});

test("runClient: пустой /client создаёт черновик и ведёт в пульт, а не задаёт вопросы", async () => {
  const out = String(await runClient(ctx(502), ""));
  assert.match(out, /Черновик досье создан/);
  assert.match(out, /пульте/);
  assert.equal(getClientByKey(ctx(502))?.business, "");
});

test("runClient: «заново» не стирает досье — перезаполнение в пульте", async () => {
  await runClient(ctx(503), "Пекарня — хлеб и выпечка");
  const out = String(await runClient(ctx(503), "заново"));
  assert.match(out, /Заполнить заново/);
  assert.equal(getClientByKey(ctx(503))?.business, "хлеб и выпечка");
});

test("runClient: поле длиннее лимита отклоняется с понятной ошибкой", async () => {
  const out = String(await runClient(ctx(505), `Клиент: ${"А".repeat(100)}\nБизнес: тест`));
  assert.match(out, /длиннее 80/);
  assert.equal(getClientByKey(ctx(505)), undefined);
});

const { resolveActiveClient, setActiveClient, listClients } = await import("../src/clients.ts");

test("active client: явный выбор перекрывает досье темы; выбор в теме не затрагивает другую", async () => {
  await runClient(ctx(601), "Автоэлектрик — диагностика");
  await runClient(ctx(602), "Пекарня — хлеб");
  const bakery = listClients(account.id).find((c) => c.name === "Пекарня")!;
  const car = listClients(account.id).find((c) => c.name === "Автоэлектрик")!;
  setActiveClient(ctx(601), bakery.id!);
  assert.equal(resolveActiveClient(ctx(601))?.name, "Пекарня");
  assert.equal(resolveActiveClient(ctx(602))?.name, "Пекарня"); // исходный клиент темы 602 и так пекарня
  setActiveClient(ctx(602), car.id!);
  assert.equal(resolveActiveClient(ctx(602))?.name, "Автоэлектрик");
  assert.equal(resolveActiveClient(ctx(601))?.name, "Пекарня");
});

test("active client: выбор в теме без досье не подменяет другие темы", () => {
  const bakery = listClients(account.id).find((c) => c.name === "Пекарня")!;
  setActiveClient(ctx(603), bakery.id!);
  assert.equal(resolveActiveClient(ctx(603))?.name, "Пекарня");
  assert.equal(resolveActiveClient(ctx(604)), undefined);
});

test("active client: правки через /client обновляют выбранное досье", async () => {
  const bakery = listClients(account.id).find((c) => c.name === "Пекарня")!;
  setActiveClient(ctx(605), bakery.id!);
  await runClient(ctx(605), "География: Луганск");
  assert.equal(getClientByKey(ctx(605)), undefined);
  assert.equal(listClients(account.id).find((c) => c.name === "Пекарня")!.region, "Луганск");
});
