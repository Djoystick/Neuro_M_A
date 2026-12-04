import { useMemo, useState } from "react";
import type { Dashboard, Employee, Usage } from "./types";
import { haptic } from "./api";
import { Icon } from "./icons";

type TabId = "overview" | "staff" | "clients" | "usage" | "settings" | "admin";
const SLOT_LABELS: Record<string, string> = { orchestration: "Управление", research: "Исследование", writing: "Тексты", editing: "Редактирование", reporting: "Отчёты" };
const BOT_INFO: Record<string, { title: string; does: string; example: string }> = {
  NeuroMarketLeadBot: { title: "Тимлид", does: "Принимает цель и раздаёт задачи сотрудникам", example: "/goal увеличить заявки с сайта" },
  Briefsz_Bot: { title: "Брифёр", does: "Готовит ТЗ копирайтеру по теме или товару", example: "/brief лендинг для стоматологии" },
  SeoAna1ystBot: { title: "SEO-аналитик", does: "Разбирает страницы конкурентов и находит слабые места", example: "/analyze https://конкурент.ru" },
  C1usterBot: { title: "Кластеризатор", does: "Группирует запросы по смыслу и предлагает структуру страниц", example: "/cluster ключи для автоэлектрика" },
};
function num(n: number): string { return n.toLocaleString("ru-RU"); }
function botInfo(username: string, role: string) { return BOT_INFO[username] ?? { title: username, does: role, example: "" }; }
function Section({ title, note }: { title: string; note?: string }) { return <div className="section-head"><h2 className="sec">{title}</h2>{note && <span className="section-note">{note}</span>}</div>; }

