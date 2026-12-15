import { useCallback, useEffect, useState } from 'react';
import { getJson, haptic, loginWithCode, putJson, postJson, deleteJson, openInvoiceLink, tg } from '../shared/api';
import { Icon, type IconName } from '../shared/icons';
import { ActivityChart } from './ActivityChart';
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
interface TaskRunStep { step: string | null; title: string; status: string; summary: string | null; source_url: string | null; duration_ms: number | null; }
interface TaskRun { run_id: string; task_type: string; title: string; status: 'running' | 'completed' | 'delivered' | 'failed'; started_at: number; finished_at: number | null; duration_ms: number | null; sources: string[]; steps: TaskRunStep[]; }
interface StaffRole { id: string; title: string; does: string; command: string; requires: string[]; conflicts: string[]; chain_cost: { seconds: number; tokens: number }; available: boolean; tier: string; }
interface StaffPreset { id: string; title: string; hint: string; enabled: string[]; chain: string[]; deliverable: string; requires_dossier: string[]; manager_hint: string; goal_example: string; }
const DOSSIER_LABELS: Record<string, string> = { site: 'сайт', business: 'услуги', region: 'география', contacts: 'контакты', smm_platforms: 'площадки', smm_topics: 'рубрики', smm_frequency: 'частота постов' };
interface StaffData { catalog: StaffRole[]; presets: StaffPreset[]; limits: { maxActive: number; maxChain: number }; settings: { preset_id: string; enabled: string[] }; }
interface Client { id?: number; account_id?: number; chat_id?: number; thread_id?: number; name: string; business: string; region: string; site?: string; contacts?: string; smm_platforms?: string; smm_topics?: string; smm_frequency?: string; tone?: string; notes?: string; competitors?: string; completeness?: { filled: number; total: number; missing: string[] }; }
interface UserSettings { display_name: string; appearance: 'system' | 'light' | 'dark'; language: 'ru' | 'en'; compact_mode: boolean; }
const DOSSIER_LIMITS = { name: 80, business: 240, region: 120, site: 200, contacts: 120, smm_platforms: 120, smm_topics: 240, smm_frequency: 80, tone: 80, notes: 1000, competitors: 600 } as const;
const EMPTY_CLIENT: Client = { name: '', business: '', region: '', site: '', contacts: '', smm_platforms: '', smm_topics: '', smm_frequency: '', tone: 'деловой, на «вы»', notes: '', competitors: '' };
const roleLabel = (r?: string) => r === 'owner' ? 'Владелец аккаунта' : r === 'viewer' ? 'Наблюдатель' : 'Участник команды';

