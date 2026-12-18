// Пульт качества: итог прогона, матрица «модель × задача», применение порядка моделей.
// Одна цифра сверху — средний балл; детали только в матрице, без пояснений на экране.
import { useCallback, useEffect, useState } from 'react';
import { ApiError, getJson, haptic, postJson } from '../shared/api';

interface Row { model: string; score: number; solved: number; of: number; avgSeconds: number; judge?: number }
interface Cell { model: string; task: string; total: number; seconds: number; error: string | null }
interface Run { label: string; date: string; tasks: string[]; judgeModel: string | null; summary: Row[]; cells: Cell[] }
interface State { running: null | { label: string; startedAt: number }; latest: null | { label: string; date: string; models: number; tasks: number }; run: Run | null }

const cls = (n: number) => (n >= 85 ? 'hi' : n >= 70 ? 'mid' : n >= 50 ? 'lo' : 'bad');
const short = (model: string) => model.split('@')[0].replace(/^MiniMaxAI\//, '').replace(/-(1017|1214)(-fast)?$/, '');

export function QualityPanel() {
  const [state, setState] = useState<State | null>(null);
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const fail = (e: unknown) => setNote(e instanceof ApiError ? e.message : (e as Error).message);

  const load = useCallback(async () => {
    try {
      setState(await getJson('/api/admin/quality') as State);
    } catch (e) {
      fail(e);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  // Идущий прогон обновляем раз в 20 с: отчёт пишется по завершении, промежуточных файлов нет.
  useEffect(() => {
    if (!state?.running) return;
    const t = setInterval(() => void load(), 20000);
    return () => clearInterval(t);
  }, [state?.running, load]);

  const start = async () => {
    setBusy('run');
    setNote('');
    try {
      const r = await postJson('/api/admin/quality/run', {}) as { label: string };
      setNote('Прогон запущен: ' + r.label);
      haptic('ok');
      await load();
    } catch (e) {
      fail(e);
      haptic('error');
    } finally {
      setBusy('');
    }
  };
  const apply = async () => {
    if (!state?.run) return;
    setBusy('apply');
    try {
      const r = await postJson('/api/admin/quality/apply', { label: state.run.label }) as { changed: string[] };
      setNote(r.changed.length ? 'Порядок обновлён: ' + r.changed.length + ' слот(ов)' : 'Порядок не изменился');
      haptic('ok');
    } catch (e) {
      fail(e);
      haptic('error');
    } finally {
      setBusy('');
    }
  };

  if (!state) return <div className="empty">Загружаю отчёт…</div>;
  const run = state.run;
  const models = run ? [...new Set(run.cells.map((c) => c.model))] : [];
  const tasks = run?.tasks ?? [];
  const best = run?.summary?.[0];
  const avg = run?.summary?.length ? Math.round(run.summary.reduce((s, r) => s + r.score, 0) / run.summary.length) : 0;

  return (
    <div>
      <div className="btnrow">
        {state.running ? (
          <span className="muted">Идёт прогон «{state.running.label}» · с {new Date(state.running.startedAt).toLocaleTimeString('ru-RU')}</span>
        ) : (
          <button className="btn" disabled={busy === 'run'} onClick={() => void start()}>{busy === 'run' ? 'Запускаю…' : 'Запустить прогон'}</button>
        )}
        {run && !state.running ? (
          <button className="btn ghost" disabled={busy === 'apply'} onClick={() => void apply()}>Применить порядок</button>
        ) : null}
      </div>
      {note ? <p className="hint">{note}</p> : null}

      {run ? (
        <>
          <div className="metric"><b>{avg}</b><span>средний балл · {run.summary.length} моделей · {tasks.length} задач</span></div>
          <p className="hint">
            Лучшая: {best ? short(best.model) + ' — ' + best.score : '—'}
            {best ? ' · ' + best.solved + '/' + best.of + ' задач · ' + best.avgSeconds + ' с' : ''}
            {run.judgeModel ? ' · судья ' + short(run.judgeModel) : ''}
          </p>
          <h3>Матрица</h3>
          <table className="matrix">
            <thead>
              <tr>
                <th>Модель</th>
                {tasks.map((t) => <th key={t}>{t}</th>)}
                <th>Балл</th>
              </tr>
            </thead>
            <tbody>
              {models.map((m) => {
                const row = run.summary.find((s) => s.model === m);
                return (
                  <tr key={m}>
                    <td>{short(m)}</td>
                    {tasks.map((t) => {
                      const cell = run.cells.find((c) => c.model === m && c.task === t);
                      if (!cell) return <td key={t} className="bad">—</td>;
                      if (cell.error) return <td key={t} className="bad" title={cell.error}>err</td>;
                      return <td key={t} className={cls(cell.total)} title={cell.seconds + ' с'}>{cell.total}</td>;
                    })}
                    <td className={row ? cls(row.score) : 'bad'}>{row ? row.score : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="hint">Прогон {run.label} · {new Date(run.date).toLocaleString('ru-RU')} · клетка — балл задачи, в подсказке время</p>
        </>
      ) : (
        <div className="empty">Прогонов ещё не было. Запусти первый: 5 моделей × 8 задач, около двух часов.</div>
      )}
    </div>
  );
}