export function Overview({ d, onGo }: { d: Dashboard; onGo?: (t: TabId) => void }) {
  if (d.scope === "user") {
    const p = d.personal;
    const used = p?.used_today ?? 0;
    const limit = p?.limit ?? 0;
    const left = p?.left ?? 0;
    const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
    return <>
      <div className="page-head"><div><h2>Что делает ваш штат</h2><p>Поставьте цель — сотрудники сами разберут задачу по ролям.</p></div></div>
      <div className="today-card">
        <div className="today-top"><span>Сегодня</span><b>{limit > 0 ? `${used} из ${limit}` : `${used} запросов`}</b></div>
        {limit > 0 && <div className="progress-track"><span style={{ width: `${pct}%` }} /></div>}
        <p>{limit > 0 ? `Осталось запросов: ${left}. Целей /goal — до ${p?.goal_limit ?? 0} в сутки, брифов — до ${p?.brief_limit ?? 0}.` : "Дневного лимита на запросы нет."}</p>
      </div>
      <div className="quick-grid">
        <button className="quick-btn" onClick={() => onGo?.("staff")}><Icon name="team" /><span>Сотрудники</span><small>кто что умеет</small></button>
        <button className="quick-btn" onClick={() => onGo?.("clients")}><Icon name="folder" /><span>Клиенты</span><small>темы и досье</small></button>
      </div>
      <Section title="С чего начать" />
      <div className="steps">
        <div className="step"><span className="step-num">1</span><span><b>Создайте тему клиента</b><small>В группе штата: одна тема — один клиент.</small></span></div>
        <div className="step"><span className="step-num">2</span><span><b>Напишите /client</b><small>Тимлид задаст 5 вопросов и соберёт досье.</small></span></div>
        <div className="step"><span className="step-num">3</span><span><b>Поставьте цель /goal</b><small>Например: «увеличить звонки с сайта».</small></span></div>
      </div>
      <Section title="Ваши сотрудники" note="подробнее — во вкладке «Штат»" />
      <div className="card-list">
        {d.bots.map((bot) => { const info = botInfo(bot.username, bot.role); return <button className="emp-row" key={bot.id} onClick={() => onGo?.("staff")}><span className="staff-avatar">{info.title.slice(0, 1)}</span><span className="emp-copy"><b>{info.title}</b><small>{info.does}</small>{info.example && <code>{info.example}</code>}</span><span className="chev">›</span></button>; })}
      </div>
      <div className="intro-card"><b>Как устроена работа</b><p>Штат работает в темах группы. История и досье каждого клиента не смешиваются с другими, поэтому сотрудникам не нужно заново объяснять контекст.</p></div>
    </>;
  }
  const models = d.models.map((line) => { const m = line.match(/^(.+?)\s*→\s*(.+?)\s*@.*\[(ok|down)\]$/); return m ? { slot: m[1], model: m[2], ok: m[3] === "ok" } : { slot: "", model: line, ok: false }; });
  const bySlot = new Map<string, typeof models>();
  for (const m of models) { const arr = bySlot.get(m.slot) ?? []; arr.push(m); bySlot.set(m.slot, arr); }
  const downCount = models.filter((m) => !m.ok).length;
  const used = d.limits.global_used; const total = d.limits.global_limit;
  const pct = total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0;
  return <>
    <div className="page-head"><div><div className="eyebrow">Панель владельца</div><h2>Состояние штата</h2><p>Ключевые показатели и последние действия.</p></div><span className={downCount ? "status-badge warn" : "status-badge"}><span className={downCount ? "dot down" : "dot"} />{downCount ? `Недоступно моделей: ${downCount}` : "Работает"}</span></div>
    <div className="hero">
      <div><b>{num(d.usage_today.total)}</b><span>токенов сегодня</span></div>
      <div><b>{num(d.usage_today.calls)}</b><span>вызовов моделей</span></div>
      <div><b>{num(d.clients.length)}</b><span>досье клиентов</span></div>
      <div><b>{num(d.bots.length)}</b><span>сотрудников онлайн</span></div>
    </div>
    <Section title="Общий бюджет" note={`${pct}% использовано`} />
    <div className="budget-card"><div className="budget-top"><span>Запросы штата за сегодня</span><b>{num(used)} <small>/ {num(total)}</small></b></div><div className="budget-track"><span style={{ width: `${pct}%` }} /></div><div className="budget-bottom"><span>Лимит обновится в начале суток</span><span>{Math.max(0, total - used)} осталось</span></div></div>
    <Section title="Сотрудники" note={`${d.bots.length} в штате`} />
    <div className="card-list">{d.bots.map((bot) => { const info = botInfo(bot.username, bot.role); return <div className="row" key={bot.id}><span><b className="row-title">{info.title}</b><span className="row-subtitle">@{bot.username} · {bot.commands.map((c) => `/${c}`).join(" · ")}</span></span><span className="status-badge"><span className="dot" />Активен</span></div>; })}</div>
    <Section title="Модели штата" note="только владелец" />
    {models.length ? <div className="card-list">{[...bySlot.entries()].map(([slot, arr]) => <div className="model-group" key={slot}><div className="model-group-head"><b>{SLOT_LABELS[slot] ?? slot}</b><span>{arr.filter((x) => x.ok).length}/{arr.length} отвечают</span></div><div className="model-chips">{arr.map((m, i) => <span className="model-chip" key={`${m.model}-${i}`}><span className={m.ok ? "dot" : "dot down"} />{m.model}</span>)}</div></div>)}</div> : <div className="empty">В реестре пока нет моделей.</div>}
    <Section title="Последние задачи" note={`${d.recent_tasks.length} последних`} />
    {d.recent_tasks.length ? <div className="card-list">{d.recent_tasks.map((t, i) => <div className="row" key={`${t.thread_id}-${i}`}><span><b className="row-title">{t.client ?? `Тема ${t.thread_id}`}</b><span className="row-subtitle">{t.text.length > 100 ? `${t.text.slice(0, 100)}…` : t.text}</span></span><span className="row-trailing">›</span></div>)}</div> : <div className="empty">Пока нет задач. Первый результат можно получить командой /goal в теме клиента.</div>}
    <details className="system-details"><summary>Система и версия</summary><div className="card-list"><div className="row"><span className="k">Версия</span><span className="v">{d.version} · {d.commit}</span></div><div className="row"><span className="k">Запущен</span><span className="v">{new Date(d.started_at).toLocaleString("ru-RU")}</span></div><div className="row"><span className="k">Лимит на человека</span><span className="v">{d.limits.free_user_daily ? `${d.limits.free_user_daily} / сутки` : "без лимита"}</span></div></div></details>
  </>;
}

