// Форматирование вывода: Markdown от LLM → безопасный HTML для Telegram
// и полноценный HTML-отчёт (карточки, таблицы, SVG-графики) одним файлом.
import { APP_VERSION, BUILD_COMMIT } from "./version.ts";

const escHtml = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function inlineTelegram(raw: string): string {
  const saved: string[] = [];
  const save = (html: string): string => `\u0000${saved.push(html) - 1}\u0000`;
  let t = raw.replace(/`([^`\n]+)`/g, (_m, code: string) => save(`<code>${escHtml(code)}</code>`));
  t = t.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_m, label: string, url: string) =>
    save(`<a href="${escHtml(url)}">${escHtml(label.replace(/\*\*/g, ""))}</a>`));
  t = escHtml(t)
    .replace(/\[подтвердить([^\]]*)\]/gi, "⚠ подтвердить$1")
    .replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>")
    .replace(/__([^_\n]+)__/g, "<b>$1</b>")
    .replace(/~~([^~\n]+)~~/g, "<s>$1</s>")
    .replace(/\|\|([^|\n]+)\|\|/g, '<span class="tg-spoiler">$1</span>')
    .replace(/(^|[^*\w])\*([^*\n]+)\*(?!\*)/g, "$1<i>$2</i>")
    .replace(/(^|[^_\w])_([^_\n]+)_(?![\w])/g, "$1<i>$2</i>");
  return t.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => saved[Number(i)] ?? "");
}

const tableCells = (line: string): string[] => line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
const isTableRow = (line: string): boolean => /^\s*\|.+\|\s*$/.test(line);
const isTableSep = (line: string): boolean => /^\s*\|[\s:|-]+\|\s*$/.test(line);

/**
 * Markdown от LLM → только официальные Telegram HTML-entities (parse_mode: "HTML"):
 * b/i/u/s/code/pre/a/blockquote/tg-spoiler. MarkdownV2 для сырого LLM-текста не используем:
 * там экранировать надо почти всю пунктуацию, одна ошибка — и Telegram отклоняет сообщение.
 * Таблицы в обычном сообщении Telegram не умеет (они есть в Rich-блоках), поэтому
 * таблица становится читаемыми строками, а не сырыми `|`.
 */
export function mdToTelegramHtml(md: string): string {
  const lines = md.replace(/\r\n?/g, "\n").split("\n");
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = line.match(/^\s*```([A-Za-z0-9_+-]*)\s*$/);
    if (fence) {
      const body: string[] = [];
      while (++i < lines.length && !/^\s*```\s*$/.test(lines[i])) body.push(lines[i]);
      const lang = fence[1] ? ` class="language-${fence[1]}"` : "";
      out.push(`<pre><code${lang}>${escHtml(body.join("\n"))}</code></pre>`);
      continue;
    }
    if (isTableRow(line)) {
      const rows: string[][] = [];
      while (i < lines.length && isTableRow(lines[i])) {
        if (!isTableSep(lines[i])) rows.push(tableCells(lines[i]));
        i++;
      }
      i--;
      rows.forEach((cells, r) => {
        const clean = cells.filter(Boolean);
        if (!clean.length) return;
        out.push(r === 0
          ? `<b>${clean.map(inlineTelegram).join(" · ")}</b>`
          : `• <b>${inlineTelegram(clean[0])}</b>${clean.length > 1 ? " — " + clean.slice(1).map(inlineTelegram).join(" — ") : ""}`);
      });
      continue;
    }
    if (/^\s*>\s?/.test(line)) {
      const quote: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) quote.push(lines[i++].replace(/^\s*>\s?/, ""));
      i--;
      const body = quote.map(inlineTelegram).join("\n");
      out.push(body.length > 280 || quote.length > 3 ? `<blockquote expandable>${body}</blockquote>` : `<blockquote>${body}</blockquote>`);
      continue;
    }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) continue;
    const heading = line.match(/^#{1,6}\s+(.*)$/);
    if (heading) { out.push(`<b>${inlineTelegram(heading[1].trim())}</b>`); continue; }
    const task = line.match(/^\s*[-*]\s+\[( |x|X)\]\s+(.*)$/);
    if (task) { out.push(`${task[1].toLowerCase() === "x" ? "☑" : "☐"} ${inlineTelegram(task[2])}`); continue; }
    const bullet = line.match(/^\s*[-*+]\s+(.*)$/);
    if (bullet) { out.push(`• ${inlineTelegram(bullet[1])}`); continue; }
    const numbered = line.match(/^\s*(\d+)[.)]\s+(.*)$/);
    if (numbered) { out.push(`${numbered[1]}. ${inlineTelegram(numbered[2])}`); continue; }
    out.push(line.trim() ? inlineTelegram(line.trim()) : "");
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Чистый текст для fallback-отправки: без сырого Markdown, если Telegram отклонил HTML. */
export function mdToPlainText(md: string): string {
  return md
    .replace(/```[A-Za-z0-9_+-]*\n?/g, "")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, "$1 ($2)")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/~~([^~]+)~~/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .split("\n")
    .filter((line) => !isTableSep(line))
    .map((line) => isTableRow(line) ? "• " + tableCells(line).filter(Boolean).join(" — ") : line)
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Режет Markdown по блокам, не разрывая code-fence, таблицы и цитаты посередине. */
export function splitMarkdownForTelegram(md: string, max = 3200): string[] {
  const text = md.trim();
  if (text.length <= max) return text ? [text] : [];
  const lines = text.split("\n");
  const blocks: string[] = [];
  for (let i = 0; i < lines.length;) {
    if (!lines[i].trim()) { i++; continue; }
    const start = i;
    if (/^\s*```/.test(lines[i])) {
      i++;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) i++;
      i = Math.min(lines.length, i + 1);
    } else if (isTableRow(lines[i]) || /^\s*>/.test(lines[i]) || /^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) {
      const kind = isTableRow(lines[i]) ? isTableRow : /^\s*>/.test(lines[i]) ? (l: string) => /^\s*>/.test(l) : (l: string) => /^\s*([-*+]|\d+[.)])\s+/.test(l);
      while (i < lines.length && kind(lines[i])) i++;
    } else {
      while (i < lines.length && lines[i].trim() && !/^#{1,6}\s+/.test(lines[i])) i++;
      if (i === start) i++;
    }
    blocks.push(lines.slice(start, i).join("\n"));
  }
  const chunks: string[] = [];
  let cur = "";
  const pushLong = (block: string): void => {
    let rest = block;
    while (rest.length > max) {
      let cut = rest.lastIndexOf("\n", max);
      if (cut < max * 0.5) cut = rest.lastIndexOf(". ", max);
      if (cut < max * 0.5) cut = rest.lastIndexOf(" ", max);
      if (cut <= 0) cut = max;
      chunks.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut).trim();
    }
    if (rest) chunks.push(rest);
  };
  for (const block of blocks) {
    if (block.length > max) {
      if (cur) { chunks.push(cur); cur = ""; }
      pushLong(block);
    } else if (!cur) cur = block;
    else if (cur.length + 2 + block.length <= max) cur += "\n\n" + block;
    else { chunks.push(cur); cur = block; }
  }
  if (cur) chunks.push(cur);
  return chunks.filter(Boolean);
}

/** Markdown → полный HTML (для отчётов): заголовки, списки, настоящие таблицы. */
export function mdToHtml(md: string): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const inline = (s: string): string => {
    const saved: string[] = [];
    const save = (html: string): string => `\u0000${saved.push(html) - 1}\u0000`;
    let t = s.replace(/`([^`]+)`/g, (_m, code: string) => save(`<code>${esc(code)}</code>`));
    t = t.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_m, label: string, url: string) => save(`<a href="${escHtml(url)}" target="_blank" rel="noreferrer">${esc(label.replace(/\*\*/g, ""))}</a>`));
    t = esc(t)
      .replace(/\[подтвердить([^\]]*)\]/gi, '<span class="confirm">⚠ подтвердить$1</span>')
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/__([^_]+)__/g, "<strong>$1</strong>")
      .replace(/~~([^~]+)~~/g, "<s>$1</s>")
      .replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, "$1<em>$2</em>");
    return t.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => saved[Number(i)] ?? "");
  };

  const lines = md.split("\n");
  const out: string[] = [];
  let inList = false;
  let tableBuf: string[][] = [];

  const flushList = () => { if (inList) { out.push("</ul>"); inList = false; } };
  const flushTable = () => {
    if (tableBuf.length === 0) return;
    const [head, ...rows] = tableBuf;
    out.push("<table><thead><tr>" + head.map((c) => `<th>${inline(c)}</th>`).join("") + "</tr></thead><tbody>");
    for (const r of rows) out.push("<tr>" + r.map((c) => `<td>${inline(c)}</td>`).join("") + "</tr>");
    out.push("</tbody></table>");
    tableBuf = [];
  };

  for (const raw of lines) {
    const line = raw.trimEnd();
    const rowMatch = line.match(/^\s*\|(.+)\|\s*$/);
    if (rowMatch && !/^\s*\|[\s:|-]+\|\s*$/.test(line)) {
      flushList();
      tableBuf.push(rowMatch[1].split("|").map((c) => c.trim()));
      continue;
    }
    if (/^\s*\|[\s:|-]+\|\s*$/.test(line)) continue;
    flushTable();

    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { flushList(); out.push("<hr>"); continue; }
    const quote = line.match(/^\s*>\s?(.*)$/);
    if (quote) { flushList(); out.push(`<blockquote>${inline(quote[1])}</blockquote>`); continue; }
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) {
      flushList();
      const lvl = Math.min(h[1].length, 4);
      out.push(`<h${lvl}>${inline(h[2])}</h${lvl}>`);
      continue;
    }
    const numbered = line.match(/^\s*(\d+)[.)]\s+(.*)$/);
    const li = numbered ?? line.match(/^\s*[-*+]\s+(.*)$/);
    if (li) {
      if (!inList) { out.push("<ul>"); inList = true; }
      const body = numbered ? `${numbered[1]}. ${numbered[2]}` : li[1];
      const task = body.match(/^\[( |x|X)\]\s+(.*)$/);
      out.push(task ? `<li class="task">${task[1].toLowerCase() === "x" ? "☑" : "☐"} ${inline(task[2])}</li>` : `<li>${inline(body)}</li>`);
      continue;
    }
    flushList();
    if (line.trim()) out.push(`<p>${inline(line)}</p>`);
  }
  flushList();
  flushTable();
  return out.join("\n");
}

