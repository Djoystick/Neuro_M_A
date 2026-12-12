import { test } from "node:test";
import assert from "node:assert/strict";
import { parseVkTarget, extractVkTargets, extractCompetitorVkTargets, formatVkCompetitors, formatCompetitorList, type VkWallPost } from "../src/vk.ts";

test("vk target parser: club/public links and numeric ids normalize to owner_id", () => {
  assert.equal(parseVkTarget("https://vk.com/club241457660"), "-241457660");
  assert.equal(parseVkTarget("https://m.vk.com/my_shop"), "domain:my_shop");
  assert.equal(parseVkTarget("-123456789"), "-123456789");
  assert.equal(parseVkTarget("12345"), null);
  assert.equal(parseVkTarget(""), null);
});

test("vk target extractor: pulls groups from text", () => {
  assert.deepEqual(extractVkTargets(["Telegram, https://vk.com/chekgorit", "vk.com/club241457660 и vk.com/autoelectric_alchevsk"]), ["chekgorit", "club241457660", "autoelectric_alchevsk"]);
  assert.deepEqual(extractVkTargets([undefined, ""]), []);
});

test("vk competitors formatter: links, dates and engagement", () => {
  const posts: VkWallPost[] = [{ group: "-1", link: "https://vk.com/wall-1_101", date: "2026-12-01", text: "Стартер щёлкает? Приезжайте.", likes: 12, views: 900 }];
  const block = formatVkCompetitors(posts);
  assert.ok(block.startsWith("ВК-КОНКУРЕНТЫ"));
  assert.ok(block.includes("https://vk.com/wall-1_101"));
  assert.ok(block.includes("2026-12-01"));
  assert.ok(block.includes("Стартер щёлкает?"));
  assert.equal(formatVkCompetitors([]), "");
});

test("vk competitor extractor: structured field, argument links, and legacy notes; excludes other notes", () => {
  const dossier = { competitors: "Ремонт-ЛНР | vk.com/club999 | ремонт\nАвтоДиагност | vk.com/club888 | диагностика", notes: "Конкуренты: vk.com/old_from_notes\nДругое: vk.com/notatarget" };
  assert.deepEqual(extractCompetitorVkTargets("", dossier).sort(), ["club888", "club999", "old_from_notes"]);
  assert.deepEqual(extractCompetitorVkTargets("конкурент vk.com/from_arg"), ["from_arg"]);
  assert.deepEqual(extractCompetitorVkTargets("план", { notes: "Площадки: vk.com/own_group" }), []);
});

test("vk competitor list: names from structured field", () => {
  assert.equal(formatCompetitorList({ competitors: "Ремонт-ЛНР | vk.com/club999 | ремонт\nАвтоДиагност | vk.com/club888 | диагностика" }), "Конкуренты (явно указаны в досье): Ремонт-ЛНР; АвтоДиагност");
  assert.equal(formatCompetitorList({}), "");
});
