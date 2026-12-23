// Оболочка HTML-отчёта в языке EVA-UI (как сайт проекта): тёмные панели, моно-цифры,
// хайрлайны, приборные бары и кольца. Всё офлайн: системные шрифты, CSS/SVG, ~5 КБ скриптов.
// Печать переключается на светлую схему: отчёт уходит клиенту в PDF, а не «тёмным скриншотом».

export const REPORT_CSS = `
:root{color-scheme:dark;--bg:#06090a;--panel:#0d1214;--panel-2:#11181a;--line:rgba(217,230,227,.10);--line-strong:rgba(217,230,227,.24);--grid:rgba(217,230,227,.045);--ink:#d9e6e3;--ink-dim:#b7c7c3;--muted:#7d8f8b;--accent:#ff5c1f;--accent-soft:rgba(255,92,31,.10);--data:#64e6b8;--warn:#ffc24b;--danger:#ff3b30;--radius:2px;--sans:-apple-system,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;--mono:ui-monospace,SFMono-Regular,'SF Mono',Menlo,Consolas,monospace;--track:.14em}
:root[data-theme="mono"]{--accent:#cfd8d5;--accent-soft:rgba(207,216,213,.08);--data:#dbe5e2;--warn:#cfd8d5;--danger:#e2e8e6}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink);font:400 16px/1.62 var(--sans);-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
body::before{content:"";position:fixed;inset:0;z-index:0;pointer-events:none;background-image:linear-gradient(var(--grid) 1px,transparent 1px),linear-gradient(90deg,var(--grid) 1px,transparent 1px);background-size:64px 64px}
body::after{content:"";position:fixed;inset:0;z-index:0;pointer-events:none;background:radial-gradient(1200px 500px at 50% -10%,rgba(255,92,31,.06),transparent 60%)}
.wrap{position:relative;z-index:1;max-width:1140px;margin:0 auto;padding:0 clamp(16px,4vw,40px) 80px}
.read-progress{position:fixed;inset:0 auto auto 0;height:2px;width:100%;background:var(--accent);transform:scaleX(0);transform-origin:0 0;z-index:40;box-shadow:0 0 12px var(--accent)}
.topbar{position:sticky;top:0;z-index:30;border-bottom:1px solid var(--line);background:rgba(6,9,10,.985);backdrop-filter:blur(8px)}
.topbar__inner{max-width:1140px;margin:0 auto;padding:12px clamp(16px,4vw,40px);display:flex;align-items:center;gap:16px}
.brand{display:flex;align-items:center;gap:10px;min-width:0}
.brand__mark{width:10px;height:22px;background:var(--accent);box-shadow:0 0 14px var(--accent)}
.brand__text{font:600 12.5px/1 var(--mono);letter-spacing:var(--track);text-transform:uppercase;white-space:nowrap}
.brand__dim{color:var(--muted);margin-left:8px;text-transform:none;letter-spacing:.04em}
.tools{margin-left:auto;display:flex;gap:8px}
.btn{border:1px solid var(--line-strong);background:transparent;color:var(--ink);border-radius:var(--radius);padding:7px 12px;font:600 11.5px/1 var(--mono);letter-spacing:.06em;text-transform:uppercase;cursor:pointer;transition:border-color .18s,color .18s,background .18s}
.btn:hover{border-color:var(--accent);color:var(--accent)}
.btn--primary{background:var(--accent);border-color:var(--accent);color:#0a0c0d}
.btn--primary:hover{background:#ff7440;color:#0a0c0d}
.eyebrow{display:flex;align-items:center;gap:10px;margin:0;font:600 11px/1 var(--mono);letter-spacing:.22em;text-transform:uppercase;color:var(--muted)}
.eyebrow::before{content:"";width:26px;height:1px;background:var(--accent)}
.hero{padding:clamp(36px,6vw,64px) 0 28px;border-bottom:1px solid var(--line)}
h1{margin:18px 0 0;font:600 clamp(30px,5.2vw,52px)/1.06 var(--sans);letter-spacing:-.025em;max-width:940px}
.lead{margin:16px 0 0;max-width:760px;color:var(--ink-dim);font-size:17px}
.meta{margin:14px 0 0;font:500 11.5px/1.5 var(--mono);color:var(--muted);letter-spacing:.06em;text-transform:uppercase}
.chain{display:flex;flex-wrap:wrap;align-items:center;gap:0;margin-top:22px}
.step{position:relative;display:inline-flex;align-items:center;gap:10px;padding:8px 16px 8px 0;font:600 12px/1 var(--mono);letter-spacing:.06em;text-transform:uppercase;color:var(--ink-dim)}
.step::after{content:"";width:34px;height:1px;background:var(--line-strong);margin:0 16px 0 2px}
.step:last-child::after{display:none}
.step__no{display:inline-grid;place-items:center;width:22px;height:22px;border:1px solid var(--line-strong);color:var(--accent);font-size:10.5px}
.plate{margin-top:26px;border:1px solid var(--line);background:var(--panel);position:relative}
.plate::before{content:"";position:absolute;left:0;top:0;width:46px;height:2px;background:var(--accent);box-shadow:0 0 10px var(--accent)}
.plate__bar{display:flex;align-items:center;justify-content:space-between;padding:10px 14px;border-bottom:1px solid var(--line);font:600 10.5px/1 var(--mono);letter-spacing:.18em;text-transform:uppercase;color:var(--muted)}
.plate__rows{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));margin:0}
.plate__rows>div{padding:14px;border-right:1px solid var(--line)}
.plate__rows>div:last-child{border-right:0}
.plate__rows dt{font:600 10.5px/1 var(--mono);letter-spacing:.16em;text-transform:uppercase;color:var(--muted)}
.plate__rows dd{margin:8px 0 0;display:flex;align-items:baseline;gap:6px}
.glance-num{font:600 34px/1 var(--mono);letter-spacing:-.02em;color:var(--ink)}
.glance-label{font:500 11px/1 var(--mono);color:var(--muted);text-transform:uppercase;letter-spacing:.08em}
.toc{position:sticky;top:57px;z-index:20;display:flex;gap:4px;overflow-x:auto;padding:10px 0;background:rgba(6,9,10,.97);border-bottom:1px solid var(--line);scrollbar-width:none}
.toc::-webkit-scrollbar{display:none}
.toc a{flex:0 0 auto;color:var(--muted);text-decoration:none;font:600 11px/1 var(--mono);letter-spacing:.1em;text-transform:uppercase;padding:8px 12px;border:1px solid transparent;border-radius:var(--radius)}
.toc a:hover{color:var(--ink)}
.toc a.active{color:var(--accent);border-color:var(--line-strong);background:var(--accent-soft)}
.card{border:1px solid var(--line);background:var(--panel);border-radius:var(--radius);padding:26px 28px;margin:22px 0;position:relative}
.card::after{content:"";position:absolute;right:0;top:0;width:8px;height:8px;border-top:1px solid var(--line-strong);border-right:1px solid var(--line-strong)}
.sect__head{display:flex;align-items:baseline;gap:14px;padding-bottom:12px;margin-bottom:18px;border-bottom:1px solid var(--line)}
.sect__no{font:600 11px/1 var(--mono);letter-spacing:.14em;color:var(--accent)}
h2{margin:0;font:600 22px/1.22 var(--sans);letter-spacing:-.01em}
h3{margin:26px 0 10px;font:600 16px/1.3 var(--sans)}
h4{margin:18px 0 6px;font:600 14px/1.3 var(--sans)}
p{margin:10px 0;color:var(--ink-dim)}ul{margin:10px 0;padding-left:20px}li{margin:6px 0;color:var(--ink-dim)}
a{color:var(--accent);text-decoration:none;border-bottom:1px solid rgba(255,92,31,.35)}
a:hover{border-bottom-color:var(--accent)}
strong{color:var(--ink)}
code{font:500 13px/1.4 var(--mono);background:var(--panel-2);border:1px solid var(--line);padding:2px 6px;border-radius:2px;color:var(--data)}
pre{overflow-x:auto;background:#050808;border:1px solid var(--line);padding:16px;font:500 13px/1.55 var(--mono);color:var(--ink-dim)}
pre code{background:none;border:0;padding:0;color:inherit}
blockquote{position:relative;margin:20px 0;padding:14px 18px 14px 40px;border-left:2px solid var(--accent);background:var(--accent-soft)}
blockquote::before{content:"\\201C";position:absolute;left:12px;top:4px;font:600 34px/1 var(--mono);color:var(--accent);opacity:.7}
hr{border:0;border-top:1px solid var(--line);margin:26px 0}
table{border-collapse:collapse;width:100%;margin:16px 0;font-size:14px}
th,td{border-bottom:1px solid var(--line);padding:10px 12px;text-align:left;vertical-align:top}
th{font:600 10.5px/1.4 var(--mono);letter-spacing:.12em;text-transform:uppercase;color:var(--muted);border-bottom-color:var(--line-strong)}
tbody tr:hover td{background:rgba(217,230,227,.03)}
.confirm{background:rgba(255,194,75,.12);color:var(--warn);border:1px solid rgba(255,194,75,.4);padding:1px 8px;font:600 11px/1.6 var(--mono);letter-spacing:.02em;white-space:nowrap}
.stats-total{margin:2px 0 14px;font:500 11px/1 var(--mono);color:var(--muted);letter-spacing:.08em;text-transform:uppercase}
.bars{display:grid;gap:10px;margin:10px 0}
.bar-row{display:grid;grid-template-columns:170px 1fr 92px;align-items:center;gap:12px}
.bar-label{font:500 12.5px/1.3 var(--mono);color:var(--ink-dim);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bar-track{display:block;height:10px;background:rgba(217,230,227,.06);border:1px solid var(--line);overflow:hidden}
.bar-fill{display:block;height:100%;width:var(--w);background:linear-gradient(90deg,var(--accent),#ff8a5c);transform-origin:0 50%;animation:grow .8s cubic-bezier(.2,.8,.2,1) both;animation-delay:calc(var(--i) * 70ms);box-shadow:0 0 10px rgba(255,92,31,.5)}
@keyframes grow{from{transform:scaleX(0)}to{transform:scaleX(1)}}
.bar-num{font:600 13px/1.2 var(--mono);text-align:right;font-variant-numeric:tabular-nums;color:var(--ink)}
.bar-num em{display:block;font-style:normal;font-weight:500;font-size:11px;color:var(--muted)}
.chart{margin:22px 0}.chart:last-child{margin-bottom:4px}
.chart figcaption{margin:0 0 12px;font:600 12px/1.4 var(--mono);letter-spacing:.1em;text-transform:uppercase;color:var(--ink)}
.chart figcaption span{display:block;margin-top:4px;font:500 10.5px/1.4 var(--mono);letter-spacing:.04em;color:var(--muted);text-transform:none}
.chart svg{display:block;width:100%;height:auto;overflow:visible}
.chart-grid{stroke:var(--line-strong)}
.chart-col{transform-box:fill-box;transform-origin:50% 100%;animation:colGrow .7s cubic-bezier(.2,.8,.2,1) both;animation-delay:calc(var(--i) * 55ms);fill:var(--accent);filter:drop-shadow(0 0 6px rgba(255,92,31,.45))}
@keyframes colGrow{from{transform:scaleY(0)}to{transform:scaleY(1)}}
.chart-axis{font:500 11px var(--mono);fill:var(--muted)}
.chart-val{font:600 11px var(--mono);fill:var(--ink)}
.chart-gauge-val{font:600 18px var(--mono);fill:var(--ink)}
.cmp-row{display:grid;grid-template-columns:minmax(110px,1fr) 1fr 86px;gap:10px;align-items:center;margin:9px 0}
.cmp-label{font:500 12.5px/1.3 var(--mono);color:var(--ink-dim);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cmp-track{display:block;height:10px;background:rgba(217,230,227,.06);border:1px solid var(--line);overflow:hidden}
.cmp-fill{display:block;height:100%;width:var(--w);background:var(--data);box-shadow:0 0 10px rgba(100,230,184,.45)}
.cmp-val{font:600 13px/1 var(--mono);text-align:right;font-variant-numeric:tabular-nums;color:var(--ink)}
.gauge-wrap{display:flex;justify-content:flex-start}
.gauge-track{stroke:rgba(217,230,227,.10)}
.gauge-fill{stroke:var(--accent);filter:drop-shadow(0 0 6px rgba(255,92,31,.55))}
.check-progress{display:inline-block;margin-left:12px;font:600 10.5px/1 var(--mono);letter-spacing:.1em;text-transform:uppercase;color:var(--muted);border:1px solid var(--line);padding:5px 9px;vertical-align:middle}
.check-progress.all{color:var(--data);border-color:rgba(100,230,184,.4);background:rgba(100,230,184,.08)}
.check-item{display:flex;gap:10px;align-items:flex-start;list-style:none;margin-left:-20px}
.check-item input{appearance:none;-webkit-appearance:none;margin-top:5px;width:15px;height:15px;border:1px solid var(--line-strong);background:transparent;flex:0 0 auto;cursor:pointer;position:relative}
.check-item input:checked{border-color:var(--accent);background:var(--accent)}
.check-item input:checked::after{content:"";position:absolute;left:4px;top:1px;width:5px;height:9px;border:solid #0a0c0d;border-width:0 2px 2px 0;transform:rotate(45deg)}
.check-item.done{opacity:.55;text-decoration:line-through}
.reveal{opacity:0;transform:translateY(8px);transition:opacity .4s ease,transform .5s cubic-bezier(.2,.8,.2,1)}
.reveal.in{opacity:1;transform:none}
/* Контент-план */
.content-calendar{display:grid;gap:30px;margin:18px 0}
.content-week>h3{display:flex;align-items:baseline;gap:12px;margin:0 0 14px;padding-bottom:8px;border-bottom:1px solid var(--line);font:600 12px/1 var(--mono);letter-spacing:.16em;text-transform:uppercase;color:var(--accent)}
.content-week>h3 span{color:var(--muted);font:500 10.5px/1 var(--mono);letter-spacing:.08em;text-transform:none}
.post-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.post-card{display:flex;flex-direction:column;border:1px solid var(--line);background:var(--panel-2);padding:16px;position:relative}
.post-card::before{content:"";position:absolute;left:0;top:0;width:1px;height:100%;background:var(--line-strong)}
.post-top{display:flex;justify-content:space-between;align-items:center;gap:12px}
.post-day{font:600 13px/1 var(--mono);letter-spacing:.06em;text-transform:uppercase}
.platform-badge{display:inline-flex;align-items:center;gap:6px;font:600 10.5px/1 var(--mono);letter-spacing:.1em;text-transform:uppercase;color:var(--muted);border:1px solid var(--line);padding:4px 8px}
.platform-badge::before{content:"";width:6px;height:6px;background:var(--muted)}
.post-card[data-platform="telegram"] .platform-badge{color:#7cc4ff;border-color:rgba(124,196,255,.35)}
.post-card[data-platform="telegram"] .platform-badge::before{background:#7cc4ff;box-shadow:0 0 8px #7cc4ff}
.post-card[data-platform="vk"] .platform-badge{color:var(--data);border-color:rgba(100,230,184,.35)}
.post-card[data-platform="vk"] .platform-badge::before{background:var(--data);box-shadow:0 0 8px var(--data)}
.post-topic{margin:12px 0 6px;font:600 15px/1.35 var(--sans);color:var(--ink)}
.post-rubric{font:500 10.5px/1.4 var(--mono);color:var(--muted);letter-spacing:.1em;text-transform:uppercase}
.post-cta{margin:10px 0 0;font:500 12.5px/1.5 var(--mono);color:var(--ink-dim)}
.post-warning{margin:10px 0 0;padding:8px 10px;background:rgba(255,194,75,.10);border:1px solid rgba(255,194,75,.35);color:var(--warn);font:500 11.5px/1.5 var(--mono)}
.post-meta{margin:10px 0 0;font:500 10.5px/1.5 var(--mono);color:var(--muted)}
.post-missing{margin:12px 0;padding:10px 12px;background:rgba(255,194,75,.10);border:1px solid rgba(255,194,75,.35);color:var(--warn);font:500 11.5px/1.5 var(--mono)}
.post-body{border:1px dashed var(--line-strong);padding:12px 14px;margin:12px 0;background:#080c0d;font-size:14.5px;line-height:1.6}
.post-body p{margin:0 0 10px;color:var(--ink-dim)}.post-body p:last-child{margin-bottom:0}
.copy-btn{align-self:flex-start;border:1px solid var(--line-strong);background:transparent;color:var(--muted);padding:6px 12px;font:600 10.5px/1 var(--mono);letter-spacing:.1em;text-transform:uppercase;cursor:pointer}
.copy-btn:hover{border-color:var(--accent);color:var(--accent)}
.copy-btn.copied{border-color:var(--data);color:var(--data)}
.verbatim,.report-checks li,.lead{white-space:pre-wrap;overflow-wrap:anywhere}
.smm-posts{display:grid;gap:14px;overflow-wrap:anywhere}
.smm-posts article,.sect{scroll-margin-top:116px}
.smm-posts .copy-btn{margin:4px 0}
footer{margin:40px 0 0;padding-top:18px;border-top:1px solid var(--line);font:500 10.5px/1.6 var(--mono);color:var(--muted);letter-spacing:.04em}
.kw-summary span{background:var(--panel-2)!important;color:var(--ink-dim)!important;border:1px solid var(--line)}
.kw-summary .kw-risk{background:rgba(255,194,75,.12)!important;color:var(--warn)!important;border-color:rgba(255,194,75,.35)}
.kw-summary .kw-ok{background:rgba(100,230,184,.10)!important;color:var(--data)!important;border-color:rgba(100,230,184,.35)}
.kw-card{background:var(--panel-2)!important;border-color:var(--line)!important;border-radius:var(--radius)!important}
.kw-key{color:var(--ink)!important}
.kw-intent,.kw-note,.kw-page{color:var(--muted)!important}
@media(max-width:760px){
 .wrap{padding:0 14px 56px}
 .card{padding:20px 16px}
 .post-grid{grid-template-columns:1fr}
 .bar-row{grid-template-columns:112px 1fr 76px;gap:8px}
 .bar-label,.cmp-label{font-size:11.5px}
 .cmp-row{grid-template-columns:104px 1fr 64px}
 .plate__rows>div{border-right:0;border-bottom:1px solid var(--line)}
 .plate__rows>div:last-child{border-bottom:0}
 table{display:block;overflow-x:auto}
 .toc{top:53px;flex-wrap:wrap;overflow-x:visible;gap:4px;padding:8px 0}
 .toc a{padding:6px 8px;font-size:10px;letter-spacing:.05em}
}

/* Простой вид: та же разметка, светлая «редакционная» кожа. Переключается кнопкой в шапке. */
[data-view="simple"]{color-scheme:light;--bg:#f4f1ea;--panel:#fffdf8;--panel-2:#fff;--line:#ddd5c7;--line-strong:#c9bfab;--grid:rgba(60,45,25,.04);--ink:#201d1a;--ink-dim:#423b33;--muted:#6f675e;--accent:#b45309;--accent-soft:#faf3e3;--data:#0f766e;--warn:#92400e;--danger:#b91c1c}
[data-view="simple"] body{background:#f4f1ea;color:#201d1a}
[data-view="simple"] body::before,[data-view="simple"] body::after{display:none}
[data-view="simple"] .topbar{background:rgba(244,241,234,.97);border-bottom:1px solid #ddd5c7}
[data-view="simple"] .brand__mark{background:#b45309;box-shadow:none;width:6px}
[data-view="simple"] .brand__text{font-family:Georgia,'Times New Roman',serif;letter-spacing:0;text-transform:none;font-size:14px}
[data-view="simple"] .btn{border-radius:999px;border-color:#ddd5c7;background:#fffdf8;color:#201d1a;font-family:var(--sans);letter-spacing:0;text-transform:none;font-size:13px;padding:7px 14px}
[data-view="simple"] .btn:hover{border-color:#b45309;color:#b45309;background:#fffdf8}
[data-view="simple"] .btn--primary{background:#201d1a;border-color:#201d1a;color:#fffdf8}
[data-view="simple"] .btn--primary:hover{background:#3a332c;color:#fffdf8}
[data-view="simple"] .hero{border-top:6px solid #201d1a;border-bottom:0;padding:28px 0 20px}
[data-view="simple"] .eyebrow{font-family:var(--sans);letter-spacing:.14em;font-size:12px;color:#6f675e}
[data-view="simple"] h1{font-family:Georgia,'Iowan Old Style','Times New Roman',serif;font-weight:600}
[data-view="simple"] .lead{color:#6f675e;font-size:17px}
[data-view="simple"] .meta{font-family:-apple-system,'Segoe UI',Roboto,sans-serif;text-transform:none;letter-spacing:0;font-size:12.5px}
[data-view="simple"] .step{font-family:-apple-system,'Segoe UI',Roboto,sans-serif;text-transform:none;letter-spacing:0;font-weight:500;color:#201d1a}
[data-view="simple"] .step__no{border-radius:50%;background:#201d1a;border-color:#201d1a;color:#fffdf8;font-size:11.5px}
[data-view="simple"] .step::after{background:#ddd5c7}
[data-view="simple"] .plate{border-radius:18px;border-color:#ddd5c7;box-shadow:0 10px 28px rgba(60,45,25,.06)}
[data-view="simple"] .plate::before{display:none}
[data-view="simple"] .plate__bar{font-family:-apple-system,sans-serif;letter-spacing:.12em;font-size:11px;color:#6f675e;border-bottom-color:#ddd5c7}
[data-view="simple"] .glance-num{font-family:Georgia,'Times New Roman',serif;color:#201d1a}
[data-view="simple"] .glance-label{font-family:-apple-system,sans-serif;text-transform:none;letter-spacing:0;font-size:12px}
[data-view="simple"] .toc{background:#f4f1ea;border-bottom:1px solid #ddd5c7;padding:12px 0;gap:8px;top:55px}
[data-view="simple"] .toc a{border:1px solid #ddd5c7;background:#fffdf8;border-radius:999px;font-family:-apple-system,'Segoe UI',Roboto,sans-serif;text-transform:none;letter-spacing:0;font-size:13.5px;color:#201d1a;padding:5px 12px}
[data-view="simple"] .toc a:hover{color:#201d1a;border-color:#c9bfab}
[data-view="simple"] .toc a.active{border-color:#b45309;color:#b45309;background:#fffdf8}
[data-view="simple"] .card{background:#fffdf8;border-radius:18px;border-color:#ddd5c7;box-shadow:0 10px 28px rgba(60,45,25,.06);padding:26px}
[data-view="simple"] .card::after{display:none}
[data-view="simple"] .sect__head{border-bottom:0;padding-bottom:0;margin-bottom:16px}
[data-view="simple"] .sect__no{display:none}
[data-view="simple"] h2{font-size:23px}
[data-view="simple"] p,[data-view="simple"] li{color:#2b2621}
[data-view="simple"] blockquote{background:#faf3e3;border-left-width:4px}
[data-view="simple"] blockquote::before{font-family:Georgia,serif}
[data-view="simple"] code{background:#f0eadf;border-color:#ddd5c7;color:#9a3412;font-family:ui-monospace,monospace}
[data-view="simple"] pre{background:#201d1a;color:#f5efe4;border-color:#201d1a}
[data-view="simple"] th{font-family:-apple-system,sans-serif;letter-spacing:.06em;color:#6f675e}
[data-view="simple"] tbody tr:hover td{background:#fbf8f1}
[data-view="simple"] .bar-track{background:#efe7d8;border-color:#ddd5c7}
[data-view="simple"] .bar-fill{background:linear-gradient(90deg,#b45309,#d97706);box-shadow:none}
[data-view="simple"] .cmp-track{background:#efe7d8;border-color:#ddd5c7}
[data-view="simple"] .cmp-fill{background:#b45309;box-shadow:none}
[data-view="simple"] .chart-col{fill:#b45309;filter:none}
[data-view="simple"] .chart-grid{stroke:#ddd5c7}
[data-view="simple"] .gauge-track{stroke:#efe7d8}
[data-view="simple"] .gauge-fill{stroke:#b45309;filter:none}
[data-view="simple"] .chart figcaption{font-family:-apple-system,sans-serif;letter-spacing:.02em;text-transform:none;font-size:14px;color:#201d1a}
[data-view="simple"] .chart figcaption span{letter-spacing:0;color:#6f675e;font-size:12px}
[data-view="simple"] .chart-axis{font-family:ui-monospace,monospace;fill:#6f675e}
[data-view="simple"] .chart-val{fill:#201d1a}
[data-view="simple"] .post-card{background:#fff;border-color:#ddd5c7;border-radius:16px}
[data-view="simple"] .post-card::before{display:none}
[data-view="simple"] .post-day{font-family:-apple-system,sans-serif;letter-spacing:0;text-transform:none;font-size:18px;font-weight:800}
[data-view="simple"] .content-week>h3{font-family:-apple-system,sans-serif;letter-spacing:0;text-transform:none;font-size:20px;color:#201d1a;border-bottom:0;padding-bottom:0}
[data-view="simple"] .platform-badge{border-radius:999px;font-family:-apple-system,sans-serif;letter-spacing:0;text-transform:none;font-size:12px;border-color:transparent;background:#f0eadf;color:#57534e}
[data-view="simple"] .post-card[data-platform="telegram"] .platform-badge{background:#e0f2fe;color:#0369a1;border-color:transparent}
[data-view="simple"] .post-card[data-platform="vk"] .platform-badge{background:#ede9fe;color:#5b21b6;border-color:transparent}
[data-view="simple"] .post-card[data-platform="telegram"] .platform-badge::before,[data-view="simple"] .post-card[data-platform="vk"] .platform-badge::before{display:none}
[data-view="simple"] .post-topic{font-size:15.5px}
[data-view="simple"] .post-rubric{font-family:-apple-system,sans-serif;letter-spacing:.08em}
[data-view="simple"] .post-cta{font-family:-apple-system,sans-serif;font-size:13.5px;color:#201d1a}
[data-view="simple"] .post-body{background:#fffdf8;border-color:#ddd5c7;border-radius:12px}
[data-view="simple"] .post-warning,[data-view="simple"] .post-missing{background:#fef3c7;border-color:#f59e0b;color:#92400e}
[data-view="simple"] .post-meta{font-family:-apple-system,sans-serif;font-size:12.5px}
[data-view="simple"] .copy-btn{border-radius:999px;font-family:-apple-system,sans-serif;text-transform:none;letter-spacing:0;font-size:13px;color:#201d1a}
[data-view="simple"] .copy-btn:hover{border-color:#b45309;color:#b45309}
[data-view="simple"] .check-item input{border-radius:3px;border-color:#c9bfab}
[data-view="simple"] .check-item input:checked{background:#b45309;border-color:#b45309}
[data-view="simple"] .check-progress{border-radius:999px;font-family:-apple-system,sans-serif;text-transform:none;letter-spacing:0;font-size:12px;color:#6f675e}
 [data-view="simple"] footer{font-family:-apple-system,sans-serif;letter-spacing:0;color:#6f675e;border-top-color:#ddd5c7}
@media(max-width:760px){
 [data-view="simple"] .toc{gap:4px;padding:8px 0}
 [data-view="simple"] .toc a{font-size:12px;padding:5px 9px}
}

 @media(prefers-reduced-motion:reduce){
 .reveal{opacity:1;transform:none;transition:none}
 .bar-fill,.chart-col{animation:none;transform:none}
}
@media print{
 :root{color-scheme:light;--bg:#fff;--panel:#fff;--panel-2:#fafafa;--line:#e2e2e2;--line-strong:#c9c9c9;--grid:rgba(0,0,0,.03);--ink:#141414;--ink-dim:#333;--muted:#666;--accent:#b45309;--accent-soft:#fdf3e6;--data:#0f766e;--warn:#92400e;--danger:#b91c1c}
 @page{margin:13mm}
 body{background:#fff}
 body::before,body::after{display:none}
 .read-progress,.topbar,.toc,.tools,.copy-btn,.check-progress{display:none!important}
 .wrap{max-width:none;padding:0}
 .hero{border-top:3px solid #141414;padding:18px 0 14px;break-after:page}
 .card{break-inside:avoid;margin:10px 0;padding:14px;box-shadow:none}
 .bar-fill,.chart-col{animation:none;transform:none;filter:none;box-shadow:none}
 .reveal{opacity:1!important;transform:none!important}
 a{color:inherit;border-bottom:0}
 .post-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
 .smm-posts{display:block}.smm-posts article{display:block;margin-bottom:12px}
 .post-body{color:#222;background:#fff}
 pre{background:#f6f6f6;color:#222;border-color:#ddd}
 .plate{break-inside:avoid}
}
`;

