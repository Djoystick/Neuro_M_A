import { useCallback, useEffect, useState } from 'react';
import { ApiError, deleteJson, getJson, haptic, postJson, putJson } from '../shared/api';
import { Icon } from '../shared/icons';
import { Overview } from './Overview';
import { ModelsPanel } from './ModelsPanel';
import { LicensesPanel } from './LicensesPanel';

type Tab = 'overview' | 'staff' | 'clients' | 'access' | 'system';
type SysTab = 'models' | 'limits' | 'integrations' | 'diag';
const LIMIT_GROUPS: Array<{ title: string; items: Array<[string, string]> }> = [
  { title: 'Запросы', items: [['free_user_daily', 'На человека в сутки'], ['global_daily_limit', 'Общий бюджет в сутки'], ['goal_per_day', 'Делегирований /goal в сутки'], ['brief_per_day', 'Брифов /brief в сутки']] },
  { title: 'Токены пользователя', items: [['user_tokens_daily', 'На аккаунт в сутки'], ['user_tokens_monthly', 'На аккаунт в месяц']] },
  { title: 'Токены агентства', items: [['global_tokens_daily', 'На всё агентство в сутки'], ['global_tokens_monthly', 'На всё агентство в месяц']] },
];

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'overview', label: 'Обзор' },
  { id: 'staff', label: 'Штат' },
  { id: 'clients', label: 'Клиенты' },
  { id: 'access', label: 'Доступ' },
  { id: 'system', label: 'Система' },
];
interface Dash { version: string; commit: string; started_at: string; bots: Array<{ id: string; username: string; role: string; commands: string[] }>; clients: ClientRow[]; recent_tasks: Array<{ thread_id: number; client: string | null; text: string; at: string }>; limits: { global_used: number; global_limit: number; free_user_daily: number; goal_per_day: number }; usage_today: { calls: number; total: number; cache_hits: number }; models: string[]; }
interface ClientRow { id?: number; account_id?: number; account_name?: string; chat_id?: number; thread_id: number; name: string; business: string; region: string; site?: string; contacts?: string; tone?: string; notes?: string; updated_at: string; }
interface Usage { days: number; rows: Array<{ slot: string; model: string; calls: number; total: number; cache_hits: number }>; totals: { calls: number; total: number; cache_hits: number }; series?: Array<{ day: string; calls: number; total: number }>; byProvider?: Array<{ provider: string | null; calls: number; total: number }>; bySlot?: Array<{ slot: string; calls: number; total: number; cache_hits: number }>; }
interface StaffEmp { id: string; role: string; slot: string; tools: string[]; permissions: string[]; budget_tokens_per_month: number; calls30: number; total30: number; persona: string; }
interface SlotMeta { slot: string; current: string | null; models: Array<{ model: string; provider: string }>; }
interface SettingsResp { settings: any; meta: { models: SlotMeta[]; cache_entries: number; owner_id: number; is_owner: boolean }; }
interface Diag { version: string; commit: string; started_at: string; bots: Array<{ id: string; username: string; role: string }>; access: { mode: string; allowed_chats: number; admin_count: number }; owner_id: number; }
const num = (n: number) => n.toLocaleString('ru-RU');
import { SLOT_LABELS } from '../shared/labels';

function Login(props: { onDone: () => void }) {
  return <div className='login'><h1>Управление</h1><p>Вход только для владельца. Открой админку кнопкой «Управление» у @AdmnSet_Bot — Telegram подписывает вход, код не нужен.</p><p className='hint'>Если открыл страницу напрямую в браузере — закрой её и зайди через бота.</p></div>;
}

