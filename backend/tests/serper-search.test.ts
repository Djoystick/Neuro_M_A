// Serper: первый в цепочке, если задан SERPER_KEY; ответ маппится в DdgResult.
import { test } from "node:test";
import assert from "node:assert/strict";

const { ddgSearch } = await import("../src/enrich.ts");

test("Serper: при ключе идёт первым и отдаёт organic как результаты", async () => {
  const calls: Array<{ url: string; body: unknown }> = [];
  const realFetch = globalThis.fetch;
  process.env.SERPER_KEY = "test-key";
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: String(url), body: init?.body ? JSON.parse(String(init.body)) : null });
    return new Response(JSON.stringify({ organic: [
      { title: "Автоэлектрик Алчевск — Чек-Горит", link: "https://chekgorit.ru/", snippet: "Выезд до 35 км" },
      { title: "Без ссылки", snippet: "мусор" },
    ] }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  try {
    const res = await ddgSearch("автоэлектрик алчевск", 5);
    assert.equal(calls.length, 1, "остальные провайдеры не дёргаются");
    assert.match(calls[0].url, /google\.serper\.dev/);
    assert.deepEqual((calls[0].body as { q: string }).q, "автоэлектрик алчевск");
    assert.equal(res.length, 1, "записи без ссылки отброшены");
    assert.equal(res[0].url, "https://chekgorit.ru/");
    assert.equal(res[0].title, "Автоэлектрик Алчевск — Чек-Горит");
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.SERPER_KEY;
  }
});

test("Serper: 429 не ломает поиск — цепочка идёт дальше", async () => {
  const realFetch = globalThis.fetch;
  let serperCalled = false;
  process.env.SERPER_KEY = "test-key";
  globalThis.fetch = (async (url: string | URL) => {
    if (String(url).includes("google.serper.dev")) {
      serperCalled = true;
      return new Response(JSON.stringify({ message: "quota" }), { status: 429 });
    }
    return new Response("<html>no</html>", { status: 403 });
  }) as typeof fetch;
  try {
    await assert.rejects(() => ddgSearch("тест", 3), (e: Error) => { assert.match(e.message, /Serper HTTP 429/); return true; });
    assert.equal(serperCalled, true);
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.SERPER_KEY;
  }
});