/** Цепочка шагов: «① SEO-аналитик → ② Брифёр». */
export function reportChain(steps: string[]): string {
  if (!steps.length) return "";
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  return `<div class="chain">${steps
    .map((s, i) => `<span class="step"><span class="step__no">${i + 1}</span>${esc(s)}</span>`)
    .join("")}</div>`;
}

/** Крупные цифры отчёта: только реальные значения из данных. */
export function reportGlance(items: { value: number; label: string }[]): string {
  const shown = items.filter((i) => Number.isFinite(i.value) && i.value > 0);
  if (!shown.length) return "";
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  return `<div class="plate"><div class="plate__bar"><span>Сводка отчёта</span><span>факты из данных</span></div><dl class="plate__rows">${shown
    .map((i) => `<div><dt>${esc(i.label)}</dt><dd><span class="glance-num" data-count="${Math.round(i.value)}">${Math.round(i.value)}</span><span class="glance-label">ед.</span></dd></div>`)
    .join("")}</dl></div>`;
}

/** Горизонтальные бары с долей от целого: сравнение категорий (FT: magnitude). */
export function reportBars(stats: { label: string; value: number }[]): string {
  const total = stats.reduce((s, x) => s + Math.max(0, x.value), 0);
  if (!stats.length || total <= 0) return "";
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const rows = stats
    .map((s, i) => {
      const share = Math.round((Math.max(0, s.value) / total) * 100);
      return `<div class="bar-row"><span class="bar-label" title="${esc(s.label)}">${esc(s.label)}</span><span class="bar-track"><i class="bar-fill" style="--w:${share}%;--i:${i}"></i></span><span class="bar-num">${s.value}<em>${share}%</em></span></div>`;
    })
    .join("");
  return `<div class="bars">${rows}</div><p class="stats-total">Всего: ${total}</p>`;
}

