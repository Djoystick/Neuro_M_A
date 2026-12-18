// Пульт качества: прогон 8 задач по живым моделям реестра, прогресс по клеткам,
// итоговая матрица «модель × задача» (свёрнута по умолчанию) и применение рейтинга.
// Каталог, проверка доступности и добавление в пул живут в «Модели → Доступность» — здесь без дублей.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiError, getJson, haptic, postJson } from '../shared/api';

interface Row { model: string; score: number; solved: number; of: number; avgSeconds: number; judge?: number }
interface Cell { model: string; task: string; total: number; seconds: number; error: string | null }
interface Run { label: string; date: string; tasks: string[]; judgeModel: string | null; summary: Row[]; cells: Cell[] }
interface Running { label: string; startedAt: number; done: number; total: number; current: string | null }
interface State {
  running: Running | null;
  latest: null | { label: string; date: string; models: number; tasks: number };
  available?: string[];
  run: Run | null;
}

const cls = (n: number) => (n >= 85 ? 'hi' : n >= 70 ? 'mid' : n >= 50 ? 'lo' : 'bad');
const short = (model: string) => model.split('@')[0].replace(/^MiniMaxAI\//, '').replace(/-(1017|1214)(-fast)?$/, '');

export function QualityPanel() {
  const [state, setState] = useState<State | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [unbounded, setUnbounded] = useState(true);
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
  useEffect(() => { void load(); }, [load]);
  // Прогресс пишется после каждой клетки: опрос раз в 4 с показывает «N из M · модель · задача».
  useEffect(() => {
    if (!state?.running) return;
    const t = setInterval(() => void load(), 4000);
    return () => clearInterval(t);
  }, [state?.running, load]);

  const available = useMemo(() => state?.available ?? [], [state]);
  const toggle = (k: string) => setPicked((prev) => {
    const next = new Set(prev);
    if (next.has(k)) next.delete(k); else next.add(k);
    return next;
  });

  const start = async (only?: string[]) => {
    setBusy('run'); setNote('');
    try {
      const body = { ...(only?.length ? { models: only } : {}), unbounded };
      const r = await postJson('/api/admin/quality/run', body) as { label: string };
      setNote('Прогон запущен: ' + r.label);
      haptic('ok');
      await load();
    } catch (e) { fail(e); haptic('error'); } finally { setBusy(''); }
  };

  const stop = async () => {
    setBusy('stop');
    try {
      await postJson('/api/admin/quality/stop', {});
      setNote('Прогон остановлен');
      haptic('ok');
      await load();
    } catch (e) { fail(e); haptic('error'); } finally { setBusy(''); }
  };

  const apply = async () => {
    if (!state?.run) return;
    setBusy('apply');
    try {
      const r = await postJson('/api/admin/quality/apply', { label: state.run.label }) as { changed: string[] };
      setNote(r.changed.length ? 'Порядок обновлён: ' + r.changed.length + ' слот(ов)' : 'Порядок не изменился');
      haptic('ok');
    } catch (e) { fail(e); haptic('error'); } finally { setBusy(''); }
  };

  const run = state?.run;
  const running = state?.running;
  const models = run ? [...new Set(run.cells.map((c) => c.model))] : [];
  const tasks = run?.tasks ?? [];
  const best = run?.summary?.[0];
  const avg = run?.summary?.length ? Math.round(run.summary.reduce((s, r) => s + r.score, 0) / run.summary.length) : 0;
  const matrix = useMemo(() => {
    if (!run) return new Map<string, Map<string, Cell>>();
    const m = new Map<string, Map<string, Cell>>();
    for (const c of run.cells) {
      let row = m.get(c.model);
      if (!row) { row = new Map(); m.set(c.model, row); }
      row.set(c.task, c);
    }
    return m;
  }, [run]);

  return (
    <div>
      <div className='btnrow'>
        {running ? (
          <>
            <span className='muted'>Прогон «{running.label}» · {running.done} из {running.total}</span>
            <button className='btn ghost' disabled={!!busy} onClick={() => void stop()}>{busy === 'stop' ? 'Останавливаю…' : 'Остановить'}</button>
          </>
        ) : (
          <>
            <button className='btn' disabled={!!busy} onClick={() => void start()}>{busy === 'run' ? 'Запускаю…' : 'Автопрогон'}</button>
            <label className='check' title='На время тестов: без max_tokens и предела промпта'>
              <input type='checkbox' checked={unbounded} onChange={(e) => setUnbounded(e.target.checked)} />
              <span>без ограничений</span>
            </label>
          </>
        )}
        {run && !running ? (
          <button className='btn ghost' disabled={!!busy} onClick={() => void apply()}>Применить порядок</button>
        ) : null}
      </div>

      {running ? (
        <div className='progress' role='status'>
          <span>{running.current ?? 'подготовка…'} · {running.done} из {running.total}</span>
          <div className='share-track'><span style={{ width: Math.max(2, Math.round((running.done / Math.max(1, running.total)) * 100)) + '%' }} /></div>
        </div>
      ) : null}
      {note ? <p className='hint'>{note}</p> : null}

      {!running && available.length ? (
        <details className='fold'>
          <summary>Прогнать выбранные модели ({picked.size})</summary>
          <div className='model-list'>
            {available.map((m) => (
              <label className='model-row' key={m}>
                <input type='checkbox' checked={picked.has(m)} onChange={() => toggle(m)} aria-label={'Выбрать ' + m} />
                <span className='model-name' title={m}>{short(m)}</span>
                <span className='st muted'>{m.includes('@') ? '@' + m.split('@')[1] : ''}</span>
                <span className='st'>—</span>
              </label>
            ))}
          </div>
          <div className='btnrow'>
            <button className='btn' disabled={!!busy || !picked.size} onClick={() => void start([...picked])}>Прогнать выбранные</button>
          </div>
        </details>
      ) : null}

      {run ? (
        <>
          <div className='metric'><b>{avg}</b><span>средний балл · {run.summary.length} моделей · {tasks.length} задач</span></div>
          <p className='hint'>
            Лучшая: {best ? short(best.model) + ' — ' + best.score : '—'}
            {best ? ' · ' + best.solved + '/' + best.of + ' задач · ' + best.avgSeconds + ' с' : ''}
            {run.judgeModel ? ' · судья ' + short(run.judgeModel) : ''}
          </p>
          <details className='fold'>
            <summary>Матрица: {models.length} × {tasks.length}</summary>
            <div className='matrix-wrap'>
              <table className='matrix'>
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
                          const cell = matrix.get(m)?.get(t);
                          if (!cell) return <td key={t} className='bad'>—</td>;
                          if (cell.error) return <td key={t} className='bad' title={cell.error}>err</td>;
                          return <td key={t} className={cls(cell.total)} title={cell.seconds + ' с'}>{cell.total}</td>;
                        })}
                        <td className={row ? cls(row.score) : 'bad'}>{row ? row.score : '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className='hint'>Прогон {run.label} · {new Date(run.date).toLocaleString('ru-RU')} · клетка — балл задачи, в подсказке время</p>
          </details>
        </>
      ) : (
        <div className='empty'>Прогонов ещё не было. Автопрогон — живые модели реестра, или выбери модели вручную.</div>
      )}
    </div>
  );
}
