// Классы отказов и паузы: 429 не убивает модель, 403 — надолго, серия таймаутов — по нарастающей.
// Оживление проверяется временем: после downUntil модель снова первая в порядке.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  classifyFail,
  recordFail,
  recordOk,
  isBlocked,
  orderByHealth,
  resetHealth,
  healthOf,
  healthSnapshot,
  applyCheckStatus,
  RATE_LIMIT_PAUSE_MS,
  UNAVAILABLE_PAUSE_MS,
} from "../src/models/health.ts";

test("классы отказов", () => {
  assert.equal(classifyFail("HTTP 429 Too Many Requests"), "rate_limit");
  assert.equal(classifyFail("HTTP 403 модель недоступна для твоего ключа"), "auth");
  assert.equal(classifyFail("нет ключа (NEXUS_KEY) для https://x"), "auth");
  assert.equal(classifyFail("404 модель не найдена"), "missing");
  assert.equal(classifyFail("The operation was aborted due to timeout"), "timeout");
  assert.equal(classifyFail("HTTP 503 нет рабочих каналов"), "overload");
  assert.equal(classifyFail("пустой ответ модели"), "empty");
});

test("429 — минутная пауза и не считается смертью", () => {
  resetHealth();
  const k = "a|m";
  const now = 1_000_000;
  const r = recordFail(k, "HTTP 429", now);
  assert.equal(r.kind, "rate_limit");
  assert.equal(r.fails, 0);
  assert.equal(r.downUntil, now + RATE_LIMIT_PAUSE_MS);
  assert.equal(isBlocked(k, now + 1), true);
  assert.equal(isBlocked(k, now + RATE_LIMIT_PAUSE_MS + 1), false);
});

test("серия таймаутов: паузы 1 → 5 → 15 → 30 минут", () => {
  resetHealth();
  const k = "b|m";
  const t = 0;
  assert.equal(recordFail(k, "timeout", t).downUntil, 60_000);
  assert.equal(recordFail(k, "timeout", t).downUntil, 300_000);
  assert.equal(recordFail(k, "timeout", t).downUntil, 900_000);
  assert.equal(recordFail(k, "timeout", t).downUntil, 1_800_000);
  assert.equal(recordFail(k, "timeout", t).downUntil, 1_800_000);
});

test("403 — полчаса, а не минута", () => {
  resetHealth();
  const now = 5_000;
  const r = recordFail("c|m", "HTTP 403 forbidden", now);
  assert.equal(r.kind, "auth");
  assert.equal(r.downUntil, now + UNAVAILABLE_PAUSE_MS);
});

test("успех возвращает модель в строй и обнуляет счётчик", () => {
  resetHealth();
  const k = "d|m";
  for (let i = 0; i < 3; i++) recordFail(k, "HTTP 503", 0);
  assert.equal(healthOf(k).fails, 3);
  recordOk(k, 10);
  const s = healthOf(k);
  assert.equal(s.fails, 0);
  assert.equal(s.downUntil, 0);
  assert.equal(isBlocked(k, 10), false);
});

test("два провала L1 — карантин на 10 минут, успешный L1 снимает сразу", () => {
  resetHealth();
  const k = "q|m";
  const now = Date.now();
  applyCheckStatus(k, false, now);
  assert.equal(isBlocked(k, now + 1), false);
  applyCheckStatus(k, false, now);
  assert.equal(isBlocked(k, now + 9 * 60_000), true);
  assert.equal(isBlocked(k, now + 10 * 60_000 + 1), false);
  assert.ok(healthSnapshot().some((h) => h.key === k && h.blocked));
  applyCheckStatus(k, false, now);
  applyCheckStatus(k, true, now + 1);
  assert.equal(isBlocked(k, now + 2), false);
  resetHealth();
});

test("порядок: заблокированные уходят в конец, внутри группы — по качеству", () => {
  resetHealth();
  const now = 1_000;
  recordFail("p2|m", "HTTP 403", now); // второй по качеству выключен
  const list = [
    { k: "p3|m", p: 3 },
    { k: "p1|m", p: 1 },
    { k: "p2|m", p: 2 },
  ];
  const ordered = orderByHealth(list, (x) => x.k, (x) => x.p, now);
  assert.deepEqual(ordered.map((x) => x.k), ["p1|m", "p3|m", "p2|m"]);
});