export const REPORT_JS = `
(function(){
  var d=document;
  var pb=d.getElementById('read-progress');
  function scroll(){
    var h=d.documentElement,max=h.scrollHeight-h.clientHeight,y=h.scrollTop||d.body.scrollTop;
    if(pb)pb.style.transform='scaleX('+(max>0?Math.min(1,y/max):0)+')';
  }
  d.addEventListener('scroll',scroll,{passive:true});scroll();
  var printBtn=d.getElementById('print-btn');
  if(printBtn)printBtn.addEventListener('click',function(){window.print();});
  var viewBtn=d.getElementById('view-btn');
  var savedView=null;try{savedView=localStorage.getItem('report-view');}catch(e){}
  if(savedView==='simple')d.documentElement.dataset.view='simple';
  if(viewBtn){
    function viewLabel(){viewBtn.textContent=d.documentElement.dataset.view==='simple'?'EVA':'Простой';}
    viewLabel();
    viewBtn.addEventListener('click',function(){
      var simple=d.documentElement.dataset.view!=='simple';
      if(simple)d.documentElement.dataset.view='simple';else delete d.documentElement.dataset.view;
      try{localStorage.setItem('report-view',simple?'simple':'eva');}catch(e){}
      viewLabel();
    });
  }
  var themeBtn=d.getElementById('theme-btn');
  var savedTheme=null;try{savedTheme=localStorage.getItem('report-theme');}catch(e){}
  if(savedTheme==='mono')d.documentElement.dataset.theme='mono';
  if(themeBtn){
    function label(){themeBtn.textContent=d.documentElement.dataset.theme==='mono'?'Цвет':'Моно';}
    label();
    themeBtn.addEventListener('click',function(){
      var mono=d.documentElement.dataset.theme!=='mono';
      if(mono)d.documentElement.dataset.theme='mono';else delete d.documentElement.dataset.theme;
      try{localStorage.setItem('report-theme',mono?'mono':'original');}catch(e){}
      label();
    });
  }
  var reduce=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if(!reduce&&'IntersectionObserver' in window){
    var io=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target);}});},{rootMargin:'0px 0px -8% 0px'});
    d.querySelectorAll('.card').forEach(function(el){el.classList.add('reveal');io.observe(el);});
  }
  if('IntersectionObserver' in window){
    var links={};d.querySelectorAll('.toc a').forEach(function(a){links[a.getAttribute('href').slice(1)]=a;});
    var nav=new IntersectionObserver(function(es){es.forEach(function(e){if(!e.isIntersecting)return;for(var k in links)links[k].classList.toggle('active',k===e.target.id);});},{rootMargin:'-25% 0px -65% 0px'});
    d.querySelectorAll('section.card[id]').forEach(function(s){nav.observe(s);});
  }
  var key='report-check-'+document.title,saved={};
  try{saved=JSON.parse(localStorage.getItem(key)||'{}');}catch(e){}
  d.querySelectorAll('section.card').forEach(function(card){
    var made=[];
    card.querySelectorAll('h2,h3,h4').forEach(function(h){
      if(!/чек|подтвердить|проверить/i.test(h.textContent))return;
      var el=h.nextElementSibling || (h.tagName==='H2' && card.querySelector('.report-checks'));
      while(el&&!/^H[234]$/.test(el.tagName)){
        if(el.tagName==='UL')el.querySelectorAll('li').forEach(function(li,i){
          li.classList.add('check-item');
          var cb=d.createElement('input');cb.type='checkbox';
          var id=h.textContent+'-'+(made.length)+'-'+li.textContent;
          cb.setAttribute('aria-label',li.textContent);
          cb.checked=!!saved[id];if(cb.checked)li.classList.add('done');
          cb.addEventListener('change',function(){saved[id]=cb.checked;try{localStorage.setItem(key,JSON.stringify(saved));}catch(e){}li.classList.toggle('done',cb.checked);update();});
          li.prepend(cb);made.push(id);
        });
        el=el.nextElementSibling;
      }
    });
    if(!made.length)return;
    var chip=d.createElement('span');chip.className='check-progress';
    var head=card.querySelector('h2');if(head)head.appendChild(chip);
    function update(){var done=made.filter(function(id){return saved[id];}).length;chip.textContent='отмечено '+done+' из '+made.length;chip.classList.toggle('all',done===made.length);}
    update();
  });
  d.querySelectorAll('.copy-btn').forEach(function(btn){
    btn.addEventListener('click',function(){
      var el=d.getElementById(btn.getAttribute('data-copy'));if(!el)return;
      var text=typeof el.value==='string'?el.value:el.textContent;
      function ok(){var old=btn.textContent;btn.textContent='Скопировано';btn.classList.add('copied');setTimeout(function(){btn.textContent=old;btn.classList.remove('copied');},1600);}
      function fallback(){var ta=d.createElement('textarea');ta.value=text;ta.style.position='fixed';ta.style.opacity='0';d.body.appendChild(ta);ta.focus();ta.select();var copied=false;try{copied=d.execCommand('copy');}catch(e){}ta.remove();btn.focus();if(copied)ok();else btn.textContent='Не удалось скопировать';}
      if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(text).then(ok).catch(fallback);else fallback();
    });
  });
})();
`;
