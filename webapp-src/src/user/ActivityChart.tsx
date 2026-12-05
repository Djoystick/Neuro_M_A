import React from 'react';
import type { PersonalActivity } from '../shared/types';

const WEEKDAYS = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];

function weekday(day: string): string {
  const d = new Date(day + 'T12:00:00');
  return Number.isNaN(d.getTime()) ? '' : WEEKDAYS[d.getDay()];
}

export function UsageRing({ used, limit }: { used: number; limit: number }) {
  const unlimited = limit <= 0;
  const pct = unlimited ? 100 : Math.min(100, Math.round((used / limit) * 100));
  const r = 34;
  const c = 2 * Math.PI * r;
  return (
    <div className='usage-ring' role='img' aria-label={unlimited ? 'Использовано ' + used + ' запросов, лимит не задан' : 'Использовано ' + used + ' из ' + limit + ' запросов'}>
      <svg width='92' height='92' viewBox='0 0 92 92' aria-hidden='true'>
        <defs>
          <linearGradient id='ringGrad' x1='0' y1='0' x2='1' y2='1'>
            <stop offset='0%' stopColor='#ff5f8f' />
            <stop offset='55%' stopColor='#ff7a59' />
            <stop offset='100%' stopColor='#ffb25e' />
          </linearGradient>
        </defs>
        <circle className='ring-track' cx='46' cy='46' r={r} />
        <circle className='ring-value' cx='46' cy='46' r={r} stroke='url(#ringGrad)' strokeDasharray={c} strokeDashoffset={c - (c * pct) / 100} />
      </svg>
      <div className='ring-center'>
        <b>{unlimited ? used : pct + '%'}</b>
        <small>{unlimited ? 'запросов' : used + ' из ' + limit}</small>
      </div>
    </div>
  );
}

export function ActivityChart({ data }: { data: PersonalActivity | null }) {
  if (!data) {
    return (
      <div className='activity-card' aria-hidden='true'>
        <div className='skeleton skeleton-line w40' />
        <div className='chart-skeleton'>
          {[38, 62, 45, 78, 55, 88, 66].map((h, i) => (
            <span key={i} style={{ height: h + '%', animationDelay: i * 90 + 'ms' }} />
          ))}
        </div>
      </div>
    );
  }
  const max = Math.max(1, ...data.series.map((d) => d.messages));
  const w = 320;
  const h = 96;
  const step = data.series.length > 1 ? w / (data.series.length - 1) : w;
  const pts = data.series.map((d, i) => (i * step).toFixed(1) + ',' + (h - (d.messages / max) * (h - 14) - 4).toFixed(1));
  const line = pts.join(' ');
  const area = '0,' + h + ' ' + line + ' ' + w + ',' + h;
  return (
    <figure className='activity-card'>
      <figcaption className='activity-head'>
        <span>
          <b>Активность штата</b>
          <small>{data.total_messages} команд за {data.days} дн. · активных дней: {data.active_days}</small>
        </span>
        <span className='live-dot' aria-hidden='true' />
      </figcaption>
      <svg className='activity-svg' viewBox={'0 0 ' + w + ' ' + h} preserveAspectRatio='none' role='img' aria-label={'График команд по дням, всего ' + data.total_messages}>
        <defs>
          <linearGradient id='areaGrad' x1='0' y1='0' x2='0' y2='1'>
            <stop offset='0%' stopColor='#ff5f8f' stopOpacity='0.45' />
            <stop offset='100%' stopColor='#ff5f8f' stopOpacity='0.02' />
          </linearGradient>
          <linearGradient id='lineGrad' x1='0' y1='0' x2='1' y2='0'>
            <stop offset='0%' stopColor='#ff5f8f' />
            <stop offset='100%' stopColor='#ffb25e' />
          </linearGradient>
        </defs>
        <polygon className='area-fill' points={area} fill='url(#areaGrad)' />
        <polyline className='area-line' points={line} fill='none' stroke='url(#lineGrad)' />
        {data.series.map((d, i) => {
          const y = h - (d.messages / max) * (h - 14) - 4;
          return <circle key={d.day} className='area-dot' cx={i * step} cy={y} r='3.2' style={{ animationDelay: 300 + i * 70 + 'ms' }} />;
        })}
      </svg>
      <div className='chart-bars' aria-hidden='true'>
        {data.series.map((d, i) => (
          <div className='chart-col' key={d.day}>
            <span className='chart-bar' style={{ height: Math.max(6, (d.messages / max) * 100) + '%', animationDelay: i * 70 + 'ms' }} />
            <small>{weekday(d.day)}</small>
          </div>
        ))}
      </div>
      {data.total_messages === 0 ? <p className='chart-empty'>Пока тихо: первая команда штату — и график оживёт.</p> : null}
    </figure>
  );
}
