import { useState } from "react";
import type { SettingsResponse, SettingsState, UserSettings, UserSettingsResponse } from "./types";
import { haptic, postJson, putJson } from "./api";

interface Props {
  data: SettingsResponse;
  onToast: (text: string, bad?: boolean) => void;
  onSaved: () => void;
}

export function SettingsScreen({ data, onToast, onSaved }: Props) {
  const isOwner = data.meta.is_owner;
  const [s, setS] = useState<SettingsState>(data.settings);
  const [busy, setBusy] = useState<string | null>(null);
  const [probe, setProbe] = useState<string[] | null>(null);
  const [newChat, setNewChat] = useState("");

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
      haptic("ok");
    } catch (e) {
      haptic("error");
      onToast((e as Error).message, true);
    } finally {
      setBusy(null);
    }
  };

  const saveSection = (key: string, patch: Partial<SettingsState>, label: string) =>
    run(key, async () => {
      const r = await putJson<{ settings: SettingsState }>("/api/admin/settings", patch);
      setS((prev) => ({ ...prev, ...r.settings }));
      onToast(label);
      onSaved();
    });

  const numField = (
    label: string,
    value: number,
    onChange: (n: number) => void,
    hint?: string,
  ) => (
    <label className="field">
      <span>
        {label}
        {hint ? ` · ${hint}` : ""}
      </span>
      <input
        type="number"
        inputMode="numeric"
        min={0}
        value={value}
        disabled={!isOwner}
        onChange={(e) => onChange(Number(e.target.value || 0))}
      />
    </label>
  );

  const addId = (list: number[], raw: string): number[] => {
    const n = Number(raw.replace(/[^0-9-]/g, ""));
    if (!Number.isInteger(n) || n === 0) throw new Error("Нужен числовой id (например -1006060760534)");
    return list.includes(n) ? list : [...list, n];
  };

  return (
    <>
      <h2 className="sec">Настройки проекта</h2>
      <div className="empty" style={{ borderTop: "1px solid var(--hairline)" }}>
        Влияют на всех ботов и всех пользователей. Доступны только владельцу.
      </div>

      <h2 className="sec">Лимиты</h2>
      <div style={{ padding: "10px 16px", background: "var(--tg-theme-bg-color, #fff)", borderTop: "1px solid var(--hairline)", borderBottom: "1px solid var(--hairline)" }}>
        {numField("Запросов на человека в сутки", s.limits.free_user_daily, (n) => setS({ ...s, limits: { ...s.limits, free_user_daily: n } }), "0 — без лимита")}
        {numField("Глобальный бюджет в сутки", s.limits.global_daily_limit, (n) => setS({ ...s, limits: { ...s.limits, global_daily_limit: n } }), "0 — без лимита")}
        {numField("Делегирований /goal в сутки", s.limits.goal_per_day, (n) => setS({ ...s, limits: { ...s.limits, goal_per_day: n } }))}
        {numField("Брифов /brief в сутки", s.limits.brief_per_day, (n) => setS({ ...s, limits: { ...s.limits, brief_per_day: n } }))}
        {isOwner && (
          <button className="btn" disabled={busy !== null} onClick={() => void saveSection("limits", { limits: s.limits }, "Лимиты сохранены")}>
            {busy === "limits" ? "Сохраняю…" : "Сохранить лимиты"}
          </button>
        )}
      </div>

      <h2 className="sec">Доступ</h2>
      <div style={{ padding: "10px 16px", background: "var(--tg-theme-bg-color, #fff)", borderTop: "1px solid var(--hairline)", borderBottom: "1px solid var(--hairline)" }}>
        <label className="field">
          <span>Режим</span>
          <select
            value={s.access.mode}
            disabled={!isOwner}
            onChange={(e) => setS({ ...s, access: { ...s.access, mode: e.target.value as "open" | "allowlist" } })}
          >
            <option value="open">Открытый — работают все</option>
            <option value="allowlist">Закрытая бета — только списки ниже</option>
          </select>
        </label>

        <span style={{ display: "block", color: "var(--secondary)", fontSize: 12 }}>Разрешённые чаты</span>
        <div className="chips">
          {s.access.allowed_chats.length ? (
            s.access.allowed_chats.map((id) => (
              <span className="chip" key={id}>
                {id}
                {isOwner && (
                  <button onClick={() => setS({ ...s, access: { ...s.access, allowed_chats: s.access.allowed_chats.filter((x) => x !== id) } })}>×</button>
                )}
              </span>
            ))
          ) : (
            <span style={{ color: "var(--secondary)", fontSize: 12 }}>пусто</span>
          )}
        </div>
        {isOwner && (
          <div className="btnrow" style={{ marginTop: 0 }}>
            <input
              style={{ flex: 1, minWidth: 140, padding: "9px 12px", borderRadius: 10, border: "1px solid var(--hairline)", background: "var(--tg-theme-secondary-bg-color, #f2f2f2)", color: "inherit", font: "inherit" }}
              placeholder="-100…"
              value={newChat}
              onChange={(e) => setNewChat(e.target.value)}
            />
            <button
              className="btn ghost"
              onClick={() =>
                void run("chat", async () => {
                  setS({ ...s, access: { ...s.access, allowed_chats: addId(s.access.allowed_chats, newChat) } });
                  setNewChat("");
                })
              }
            >
              Добавить
            </button>
          </div>
        )}

        <div className="hint" style={{ marginTop: 10 }}>
          Администраторов в конфиге: {s.access.admin_count ?? 0}. Роли хранятся на сервере и не редактируются через Mini App.
        </div>

        <label className="field" style={{ marginTop: 12 }}>
          <span>Сообщение при отказе</span>
          <input value={s.access.beta_message} disabled={!isOwner} onChange={(e) => setS({ ...s, access: { ...s.access, beta_message: e.target.value } })} />
        </label>
        {isOwner && (
          <button className="btn" disabled={busy !== null} onClick={() => void saveSection("access", { access: s.access }, "Доступ обновлён")}>
            {busy === "access" ? "Сохраняю…" : "Сохранить доступ"}
          </button>
        )}
      </div>

      <h2 className="sec">Модели</h2>
      <div style={{ padding: "10px 16px", background: "var(--tg-theme-bg-color, #fff)", borderTop: "1px solid var(--hairline)", borderBottom: "1px solid var(--hairline)" }}>
        <div className="hint">Модель меняется через управляемую команду model:set. Здесь доступна только проверка живости: выбор модели влияет на стоимость и качество всего штата.</div>
        {isOwner && (
          <button
            className="btn"
            disabled={busy !== null}
            onClick={() =>
              void run("probe", async () => {
                const r = await postJson<{ overview: string[] }>("/api/admin/models/probe");
                setProbe(r.overview);
                onToast("Проверка моделей завершена");
              })
            }
          >
            {busy === "probe" ? "Проверяю…" : "Проверить модели"}
          </button>
        )}
        {probe && (
          <div style={{ marginTop: 10 }}>
            {probe.map((line, i) => (
              <div className="row" key={i} style={{ padding: "7px 0" }}>
                <span className="k" style={{ fontSize: 12 }}>{line.replace(/\[(ok|down)\]$/, "").trim()}</span>
                <span className={line.endsWith("[ok]") ? "dot" : "dot down"} />
              </div>
            ))}
          </div>
        )}
      </div>

      <h2 className="sec">Кэш ответов</h2>
      <div style={{ padding: "10px 16px", background: "var(--tg-theme-bg-color, #fff)", borderTop: "1px solid var(--hairline)", borderBottom: "1px solid var(--hairline)" }}>
        {numField("Срок жизни, часов", s.cache.ttl_hours, (n) => setS({ ...s, cache: { ttl_hours: n } }), "0 — не кэшировать")}
        <div className="row" style={{ border: 0, padding: "4px 0 10px" }}>
          <span className="k">Активных записей</span>
          <span className="v">{data.meta.cache_entries}</span>
        </div>
        {isOwner && (
          <div className="btnrow">
            <button className="btn" disabled={busy !== null} onClick={() => void saveSection("cache", { cache: s.cache }, "TTL кэша сохранён")}>
              {busy === "cache" ? "Сохраняю…" : "Сохранить TTL"}
            </button>
            <button
              className="btn danger"
              disabled={busy !== null}
              onClick={() =>
                void run("clear", async () => {
                  const r = await postJson<{ cleared: number }>("/api/admin/cache/clear");
                  onToast(`Кэш очищен: ${r.cleared} записей`);
                  onSaved();
                })
              }
            >
              {busy === "clear" ? "Чищу…" : "Очистить кэш"}
            </button>
          </div>
        )}
      </div>

      <h2 className="sec">Уведомления</h2>
      <div className="switchrow">
        <div>
          Ежедневный отчёт
          <small>Сводка за сутки в чат владельца</small>
        </div>
        <input
          type="checkbox"
          checked={s.notify.daily_report}
          disabled={!isOwner}
          onChange={(e) => setS({ ...s, notify: { ...s.notify, daily_report: e.target.checked } })}
          style={{ width: 22, height: 22 }}
        />
      </div>
      <div style={{ padding: "10px 16px", background: "var(--tg-theme-bg-color, #fff)", borderBottom: "1px solid var(--hairline)" }}>
        <label className="field">
          <span>Время отчёта</span>
          <input type="time" value={s.notify.time} disabled={!isOwner} onChange={(e) => setS({ ...s, notify: { ...s.notify, time: e.target.value } })} />
        </label>
        {isOwner && (
          <button className="btn" disabled={busy !== null} onClick={() => void saveSection("notify", { notify: s.notify }, "Уведомления сохранены")}>
            {busy === "notify" ? "Сохраняю…" : "Сохранить уведомления"}
          </button>
        )}
        <div className="hint" style={{ marginTop: 8 }}>
          Отправка отчёта включится вместе с планировщиком (0.6.x). Сейчас сохраняется только настройка.
        </div>
      </div>

      <h2 className="sec">Счётчики</h2>
      <div style={{ padding: "10px 16px", background: "var(--tg-theme-bg-color, #fff)", borderTop: "1px solid var(--hairline)", borderBottom: "1px solid var(--hairline)" }}>
        {isOwner ? (
          <div className="btnrow" style={{ marginTop: 0 }}>
            <button
              className="btn danger"
              disabled={busy !== null}
              onClick={() =>
                void run("limits-reset", async () => {
                  const r = await postJson<{ reset: number }>("/api/admin/limits/reset");
                  onToast(`Счётчики дня сброшены: ${r.reset}`);
                  onSaved();
                })
              }
            >
              {busy === "limits-reset" ? "Сбрасываю…" : "Сбросить счётчики дня"}
            </button>
            <button
              className="btn ghost"
              disabled={busy !== null}
              onClick={() =>
                void run("settings-reset", async () => {
                  await postJson("/api/admin/settings/reset");
                  onToast("Настройки сброшены к значениям из .env");
                  onSaved();
                })
              }
            >
              {busy === "settings-reset" ? "Сбрасываю…" : "Сбросить все настройки"}
            </button>
          </div>
        ) : (
          <div className="hint">Действия доступны только владельцу.</div>
        )}
      </div>

      <h2 className="sec">О пульте</h2>
      <div className="row" style={{ borderTop: "1px solid var(--hairline)" }}>
        <span className="k">Владелец (id)</span>
        <span className="v">{data.meta.owner_id}</span>
      </div>
      <div className="row" style={{ borderBottom: "1px solid var(--hairline)" }}>
        <span className="k">Права</span>
        <span className="v">{isOwner ? "полные" : "только просмотр"}</span>
      </div>
    </>
  );
}
/** Личные настройки любого пользователя: только его собственные предпочтения. */
export function PersonalSettingsScreen({
  data,
  onToast,
  onSaved,
}: {
  data: UserSettingsResponse;
  onToast: (text: string, bad?: boolean) => void;
  onSaved: () => void;
}) {
  const [s, setS] = useState<UserSettings>(data.settings);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      const r = await putJson<{ settings: UserSettings }>("/api/me/settings", s);
      setS(r.settings);
      haptic("ok");
      onToast("Сохранено");
      onSaved();
    } catch (e) {
      haptic("error");
      onToast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <h2 className="sec">Мои настройки</h2>
      <div className="empty" style={{ borderTop: "1px solid var(--hairline)" }}>
        Личные предпочтения оформления. Настройки проекта, ботов и лимитов здесь не отображаются — их меняет только владелец.
      </div>

      <div style={{ padding: "12px 16px", background: "var(--tg-theme-bg-color, #fff)", borderBottom: "1px solid var(--hairline)" }}>
        <label className="field">
          <span>Как к тебе обращаться</span>
          <input value={s.display_name} maxLength={60} placeholder="Имя" onChange={(e) => setS({ ...s, display_name: e.target.value })} />
        </label>

        <label className="field">
          <span>Оформление</span>
          <select value={s.appearance} onChange={(e) => setS({ ...s, appearance: e.target.value as UserSettings["appearance"] })}>
            <option value="system">Как в Telegram</option>
            <option value="light">Светлое</option>
            <option value="dark">Тёмное</option>
          </select>
        </label>

        <label className="field">
          <span>Язык интерфейса</span>
          <select value={s.language} onChange={(e) => setS({ ...s, language: e.target.value as UserSettings["language"] })}>
            <option value="ru">Русский</option>
            <option value="en">English</option>
          </select>
        </label>

        <label className="field">
          <span>Компактный режим списков</span>
          <select value={s.compact_mode ? "on" : "off"} onChange={(e) => setS({ ...s, compact_mode: e.target.value === "on" })}>
            <option value="off">Обычные списки</option>
            <option value="on">Компактные</option>
          </select>
        </label>
      </div>

      <div style={{ padding: "12px 16px" }}>
        <button className="btn" disabled={busy} onClick={() => void save()}>
          {busy ? "Сохраняю…" : "Сохранить"}
        </button>
      </div>
    </>
  );
}
