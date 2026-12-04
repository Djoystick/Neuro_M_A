import { useCallback, useEffect, useState } from "react";
import { ApiError, clearSession, getJson, haptic, loginWithCode, setSessionToken } from "./api";
import type { Dashboard, Employee, SettingsResponse, UserSettingsResponse, Usage } from "./types";
import { Overview, Staff, UsageScreen } from "./screens";
import { ClientsScreen } from "./Clients";
import { SettingsScreen, PersonalSettingsScreen } from "./Settings";
import { Icon, type IconName } from "./icons";

type Tab = "overview" | "staff" | "clients" | "usage" | "settings" | "admin";

// Профиль открывается кнопкой-аватаром в шапке, поэтому в нижней панели его нет.
const TABS: Array<{ id: Tab; label: string; icon: IconName; ownerOnly?: boolean }> = [
  { id: "overview", label: "Главная", icon: "home" },
  { id: "staff", label: "Штат", icon: "team" },
  { id: "clients", label: "Клиенты", icon: "folder" },
  { id: "usage", label: "Расход", icon: "chart", ownerOnly: true },
  { id: "admin", label: "Управление", icon: "sliders", ownerOnly: true },
];

interface Loaded {
  dashboard?: Dashboard;
  employees?: Employee[];
  usage?: Usage;
  settings?: SettingsResponse;
  personal?: UserSettingsResponse;
}

export function App({ authed }: { authed: boolean }) {
  const [authOk, setAuthOk] = useState(authed);
  const [tab, setTab] = useState<Tab>("overview");
  const [data, setData] = useState<Loaded>({});
  const [loading, setLoading] = useState(authed);
  const [error, setError] = useState<string | null>(null);
  const [days, setDays] = useState(7);
  const [toast, setToast] = useState<{ text: string; bad?: boolean } | null>(null);

  const showToast = useCallback((text: string, bad = false) => {
    setToast({ text, bad });
    setTimeout(() => setToast(null), 2600);
  }, []);

  const load = useCallback(async (d: number) => {
    setLoading(true);
    setError(null);
    try {
      const [dashboard, staff, personal] = await Promise.all([
        getJson<Dashboard>("/api/dashboard"),
        getJson<{ employees: Employee[] }>("/api/employees"),
        getJson<UserSettingsResponse>("/api/me/settings"),
      ]);
      const isOwner = dashboard.scope === "owner";
      // Расход и настройки проекта запрашиваем только для владельца.
      const [usage, settings] = isOwner
        ? await Promise.all([getJson<Usage>(`/api/usage?days=${d}`), getJson<SettingsResponse>("/api/admin/settings")])
        : [undefined, undefined];
      setData({ dashboard, employees: staff.employees, usage, settings, personal });
      setAuthOk(true);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        clearSession();
        setAuthOk(false);
      } else {
        setError((e as Error).message);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authOk) void load(days);
  }, [authOk, days, load]);

  if (!authOk) {
    return <LoginScreen onDone={() => { setAuthOk(true); void load(days); }} />;
  }

  const d = data.dashboard;
  const isOwner = d?.scope === "owner";
  const tabs = TABS.filter((t) => !t.ownerOnly || isOwner);
  const name = data.personal?.settings.display_name?.trim() ?? "";
  const initial = (name || "Я").slice(0, 1).toUpperCase();
  const go = (t: Tab) => { haptic("tap"); setTab(t); };

  return (
    <div className={`app theme-${data.personal?.settings.appearance ?? "system"}`} lang={data.personal?.settings.language ?? "ru"}>
      <header className="topbar">
        <button className={tab === "settings" ? "avatar-btn active" : "avatar-btn"} aria-label="Профиль" onClick={() => go("settings")}>{initial}</button>
        <div className="topbar-title">
          <h1>Нейро-штат</h1>
          <div className="meta">
            {isOwner && d ? `Владелец · v${d.version}` : name ? `Привет, ${name}` : "Ваш AI-штат в Telegram"}
            {loading ? " · обновляю" : ""}
          </div>
        </div>
        <button className="iconbtn round" aria-label="Обновить" disabled={loading} onClick={() => { haptic("tap"); void load(days); }}>
          <span className={loading ? "spin" : ""}><Icon name="refresh" size={18} /></span>
        </button>
      </header>

      <main className="content" data-compact={data.personal?.settings.compact_mode ? "true" : "false"}>
        {error && <div className="errorbox">Не удалось загрузить данные. Попробуйте обновить.</div>}
        {loading && !d && <div className="spinner-wrap"><span className="pulse" /> загружаю</div>}
        {d && tab === "overview" && <Overview d={d} onGo={go} />}
        {d && tab === "staff" && <Staff employees={data.employees ?? []} />}
        {d && tab === "clients" && <ClientsScreen clients={d.clients} isOwner={isOwner} onChanged={() => void load(days)} onToast={showToast} />}
        {isOwner && data.usage && tab === "usage" && <UsageScreen usage={data.usage} days={days} onDays={setDays} />}
        {tab === "settings" && data.personal && <PersonalSettingsScreen data={data.personal} onToast={showToast} onSaved={() => void load(days)} />}
        {isOwner && tab === "admin" && data.settings && <SettingsScreen data={data.settings} onToast={showToast} onSaved={() => void load(days)} />}
      </main>

      <nav className="tabbar" style={{ ["--tab-count" as string]: tabs.length }}>
        {tabs.map((t) => (
          <button key={t.id} aria-label={t.label} aria-selected={tab === t.id} onClick={() => go(t.id)}>
            <span className="tab-icon"><Icon name={t.icon} /></span>
            <span className="tab-label">{t.label}</span>
          </button>
        ))}
      </nav>

      {toast && <div className={toast.bad ? "toast bad" : "toast"}>{toast.text}</div>}
    </div>
  );
}

function LoginScreen({ onDone }: { onDone: () => void }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const tgw = (window as unknown as { Telegram?: { WebApp?: { initData?: string; initDataUnsafe?: { hash?: string } } } }).Telegram?.WebApp;
  const diag = `SDK: ${tgw ? "загружен" : "нет"} · initData: ${tgw?.initData ? tgw.initData.length : 0} · hash: ${tgw?.initDataUnsafe?.hash ? "есть" : "нет"}`;

  const submit = async () => {
    setBusy(true);
    setErr(null);
    const problem = await loginWithCode(code);
    setBusy(false);
    if (problem) { setErr(problem); haptic("error"); return; }
    haptic("ok");
    onDone();
  };

  return (
    <div className="app">
      <div className="login">
        <h1>Пульт</h1>
        <p>Отправь Тимлиду команду <b>/pult</b> — он пришлёт код входа. Код живёт 10 минут и срабатывает один раз.</p>
        <label className="field">
          <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="ABCD-2345" autoComplete="off" autoCapitalize="characters" spellCheck={false} onKeyDown={(e) => { if (e.key === "Enter") void submit(); }} />
        </label>
        {err && <div className="errorbox">{err}</div>}
        <button className="btn" disabled={busy || code.trim().length < 4} onClick={() => void submit()}>{busy ? "Проверяю…" : "Войти"}</button>
        <div className="diag">{diag}</div>
      </div>
    </div>
  );
}

export function rememberToken(t: string): void {
  setSessionToken(t);
}
