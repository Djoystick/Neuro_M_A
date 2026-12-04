import { useState } from "react";
import type { Dashboard, Employee, Usage } from "./types";
import { haptic } from "./api";

function num(n: number): string {
  return n.toLocaleString("ru-RU");
}

export function Overview({ d }: { d: Dashboard }) {
  if (d.scope === "user") {
    return (
      <>
        <div className="hero">
          <div>
            <b>{d.personal?.used_today ?? 0}</b>
            <span>моих запросов сегодня</span>
          </div>
          <div>
            <b>{d.personal?.left === -1 ? "∞" : d.personal?.left ?? 0}</b>
            <span>доступно на сегодня</span>
          </div>
          <div>
            <b>{num(d.bots.length)}</b>
            <span>сотрудников в штате</span>
          </div>
          <div>
            <b>{d.personal?.goal_limit === 0 ? "∞" : d.personal?.goal_limit ?? 0}</b>
            <span>целей /goal в сутки</span>
          </div>
        </div>
        <h2 className="sec">Быстрый старт</h2>
        <div className="empty">Открой тему своего клиента и напиши Тимлиду цель или команду /goal. Список моделей и техническая статистика доступны только владельцу.</div>
      </>
    );
  }
  const models = d.models.map((line) => {
    const m = line.match(/^(.+?)\s*→\s*(.+?)\s*@.*\[(ok|down)\]$/);
    return m ? { slot: m[1], model: m[2], ok: m[3] === "ok" } : { slot: "", model: line, ok: false };
  });

  return (
    <>
      <div className="hero">
        <div>
          <b>{num(d.usage_today.total)}</b>
          <span>токенов сегодня</span>
        </div>
        <div>
          <b>{num(d.usage_today.calls)}</b>
          <span>вызовов модели</span>
        </div>
        <div>
          <b>
            {num(d.limits.global_used)}
            <span style={{ fontSize: 14 }}> / {num(d.limits.global_limit)}</span>
          </b>
          <span>дневной бюджет</span>
        </div>
        <div>
          <b>{num(d.clients.length)}</b>
          <span>клиентов с досье</span>
        </div>
      </div>

      <h2 className="sec">Модели штата</h2>
      {models.length ? (
        models.map((m, i) => (
          <div className="row" key={`${m.slot}-${m.model}-${i}`}>
            <span className="k"><span className={m.ok ? "dot" : "dot down"} />{m.slot || "слот"}</span>
            <span className="v">{m.model} <span style={{ color: "var(--secondary)" }}>· {m.ok ? "работает" : "недоступна"}</span></span>
          </div>
        ))
      ) : (
        <div className="empty">Реестр моделей пуст — проверь config/models.yaml.</div>
      )}

      <h2 className="sec">Последние задачи</h2>
      {d.recent_tasks.length ? (
        d.recent_tasks.map((t, i) => (
          <div className="row" key={`${t.thread_id}-${i}`}>
            <span className="k">{t.client ?? `Тема ${t.thread_id}`}</span>
            <span className="v" style={{ maxWidth: "58%" }}>
              {t.text.length > 90 ? `${t.text.slice(0, 90)}…` : t.text}
            </span>
          </div>
        ))
      ) : (
        <div className="empty">Задач пока нет. Первая — /goal в теме клиента.</div>
      )}

      <h2 className="sec">Контур</h2>
      <div className="row">
        <span className="k">Ботов в конфиге</span>
        <span className="v">{d.bots.length}</span>
      </div>
      <div className="row">
        <span className="k">Запущен</span>
        <span className="v">{new Date(d.started_at).toLocaleString("ru-RU")}</span>
      </div>
      <div className="row">
        <span className="k">Лимит на человека</span>
        <span className="v">{d.limits.free_user_daily ? `${d.limits.free_user_daily} / сутки` : "без лимита"}</span>
      </div>
      <div className="row">
        <span className="k">Делегирований /goal</span>
        <span className="v">{d.limits.goal_per_day ? `${d.limits.goal_per_day} / сутки` : "без лимита"}</span>
      </div>
    </>
  );
}

