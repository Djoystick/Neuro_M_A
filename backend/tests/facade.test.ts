import { test } from "node:test";
import assert from "node:assert/strict";
import {
  routeStarterIntent, starterGoal, formatTaskConfirmation, isDossierReady, looksLikeTask, isBareSiteInput, shouldAutoConfirmDraft,
  formatLiveStatus, formatHowResult, setPendingFacade, getPendingFacade, clearPendingFacade,
} from "../src/facade.ts";
import type { TaskEventRow } from "../src/task-events.ts";

const ev = (p: Partial<TaskEventRow>): TaskEventRow => ({
  id: 1, run_id: "r", account_id: 1, user_id: 1, chat_id: 1, thread_id: 0,
  task_type: "goal", event: "task_step", step: null, status: "ok", title: null,
  summary: null, source_url: null, meta: {}, duration_ms: null, created_at: 0, ...p,
});

test("facade: ссылка конкурента идёт в analyze одного сайта", () => {
  const t = routeStarterIntent("разбери конкурента https://example.com/services");
  assert.equal(t.command, "analyze");
  assert.equal(t.arg, "https://example.com/services");
  assert.ok(formatTaskConfirmation(t).includes("Делаю: Разбор одного конкурента"));
});

test("facade: звонки, контент и своя задача маршрутизируются без команд", () => {
  assert.equal(routeStarterIntent("нужно больше звонков с сайта").command, "goal");
  assert.equal(routeStarterIntent("сделай посты для соцсетей на неделю").command, "smm");
  assert.equal(routeStarterIntent("подготовь страницу диагностики").command, "brief");
  assert.equal(routeStarterIntent("помоги выйти в новый город").command, "goal");
});

test("facade: стартовые задачи calls/content готовы, competitor ждёт ссылку", () => {
  assert.equal(starterGoal("calls")?.command, "goal");
  assert.equal(starterGoal("content")?.command, "smm");
  assert.equal(starterGoal("competitor"), null);
});

test("facade: черновик из /start не считается готовым досье", () => {
  assert.equal(isDossierReady(undefined), false);
  assert.equal(isDossierReady({ name: "Мой первый клиент", business: "" }), false);
  assert.equal(isDossierReady({ name: "Чек-Горит", business: "выездной автоэлектрик" }), true);
});

test("facade: первое сообщение отличает задачу от бизнеса", () => {
  assert.equal(looksLikeTask("https://example.com"), false);
  assert.equal(looksLikeTask("Виантур, Алчевск"), false);
  assert.equal(looksLikeTask("нужно больше звонков с сайта"), true);
  assert.equal(looksLikeTask("помоги выйти в новый город"), true);
});

test("facade: голая ссылка — сайт для досье, а не задача", () => {
  assert.equal(isBareSiteInput("https://example.com"), true);
  assert.equal(isBareSiteInput("www.example.com/services"), true);
  assert.equal(isBareSiteInput("разбери конкурента https://example.com"), false);
  assert.equal(isBareSiteInput("нужно больше звонков с сайта"), false);
});

test("facade: авто-подтверждение только при уверенном досье", () => {
  assert.equal(shouldAutoConfirmDraft({ dossier: { name: "Чек-Горит", business: "автоэлектрик" }, confidence: { name: 0.9, business: 0.8 } }), true);
  assert.equal(shouldAutoConfirmDraft({ dossier: { name: "Чек-Горит", business: "автоэлектрик" }, confidence: { name: 0.9, business: 0.5 } }), false);
  assert.equal(shouldAutoConfirmDraft({ dossier: { name: "Чек-Горит", business: "" }, confidence: {} }), false);
});

test("facade: живой статус показывает план, текущий и упавший шаг честно", () => {
  const text = formatLiveStatus("Разбираю конкурента", [
    ev({ step: "plan", meta: { steps: ["analyze", "cluster", "brief"] } }),
    ev({ step: "analyze", status: "ok" }),
    ev({ step: "cluster", status: "failed" }),
  ]);
  assert.ok(text.includes("✓ Изучил сайт и источники"));
  assert.ok(text.includes("⚠ Сгруппировал запросы"));
  assert.ok(text.includes("● Собрал ТЗ"));
});

test("facade: блок прозрачности даёт шаги, источники и время без токенов", () => {
  const text = formatHowResult([
    ev({ event: "task_started", status: "started" }),
    ev({ step: "plan", meta: { steps: ["analyze", "brief"] } }),
    ev({ step: "analyze", status: "ok", source_url: "https://example.com" }),
    ev({ step: "brief", status: "ok" }),
    ev({ event: "task_completed", duration_ms: 62000 }),
  ]);
  assert.ok(text.includes("Как получен результат"));
  assert.ok(text.includes("https://example.com"));
  assert.ok(text.includes("62 с"));
  assert.ok(!/токен|модел/i.test(text));
});

test("facade: pending-состояние подтверждения хранится по пользователю", () => {
  setPendingFacade(42, { kind: "confirm", task: routeStarterIntent("больше заявок") });
  assert.equal(getPendingFacade(42)?.kind, "confirm");
  clearPendingFacade(42);
  assert.equal(getPendingFacade(42), undefined);
});
