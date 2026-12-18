// «Штат»: слоты и сотрудники. Пул моделей здесь только показывается — правится он
// в «Системе → Модели», иначе очередь на 14 позиций превращается в стену чипов на этом экране.
import { slotLabel } from '../shared/labels';
import { num, short } from './UsageChart';

interface SlotMeta { slot: string; current: string | null; models: Array<{ model: string; provider: string }> }
interface StaffEmp {
  id: string; role: string; slot: string; tools: string[]; permissions: string[];
  budget_tokens_per_month: number; calls30: number; total30: number; persona: string;
}

export function StaffPanel(props: {
  slots: SlotMeta[] | null;
  employees: StaffEmp[] | null;
  overrides: Record<string, string>;
  onOverride: (slot: string, model: string) => void;
  onSave: () => void;
  busy: boolean;
}) {
  const { slots, employees, overrides, onOverride, onSave, busy } = props;
  return (
    <div className='staff'>
      <div className='overview-head'>
        <h2>Штат</h2>
        <span className='hint'>Пул и проверка — «Система → Модели»</span>
      </div>

      <h3>Слоты</h3>
      {slots ? slots.map((s) => (
        <div className='slot' key={s.slot}>
          <div className='slot-head'>
            <b>{slotLabel(s.slot)}</b>
            <span className='muted trunc' title={s.current ?? ''}>{s.current ?? '—'}</span>
          </div>
          <details className='fold slim'>
            <summary>{s.models.length} моделей в очереди</summary>
            <div className='chips'>
              {s.models.map((m) => (
                <span className='chip chip-model' key={m.model + '@' + m.provider}>
                  <code className='trunc' title={m.model}>{m.model}</code>
                  <small>{m.provider}</small>
                </span>
              ))}
            </div>
          </details>
          <label className='field'>
            <span>Переопределение</span>
            <select value={overrides[s.slot] ?? ''} onChange={(e) => onOverride(s.slot, e.target.value)}>
              <option value=''>По рейтингу</option>
              {s.models.map((m) => <option key={m.model} value={m.model}>{m.model}</option>)}
            </select>
          </label>
        </div>
      )) : <div className='empty'>Загружаю…</div>}
      {slots ? (
        <button className='btn' disabled={busy} onClick={onSave}>{busy ? 'Сохраняю…' : 'Сохранить модели'}</button>
      ) : null}

      <h3>Сотрудники</h3>
      {employees ? employees.map((e) => {
        const pct = e.budget_tokens_per_month > 0 ? Math.min(100, Math.round((e.total30 / e.budget_tokens_per_month) * 100)) : 0;
        return (
          <div className='slot' key={e.id}>
            <div className='slot-head'>
              <b>{e.role}</b>
              <span className='muted'>{slotLabel(e.slot)}</span>
            </div>
            <div className='share-track' aria-label={`Бюджет ${pct}%`}><span style={{ width: Math.max(2, pct) + '%' }} /></div>
            <div className='row-meta'>
              <span className='num'>{short(e.total30)} / {short(e.budget_tokens_per_month)}</span>
              <span className='muted num'>{num(e.calls30)} вызовов · {pct}%</span>
            </div>
            <p className='hint clamp-1' title={e.persona}>{e.persona}</p>
            <details className='fold slim'>
              <summary>Инструменты ({e.tools.length + e.permissions.length})</summary>
              <div className='chips'>
                {e.tools.map((t) => <span className='chip' key={t}>{t}</span>)}
                {e.permissions.map((p) => <span className='chip' key={p}>{p}</span>)}
              </div>
            </details>
          </div>
        );
      }) : <div className='empty'>Загружаю…</div>}
    </div>
  );
}