export function Staff({ employees }: { employees: Employee[] }) {
  const [open, setOpen] = useState<Employee | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "free" | "paid">("all");
  const [copied, setCopied] = useState(false);
  const filtered = useMemo(() => employees.filter((e) => (filter === "all" || e.tier === filter) && `${e.title} ${e.does} ${e.command} ${e.username}`.toLowerCase().includes(query.trim().toLowerCase())), [employees, query, filter]);
  const copyCommand = async (cmd: string) => { try { await navigator.clipboard.writeText(cmd); setCopied(true); haptic("ok"); } catch { setCopied(false); } };
  return <>
    <div className="page-head"><div><div className="eyebrow">Команда</div><h2>Сотрудники</h2><p>Нажмите на сотрудника, чтобы увидеть пример запроса.</p></div><span className="status-badge">{employees.length} всего</span></div>
    <label className="searchbox"><span aria-hidden="true">⌕</span><input aria-label="Поиск сотрудников" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Поиск по сотрудникам…" />{query && <button aria-label="Очистить поиск" onClick={() => setQuery("")}>×</button>}</label>
    <div className="filter-chips">{(["all", "free", "paid"] as const).map((f) => <button key={f} className="chip-btn" aria-pressed={filter === f} onClick={() => { haptic("tap"); setFilter(f); }}>{f === "all" ? "Все" : f === "free" ? "Входят в штат" : "Платные"}</button>)}</div>
    <div className="card-list staff-list">
      {filtered.map((e) => <button className="staff-card" key={e.id} onClick={() => { haptic("tap"); setCopied(false); setOpen(e); }}>
        <span className="staff-avatar" aria-hidden="true">{e.title.trim().slice(0, 1).toUpperCase()}</span>
        <span className="staff-copy"><b>{e.title}</b><span>{e.does}</span><small>@{e.username} · {e.command} · {e.tier === "free" ? "входит в штат" : `$${e.price_usd}/мес`}</small></span>
        <span className="staff-side"><span className={e.available ? "status-badge" : "status-badge warn"}>{e.available ? "Доступен" : "Скоро"}</span><span className="chev">›</span></span>
      </button>)}
      {!filtered.length && <div className="empty">Ничего не найдено. Попробуйте другое слово или сбросьте фильтр.</div>}
    </div>
    {open && <div className="sheet-backdrop" onClick={() => setOpen(null)}><div className="sheet" onClick={(ev) => ev.stopPropagation()}>
      <div className="sheet-title-row"><span className="staff-avatar large">{open.title.trim().slice(0, 1).toUpperCase()}</span><div><h3>{open.title}</h3><div className="hint">@{open.username}</div></div></div>
      <p className="sheet-description">{open.does}</p>
      <div className="example-box"><span>Пример запроса</span><code>{BOT_INFO[open.username]?.example ?? `${open.command} …`}</code></div>
      <div className="detail-list"><div><span>Команда</span><b>{open.command}</b></div><div><span>Доступ</span><b>{open.available ? "Доступен сейчас" : "В разработке"}</b></div><div><span>Тариф</span><b>{open.tier === "free" ? "Входит в штат" : `$${open.price_usd} в месяц`}</b></div></div>
      <div className="btnrow"><button className="btn" onClick={() => void copyCommand(open.command)}>{copied ? "Команда скопирована" : "Скопировать команду"}</button><button className="btn ghost" onClick={() => setOpen(null)}>Закрыть</button></div>
    </div></div>}
  </>;
}

export function UsageScreen({ usage, days, onDays }: { usage: Usage; days: number; onDays: (d: number) => void }) {
  const maxTotal = Math.max(1, ...usage.rows.map((r) => r.total));
  const bySlot = new Map<string, Usage["rows"]>();
  for (const r of usage.rows) { const arr = bySlot.get(r.slot) ?? []; arr.push(r); bySlot.set(r.slot, arr); }
  return <>
    <div className="page-head"><div><div className="eyebrow">Аналитика владельца</div><h2>Расходы</h2><p>Использование моделей и кэша. Видно только вам.</p></div></div>
    <div className="seg">{[1, 7, 30].map((d) => <button key={d} aria-pressed={days === d} onClick={() => { haptic("tap"); onDays(d); }}>{d === 1 ? "24 часа" : `${d} дней`}</button>)}</div>
    <div className="hero"><div><b>{num(usage.totals.total)}</b><span>токенов</span></div><div><b>{num(usage.totals.calls)}</b><span>вызовов</span></div><div><b>{num(usage.totals.cache_hits)}</b><span>из кэша</span></div><div><b>{usage.totals.calls ? `${Math.round((usage.totals.cache_hits / usage.totals.calls) * 100)}%` : "—"}</b><span>доля кэша</span></div></div>
    <Section title="По задачам" note={`${usage.rows.length} записей`} />
    {usage.rows.length ? <div className="card-list">{[...bySlot.entries()].map(([slot, rows]) => <div className="model-group" key={slot}><div className="model-group-head"><b>{SLOT_LABELS[slot] ?? slot}</b><span>{num(rows.reduce((a, r) => a + r.total, 0))} токенов</span></div>{rows.map((r, i) => <div className="usage-row" key={`${r.model}-${i}`}><div className="usage-row-top"><b>{r.model}</b><span>{num(r.total)} · {num(r.calls)} вызовов</span></div><div className="usage-bar"><span style={{ width: `${Math.max(2, Math.round((r.total / maxTotal) * 100))}%` }} /></div></div>)}</div>)}</div> : <div className="empty">За этот период вызовов не было.</div>}
  </>;
}
