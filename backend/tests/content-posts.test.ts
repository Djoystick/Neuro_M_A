import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePosts } from "../src/content-posts.ts";

test("post parser: indexes complete posts and keeps their internal numbering", () => {
  const parsed = parsePosts(`#### Пост 2\nХук второго поста.\n\n1. Первый шаг.\n2. Второй шаг.\n\nПозвонить.\n\n#### Пост 3\nТекст третьего поста.`);
  assert.equal(parsed.size, 2);
  assert.equal(parsed.get(2), "Хук второго поста.\n\n1. Первый шаг.\n2. Второй шаг.\n\nПозвонить.");
  assert.equal(parsed.get(3), "Текст третьего поста.");
});

test("post parser: accepts heading variants and strips outer Markdown only", () => {
  const parsed = parsePosts(`## **Пост 1**\n**Хук поста**\n\n• Первый пункт\n\nCTA`);
  assert.equal(parsed.get(1), "Хук поста\n\n• Первый пункт\n\nCTA");
});
