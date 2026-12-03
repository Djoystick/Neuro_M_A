// Форматирование вывода: Markdown от LLM → безопасный HTML для Telegram
// и полноценный HTML-отчёт (карточки, таблицы, SVG-графики) одним файлом.
import { APP_VERSION, BUILD_COMMIT } from "./version.ts";

/** Markdown → Telegram HTML (parse_mode: "HTML"). Экранирует всё, затем превращает синтаксис. */
export function mdToTelegramHtml(md: string): string {
  let t = md.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  t = t.replace(/^#{1,6}\s+(.*)$/gm, "<b>$1</b>");
  t = t.replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>");
  t = t.replace(/(^|[^*\n])\*([^*\n]+)\*(?!\*)/g, "$1<i>$2</i>");
  t = t.replace(/`([^`\n]+)`/g, "<code>$1</code>");
  // Markdown-таблицы → читаемые строки (Telegram таблицы не умеет)
  t = t
    .split("\n")
    .map((line) => {
      if (/^\s*\|[\s:|-]+\|\s*$/.test(line)) return "";
      const m = line.match(/^\s*\|(.+)\|\s*$/);
      if (m) {
        const cells = m[1].split("|").map((c) => c.trim()).filter(Boolean);
        return "• " + cells.join(" — ");
      }
      return line;
    })
    .join("\n");
  t = t.replace(/\n{3,}/g, "\n\n");
  return t.trim();
}

/** Markdown → полный HTML (для отчётов): заголовки, списки, настоящие таблицы. */
export function mdToHtml(md: string): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const inline = (s: string) =>
    esc(s)
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, "$1<em>$2</em>")
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\[подтвердить[^\]]*\]/gi, '<span class="confirm">$&</span>');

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

    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) {
      flushList();
      const lvl = Math.min(h[1].length, 4);
      out.push(`<h${lvl}>${inline(h[2])}</h${lvl}>`);
      continue;
    }
    const li = line.match(/^\s*[-*]\s+(.*)$/) || line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (li) {
      if (!inList) { out.push("<ul>"); inList = true; }
      out.push(`<li>${inline(li[1])}</li>`);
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
  const chips = (opts.plan ?? []).map((p) => `<span class="chip">${p.replace(/</g, "&lt;")}</span>`).join("<span class='arr'>→</span>");
  const tocHtml = opts.sections.length > 1 ? `<nav class="toc"><span class="toc-title">Содержание</span>${opts.sections.map((s, i) => `<a href="#sec-${i}">${s.label.replace(/</g, "&lt;")}</a>`).join("")}</nav>` : "";
  const toolbarHtml = `<div class="toolbar"><input id="q" type="search" placeholder="Поиск по отчёту…"><button id="themeBtn" type="button">Светлая тема</button><button id="toggleBtn" type="button">Свернуть всё</button><button id="copyBtn" type="button">Копировать текст</button><button type="button" onclick="window.print()">Печать / PDF</button><span id="checkProgress" class="progress"></span></div>`;
  const sectionsHtml = opts.sections
    .map((s, i) => `<details class="card" id="sec-${i}" open><summary><h2>${s.label.replace(/</g, "&lt;")}</h2><span class="chev">▾</span></summary><div class="body">${mdToHtml(s.markdown)}</div></details>`)
    .join("\n");
  const statsHtml = opts.stats?.length
    ? `<section><h2>Распределение</h2>${svgBars(opts.stats)}</section>`
    : "";
  return `<!doctype html>
<html lang="ru"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${opts.title.replace(/</g, "&lt;")}</title>
<style>
:root{color-scheme:dark}
*{box-sizing:border-box}
body{margin:0;padding:24px;font:15px/1.55 -apple-system,'Segoe UI',Roboto,sans-serif;
 background:#0f172a;color:#e2e8f0;max-width:860px;margin:0 auto}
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
html[data-theme="light"] header,html[data-theme="light"] .toolbar,html[data-theme="light"] details.card,html[data-theme="light"] section{background:#fff;border-color:#e2e8f0;box-shadow:0 6px 18px rgba(15,23,42,.08)}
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
footer{margin:26px 0 10px;color:#64748b;font-size:12px;text-align:center}
@media(max-width:640px){body{padding:12px}section{padding:16px}table{display:block;overflow-x:auto}}
@media print{:root{color-scheme:light}body{background:#fff;color:#111827;max-width:none}header,section{background:#fff;box-shadow:none;border-color:#d1d5db}h1{-webkit-text-fill-color:#111827;color:#111827}h2,h3,th{color:#111827}.confirm{background:#fef3c7;color:#92400e}}
</style></head><body>
<header><h1>${opts.title.replace(/</g, "&lt;")}</h1>
${opts.subtitle ? `<div class="sub">${opts.subtitle.replace(/</g, "&lt;")}</div>` : ""}
${chips ? `<div class="flow">${chips}</div>` : ""}</header>
${toolbarHtml}
${tocHtml}
${statsHtml}
${sectionsHtml}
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
<footer>${(opts.footer ?? `ИИ-штат агентства · v${APP_VERSION} (${BUILD_COMMIT}) · сгенерировано автоматически · проверьте перед отправкой клиенту`).replace(/</g, "&lt;")}</footer>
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