export function App(props: { authed: boolean }) {
  const [isAuthed, setAuthed] = useState(props.authed);
  const [tab, setTab] = useState<Tab>('overview');
  const [sys, setSys] = useState<SysTab>('models');
  const [forbidden, setForbidden] = useState(false);
  const [dash, setDash] = useState<Dash | null>(null);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [days, setDays] = useState(7);
  const [settings, setSettings] = useState<SettingsResp | null>(null);
  const [local, setLocal] = useState<any>(null);
  const [diag, setDiag] = useState<Diag | null>(null);
  const [staff, setStaff] = useState<{ employees: StaffEmp[] } | null>(null);
  const [openClient, setOpenClient] = useState<ClientRow | null>(null);
  const [query, setQuery] = useState('');
  const [betaInput, setBetaInput] = useState('');
  const [chatInput, setChatInput] = useState('');
  const [info, setInfo] = useState<{ title: string; body: string } | null>(null);
  const [searchKey, setSearchKey] = useState('');
  const [searchState, setSearchState] = useState<{ serper: boolean; google: boolean; brave: boolean; engine: string } | null>(null);
  const [searchTest, setSearchTest] = useState<{ ok: boolean; engine: string; results: number; ms: number; error?: string } | null>(null);
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState('');
  const fail = (e: unknown) => { if (e instanceof ApiError && e.status === 403) { setForbidden(true); return; } setToast((e as Error).message); haptic('error'); };
  const loadDash = useCallback(async () => { try { setDash(await getJson('/api/admin/dashboard')); } catch (e) { fail(e); } }, []);
  const loadUsage = useCallback(async (d: number) => { try { setUsage(await getJson('/api/admin/usage?days=' + d)); } catch (e) { fail(e); } }, []);
  const loadSettings = useCallback(async () => { try { const s = await getJson('/api/admin/settings') as SettingsResp; setSettings(s); setLocal(JSON.parse(JSON.stringify(s.settings))); } catch (e) { fail(e); } }, []);
  const loadDiag = useCallback(async () => { try { setDiag(await getJson('/api/admin/diagnostics')); } catch (e) { fail(e); } }, []);
  const loadStaff = useCallback(async () => { try { setStaff(await getJson('/api/admin/staff')); } catch (e) { fail(e); } }, []);
  useEffect(() => { if (!isAuthed) return; void getJson('/api/admin/search/status').then(setSearchState).catch(() => {}); void loadDash(); void loadUsage(days); void loadSettings(); void loadDiag(); void loadStaff(); }, [isAuthed]);
  useEffect(() => { if (isAuthed) void loadUsage(days); }, [days]);
  // Тост живёт 6 с: иначе один 504 остаётся на экране и выглядит как новая ошибка.
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(''), 6000); return () => clearTimeout(t); }, [toast]);
  if (!isAuthed) return <div className='shell'><Login onDone={() => setAuthed(true)} /></div>;
  if (forbidden) return <div className='shell'><div className='forbidden'><h1>Доступ закрыт</h1><p>Админка доступна только владельцу проекта. Если вы пользователь штата — откройте пульт на главной странице, там ваш интерфейс.</p><a className='btn' href='/'>Открыть пульт</a></div></div>;
  const run = async (key: string, fn: () => Promise<void>, ok: string) => { setBusy(key); try { await fn(); setToast(ok); haptic('ok'); } catch (e) { fail(e); } finally { setBusy(''); } };
  const saveAccess = async (patch: { mode?: string; allowed_chats?: number[]; beta_users?: number[]; beta_message?: string }, ok: string) => {
    if (!local) return;
    const access = { ...local.access, ...patch };
    await putJson('/api/admin/settings', { access: { mode: access.mode, allowed_chats: access.allowed_chats, beta_users: access.beta_users, beta_message: access.beta_message } });
    setLocal({ ...local, access });
    setToast(ok); haptic('ok');
  };
  const clients = dash ? dash.clients.filter((c) => (c.name + ' ' + c.business).toLowerCase().includes(query.toLowerCase())) : [];
  return (
    <div className='shell'>
      <aside className='sidebar'><div className='brand'><b>Neuro_M_A</b><small>Управление · v{dash ? dash.version : '…'}</small></div><nav>{TABS.map((t) => <button key={t.id} aria-selected={tab === t.id} onClick={() => { haptic('tap'); setTab(t.id); }}>{t.label}</button>)}</nav><a className='to-user' href='/'>Пользовательский пульт →</a></aside>
      <div className='main'>
        <header className='topbar'><b>{TABS.find((t) => t.id === tab)?.label}</b><button className='iconbtn' aria-label='Обновить' onClick={() => { void loadDash(); void loadUsage(days); void loadSettings(); void loadDiag(); }}><Icon name='refresh' /></button></header>
        <nav className='mobile-nav'>{TABS.map((t) => <button key={t.id} aria-selected={tab === t.id} onClick={() => setTab(t.id)}>{t.label}</button>)}</nav>
        <main className='page'>
          {tab === 'overview' ? (dash ? <Overview dash={dash} usage={usage} days={days} setDays={setDays} /> : <div className='empty'>Загружаю…</div>) : null}
          {tab === 'staff' ? <StaffPanel slots={settings?.meta.models ?? null} employees={staff?.employees ?? null} overrides={local?.models?.overrides ?? {}} busy={busy === 'models'} onOverride={(slot, model) => setLocal({ ...local, models: { overrides: { ...(local.models?.overrides ?? {}), [slot]: model } } })} onSave={() => void run('models', async () => { await putJson('/api/admin/settings', { models: local.models }); await loadSettings(); }, 'Модели сохранены')} /> : null}
          {tab === 'clients' && <div><input className='search' value={query} onChange={(e) => setQuery(e.target.value)} placeholder='Поиск по клиентам и бизнесу…' /><div className='table'>{clients.map((c) => <button className='trow btnrow-left' key={c.id ?? c.thread_id} onClick={() => setOpenClient({ ...c })}><b>{c.name}</b><span>{c.business}</span><span className='muted'>{c.account_name ? c.account_name + ' · ' : ''}тема {c.thread_id}</span></button>)}</div>{clients.length === 0 ? <div className='empty'>Клиентов по запросу нет.</div> : null}{openClient ? <div className='sheet'><div className='sheet-card'><h3>Досье · тема {openClient.thread_id}</h3><label className='field'><span>Название</span><input value={openClient.name} onChange={(e) => setOpenClient({ ...openClient, name: e.target.value })} /></label><label className='field'><span>Бизнес</span><input value={openClient.business} onChange={(e) => setOpenClient({ ...openClient, business: e.target.value })} /></label><label className='field'><span>Регион</span><input value={openClient.region} onChange={(e) => setOpenClient({ ...openClient, region: e.target.value })} /></label><label className='field'><span>Сайт</span><input value={openClient.site ?? ''} onChange={(e) => setOpenClient({ ...openClient, site: e.target.value })} /></label><label className='field'><span>Контакты</span><input value={openClient.contacts ?? ''} onChange={(e) => setOpenClient({ ...openClient, contacts: e.target.value })} /></label><label className='field'><span>Тон</span><input value={openClient.tone ?? ''} onChange={(e) => setOpenClient({ ...openClient, tone: e.target.value })} /></label><label className='field'><span>Заметки владельца</span><textarea value={openClient.notes ?? ''} onChange={(e) => setOpenClient({ ...openClient, notes: e.target.value })} /></label><div className='btnrow'><button className='btn' disabled={busy === 'client'} onClick={() => void run('client', async () => { await putJson('/api/admin/clients/' + openClient.id, { name: openClient.name, business: openClient.business, region: openClient.region, site: openClient.site ?? '', contacts: openClient.contacts ?? '', tone: openClient.tone ?? '', notes: openClient.notes ?? '' }); setOpenClient(null); await loadDash(); }, 'Досье сохранено')}>Сохранить</button><button className='btn danger' disabled={busy === 'client'} onClick={() => { if (!confirm('Удалить досье темы ' + openClient.thread_id + '?')) return; void run('client', async () => { await deleteJson('/api/admin/clients/' + openClient.id); setOpenClient(null); await loadDash(); }, 'Досье удалено'); }}>Удалить</button><button className='btn ghost' onClick={() => setOpenClient(null)}>Отмена</button></div></div></div> : null}</div>}
          {tab === 'access' && (local ? <div>
            <section className='panel'><h3>Режим доступа <button className='iconbtn help' aria-label='Подробнее: Режим доступа' onClick={() => setInfo({ title: 'Режим доступа', body: '«Закрытая бета» пускает только тех, кто перечислен ниже и в группах. «Открыт всем» пускает любого — так работает публичная версия.' })}>?</button></h3><div className='segmented'>{[['allowlist', 'Закрытая бета'], ['open', 'Открыт всем']].map(([m, label]) => <button key={m} aria-pressed={local.access.mode === m} disabled={busy === 'access'} onClick={() => void run('access', async () => { await saveAccess({ mode: m }, 'Режим: ' + label); }, 'Режим сохранён')}>{label}</button>)}</div><label className='field'><span>Сообщение при отказе</span><input value={local.access.beta_message ?? ''} onChange={(e) => setLocal({ ...local, access: { ...local.access, beta_message: e.target.value } })} /></label><button className='btn ghost' disabled={busy === 'access'} onClick={() => void run('access', async () => { await saveAccess({ beta_message: local.access.beta_message ?? '' }, 'Сообщение сохранено'); }, 'Сообщение сохранено')}>Сохранить сообщение</button></section>
            <section className='panel'><h3>Личные доступы беты <span className='muted' style={{ fontSize: 11, marginLeft: 6 }}>{(local.access.beta_users ?? []).length || ''}</span> <button className='iconbtn help' aria-label='Подробнее: Личные доступы беты' onClick={() => setInfo({ title: 'Личные доступы беты', body: 'Человек получает доступ в личке и не видит админку. Его Telegram id можно узнать через @userinfobot: пусть напишет боту /start и пришлёт число.' })}>?</button></h3><div className='btnrow'><input className='search' inputMode='numeric' value={betaInput} onChange={(e) => setBetaInput(e.target.value)} placeholder='Telegram id, например 123456789' /><button className='btn' disabled={busy === 'access' || !betaInput.trim()} onClick={() => void run('access', async () => { const id = Number(betaInput.trim()); if (!Number.isInteger(id) || id <= 0) throw new Error('Нужен числовой Telegram id'); const list = Array.from(new Set([...(local.access.beta_users ?? []), id])); await saveAccess({ beta_users: list }, 'Доступ выдан: ' + id); setBetaInput(''); }, 'Доступ выдан')}>Добавить</button></div>{(local.access.beta_users ?? []).length ? <div className='access-list'>{(local.access.beta_users ?? []).map((id: number) => <div className='access-row' key={id}><code>{id}</code><button className='iconbtn' aria-label={'Убрать доступ ' + id} disabled={busy === 'access'} onClick={() => void run('access', async () => { await saveAccess({ beta_users: (local.access.beta_users ?? []).filter((x: number) => x !== id) }, 'Доступ отозван: ' + id); }, 'Доступ отозван')}>×</button></div>)}</div> : <div className='access-empty'>Пока никого — добавь первый id.</div>}</section>
            <section className='panel'><h3>Группы беты <button className='iconbtn help' aria-label='Подробнее: Группы беты' onClick={() => setInfo({ title: 'Группы беты', body: 'Группа целиком: команда, бот и его тема-проект. Добавь бота в группу, сделай администратором и вставь сюда id — у группы он отрицательный, например -1001234567890.' })}>?</button></h3><div className='btnrow'><input className='search' value={chatInput} onChange={(e) => setChatInput(e.target.value)} placeholder='id группы, например -1001234567890' /><button className='btn' disabled={busy === 'access' || !chatInput.trim()} onClick={() => void run('access', async () => { const id = Number(chatInput.trim()); if (!Number.isInteger(id)) throw new Error('Нужен числовой id группы'); const list = Array.from(new Set([...(local.access.allowed_chats ?? []), id])); await saveAccess({ allowed_chats: list }, 'Группа добавлена'); setChatInput(''); }, 'Группа добавлена')}>Добавить</button></div>{(local.access.allowed_chats ?? []).length ? <div className='access-list'>{(local.access.allowed_chats ?? []).map((id: number) => <div className='access-row' key={id}><code>{id}</code><button className='iconbtn' aria-label={'Убрать группу ' + id} disabled={busy === 'access'} onClick={() => void run('access', async () => { await saveAccess({ allowed_chats: (local.access.allowed_chats ?? []).filter((x: number) => x !== id) }, 'Группа убрана'); }, 'Группа убрана')}>×</button></div>)}</div> : <div className='access-empty'>Групп нет.</div>}</section>
            <p className='hint'>Администраторов в этом экране нет намеренно: {local.access.admin_count ?? 0} — меняются только на сервере.</p>
            <LicensesPanel onInfo={(title, body) => setInfo({ title, body })} />
          </div> : <div className='empty'>Загружаю доступы…</div>)}
          {tab === 'system' && sys === 'integrations' && <div>
            <section className='panel'><h3>Поиск в интернете <button className='iconbtn help' aria-label='Подробнее: Поиск в интернете' onClick={() => setInfo({ title: 'Поиск в интернете', body: 'Без поиска сотрудники видят только сайт клиента: ни конкурентов, ни выдачи Google. Ключ хранится в .env на сервере и наружу не отдаётся. Serper: 2500 запросов бесплатно, затем около $0.30 за 1000. Ключ берут на serper.dev через вход по Google.' })}>?</button></h3>
              <div className='table'>
                <div className='trow'><span>Serper</span><b>{searchState?.serper ? 'ключ есть' : 'нет ключа'}</b></div>
                <div className='trow'><span>Google Custom Search</span><b>{searchState?.google ? 'ключ есть' : 'нет ключа'}</b></div>
                <div className='trow'><span>Brave</span><b>{searchState?.brave ? 'ключ есть' : 'нет ключа'}</b></div>
                <div className='trow'><span>Сейчас работает</span><b>{searchState?.engine ?? '—'}</b></div>
              </div>
              <div className='btnrow'><input className='search' type='password' autoComplete='off' value={searchKey} onChange={(e) => setSearchKey(e.target.value)} placeholder='Ключ Serper (serper.dev → API key)' /><button className='btn' disabled={busy === 'search' || !searchKey.trim()} onClick={() => void run('search', async () => { const r = await postJson('/api/admin/search/key', { key: searchKey.trim() }) as { status: typeof searchState; test: typeof searchTest }; setSearchState(r.status); setSearchTest(r.test); setSearchKey(''); }, 'Ключ сохранён')}>{busy === 'search' ? 'Проверяю…' : 'Сохранить и проверить'}</button><button className='btn ghost' disabled={busy === 'search'} onClick={() => void run('search', async () => { const r = await postJson('/api/admin/search/test', {}) as { status: typeof searchState; test: typeof searchTest }; setSearchState(r.status); setSearchTest(r.test); }, 'Проверка выполнена')}>Проверить поиск</button></div>
              {searchTest ? <div className={searchTest.ok ? 'alert' : 'alert alert-warn'}>{searchTest.ok ? 'Найдено ' + searchTest.results + ' результатов за ' + searchTest.ms + ' мс · ' + searchTest.engine : 'Поиск не сработал: ' + (searchTest.error ?? 'нет результатов')}</div> : null}
              
            </section>
          </div>}
          {tab === 'system' ? <div className='segmented' role='group' aria-label='Раздел системы'>{([['models', 'Модели'], ['limits', 'Лимиты'], ['integrations', 'Интеграции'], ['diag', 'Диагностика']] as Array<[SysTab, string]>).map(([id, label]) => <button key={id} aria-pressed={sys === id} onClick={() => setSys(id)}>{label}</button>)}</div> : null}
          {tab === 'system' && sys === 'models' ? <ModelsPanel /> : null}
          {tab === 'system' && sys === 'limits' && (local && settings ? <div>
            <section className='panel'>
              <h3>Лимиты</h3>
              <p className='hint'>0 — без лимита. Общие для всех пользователей; тесты владельца не ограничиваются.</p>
              {LIMIT_GROUPS.map((g) => (
                <div className='limit-group' key={g.title}>
                  <h4>{g.title}</h4>
                  <div className='limits-grid'>
                    {g.items.map(([k, label]) => (
                      <label className='field' key={k}>
                        <span>{label}</span>
                        <input type='number' value={local.limits[k]} onChange={(e) => setLocal({ ...local, limits: { ...local.limits, [k]: Number(e.target.value) } })} />
                      </label>
                    ))}
                  </div>
                </div>
              ))}
              <button className='btn' disabled={busy === 'limits'} onClick={() => void run('limits', async () => { await putJson('/api/admin/settings', { limits: local.limits }); await loadSettings(); await loadDash(); }, 'Лимиты сохранены')}>Сохранить лимиты</button>
            </section>
            <section className='panel'><h3>Кэш ответов</h3><label className='field'><span>Срок жизни, часов (0 — не кэшировать)</span><input type='number' value={local.cache.ttl_hours} onChange={(e) => setLocal({ ...local, cache: { ...(local.cache ?? {}), ttl_hours: Number(e.target.value) } })} /></label><p className='hint'>Активных записей: {settings.meta.cache_entries}</p><div className='btnrow'><button className='btn' disabled={busy === 'cache'} onClick={() => void run('cache', async () => { await putJson('/api/admin/settings', { cache: local.cache }); await loadSettings(); }, 'TTL сохранён')}>Сохранить TTL</button><button className='btn ghost' disabled={busy === 'cacheclear'} onClick={() => void run('cacheclear', async () => { await postJson('/api/admin/cache/clear'); await loadSettings(); }, 'Кэш очищен')}>Очистить кэш</button></div></section>
            <section className='panel'><h3>Уведомления</h3><label className='field'><span>Ежедневный отчёт владельцу</span><select value={local.notify.daily_report ? 'on' : 'off'} onChange={(e) => setLocal({ ...local, notify: { ...local.notify, daily_report: e.target.value === 'on' } })}><option value='off'>Выключен</option><option value='on'>Включён</option></select></label><label className='field'><span>Время отчёта</span><input type='time' value={local.notify.time} onChange={(e) => setLocal({ ...local, notify: { ...local.notify, time: e.target.value } })} /></label><button className='btn' disabled={busy === 'notify'} onClick={() => void run('notify', async () => { await putJson('/api/admin/settings', { notify: local.notify }); await loadSettings(); }, 'Уведомления сохранены')}>Сохранить уведомления</button><p className='hint'>Отправка включается вместе с планировщиком; сейчас сохраняется настройка.</p></section>
            <section className='panel danger-zone'><h3>Сбросы</h3><div className='btnrow'><button className='btn danger' disabled={busy === 'resetday'} onClick={() => { if (!confirm('Сбросить счётчики дня?')) return; void run('resetday', async () => { await postJson('/api/admin/limits/reset'); await loadDash(); }, 'Счётчики дня сброшены'); }}>Сбросить счётчики дня</button><button className='btn ghost' disabled={busy === 'resetall'} onClick={() => { if (!confirm('Сбросить все настройки проекта к значениям по умолчанию?')) return; void run('resetall', async () => { await postJson('/api/admin/settings/reset'); await loadSettings(); await loadDash(); }, 'Настройки сброшены'); }}>Сбросить все настройки</button></div></section>
          </div> : <div className='empty'>Загружаю…</div>)}
          {tab === 'system' && sys === 'diag' && (diag ? <div className='status-list'><div className='status-item'><span className='dot ok' aria-hidden /><span className='trunc'>Версия {diag.version} · {diag.commit}</span><span className='muted'>{new Date(diag.started_at).toLocaleString('ru-RU')}</span></div><div className='status-item'><span className='dot ok' aria-hidden /><span className='trunc'>Владелец {diag.owner_id}</span><span className='muted'>{diag.access.mode} · чатов {diag.access.allowed_chats} · админов {diag.access.admin_count}</span></div>{diag.bots.map((b) => <div className='status-item' key={b.id}><span className='dot ok' aria-hidden /><span className='trunc'>{b.id}</span><span className='muted'>@{b.username} · {b.role}</span></div>)}<p className='hint'>Полная проверка ролей на проде: node deploy/verify-roles.mjs из каталога backend. Бэкапы перед деплоем лежат в /opt/neuro-army/backups/ на сервере.</p></div> : <div className='empty'>Загружаю…</div>)}
        </main>
      </div>
      {info ? <div className='sheet' onClick={() => setInfo(null)}><div className='sheet-card' onClick={(e) => e.stopPropagation()}><div className='sheet-head'><h3>{info.title}</h3><button className='iconbtn' aria-label='Закрыть' onClick={() => setInfo(null)}>×</button></div><p className='hint'>{info.body}</p><div className='btnrow'><button className='btn' onClick={() => setInfo(null)}>Понятно</button></div></div></div> : null}
      {toast ? <div className='toast' onClick={() => setToast('')}>{toast}</div> : null}
    </div>
  );
}
