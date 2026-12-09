import { useCallback, useEffect, useState } from 'react';
import { getJson, haptic, loginWithCode, putJson, postJson, deleteJson, openInvoiceLink } from '../shared/api';
import { Icon, type IconName } from '../shared/icons';
import { ActivityChart, UsageRing } from './ActivityChart';
import leadAvatar from './assets/01-lead.png';
import brieferAvatar from './assets/02-briefer.png';
import seoAvatar from './assets/03-seo-analyst.png';
import clusterAvatar from './assets/04-cluster.png';
import type { PersonalActivity } from '../shared/types';

interface Personal { used_today: number; limit: number; left: number; goal_limit: number; brief_limit: number; tokens_today?: number; tokens_month?: number; tokens_daily_limit?: number; tokens_monthly_limit?: number; }
interface AccountInfo { id: number; name: string; plan: string; role: string; }
interface Member { tg_user_id: number; role: string; status: string; first_name?: string | null; username?: string | null; }
interface OnboardingStep { id: string; title: string; done: boolean; hint: string; }
interface UserDash { name: string; personal: Personal | null; employees_count: number; account?: AccountInfo; accounts?: AccountInfo[]; clients_count?: number; groups?: Array<{ chat_id: number }>; onboarding?: { done: number; total: number; steps: OnboardingStep[] }; }
interface Emp { id: string; username: string; title: string; does: string; command: string; tier?: 'free' | 'paid'; price_usd?: number; available?: boolean; }
interface ShopProduct { id: string; title: string; does: string; command: string; price_usd: number; stars?: number; kind: 'employee' | 'team'; }
interface ShopData { team: ShopProduct; products: ShopProduct[]; free: Array<{ id: string; title: string; does: string; command: string }>; entitlements?: Array<{ kind: string; employee_id: string | null; expires_at: number; status: string }>; trial_available?: boolean; }
interface QuotaData { plan: string; used_month: number; quota: number; pct: number; warn: boolean; hard_stop: boolean; }
interface StaffRole { id: string; title: string; does: string; command: string; requires: string[]; conflicts: string[]; chain_cost: { seconds: number; tokens: number }; available: boolean; tier: string; }
interface StaffPreset { id: string; title: string; hint: string; enabled: string[]; chain: string[]; deliverable: string; requires_dossier: string[]; manager_hint: string; goal_example: string; }
const DOSSIER_LABELS: Record<string, string> = { site: 'сайт', business: 'услуги', region: 'география', contacts: 'контакты', smm_platforms: 'площадки', smm_topics: 'рубрики', smm_frequency: 'частота постов' };
interface StaffData { catalog: StaffRole[]; presets: StaffPreset[]; limits: { maxActive: number; maxChain: number }; settings: { preset_id: string; enabled: string[] }; }
interface Client { id?: number; account_id?: number; chat_id?: number; thread_id?: number; name: string; business: string; region: string; site?: string; contacts?: string; smm_platforms?: string; smm_topics?: string; smm_frequency?: string; tone?: string; notes?: string; completeness?: { filled: number; total: number; missing: string[] }; }
interface UserSettings { display_name: string; appearance: 'system' | 'light' | 'dark'; language: 'ru' | 'en'; compact_mode: boolean; }
type Tab = 'home' | 'staff' | 'shop' | 'clients' | 'learn' | 'profile';
const DOSSIER_LIMITS = { name: 80, business: 240, region: 120, site: 200, contacts: 120, smm_platforms: 120, smm_topics: 240, smm_frequency: 80, tone: 80, notes: 1000 } as const;
const EMPTY_CLIENT: Client = { name: '', business: '', region: '', site: '', contacts: '', smm_platforms: '', smm_topics: '', smm_frequency: '', tone: 'деловой, на «вы»', notes: '' };
const roleLabel = (r?: string) => r === 'owner' ? 'Владелец аккаунта' : r === 'viewer' ? 'Наблюдатель' : 'Участник команды';

