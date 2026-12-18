// Пульт качества: каталог моделей у провайдеров, ручная проверка доступности,
// прогон на всех или только на выбранных, итоговая матрица «модель × задача».
// Одна цифра сверху — средний балл; детали только в матрице, без пояснений на экране.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiError, getJson, haptic, postJson } from '../shared/api';

interface Row { model: string; score: number; solved: number; of: number; avgSeconds: number; judge?: number }
interface Cell { model: string; task: string; total: number; seconds: number; error: string | null }
interface Run { label: string; date: string; tasks: string[]; judgeModel: string | null; summary: Row[]; cells: Cell[] }
interface State { running: null | { label: string; startedAt: number }; latest: null | { label: string; date: string; models: number; tasks: number }; run: Run | null }
interface CatalogRow { model: string; host: string; in_pool: boolean }
interface Provider { id: string; name: string; host: string; enabled: boolean; has_key: boolean; ms: number; error: string | null; count: number }
interface Catalog { providers: Provider[]; rows: CatalogRow[] }
interface Probe { model: string; host: string; ok: boolean; ms: number; error?: string }

const cls = (n: number) => (n >= 85 ? 'hi' : n >= 70 ? 'mid' : n >= 50 ? 'lo' : 'bad');
const key = (r: { model: string; host: string }) => r.model + '@' + r.host;
const short = (model: string) => model.split('@')[0].replace(/^MiniMaxAI\//, '').replace(/-(1017|1214)(-fast)?$/, '');

export function QualityPanel() {
  const [state, setState] = useState<State | null>(null);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [probe, setProbe] = useState<Map<string, Probe>>(new Map());
  const [picked, setPicked] = useState<Set<string>>(new Set());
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
  const loadCatalog = useCallback(async (refresh = false) => {
    try {
      setCatalog(await getJson('/api/admin/models/catalog' + (refresh ? '?refresh=1' : '')) as Catalog);
    } catch (e) {
      fail(e);
    }
  }, []);
  useEffect(() => { void load(); void loadCatalog(); }, [load, loadCatalog]);
  useEffect(() => {
    if (!state?.running) return;
    const t = setInterval(() => void load(), 20000);
    return () => clearInterval(t);
  }, [state?.running, load]);

  const rows = useMemo(() => catalog?.rows ?? [], [catalog]);

  const toggle = (k: string) => setPicked((prev) => {
    const next = new Set(prev);
    if (next.has(k)) next.delete(k); else next.add(k);
    return next;
  });

  const refreshList = async () => {
    setBusy('refresh'); setNote('');
    try {
      await loadCatalog(true);
      setNote('Список обновлён');
      haptic('ok');
    } catch (e) { fail(e); haptic('error'); } finally { setBusy(''); }
  };

  // Проверка идёт отдельным процессом на сервере: медленные модели отвечают 20–40 с,
  // а запрос через Vercel столько не живёт. Поэтому запускаем и опрашиваем.
  const checkPicked = async () => {
    const models = [...picked];
    if (!models.length) return;
    setBusy('probe'); setNote('Проверяю ' + models.length + ' моделей…');
    try {
      const r = await postJson('/api/admin/models/probe', { models }) as { label: string };
      for (let i = 0; i < 40; i += 1) {
        await new Promise((res) => setTimeout(res, 3000));
        const st = await getJson('/api/admin/models/probe?label=' + encodeURIComponent(r.label)) as { running: unknown; result: { rows: Probe[] } | null };
        if (!st.result) continue;
        setProbe((prev) => {
          const next = new Map(prev);
          for (const row of st.result!.rows) next.set(key(row), row);
          return next;
        });
        const ok = st.result.rows.filter((x) => x.ok).length;
        setNote('Отвечают ' + ok + ' из ' + st.result.rows.length);
        haptic('ok');
        return;
      }
      setNote('Проверка идёт дольше обычного — загляни позже');
    } catch (e) { fail(e); haptic('error'); } finally { setBusy(''); }
  };

  const addPicked = async () => {
    const items = rows.filter((r) => picked.has(key(r))).map((r) => ({ model: r.model, host: r.host }));
    if (!items.length) return;
    setBusy('add'); setNote('');
    try {
      const r = await postJson('/api/admin/models/add', { items }) as { added: string[]; skipped: string[] };
      setNote('В реестр: ' + r.added.length + (r.skipped.length ? ' · пропущено: ' + r.skipped.length : ''));
      await loadCatalog();
      haptic('ok');
    } catch (e) { fail(e); haptic('error'); } finally { setBusy(''); }
  };

  const start = async (only?: string[]) => {
    setBusy('run'); setNote('');
    try {
      const r = await postJson('/api/admin/quality/run', only?.length ? { models: only } : {}) as { label: string };
      setNote('Прогон запущен: ' + r.label);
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
  const models = run ? [...new Set(run.cells.map((c) => c.model))] : [];
  const tasks = run?.tasks ?? [];
  const best = run?.summary?.[0];
  const avg = run?.summary?.length ? Math.round(run.summary.reduce((s, r) => s + r.score, 0) / run.summary.length) : 0;

  return (
    <div>
      <div className="btnrow">
        {state?.running ? (
          <span className="muted">Идёт прогон «{state.running.label}» · с {new Date(state.running.startedAt).toLocaleTimeString('ru-RU')}</span>
        ) : (
          <button className="btn" disabled={!!busy} onClick={() => void start()}>{busy === 'run' ? 'Запускаю…' : 'Автопрогон'}</button>
        )}
        {run && !state?.running ? (
          <button className="btn ghost" disabled={!!busy} onClick={() => void apply()}>Применить порядок</button>
        ) : null}
      </div>
      {note ? <p className="hint">{note}</p> : null}

      <h3>Модели у провайдеров</h3>
      {catalog ? (
        <>
          <div className="table">
            {catalog.providers.map((p) => (
              <div className="trow" key={p.id}>
                <span>{p.name}</span>
                <b>{p.error ? p.error : p.count + ' моделей · ' + p.ms + ' мс'}</b>
              </div>
            ))}
          </div>
          <div className="btnrow">
            <button className="btn ghost" disabled={!!busy} onClick={() => void refreshList()}>{busy === 'refresh' ? 'Обновляю…' : 'Обновить список'}</button>
            <button className="btn" disabled={!!busy || !picked.size} onClick={() => void checkPicked()}>{busy === 'probe' ? 'Проверяю…' : 'Проверить выбранные'}</button>
            <button className="btn ghost" disabled={!!busy || !picked.size} onClick={() => void addPicked()}>В реестр</button>
            <button className="btn ghost" disabled={!!busy || !!state?.running} onClick={() => void start([...picked])}>Прогнать выбранные</button>
          </div>
          <div className="model-head"><span /><span>Модель</span><span className="st">Пул</span><span className="st">Статус</span></div>
          <div className="model-list">
            {rows.map((r) => {
              const k = key(r);
              const pr = probe.get(k);
              return (
                <label className="model-row" key={k}>
                  <input type="checkbox" checked={picked.has(k)} onChange={() => toggle(k)} aria-label={'Выбрать ' + r.model} />
                  <span className="model-name" title={r.model}>{r.model}<span className="muted" style={{ marginLeft: 6, fontSize: 10 }}>{r.host}</span></span>
                  <span className="st">{r.in_pool ? 'да' : '—'}</span>
                  <span className={'st' + (pr ? (pr.ok ? ' ok' : ' err') : '')}>{pr ? (pr.ok ? pr.ms + ' мс' : 'нет') : '—'}</span>
                </label>
              );
            })}
          </div>
        </>
      ) : <div className="empty">Загружаю каталог…</div>}

      {run ? (
        <>
          <div className="metric"><b>{avg}</b><span>средний балл · {run.summary.length} моделей · {tasks.length} задач</span></div>
          <p className="hint">
            Лучшая: {best ? short(best.model) + ' — ' + best.score : '—'}
            {best ? ' · ' + best.solved + '/' + best.of + ' задач · ' + best.avgSeconds + ' с' : ''}
            {run.judgeModel ? ' · судья ' + short(run.judgeModel) : ''}
          </p>
          <h3>Матрица</h3>
          <div className="matrix-wrap">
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
          </div>
          <p className="hint">Прогон {run.label} · {new Date(run.date).toLocaleString('ru-RU')} · клетка — балл задачи, в подсказке время</p>
        </>
      ) : (
        <div className="empty">Прогонов ещё не было. Автопрогон — все модели реестра, или выбери галочками и «Прогнать выбранные».</div>
      )}
    </div>
  );
}
