import { useMemo, useState } from "react";
import type { ClientRow } from "./types";
import { deleteJson, haptic, putJson } from "./api";

interface Props { clients: ClientRow[]; isOwner: boolean; onChanged: () => void; onToast: (text: string, bad?: boolean) => void; }
const TONES = ["Деловой", "Дружелюбный", "Экспертный", "Коротко и по делу"];
function pluralThemes(n: number): string { return n === 1 ? "1 тема" : n < 5 ? `${n} темы` : `${n} тем`; }

export function ClientsScreen({ clients, isOwner, onChanged, onToast }: Props) {
  const [open, setOpen] = useState<ClientRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const groups = useMemo(() => {
    const map = new Map<string, { key: string; name: string; clients: ClientRow[] }>();
    for (const c of clients) { const key = c.name.trim().toLowerCase(); const g = map.get(key) ?? { key, name: c.name, clients: [] }; g.clients.push(c); map.set(key, g); }
    const q = query.trim().toLowerCase();
    return [...map.values()].filter((g) => !q || g.clients.some((c) => `${c.name} ${c.business} ${c.region}`.toLowerCase().includes(q)));
  }, [clients, query]);
  const openClient = (c: ClientRow) => { haptic("tap"); setOpen({ ...c, tone: c.tone ?? "", notes: c.notes ?? "" }); };
  const save = async (c: ClientRow) => { setBusy(true); try { await putJson(`/api/clients/${c.thread_id}`, { name: c.name, business: c.business, region: c.region, tone: c.tone ?? "", notes: c.notes ?? "" }); haptic("ok"); onToast("Досье сохранено"); setOpen(null); onChanged(); } catch (e) { haptic("error"); onToast((e as Error).message, true); } finally { setBusy(false); } };
  const remove = async (c: ClientRow) => { if (!confirm(`Удалить досье «${c.name}»? История темы останется, досье — нет.`)) return; setBusy(true); try { await deleteJson(`/api/clients/${c.thread_id}`); haptic("ok"); onToast("Досье удалено"); setOpen(null); onChanged(); } catch (e) { haptic("error"); onToast((e as Error).message, true); } finally { setBusy(false); } };
  const updated = open ? new Date(open.updated_at) : null;
  return <>
    <div className="page-head"><div><div className="eyebrow">Клиенты и темы</div><h2>Клиенты</h2><p>Каждый клиент — отдельная тема в группе. Досье помогает штату помнить бизнес и не спрашивать одно и то же.</p></div><span className="status-badge">{groups.length} клиентов</span></div>
    <div className="steps compact">
      <div className="step"><span className="step-num">1</span><span><b>Создайте тему</b><small>В группе штата, по одной на клиента.</small></span></div>
      <div className="step"><span className="step-num">2</span><span><b>Напишите /client</b><small>Тимлид соберёт досье из 5 вопросов.</small></span></div>
      <div className="step"><span className="step-num">3</span><span><b>Ставьте цели</b><small>Штат использует досье в каждой задаче темы.</small></span></div>
    </div>
    {clients.length > 3 && <label className="searchbox"><span aria-hidden="true">⌕</span><input aria-label="Поиск клиентов" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Поиск по клиентам…" />{query && <button aria-label="Очистить поиск" onClick={() => setQuery("")}>×</button>}</label>}
    {groups.length ? <div className="card-list">{groups.map((g) => { const businesses = [...new Set(g.clients.map((c) => c.business).filter(Boolean))]; const isOpen = expanded === g.key; return <div className="client-group" key={g.key}>
      <button className="client-head" onClick={() => { if (g.clients.length === 1) openClient(g.clients[0]); else { haptic("tap"); setExpanded(isOpen ? null : g.key); } }}>
        <span className="staff-avatar">{g.name.trim().slice(0, 1).toUpperCase()}</span>
        <span className="emp-copy"><b>{g.name}</b><small>{businesses.length === 1 ? businesses[0] : businesses.length > 1 ? "Несколько направлений — откройте список тем" : "Досье без описания бизнеса"}</small></span>
        <span className="staff-side"><span className="status-badge">{pluralThemes(g.clients.length)}</span><span className="chev">{g.clients.length === 1 ? "›" : isOpen ? "⌄" : "›"}</span></span>
      </button>
      {isOpen && g.clients.length > 1 && <div className="client-themes">{g.clients.map((c) => <button className="theme-row" key={c.thread_id} onClick={() => openClient(c)}><span><b>Тема в группе · {c.thread_id}</b><small>{c.business || "Без описания"}{c.region ? ` · ${c.region}` : ""}</small></span><span className="chev">›</span></button>)}</div>}
    </div>; })}</div> : <div className="empty"><b>Клиентов пока нет.</b><br />Создайте тему в группе штата и напишите в ней /client — Тимлид соберёт первое досье за минуту.</div>}
    {open && <div className="sheet-backdrop" onClick={() => setOpen(null)}><div className="sheet" onClick={(e) => e.stopPropagation()}>
      <h3>{open.name}</h3><div className="hint">Досье темы в группе. Правки сразу попадают в контекст сотрудников.{updated && !Number.isNaN(updated.getTime()) ? ` Обновлено: ${updated.toLocaleDateString("ru-RU")}.` : ""}</div>
      <label className="field"><span>Клиент</span><input value={open.name} disabled={!isOwner} placeholder="Название компании" onChange={(e) => setOpen({ ...open, name: e.target.value })} /><small className="field-hint">Так клиент будет называться в отчётах штата.</small></label>
      <label className="field"><span>Бизнес</span><input value={open.business} disabled={!isOwner} placeholder="Например: выездной автоэлектрик" onChange={(e) => setOpen({ ...open, business: e.target.value })} /><small className="field-hint">Чем занимается и что продаёт — одной фразой.</small></label>
      <label className="field"><span>Регион</span><input value={open.region} disabled={!isOwner} placeholder="Город или область" onChange={(e) => setOpen({ ...open, region: e.target.value })} /><small className="field-hint">Влияет на запросы и конкурентов в анализах.</small></label>
      <label className="field"><span>Тон общения</span><div className="tone-chips">{TONES.map((t) => <button key={t} type="button" className="chip-btn" aria-pressed={(open.tone ?? "") === t} disabled={!isOwner} onClick={() => setOpen({ ...open, tone: t })}>{t}</button>)}</div><input value={open.tone ?? ""} disabled={!isOwner} placeholder="Или свой вариант" onChange={(e) => setOpen({ ...open, tone: e.target.value })} /></label>
      <label className="field"><span>Заметки</span><textarea value={open.notes ?? ""} disabled={!isOwner} placeholder="Что важно помнить: услуги, цены, запреты, ссылки на сайт и соцсети…" onChange={(e) => setOpen({ ...open, notes: e.target.value })} /><small className="field-hint">Сотрудники учитывают заметки в каждой задаче этой темы.</small></label>
      {isOwner ? <div className="btnrow"><button className="btn" disabled={busy} onClick={() => void save(open)}>{busy ? "Сохраняю…" : "Сохранить"}</button><button className="btn danger" disabled={busy} onClick={() => void remove(open)}>Удалить</button><button className="btn ghost" onClick={() => setOpen(null)}>Отмена</button></div> : <div className="hint" style={{ marginTop: 12 }}>Менять досье может только владелец аккаунта. Если заметили неточность — напишите Тимлиду в теме клиента.</div>}
    </div></div>}
  </>;
}
