// «Система → Модели»: единственное место, где живёт состояние моделей.
// Три блока идут в порядке решения: Доступность (кто отвечает) → Каталог (кто ещё есть) → Качество (кто лучше).
// Проверка запускается на сервере и опрашивается: медленная модель отвечает 20–40 с,
// а запрос через Vercel столько не живёт — иначе получаем 504.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiError, getJson, haptic, postJson } from '../shared/api';
import { QualityPanel } from './QualityPanel';

type Status = 'ok' | 'limit' | 'slow' | 'no_answer' | 'denied' | 'no_key' | 'no_json' | 'truncated' | 'thinking_leak';
interface HealthRow { model: string; host: string; status: Status; ms: number; detail: string | null; checked_at: number; history: Array<{ status: Status; ms: number; checked_at: number }> }
interface Job { level: 'L1' | 'L2'; startedAt: number; total: number; done: number }
interface HealthResp { l1: HealthRow[]; l2: HealthRow[]; job: Job | null; pool: Array<{ model: string; host: string; key: boolean }> }
interface CatalogRow { model: string; host: string; in_pool: boolean; status: Status | null; checked_at: number | null }
interface Provider { id: string; name: string; enabled: boolean; has_key: boolean; ms: number; error: string | null; count: number }

const STATUS: Record<Status, { dot: string; label: string }> = {
  ok: { dot: 'ok', label: 'отвечает' },
  limit: { dot: 'warn', label: 'лимит' },
  slow: { dot: 'warn', label: 'медленно' },
  no_answer: { dot: 'bad', label: 'нет ответа' },
  denied: { dot: 'bad', label: 'нет доступа' },
  no_key: { dot: 'mute', label: 'нет ключа' },
  no_json: { dot: 'warn', label: 'JSON' },
  truncated: { dot: 'warn', label: 'обрезан' },
  thinking_leak: { dot: 'warn', label: 'thinking' },
};
const key = (r: { model: string; host: string }) => r.model + '@' + r.host;
const ago = (ts: number) => {
  const m = Math.max(0, Math.round((Date.now() - ts) / 60000));
  if (m < 1) return 'только что';
  if (m < 60) return `${m} мин назад`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} ч назад` : `${Math.round(h / 24)} дн назад`;
};

export function ModelsPanel() {
  const [health, setHealth] = useState<HealthResp | null>(null);
  const [catalog, setCatalog] = useState<{ rows: CatalogRow[]; providers: Provider[] } | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const fail = (e: unknown) => setNote(e instanceof ApiError ? e.message : (e as Error).message);

  const loadHealth = useCallback(async () => {
    try { setHealth(await getJson('/api/admin/models/health')); } catch (e) { fail(e); }
  }, []);
  const loadCatalog = useCallback(async (refresh = false) => {
    try { setCatalog(await getJson('/api/admin/models/catalog' + (refresh ? '?refresh=1' : ''))); } catch (e) { fail(e); }
  }, []);
  useEffect(() => { void loadHealth(); void loadCatalog(); }, [loadHealth, loadCatalog]);
  // Пока идёт прогон — опрос раз в 3 с: прогресс «N из M» вместо «Идёт» на 20 минут.
  useEffect(() => {
    if (!health?.job) return;
    const t = setInterval(() => { void loadHealth(); void loadCatalog(); }, 3000);
    return () => clearInterval(t);
  }, [health?.job, loadHealth, loadCatalog]);
  // Прогон завершился — статусы каталога берём из свежей L1.
  useEffect(() => {
    if (!health?.job) void loadCatalog();
  }, [health?.job, loadCatalog]);

  const run = async (level: 'L1' | 'L2') => {
    setBusy(level); setNote('');
    try {
      await postJson('/api/admin/models/check', { level });
      haptic('ok');
      await loadHealth();
    } catch (e) { fail(e); haptic('error'); } finally { setBusy(''); }
  };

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

  const selectedRows = useMemo(() => (catalog?.rows ?? []).filter((r) => picked.has(key(r))), [catalog, picked]);
  const selectedKeys = useMemo(() => selectedRows.map(key), [selectedRows]);
  // Ручная проверка выбранных из каталога идёт тем же L1-эндпоинтом, что и пул.
  const canAdd = selectedRows.length > 0 && selectedRows.every((r) => r.status === 'ok' || r.status === 'limit');

  const checkPicked = async () => {
    if (!selectedKeys.length) return;
    setBusy('check'); setNote('');
    try {
      await postJson('/api/admin/models/check', { level: 'L1', models: selectedKeys });
      setNote('Проверяю выбранные: ' + selectedKeys.length);
      haptic('ok');
      await loadHealth();
    } catch (e) { fail(e); haptic('error'); } finally { setBusy(''); }
  };

  const addPicked = async () => {
    if (!selectedRows.length) return;
    setBusy('add'); setNote('');
    try {
      const r = await postJson('/api/admin/models/add', {
        items: selectedRows.map((x) => ({ model: x.model, host: x.host })),
      }) as { added: string[]; skipped: string[] };
      setNote('В реестр: ' + r.added.length + (r.skipped.length ? ' · пропущено: ' + r.skipped.length : ''));
      await loadCatalog();
      haptic('ok');
    } catch (e) { fail(e); haptic('error'); } finally { setBusy(''); }
  };

  const rows = useMemo(() => {
    const l1 = new Map((health?.l1 ?? []).map((r) => [key(r), r]));
    const l2 = new Map((health?.l2 ?? []).map((r) => [key(r), r]));
    return (health?.pool ?? []).map((p) => ({ ...p, a: l1.get(key(p)), b: l2.get(key(p)) }));
  }, [health]);
  const job = health?.job;
  const okCount = rows.filter((r) => r.a?.status === 'ok').length;

  return (
    <div className='models'>
      <div className='overview-head'>
        <h3>Модели</h3>
        <span className='hint'>{rows.length} в пуле · отвечают {okCount}</span>
      </div>

      <div className='btnrow'>
        <button className='btn' disabled={!!busy || !!job} onClick={() => void run('L1')}>
          {busy === 'L1' ? 'Запускаю…' : 'Проверить доступность'}
        </button>
        <button className='btn ghost' disabled={!!busy || !!job} onClick={() => void run('L2')}>
          {busy === 'L2' ? 'Запускаю…' : 'Проверить пригодность'}
        </button>
      </div>
      {job ? (
        <div className='progress' role='status'>
          <span>{job.level === 'L1' ? 'Доступность' : 'Пригодность'}: {job.done} из {job.total}</span>
          <div className='share-track'><span style={{ width: Math.max(2, Math.round((job.done / Math.max(1, job.total)) * 100)) + '%' }} /></div>
        </div>
      ) : null}
      {note ? <p className='hint'>{note}</p> : null}

      <div className='status-list'>
        {rows.length === 0 ? <div className='empty'>Проверок ещё не было: нажми «Проверить доступность».</div> : rows.map((r) => {
          const st = r.a ? STATUS[r.a.status] : { dot: 'mute', label: 'не проверена' };
          const l2 = r.b ? STATUS[r.b.status] : null;
          return (
            <details key={key(r)} className='status-item'>
              <summary>
                <span className={'dot ' + st.dot} aria-hidden />
                <span className='trunc' title={r.model}>{r.model}</span>
                <span className='muted'>{r.host}{r.key ? '' : ' · нет ключа'}</span>
                <span className='st'>{st.label}</span>
                <span className='st num'>{r.a && r.a.ms ? r.a.ms + ' мс' : '—'}</span>
                <span className='st muted'>{r.a ? ago(r.a.checked_at) : ''}</span>
              </summary>
              <div className='status-body'>
                {r.a?.detail ? <p className='hint'>L1: {r.a.detail}</p> : null}
                {l2 ? <p className='hint'>L2: {l2.label}{r.b?.detail ? ' — ' + r.b.detail : ''}</p> : <p className='hint'>L2 не проверялась</p>}
                {r.a?.history?.length ? (
                  <p className='hint'>
                    История: {r.a.history.map((h) => `${STATUS[h.status].label} ${h.ms} мс`).join(' · ')}
                  </p>
                ) : null}
              </div>
            </details>
          );
        })}
      </div>

      <details className='fold'>
        <summary>Каталог провайдеров ({catalog?.rows.length ?? 0})</summary>
        {catalog?.providers?.length ? (
          <div className='table'>
            {catalog.providers.map((p) => (
              <div className='trow' key={p.id}>
                <span className='trunc'>{p.name}</span>
                <span className='muted num'>{p.error ? p.error : `${p.count} · ${p.ms} мс`}</span>
              </div>
            ))}
          </div>
        ) : null}
        <div className='btnrow'>
          <button className='btn ghost' disabled={!!busy} onClick={() => void refreshList()}>{busy === 'refresh' ? 'Обновляю…' : 'Обновить список'}</button>
          <button className='btn' disabled={!!busy || !!job || !selectedKeys.length} onClick={() => void checkPicked()}>{busy === 'check' ? 'Запускаю…' : 'Проверить выбранные'}</button>
          <button className='btn ghost' disabled={!!busy || !canAdd} onClick={() => void addPicked()}>В реестр</button>
        </div>
        <div className='model-head'><span /><span>Модель</span><span className='st'>Канал</span><span className='st'>L1</span></div>
        <div className='model-list'>
          {(catalog?.rows ?? []).map((r) => {
            const st = r.status ? STATUS[r.status] : null;
            return (
              <label className='model-row' key={key(r)}>
                <input type='checkbox' checked={picked.has(key(r))} onChange={() => toggle(key(r))} aria-label={'Выбрать ' + r.model} />
                <span className='model-name' title={r.model}>{r.model}{r.in_pool ? <span className='muted' style={{ marginLeft: 6, fontSize: 10 }}>в пуле</span> : null}</span>
                <span className='st muted'>{r.host}</span>
                <span className={'st' + (st ? (st.dot === 'ok' ? ' ok' : st.dot === 'bad' ? ' err' : '') : '')}>{st ? st.label : '—'}</span>
              </label>
            );
          })}
        </div>
      </details>

      <details className='fold'>
        <summary>Качество: прогон 8 задач</summary>
        <QualityPanel />
      </details>
    </div>
  );
}
