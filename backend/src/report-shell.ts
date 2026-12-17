// Оболочка HTML-отчёта: редакционная вёрстка и лёгкий интерактив.
// Только системные шрифты, инлайн-SVG/CSS и ~4 КБ скриптов: файл открывается офлайн
// в Telegram WebView на телефоне, печатается в PDF без потерь.
// Вдохновение по выбору форм графиков: FT Visual Vocabulary; обход без JS-библиотек —
// сознательный выбор: chart-библиотеки добавляют 15–1000 КБ на каждый отчёт.

export const REPORT_CSS = `
:root{color-scheme:light;--paper:#f3efe6;--card:#fffdf9;--ink:#1c1917;--muted:#6f675e;--line:#ddd3c3;--accent:#b45309;--accent-2:#d97706;--soft:#f7ead8;--ok:#15803d;--warn:#92400e}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0 auto;padding:0 20px 64px;max-width:1120px;background:var(--paper);color:var(--ink);font:16px/1.62 -apple-system,'Segoe UI',Roboto,'Helvetica Neue',sans-serif}
.read-progress{position:fixed;inset:0 auto auto 0;height:3px;width:100%;background:linear-gradient(90deg,var(--accent),var(--accent-2));transform:scaleX(0);transform-origin:0 0;z-index:30}
.cover{padding:34px 0 26px;border-top:6px solid var(--ink);display:grid;gap:14px}
.cover-top{display:flex;align-items:center;justify-content:space-between;gap:12px}
.eyebrow{font-size:12px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:var(--muted)}
.print-btn{border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:999px;padding:6px 14px;font-size:12.5px;font-weight:600;cursor:pointer}
.print-btn:hover{border-color:var(--accent);color:var(--accent)}
h1{margin:0;font:600 clamp(30px,5vw,46px)/1.06 Georgia,'Iowan Old Style','Times New Roman',serif;letter-spacing:-.02em}
.sub{margin:0;max-width:760px;color:var(--muted);font-size:17px}
.meta{margin:0;font-size:12.5px;color:var(--muted);letter-spacing:.02em}
.chain{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:4px}
.step{display:inline-flex;align-items:center;gap:8px;border:1px solid var(--line);background:var(--card);border-radius:999px;padding:5px 14px 5px 6px;font-size:13px}
.step b{display:inline-grid;place-items:center;width:22px;height:22px;border-radius:50%;background:var(--ink);color:var(--card);font-size:11.5px}
.arr{color:var(--muted);font-size:13px}
.glance{display:grid;grid-template-columns:repeat(auto-fit,minmax(148px,1fr));gap:12px;margin-top:8px}
.glance-item{border:1px solid var(--line);background:var(--card);border-radius:16px;padding:14px 16px}
.glance-num{font:600 32px/1 Georgia,'Times New Roman',serif;color:var(--ink)}
.glance-label{display:block;margin-top:6px;font-size:12.5px;color:var(--muted)}
.toc{position:sticky;top:0;z-index:10;display:flex;gap:8px;overflow-x:auto;padding:10px 0;margin:0 0 6px;background:var(--paper);border-bottom:1px solid var(--line);scrollbar-width:none}
.toc::-webkit-scrollbar{display:none}
.toc a{flex:0 0 auto;color:var(--ink);text-decoration:none;font-size:13.5px;border:1px solid var(--line);background:var(--card);border-radius:999px;padding:5px 12px;transition:border-color .2s,color .2s}
.toc a.active{border-color:var(--accent);color:var(--accent)}
main{display:block}
.card{background:var(--card);border:1px solid var(--line);border-radius:20px;padding:28px 30px;margin:18px 0;box-shadow:0 12px 30px rgba(60,45,25,.055)}
.card[data-n]::before{content:"0" attr(data-n);display:block;font:600 12px/1 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.18em;color:var(--accent);margin-bottom:10px}
h2{margin:0 0 16px;font-size:24px;line-height:1.24;letter-spacing:-.01em}
h3{margin:24px 0 10px;font-size:18.5px}h4{margin:16px 0 6px;font-size:16px}
p{margin:9px 0}ul{margin:9px 0;padding-left:22px}li{margin:5px 0}
a{color:#9a3412;text-underline-offset:2px}
code{background:#f0eadf;padding:2px 6px;border-radius:6px;font-size:13px}
pre{overflow-x:auto;background:#221d18;color:#f5efe4;border-radius:14px;padding:16px;font-size:13.5px;line-height:1.5}
pre code{background:none;color:inherit;padding:0}
blockquote{position:relative;margin:18px 0;padding:16px 20px 16px 44px;border-left:3px solid var(--accent);background:#faf3e3;border-radius:0 14px 14px 0}
blockquote::before{content:"\\201C";position:absolute;left:14px;top:2px;font:700 40px/1 Georgia,serif;color:var(--accent);opacity:.55}
hr{border:0;border-top:1px solid var(--line);margin:24px 0}
table{border-collapse:collapse;width:100%;margin:14px 0;font-size:14px}
th,td{border:1px solid var(--line);padding:10px 12px;text-align:left;vertical-align:top}
th{background:#f0eadf;font-weight:700}
tr:nth-child(even) td{background:#fbf8f1}
.confirm{background:#fef3c7;color:var(--warn);border:1px solid #f59e0b;padding:1px 8px;border-radius:999px;font-size:12.5px;font-weight:650;white-space:nowrap}
.stats-total{margin:-8px 0 14px;font-size:13px;color:var(--muted)}
.bars{display:grid;gap:10px;margin:8px 0}
.bar-row{display:grid;grid-template-columns:150px 1fr 92px;align-items:center;gap:12px}
.bar-label{font-size:13.5px;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bar-track{display:block;height:14px;border-radius:999px;background:#efe7d8;overflow:hidden}
.bar-fill{display:block;height:100%;width:var(--w);border-radius:999px;background:linear-gradient(90deg,var(--accent),var(--accent-2));transform-origin:0 50%;animation:grow .85s cubic-bezier(.2,.8,.2,1) both;animation-delay:calc(var(--i) * 80ms)}
@keyframes grow{from{transform:scaleX(0)}to{transform:scaleX(1)}}
.bar-num{font-size:13.5px;font-weight:700;text-align:right;font-variant-numeric:tabular-nums}
.bar-num em{display:block;font-style:normal;font-weight:500;font-size:11.5px;color:var(--muted)}
.check-progress{display:inline-block;margin-left:12px;font:600 12px/1 -apple-system,sans-serif;letter-spacing:.02em;color:var(--muted);border:1px solid var(--line);border-radius:999px;padding:4px 10px;vertical-align:middle}
.check-progress.all{color:var(--ok);border-color:#86efac;background:#f0fdf4}
.check-item{display:flex;gap:9px;align-items:flex-start;list-style:none;margin-left:-22px}
.check-item input{margin-top:5px;width:16px;height:16px;accent-color:var(--accent);flex:0 0 auto}
.check-item.done{opacity:.55;text-decoration:line-through}
.reveal{opacity:0;transform:translateY(10px);transition:opacity .45s ease,transform .55s cubic-bezier(.2,.8,.2,1)}
.reveal.in{opacity:1;transform:none}

.chart{margin:20px 0}.chart:last-child{margin-bottom:4px}
.chart figcaption{margin:0 0 10px;font-size:14px}
.chart figcaption b{font-weight:700}
.chart figcaption span{display:block;margin-top:2px;font-size:12px;color:var(--muted)}
.chart svg{display:block;width:100%;height:auto}
.chart-col{transform-box:fill-box;transform-origin:50% 100%;animation:colGrow .7s cubic-bezier(.2,.8,.2,1) both;animation-delay:calc(var(--i) * 55ms)}
@keyframes colGrow{from{transform:scaleY(0)}to{transform:scaleY(1)}}
.chart-axis{font:11px ui-monospace,SFMono-Regular,Menlo,monospace;fill:var(--muted)}
.chart-val{font:600 11px ui-monospace,SFMono-Regular,Menlo,monospace;fill:var(--ink)}
.chart-gauge-val{font:600 18px Georgia,'Times New Roman',serif;fill:var(--ink)}
.cmp-row{display:grid;grid-template-columns:minmax(96px,1fr) 1fr 76px;gap:10px;align-items:center;margin:8px 0}
.cmp-label{font-size:13.5px;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cmp-track{display:block;height:12px;border-radius:999px;background:#efe7d8;overflow:hidden}
.cmp-fill{display:block;height:100%;width:var(--w);border-radius:999px;background:var(--ink);opacity:.82}
.cmp-val{font:600 13px/1 ui-monospace,SFMono-Regular,Menlo,monospace;text-align:right;font-variant-numeric:tabular-nums}
.gauge-wrap{display:flex;justify-content:flex-start}

/* Контент-план: календарь по неделям, карточки публикаций */
.content-calendar{display:grid;gap:30px;margin:18px 0}
.content-week>h3{display:flex;align-items:baseline;gap:10px;margin:0 0 14px;font-size:20px}
.content-week>h3 span{color:var(--muted);font-size:13px;font-weight:500}
.post-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
.post-card{display:flex;flex-direction:column;border:1px solid var(--line);border-radius:16px;padding:18px;background:#fff}
.post-top{display:flex;justify-content:space-between;align-items:center;gap:12px}
.post-day{font-weight:800;font-size:18px}
.platform-badge{font-size:12px;font-weight:700;border-radius:999px;padding:4px 10px;background:#f0eadf;color:#57534e}
.post-card[data-platform="telegram"] .platform-badge{background:#e0f2fe;color:#0369a1}
.post-card[data-platform="vk"] .platform-badge{background:#ede9fe;color:#5b21b6}
.post-topic{margin:10px 0 6px;font-weight:650;font-size:15.5px}
.post-rubric{font-size:12.5px;color:var(--muted);text-transform:uppercase;letter-spacing:.08em}
.post-cta{margin:8px 0 0;font-size:13.5px;color:var(--ink)}
.post-warning{margin:10px 0 0;padding:8px 10px;border-radius:10px;background:#fef3c7;color:var(--warn);font-size:13px}
.post-meta{margin:8px 0 0;font-size:12.5px;color:var(--muted)}
.post-missing{margin:12px 0;padding:10px 12px;border-radius:10px;background:#fef3c7;color:var(--warn);font-size:13.5px}
.post-body{border:1px dashed var(--line);border-radius:12px;padding:12px 14px;margin:12px 0;background:#fffdf8;font-size:15px;line-height:1.55}
.post-body p{margin:0 0 10px}.post-body p:last-child{margin-bottom:0}
.copy-btn{align-self:flex-start;border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:999px;padding:6px 14px;font-size:13px;font-weight:600;cursor:pointer}
.copy-btn:hover{border-color:var(--accent);color:var(--accent)}
.copy-btn.copied{border-color:var(--ok);color:var(--ok)}
footer{margin:34px 0 0;color:var(--muted);font-size:12.5px;text-align:center}
@media(max-width:760px){
 body{padding:0 14px 48px}
 h1{font-size:30px}
 .card{padding:20px 16px;border-radius:16px}
 .post-grid{grid-template-columns:1fr}
 .bar-row{grid-template-columns:100px 1fr 76px;gap:8px}
 .bar-label{font-size:12.5px}
 table{display:block;overflow-x:auto}
 .glance{grid-template-columns:repeat(2,minmax(0,1fr))}
}
@media print{
 @page{margin:14mm}
 body{background:#fff;max-width:none;padding:0;font-size:11.5pt}
 .read-progress,.toc,.print-btn{display:none!important}
 .cover{border-top-width:4px;break-after:page}
 .card{box-shadow:none;break-inside:avoid;margin:10px 0;padding:16px}
 .reveal{opacity:1!important;transform:none!important}
 .bar-fill{animation:none;transform:none}
 .chart-col{animation:none;transform:none}
 a{color:inherit}
}
`;