/** Простейный SVG-график: горизонтальные бары по категориям. */
export function svgBars(stats: { label: string; value: number }[]): string {
  const max = Math.max(1, ...stats.map((s) => s.value));
  const rowH = 34;
  const h = stats.length * rowH + 10;
  const rows = stats
    .map((s, i) => {
      const w = Math.round((s.value / max) * 220);
      const y = i * rowH + 20;
      return `<text x="0" y="${y + 4}" fill="#94a3b8" font-size="13">${s.label.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</text>
<rect x="150" y="${y - 11}" width="${w}" height="18" rx="9" fill="url(#g)"/>
<text x="${150 + w + 8}" y="${y + 4}" fill="#e2e8f0" font-size="13">${s.value}</text>`;
    })
    .join("\n");
  return `<svg width="100%" viewBox="0 0 460 ${h}" xmlns="http://www.w3.org/2000/svg">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="0">
<stop offset="0" stop-color="#22d3ee"/><stop offset="1" stop-color="#8b5cf6"/>
</linearGradient></defs>${rows}</svg>`;
}

export interface ReportSection {
  label: string;
  markdown: string;
}

/** Однофайльный HTML-отчёт: бренд, план-чипы, секции, графики. Без внешних ресурсов. */
export function buildReport(opts: {
  title: string;
  subtitle?: string;
  plan?: string[];
  sections: ReportSection[];
  stats?: { label: string; value: number }[];
  footer?: string;
}): string {
  const chips = (opts.plan ?? []).map((p) => `<span class="chip">${escHtml(p)}</span>`).join("<span class='arr'>→</span>");
  const allMarkdown = opts.sections.map((s) => s.markdown).join("\n");
  const confirmCount = (allMarkdown.match(/\[подтвердить/gi) ?? []).length;
  const statsTotal = (opts.stats ?? []).reduce((sum, s) => sum + s.value, 0);
  const kpis = [
    { label: "Разделов", value: String(opts.sections.length), hint: "можно свернуть и искать по тексту" },
    { label: "Шагов плана", value: String(opts.plan?.length ?? 0), hint: opts.plan?.length ? opts.plan.join(" → ") : "один исполнитель" },
    { label: "К подтверждению", value: String(confirmCount), hint: confirmCount ? "цифры и факты без источника" : "все ключевые факты с опорой" },
    { label: opts.stats?.length ? "Всего в распределении" : "Объём", value: opts.stats?.length ? String(statsTotal) : `${Math.max(1, Math.round(allMarkdown.length / 1000))} тыс. симв.`, hint: opts.stats?.length ? opts.stats.map((s) => `${s.label}: ${s.value}`).join(" · ") : "полная версия — ниже" },
  ];
  const kpiHtml = `<div class="kpis">${kpis.map((k) => `<div class="kpi"><span>${escHtml(k.label)}</span><strong>${escHtml(k.value)}</strong><small>${escHtml(k.hint)}</small></div>`).join("")}</div>`;
  const sidebarHtml = `<aside class="sidebar"><div class="brand">Neuro_M_A</div><nav class="toc"><span class="toc-title">Содержание</span>${opts.stats?.length ? '<a href="#stats">Распределение</a>' : ""}${opts.sections.map((s, i) => `<a href="#sec-${i}">${escHtml(s.label)}</a>`).join("")}</nav><p class="side-note">Проверь пункты «⚠ подтвердить» перед отправкой клиенту.</p></aside>`;
  const toolbarHtml = `<div class="toolbar"><input id="q" type="search" placeholder="Поиск по отчёту…"><button id="themeBtn" type="button">Светлая тема</button><button id="toggleBtn" type="button">Свернуть всё</button><button id="copyBtn" type="button">Копировать текст</button><button type="button" onclick="window.print()">Печать / PDF</button><span id="checkProgress" class="progress"></span></div>`;
  const sectionsHtml = opts.sections
    .map((s, i) => `<details class="card" id="sec-${i}"${i === 0 ? " open" : ""}><summary><h2>${escHtml(s.label)}</h2><span class="chev">▾</span></summary><div class="body">${mdToHtml(s.markdown)}</div></details>`)
    .join("\n");
  const statsHtml = opts.stats?.length
    ? `<section id="stats"><h2>Распределение</h2>${svgBars(opts.stats)}</section>`
    : "";
  return `<!doctype html>
<html lang="ru"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escHtml(opts.title)}</title>
<style>
:root{color-scheme:dark}
*{box-sizing:border-box}
body{margin:0;padding:24px;font:15px/1.55 -apple-system,'Segoe UI',Roboto,sans-serif;
 background:#0f172a;color:#e2e8f0;max-width:1180px;margin:0 auto}
header{background:linear-gradient(135deg,#16213a 0%,#1e1b4b 100%);border:1px solid #334155;border-radius:18px;padding:28px 24px;margin-bottom:20px;box-shadow:0 12px 32px rgba(0,0,0,.35)}
h1{margin:0 0 6px;font-size:26px;background:linear-gradient(90deg,#22d3ee,#8b5cf6);
 -webkit-background-clip:text;background-clip:text;color:transparent}
.sub{color:#94a3b8}
.flow{margin:14px 0 4px;display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.chip{background:#1e293b;border:1px solid #334155;padding:4px 12px;border-radius:999px;font-size:13px}
.arr{color:#64748b}
section{background:#16213a;border:1px solid #26334d;border-radius:16px;padding:22px 24px;margin:18px 0;box-shadow:0 8px 24px rgba(0,0,0,.25)}
section h2{border-left:4px solid #22d3ee;padding-left:10px}
.toolbar{position:sticky;top:12px;z-index:10;display:flex;flex-wrap:wrap;gap:8px;align-items:center;background:#16213a;border:1px solid #334155;border-radius:14px;padding:10px 12px;margin:16px 0}
.toolbar input{flex:1;min-width:180px;background:#0f172a;color:#e2e8f0;border:1px solid #334155;border-radius:10px;padding:9px 12px;font:inherit}
.toolbar button{background:#1e293b;color:#e2e8f0;border:1px solid #334155;border-radius:999px;padding:8px 14px;font:inherit;cursor:pointer}
.toolbar button:hover{border-color:#22d3ee}
.toc{display:flex;flex-wrap:wrap;gap:6px;margin:12px 0 4px}
.toc-title{color:#94a3b8;font-size:13px;align-self:center;margin-right:4px}
.toc a{color:#7dd3fc;text-decoration:none;background:#1e293b;border:1px solid #334155;border-radius:999px;padding:5px 11px;font-size:13px}
details.card{background:#16213a;border:1px solid #26334d;border-radius:16px;padding:0 24px 8px;margin:18px 0;box-shadow:0 8px 24px rgba(0,0,0,.25)}
details.card summary{list-style:none;cursor:pointer;display:flex;justify-content:space-between;align-items:center;padding:18px 0 6px}
details.card summary::-webkit-details-marker{display:none}
details.card summary h2{margin:0;border-left:4px solid #22d3ee;padding-left:10px}
details.card .chev{color:#64748b;font-size:18px}
details.card .body{padding-bottom:14px}
mark{background:#f59e0b;color:#111827;border-radius:4px;padding:0 2px}
.check-item{display:flex;gap:8px;align-items:flex-start}
.check-item input{margin-top:4px;accent-color:#22d3ee;width:16px;height:16px}
.check-item.done{opacity:.6;text-decoration:line-through}
html[data-theme="light"] body{background:#f8fafc;color:#0f172a}
html[data-theme="light"] header,html[data-theme="light"] .toolbar,html[data-theme="light"] details.card,html[data-theme="light"] section,html[data-theme="light"] .sidebar,html[data-theme="light"] .kpi{background:#fff;border-color:#e2e8f0;box-shadow:0 6px 18px rgba(15,23,42,.08)}html[data-theme="light"] blockquote{background:#f1f5f9}html[data-theme="light"] .kpi span,html[data-theme="light"] .kpi small,html[data-theme="light"] .side-note{color:#64748b}
html[data-theme="light"] h1{-webkit-text-fill-color:#0f172a;color:#0f172a}
html[data-theme="light"] h2,html[data-theme="light"] h3,html[data-theme="light"] th{color:#0f172a}
html[data-theme="light"] .toolbar input{background:#fff;color:#0f172a}
html[data-theme="light"] .toolbar button,html[data-theme="light"] .toc a{background:#f1f5f9;color:#0f172a}
h2{margin:0 0 10px;font-size:18px;color:#7dd3fc}
h3{margin:14px 0 6px;font-size:15px;color:#c4b5fd}
p{margin:8px 0}
ul{margin:8px 0;padding-left:22px}
li{margin:4px 0}
table{border-collapse:collapse;width:100%;margin:10px 0;font-size:14px}
th,td{border:1px solid #334155;padding:8px 10px;text-align:left;vertical-align:top}
th{background:#1e293b;color:#7dd3fc}
tr:nth-child(even) td{background:#182338}
code{background:#1e293b;padding:2px 6px;border-radius:6px;font-size:13px;color:#a5f3fc}
.confirm{background:#78350f;color:#fde68a;border:1px solid #f59e0b;padding:1px 7px;border-radius:999px;font-size:12.5px;font-weight:600;white-space:nowrap}
.layout{display:grid;grid-template-columns:240px minmax(0,1fr);gap:18px;align-items:start}.sidebar{position:sticky;top:12px;background:#16213a;border:1px solid #26334d;border-radius:16px;padding:18px}.brand{font-weight:800;letter-spacing:.02em;margin-bottom:14px}.sidebar .toc{flex-direction:column;align-items:stretch}.sidebar .toc a{display:block}.side-note{color:#94a3b8;font-size:13px}.kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin:16px 0}.kpi{background:#16213a;border:1px solid #26334d;border-radius:16px;padding:16px;min-width:0}.kpi span{display:block;color:#94a3b8;font-size:12px;text-transform:uppercase;letter-spacing:.06em}.kpi strong{display:block;font-size:28px;line-height:1.15;margin:6px 0}.kpi small{color:#94a3b8;display:block;overflow-wrap:anywhere}blockquote{margin:12px 0;padding:10px 14px;border-left:4px solid #8b5cf6;background:#1e293b;border-radius:0 12px 12px 0}hr{border:0;border-top:1px solid #334155;margin:18px 0}a{color:#7dd3fc}li.task{list-style:none;margin-left:-20px}
footer{margin:26px 0 10px;color:#64748b;font-size:12px;text-align:center}
@media(max-width:900px){.layout{display:block}.sidebar{position:static;margin-bottom:14px}.sidebar .toc{flex-direction:row}.kpis{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:640px){body{padding:12px}section{padding:16px}table{display:block;overflow-x:auto}.kpis{grid-template-columns:1fr 1fr}}
@media print{:root{color-scheme:light}body{background:#fff;color:#111827;max-width:none}.sidebar,.toolbar{display:none}.layout{display:block}header,section,.kpi{background:#fff;box-shadow:none;border-color:#d1d5db}h1{-webkit-text-fill-color:#111827;color:#111827}h2,h3,th{color:#111827}.confirm{background:#fef3c7;color:#92400e}}
</style></head><body>
<div class="layout">${sidebarHtml}<main>
<header><h1>${escHtml(opts.title)}</h1>
${opts.subtitle ? `<div class="sub">${escHtml(opts.subtitle)}</div>` : ""}
${chips ? `<div class="flow">${chips}</div>` : ""}</header>
${kpiHtml}
${toolbarHtml}
${statsHtml}
${sectionsHtml}
</main></div>
<script>
const q=document.getElementById('q');
q&&q.addEventListener('input',()=>{const v=q.value.toLowerCase();document.querySelectorAll('details.card,section').forEach(el=>{el.style.display=!v||el.textContent.toLowerCase().includes(v)?'':'none';if(v)el.open=true;});});
const themeBtn=document.getElementById('themeBtn');
const saved=localStorage.getItem('report-theme');if(saved)document.documentElement.setAttribute('data-theme',saved);
const syncTheme=()=>{themeBtn.textContent=document.documentElement.getAttribute('data-theme')==='light'?'Тёмная тема':'Светлая тема';};syncTheme();
themeBtn&&themeBtn.addEventListener('click',()=>{const next=document.documentElement.getAttribute('data-theme')==='light'?'dark':'light';document.documentElement.setAttribute('data-theme',next);localStorage.setItem('report-theme',next);syncTheme();});
const toggleBtn=document.getElementById('toggleBtn');
toggleBtn&&toggleBtn.addEventListener('click',()=>{const cards=[...document.querySelectorAll('details.card')];const anyOpen=cards.some(c=>c.open);cards.forEach(c=>c.open=!anyOpen);toggleBtn.textContent=anyOpen?'Развернуть всё':'Свернуть всё';});
document.getElementById('copyBtn')&&document.getElementById('copyBtn').addEventListener('click',async e=>{try{await navigator.clipboard.writeText(document.body.innerText);e.target.textContent='Скопировано ✓';setTimeout(()=>e.target.textContent='Копировать текст',2000);}catch(_){}});
const key='report-check-'+document.title;
const savedChecks=JSON.parse(localStorage.getItem(key)||'{}');
const prog=document.getElementById('checkProgress');
const updateProg=()=>{const boxes=[...document.querySelectorAll('.check-item input')];if(!boxes.length){prog.textContent='';return;}const done=boxes.filter(b=>b.checked).length;prog.textContent='Чек-лист: '+done+'/'+boxes.length;};
document.querySelectorAll('details.card,section').forEach(card=>{card.querySelectorAll('h2,h3,h4').forEach(h=>{if(!/чек|проверить|фактчек/i.test(h.textContent))return;let el=h.nextElementSibling;let idx=0;while(el&&!/^H[234]$/.test(el.tagName)){if(el.tagName==='UL'){el.querySelectorAll('li').forEach(li=>{li.classList.add('check-item');const cb=document.createElement('input');cb.type='checkbox';const id=h.textContent+'-'+(idx++);cb.checked=!!savedChecks[id];if(cb.checked)li.classList.add('done');cb.addEventListener('change',()=>{savedChecks[id]=cb.checked;localStorage.setItem(key,JSON.stringify(savedChecks));li.classList.toggle('done',cb.checked);updateProg();});li.prepend(cb);});}el=el.nextElementSibling;}});});
updateProg();
</script>
<footer>${(opts.footer ?? `Neuro_M_A · v${APP_VERSION} (${BUILD_COMMIT}) · сгенерировано автоматически · проверьте перед отправкой клиенту`).replace(/</g, "&lt;")}</footer>
</body></html>`;
}

//** Вытащить из markdown-таблицы колонку интентов и свести к каноничным корзинам. */
export function intentStatsFromTable(md: string): { label: string; value: number }[] {
  const rows = md.split("\n").flatMap((l) => {
    const inner = l.match(/^\s*\|(.+)\|\s*$/)?.[1];
    if (!inner || /^[\s:|-]+$/.test(inner)) return [];
    return [inner.split("|").map((c) => c.trim())];
  });
  const norm = (s: string): string => {
    const t = s.toLowerCase();
    if (/информаци|стать|гайд|как |что |почему|faq|совет|обзор/.test(t)) return "Информационный";
    if (/навигаци|бренд|адрес|официал|сайт|отзыв|компани/.test(t)) return "Навигационный";
    if (/транзакц|коммерческ|купить|заказ|цена|стоим|услуг|запис|подбор|сценар|страниц/.test(t)) return "Коммерческий";
    return "Прочие";
  };
  const counts = new Map<string, number>();
  for (const cells of rows) {
    if (cells.length < 3) continue;
    const label = norm(cells[2]);
    if (/интент/i.test(cells[2])) continue;
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return [...counts.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
}
