import { useCallback, useEffect, useState } from 'react';
import { getJson, haptic, loginWithCode, putJson } from '../shared/api';
import { Icon, type IconName } from '../shared/icons';
import { ActivityChart, UsageRing } from './ActivityChart';
import type { PersonalActivity } from '../shared/types';

interface Personal { used_today: number; limit: number; left: number; goal_limit: number; brief_limit: number; }
interface UserDash { name: string; personal: Personal | null; employees_count: number; }
interface Emp { id: string; username: string; title: string; does: string; command: string; }
interface Client { thread_id: number; name: string; business: string; region: string; tone?: string; }
interface UserSettings { display_name: string; appearance: 'system' | 'light' | 'dark'; language: 'ru' | 'en'; compact_mode: boolean; }
type Tab = 'home' | 'staff' | 'clients' | 'profile';

const EMP_META: Array<{ match: RegExp; icon: IconName; grad: string; result: string }> = [
  { match: /тимлид|lead|goal/i, icon: 'target', grad: 'g1', result: 'План работ по цели и собранный отчёт штата' },
  { match: /бриф|brief/i, icon: 'pen', grad: 'g2', result: 'Готовое ТЗ копирайтеру: структура, ключи и требования' },
  { match: /seo|аналит|analyze/i, icon: 'search', grad: 'g3', result: 'Разбор конкурента: мета, заголовки и точки роста' },
  { match: /кластер|cluster/i, icon: 'layers', grad: 'g4', result: 'Кластеры ключей по интенту и структура страниц' },
];
function empMeta(e: Emp) {
  return EMP_META.find((m) => m.match.test(e.id + ' ' + e.title + ' ' + e.command)) ?? { icon: 'spark' as IconName, grad: 'g1', result: e.does };
}
function clientSubtitle(c: Client): string {
  if (c.business && c.business !== c.name) return c.business;
  if (c.tone && c.tone !== c.name) return c.tone;
  return 'Досье нужно уточнить';
}
function clientRegion(c: Client): string {
  return c.region && c.region !== c.name ? c.region : '';
}

function Login(props: { onDone: () => void }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const submit = async () => {
    setBusy(true);
    const problem = await loginWithCode(code);
    setBusy(false);
    if (problem) { setErr(problem); haptic('error'); return; }
    haptic('ok');
    props.onDone();
  };
  return (
    <div className='app'>
      <div className='login'>
        <h1>Пульт</h1>
        <p>Отправь Тимлиду команду <b>/pult</b> — он пришлёт код входа. Код живёт 10 минут и срабатывает один раз.</p>
        <label className='field'>
          <input value={code} onChange={(e) => setCode(e.target.value)} placeholder='ABCD-2345' autoComplete='off' autoCapitalize='characters' spellCheck={false} onKeyDown={(e) => { if (e.key === 'Enter') void submit(); }} />
        </label>
        {err ? <div className='errorbox'>{err}</div> : null}
        <button className='btn' disabled={busy || code.trim().length < 4} onClick={() => void submit()}>{busy ? 'Проверяю…' : 'Войти'}</button>
      </div>
    </div>
  );
}

