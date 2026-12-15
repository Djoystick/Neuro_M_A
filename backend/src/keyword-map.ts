// Кластеры ключей в HTML: карточки вместо широкой таблицы.
// Таблица «Кластер | Ключи | Интент | Каннибализация | Страница» на телефоне не читается,
// поэтому группы рисуются карточками: интент, ключи чипами, риск каннибализации отдельно.

interface ClusterRow {
  cluster: string;
  keys: string[];
  intent: string;
  risk: string;
  page: string;
}

const norm = (s: string): string => s.toLowerCase().replace(/\*\*/g, "").trim();
const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ESC[c] ?? c);

function inline(s: string): string {
  const saved: string[] = [];
  const save = (html: string): string => `\u0000${saved.push(html) - 1}\u0000`;
  let t = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_m, label: string, url: string) => save(`<a href="${esc(url)}" target="_blank" rel="noreferrer">${esc(label)}</a>`));
  t = esc(t)
    .replace(/\[подтвердить([^\]]*)\]/gi, '<span class="confirm">⚠ подтвердить$1</span>')
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/__([^_]+)__/g, "<strong>$1</strong>");
  return t.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => saved[Number(i)] ?? "");
}

/** Разбирает markdown-таблицу кластеров; null, если это не она. */
export function parseClusterTable(rows: string[][]): ClusterRow[] | null {
  if (!rows.length) return null;
  const head = rows[0].map(norm);
  const find = (...names: string[]): number => head.findIndex((h) => names.some((n) => h.includes(n)));
  const iCluster = find("кластер", "группа");
  const iKeys = find("ключ", "keys");
  const iIntent = find("интент", "intent");
  const iRisk = find("канниб", "риск");
  const iPage = find("страниц", "page", "url");
  if (iCluster < 0 || iKeys < 0) return null;
  const cut = (cell: string): string[] => cell.split(/[;•·]|\n/).map((s) => s.trim()).filter(Boolean);
  const out: ClusterRow[] = [];
  for (const r of rows.slice(1)) {
    if (!r.length || !r[iCluster]) continue;
    out.push({
      cluster: r[iCluster],
      keys: cut(r[iKeys] ?? ""),
      intent: iIntent >= 0 ? (r[iIntent] ?? "") : "",
      risk: iRisk >= 0 ? (r[iRisk] ?? "") : "",
      page: iPage >= 0 ? (r[iPage] ?? "") : "",
    });
  }
  return out.length ? out : null;
}

export function renderKeywordMapHtml(rows: string[][]): string | null {
  const clusters = parseClusterTable(rows);
  if (!clusters) return null;
  const totalKeys = clusters.reduce((n, c) => n + c.keys.length, 0);
  const risky = clusters.filter((c) => /высок|есть|да|риск/i.test(c.risk) && !/нет|низк|0/i.test(c.risk));
  const header = `<div class="kw-summary"><span>${clusters.length} кластеров</span><span>${totalKeys} ключей</span>` +
    (risky.length ? `<span class="kw-risk">${risky.length} с риском каннибализации</span>` : `<span class="kw-ok">каннибализации нет</span>`) +
    `</div>`;
  const cards = clusters.map((c) => {
    const risk = /высок|есть|да/i.test(c.risk) && !/нет|низк/i.test(c.risk);
    return `<article class="kw-card${risk ? " kw-card-risk" : ""}">
  <div class="kw-top"><h3>${inline(c.cluster)}</h3>${c.intent ? `<span class="kw-intent">${inline(c.intent)}</span>` : ""}</div>
  ${c.keys.length ? `<div class="kw-keys">${c.keys.map((k) => `<span class="kw-key">${inline(k)}</span>`).join("")}</div>` : ""}
  ${c.risk ? `<p class="kw-note${risk ? " kw-note-risk" : ""}">Каннибализация: ${inline(c.risk)}</p>` : ""}
  ${c.page ? `<p class="kw-page">Страница: ${inline(c.page)}</p>` : ""}
</article>`;
  });
  return `${header}<div class="kw-grid">${cards.join("")}</div>`;
}

export const KEYWORD_MAP_CSS =
  ".kw-summary{display:flex;flex-wrap:wrap;gap:8px;margin:14px 0 18px;font-size:13px;font-weight:650}" +
  ".kw-summary span{background:#f0eadf;border-radius:999px;padding:4px 12px;color:#57534e}" +
  ".kw-summary .kw-risk{background:#fef3c7;color:#92400e}" +
  ".kw-summary .kw-ok{background:#dcfce7;color:#166534}" +
  ".kw-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;margin:16px 0}" +
  ".kw-card{border:1px solid var(--line);border-radius:16px;padding:16px;background:#fff}" +
  ".kw-card-risk{border-color:#f59e0b;box-shadow:0 0 0 1px #fde68a inset}" +
  ".kw-top{display:flex;justify-content:space-between;align-items:flex-start;gap:10px;margin-bottom:10px}" +
  ".kw-top h3{margin:0;font-size:16px}" +
  ".kw-intent{font-size:12px;font-weight:700;border-radius:999px;padding:3px 9px;background:#f0eadf;color:#57534e;white-space:nowrap}" +
  ".kw-keys{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px}" +
  ".kw-key{border:1px solid var(--line);border-radius:8px;padding:3px 8px;font-size:13px;background:#fbf8f1}" +
  ".kw-note{margin:0 0 4px;font-size:13px;color:var(--muted)}" +
  ".kw-note-risk{color:#92400e;font-weight:650}" +
  ".kw-page{margin:0;font-size:13px}" +
  "@media(max-width:760px){.kw-grid{grid-template-columns:1fr}}";