const EMP_META: Array<{ match: RegExp; icon: IconName; grad: string; result: string }> = [
  { match: /тимлид|lead|goal/i, icon: 'target', grad: 'g1', result: 'План работ по цели и собранный отчёт штата' },
  { match: /копирайт|copywriter|write/i, icon: 'pen', grad: 'g3', result: 'Готовый текст страницы по ТЗ Брифёра: заголовки, блоки услуг, FAQ и призыв к действию' },
  { match: /бриф|brief/i, icon: 'pen', grad: 'g2', result: 'Готовое ТЗ копирайтеру: структура, ключи и требования' },
  { match: /seo|аналит|analyze/i, icon: 'search', grad: 'g3', result: 'Разбор конкурента: мета, заголовки и точки роста' },
  { match: /кластер|cluster/i, icon: 'layers', grad: 'g4', result: 'Кластеры ключей по интенту и структура страниц' },
  { match: /smm|смм|соцсет/i, icon: 'message', grad: 'g2', result: 'Контент-план на 2 недели и готовые посты под площадки клиента' },
];
function empMeta(e: Emp) {
  return EMP_META.find((m) => m.match.test(e.id + ' ' + e.title + ' ' + e.command)) ?? { icon: 'spark' as IconName, grad: 'g1', result: e.does };
}
function avatarFor(id: string, title = ''): string {
  const k = (id + ' ' + title).toLowerCase();
  if (/lead|тимлид|team|команд/.test(k)) return leadAvatar;
  if (/brief|бриф/.test(k)) return brieferAvatar;
  if (/analyze|seo|аналит/.test(k)) return seoAvatar;
  if (/cluster|кластер/.test(k)) return clusterAvatar;
  return '';
}
function shortText(s: string, n = 76): string { return s.length > n ? s.slice(0, n - 1).trim() + '…' : s; }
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
  const [shop, setShop] = useState<ShopData | null>(null);
  const [quota, setQuota] = useState<QuotaData | null>(null);
  const [trialBusy, setTrialBusy] = useState(false);
  const [switchBusy, setSwitchBusy] = useState('');
  const [shopFilter, setShopFilter] = useState<'all' | 'team' | 'paid' | 'free'>('all');
  const [cart, setCart] = useState<string[]>([]);
  const [openShop, setOpenShop] = useState('');
  const [paying, setPaying] = useState(false);
  const [clients, setClients] = useState<Client[]>([]);
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [query, setQuery] = useState('');
  const [clientQuery, setClientQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [openEmp, setOpenEmp] = useState('');
  const [info, setInfo] = useState<{ title: string; body: string; command?: string } | null>(null);
  const [openClient, setOpenClient] = useState<Client | null>(null);
  const [clientForm, setClientForm] = useState<Client | null>(null);
  const [savingClient, setSavingClient] = useState(false);
  const [accountInfo, setAccountInfo] = useState<{ account: AccountInfo; accounts: AccountInfo[]; members: Member[]; groups: Array<{ chat_id: number }> } | null>(null);
  const [staff, setStaff] = useState<StaffData | null>(null);
  const [staffEnabled, setStaffEnabled] = useState<string[]>([]);
  const [staffPreset, setStaffPreset] = useState('seo');
  const [savingStaff, setSavingStaff] = useState(false);
  const [clientStaffPreset, setClientStaffPreset] = useState('');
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
      try { setShop(await getJson('/api/me/shop') as ShopData); } catch { setShop(null); }
      try { setQuota(await getJson('/api/me/quota') as QuotaData); } catch { setQuota(null); }
      try { setAccountInfo(await getJson('/api/me/account') as { account: AccountInfo; accounts: AccountInfo[]; members: Member[]; groups: Array<{ chat_id: number }> }); } catch { setAccountInfo(null); }
      try { const st = await getJson('/api/me/staff') as StaffData; setStaff(st); setStaffEnabled(st.settings.enabled); setStaffPreset(st.settings.preset_id); } catch { setStaff(null); }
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
  const saveClient = async () => {
    if (!clientForm || savingClient) return;
    setSavingClient(true);
    const payload = { name: clientForm.name, business: clientForm.business, region: clientForm.region, site: clientForm.site ?? '', contacts: clientForm.contacts ?? '', smm_platforms: clientForm.smm_platforms ?? '', smm_topics: clientForm.smm_topics ?? '', smm_frequency: clientForm.smm_frequency ?? '', tone: clientForm.tone ?? '', notes: clientForm.notes ?? '' };
    try {
      if (clientForm.id) await putJson('/api/me/clients/' + clientForm.id, payload); else await postJson('/api/me/clients', payload);
      setClientForm(null); setOpenClient(null); setToast('Досье сохранено'); haptic('ok'); await load();
    } catch (err) { setToast((err as Error).message); haptic('error'); } finally { setSavingClient(false); }
  };
  const refillClient = () => { if (!clientForm) return; setClientForm({ ...clientForm, business: '', region: '', site: '', contacts: '', smm_platforms: '', smm_topics: '', smm_frequency: '', tone: 'деловой, на «вы»', notes: '' }); setToast('Старое досье сохранится, пока не нажмёшь «Сохранить»'); };
  const removeClient = async () => {
    if (!clientForm?.id) return;
    if (!confirm('Удалить клиента «' + clientForm.name + '»? Досье будет удалено безвозвратно.')) return;
    try { await deleteJson('/api/me/clients/' + clientForm.id); setClientForm(null); setOpenClient(null); setToast('Клиент удалён'); haptic('ok'); await load(); } catch (err) { setToast((err as Error).message); haptic('error'); }
  };
  const switchAccount = async (id: number) => { try { await putJson('/api/me/account/active', { account_id: id }); setToast('Аккаунт переключён'); haptic('ok'); await load(); } catch (err) { setToast((err as Error).message); haptic('error'); } };
  const toggleMember = async (m: Member) => { try { await putJson('/api/me/account/members/' + m.tg_user_id, { status: m.status === 'disabled' ? 'active' : 'disabled' }); setToast('Участник обновлён'); await load(); } catch (err) { setToast((err as Error).message); haptic('error'); } };
  const applyPreset = (p: StaffPreset) => { haptic('tap'); setStaffPreset(p.id); setStaffEnabled([...p.enabled]); };
  const showPresetInfo = () => {
    const p = staff?.presets.find((x) => x.id === staffPreset);
    if (!p || !staff) { setInfo({ title: 'Свой состав', body: 'Состав собран вручную переключателями ниже.\n\nВ одной цепочке /goal — до ' + (staff?.limits.maxChain ?? 0) + ' шагов, лишнее менеджер не запустит. Редактор и фактчек работают всегда.' }); return; }
    const chain = p.chain.map((id) => staff.catalog.find((r) => r.id === id)?.title ?? id).join(' → ');
    setInfo({ title: p.title, body: p.hint + '\n\nЦепочка: ' + chain + '\nНа выходе: ' + p.deliverable + '\nНужно в досье: ' + p.requires_dossier.map((f) => DOSSIER_LABELS[f] ?? f).join(', ') + '\nПример цели: /goal ' + p.goal_example });
  };
  const toggleStaff = (id: string) => { haptic('tap'); setStaffPreset('custom'); setStaffEnabled((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]); };
  const saveStaff = async () => { if (!staff || savingStaff) return; setSavingStaff(true); try { await putJson('/api/me/staff', { preset_id: staffPreset, enabled: staffEnabled }); setToast('Состав штата сохранён'); haptic('ok'); await load(); } catch (err) { setToast((err as Error).message); haptic('error'); } finally { setSavingStaff(false); } };
  const openClientForm = async (c: Client) => { setOpenClient(c); setClientForm({ ...c }); if (c.id) { try { const s = await getJson('/api/me/clients/' + c.id + '/staff') as { settings: { preset_id: string } }; setClientStaffPreset(s.settings.preset_id); } catch { setClientStaffPreset(''); } } };
  const applyClientPreset = async (presetId: string) => { if (!clientForm?.id || !staff) return; const p = staff.presets.find((x) => x.id === presetId); if (!p) return; setClientStaffPreset(presetId); try { await putJson('/api/me/clients/' + clientForm.id + '/staff', { preset_id: presetId, enabled: p.enabled }); setToast('Состав для клиента сохранён'); haptic('ok'); } catch (err) { setToast((err as Error).message); haptic('error'); } };
  const staffEstimate = staff ? staff.catalog.filter((r) => staffEnabled.includes(r.id)).reduce((acc, r) => ({ seconds: acc.seconds + r.chain_cost.seconds, tokens: acc.tokens + r.chain_cost.tokens }), { seconds: 0, tokens: 0 }) : { seconds: 0, tokens: 0 };
  const staffWarnings = staff ? staff.catalog.filter((r) => staffEnabled.includes(r.id)).flatMap((r) => r.requires.filter((req) => !staffEnabled.includes(req)).map((req) => r.title + ' работает по брифу: в цепочку автоматически встанет ' + (staff.catalog.find((x) => x.id === req)?.title ?? req))) : [];
  const dossierField = (label: string, key: keyof typeof DOSSIER_LIMITS, placeholder: string, area = false) => clientForm ? (
    <label className='field' key={key}><span>{label} <em className='counter'>{(clientForm[key] ?? '').length}/{DOSSIER_LIMITS[key]}</em></span>{area ? <textarea value={clientForm[key] ?? ''} maxLength={DOSSIER_LIMITS[key]} placeholder={placeholder} onChange={(e) => setClientForm({ ...clientForm, [key]: e.target.value })} /> : <input value={clientForm[key] ?? ''} maxLength={DOSSIER_LIMITS[key]} placeholder={placeholder} onChange={(e) => setClientForm({ ...clientForm, [key]: e.target.value })} />}</label>
  ) : null;
  const shopItems: ShopProduct[] = shop ? [...shop.products, shop.team] : [];
  const cartTotal = cart.includes('team') ? 49 : shopItems.filter((p) => cart.includes(p.id)).reduce((a, p) => a + p.price_usd, 0);
  const toggleCart = (id: string) => { haptic('tap'); setCart((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]); };
  const checkout = async () => {
    if (!cart.length || paying) return;
    if (cart.length > 1 && !cart.includes('team')) { setToast('Оплата — по одному сотруднику: убери лишнее из набора или возьми «Команду» за $49/мес'); haptic('error'); return; }
    const productId = cart.includes('team') ? 'team' : cart[0];
    setPaying(true);
    try {
      const inv = await postJson('/api/me/shop/invoice', { product_id: productId }) as { invoice_link: string; stars: number };
      const status = await openInvoiceLink(inv.invoice_link);
      if (status === 'paid') { setToast('Оплачено: сотрудник уже в Штате'); haptic('ok'); setCart([]); await load(); }
      else if (status === 'cancelled') { setToast('Оплата отменена — набор сохранён'); }
      else { setToast('Счёт открыт в Telegram: оплати Stars, сотрудник появится в Штате'); setCart([]); }
    } catch (err) { setToast((err as Error).message); haptic('error'); } finally { setPaying(false); }
  };
  const activateTrial = async () => {
    if (trialBusy) return;
    setTrialBusy(true);
    try { await postJson('/api/me/shop/trial', {}); setToast('Пробный период включён на 7 дней: все платные сотрудники уже в Штате'); haptic('ok'); await load(); } catch (err) { setToast((err as Error).message); haptic('error'); } finally { setTrialBusy(false); }
  };
  const switchStart = async (id: string) => {
    if (switchBusy) return;
    setSwitchBusy(id);
    try { await postJson('/api/me/shop/start-choice', { employee_id: id }); setToast('Сотрудник в «Старте» сменён'); haptic('ok'); await load(); } catch (err) { setToast((err as Error).message); haptic('error'); } finally { setSwitchBusy(''); }
  };
  const shopFreeAlt = (id: string) => id === 'copywriter' ? 'Брифёр (/brief) — готовый текст пишешь сам.' : id === 'cluster' ? 'Брифёр (/brief) — ТЗ по теме без семантики.' : 'Брифёр (/brief) — ТЗ на статью, посты по нему пишешь сам.';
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
                {quota ? <div className='intro-card'><b>Тариф: {quota.plan === 'team' ? 'Команда' : quota.plan === 'start' ? 'Старт' : quota.plan === 'trial' ? 'Пробный период' : 'Бесплатный'}</b><small>{quota.used_month.toLocaleString('ru-RU')} из {quota.quota.toLocaleString('ru-RU')} токенов за месяц</small><div className='progress-track'><span style={{ width: Math.min(100, Math.round(quota.pct * 100)) + '%' }} /></div>{quota.warn ? <small>{quota.hard_stop ? 'Квота исчерпана' : 'Квота почти исчерпана'}</small> : null}</div> : null}
                </div>
                <UsageRing used={used} limit={limit} />
              </div>
              <div className='progress-track'><span style={{ width: (limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0) + '%' }} /></div>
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
            <h2>Штат</h2>
            <p className='hint'>Кто работает в цепочке /goal. Подробности о сотруднике — по кнопке «?».</p>
            {staff ? (
              <div className='panel'>
                <div className='panel-head'><b>Состав для /goal</b><span>{staffEnabled.length} из {staff.limits.maxActive} выбрано</span></div>
                <div className='preset-strip'>
                  {staff.presets.map((p) => <button key={p.id} className={'preset-chip' + (staffPreset === p.id ? ' active' : '')} aria-pressed={staffPreset === p.id} onClick={() => applyPreset(p)}>{staffPreset === p.id ? '✓ ' : ''}{p.title}</button>)}
                  <button className='info-btn' aria-label='Подробнее о пресете' onClick={showPresetInfo}>?</button>
                </div>
                <div className='staff-list'>
                  {staff.catalog.map((r) => {
                    const selected = staffEnabled.includes(r.id);
                    const av = avatarFor(r.id, r.title);
                    const m = empMeta({ id: r.id, username: '', title: r.title, does: r.does, command: r.command } as Emp);
                    return (
                      <div className={'staff-row' + (selected ? ' selected' : '')} key={r.id}>
                        <span className='staff-avatar'>{av ? <img src={av} alt='' /> : <Icon name={m.icon} size={21} />}</span>
                        <span className='emp-copy'><b>{r.title}</b><small>{shortText(r.does)}</small><span className={'status-pill' + (selected ? ' on' : '')}>{selected ? '● Выбран' : '○ Не выбран'}{r.available ? '' : ' · скоро'}{r.tier === 'paid' ? ' · платный' : ''}</span></span>
                        <button className='info-btn' aria-label={'Подробнее: ' + r.title} onClick={() => setInfo({ title: r.title, body: r.does + '\n\nЧто получишь: ' + m.result + '\nВремя шага: ~' + r.chain_cost.seconds + ' с\n' + (r.tier === 'paid' ? 'Платный сотрудник: входит в тариф «Команда» или покупается поштучно в магазине.' : 'Бесплатный сотрудник.'), command: r.command })}>?</button>
                        <button className={'switch' + (selected ? ' on' : '')} role='switch' aria-checked={selected} aria-label={r.title} disabled={!r.available} onClick={() => toggleStaff(r.id)}><span /></button>
                      </div>
                    );
                  })}
                </div>
                <div className='staff-foot'>
                  <p className='hint'>Оценка полного прохода: ~{Math.max(1, Math.round(staffEstimate.seconds / 60))} мин · в одном /goal до {staff.limits.maxChain} шагов.</p>
                  {staffWarnings.map((w) => <p className='hint' key={w}>⚠ {w}</p>)}
                  <button className='btn' disabled={savingStaff || staffEnabled.length === 0 || staffEnabled.length > staff.limits.maxActive} onClick={() => void saveStaff()}>{savingStaff ? 'Сохраняю…' : 'Сохранить состав'}</button>
                </div>
              </div>
            ) : <div className='empty'>Загружаю штат…</div>}
          </div>
        ) : null}
        {tab === 'shop' ? (
          <div>
            <h2>Магазин</h2>
            <p className='hint'>Сотрудники по подписке на месяц. Подробности — по кнопке «?».</p>
            {shop?.trial_available ? <button className='btn add-client' disabled={trialBusy} onClick={() => void activateTrial()}>{trialBusy ? 'Включаю…' : 'Попробовать бесплатно 7 дней'}</button> : null}
            {quota ? <div className='panel'><div className='panel-head'><b>Тариф: {quota.plan === 'team' ? 'Команда' : quota.plan === 'start' ? 'Старт' : quota.plan === 'trial' ? 'Пробный период' : 'Бесплатный'}</b><span>{quota.used_month.toLocaleString('ru-RU')} / {quota.quota.toLocaleString('ru-RU')} токенов</span></div><div className='progress-track'><span style={{ width: Math.min(100, Math.round(quota.pct * 100)) + '%' }} /></div>{quota.warn ? <small>{quota.hard_stop ? 'Квота исчерпана' : 'Квота почти исчерпана'}</small> : null}</div> : null}
            {(() => { const current = shop?.entitlements?.find((en) => en.kind === 'employee' && en.status === 'active')?.employee_id ?? null; if (!current || !shop) return null; const others = shop.products.filter((p) => p.id !== current); if (!others.length) return null; return <div className='panel'><b>«Старт»: сейчас {shop.products.find((p) => p.id === current)?.title ?? current}</b><p className='hint'>Бесплатная смена сотрудника — 1 раз в 30 дней.</p>{others.map((p) => <button key={p.id} className='btn ghost small' disabled={switchBusy === p.id} onClick={() => void switchStart(p.id)}>{switchBusy === p.id ? 'Меняю…' : 'Сменить на ' + p.title}</button>)}</div>; })()}
            {shop?.entitlements?.length ? <div className='panel'><b>Мои подписки</b>{shop.entitlements.map((en, i) => <p className='hint' key={i}>{en.kind === 'team' ? 'Команда' : en.employee_id} — до {new Date(en.expires_at).toLocaleDateString('ru-RU')}</p>)}</div> : null}
            <div className='chip-row'>
              <button className={'chip' + (shopFilter === 'all' ? ' active' : '')} onClick={() => setShopFilter('all')}>Все</button>
              <button className={'chip' + (shopFilter === 'team' ? ' active' : '')} onClick={() => setShopFilter('team')}>Команда $49</button>
              <button className={'chip' + (shopFilter === 'paid' ? ' active' : '')} onClick={() => setShopFilter('paid')}>Поштучно $19</button>
              <button className={'chip' + (shopFilter === 'free' ? ' active' : '')} onClick={() => setShopFilter('free')}>Бесплатные</button>
            </div>
            {shop ? (
              <div className='shop-grid'>
                {(shopFilter === 'all' || shopFilter === 'team' ? [shop.team] : []).map((p) => { const inCart = cart.includes(p.id); return (
                  <div className='shop-tile featured' key={p.id}>
                    <div className='shop-top'><span className='staff-avatar'><img src={leadAvatar} alt='' /></span><span className='shop-badge'><Icon name='star' size={12} /> Рекомендуем</span></div>
                    <h3>{p.title}</h3><p>{shortText(p.does, 90)}</p>
                    <div className='shop-price'><b>{'$' + p.price_usd}</b><span>/мес · все платные сотрудники</span></div>
                    <div className='shop-actions'><button className='info-btn' aria-label={'Подробнее: ' + p.title} onClick={() => setInfo({ title: p.title, body: p.does + '\n\nЧто входит: все платные сотрудники сразу — Копирайтер, Кластеризатор, SMM-контент. Поштучно — $57/мес, в «Команде» — $49/мес.' })}>?</button><button className={'btn' + (inCart ? ' ghost' : '')} onClick={() => toggleCart(p.id)}>{inCart ? 'В наборе ✓' : 'В набор'}</button></div>
                  </div>
                ); })}
                {(shopFilter === 'all' || shopFilter === 'paid' ? shop.products : []).map((p) => { const m = empMeta({ id: p.id, username: '', title: p.title, does: p.does, command: p.command } as Emp); const av = avatarFor(p.id, p.title); const inCart = cart.includes(p.id); return (
                  <div className='shop-tile' key={p.id}>
                    <div className='shop-top'><span className='staff-avatar'>{av ? <img src={av} alt='' /> : <Icon name={m.icon} size={21} />}</span><span className='meta-chip warn'>платный</span></div>
                    <h3>{p.title}</h3><p>{shortText(p.does, 64)}</p>
                    <div className='shop-price'><b>{'$' + p.price_usd}</b><span>/мес</span></div>
                    <div className='shop-actions'><button className='info-btn' aria-label={'Подробнее: ' + p.title} onClick={() => setInfo({ title: p.title, body: p.does + '\n\nЧто получишь: ' + m.result + '\n\nБесплатная альтернатива: ' + shopFreeAlt(p.id), command: p.command })}>?</button><button className={'btn' + (inCart ? ' ghost' : '')} onClick={() => toggleCart(p.id)}>{inCart ? 'В наборе ✓' : 'В набор'}</button></div>
                  </div>
                ); })}
                {(shopFilter === 'all' || shopFilter === 'free' ? shop.free : []).map((f) => { const m = empMeta({ id: f.id, username: '', title: f.title, does: f.does, command: f.command } as Emp); const av = avatarFor(f.id, f.title); return (
                  <div className='shop-tile' key={f.id}>
                    <div className='shop-top'><span className='staff-avatar'>{av ? <img src={av} alt='' /> : <Icon name={m.icon} size={21} />}</span><span className='meta-chip'>бесплатно</span></div>
                    <h3>{f.title}</h3><p>{shortText(f.does, 64)}</p>
                    <div className='shop-actions'><button className='info-btn' aria-label={'Подробнее: ' + f.title} onClick={() => setInfo({ title: f.title, body: f.does + '\n\nЧто получишь: ' + m.result, command: f.command })}>?</button></div>
                  </div>
                ); })}
              </div>
            ) : <div className='empty'>Загружаю каталог…</div>}
            {cart.length ? <div className='cart-bar'><span><b>{'Мой набор: ' + cart.length}</b><small>{' · $' + cartTotal + '/мес'}</small></span><button className='btn' disabled={paying} onClick={() => void checkout()}>{paying ? 'Открываю счёт…' : 'Оформить · $' + cartTotal + '/мес'}</button></div> : null}
          </div>
        ) : null}
        {tab === 'clients' ? (
          <div>
            <h2>Мои клиенты</h2>
            <p className='hint'>Клиент — это тема в группе твоего аккаунта. Досье читают все сотрудники: чем точнее поля, тем точнее результат. Чужие аккаунты твоих клиентов не видят.</p>
            <button className='btn add-client' onClick={() => { haptic('tap'); setClientForm({ ...EMPTY_CLIENT }); }}><Icon name='plus' size={17} /> Добавить клиента</button>
            {clients.length > 3 ? <input className='search' value={clientQuery} onChange={(e) => setClientQuery(e.target.value)} placeholder='Поиск по клиентам…' /> : null}
            {clients.length === 0 ? <div className='empty'>Пока нет клиентов. Создай тему в группе — черновик досье появится сам, или добавь клиента кнопкой выше. Группа привязывается командой /bind у Тимлида.</div> : visibleClients.length === 0 ? <div className='empty'>Никого не нашлось по этому запросу.</div> : (
              <div className='card-list'>
                {visibleClients.map(({ client: c, count }, i) => (
                  <button className='emp-row client-row' key={c.id ?? c.thread_id} style={{ animationDelay: i * 60 + 'ms' }} onClick={() => { haptic('tap'); void openClientForm(c); }}>
                    <span className={'staff-avatar g' + ((i % 4) + 1)}>{c.name.slice(0, 1)}</span>
                    <span className='emp-copy'><b>{c.name}</b><small>{clientSubtitle(c)}</small>{clientRegion(c) || count > 1 ? <span className='chip-row'>{clientRegion(c) ? <span className='meta-chip'>{clientRegion(c)}</span> : null}{c.completeness ? <span className='meta-chip'>Досье {c.completeness.filled}/{c.completeness.total}</span> : null}{count > 1 ? <span className='meta-chip warn'>{count} тем с одинаковым досье</span> : null}</span> : null}</span>
                    <span className='chev'><Icon name='chevron' size={18} /></span>
                  </button>
                ))}
              </div>
            )}
            {clientForm ? (
              <div className='sheet' onClick={() => { setClientForm(null); setOpenClient(null); }}>
                <div className='sheet-card' onClick={(e) => e.stopPropagation()}>
                  <div className='sheet-head'>
                    <span className='staff-avatar g1'>{(clientForm.name || 'К').slice(0, 1)}</span>
                    <span><h3>{clientForm.id ? 'Досье клиента' : 'Новый клиент'}</h3><small>{clientForm.completeness ? 'Заполнено ' + clientForm.completeness.filled + '/' + clientForm.completeness.total + (clientForm.completeness.missing.length ? ' · не хватает: ' + clientForm.completeness.missing.join(', ') : '') : 'Заполни название и услуги — остальное можно позже'}</small></span>
                    <button className='iconbtn' aria-label='Закрыть' onClick={() => { setClientForm(null); setOpenClient(null); }}><Icon name='close' size={18} /></button>
                  </div>
                  {dossierField('Название', 'name', 'Например: Чек-Горит')}
                  {dossierField('Чем занимается', 'business', 'Услуги и продукты одной фразой', true)}
                  {dossierField('География', 'region', 'Город и радиус, например: Алчевск +35 км')}
                  {dossierField('Сайт', 'site', 'example.ru или https://example.ru')}
                  {dossierField('Контакты', 'contacts', 'Телефон, почта, мессенджер')}
                  {dossierField('Площадки', 'smm_platforms', 'Telegram, ВК, Reels — где публикуем')}
                  {dossierField('Рубрики', 'smm_topics', 'Советы, кейсы, разборы ошибок', true)}
                  {dossierField('Частота постов', 'smm_frequency', 'Например: 3 раза в неделю')}
                  {dossierField('Тон общения', 'tone', 'деловой, на «вы»')}
                  {dossierField('Примечания', 'notes', 'Цены, сроки, ограничения — всё, что штат обязан учитывать', true)}
                  {clientForm.id && staff ? <label className='field'><span>Состав штата для этого клиента</span><select value={clientStaffPreset} onChange={(e) => void applyClientPreset(e.target.value)}><option value='' disabled>Как у аккаунта</option><option value='custom'>Свой состав</option>{staff.presets.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}</select></label> : null}
                  <p className='hint'>Сохраняется только по кнопке ниже. «Заполнить заново» очищает поля на экране, но старое досье в базе не трогает до сохранения.</p>
                  <div className='sheet-actions'>
                    <button className='btn' disabled={savingClient || !clientForm.name.trim() || !clientForm.business.trim()} onClick={() => void saveClient()}>{savingClient ? 'Сохраняю…' : 'Сохранить'}</button>
                    <button className='btn ghost' onClick={refillClient}>Заполнить заново</button>
                    <button className='btn ghost' onClick={() => void copy('/goal увеличить заявки с сайта')}><Icon name='target' size={17} /> Цель</button>
                    {clientForm.id && dash?.account?.role === 'owner' ? <button className='btn danger' onClick={() => void removeClient()}>Удалить</button> : null}
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
        {tab === 'learn' ? (
          <div>
            <h2>Обучение</h2>
            <p className='hint'>Всё обучение — здесь, в пульте. Боты в Telegram только выполняют маркетинговые команды.</p>
            <div className='learn-card'><b>Твой прогресс: {dash?.onboarding?.done ?? 0}/{dash?.onboarding?.total ?? 5}</b>{(dash?.onboarding?.steps ?? []).map((s) => <div className='learn-step' key={s.id}><span className={s.done ? 'step-dot done' : 'step-dot'}>{s.done ? '✓' : '•'}</span><span><b>{s.title}</b><small>{s.hint}</small></span></div>)}</div>
            <div className='learn-card'><b>Как устроен аккаунт</b><p className='hint'>Аккаунт создаётся сам по твоему Telegram ID при первом входе — регистрация не нужна. Одна группа = один аккаунт: владелец привязывает её командой /bind у Тимлида, остальные участники группы становятся командой этого аккаунта. Клиенты, досье, история и расход видны только внутри аккаунта.</p></div>
            <div className='learn-card'><b>Как работать</b><p className='hint'>1. Создай супергруппу с темами и добавь ботов администраторами. 2. Напиши в группе /bind. 3. Создай тему под клиента — черновик досье появится сам. 4. Заполни досье во вкладке «Клиенты»: название и услуги обязательны, сайт поможет анализу. 5. В теме клиента ставь цели и команды штату.</p></div>
            <div className='learn-card'><b>Команды штата</b>{['/goal увеличить заявки с сайта', '/brief тема статьи', '/analyze https://конкурент.ru', '/cluster ключ1, ключ2', '/smm контент-план на 2 недели', '/client Название — услуги'].map((c) => <button className='cmd-row' key={c} onClick={() => void copy(c)}><code>{c}</code><Icon name='copy' size={15} /></button>)}</div>
            <div className='learn-card'><b>Досье без боли</b><p className='hint'>Полная форма — во вкладке «Клиенты». Можно сохранить частично и дозаполнить позже. В боте остался быстрый вариант: /client Название — услуги. Опросов из вопросов в чате больше нет.</p></div>
          </div>
        ) : null}
        {tab === 'profile' ? (
          <div>
            <h2>Мои настройки</h2>
            <div className='profile-hero'><span className='staff-avatar g1'>{(settings?.display_name || dash?.name || 'П').slice(0, 1)}</span><span><b>{settings?.display_name || dash?.name || 'Пользователь'}</b><small>Пульт штата · {employees.length} сотрудника</small></span></div>
            {accountInfo ? <div className='learn-card'><b>{accountInfo.account.name}</b><p className='hint'>{roleLabel(accountInfo.account.role)} · тариф {accountInfo.account.plan === 'free' ? 'бесплатный' : accountInfo.account.plan}</p>{accountInfo.accounts.length > 1 ? <label className='field'><span>Активный аккаунт</span><select value={accountInfo.account.id} onChange={(e) => void switchAccount(Number(e.target.value))}>{accountInfo.accounts.map((a) => <option key={a.id} value={a.id}>{a.name} — {roleLabel(a.role)}</option>)}</select></label> : null}<p className='hint'>{accountInfo.groups.length ? 'Групп привязано: ' + accountInfo.groups.length : 'Группа ещё не привязана: напиши /bind Тимлиду в своей группе.'}</p>{personal ? <p className='hint'>Расход аккаунта: сегодня {personal.tokens_today ?? 0} из {personal.tokens_daily_limit || '∞'}, за месяц {personal.tokens_month ?? 0} из {personal.tokens_monthly_limit || '∞'}.</p> : null}<b>Участники</b>{accountInfo.members.map((m) => <div className='member-row' key={m.tg_user_id}><span><b>{m.first_name || m.username || m.tg_user_id}</b><small>{roleLabel(m.role)}{m.status === 'disabled' ? ' · отключён' : ''}</small></span>{accountInfo.account.role === 'owner' && m.role !== 'owner' ? <button className='btn ghost small' onClick={() => void toggleMember(m)}>{m.status === 'disabled' ? 'Включить' : 'Отключить'}</button> : null}</div>)}</div> : null}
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
      {info ? (
        <div className='sheet' onClick={() => setInfo(null)}>
          <div className='sheet-card' role='dialog' aria-modal='true' aria-label={info.title} onClick={(e) => e.stopPropagation()}>
            <div className='sheet-head'><h3>{info.title}</h3><button className='iconbtn' aria-label='Закрыть' onClick={() => setInfo(null)}><Icon name='close' size={18} /></button></div>
            <p className='info-body'>{info.body}</p>
            {info.command ? <div className='cmd-box'><code>{info.command}</code><button className='copy-btn' onClick={() => void copy(info.command.split(',')[0].trim())}><Icon name='copy' size={15} /> Копировать</button></div> : null}
          </div>
        </div>
      ) : null}
      {toast ? <div className='toast' onClick={() => setToast('')}>{toast}</div> : null}
      <nav className='tabbar'>
        <button aria-selected={tab === 'home'} onClick={() => { haptic('tap'); setTab('home'); }}><span className='tab-icon'><Icon name='home' /></span><span className='tab-label'>Главная</span></button>
        <button aria-selected={tab === 'staff'} onClick={() => { haptic('tap'); setTab('staff'); }}><span className='tab-icon'><Icon name='team' /></span><span className='tab-label'>Штат</span></button>
        <button aria-selected={tab === 'shop'} onClick={() => { haptic('tap'); setTab('shop'); }}><span className='tab-icon'><Icon name='star' /></span><span className='tab-label'>Магазин</span></button>
        <button aria-selected={tab === 'clients'} onClick={() => { haptic('tap'); setTab('clients'); }}><span className='tab-icon'><Icon name='folder' /></span><span className='tab-label'>Клиенты</span></button>
        <button aria-selected={tab === 'learn'} onClick={() => { haptic('tap'); setTab('learn'); }}><span className='tab-icon'><Icon name='spark' /></span><span className='tab-label'>Обучение</span></button>
        <button aria-selected={tab === 'profile'} onClick={() => { haptic('tap'); setTab('profile'); }}><span className='tab-icon'><Icon name='user' /></span><span className='tab-label'>Профиль</span></button>
      </nav>
    </div>
  );
}
