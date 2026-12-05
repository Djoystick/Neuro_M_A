import React, { useState } from 'react';

// График расхода админки: та же форма, что у пульта 0.7.5 (одни столбцы, без линий и точек).
// Данные — только series из /api/admin/usage; пустые дни остаются нулями.
export interface UsagePoint { day: string; calls: number; total: number; }

const WD = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
export const num = (n: number) => n.toLocaleString('ru-RU');
export function short(n: number): string {
  if (n >= 1e6) return (n / 1e6).toFixed(1).replace('.0', '') + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(1).replace('.0', '') + 'k';
  return String(n);
}
const dayDate = (d: string) => new Date(d + 'T12:00:00');

export function UsageChart({ series }: { series: UsagePoint[] }) {
  const [metric, setMetric] = useState<'total' | 'calls'>('total');
  const [sel, setSel] = useState(-1);
  if (!series.length) return <div className='empty'>За этот период вызовов не было.</div>;
  const vals = series.map((p) => p[metric]);
  const max = Math.max(1, ...vals);
  const sum = vals.reduce((a, b) => a + b, 0);
  const idx = sel >= 0 && sel < series.length ? sel : series.length - 1;
  const p = series[idx];
  const pd = dayDate(p.day);
  const dense = series.length > 10;
  const unit = metric === 'total' ? 'токенов' : 'вызовов';
  return (
    <figure className='chart-card'>
      <figcaption className='chart-head'>
        <span><b>{metric === 'total' ? 'Токены по дням' : 'Вызовы по дням'}</b><small>{num(sum)} {unit} за {series.length} дн. · в среднем {num(Math.round(sum / series.length))} в день</small></span>
        <span className='seg-mini' role='group' aria-label='Метрика'>
          <button type='button' aria-pressed={metric === 'total'} onClick={() => setMetric('total')}>Токены</button>
          <button type='button' aria-pressed={metric === 'calls'} onClick={() => setMetric('calls')}>Вызовы</button>
        </span>
      </figcaption>
      <div className={'bar-chart' + (dense ? ' dense' : '')} role='group' aria-label={'Расход по дням: ' + unit}>
        {series.map((d, i) => {
          const dd = dayDate(d.day);
          const v = d[metric];
          const h = v === 0 ? 4 : 6 + (v / max) * 78;
          const cls = 'bar-col' + (i === series.length - 1 ? ' today' : '') + (i === idx ? ' selected' : '');
          const showLabel = !dense || i % 5 === 0 || i === series.length - 1;
          return (
            <button key={d.day} type='button' className={cls} onClick={() => setSel(i)} aria-label={dd.getDate() + ' ' + MONTHS[dd.getMonth()] + ' — ' + num(v) + ' ' + unit}>
              {dense ? null : <span className='bar-value'>{short(v)}</span>}
              <span className='bar' style={{ height: h + 'px' }} />
              <span className='bar-label'>{showLabel ? <><b>{WD[dd.getDay()]}</b>{dd.getDate()}</> : '\u00a0'}</span>
            </button>
          );
        })}
      </div>
      <p className='bar-detail'>{pd.getDate()} {MONTHS[pd.getMonth()]} — {num(p.total)} токенов, {num(p.calls)} вызовов</p>
    </figure>
  );
}

/** Доли: провайдеры или слоты. Ширина полосы — доля от суммы, подпись — реальные числа. */
export function ShareList({ items }: { items: Array<{ label: string; value: number; sub?: string }> }) {
  const total = items.reduce((a, b) => a + b.value, 0);
  if (!items.length || total === 0) return <div className='empty'>Данных за период нет.</div>;
  return (
    <div className='share-list'>
      {items.map((it) => {
        const pct = Math.round((it.value / total) * 100);
        return (
          <div className='share-row' key={it.label}>
            <div className='share-top'><b>{it.label}</b><span>{pct}% · {short(it.value)}</span></div>
            <div className='share-track'><span style={{ width: Math.max(2, pct) + '%' }} /></div>
            {it.sub ? <small>{it.sub}</small> : null}
          </div>
        );
      })}
    </div>
  );
}
