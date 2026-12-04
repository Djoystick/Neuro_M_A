import { useMemo, useState } from "react";
import type { Dashboard, Employee, Usage } from "./types";
import { haptic } from "./api";

function num(n: number): string { return n.toLocaleString("ru-RU"); }
function Section({ title, note }: { title: string; note?: string }) {
  return <div className="section-head"><h2 className="sec">{title}</h2>{note && <span className="section-note">{note}</span>}</div>;
}

export function Overview({ d }: { d: Dashboard }) {
  if (d.scope === "user") {
    return <>
      <div className="page-head"><div><div className="eyebrow">Ваш рабочий кабинет</div><h2>Добро пожаловать</h2><p>Личная активность и доступные возможности штата.</p></div></div>
      <div className="hero">
        <div><b>{d.personal?.used_today ?? 0}</b><span>ваших запросов сегодня</span></div>
        <div><b>{d.personal?.left === -1 ? "∞" : d.personal?.left ?? 0}</b><span>осталось на сегодня</span></div>
        <div><b>{num(d.bots.length)}</b><span>сотрудников в штате</span></div>
        <div><b>{d.personal?.goal_limit === 0 ? "∞" : d.personal?.goal_limit ?? 0}</b><span>целей /goal в сутки</span></div>
      </div>
      <Section title="Начать работу" note="2 шага" />
      <div className="card-list">
        <div className="row"><span><b className="row-title">1. Откройте тему клиента</b><span className="row-subtitle">Каждая тема в группе — отдельный клиент</span></span><span className="status-badge">Telegram</span></div>
        <div className="row"><span><b className="row-title">2. Напишите цель Тимлиду</b><span className="row-subtitle">Например: /goal увеличить звонки с сайта</span></span><span className="row-trailing">/goal&nbsp; ›</span></div>
      </div>
      <div className="empty" style={{ marginTop: 12 }}>Технические показатели и модели штатa не показываются в пользовательском кабинете.</div>
    </>;
  }

  const models = d.models.map((line) => {
    const m = line.match(/^(.+?)\s*→\s*(.+?)\s*@.*\[(ok|down)\]$/);
    return m ? { slot: m[1], model: m[2], ok: m[3] === "ok" } : { slot: "", model: line, ok: false };
  });
  const used = d.limits.global_used;
  const total = d.limits.global_limit;
  const pct = total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0;

  return <>
    <div className="page-head"><div><div className="eyebrow">Панель владельца</div><h2>Состояние штата</h2><p>Ключевые показатели и последние действия.</p></div><span className="status-badge"><span className="dot"/>Работает</span></div>
    <div className="hero">
      <div><b>{num(d.usage_today.total)}</b><span>токенов сегодня</span></div>
      <div><b>{num(d.usage_today.calls)}</b><span>вызовов моделей</span></div>
      <div><b>{num(d.clients.length)}</b><span>клиентов с досье</span></div>
      <div><b>{num(d.bots.length)}</b><span>сотрудников онлайн</span></div>
    </div>
    <Section title="Общий бюджет" note={`${pct}% использовано`} />
    <div className="budget-card">
      <div className="budget-top"><span>Запросы штата за сегодня</span><b>{num(used)} <small>/ {num(total)}</small></b></div>
      <div className="budget-track"><span style={{ width: `${pct}%` }}/></div>
      <div className="budget-bottom"><span>Лимит обновится в начале суток</span><span>{Math.max(0, total - used)} осталось</span></div>
    </div>
    <Section title="Сотрудники" note={`${d.bots.length} в штате`} />
    <div className="card-list">
      {d.bots.map((bot) => <div className="row" key={bot.id}>
        <span><b className="row-title">{bot.username}</b><span className="row-subtitle">{bot.role} · {bot.commands.map((c) => `/${c}`).join(" · ")}</span></span>
        <span className="status-badge"><span className="dot"/>Активен</span>
      </div>)}
    </div>
    <Section title="Модели штата" note="только владелец" />
    {models.length ? <div className="card-list">{models.map((m, i) => <div className="row" key={`${m.slot}-${m.model}-${i}`}>
      <span><b className="row-title">{m.model}</b><span className="row-subtitle">Слот {m.slot}</span></span>
      <span className={m.ok ? "status-badge" : "status-badge bad"}><span className={m.ok ? "dot" : "dot down"}/>{m.ok ? "Работает" : "Недоступна"}</span>
    </div>)}</div> : <div className="empty">В реестре пока нет моделей.</div>}
    <Section title="Последние задачи" note={`${d.recent_tasks.length} последних`} />
    {d.recent_tasks.length ? <div className="card-list">{d.recent_tasks.map((t, i) => <div className="row" key={`${t.thread_id}-${i}`}>
      <span><b className="row-title">{t.client ?? `Тема ${t.thread_id}`}</b><span className="row-subtitle">{t.text.length > 100 ? `${t.text.slice(0, 100)}…` : t.text}</span></span>
      <span className="row-trailing">›</span>
    </div>)}</div> : <div className="empty">Пока нет задач. Первый результат можно получить командой /goal в теме клиента.</div>}
    <Section title="Система" />
    <div className="card-list">
      <div className="row"><span className="k">Версия</span><span className="v">{d.version} · {d.commit}</span></div>
      <div className="row"><span className="k">Запущен</span><span className="v">{new Date(d.started_at).toLocaleString("ru-RU")}</span></div>
      <div className="row"><span className="k">Лимит на человека</span><span className="v">{d.limits.free_user_daily ? `${d.limits.free_user_daily} / сутки` : "без лимита"}</span></div>
    </div>
  </>;
}