/** Цепочка шагов: «1 SEO-аналитик → 2 Брифёр». */
export function reportChain(steps: string[]): string {
  if (!steps.length) return "";
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  return `<div class="chain">${steps
    .map((s, i) => `${i ? '<span class="arr">→</span>' : ""}<span class="step"><b>${i + 1}</b>${esc(s)}</span>`)
    .join("")}</div>`;
}

/** Крупные цифры отчёта: только реальные значения из данных. */
export function reportGlance(items: { value: number; label: string }[]): string {
  const shown = items.filter((i) => Number.isFinite(i.value) && i.value > 0);
  if (!shown.length) return "";
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  return `<div class="glance">${shown
    .map((i) => `<div class="glance-item"><span class="glance-num" data-count="${Math.round(i.value)}">0</span><span class="glance-label">${esc(i.label)}</span></div>`)
    .join("")}</div>`;
}

/** Горизонтальные бары с долей от целого: сравнение категорий (FT: magnitude). */
export function reportBars(stats: { label: string; value: number }[]): string {
  const total = stats.reduce((s, x) => s + Math.max(0, x.value), 0);
  if (!stats.length || total <= 0) return "";
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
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
  var reduce=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if(!reduce)d.querySelectorAll('[data-count]').forEach(function(el){
    var target=parseFloat(el.getAttribute('data-count'))||0,t0=null;
    function step(t){if(t0===null)t0=t;var p=Math.min(1,(t-t0)/650);el.textContent=String(Math.round(target*(1-Math.pow(1-p,3))));if(p<1)requestAnimationFrame(step);}
    requestAnimationFrame(step);
  });else d.querySelectorAll('[data-count]').forEach(function(el){el.textContent=el.getAttribute('data-count');});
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
      var el=h.nextElementSibling;
      while(el&&!/^H[234]$/.test(el.tagName)){
        if(el.tagName==='UL')el.querySelectorAll('li').forEach(function(li,i){
          li.classList.add('check-item');
          var cb=d.createElement('input');cb.type='checkbox';
          var id=h.textContent+'-'+(made.length)+'-'+i;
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
      var text=el.value;
      function ok(){var old=btn.textContent;btn.textContent='Скопировано';btn.classList.add('copied');setTimeout(function(){btn.textContent=old;btn.classList.remove('copied');},1600);}
      function fallback(){var ta=d.createElement('textarea');ta.value=text;ta.style.position='fixed';ta.style.opacity='0';d.body.appendChild(ta);ta.focus();ta.select();try{d.execCommand('copy');}catch(e){}ta.remove();ok();}
      if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(text).then(ok).catch(fallback);else fallback();
    });
  });
})();
`;
