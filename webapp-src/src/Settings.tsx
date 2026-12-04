import { useState, type ReactNode } from "react";
import type { SettingsResponse, SettingsState, UserSettings, UserSettingsResponse } from "./types";
import { haptic, postJson, putJson } from "./api";

const SLOT_LABELS: Record<string, string> = { orchestration: "Управление", research: "Исследование", writing: "Тексты", editing: "Редактирование", reporting: "Отчёты" };

function Segmented<T extends string>({ value, options, onChange }: { value: T; options: Array<{ value: T; label: string }>; onChange: (v: T) => void }) {
  return <div className="segmented">{options.map((o) => <button key={o.value} aria-pressed={value === o.value} onClick={() => { haptic("tap"); onChange(o.value); }}>{o.label}</button>)}</div>;
}

function AdminSection({ id, title, subtitle, open, onToggle, danger, children }: { id: string; title: string; subtitle: string; open: boolean; onToggle: (id: string) => void; danger?: boolean; children: ReactNode }) {
  return <section className={danger ? "admin-section danger-zone" : "admin-section"}>
    <button className="admin-head" aria-expanded={open} onClick={() => { haptic("tap"); onToggle(id); }}><span><b>{title}</b><small>{subtitle}</small></span><span className="chev">›</span></button>
    {open && <div className="admin-body">{children}</div>}
  </section>;
}

function StepperField({ label, hint, value, onChange, step = 1 }: { label: string; hint?: string; value: number; onChange: (n: number) => void; step?: number }) {
  const set = (n: number) => onChange(Math.max(0, Number.isFinite(n) ? Math.trunc(n) : 0));
  return <div className="field"><span>{label}{hint ? ` · ${hint}` : ""}</span><div className="stepper"><button aria-label={`Уменьшить: ${label}`} onClick={() => set(value - step)}>−</button><input type="number" inputMode="numeric" min={0} value={value} onChange={(e) => set(Number(e.target.value || 0))} /><button aria-label={`Увеличить: ${label}`} onClick={() => set(value + step)}>+</button></div></div>;
}

const LIMIT_PRESETS: Array<{ name: string; value: SettingsState["limits"] }> = [
  { name: "Закрытая бета", value: { free_user_daily: 15, global_daily_limit: 300, goal_per_day: 3, brief_per_day: 10 } },
  { name: "Щедро", value: { free_user_daily: 50, global_daily_limit: 1000, goal_per_day: 10, brief_per_day: 30 } },
  { name: "Без лимита", value: { free_user_daily: 0, global_daily_limit: 0, goal_per_day: 0, brief_per_day: 0 } },
];
const CACHE_PRESETS = [{ hours: 0, label: "Выкл" }, { hours: 6, label: "6 часов" }, { hours: 24, label: "24 часа" }, { hours: 72, label: "3 дня" }];

interface Props { data: SettingsResponse; onToast: (text: string, bad?: boolean) => void; onSaved: () => void; }