export function App(props: { authed: boolean }) {
  const [isAuthed, setAuthed] = useState(props.authed);
  const [tab, setTab] = useState<Tab>('home');
  const [dash, setDash] = useState<UserDash | null>(null);
  const [employees, setEmployees] = useState<Emp[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [query, setQuery] = useState('');
  const [clientQuery, setClientQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [openEmp, setOpenEmp] = useState('');
  const [openClient, setOpenClient] = useState<Client | null>(null);
  const [toast, setToast] = useState('');
  const [showGoal, setShowGoal] = useState(false);
  const [activity, setActivity] = useState<PersonalActivity | null>(null);
  const load = useCallback(async () => {
    try {
      const d = await getJson('/api/me/dashboard') as UserDash;
      const e = await getJson('/api/me/employees') as { employees: Emp[] };
      const c = await getJson('/api/me/clients') as { clients: Client[] };
      const s = await getJson('/api/me/settings') as { settings: UserSettings };
      setDash(d);
      setEmployees(e.employees);
      setClients(c.clients);
      setSettings(s.settings);
      try { setActivity(await getJson('/api/me/activity?days=7') as PersonalActivity); } catch { setActivity(null); }
    } catch (err) {
      setToast((err as Error).message);
    }
  }, []);
  useEffect(() => { if (isAuthed) void load(); }, [isAuthed, load]);
  if (!isAuthed) return <Login onDone={() => setAuthed(true)} />;
  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); setToast('Скопировано: ' + text); haptic('ok'); } catch { setToast(text); }
  };
  const personal = dash ? dash.personal : null;
  const used = personal ? personal.used_today : 0;
  const limit = personal ? personal.limit : 0;
  const filtered = employees.filter((e) => (e.title + ' ' + e.does).toLowerCase().includes(query.toLowerCase()));
  const clientGroups = (() => {
    const map = new Map<string, Client[]>();
    for (const c of clients) {
      const key = [c.name, c.business, c.region].map((s) => s.trim().toLowerCase()).join('|');
      map.set(key, [...(map.get(key) ?? []), c]);
    }
    return [...map.values()].map((g) => ({ client: g[0], count: g.length }));
  })();
  const visibleClients = clientGroups.filter(({ client: c }) => (c.name + ' ' + c.business + ' ' + c.region).toLowerCase().includes(clientQuery.toLowerCase()));
  const onboardDone = [clients.length > 0, clients.some((c) => c.business && c.business !== c.name), used > 0].filter(Boolean).length;
  const saveSettings = async () => {
    if (!settings || saving) return;
    setSaving(true);
    try { await putJson('/api/me/settings', settings); setToast('Настройки сохранены'); haptic('ok'); } catch (err) { setToast((err as Error).message); haptic('error'); } finally { setSaving(false); }
  };
  return (
    <div className='app'>
      <header className='topbar'>
        <div className='topbar-title'><span className='logo-mark'><Icon name='bolt' size={17} /></span><span><b>Нейро-штат</b><small>Пульт</small></span></div>
        <button className='iconbtn' aria-label='Обновить' onClick={() => { haptic('tap'); void load(); }}><Icon name='refresh' /></button>
      </header>
      <main className='page'>
        {tab === 'home' ? (
          <div>
            <section className='hero'>
              <div className='hero-row'>
                <div>
                  <h2>Привет{dash && dash.name ? ', ' + dash.name : ''}</h2>
                  <p className='hint'>Что нужно сделать? Выбери действие — штат сделает остальное.</p>
                  <p className='hero-status'>Сегодня использовано {used} из {limit <= 0 ? 'без лимита' : String(limit)} запросов</p>
                  <div className='progress-track'><span style={{ width: (limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0) + '%' }} /></div>
                </div>
                <UsageRing used={used} limit={limit} />
              </div>
            </section>
            <div className='stats-row'>
              <div className='stat-card'><span className='stat-num'>{activity ? activity.total_messages : '—'}</span><span className='stat-label'>команд за 7 дней</span></div>
              <div className='stat-card'><span className='stat-num'>{activity ? activity.active_days : '—'}</span><span className='stat-label'>активных дней</span></div>
              <div className='stat-card'><span className='stat-num'>{clientGroups.length}</span><span className='stat-label'>клиентов</span></div>
            </div>
            <ActivityChart data={activity} />
            <div className='action-grid'>
              <button className='action-btn primary' onClick={() => { haptic('tap'); setShowGoal(!showGoal); }}><span className='action-icon'><Icon name='target' /></span><span className='action-copy'><b>Поставить цель</b><small>Например: больше заявок с сайта</small></span><span className='chev'><Icon name='chevron' size={18} /></span></button>
              <button className='action-btn' onClick={() => { haptic('tap'); setTab('clients'); }}><span className='action-icon'><Icon name='folder' /></span><span className='action-copy'><b>Мои клиенты</b><small>{clientGroups.length ? String(clientGroups.length) + ' в списке' : 'Пока пусто'}</small></span><span className='chev'><Icon name='chevron' size={18} /></span></button>
              <button className='action-btn' onClick={() => { haptic('tap'); setTab('staff'); }}><span className='action-icon'><Icon name='team' /></span><span className='action-copy'><b>Что умеет штат</b><small>{employees.length} сотрудника</small></span><span className='chev'><Icon name='chevron' size={18} /></span></button>
            </div>
            {employees.length ? (
              <button className='team-strip' onClick={() => { haptic('tap'); setTab('staff'); }}>
                <span className='team-avatars'>{employees.slice(0, 4).map((e) => { const m = empMeta(e); return <span key={e.id} className={'mini-avatar ' + m.grad}><Icon name={m.icon} size={15} /></span>; })}</span>
                <span className='team-copy'><b>Команда на связи</b><small>{employees.length} сотрудника готовы к задачам</small></span>
                <span className='live-dot' aria-hidden='true' />
              </button>
            ) : null}
            {showGoal ? <div className='goal-card'><b>Напиши Тимлиду в теме клиента:</b><code>/goal увеличить заявки с сайта</code><button className='btn' onClick={() => void copy('/goal увеличить заявки с сайта')}>Скопировать пример</button><p className='hint'>Тимлид разложит цель на задачи и вернётся с результатом.</p></div> : null}
            {onboardDone < 3 ? (
              <div className='onboard'>
                <div className='onboard-head'><b>Старт со штатом</b><span>{onboardDone} из 3</span></div>
                <div className='progress-track'><span style={{ width: (onboardDone / 3) * 100 + '%' }} /></div>
                <div className='steps'>
                  <div className={'step' + (clients.length > 0 ? ' done' : '')}><span className='step-num'>{clients.length > 0 ? <Icon name='check' size={15} /> : '1'}</span><span><b>Создай тему в группе</b><small>Одна тема — один клиент.</small></span></div>
                  <div className={'step' + (clients.some((c) => c.business && c.business !== c.name) ? ' done' : '')}><span className='step-num'>{clients.some((c) => c.business && c.business !== c.name) ? <Icon name='check' size={15} /> : '2'}</span><span><b>Напиши /client</b><small>Три коротких вопроса — или одной строкой: /client Название — услуги.</small></span></div>
                  <div className={'step' + (used > 0 ? ' done' : '')}><span className='step-num'>{used > 0 ? <Icon name='check' size={15} /> : '3'}</span><span><b>Поставь цель</b><small>Штат начнёт работу сразу.</small></span></div>
                </div>
              </div>
            ) : <div className='intro-card'><b>Штат в работе.</b><p className='hint'>Новые цели — кнопкой выше, сотрудники и клиенты — внизу экрана.</p></div>}
          </div>
        ) : null}
        {tab === 'staff' ? (
          <div>
            <h2>Сотрудники</h2>
            <p className='hint'>Команда, которая делает маркетинг за тебя. Нажми на карточку — покажу, что получишь и с чего начать.</p>
            <input className='search' value={query} onChange={(e) => setQuery(e.target.value)} placeholder='Поиск по сотрудникам…' />
            <div className='card-list'>
              {filtered.map((e, i) => {
                const m = empMeta(e);
                const open = openEmp === e.id;
                return (
                  <div className={'emp-card' + (open ? ' open' : '')} key={e.id} style={{ animationDelay: i * 70 + 'ms' }}>
                    <button className='emp-row' aria-expanded={open} onClick={() => { haptic('tap'); setOpenEmp(open ? '' : e.id); }}>
                      <span className={'staff-avatar ' + m.grad}><Icon name={m.icon} size={22} /></span>
                      <span className='emp-copy'><b>{e.title}</b><small>{e.does}</small></span>
                      <span className='cmd-chip'>{e.command.split(' ')[0]}</span>
                      <span className='chev'><Icon name='chevron' size={18} /></span>
                    </button>
                    {open ? (
                      <div className='emp-detail'>
                        <p className='result-line'><Icon name='check' size={16} /><span><b>Что получишь:</b> {m.result}</span></p>
                        <div className='cmd-box'><code>{e.command}</code><button className='copy-btn' onClick={() => void copy(e.command.split(',')[0].trim())}><Icon name='copy' size={15} /> Копировать</button></div>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
            {filtered.length === 0 ? <div className='empty'>Никого не нашлось по этому запросу.</div> : null}
          </div>
        ) : null}
        {tab === 'clients' ? (
          <div>
            <h2>Мои клиенты</h2>
            <p className='hint'>Клиент — это тема в группе. Досье помогает штату помнить, чем занимается клиент.</p>
            {clients.length > 3 ? <input className='search' value={clientQuery} onChange={(e) => setClientQuery(e.target.value)} placeholder='Поиск по клиентам…' /> : null}
            {clients.length === 0 ? <div className='empty'>Пока нет клиентов. Создай тему в группе и напиши /client — Тимлид соберёт досье.</div> : visibleClients.length === 0 ? <div className='empty'>Никого не нашлось по этому запросу.</div> : (
              <div className='card-list'>
                {visibleClients.map(({ client: c, count }, i) => (
                  <button className='emp-row client-row' key={c.thread_id} style={{ animationDelay: i * 60 + 'ms' }} onClick={() => { haptic('tap'); setOpenClient(c); }}>
                    <span className={'staff-avatar g' + ((i % 4) + 1)}>{c.name.slice(0, 1)}</span>
                    <span className='emp-copy'><b>{c.name}</b><small>{clientSubtitle(c)}</small>{clientRegion(c) || count > 1 ? <span className='chip-row'>{clientRegion(c) ? <span className='meta-chip'>{clientRegion(c)}</span> : null}{count > 1 ? <span className='meta-chip warn'>{count} тем с одинаковым досье</span> : null}</span> : null}</span>
                    <span className='chev'><Icon name='chevron' size={18} /></span>
                  </button>
                ))}
              </div>
            )}
            {openClient ? (
              <div className='sheet' onClick={() => setOpenClient(null)}>
                <div className='sheet-card' onClick={(e) => e.stopPropagation()}>
                  <div className='sheet-head'>
                    <span className='staff-avatar g1'>{openClient.name.slice(0, 1)}</span>
                    <span><h3>{openClient.name}</h3><small>{clientSubtitle(openClient)}</small></span>
                    <button className='iconbtn' aria-label='Закрыть' onClick={() => setOpenClient(null)}><Icon name='close' size={18} /></button>
                  </div>
                  <dl className='dossier'>
                    <div><dt>Чем занимается:</dt><dd>{openClient.business && openClient.business !== openClient.name ? openClient.business : 'не указано'}</dd></div>
                    <div><dt>Регион:</dt><dd>{clientRegion(openClient) || 'не указан'}</dd></div>
                    {openClient.tone ? <div><dt>Тон общения:</dt><dd>{openClient.tone}</dd></div> : null}
                  </dl>
                  <p className='hint'>Досье меняет владелец. Заметил неточность — напиши Тимлиду в теме клиента.</p>
                  <div className='sheet-actions'>
                    <button className='btn' onClick={() => void copy('/goal увеличить заявки с сайта')}><Icon name='target' size={17} /> Скопировать цель</button>
                    <button className='btn ghost' onClick={() => setOpenClient(null)}>Закрыть</button>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
        {tab === 'profile' ? (
          <div>
            <h2>Мои настройки</h2>
            <div className='profile-hero'><span className='staff-avatar g1'>{(settings?.display_name || dash?.name || 'П').slice(0, 1)}</span><span><b>{settings?.display_name || dash?.name || 'Пользователь'}</b><small>Пульт штата · {employees.length} сотрудника</small></span></div>
            {settings ? (
              <div>
                <label className='field'><span>Как к тебе обращаться</span><input value={settings.display_name} onChange={(e) => setSettings({ ...settings, display_name: e.target.value })} /></label>
                <label className='field'><span>Оформление</span><select value={settings.appearance} onChange={(e) => setSettings({ ...settings, appearance: e.target.value as UserSettings['appearance'] })}><option value='system'>Как в Telegram</option><option value='light'>Светлое</option><option value='dark'>Тёмное</option></select></label>
                <label className='field'><span>Язык интерфейса</span><select value={settings.language} onChange={(e) => setSettings({ ...settings, language: e.target.value as UserSettings['language'] })}><option value='ru'>Русский</option><option value='en'>English</option></select></label>
                <label className='field'><span>Компактный режим списков</span><select value={settings.compact_mode ? 'on' : 'off'} onChange={(e) => setSettings({ ...settings, compact_mode: e.target.value === 'on' })}><option value='off'>Обычные списки</option><option value='on'>Компактные</option></select></label>
                <button className='btn' disabled={saving} onClick={() => void saveSettings()}>{saving ? 'Сохраняю…' : 'Сохранить'}</button>
              </div>
            ) : <div className='empty'>Загружаю настройки…</div>}
            <div className='intro-card'><b>Доступ и лимиты</b><p className='hint'>Лимиты запросов и доступ к штату задаёт владелец проекта. Если нужно больше запросов — напиши Тимлиду в группе.</p></div>
          </div>
        ) : null}
      </main>
      {toast ? <div className='toast' onClick={() => setToast('')}>{toast}</div> : null}
      <nav className='tabbar'>
        <button aria-selected={tab === 'home'} onClick={() => { haptic('tap'); setTab('home'); }}><span className='tab-icon'><Icon name='home' /></span><span className='tab-label'>Главная</span></button>
        <button aria-selected={tab === 'staff'} onClick={() => { haptic('tap'); setTab('staff'); }}><span className='tab-icon'><Icon name='team' /></span><span className='tab-label'>Штат</span></button>
        <button aria-selected={tab === 'clients'} onClick={() => { haptic('tap'); setTab('clients'); }}><span className='tab-icon'><Icon name='folder' /></span><span className='tab-label'>Клиенты</span></button>
        <button aria-selected={tab === 'profile'} onClick={() => { haptic('tap'); setTab('profile'); }}><span className='tab-icon'><Icon name='user' /></span><span className='tab-label'>Профиль</span></button>
      </nav>
    </div>
  );
}