export function Staff({ employees }: { employees: Employee[] }) {
  const [open, setOpen] = useState<Employee | null>(null);
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => employees.filter((e) => `${e.title} ${e.does} ${e.command}`.toLowerCase().includes(query.trim().toLowerCase())), [employees, query]);
  return <>
    <div className="page-head"><div><div className="eyebrow">Команда</div><h2>Сотрудники</h2><p>Выберите специалиста, чтобы узнать его задачи.</p></div><span className="status-badge">{employees.length} всего</span></div>
    <label className="searchbox"><span aria-hidden="true">⌕</span><input aria-label="Поиск сотрудников" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Поиск по сотрудникам…"/>{query && <button aria-label="Очистить поиск" onClick={() => setQuery("")}>×</button>}</label>
    <div className="card-list staff-list">
      {filtered.map((e) => <button className="staff-card" key={e.id} onClick={() => { haptic("tap"); setOpen(e); }}>
        <span className="staff-avatar" aria-hidden="true">{e.title.trim().slice(0,1).toUpperCase()}</span>
        <span className="staff-copy"><b>{e.title}</b><small>@{e.username} · {e.command}</small><span>{e.does}</span></span>
        <span className="staff-side"><span className={e.available ? "status-badge" : "status-badge warn"}>{e.available ? "Доступен" : "Позже"}</span><small>{e.tier === "free" ? "Бесплатно" : `$${e.price_usd}/мес`}</small></span>
      </button>)}
      {!filtered.length && <div className="empty">Ничего не найдено. Попробуйте другое слово.</div>}
    </div>
    {open && <div className="sheet-backdrop" onClick={() => setOpen(null)}><div className="sheet" onClick={(ev) => ev.stopPropagation()}>
      <div className="sheet-title-row"><span className="staff-avatar large">{open.title.trim().slice(0,1).toUpperCase()}</span><div><h3>{open.title}</h3><div className="hint">@{open.username} · роль {open.slot}</div></div></div>
      <p className="sheet-description">{open.does}</p>
      <div className="detail-list"><div><span>Команды</span><b>{open.command}</b></div><div><span>Доступ</span><b>{open.available ? "Доступен сейчас" : "В разработке"}</b></div><div><span>Тариф</span><b>{open.tier === "free" ? "В бесплатном штате" : `$${open.price_usd} в месяц`}</b></div></div>
      <div className="btnrow"><button className="btn ghost" onClick={() => setOpen(null)}>Закрыть</button></div>
    </div></div>}
  </>;
}

export function UsageScreen({ usage, days, onDays, personal, isOwner }: { usage: Usage; days: number; onDays: (d: number) => void; personal?: Dashboard["personal"]; isOwner: boolean }) {
  if (!isOwner) return <>
    <div className="page-head"><div><div className="eyebrow">Личный кабинет</div><h2>Моя активность</h2><p>Только ваши запросы и остаток дневного лимита.</p></div></div>
    <div className="hero"><div><b>{personal?.used_today ?? 0}</b><span>запросов сегодня</span></div><div><b>{personal?.left === -1 ? "∞" : personal?.left ?? 0}</b><span>осталось на сегодня</span></div></div>
    <div className="empty">Общая статистика проекта видна только владельцу.</div>
  </>;
  return <>
    <div className="page-head"><div><div className="eyebrow">Аналитика</div><h2>Расходы</h2><p>Использование моделей и кэша.</p></div></div>
    <div className="seg">{[1,7,30].map((d) => <button key={d} aria-pressed={days === d} onClick={() => { haptic("tap"); onDays(d); }}>{d === 1 ? "24 часа" : `${d} дней`}</button>)}</div>
    <div className="hero"><div><b>{num(usage.totals.total)}</b><span>токенов</span></div><div><b>{num(usage.totals.calls)}</b><span>вызовов</span></div><div><b>{num(usage.totals.cache_hits)}</b><span>из кэша</span></div><div><b>{usage.totals.calls ? `${Math.round((usage.totals.cache_hits / usage.totals.calls) * 100)}%` : "—"}</b><span>доля кэша</span></div></div>
    <Section title="По моделям" note={`${usage.rows.length} записей`} />
    {usage.rows.length ? <div className="card-list">{usage.rows.map((r, i) => <div className="row" key={`${r.slot}-${r.model}-${i}`}><span><b className="row-title">{r.model}</b><span className="row-subtitle">{r.slot}</span></span><span className="row-trailing">{num(r.total)} токенов · {num(r.calls)} вызовов</span></div>)}</div> : <div className="empty">За этот период вызовов не было.</div>}
  </>;
}