export function SettingsScreen({ data, onToast, onSaved }: Props) {
  const [s, setS] = useState<SettingsState>(data.settings);
  const [busy, setBusy] = useState<string | null>(null);
  const [probe, setProbe] = useState<string[] | null>(null);
  const [newChat, setNewChat] = useState("");
  const [openSection, setOpenSection] = useState("limits");
  const toggle = (id: string) => setOpenSection((cur) => (cur === id ? "" : id));
  const run = async (key: string, fn: () => Promise<void>) => { setBusy(key); try { await fn(); haptic("ok"); } catch (e) { haptic("error"); onToast((e as Error).message, true); } finally { setBusy(null); } };
  const saveSection = (key: string, patch: Partial<SettingsState>, label: string) => run(key, async () => { const r = await putJson<{ settings: SettingsState }>("/api/admin/settings", patch); setS((prev) => ({ ...prev, ...r.settings })); onToast(label); onSaved(); });
  const addChat = () => { const n = Number(newChat.replace(/[^0-9-]/g, "")); if (!Number.isInteger(n) || n === 0) { onToast("Нужен числовой id чата, например -1006060760534", true); return; } if (!s.access.allowed_chats.includes(n)) setS({ ...s, access: { ...s.access, allowed_chats: [...s.access.allowed_chats, n] } }); setNewChat(""); };
  const probeBySlot = new Map<string, string[]>();
  for (const line of probe ?? []) { const slot = line.split("→")[0].trim() || "прочее"; const arr = probeBySlot.get(slot) ?? []; arr.push(line); probeBySlot.set(slot, arr); }
  return <>
    <div className="page-head"><div><div className="eyebrow">Только владелец</div><h2>Управление</h2><p>Настройки влияют на всех ботов и пользователей. Каждая секция сохраняется отдельно.</p></div></div>
    <AdminSection id="limits" title="Лимиты" subtitle="Сколько запросов штат делает в сутки" open={openSection === "limits"} onToggle={toggle}>
      <div className="preset-row">{LIMIT_PRESETS.map((p) => <button key={p.name} className="chip-btn" aria-pressed={JSON.stringify(s.limits) === JSON.stringify(p.value)} onClick={() => setS({ ...s, limits: p.value })}>{p.name}</button>)}</div>
      <StepperField label="Запросов на человека в сутки" hint="0 — без лимита" value={s.limits.free_user_daily} onChange={(n) => setS({ ...s, limits: { ...s.limits, free_user_daily: n } })} />
      <StepperField label="Глобальный бюджет в сутки" hint="0 — без лимита" value={s.limits.global_daily_limit} step={10} onChange={(n) => setS({ ...s, limits: { ...s.limits, global_daily_limit: n } })} />
      <StepperField label="Целей /goal в сутки" value={s.limits.goal_per_day} onChange={(n) => setS({ ...s, limits: { ...s.limits, goal_per_day: n } })} />
      <StepperField label="Брифов /brief в сутки" value={s.limits.brief_per_day} onChange={(n) => setS({ ...s, limits: { ...s.limits, brief_per_day: n } })} />
      <button className="btn full-btn" disabled={busy !== null} onClick={() => void saveSection("limits", { limits: s.limits }, "Лимиты сохранены")}>{busy === "limits" ? "Сохраняю…" : "Сохранить лимиты"}</button>
    </AdminSection>
    <AdminSection id="access" title="Доступ" subtitle="Кто может пользоваться штатом" open={openSection === "access"} onToggle={toggle}>
      <button className="radio-card" aria-pressed={s.access.mode === "allowlist"} onClick={() => setS({ ...s, access: { ...s.access, mode: "allowlist" } })}><span><b>Закрытая бета</b><small>Штат отвечает только в разрешённых чатах ниже. Остальные получают сообщение при отказе.</small></span></button>
      <button className="radio-card" aria-pressed={s.access.mode === "open"} onClick={() => setS({ ...s, access: { ...s.access, mode: "open" } })}><span><b>Открытый доступ</b><small>Боты отвечают всем. Включайте, когда готовы к публичному запуску.</small></span></button>
      <span style={{ display: "block", color: "var(--muted)", fontSize: 12, marginTop: 4 }}>Разрешённые чаты</span>
      <div className="chips">{s.access.allowed_chats.length ? s.access.allowed_chats.map((id) => <span className="chip" key={id}>{id}<button aria-label={`Убрать чат ${id}`} onClick={() => setS({ ...s, access: { ...s.access, allowed_chats: s.access.allowed_chats.filter((x) => x !== id) } })}>×</button></span>) : <span style={{ color: "var(--muted)", fontSize: 12 }}>Список пуст — в закрытой бете штат никому не ответит.</span>}</div>
      <div className="btnrow" style={{ marginTop: 0 }}><input style={{ flex: 1, minWidth: 140, padding: "9px 12px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--canvas)", color: "inherit", font: "inherit" }} placeholder="-100…" value={newChat} onChange={(e) => setNewChat(e.target.value)} /><button className="btn ghost" onClick={addChat}>Добавить</button></div>
      <div className="hint" style={{ marginTop: 10 }}>Администраторов в конфиге: {s.access.admin_count ?? 0}. Список администраторов меняется только вручную на сервере — это защита от захвата пульта.</div>
      <label className="field" style={{ marginTop: 12 }}><span>Сообщение при отказе</span><textarea value={s.access.beta_message} onChange={(e) => setS({ ...s, access: { ...s.access, beta_message: e.target.value } })} /><small className="field-hint">Так это увидит пользователь вне бета-списка:</small><div className="tg-preview">{s.access.beta_message || "—"}</div></label>
      <button className="btn full-btn" disabled={busy !== null} onClick={() => void saveSection("access", { access: s.access }, "Доступ обновлён")}>{busy === "access" ? "Сохраняю…" : "Сохранить доступ"}</button>
    </AdminSection>
    <AdminSection id="models" title="Модели по задачам" subtitle="Какая модель отвечает за каждый вид работы" open={openSection === "models"} onToggle={toggle}>
      <div className="card-list">{data.meta.models.map((m) => <div className="model-group" key={m.slot}><div className="model-group-head"><b>{SLOT_LABELS[m.slot] ?? m.slot}</b><span>{m.models.length} кандидатов</span></div><div className="model-chips">{m.models.map((cand) => <span className="model-chip" key={cand.model}><span className={cand.model === m.current ? "dot" : "dot down"} />{cand.model}{cand.model === m.current ? " · основная" : ""}</span>)}</div></div>)}</div>
      <div className="hint" style={{ marginTop: 10 }}>Основная модель слота меняется командой model:set на сервере: выбор влияет на стоимость и качество всего штата, поэтому из пульта доступна только проверка живости.</div>
      <div className="btnrow"><button className="btn" disabled={busy !== null} onClick={() => void run("probe", async () => { const r = await postJson<{ overview: string[] }>("/api/admin/models/probe"); setProbe(r.overview); onToast("Проверка моделей завершена"); })}>{busy === "probe" ? "Проверяю…" : "Проверить модели"}</button></div>
      {probe && <div className="card-list" style={{ marginTop: 10 }}>{[...probeBySlot.entries()].map(([slot, lines]) => <div className="model-group" key={slot}><div className="model-group-head"><b>{SLOT_LABELS[slot] ?? slot}</b><span>{lines.filter((l) => l.endsWith("[ok]")).length} из {lines.length} отвечают</span></div>{lines.map((line, i) => <div className="row" key={i} style={{ border: 0, boxShadow: "none", padding: "6px 0" }}><span className="k" style={{ fontSize: 12 }}>{line.replace(/\[(ok|down)\]$/, "").trim()}</span><span className={line.endsWith("[ok]") ? "dot" : "dot down"} /></div>)}</div>)}</div>}
    </AdminSection>
    <AdminSection id="cache" title="Кэш ответов" subtitle="Повторные запросы берутся из кэша и не тратят токены" open={openSection === "cache"} onToggle={toggle}>
      <div className="preset-row">{CACHE_PRESETS.map((p) => <button key={p.hours} className="chip-btn" aria-pressed={s.cache.ttl_hours === p.hours} onClick={() => setS({ ...s, cache: { ttl_hours: p.hours } })}>{p.label}</button>)}</div>
      <StepperField label="Срок жизни, часов" hint="0 — не кэшировать" value={s.cache.ttl_hours} onChange={(n) => setS({ ...s, cache: { ttl_hours: n } })} />
      <div className="row" style={{ marginBottom: 10 }}><span className="k">Активных записей</span><span className="v">{data.meta.cache_entries}</span></div>
      <div className="btnrow"><button className="btn" disabled={busy !== null} onClick={() => void saveSection("cache", { cache: s.cache }, "TTL кэша сохранён")}>{busy === "cache" ? "Сохраняю…" : "Сохранить TTL"}</button><button className="btn danger" disabled={busy !== null} onClick={() => void run("clear", async () => { const r = await postJson<{ cleared: number }>("/api/admin/cache/clear"); onToast(`Кэш очищен: ${r.cleared} записей`); onSaved(); })}>{busy === "clear" ? "Чищу…" : "Очистить кэш"}</button></div>
    </AdminSection>
    <AdminSection id="notify" title="Уведомления" subtitle="Ежедневная сводка владельцу" open={openSection === "notify"} onToggle={toggle}>
      <div className="switchrow"><div>Ежедневный отчёт<small>Сводка за сутки в чат владельца</small></div><button className="switch" role="switch" aria-checked={s.notify.daily_report} aria-label="Ежедневный отчёт" onClick={() => setS({ ...s, notify: { ...s.notify, daily_report: !s.notify.daily_report } })} /></div>
      <label className="field" style={{ marginTop: 12 }}><span>Время отчёта</span><input type="time" value={s.notify.time} disabled={!s.notify.daily_report} onChange={(e) => setS({ ...s, notify: { ...s.notify, time: e.target.value } })} /></label>
      <button className="btn full-btn" disabled={busy !== null} onClick={() => void saveSection("notify", { notify: s.notify }, "Уведомления сохранены")}>{busy === "notify" ? "Сохраняю…" : "Сохранить уведомления"}</button>
      <div className="hint" style={{ marginTop: 8 }}>Отправка отчёта включится вместе с планировщиком. Сейчас сохраняется только настройка.</div>
    </AdminSection>
    <AdminSection id="danger" title="Сбросы" subtitle="Действия, которые нельзя отменить" open={openSection === "danger"} onToggle={toggle} danger>
      <div className="btnrow" style={{ marginTop: 0 }}><button className="btn danger" disabled={busy !== null} onClick={() => { if (!confirm("Сбросить счётчики запросов за сегодня? Лимиты начнут считаться заново.")) return; void run("limits-reset", async () => { const r = await postJson<{ reset: number }>("/api/admin/limits/reset"); onToast(`Счётчики дня сброшены: ${r.reset}`); onSaved(); }); }}>{busy === "limits-reset" ? "Сбрасываю…" : "Сбросить счётчики дня"}</button><button className="btn ghost" disabled={busy !== null} onClick={() => { if (!confirm("Сбросить все настройки управления к значениям из .env?")) return; void run("settings-reset", async () => { await postJson("/api/admin/settings/reset"); onToast("Настройки сброшены к значениям из .env"); onSaved(); }); }}>{busy === "settings-reset" ? "Сбрасываю…" : "Сбросить все настройки"}</button></div>
    </AdminSection>
    <div className="card-list"><div className="row"><span className="k">Владелец (id)</span><span className="v">{data.meta.owner_id}</span></div><div className="row"><span className="k">Права</span><span className="v">полные</span></div></div>
  </>;
}

