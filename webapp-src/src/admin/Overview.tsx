// «Обзор»: один период → одна сетка чисел → график → доли. Вторичные таблицы убраны
// под «Детали», иначе экран превращается в полотно из пяти блоков.
// Статус моделей здесь не живёт: он в «Системе → Модели», иначе «недоступна» считается в трёх местах.
import { UsageChart, ShareList, num, short } from './UsageChart';
import { slotLabel } from '../shared/labels';

interface DashLike {
  usage_today: { calls: number; total: number };
  limits: { global_used: number; global_limit: number };
  clients: Array<{ name: string; thread_id: number }>;
  recent_tasks: Array<{ client: string | null; thread_id: number; text: string; at: string }>;
  bots: Array<{ id: string; username: string; commands: string[] }>;
}

interface UsageLike {
  totals: { calls: number; total: number; cache_hits: number };
  series?: Array<{ day: string; calls: number; total: number }>;
  byProvider?: Array<{ provider: string | null; calls: number; total: number }>;
  bySlot?: Array<{ slot: string; calls: number; total: number; cache_hits: number }>;
  rows: Array<{ model: string; slot: string; calls: number; total: number }>;
}

/** Кольцо EVA: одна цифра, без легенды и осей. */
function Gauge({ value, of, label }: { value: number; of: number; label: string }) {
  const pct = of > 0 ? Math.min(100, Math.round((value / of) * 100)) : 0;
  const r = 36;
  const c = 2 * Math.PI * r;
  return (
    <figure className='gauge-card'>
      <svg viewBox='0 0 92 92' role='img' aria-label={`${label}: ${pct}%`}>
        <circle className='gauge__track' cx='46' cy='46' r={r} />
        <circle
          className='gauge__val'
          cx='46'
          cy='46'
          r={r}
          strokeDasharray={c}
          strokeDashoffset={c - (c * pct) / 100}
          transform='rotate(-90 46 46)'
        />
        <text className='gauge__num' x='46' y='51' textAnchor='middle'>{pct}%</text>
      </svg>
      <figcaption className='gauge__text'>
        <b>{label}</b>
        {num(value)} из {num(of)}
      </figcaption>
    </figure>
  );
}

export function Overview(props: {
  dash: DashLike;
  usage: UsageLike | null;
  days: number;
  setDays: (d: number) => void;
}) {
  const { dash, usage, days, setDays } = props;
  const cachePct = usage && usage.totals.calls ? Math.round((usage.totals.cache_hits / usage.totals.calls) * 100) : null;
  const clients = new Set(dash.clients.map((c) => c.name.toLowerCase())).size;
  return (
    <div className='overview'>
      <div className='overview-head'>
        <h2>Обзор</h2>
        <div className='segmented' role='group' aria-label='Период'>
          {[1, 7, 30].map((d) => (
            <button key={d} aria-pressed={days === d} onClick={() => setDays(d)}>{d === 1 ? '24 часа' : d + ' дней'}</button>
          ))}
        </div>
      </div>

      <div className='kpi-grid'>
        <div className='kpi'><b>{usage ? num(usage.totals.total) : num(dash.usage_today.total)}</b><span>токенов</span></div>
        <div className='kpi'><b>{usage ? num(usage.totals.calls) : num(dash.usage_today.calls)}</b><span>вызовов</span></div>
        <div className='kpi'><b>{cachePct == null ? '—' : cachePct + '%'}</b><span>из кэша{usage ? ' · ' + num(usage.totals.cache_hits) : ''}</span></div>
        <div className='kpi'><b>{clients}</b><span>клиентов · тем {dash.clients.length}</span></div>
      </div>

      {dash.limits.global_limit > 0 ? (
        <Gauge value={dash.limits.global_used} of={dash.limits.global_limit} label='Дневной бюджет' />
      ) : (
        <p className='hint'>Дневной бюджет не задан — расход не ограничен.</p>
      )}

      {usage?.series?.length ? <UsageChart series={usage.series} /> : <div className='empty'>За этот период вызовов не было.</div>}

      <div className='split-2'>
        <div>
          <h3>Провайдеры</h3>
          {usage?.byProvider?.length ? (
            <ShareList items={usage.byProvider.map((p) => ({ label: p.provider ?? 'не указан', value: p.total, sub: num(p.calls) + ' вызовов' }))} />
          ) : <p className='hint'>Нет данных за период.</p>}
        </div>
        <div>
          <h3>Задачи</h3>
          {usage?.bySlot?.length ? (
            <ShareList items={usage.bySlot.map((s) => ({ label: slotLabel(s.slot), value: s.total, sub: num(s.calls) + ' вызовов · кэш ' + num(s.cache_hits) }))} />
          ) : <p className='hint'>Нет данных за период.</p>}
        </div>
      </div>

      <details className='fold'>
        <summary>Детали: модели, задачи и боты</summary>
        {usage?.rows.length ? (
          <div className='table'>
            {usage.rows.map((r, i) => (
              <div className='trow' key={i}>
                <b className='trunc' title={r.model}>{r.model}</b>
                <span>{slotLabel(r.slot)}</span>
                <span className='muted num'>{num(r.total)} · {num(r.calls)}</span>
              </div>
            ))}
          </div>
        ) : null}
        <h3>Последние задачи</h3>
        <div className='table'>
          {dash.recent_tasks.length ? dash.recent_tasks.map((r, i) => (
            <div className='trow' key={i}>
              <span className='trunc'>{r.client ?? 'Тема ' + r.thread_id}</span>
              <span className='muted trunc'>{r.text.slice(0, 90)}</span>
              <span className='muted num'>{new Date(r.at).toLocaleDateString('ru-RU')}</span>
            </div>
          )) : <div className='empty'>Задач пока нет.</div>}
        </div>
        <h3>Боты</h3>
        <div className='table'>
          {dash.bots.map((b) => (
            <div className='trow' key={b.id}>
              <b>{b.id}</b>
              <span>@{b.username}</span>
              <span className='muted trunc'>{b.commands.map((c) => '/' + c).join(' ')}</span>
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}
