// Форматирование вывода: Markdown от LLM → безопасный HTML для Telegram
import { renderKeywordMapHtml, KEYWORD_MAP_CSS } from "./keyword-map.ts";
import { balanceTableRows } from "./cleanup.ts";
// и полноценный HTML-отчёт (карточки, таблицы, SVG-графики) одним файлом.
import { APP_VERSION, BUILD_COMMIT } from "./version.ts";
import { renderContentPlanHtml, renderContentPlanTelegram, replaceContentPlanTableWithSummary } from "./content-plan.ts";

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
      const contentPlan = renderContentPlanTelegram(rows);
      if (contentPlan) {
        out.push(...contentPlan.split("\n").map((l) => (l.trim() ? inlineTelegram(l) : "")));
        continue;
      }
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
  return replaceContentPlanTableWithSummary(md)
    .replace(/```[A-Za-z0-9_+-]*\n?/g, "")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, "$1 ($2)")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/~~([^~]+)~~/g, "$1")
    .replace(/(^|[^\w])_([^_\n]+)_(?![\w])/g, "$1$2")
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
export function mdToHtml(md: string, posts?: Map<number, string>): string {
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

  const lines = balanceTableRows(md).split("\n");
  const out: string[] = [];
  let inList = false;
  let tableBuf: string[][] = [];

  const flushList = () => { if (inList) { out.push("</ul>"); inList = false; } };
  const flushTable = () => {
    if (tableBuf.length === 0) return;
    const contentPlan = renderContentPlanHtml(tableBuf, posts);
    if (contentPlan) { out.push(contentPlan); tableBuf = []; return; }
    const keywordMap = renderKeywordMapHtml(tableBuf);
    if (keywordMap) { out.push(keywordMap); tableBuf = []; return; }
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
  /** Готовые посты по номерам публикаций: карточки календаря получают текст для копипаста. */
  posts?: Map<number, string>;
}

const SELF_INTRO = /^(?:Я\s*[—–-]\s*)?(?:DeepSeek|GPT(?:-\d[\w.]*)?|Claude|Gemini|Kimi|GLM|Qwen|Llama|Grok|MiniMax)(?:[\s\w.()\-·]{0,60})?[.:\n]\s*/i;
const AI_INTRO = /^(?:Как\s+(?:ИИ|AI)|Я\s*[—–-]\s*(?:ИИ|AI))[^.:\n]{0,80}[.:\n]\s*/i;

/**
 * Модели иногда начинают ответ самопрезентацией («Я — DeepSeek V4.1 Flash…»).
 * В отчётах и резюме это мусор: убираем только первую фразу, остальной текст не трогаем.
 */
export function stripSelfIntro(text: string): string {
  const t = text.trimStart();
  const m = SELF_INTRO.exec(t) ?? AI_INTRO.exec(t);
  if (!m) return text;
  const rest = t.slice(m[0].length).trimStart();
  return rest.split(/\s+/).filter(Boolean).length >= 3 ? rest : text;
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
  const tocHtml = opts.sections.length > 1 || opts.stats?.length
    ? `<nav class="toc">${opts.stats?.length ? '<a href="#stats">Распределение</a>' : ""}${opts.sections.map((s, i) => `<a href="#sec-${i}">${escHtml(s.label)}</a>`).join("")}</nav>`
    : "";
  const sectionsHtml = opts.sections
    .map((s, i) => `<section class="card" id="sec-${i}"><h2>${escHtml(s.label)}</h2><div class="body">${mdToHtml(s.markdown, s.posts)}</div></section>`)
    .join("\n");
  const statsHtml = opts.stats?.length
    ? `<section class="card" id="stats"><h2>Распределение</h2>${svgBars(opts.stats)}</section>`
    : "";
  return `<!doctype html>
<html lang="ru"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escHtml(opts.title)}</title>
<style>
:root{color-scheme:light;--paper:#f4f1ea;--card:#fffdf8;--ink:#201d1a;--muted:#6f675e;--line:#ddd5c7;--accent:#b45309}
*{box-sizing:border-box}
body{margin:0 auto;padding:36px 20px 56px;max-width:1120px;background:var(--paper);color:var(--ink);font:16px/1.6 -apple-system,'Segoe UI',Roboto,sans-serif}
header{border-top:6px solid var(--ink);padding:26px 0 20px}
.eyebrow{font-size:12px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:var(--muted)}
h1{margin:8px 0;font-size:34px;line-height:1.12;letter-spacing:-.02em}.sub{color:var(--muted);max-width:760px}
.flow{margin:16px 0 0;display:flex;flex-wrap:wrap;gap:6px}.chip{border:1px solid var(--line);background:var(--card);padding:4px 12px;border-radius:999px;font-size:13px}.arr{color:var(--muted)}
.toc{display:flex;flex-wrap:wrap;gap:8px;border-top:1px solid var(--line);border-bottom:1px solid var(--line);padding:12px 0;margin-bottom:18px}.toc a{color:var(--ink);text-decoration:none;font-size:14px;border:1px solid var(--line);background:var(--card);border-radius:999px;padding:5px 12px}
section.card{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:26px;margin:18px 0;box-shadow:0 10px 28px rgba(60,45,25,.06)}
h2{margin:0 0 16px;font-size:23px;line-height:1.25}h3{margin:22px 0 10px;font-size:18px}h4{margin:14px 0 6px;font-size:16px}p{margin:9px 0}ul{margin:9px 0;padding-left:22px}li{margin:5px 0}a{color:#9a3412}code{background:#f0eadf;padding:2px 6px;border-radius:6px;font-size:13px}pre{overflow-x:auto;background:#201d1a;color:#f5efe4;border-radius:12px;padding:16px}pre code{background:none;color:inherit}blockquote{margin:14px 0;padding:12px 16px;border-left:4px solid var(--accent);background:#faf3e3}hr{border:0;border-top:1px solid var(--line);margin:22px 0}
table{border-collapse:collapse;width:100%;margin:14px 0;font-size:14px}th,td{border:1px solid var(--line);padding:9px 11px;text-align:left;vertical-align:top}th{background:#f0eadf}tr:nth-child(even) td{background:#fbf8f1}.confirm{background:#fef3c7;color:#92400e;border:1px solid #f59e0b;padding:1px 8px;border-radius:999px;font-size:12.5px;font-weight:650;white-space:nowrap}
${KEYWORD_MAP_CSS}.content-calendar{display:grid;gap:28px;margin:18px 0}.content-week>h3{display:flex;align-items:baseline;gap:10px;margin:0 0 14px;font-size:20px}.content-week>h3 span{color:var(--muted);font-size:13px;font-weight:500}.post-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}.post-card{display:flex;flex-direction:column;border:1px solid var(--line);border-radius:16px;padding:18px;background:#fff}.post-top{display:flex;justify-content:space-between;align-items:center;gap:12px}.post-day{font-weight:800;font-size:18px}.platform-badge{font-size:12px;font-weight:700;border-radius:999px;padding:4px 10px;background:#f0eadf;color:#57534e}.post-card[data-platform="telegram"] .platform-badge{background:#e0f2fe;color:#0369a1}.post-card[data-platform="vk"] .platform-badge{background:#dbeafe;color:#1d4ed8}.post-rubric{margin:14px 0 4px;color:var(--muted);font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase}.post-topic{margin:0;font-size:18px;line-height:1.35}.post-warning{margin:12px 0 0;background:#fffbeb;border:1px solid #fcd34d;color:#92400e;border-radius:10px;padding:9px 11px;font-size:13.5px}.post-meta{display:flex;flex-wrap:wrap;gap:8px 16px;border-top:1px solid var(--line);margin-top:auto;padding-top:14px;color:var(--muted);font-size:13.5px}.post-cta{color:var(--ink);font-weight:600}
.check-item{display:flex;gap:9px;align-items:flex-start;list-style:none;margin-left:-22px}.check-item input{margin-top:5px;width:16px;height:16px;accent-color:var(--accent)}.check-item.done{opacity:.55;text-decoration:line-through}footer{margin:30px 0 0;color:var(--muted);font-size:12.5px;text-align:center}
.post-body{border:1px dashed var(--line);border-radius:12px;padding:12px 14px;margin:12px 0;background:#fffdf8;font-size:15px;line-height:1.55}.post-body p{margin:0 0 10px}.post-body p:last-child{margin-bottom:0}.copy-btn{align-self:flex-start;border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:999px;padding:6px 14px;font-size:13px;font-weight:600;cursor:pointer}.copy-btn:hover{border-color:var(--accent);color:var(--accent)}.copy-btn.copied{border-color:var(--success,#15803d);color:var(--success,#15803d)}.post-missing{margin:12px 0;padding:10px 12px;border-radius:10px;background:#fef3c7;color:#92400e;font-size:13.5px}
@media(max-width:760px){body{padding:22px 14px 42px}h1{font-size:28px}section.card{padding:20px 16px}.post-grid{grid-template-columns:1fr}table{display:block;overflow-x:auto}}@media print{body{background:#fff;max-width:none;padding:0}.toc{display:none}section.card,.post-card{box-shadow:none;break-inside:avoid}header{border-top-color:#000}}
</style></head><body>
<header class="report-head"><div class="eyebrow">Neuro_M_A · отчёт команды</div><h1>${escHtml(opts.title)}</h1>
${opts.subtitle ? `<div class="sub">${escHtml(opts.subtitle)}</div>` : ""}
${chips ? `<div class="flow">${chips}</div>` : ""}</header>
${tocHtml}
${statsHtml}
${sectionsHtml}
<script>
const key='report-check-'+document.title;
const savedChecks=JSON.parse(localStorage.getItem(key)||'{}');
document.querySelectorAll('section.card').forEach(card=>{card.querySelectorAll('h2,h3,h4').forEach(h=>{if(!/чек|подтвердить|проверить/i.test(h.textContent))return;let el=h.nextElementSibling;let idx=0;while(el&&!/^H[234]$/.test(el.tagName)){if(el.tagName==='UL'){el.querySelectorAll('li').forEach(li=>{li.classList.add('check-item');const cb=document.createElement('input');cb.type='checkbox';const id=h.textContent+'-'+(idx++);cb.checked=!!savedChecks[id];if(cb.checked)li.classList.add('done');cb.addEventListener('change',()=>{savedChecks[id]=cb.checked;localStorage.setItem(key,JSON.stringify(savedChecks));li.classList.toggle('done',cb.checked);});li.prepend(cb);});}el=el.nextElementSibling;}});});
document.querySelectorAll('.copy-btn').forEach(btn=>{btn.addEventListener('click',async()=>{const el=document.getElementById(btn.dataset.copy);if(!el)return;const text=el.value;try{await navigator.clipboard.writeText(text);}catch{const ta=document.createElement('textarea');ta.value=text;ta.style.position='fixed';ta.style.opacity='0';ta.style.top='0';document.body.appendChild(ta);ta.focus();ta.select();document.execCommand('copy');ta.remove();}const old=btn.textContent;btn.textContent='Скопировано';btn.classList.add('copied');setTimeout(()=>{btn.textContent=old;btn.classList.remove('copied');},1600);});});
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