/** Личные настройки любого пользователя: только его собственные предпочтения. */
export function PersonalSettingsScreen({ data, onToast, onSaved }: { data: UserSettingsResponse; onToast: (text: string, bad?: boolean) => void; onSaved: () => void }) {
  const [s, setS] = useState<UserSettings>(data.settings);
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(s) !== JSON.stringify(data.settings);
  const save = async () => { setBusy(true); try { const r = await putJson<{ settings: UserSettings }>("/api/me/settings", s); setS(r.settings); haptic("ok"); onToast("Сохранено"); onSaved(); } catch (e) { haptic("error"); onToast((e as Error).message, true); } finally { setBusy(false); } };
  const name = s.display_name.trim();
  return <>
    <div className="page-head"><div><div className="eyebrow">Профиль</div><h2>Мои настройки</h2><p>Только ваши предпочтения. Они не меняют работу штата для других.</p></div></div>
    <div className="profile-card"><span className="staff-avatar">{(name || "Я").slice(0, 1).toUpperCase()}</span><span><b>{name || "Без имени"}</b><small>{data.is_owner ? "Владелец проекта" : "Пользователь штата"}</small></span><span className="staff-side"><span className="status-badge">{data.is_owner ? "Владелец" : "Гость"}</span></span></div>
    <div className="admin-section"><div className="admin-body" style={{ borderTop: 0, paddingTop: 14 }}>
      <label className="field"><span>Как к тебе обращаться</span><input value={s.display_name} maxLength={60} placeholder="Имя" onChange={(e) => setS({ ...s, display_name: e.target.value })} /><small className="field-hint">Штат будет использовать это имя в приветствиях:</small><div className="tg-preview">Привет, {name || "друг"}! Что поручим штату сегодня?</div></label>
      <div className="field"><span>Оформление</span><Segmented value={s.appearance} onChange={(v) => setS({ ...s, appearance: v })} options={[{ value: "system", label: "Как в Telegram" }, { value: "light", label: "Светлое" }, { value: "dark", label: "Тёмное" }]} /></div>
      <div className="field"><span>Язык интерфейса</span><Segmented value={s.language} onChange={(v) => setS({ ...s, language: v })} options={[{ value: "ru", label: "Русский" }, { value: "en", label: "English" }]} /></div>
      <div className="field"><span>Плотность списков</span><Segmented value={s.compact_mode ? "compact" : "normal"} onChange={(v) => setS({ ...s, compact_mode: v === "compact" })} options={[{ value: "normal", label: "Обычные" }, { value: "compact", label: "Компактные" }]} /><small className="field-hint">Компактные списки помещают больше сотрудников и клиентов на один экран.</small></div>
      <div className="btnrow"><button className="btn" disabled={busy || !dirty} onClick={() => void save()}>{busy ? "Сохраняю…" : dirty ? "Сохранить" : "Сохранено"}</button><button className="btn ghost" disabled={busy} onClick={() => setS({ ...s, appearance: "system", language: "ru", compact_mode: false })}>Сбросить вид</button></div>
    </div></div>
    <div className="intro-card"><b>Что здесь не меняется</b><ul className="info-list"><li>Лимиты запросов и доступ к штату — их задаёт владелец.</li><li>Техника штата и его сотрудники — они одинаковы для всех.</li><li>Досье клиентов — оно правится во вкладке «Клиенты».</li></ul></div>
  </>;
}