export function Staff({ employees }: { employees: Employee[] }) {
  const [open, setOpen] = useState<Employee | null>(null);

  return (
    <>
      <h2 className="sec">Сотрудники</h2>
      {employees.map((e) => (
        <div
          className="row"
          key={e.id}
          style={{ cursor: "pointer" }}
          onClick={() => {
            haptic("tap");
            setOpen(e);
          }}
        >
          <span>
            {e.title}
            <span style={{ display: "block", color: "var(--secondary)", fontSize: 12, marginTop: 2 }}>@{e.username}</span>
          </span>
          <span className="v" style={{ color: "var(--secondary)", fontSize: 12 }}>
            {e.tier === "free" ? "бесплатно" : `$${e.price_usd}/мес`} ›
          </span>
        </div>
      ))}

      {open && (
        <div className="sheet-backdrop" onClick={() => setOpen(null)}>
          <div className="sheet" onClick={(ev) => ev.stopPropagation()}>
            <h3>{open.title}</h3>
            <div className="hint">
              @{open.username} · роль {open.slot}
            </div>
            <p style={{ marginTop: 0 }}>{open.does}</p>
            <div className="row">
              <span className="k">Команды</span>
              <span className="v">{open.command}</span>
            </div>
            <div className="row">
              <span className="k">Тариф</span>
              <span className="v">{open.tier === "free" ? "входит в бесплатный штат" : `$${open.price_usd} в месяц`}</span>
            </div>
            <div className="btnrow">
              <button className="btn ghost" onClick={() => setOpen(null)}>
                Закрыть
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export function UsageScreen({ usage, days, onDays, personal, isOwner }: { usage: Usage; days: number; onDays: (d: number) => void; personal?: Dashboard["personal"]; isOwner: boolean }) {
  if (!isOwner) {
    return (
      <>
        <h2 className="sec">Моя активность</h2>
        <div className="hero">
          <div>
            <b>{personal?.used_today ?? 0}</b>
            <span>запросов сегодня</span>
          </div>
          <div>
            <b>{personal?.left === -1 ? "∞" : personal?.left ?? 0}</b>
            <span>осталось на сегодня</span>
          </div>
        </div>
        <div className="empty">Общая статистика моделей и расходов доступна только владельцу проекта.</div>
      </>
    );
  }
  return (
    <>
      <div className="seg">
        {[1, 7, 30].map((d) => (
          <button
            key={d}
            aria-pressed={days === d}
            onClick={() => {
              haptic("tap");
              onDays(d);
            }}
          >
            {d === 1 ? "сутки" : `${d} дней`}
          </button>
        ))}
      </div>

      <div className="hero">
        <div>
          <b>{num(usage.totals.total)}</b>
          <span>токенов</span>
        </div>
        <div>
          <b>{num(usage.totals.calls)}</b>
          <span>вызовов</span>
        </div>
        <div>
          <b>{num(usage.totals.cache_hits)}</b>
          <span>из кэша</span>
        </div>
        <div>
          <b>{usage.totals.calls ? `${Math.round((usage.totals.cache_hits / usage.totals.calls) * 100)}%` : "—"}</b>
          <span>экономия запросов</span>
        </div>
      </div>

      <h2 className="sec">По моделям</h2>
      {usage.rows.length ? (
        usage.rows.map((r, i) => (
          <div className="row" key={`${r.slot}-${r.model}-${i}`}>
            <span>
              {r.slot}
              <span style={{ display: "block", color: "var(--secondary)", fontSize: 12 }}>{r.model}</span>
            </span>
            <span className="v">
              {num(r.total)} токенов
              <span style={{ display: "block", color: "var(--secondary)", fontSize: 12 }}>{num(r.calls)} вызовов</span>
            </span>
          </div>
        ))
      ) : (
        <div className="empty">За этот период вызовов не было.</div>
      )}
    </>
  );
}