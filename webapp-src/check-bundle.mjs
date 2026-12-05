// Проверка собранных бандлов: исполняем инлайн-скрипт после готовности DOM
// (jsdom не умеет ES-модули, поэтому код исполняется как обычный скрипт)
// и печатаем ошибки рендера. Запуск: node check-bundle.mjs
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

function extractInline(html) {
  const m = html.match(/<script type="module"[^>]*>([\s\S]*?)<\/script>/);
  return m ? m[1] : null;
}

async function check(file) {
  const html = readFileSync(file, "utf8");
  const code = extractInline(html);
  if (!code) return console.log(`${file}: НЕ НАЙДЕН инлайн-скрипт`);
  const errors = [];
  const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ""), {
    url: "https://staff.чекгорит.рф/",
    pretendToBeVisual: true,
    runScripts: "outside-only",
  });
  const { window } = dom;
  window.matchMedia = window.matchMedia || (() => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
  window.fetch = async () => ({ ok: true, status: 200, json: async () => ({}) });
  window.addEventListener("error", (e) => errors.push("error: " + (e.error?.stack || e.message)));
  window.addEventListener("unhandledrejection", (e) => errors.push("rejection: " + String(e.reason)));
  try {
    window.eval(code);
  } catch (e) {
    errors.push("throw: " + (e && e.stack ? e.stack.split("\n").slice(0, 4).join(" | ") : String(e)));
  }
  await new Promise((r) => setTimeout(r, 800));
  const root = window.document.getElementById("root");
  const text = (root?.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 160);
  console.log(`${file}: root.children=${root?.children.length ?? -1} text="${text}"`);
  if (errors.length) console.log("  ОШИБКИ:\n  " + errors.join("\n  "));
}

await check("../backend/webapp/index-user.html");
await check("../backend/webapp/index-admin.html");
