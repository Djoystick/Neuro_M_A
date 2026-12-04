import { useCallback, useEffect, useState } from 'react';
import { getJson, haptic, loginWithCode, putJson } from '../shared/api';
import { Icon } from '../shared/icons';

interface Personal { used_today: number; limit: number; left: number; goal_limit: number; brief_limit: number; }
interface UserDash { name: string; personal: Personal | null; employees_count: number; }
interface Emp { id: string; username: string; title: string; does: string; command: string; }
interface Client { thread_id: number; name: string; business: string; region: string; tone?: string; }
interface UserSettings { display_name: string; appearance: 'system' | 'light' | 'dark'; language: 'ru' | 'en'; compact_mode: boolean; }
type Tab = 'home' | 'staff' | 'clients' | 'profile';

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
  const [openEmp, setOpenEmp] = useState('');
  const [openClient, setOpenClient] = useState<Client | null>(null);
  const [toast, setToast] = useState('');
  const [showGoal, setShowGoal] = useState(false);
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
  const saveSettings = async () => {
    if (!settings) return;
    try { await putJson('/api/me/settings', settings); setToast('Настройки сохранены'); haptic('ok'); } catch (err) { setToast((err as Error).message); haptic('error'); }
  };
  return (
    <div className='app'>
      <header className='topbar'>
        <div className='topbar-title'><b>Нейро-штат</b><small>Пульт</small></div>
        <button className='iconbtn' aria-label='Обновить' onClick={() => { haptic('tap'); void load(); }}><Icon name='refresh' /></button>
      </header>
      <main className='page'>
        {tab === 'home' ? (
          <div>
            <h2>Привет{dash && dash.name ? ', ' + dash.name : ''}</h2>
            <p className='hint'>Что нужно сделать? Выбери действие — штат сделает остальное.</p>
            <div className='statusline'>Сегодня использовано {used} из {limit <= 0 ? 'без лимита' : String(limit)} запросов</div>
            <div className='action-grid'>
              <button className='action-btn' onClick={() => { haptic('tap'); setShowGoal(!showGoal); }}><b>Поставить цель</b><small>Например: больше заявок с сайта</small></button>
              <button className='action-btn' onClick={() => { haptic('tap'); setTab('clients'); }}><b>Мои клиенты</b><small>{clients.length ? String(clients.length) + ' в списке' : 'Пока пусто'}</small></button>
              <button className='action-btn' onClick={() => { haptic('tap'); setTab('staff'); }}><b>Что умеет штат</b><small>{employees.length} сотрудника</small></button>
            </div>
            {showGoal ? <div className='goal-card'><b>Напиши Тимлиду в теме клиента:</b><code>/goal увеличить заявки с сайта</code><button className='btn' onClick={() => void copy('/goal увеличить заявки с сайта')}>Скопировать пример</button><p className='hint'>Тимлид разложит цель на задачи и вернётся с результатом.</p></div> : null}
            {used === 0 ? (
              <div className='steps'>
                <div className='step'><span className='step-num'>1</span><span><b>Создай тему в группе</b><small>Одна тема — один клиент.</small></span></div>
                <div className='step'><span className='step-num'>2</span><span><b>Напиши /client</b><small>Тимлид соберёт досье из пяти вопросов.</small></span></div>
                <div className='step'><span className='step-num'>3</span><span><b>Поставь цель</b><small>Штат начнёт работу сразу.</small></span></div>
              </div>
            ) : <div className='intro-card'><b>Вы уже начали сегодня.</b><p className='hint'>Новые цели — кнопкой выше, сотрудники и клиенты — внизу экрана.</p></div>}
          </div>
        ) : null}
        {tab === 'staff' ? (
          <div>
            <h2>Сотрудники</h2>
            <p className='hint'>Кто что умеет. Нажми на карточку — покажу пример запроса.</p>
            <input className='search' value={query} onChange={(e) => setQuery(e.target.value)} placeholder='Поиск по сотрудникам…' />
            <div className='card-list'>
              {filtered.map((e) => (
                <button className='emp-row' key={e.id} onClick={() => { haptic('tap'); setOpenEmp(openEmp === e.id ? '' : e.id); }}>
                  <span className='staff-avatar'>{e.title.slice(0, 1)}</span>
                  <span className='emp-copy'><b>{e.title}</b><small>{e.does}</small>{openEmp === e.id ? <span><code>{e.command}</code><span className='copy-link' onClick={(ev) => { ev.stopPropagation(); void copy(e.command.split(',')[0].trim()); }}>Скопировать команду</span></span> : null}</span>
                  <span className='chev'>›</span>
                </button>
              ))}
            </div>
            {filtered.length === 0 ? <div className='empty'>Никого не нашлось по этому запросу.</div> : null}
          </div>
        ) : null}
        {tab === 'clients' ? (
          <div>
            <h2>Мои клиенты</h2>
            <p className='hint'>Клиент — это тема в группе. Досье помогает штату помнить, чем занимается клиент.</p>
            {clients.length === 0 ? <div className='empty'>Пока нет клиентов. Создай тему в группе и напиши /client — Тимлид соберёт досье.</div> : (
              <div className='card-list'>
                {clients.map((c) => (
                  <button className='emp-row' key={c.thread_id} onClick={() => { haptic('tap'); setOpenClient(c); }}>
                    <span className='staff-avatar'>{c.name.slice(0, 1)}</span>
                    <span className='emp-copy'><b>{c.name}</b><small>{c.business}</small></span>
                    <span className='chev'>›</span>
                  </button>
                ))}
              </div>
            )}
            {openClient ? (
              <div className='sheet'>
                <div className='sheet-card'>
                  <h3>{openClient.name}</h3>
                  <p><b>Чем занимается:</b> {openClient.business}</p>
                  <p><b>Регион:</b> {openClient.region}</p>
                  {openClient.tone ? <p><b>Тон общения:</b> {openClient.tone}</p> : null}
                  <p className='hint'>Досье меняет владелец. Заметил неточность — напиши Тимлиду в теме клиента.</p>
                  <button className='btn ghost' onClick={() => setOpenClient(null)}>Закрыть</button>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
        {tab === 'profile' ? (
          <div>
            <h2>Мои настройки</h2>
            {settings ? (
              <div>
                <label className='field'><span>Как к тебе обращаться</span><input value={settings.display_name} onChange={(e) => setSettings({ ...settings, display_name: e.target.value })} /></label>
                <label className='field'><span>Оформление</span><select value={settings.appearance} onChange={(e) => setSettings({ ...settings, appearance: e.target.value as UserSettings['appearance'] })}><option value='system'>Как в Telegram</option><option value='light'>Светлое</option><option value='dark'>Тёмное</option></select></label>
                <label className='field'><span>Язык интерфейса</span><select value={settings.language} onChange={(e) => setSettings({ ...settings, language: e.target.value as UserSettings['language'] })}><option value='ru'>Русский</option><option value='en'>English</option></select></label>
                <label className='field'><span>Компактный режим списков</span><select value={settings.compact_mode ? 'on' : 'off'} onChange={(e) => setSettings({ ...settings, compact_mode: e.target.value === 'on' })}><option value='off'>Обычные списки</option><option value='on'>Компактные</option></select></label>
                <button className='btn' onClick={() => void saveSettings()}>Сохранить</button>
              </div>
            ) : <div className='empty'>Загружаю настройки…</div>}
            <div className='intro-card'><b>Что здесь не меняется</b><p className='hint'>Лимиты запросов и доступ к штату задаёт владелец. Техника штата одинакова для всех.</p></div>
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