const EMP_META: Array<{ match: RegExp; icon: IconName; grad: string; result: string }> = [
  { match: /тимлид|lead|goal/i, icon: 'target', grad: 'g1', result: 'План работ по цели и собранный отчёт штата' },
  { match: /копирайт|copywriter|write/i, icon: 'pen', grad: 'g3', result: 'Готовый текст страницы по ТЗ Брифёра: заголовки, блоки услуг, FAQ и призыв к действию' },
  { match: /бриф|brief/i, icon: 'doc', grad: 'g2', result: 'Готовое ТЗ копирайтеру: структура, ключи и требования' },
  { match: /seo|аналит|analyze/i, icon: 'search', grad: 'g3', result: 'Разбор конкурента: мета, заголовки и точки роста' },
  { match: /кластер|cluster/i, icon: 'layers', grad: 'g4', result: 'Кластеры ключей по интенту и структура страниц' },
  { match: /smm|смм|соцсет/i, icon: 'message', grad: 'g2', result: 'Контент-план на 2 недели и готовые посты под площадки клиента' },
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

// Магазин: частые вопросы. Только то, что реально следует из кода оплаты и доступа.
const SHOP_FAQ: Array<{ q: string; a: string }> = [
  { q: 'Что работает бесплатно?', a: 'Тимлид, SEO-аналитик и Брифёр — без оплаты и без пробного периода. Дневная норма задач видна на главной.' },
  { q: 'Что даёт пробный период?', a: 'Семь дней все платные сотрудники: готовые тексты, кластеры ключей и контент-план. Один раз на аккаунт, оплата не нужна.' },
  { q: 'Сколько стоит?', a: 'Поштучно — $19/мес (950 Stars). «Команда» — все платные сразу за $49/мес (2450 Stars). Оплата в Telegram Stars, карта не нужна.' },
  { q: 'Что будет, когда срок кончится?', a: 'Ещё три дня доступ сохраняется, потом платные сотрудники отключаются, бесплатный штат продолжает работать. Подписка сама не продлевается.' },
  { q: 'Можно ли сменить сотрудника в «Старте»?', a: 'Да: в тарифе «Старт» один платный сотрудник, бесплатная смена — один раз в 30 дней. Дальше — покупка отдельно.' },
  { q: 'Как вернуть деньги?', a: 'Напиши в поддержку в Telegram: Stars вернутся, доступ к платным закроется сразу.' },
];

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
  const [activeClientId, setActiveClientId] = useState<number | null>(null);
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [query, setQuery] = useState('');
  const [clientQuery, setClientQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [openEmp, setOpenEmp] = useState('');
  const [info, setInfo] = useState<{ title: string; body: string; command?: string } | null>(null);
  const [openClient, setOpenClient] = useState<Client | null>(null);
  const [clientForm, setClientForm] = useState<Client | null>(null);
  const [savingClient, setSavingClient] = useState(false);
  const [prefillQuery, setPrefillQuery] = useState('');
  const [prefillBusy, setPrefillBusy] = useState(false);
  const [prefillLow, setPrefillLow] = useState<string[]>([]);
  const [prefillNote, setPrefillNote] = useState('');
  const [compBusy, setCompBusy] = useState(false);
  const [compCands, setCompCands] = useState<Array<{ name: string; url: string; platform: string; reasons: string[] }>>([]);
  const [compPicked, setCompPicked] = useState<string[]>([]);
  const [accountInfo, setAccountInfo] = useState<{ account: AccountInfo; accounts: AccountInfo[]; members: Member[]; groups: Array<{ chat_id: number }> } | null>(null);
  const [staff, setStaff] = useState<StaffData | null>(null);
  const [staffEnabled, setStaffEnabled] = useState<string[]>([]);
  const [staffPreset, setStaffPreset] = useState('seo');
  const [savingStaff, setSavingStaff] = useState(false);
  const [clientStaffPreset, setClientStaffPreset] = useState('');
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [toast, setToast] = useState('');
  const [showGoal, setShowGoal] = useState(false);
  const [activity, setActivity] = useState<PersonalActivity | null>(null);
  const [tasks, setTasks] = useState<TaskRun[]>([]);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [d, e, c, s, shopR, quotaR, acctR, staffR, actR, tasksR] = await Promise.allSettled([
        getJson('/api/me/dashboard'),
        getJson('/api/me/employees'),
        getJson('/api/me/clients'),
        getJson('/api/me/settings'),
        getJson('/api/me/shop'),
        getJson('/api/me/quota'),
        getJson('/api/me/account'),
        getJson('/api/me/staff'),
        getJson('/api/me/activity?days=7'),
        getJson('/api/me/tasks'),
      ]);
      if (d.status !== 'fulfilled') throw d.reason;
      if (e.status !== 'fulfilled') throw e.reason;
      if (c.status !== 'fulfilled') throw c.reason;
      if (s.status !== 'fulfilled') throw s.reason;
      setDash(d.value as UserDash);
      setEmployees((e.value as { employees: Emp[] }).employees);
      const clientsPayload = c.value as { clients: Client[]; active_client_id?: number | null };
      setClients(clientsPayload.clients);
      setActiveClientId(clientsPayload.active_client_id ?? null);
      setSettings((s.value as { settings: UserSettings }).settings);
      setShop(shopR.status === 'fulfilled' ? (shopR.value as ShopData) : null);
      setQuota(quotaR.status === 'fulfilled' ? (quotaR.value as QuotaData) : null);
      setAccountInfo(acctR.status === 'fulfilled' ? (acctR.value as { account: AccountInfo; accounts: AccountInfo[]; members: Member[]; groups: Array<{ chat_id: number }> }) : null);
      if (staffR.status === 'fulfilled') { const st = staffR.value as StaffData; setStaff(st); setStaffEnabled(st.settings.enabled); setStaffPreset(st.settings.preset_id); } else setStaff(null);
      setActivity(actR.status === 'fulfilled' ? (actR.value as PersonalActivity) : null);
      setTasks(tasksR.status === 'fulfilled' ? (tasksR.value as { tasks: TaskRun[] }).tasks : []);
    } catch (err) {
      setToast((err as Error).message);
    } finally {
      setLoading(false);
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
  const readyClient = clients.find((c) => c.business?.trim() && !['мой первый клиент', 'новый клиент', 'клиент'].includes(c.name.trim().toLowerCase()));
  const activeClient = activeClientId ? clients.find((c) => c.id === activeClientId) : undefined;
  const saveSettings = async () => {
    if (!settings || saving) return;
    setSaving(true);
    try { await putJson('/api/me/settings', settings); setToast('Настройки сохранены'); haptic('ok'); } catch (err) { setToast((err as Error).message); haptic('error'); } finally { setSaving(false); }
  };
  const saveClient = async () => {
    if (!clientForm || savingClient) return;
    setSavingClient(true);
    const wasNew = !clientForm.id;
    const payload = { name: clientForm.name, business: clientForm.business, region: clientForm.region, site: clientForm.site ?? '', contacts: clientForm.contacts ?? '', smm_platforms: clientForm.smm_platforms ?? '', smm_topics: clientForm.smm_topics ?? '', smm_frequency: clientForm.smm_frequency ?? '', tone: clientForm.tone ?? '', notes: clientForm.notes ?? '', competitors: clientForm.competitors ?? '' };
    try {
      let createdId: number | undefined;
      if (clientForm.id) await putJson('/api/me/clients/' + clientForm.id, payload);
      else { const created = await postJson('/api/me/clients', payload) as { client: Client }; createdId = created.client?.id; }
      resetPrefill();
      setClientForm(null); setOpenClient(null); setToast('Досье сохранено'); haptic('ok'); await load();
      if (wasNew && createdId && confirm('Клиент создан. Работать с ним сейчас?')) {
        await postJson('/api/me/clients/' + createdId + '/activate', {});
        setToast('Бот работает с новым клиентом'); haptic('ok'); await load();
      }
    } catch (err) { setToast((err as Error).message); haptic('error'); } finally { setSavingClient(false); }
  };
  const resetPrefill = () => { setPrefillQuery(''); setPrefillLow([]); setPrefillNote(''); };
  const runPrefill = async () => {
    const q = prefillQuery.trim();
    if (!q) { setToast('Пришли ссылку на сайт или «Название, Город»'); haptic('error'); return; }
    if (prefillBusy) return;
    setPrefillBusy(true);
    try {
      const r = await postJson('/api/me/clients/prefill', { query: q }) as { dossier: Client; confidence: Record<string, number>; sources: string[]; socials: unknown[] };
      const low = Object.entries(r.confidence ?? {}).filter(([, v]) => v < 0.7).map(([k]) => k);
      setPrefillLow(low);
      setClientForm((f) => ({ ...(f ?? EMPTY_CLIENT), ...r.dossier, id: f?.id }));
      setPrefillNote('Источников проверено: ' + (r.sources?.length ?? 0) + (low.length ? ' · проверь поля с пометкой «уточнить»' : ' · проверь перед сохранением'));
      setToast('Досье собрано — проверь и сохрани'); haptic('ok');
    } catch (err) { setToast((err as Error).message); haptic('error'); } finally { setPrefillBusy(false); }
  };
  const refillClient = () => { if (!clientForm) return; setClientForm({ ...clientForm, business: '', region: '', site: '', contacts: '', smm_platforms: '', smm_topics: '', smm_frequency: '', tone: 'деловой, на «вы»', notes: '', competitors: '' }); setToast('Старое досье сохранится, пока не нажмёшь «Сохранить»'); };
  const findCompetitors = async () => {
    if (!clientForm || compBusy) return;
    setCompBusy(true);
    try {
      const r = await postJson('/api/me/clients/competitors', { name: clientForm.name, business: clientForm.business, region: clientForm.region, site: clientForm.site }) as { candidates: Array<{ name: string; url: string; platform: string; reasons: string[] }> };
      setCompCands(r.candidates ?? []);
      setCompPicked((r.candidates ?? []).map((c) => c.url));
      setToast((r.candidates?.length ?? 0) ? 'Нашёл ' + r.candidates.length + ' кандидатов' : 'Ничего не нашлось — уточни услуги и город');
      haptic('ok');
    } catch (err) { setToast((err as Error).message); haptic('error'); } finally { setCompBusy(false); }
  };
  const toggleComp = (url: string) => setCompPicked((prev) => prev.includes(url) ? prev.filter((u) => u !== url) : [...prev, url]);
  const addCompetitors = () => {
    if (!clientForm) return;
    const lines = compCands.filter((c) => compPicked.includes(c.url)).map((c) => `${c.name.slice(0, 42)} | ${c.url} | ${c.reasons[0] ?? 'похожая услуга'}`);
    if (!lines.length) return;
    const next = [clientForm.competitors ?? '', ...lines].filter(Boolean).join('\n').slice(0, 600);
    setClientForm({ ...clientForm, competitors: next });
    setCompCands([]); setCompPicked([]);
    setToast('Добавлено в досье — не забудь сохранить'); haptic('ok');
  };
  const removeClient = async () => {
    if (!clientForm?.id) return;
    if (!confirm('Удалить клиента «' + clientForm.name + '»? Досье будет удалено безвозвратно.')) return;
    try { await deleteJson('/api/me/clients/' + clientForm.id); resetPrefill(); setClientForm(null); setOpenClient(null); setToast('Клиент удалён'); haptic('ok'); await load(); } catch (err) { setToast((err as Error).message); haptic('error'); }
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
  const activateClient = async (c: Client) => {
    if (!c.id) return;
    try { await postJson('/api/me/clients/' + c.id + '/activate', {}); setToast('Бот работает с: ' + c.name); haptic('ok'); await load(); } catch (err) { setToast((err as Error).message); haptic('error'); }
  };
  const staffEstimate = staff ? staff.catalog.filter((r) => staffEnabled.includes(r.id)).reduce((acc, r) => ({ seconds: acc.seconds + r.chain_cost.seconds, tokens: acc.tokens + r.chain_cost.tokens }), { seconds: 0, tokens: 0 }) : { seconds: 0, tokens: 0 };
  const staffWarnings = staff ? staff.catalog.filter((r) => staffEnabled.includes(r.id)).flatMap((r) => r.requires.filter((req) => !staffEnabled.includes(req)).map((req) => r.title + ' работает по брифу: в цепочку автоматически встанет ' + (staff.catalog.find((x) => x.id === req)?.title ?? req))) : [];
  const groupHasData = (keys: Array<keyof typeof DOSSIER_LIMITS>) => Boolean(clientForm) && keys.some((k) => String((clientForm as unknown as Record<string, string | undefined>)[k] ?? '').trim().length > 0);
  const dossierField = (label: string, key: keyof typeof DOSSIER_LIMITS, placeholder: string, area = false) => clientForm ? (
    <label className='field' key={key}><span>{label}{prefillLow.includes(key) ? <em className='low-note'>уточнить</em> : null} <em className='counter'>{(clientForm[key] ?? '').length}/{DOSSIER_LIMITS[key]}</em></span>{area ? <textarea value={clientForm[key] ?? ''} maxLength={DOSSIER_LIMITS[key]} placeholder={placeholder} onChange={(e) => setClientForm({ ...clientForm, [key]: e.target.value })} /> : <input value={clientForm[key] ?? ''} maxLength={DOSSIER_LIMITS[key]} placeholder={placeholder} onChange={(e) => setClientForm({ ...clientForm, [key]: e.target.value })} />}</label>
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
  const presetsWith = (id: string) => (staff?.presets ?? []).filter((p) => p.enabled.includes(id)).map((p) => p.title);
  const shopFreeAlt = (id: string) => id === 'copywriter' ? 'Брифёр (/brief) — готовый текст пишешь сам.' : id === 'cluster' ? 'Брифёр (/brief) — ТЗ по теме без семантики.' : 'Брифёр (/brief) — ТЗ на статью, посты по нему пишешь сам.';
  const goTab = (t: Tab) => { haptic('tap'); setTab(t); };
  const openNewClient = () => { haptic('tap'); resetPrefill(); setTab('clients'); setClientForm({ ...EMPTY_CLIENT }); };
  const openFirstClient = () => { const c = clients[0]; if (c) { setTab('clients'); void openClientForm(c); } else openNewClient(); };
  const openTelegram = (url: string) => { haptic('tap'); const w = tg(); if (w?.openTelegramLink) w.openTelegramLink(url); else window.open(url, '_blank'); };
  const groupBound = (accountInfo?.groups.length ?? dash?.groups?.length ?? 0) > 0;
  const selectedPreset = staff?.presets.find((p) => p.id === staffPreset);
  // Первый экран штата: четыре пресета, с которых реально начинают. Остальные - за «Ещё N».
  const topPresetIds = ['audit', 'social', 'seo', 'full'];
  const presetGroups = (() => {
    const all = staff?.presets ?? [];
    const top = topPresetIds.map((id) => all.find((p) => p.id === id)).filter((p): p is StaffPreset => Boolean(p));
    const rest = all.filter((p) => !topPresetIds.includes(p.id));
    const activeHidden = rest.find((p) => p.id === staffPreset);
    return { top: activeHidden ? [...top, activeHidden] : top, rest };
  })();
  const presetChip = (p: StaffPreset) => <button key={p.id} className={'preset-chip' + (staffPreset === p.id ? ' active' : '')} aria-pressed={staffPreset === p.id} onClick={() => applyPreset(p)}>{staffPreset === p.id ? '✓ ' : ''}{p.title}</button>;
  const learnSteps: Array<{ id: string; title: string; done: boolean; what: string; where: string; copyText?: string; goLabel: string; go: () => void; result: string }> = [
    { id: 'bind', title: 'Привяжи группу к аккаунту', done: groupBound, what: 'Без привязки штат не знает, какая группа твоя, и клиенты не появятся в пульте.', where: 'В Telegram: открой свою группу, вставь команду в General и отправь.', copyText: '/bind', goLabel: 'Открыть Тимлида', go: () => openTelegram('https://t.me/NeuroMarketLeadBot'), result: 'Группа станет аккаунтом, участники группы — твоей командой.' },
    { id: 'client', title: 'Создай первого клиента', done: clients.length > 0, what: 'Один клиент — одна тема в группе и одно досье. Начни с названия и услуг, остальное можно дозаполнить позже.', where: 'Здесь в пульте: кнопка справа откроет форму нового клиента. Или в теме группы — командой /client.', copyText: '/client Название — услуги', goLabel: 'Открыть форму клиента', go: openNewClient, result: 'Клиент появится во вкладке «Клиенты», штат будет знать, о ком идёт речь.' },
    { id: 'dossier', title: 'Заполни досье клиента', done: clients.some((c) => c.business && c.business !== c.name), what: 'Досье читают все сотрудники. Чем точнее услуги, город, сайт и контакты — тем точнее результат. Сайт особенно важен для SEO-аналитика.', where: 'Здесь в пульте: кнопка справа откроет досье первого клиента. Шаблон ниже вставь в поле «Примечания» и замени точки своими данными.', copyText: 'Цены: … Сроки: … Ограничения: …', goLabel: 'Открыть досье клиента', go: openFirstClient, result: 'Штат перестанет задавать лишние вопросы и не будет выдумывать факты.' },
    { id: 'staff', title: 'Выбери состав штата', done: staffEnabled.length > 0, what: 'Состав — это кто будет работать над целью. Для старта хватит пресета «Аудит и главная»: SEO-аналитик и Брифёр бесплатны.', where: 'Здесь в пульте: вкладка «Штат». Выбери пресет сверху, проверь переключатели и нажми «Сохранить состав».', copyText: selectedPreset ? '/goal ' + selectedPreset.goal_example : '/goal увеличить заявки с сайта', goLabel: 'Открыть Штат', go: () => goTab('staff'), result: 'В цепочке /goal будут работать только выбранные сотрудники.' },
    { id: 'goal', title: 'Поставь первую цель', done: used > 0, what: 'Цель — это задача штату обычными словами. Тимлид сам разложит её на шаги и вернётся с результатом в ту же тему.', where: 'В Telegram: открой тему клиента в группе, вставь цель ниже и отправь. Кнопка справа откроет Тимлида — оттуда перейди в свою группу.', copyText: '/goal увеличить заявки с сайта', goLabel: 'Открыть Тимлида', go: () => openTelegram('https://t.me/NeuroMarketLeadBot'), result: 'Штат начнёт работу: анализ, ТЗ и следующие шаги появятся в теме клиента.' },
    { id: 'shop', title: 'Подключи платных, если нужны', done: quota?.plan === 'team' || quota?.plan === 'start' || quota?.plan === 'trial', what: 'Бесплатный штат работает полностью. Платные сотрудники добавляют следующий уровень: кластеры ключей, соцсети и готовые тексты.', where: 'Здесь в пульте: вкладка «Магазин». Сначала попробуй бесплатные 7 дней, потом решай про оплату.', goLabel: 'Открыть Магазин', go: () => goTab('shop'), result: 'Платные сотрудники сами появятся во вкладке «Штат».' },
  ];
  const learnDoneCount = learnSteps.filter((s) => s.done).length;
  const nextLearnStep = learnSteps.find((s) => !s.done);
  const learnCommands: Array<{ text: string; hint: string; goLabel: string; go: () => void }> = [
    { text: '/goal увеличить заявки с сайта', hint: 'Главная команда: штат сам выберет сотрудников под цель.', goLabel: 'Тимлид', go: () => openTelegram('https://t.me/NeuroMarketLeadBot') },
    { text: '/client Название — услуги', hint: 'Быстро создать или уточнить досье прямо в теме клиента.', goLabel: 'Форма клиента', go: openNewClient },
    { text: '/brief тема статьи', hint: 'Брифёр сделает ТЗ копирайтеру: структура, ключи, требования.', goLabel: 'Штат', go: () => goTab('staff') },
    { text: '/analyze https://конкурент.ru', hint: 'SEO-аналитик разберёт страницу конкурента и точки роста.', goLabel: 'Штат', go: () => goTab('staff') },
    { text: '/cluster ключ1, ключ2', hint: 'Кластеризатор соберёт кластеры ключей и структуру страниц.', goLabel: 'Магазин', go: () => goTab('shop') },
    { text: '/smm контент-план на 2 недели', hint: 'SMM-контент сделает план и посты под площадки клиента.', goLabel: 'Магазин', go: () => goTab('shop') },
  ];
  return (
    <div className='app'>
      <header className='topbar'>
        <div className='topbar-title'><span className='logo-mark'><Icon name='bolt' size={17} /></span><span><b>Neuro_M_A</b><small>Пульт</small></span></div>
        <button className='iconbtn' aria-label='Обновить' onClick={() => { haptic('tap'); void load(); }}><Icon name='refresh' /></button>
      </header>
      <main className='page'>
        {tab === 'home' ? (
          <div>
            {loading ? (
              <section className='panel status-panel' aria-hidden='true'>
                <div className='status-copy'>
                  <div className='skeleton-line title' />
                  <div className='skeleton-line' />
                  <div className='skeleton-line w70' />
                  <div className='skeleton-line w40' />
                </div>
                <div className='skeleton-btn' />
              </section>
            ) : (
            <section className='panel status-panel'>
              <div className='status-copy'>
                <h2>Привет{dash && dash.name ? ', ' + dash.name : ''}</h2>
                <p className='hint'>{activeClient ? 'Бот работает с клиентом «' + activeClient.name + '». ' : ''}{readyClient ? 'Досье готово: ' + readyClient.name + '. Выбери задачу ниже или напиши Тимлиду своими словами.' : 'Сначала досье бизнеса: пришли Тимлиду ссылку на сайт или «Название, Город» — он соберёт досье сам.'}</p>
                <p className='status-line'>Сегодня использовано {used} из {limit <= 0 ? 'без лимита' : String(limit)} запросов</p>
                <div className='progress-track'><span style={{ width: (limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0) + '%' }} /></div>
              </div>
              <button className='btn' onClick={() => openTelegram('https://t.me/NeuroMarketLeadBot')}>{readyClient ? 'Открыть Тимлида' : 'Собрать досье у Тимлида'}</button>
            </section>
            )}
            <section className='panel starter-panel'>
              <div className='panel-head'><b>Что делаем?</b><button className='info-btn' aria-label='Подробнее: Что делаем' onClick={() => setInfo({ title: 'Что делаем?', body: 'Любая задача откроет Тимлида. Напиши её своими словами: Тимлид покажет, как понял задачу, и начнёт после твоего подтверждения.' })}>?</button></div>
              <div className='starter-grid'>
                {[
                  { icon: 'search' as IconName, title: 'Разобрать конкурента', hint: 'один сайт: что работает и что перенять' },
                  { icon: 'trend' as IconName, title: 'Больше звонков и заявок', hint: 'план роста обращений с сайта' },
                  { icon: 'message' as IconName, title: 'Контент на 2 недели', hint: 'план и готовые посты под площадки' },
                  { icon: 'pen' as IconName, title: 'Своя задача', hint: 'напиши обычными словами, без команд' },
                ].map((t) => (
                  <div className='starter-task' key={t.title}>
                    <button className='row-main' onClick={() => openTelegram('https://t.me/NeuroMarketLeadBot')}>
                      <span className='action-icon'><Icon name={t.icon} size={19} /></span>
                      <span className='action-copy'><b>{t.title}</b></span>
                      <span className='chev'><Icon name='chevron' size={17} /></span>
                    </button>
                    <button className='info-btn' aria-label={'Подробнее: ' + t.title} onClick={() => setInfo({ title: t.title, body: t.hint + '.\n\nОткроется Тимлид: напиши задачу своими словами, он покажет понимание и начнёт после подтверждения.' })}>?</button>
                  </div>
                ))}
              </div>
            </section>
            <section className='panel'>
              <div className='panel-head'><b>Последние задачи</b><span>как получен результат</span></div>
              {tasks.length ? tasks.map((t) => (
                <details className='task-run' key={t.run_id}>
                  <summary>
                    <span><b>{t.title}</b><small>{new Date(t.started_at).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}{t.duration_ms ? ' · ' + Math.max(1, Math.round(t.duration_ms / 1000)) + ' с' : ''}</small></span>
                    <span className={'status-pill' + (t.status === 'delivered' || t.status === 'completed' ? ' on' : '')}>{t.status === 'delivered' ? '✓ Готово' : t.status === 'completed' ? '✓ Собрано' : t.status === 'failed' ? '⚠ Не получилось' : '● В работе'}</span>
                  </summary>
                  <ol className='task-timeline'>
                    {t.steps.length ? t.steps.map((s, i) => <li key={i}><span>{s.status === 'failed' ? '⚠' : s.status === 'started' ? '●' : '✓'}</span><span>{s.title}{s.summary ? <small>{s.summary}</small> : null}</span></li>) : <li><span>●</span><span>Шаги появятся по мере работы</span></li>}
                  </ol>
                  {t.sources.length ? <p className='hint'>Источники: {t.sources.map((s) => <a key={s} href={s} target='_blank' rel='noreferrer'>{s}</a>)}</p> : null}
                </details>
              )) : loading ? <p className='hint'>Загружаю задачи…</p> : <p className='hint'>Пока пусто. После первой задачи здесь будет видно план, шаги, источники и время — без магии «задача → ответ».</p>}
            </section>
            <ActivityChart data={activity} />
            <div className='action-grid'>
              <div className='action-row'><button className='action-btn primary' onClick={() => { haptic('tap'); setShowGoal(!showGoal); }}><span className='action-icon'><Icon name='target' size={19} /></span><span className='action-copy'><b>Поставить цель</b></span><span className='chev'><Icon name='chevron' size={17} /></span></button><button className='info-btn' aria-label='Подробнее: Поставить цель' onClick={() => setInfo({ title: 'Поставить цель', body: 'Например: больше заявок с сайта.\n\nТимлид покажет, как понял задачу, и начнёт после твоего «Делать».' })}>?</button></div>
              <div className='action-row'><button className='action-btn' onClick={() => { haptic('tap'); setTab('clients'); }}><span className='action-icon'><Icon name='folder' size={19} /></span><span className='action-copy'><b>Мои клиенты</b></span><span className='row-meta'>{clientGroups.length}</span><span className='chev'><Icon name='chevron' size={17} /></span></button><button className='info-btn' aria-label='Подробнее: Мои клиенты' onClick={() => setInfo({ title: 'Мои клиенты', body: 'Досье клиентов: услуги, город, сайт и контакты. Штат читает досье перед каждой задачей.' })}>?</button></div>
              <div className='action-row'><button className='action-btn' onClick={() => { haptic('tap'); setTab('staff'); }}><span className='action-icon'><Icon name='team' size={19} /></span><span className='action-copy'><b>Что умеет штат</b></span><span className='row-meta'>{employees.length}</span><span className='chev'><Icon name='chevron' size={17} /></span></button><button className='info-btn' aria-label='Подробнее: Что умеет штат' onClick={() => setInfo({ title: 'Что умеет штат', body: 'Сотрудники и состав цепочки /goal. Подробности о каждом сотруднике — по кнопке «?» в его строке.' })}>?</button></div>
            </div>
            {showGoal ? <div className='goal-card'><b>Напиши Тимлиду своими словами:</b><code>нужно больше заявок с сайта за 2 месяца</code><button className='btn' onClick={() => void copy('нужно больше заявок с сайта за 2 месяца')}>Скопировать пример</button></div> : null}
            {!loading && onboardDone < 3 ? (
              <section className='panel onboard'>
                <div className='panel-head'><b>Старт со штатом</b><span>{onboardDone} из 3</span></div>
                <div className='progress-track'><span style={{ width: (onboardDone / 3) * 100 + '%' }} /></div>
                <div className='steps'>
                  {[
                    { done: clients.length > 0, title: 'Пришли сайт бизнеса Тимлиду', body: 'Или «Название, Город» — досье соберётся само.' },
                    { done: Boolean(readyClient), title: 'Проверь досье', body: 'Уверенное подтвердится само, спорное попросит «Верно».' },
                    { done: used > 0, title: 'Выбери первую задачу', body: 'Конкурент, звонки или контент — результат с объяснением шагов.' },
                  ].map((s, i) => <div className={'step' + (s.done ? ' done' : '')} key={s.title}><span className='step-num'>{s.done ? <Icon name='check' size={14} /> : i + 1}</span><b>{s.title}</b><button className='info-btn' aria-label={'Подробнее: ' + s.title} onClick={() => setInfo({ title: s.title, body: s.body })}>?</button></div>)}
                </div>
              </section>
            ) : null}
          </div>
        ) : null}
        {tab === 'staff' ? (
          <div>
            <div className='page-head'><h2>Штат</h2><button className='info-btn' aria-label='Подробнее: Штат' onClick={() => setInfo({ title: 'Штат', body: 'Кто работает в цепочке /goal. Подробности о сотруднике — по кнопке «?» в его строке.' })}>?</button></div>
            {staff ? (
              <div className='panel'>
                <div className='panel-head'><b>Состав для /goal</b><span>{staffEnabled.length} из {staff.limits.maxActive} выбрано</span></div>
                <div className='preset-strip'>
                  {presetGroups.top.map(presetChip)}
                  {presetsOpen ? presetGroups.rest.map(presetChip) : null}
                  {presetGroups.rest.length ? <button className='preset-more' aria-expanded={presetsOpen} onClick={() => { haptic('tap'); setPresetsOpen(!presetsOpen); }}>{presetsOpen ? 'Свернуть' : 'Ещё ' + presetGroups.rest.length}</button> : null}
                  <button className='info-btn' aria-label='Подробнее о пресете' onClick={showPresetInfo}>?</button>
                </div>
                <div className='staff-list'>
                  {staff.catalog.map((r) => {
                    const selected = staffEnabled.includes(r.id);
                    const m = empMeta({ id: r.id, username: '', title: r.title, does: r.does, command: r.command } as Emp);
                    return (
                      <div className={'staff-row' + (selected ? ' selected' : '')} key={r.id}>
                        <span className='staff-avatar'><Icon name={m.icon} size={20} /></span>
                        <span className='emp-copy'><b>{r.title}</b>{!r.available || r.tier === 'paid' ? <span className='emp-meta'>{!r.available ? 'скоро' : 'платный'}</span> : null}</span>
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
            <div className='page-head'><h2>Магазин</h2><button className='info-btn' aria-label='Подробнее: Магазин' onClick={() => setInfo({ title: 'Магазин', body: 'Сначала — что даст покупка для твоей задачи, потом цена. Пробный период — бесплатно 7 дней, оплата только после него.' })}>?</button></div>
            {shop?.trial_available ? <div className='panel trial-card'><div className='panel-head'><b>Попробовать бесплатно 7 дней</b><button className='info-btn' aria-label='Подробнее: Пробный период' onClick={() => setInfo({ title: 'Пробный период', body: 'Все платные сотрудники сразу: готовые тексты, кластеры ключей и контент-план. Без оплаты сейчас — решишь после первой задачи.' })}>?</button></div><button className='btn' disabled={trialBusy} onClick={() => void activateTrial()}>{trialBusy ? 'Включаю…' : 'Включить пробный период'}</button></div> : null}
            {quota && quota.plan !== 'free' ? <div className='panel'><div className='panel-head'><b>Тариф: {quota.plan === 'team' ? 'Команда' : quota.plan === 'start' ? 'Старт' : 'Пробный период'}</b><span>{quota.warn ? 'Лимит почти исчерпан' : 'Активен'}</span></div></div> : null}
            {(() => { const current = shop?.entitlements?.find((en) => en.kind === 'employee' && en.status === 'active')?.employee_id ?? null; if (!current || !shop) return null; const others = shop.products.filter((p) => p.id !== current); if (!others.length) return null; return <div className='panel'><b>«Старт»: сейчас {shop.products.find((p) => p.id === current)?.title ?? current}</b><p className='hint'>Бесплатная смена сотрудника — 1 раз в 30 дней.</p>{others.map((p) => <button key={p.id} className='btn ghost small' disabled={switchBusy === p.id} onClick={() => void switchStart(p.id)}>{switchBusy === p.id ? 'Меняю…' : 'Сменить на ' + p.title}</button>)}</div>; })()}
            {shop?.entitlements?.length ? <div className='panel'><b>Мои подписки</b>{shop.entitlements.map((en, i) => <p className='hint' key={i}>{en.kind === 'team' ? 'Команда' : en.employee_id} — до {new Date(en.expires_at).toLocaleDateString('ru-RU')}</p>)}</div> : null}
            <div className='panel panel-head'><b>Что откроется для задач</b><button className='info-btn' aria-label='Подробнее: Что откроется для задач' onClick={() => setInfo({ title: 'Что откроется для задач', body: 'Разобрать конкурента — Кластеризатор: структура страниц по ключам.\n\nБольше звонков — Копирайтер: готовый текст страницы.\n\nКонтент на 2 недели — SMM-контент и Копирайтер: план и посты.' })}>?</button></div>
            <div className='chip-row shop-filters'>
              <button className={'chip' + (shopFilter === 'all' ? ' active' : '')} onClick={() => setShopFilter('all')}>Все</button>
              <button className={'chip' + (shopFilter === 'team' ? ' active' : '')} onClick={() => setShopFilter('team')}>Команда $49</button>
              <button className={'chip' + (shopFilter === 'paid' ? ' active' : '')} onClick={() => setShopFilter('paid')}>Поштучно $19</button>
              <button className={'chip' + (shopFilter === 'free' ? ' active' : '')} onClick={() => setShopFilter('free')}>Бесплатные</button>
            </div>
            {shop ? (
              <div className='shop-grid'>
                {(shopFilter === 'all' || shopFilter === 'team' ? [shop.team] : []).map((p) => { const inCart = cart.includes(p.id); return (
                  <div className='shop-row featured' key={p.id}>
                    <span className='staff-avatar'><Icon name='crown' size={20} /></span>
                    <span className='emp-copy'><b>{p.title}</b><span className='emp-meta'>Рекомендуем</span></span>
                    <span className='shop-price'><b>{'$' + p.price_usd}</b><span>/мес</span></span>
                    <button className='info-btn' aria-label={'Подробнее: ' + p.title} onClick={() => setInfo({ title: p.title, body: p.does + '\n\nЧто входит: все платные сотрудники сразу — Копирайтер, Кластеризатор, SMM-контент. Поштучно — $57/мес, в «Команде» — $49/мес.' })}>?</button>
                    <button className='btn small ghost' onClick={() => toggleCart(p.id)}>{inCart ? 'В наборе ✓' : 'В набор'}</button>
                  </div>
                ); })}
                {(shopFilter === 'all' || shopFilter === 'paid' ? shop.products : []).map((p) => { const m = empMeta({ id: p.id, username: '', title: p.title, does: p.does, command: p.command } as Emp); const inCart = cart.includes(p.id); return (
                  <div className='shop-row' key={p.id}>
                    <span className='staff-avatar'><Icon name={m.icon} size={20} /></span>
                    <span className='emp-copy'><b>{p.title}</b><span className='emp-meta'>платный</span></span>
                    <span className='shop-price'><b>{'$' + p.price_usd}</b><span>/мес</span></span>
                    <button className='info-btn' aria-label={'Подробнее: ' + p.title} onClick={() => setInfo({ title: p.title, body: p.does + '\n\nЧто получишь: ' + m.result + (presetsWith(p.id).length ? '\n\nВходит в пресеты: ' + presetsWith(p.id).join(', ') : '') + '\n\nБесплатная альтернатива: ' + shopFreeAlt(p.id), command: p.command })}>?</button>
                    <button className='btn small ghost' onClick={() => toggleCart(p.id)}>{inCart ? 'В наборе ✓' : 'В набор'}</button>
                  </div>
                ); })}
                {(shopFilter === 'all' || shopFilter === 'free' ? shop.free : []).map((f) => { const m = empMeta({ id: f.id, username: '', title: f.title, does: f.does, command: f.command } as Emp); return (
                  <div className='shop-row' key={f.id}>
                    <span className='staff-avatar'><Icon name={m.icon} size={20} /></span>
                    <span className='emp-copy'><b>{f.title}</b><span className='emp-meta'>бесплатно</span></span>
                    <button className='info-btn' aria-label={'Подробнее: ' + f.title} onClick={() => setInfo({ title: f.title, body: f.does + '\n\nЧто получишь: ' + m.result, command: f.command })}>?</button>
                  </div>
                ); })}
              </div>
            ) : <div className='empty'>Загружаю каталог…</div>}
            <div className='panel'>
              <div className='panel-head'><b>Частые вопросы</b><span>оплата и сроки</span></div>
              {SHOP_FAQ.map((f) => <details className='faq-item' key={f.q}><summary>{f.q}</summary><p className='hint'>{f.a}</p></details>)}
            </div>
            {cart.length ? <div className='cart-bar'><span><b>{'Мой набор: ' + cart.length}</b><small>{' · $' + cartTotal + '/мес'}</small></span><button className='btn' disabled={paying} onClick={() => void checkout()}>{paying ? 'Открываю счёт…' : 'Оформить · $' + cartTotal + '/мес'}</button></div> : null}
          </div>
        ) : null}
        {tab === 'clients' ? (
          <div>
            <div className='page-head'><h2>Мои клиенты</h2><button className='info-btn' aria-label='Подробнее: Мои клиенты' onClick={() => setInfo({ title: 'Мои клиенты', body: 'Клиент — это тема в группе твоего аккаунта. Досье читают все сотрудники: чем точнее поля, тем точнее результат. Чужие аккаунты твоих клиентов не видят.' })}>?</button></div>
            <button className='btn add-client' onClick={() => { haptic('tap'); resetPrefill(); setClientForm({ ...EMPTY_CLIENT }); }}><Icon name='plus' size={17} /> Добавить клиента</button>
            {clients.length > 3 ? <input className='search' value={clientQuery} onChange={(e) => setClientQuery(e.target.value)} placeholder='Поиск по клиентам…' /> : null}
            {clients.length === 0 ? <div className='empty'>Пока нет клиентов. Создай тему в группе — черновик досье появится сам, или добавь клиента кнопкой выше. Группа привязывается командой /bind у Тимлида.</div> : visibleClients.length === 0 ? <div className='empty'>Никого не нашлось по этому запросу.</div> : (
              <div className='card-list'>
                {visibleClients.map(({ client: c, count }, i) => (
                  <div className='emp-row client-row' key={c.id ?? c.thread_id} style={{ animationDelay: i * 60 + 'ms' }}>
                    <button className='row-main' aria-label={'Открыть досье: ' + c.name} onClick={() => { haptic('tap'); void openClientForm(c); }}>
                      <span className={'staff-avatar g' + ((i % 4) + 1)}>{c.name.slice(0, 1)}</span>
                      <span className='emp-copy'><b>{c.name}</b><small>{clientSubtitle(c)}</small>{clientRegion(c) || count > 1 ? <span className='chip-row'>{clientRegion(c) ? <span className='meta-chip'>{clientRegion(c)}</span> : null}{c.completeness ? <span className='meta-chip'>Досье {c.completeness.filled}/{c.completeness.total}</span> : null}{activeClientId === c.id ? <span className='meta-chip active'>активный</span> : null}{count > 1 ? <span className='meta-chip warn'>{count} темы с тем же досье</span> : null}</span> : null}</span>
                      <span className='chev'><Icon name='chevron' size={18} /></span>
                    </button>
                    {c.id && activeClientId === c.id ? <span className='pick-btn on' aria-label={'Активный клиент: ' + c.name}><Icon name='check' size={17} /></span> : c.id ? <button className='pick-btn' aria-label={'Работать с клиентом ' + c.name} onClick={() => void activateClient(c)}><Icon name='target' size={17} /></button> : null}
                  </div>
                ))}
              </div>
            )}
            {clientForm ? (
              <div className='sheet' onClick={() => { resetPrefill(); setClientForm(null); setOpenClient(null); }}>
                <div className='sheet-card' onClick={(e) => e.stopPropagation()}>
                  <div className='sheet-head'>
                    <span className='staff-avatar g1'>{(clientForm.name || 'К').slice(0, 1)}</span>
                    <span><h3>{clientForm.id ? 'Досье клиента' : 'Новый клиент'}</h3><small>{clientForm.completeness ? 'Заполнено ' + clientForm.completeness.filled + '/' + clientForm.completeness.total + (clientForm.completeness.missing.length ? ' · не хватает: ' + clientForm.completeness.missing.join(', ') : '') : 'Собери досье по ссылке или заполни название и услуги — остальное можно позже'}</small></span>
                    <button className='iconbtn' aria-label='Закрыть' onClick={() => { resetPrefill(); setClientForm(null); setOpenClient(null); }}><Icon name='close' size={18} /></button>
                  </div>
                  {!clientForm.id ? (
                    <div className='prefill'>
                      <label className='field'><span>Собрать досье за тебя</span><input value={prefillQuery} onChange={(e) => setPrefillQuery(e.target.value)} placeholder='chekgorit.ru или Чек-Горит, Алчевск' onKeyDown={(e) => { if (e.key === 'Enter') void runPrefill(); }} /></label>
                      <div className='sheet-actions'>
                        <button className='btn ghost' disabled={prefillBusy || !prefillQuery.trim()} onClick={() => void runPrefill()}>{prefillBusy ? 'Собираю: сайт, поиск, соцсети…' : <><Icon name='search' size={16} /> Собрать по ссылке</>}</button>
                      </div>
                      {prefillNote ? <p className='hint'>{prefillNote}</p> : <p className='hint'>Дай ссылку на сайт или «Название, Город» — заполню услуги, контакты и площадки. Ничего не сохраняется, пока не нажмёшь «Сохранить».</p>}
                    </div>
                  ) : null}
                  {dossierField('Название', 'name', 'Например: Чек-Горит')}
                  {dossierField('Чем занимается', 'business', 'Услуги и продукты одной фразой', true)}
                  <details className='fieldgroup' open={groupHasData(['region', 'site', 'contacts']) || undefined}>
                    <summary>Контакты и география</summary>
                    {dossierField('География', 'region', 'Город и радиус, например: Алчевск +35 км')}
                    {dossierField('Сайт', 'site', 'example.ru или https://example.ru')}
                    {dossierField('Контакты', 'contacts', 'Телефон, почта, мессенджер')}
                  </details>
                  <details className='fieldgroup' open={groupHasData(['smm_platforms', 'smm_topics', 'smm_frequency', 'tone']) || undefined}>
                    <summary>Соцсети и SMM</summary>
                    {dossierField('Площадки', 'smm_platforms', 'Telegram, ВК, Reels — где публикуем')}
                    {dossierField('Рубрики', 'smm_topics', 'Советы, кейсы, разборы ошибок', true)}
                    {dossierField('Частота постов', 'smm_frequency', 'Например: 3 раза в неделю')}
                    {dossierField('Тон общения', 'tone', 'деловой, на «вы»')}
                  </details>
                  <details className='fieldgroup' open={groupHasData(['notes', 'competitors']) || undefined}>
                    <summary>Примечания и конкуренты</summary>
                    {dossierField('Примечания', 'notes', 'Цены, сроки, ограничения — всё, что штат обязан учитывать', true)}
                    {dossierField('Ближайшие конкуренты', 'competitors', 'Каждая строка: имя | vk.com/группа | чем похож / чем отличается', true)}
                    <div className='comp-find'>
                      <button className='btn small ghost' disabled={compBusy || !clientForm.business.trim()} onClick={() => void findCompetitors()}>{compBusy ? 'Ищу по поиску…' : 'Найти конкурентов'}</button>
                      {compCands.length ? <div className='comp-list'>{compCands.map((c) => <label className='comp-row' key={c.url}><input type='checkbox' checked={compPicked.includes(c.url)} onChange={() => toggleComp(c.url)} /><span><b>{c.name}</b><small>{c.url}</small><small>{c.reasons.join(' · ')}</small></span></label>)}</div> : null}
                      {compCands.length ? <button className='btn small' disabled={!compPicked.length} onClick={addCompetitors}>Добавить выбранных: {compPicked.length}</button> : null}
                    </div>
                  </details>
                  {clientForm.id && staff ? <label className='field'><span>Состав штата для этого клиента</span><select value={clientStaffPreset} onChange={(e) => void applyClientPreset(e.target.value)}><option value='' disabled>Как у аккаунта</option><option value='custom'>Свой состав</option>{staff.presets.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}</select></label> : null}
                  <p className='hint'>Сохраняется только по кнопке ниже. «Заполнить заново» очищает поля на экране, но старое досье в базе не трогает до сохранения.</p>
                  <div className='sheet-actions'>
                    <button className='btn' disabled={savingClient || !clientForm.name.trim() || !clientForm.business.trim()} onClick={() => void saveClient()}>{savingClient ? 'Сохраняю…' : 'Сохранить'}</button>
                    <button className='btn ghost' onClick={refillClient}>Заполнить заново</button>
                    <button className='btn ghost' onClick={() => void copy('/goal увеличить заявки с сайта')}><Icon name='target' size={17} /> Цель</button>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
        {tab === 'learn' ? (
          <div>
            <div className='page-head'><h2>Обучение</h2><button className='info-btn' aria-label='Подробнее: Обучение' onClick={() => setInfo({ title: 'Обучение', body: 'Иди по шагам сверху вниз. У каждого шага есть готовый текст для вставки и кнопка перехода туда, где его нужно вставить. Подробности шага — по кнопке «?».' })}>?</button></div>
            <section className='panel learn-progress'>
              <div className='panel-head'><b>Твой прогресс: {dash?.onboarding?.done ?? learnDoneCount}/{dash?.onboarding?.total ?? learnSteps.length}</b><span>{nextLearnStep ? 'Далее: ' + nextLearnStep.title : 'Все шаги готовы'}</span></div>
              <div className='progress-track'><span style={{ width: Math.round((learnDoneCount / learnSteps.length) * 100) + '%' }} /></div>
            </section>
            {learnSteps.map((s, i) => {
              const current = !s.done && learnSteps.slice(0, i).every((x) => x.done);
              return (
                <div className={'learn-step-card' + (s.done ? ' done' : '') + (current ? ' current' : '')} key={s.id}>
                  <div className='learn-step-head'>
                    <span className='learn-num'>{s.done ? <Icon name='check' size={14} /> : i + 1}</span>
                    <span className='emp-copy'><b>{s.title}</b></span>
                    <span className={'status-pill' + (s.done ? ' on' : '')}>{s.done ? 'Готово' : current ? 'Сейчас' : 'Потом'}</span>
                    <button className='info-btn' aria-label={'Подробнее: ' + s.title} onClick={() => setInfo({ title: s.title, body: s.what + '\n\nГде делать: ' + s.where + '\n\nЧто будет: ' + s.result })}>?</button>
                  </div>
                  {s.copyText ? <div className='cmd-box learn-copy'><code>{s.copyText}</code><button className='copy-btn' onClick={() => void copy(s.copyText as string)}><Icon name='copy' size={15} /> Копировать</button></div> : null}
                  <div className='learn-actions'><button className='btn small' onClick={s.go}>{s.goLabel} <Icon name='chevron' size={15} /></button></div>
                </div>
              );
            })}
            <div className='panel'>
              <div className='panel-head'><b>Команды штата</b><span>вставляй в тему клиента</span></div>
              {learnCommands.map((c) => (
                <div className='learn-cmd' key={c.text}>
                  <code>{c.text}</code>
                  <button className='info-btn' aria-label={'Подробнее: ' + c.text} onClick={() => setInfo({ title: c.text, body: c.hint, command: c.text })}>?</button>
                  <div className='learn-actions'>
                    <button className='copy-btn' onClick={() => void copy(c.text)}><Icon name='copy' size={15} /> Копировать</button>
                    <button className='btn ghost small' onClick={c.go}>{c.goLabel} <Icon name='chevron' size={15} /></button>
                  </div>
                </div>
              ))}
            </div>
            <div className='panel panel-head'>
              <b>Как устроен аккаунт</b>
              <button className='info-btn' aria-label='Подробнее: Как устроен аккаунт' onClick={() => setInfo({ title: 'Как устроен аккаунт', body: 'Аккаунт создаётся сам по твоему Telegram ID при первом входе. Регистрация не нужна.\n\nОдна группа = один аккаунт. Владелец привязывает её командой /bind, участники группы становятся командой.\n\nОдин клиент = одна тема в группе. Контексты клиентов не смешиваются.\n\nДосье — общая память о клиенте: услуги, город, сайт, контакты. Его читают все сотрудники перед работой.' })}>?</button>
            </div>
          </div>
        ) : null}
        {tab === 'profile' ? (
          <div>
            <h2>Мои настройки</h2>
            <div className='profile-row'><span className='staff-avatar g1'>{(settings?.display_name || dash?.name || 'П').slice(0, 1)}</span><span><b>{settings?.display_name || dash?.name || 'Пользователь'}</b><small>Пульт штата · {employees.length} сотрудника</small></span></div>
            {accountInfo ? <div className='learn-card'><b>{accountInfo.account.name}</b><p className='hint'>{roleLabel(accountInfo.account.role)} · тариф {accountInfo.account.plan === 'free' ? 'бесплатный' : accountInfo.account.plan}</p>{accountInfo.accounts.length > 1 ? <label className='field'><span>Активный аккаунт</span><select value={accountInfo.account.id} onChange={(e) => void switchAccount(Number(e.target.value))}>{accountInfo.accounts.map((a) => <option key={a.id} value={a.id}>{a.name} — {roleLabel(a.role)}</option>)}</select></label> : null}<p className='hint'>{accountInfo.groups.length ? 'Групп привязано: ' + accountInfo.groups.length : 'Группа ещё не привязана: напиши /bind Тимлиду в своей группе.'}</p><b>Участники</b>{accountInfo.members.map((m) => <div className='member-row' key={m.tg_user_id}><span><b>{m.first_name || m.username || m.tg_user_id}</b><small>{roleLabel(m.role)}{m.status === 'disabled' ? ' · отключён' : ''}</small></span>{accountInfo.account.role === 'owner' && m.role !== 'owner' ? <button className='btn ghost small' onClick={() => void toggleMember(m)}>{m.status === 'disabled' ? 'Включить' : 'Отключить'}</button> : null}</div>)}</div> : null}
            {settings ? (
              <div>
                <label className='field'><span>Как к тебе обращаться</span><input value={settings.display_name} onChange={(e) => setSettings({ ...settings, display_name: e.target.value })} /></label>
                <label className='field'><span>Оформление</span><select value={settings.appearance} onChange={(e) => setSettings({ ...settings, appearance: e.target.value as UserSettings['appearance'] })}><option value='system'>Как в Telegram</option><option value='light'>Светлое</option><option value='dark'>Тёмное</option></select></label>
                <label className='field'><span>Язык интерфейса</span><select value={settings.language} onChange={(e) => setSettings({ ...settings, language: e.target.value as UserSettings['language'] })}><option value='ru'>Русский</option><option value='en'>English</option></select></label>
                <label className='field'><span>Компактный режим списков</span><select value={settings.compact_mode ? 'on' : 'off'} onChange={(e) => setSettings({ ...settings, compact_mode: e.target.value === 'on' })}><option value='off'>Обычные списки</option><option value='on'>Компактные</option></select></label>
                <button className='btn' disabled={saving} onClick={() => void saveSettings()}>{saving ? 'Сохраняю…' : 'Сохранить'}</button>
              </div>
            ) : <div className='empty'>Загружаю настройки…</div>}
            <div className='panel panel-head'><b>Доступ и лимиты</b><button className='info-btn' aria-label='Подробнее: Доступ и лимиты' onClick={() => setInfo({ title: 'Доступ и лимиты', body: 'Лимиты запросов и доступ к штату задаёт владелец проекта. Если нужно больше запросов — напиши Тимлиду в группе.' })}>?</button></div>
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
