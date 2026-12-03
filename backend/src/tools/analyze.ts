// SEO-аналитик (/analyze) — разбор страницы конкурента без платных API.
// MVP: парсим мета-теги сами, вывод синтезирует LLM (слот research).
import { chat } from "../llm.ts";
import { addMsg } from "../context.ts";
import { getClientContext } from "../clients.ts";
import { loadSkill } from "../skills.ts";

// Скилл читаем при КАЖДОМ вызове: правка skills/seo-audit.md применяется без рестарта (кэш в skills.ts — по mtime)
const seoSystem = (): string => loadSkill("seo-audit") || `Ты — SEO-аналитик. Краткий разбор: интент, плюсы, минусы, 3 действия.`;

interface PageMeta {
  title: string;
  description: string;
  keywords: string;
  h1s: string[];
  canonical: string;
  og: Record<string, string>;
  bodyText: string;
}

export function extractMeta(html: string): PageMeta {
  const grab = (re: RegExp): string => {
    const m = html.match(re);
    return m ? m[1].replace(/&amp;/g, "&").replace(/&quot;/g, '"').trim() : "";
  };
  const h1s = [...html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/gi)]
    .slice(0, 5)
    .map((m) => m[1].replace(/<[^>]+>/g, "").trim())
    .filter(Boolean);
  const clean = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return {
    title: grab(/<title[^>]*>([\s\S]*?)<\/title>/i),
    description: grab(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i),
    keywords: grab(/<meta[^>]+name=["']keywords["'][^>]+content=["']([^"']*)["']/i),
    h1s,
    canonical: grab(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']*)["']/i),
    og: {
      title: grab(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']*)["']/i),
      description: grab(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']*)["']/i),
      image: grab(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']*)["']/i),
    },
    bodyText: clean,
  };
}

async function fetchPage(url: string): Promise<{ html: string; via: string }> {
  const errors: string[] = [];

  // попытка 1: прямой запрос с браузерными заголовками (2 раза — сети/защиты дёргаются)
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 12_000);
      try {
        const res = await fetch(url, {
          signal: ctrl.signal,
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
            Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "ru-RU,ru;q=0.9,en;q=0.8",
          },
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return { html: await res.text(), via: "direct" };
      } finally {
        clearTimeout(timer);
      }
    } catch (e) {
      errors.push(`direct#${attempt}: ${(e as Error).message}`);
      if (attempt < 2) await new Promise((r) => setTimeout(r, 1000));
    }
  }

  // попытка 2: рендер-ридер Jina (обходит часть антибот-защит; бесплатно, без ключа)
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 25_000);
    try {
      const res = await fetch(`https://r.jina.ai/${url}`, { signal: ctrl.signal, headers: { Accept: "text/plain" } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return { html: await res.text(), via: "jina" };
    } finally {
      clearTimeout(timer);
    }
  } catch (e) {
    errors.push(`jina: ${(e as Error).message}`);
  }

  throw new Error(`не удалось загрузить страницу (${errors.join("; ")}) — проверь, что адрес существует и доступен`);
}

export async function runAnalyze(threadId: number, rawArg: string): Promise<string> {
  // из аргумента (может быть цепочка с контекстом) берём первый http(s)-URL
  let url = (rawArg.match(/https?:\/\/[^\s,;"'<>\u0410-\u044F]+/i) ?? [""])[0].trim();
  if (!url) {
    // домен без протокола: чекгорит.рф / www.example.ru/path
    const bare = rawArg.match(/(?:www\.)?[a-zа-яё0-9][a-zа-яё0-9-]{1,}\.[a-zа-яё]{2,}(?:\.[a-zа-яё]{2,})?(?:\/[^\s,;"'<>]*)?/i)?.[0];
    if (bare) url = "https://" + bare;
  }
  if (!url) {
    return "Формат: /analyze <url>\nПример: /analyze https://example.com";
  }
  const { html, via } = await fetchPage(url);
  const meta = extractMeta(html);
  const viaNote = via === "jina" ? "\n(получено через рендер-ридер: страница защищена от прямого парсинга)" : "";
  const facts = [
    `URL: ${url.trim()}`,
    `Title: ${meta.title || "—"}`,
    `Description: ${meta.description || "—"}`,
    `Keywords: ${meta.keywords || "—"}`,
    `H1: ${meta.h1s.join(" | ") || "—"}`,
    `Canonical: ${meta.canonical || "—"}`,
    `OG title: ${meta.og.title || "—"}`,
    `Текст страницы (фрагмент): ${meta.bodyText.slice(0, 2500)}`,
  ].join("\n");

  const summary = await chat("research", seoSystem(), facts, { maxTokens: 750, temperature: 0.3 });
  const header = `🔍 Разбор: ${url.trim()}${viaNote}\n\n**Что видно:**\nTitle: ${meta.title || "—"}\nH1: ${meta.h1s.join(" | ") || "—"}\nDescription: ${meta.description || "—"}\n\n**Анализ:**`;
  addMsg(threadId, "bot", summary.slice(0, 500));
  return `${header}\n${summary}`;
}
