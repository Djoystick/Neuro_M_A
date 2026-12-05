import React, { useState } from 'react';
import type { PersonalActivity } from '../shared/types';

const WEEKDAYS_SHORT = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
const WEEKDAYS_FULL = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];

function plural(n: number, one: string, few: string, many: string): string {
  const m = Math.abs(n) % 100;
  const d = m % 10;
  if (m > 10 && m < 20) return many;
  if (d > 1 && d < 5) return few;
  if (d === 1) return one;
  return many;
}

function dayDate(day: string): Date {
  return new Date(day + 'T12:00:00');
}

export function UsageRing({ used, limit }: { used: number; limit: number }) {
  const unlimited = limit <= 0;
  const pct = unlimited ? 100 : Math.min(100, Math.round((used / limit) * 100));
  const r = 26;
  const c = 2 * Math.PI * r;
  return (
    <div className='usage-ring' role='img' aria-label={unlimited ? 'Использовано ' + used + ' запросов, лимит не задан' : 'Использовано ' + used + ' из ' + limit + ' запросов'}>
      <svg width='64' height='64' viewBox='0 0 64 64' aria-hidden='true'>
        <circle className='ring-track' cx='32' cy='32' r={r} />
        <circle className='ring-value' cx='32' cy='32' r={r} stroke='#2481CC' strokeDasharray={c} strokeDashoffset={c - (c * pct) / 100} />
      </svg>
      <div className='ring-center'>
        <b>{unlimited ? used : pct + '%'}</b>
        <small>{unlimited ? 'запросов' : used + ' из ' + limit}</small>
      </div>
    </div>
  );
}

export function ActivityChart({ data }: { data: PersonalActivity | null }) {
  const [selected, setSelected] = useState(6);
  if (!data) {
    return (
      <div className='activity-card' aria-hidden='true'>
        <div className='skeleton skeleton-line w40' />
        <div className='chart-skeleton'>
          {[38, 62, 45, 78, 55, 88, 66].map((h, i) => (
            <span key={i} style={{ height: h + '%' }} />
          ))}
        </div>
      </div>
    );
  }
  if (data.series.length === 0) {
    return (
      <figure className='activity-card'>
        <figcaption className='activity-head'>
          <span><b>Активность штата</b><small>0 команд за {data.days} дн.</small></span>
          <span className='live-dot' aria-hidden='true' />
        </figcaption>
        <p className='chart-empty'>Пока тихо: первая команда штату — и график оживёт.</p>
      </figure>
    );
  }
  const max = Math.max(1, ...data.series.map((d) => d.messages));
  const avg = (data.total_messages / Math.max(1, data.days)).toFixed(1).replace('.0', '');
  const todayIdx = data.series.length - 1;
  const selIdx = selected >= 0 && selected < data.series.length ? selected : todayIdx;
  const sel = data.series[selIdx];
  const selDate = dayDate(sel.day);
  const selLabel = WEEKDAYS_FULL[selDate.getDay()] + ', ' + selDate.getDate() + ' ' + MONTHS[selDate.getMonth()];
  return (
    <figure className='activity-card'>
      <figcaption className='activity-head'>
        <span>
          <b>Активность штата</b>
          <small>{data.total_messages} команд за {data.days} дн. · в среднем {avg} в день</small>
        </span>
        <span className='live-dot' aria-hidden='true' />
      </figcaption>
      <div className='bar-chart' role='group' aria-label='Команды по дням'>
        {data.series.map((d, i) => {
          const dd = dayDate(d.day);
          const h = d.messages === 0 ? 4 : 6 + (d.messages / max) * 58;
          const cls = 'bar-col' + (i === todayIdx ? ' today' : '') + (i === selIdx ? ' selected' : '');
          return (
            <button key={d.day} type='button' className={cls} onClick={() => setSelected(i)} aria-label={WEEKDAYS_FULL[dd.getDay()] + ', ' + dd.getDate() + ' ' + MONTHS[dd.getMonth()] + ' — ' + d.messages + ' ' + plural(d.messages, 'команда', 'команды', 'команд')}>
              <span className='bar-value'>{d.messages}</span>
              <span className='bar' style={{ height: h + 'px' }} />
              <span className='bar-label'><b>{WEEKDAYS_SHORT[dd.getDay()]}</b>{dd.getDate()}</span>
            </button>
          );
        })}
      </div>
      <p className='bar-detail'>{selLabel} — {sel.messages} {plural(sel.messages, 'команда', 'команды', 'команд')}, {sel.clients} {plural(sel.clients, 'клиент', 'клиента', 'клиентов')}</p>
      {data.total_messages === 0 ? <p className='chart-empty'>Пока тихо: первая команда штату — и график оживёт.</p> : null}
    </figure>
  );
}
