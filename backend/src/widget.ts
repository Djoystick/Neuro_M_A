// Telegram Widgets (Bot API 10.4, t.me/durov/554): HTML-карточка, живущая прямо в
// сообщении. Ограничения песочницы: ≤32 КБ raw, ≤4 КБ после zlib, inline CSS/JS,
// только data:-изображения, без сети. В проде — личные чаты с ботом.
import { gzipSync } from "node:zlib";

export interface WidgetData {
  title: string;
  subtitle?: string;
  plan?: string[];
  sections: { label: string; text: string }[];
  stats?: { label: string; value: number }[];
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function buildWidgetHtml(d: WidgetData): string {
  const chips = (d.plan ?? []).map((p) => `<span class=c>${esc(p)}</span>`).join("<i>→</i>");
  const max = Math.max(1, ...(d.stats?.map((s) => s.value) ?? [1]));
  const bars = (d.stats ?? [])
    .map(
      (s) =>
        `<div class=r><b>${esc(s.label)}</b><div class=t><div class=f style="width:${Math.round((s.value / max) * 100)}%"></div></div><u>${s.value}</u></div>`,
    )
    .join("");
  const secs = d.sections
    .map(
      (s) =>
        `<div class=s><h>${esc(s.label)}</h><p>${esc(s.text).replace(/\n/g, "<br>")}</p></div>`,
    )
    .join("");
  return `<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font:13px/1.45 -apple-system,Segoe UI,Roboto,sans-serif;background:#0f172a;color:#e2e8f0;padding:14px}
h1{font-size:16px;background:linear-gradient(90deg,#22d3ee,#8b5cf6);-webkit-background-clip:text;background-clip:text;color:transparent;margin-bottom:2px}
.sub{color:#94a3b8;font-size:11px;margin-bottom:8px}
.fl{display:flex;flex-wrap:wrap;gap:4px;align-items:center;margin-bottom:10px}
.c{background:#1e293b;border:1px solid #334155;border-radius:99px;padding:2px 10px;font-size:11px}
.fl i{color:#64748b;font-style:normal}
.r{display:flex;align-items:center;gap:6px;margin:5px 0;font-size:11px}
.r b{width:110px;color:#94a3b8;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.t{flex:1;height:10px;background:#1e293b;border-radius:6px;overflow:hidden}
.f{height:100%;background:linear-gradient(90deg,#22d3ee,#8b5cf6)}
.r u{text-decoration:none;color:#e2e8f0;min-width:16px;text-align:right}
.s{background:#16213a;border:1px solid #26334d;border-radius:10px;padding:10px 12px;margin:8px 0}
.s h{display:block;font-size:12px;color:#7dd3fc;margin-bottom:4px}
.s p{font-size:12px;white-space:normal}
ft{display:block;color:#64748b;font-size:10px;text-align:center;margin-top:10px}
</style>
<h1>${esc(d.title)}</h1>
${d.subtitle ? `<div class=sub>${esc(d.subtitle)}</div>` : ""}
${chips ? `<div class=fl>${chips}</div>` : ""}
${bars ? `<div class=s><h>Распределение</h>${bars}</div>` : ""}
${secs}
<ft>ИИ-штат агентства · widget API 10.4 · проверьте перед отправкой клиенту</ft>`;
}

export function widgetSize(html: string): { raw: number; gz: number; ok: boolean } {
  const raw = Buffer.byteLength(html, "utf8");
  const gz = gzipSync(Buffer.from(html, "utf8"), { level: 9 }).length;
  return { raw, gz, ok: raw <= 32_768 && gz <= 4_096 };
}

/** Оценка высоты виджета в px (для параметра height у sendWidget). */
export function widgetHeight(d: WidgetData): number {
  let h = 120;
  if (d.stats?.length) h += 40 + d.stats.length * 24;
  for (const s of d.sections) {
    h += 70 + Math.min(400, Math.ceil(s.text.length / 40) * 18);
  }
  return Math.min(1600, h);
}
