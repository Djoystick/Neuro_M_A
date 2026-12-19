// «Доступ → Лицензии приложения»: коды для мобильного приложения, привязка и отзыв.
// Код показывается один раз при создании; в списке остаётся только маска.
import { useCallback, useEffect, useState } from 'react';
import { ApiError, getJson, haptic, postJson } from '../shared/api';

interface Plan {
  id: string;
  title: string;
  description: string;
  duration_days: number;
  max_devices: number;
  price_rub: number;
  active: number;
}

interface LicenseCode {
  id: number;
  hint: string;
  plan_id: string;
  plan_title: string;
  duration_days: number;
  max_devices: number;
  amount_rub: number;
  payment_note: string;
  status: 'unused' | 'active' | 'expired' | 'revoked';
  created_at: string;
  activated_at: string | null;
  activated_by_user_id: number | null;
  activated_by_login: string | null;
  entitlement_id: number | null;
  expires_at: string | null;
  revoked_at: string | null;
  revoke_reason: string;
  devices_used: number;
}

interface Entitlement {
  id: number;
  user_id: number;
  login: string;
  plan_id: string;
  status: 'active' | 'expired' | 'revoked';
  starts_at: string;
  expires_at: string;
  max_devices: number;
  devices_used: number;
  source: string;
}

interface Overview {
  server_time: string;
  billing_mode: 'beta' | 'paid';
  plans: Plan[];
  codes: LicenseCode[];
  entitlements: Entitlement[];
}

const STATUS: Record<LicenseCode['status'], { label: string; tone: string }> = {
  unused: { label: 'не активирован', tone: 'mute' },
  active: { label: 'активен', tone: 'ok' },
  expired: { label: 'истёк', tone: 'warn' },
  revoked: { label: 'отозван', tone: 'bad' },
};

function fmt(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '—';
  return date.toLocaleDateString('ru-RU');
}

export function LicensesPanel(props: { onInfo: (title: string, body: string) => void }) {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [planId, setPlanId] = useState('');
  const [durationDays, setDurationDays] = useState('');
  const [maxDevices, setMaxDevices] = useState('');
  const [amountRub, setAmountRub] = useState('');
  const [paymentNote, setPaymentNote] = useState('');
  const [generated, setGenerated] = useState<{ code: string; hint: string } | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');

  const fail = (e: unknown) => setError(e instanceof ApiError ? e.message : (e as Error).message);
  const load = useCallback(async () => {
    try {
      setOverview(await getJson<Overview>('/api/admin/app/licenses'));
    } catch (e) {
      fail(e);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!overview || planId) return;
    const plan = overview.plans[0];
    if (!plan) return;
    setPlanId(plan.id);
    setDurationDays(String(plan.duration_days));
    setMaxDevices(String(plan.max_devices));
    setAmountRub(String(plan.price_rub));
  }, [overview, planId]);

  const choosePlan = (id: string) => {
    setPlanId(id);
    const plan = overview?.plans.find((p) => p.id === id);
    if (!plan) return;
    setDurationDays(String(plan.duration_days));
    setMaxDevices(String(plan.max_devices));
    setAmountRub(String(plan.price_rub));
  };

  const create = async () => {
    setBusy('create');
    setError('');
    setNote('');
    try {
      const res = await postJson('/api/admin/app/licenses/generate', {
        plan_id: planId,
        duration_days: Number(durationDays),
        max_devices: Number(maxDevices),
        amount_rub: Number(amountRub),
        payment_note: paymentNote.trim(),
      }) as { code: string; license: LicenseCode };
      setGenerated({ code: res.code, hint: res.license.hint });
      setPaymentNote('');
      haptic('ok');
      await load();
    } catch (e) {
      fail(e);
      haptic('error');
    } finally {
      setBusy('');
    }
  };

  const copyCode = async () => {
    if (!generated) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
      await navigator.clipboard.writeText(generated.code);
      setNote('Код скопирован');
    } catch {
      setNote('Не удалось скопировать — выделите код вручную');
    }
  };

  const revoke = async (code: LicenseCode) => {
    if (!window.confirm(`Отозвать код ${code.hint}? Пользователь потеряет доступ.`)) return;
    setBusy('revoke:' + code.id);
    setError('');
    setNote('');
    try {
      await postJson(`/api/admin/app/licenses/${code.id}/revoke`, {});
      haptic('ok');
      setNote('Код отозван');
      await load();
    } catch (e) {
      fail(e);
      haptic('error');
    } finally {
      setBusy('');
    }
  };

  const activeEntitlements = (overview?.entitlements ?? []).filter((e) => e.status === 'active');
  const modeHint = overview?.billing_mode === 'paid'
    ? 'Платный режим: без активированного кода сотрудники и отчёты приложения закрыты.'
    : 'Режим беты: сотрудники и отчёты приложения открыты всем без кода. Коды можно готовить заранее.';

  return (
    <section className='panel'>
      <div className='overview-head'>
        <h3>
          Лицензии приложения{' '}
          <button
            className='iconbtn help'
            aria-label='Подробнее: Лицензии приложения'
            onClick={() => props.onInfo(
              'Лицензии приложения',
              'Код активируется в мобильном приложении в разделе «Настройки → Тариф и код доступа». После активации он привязывается к устройствам по лимиту тарифа. Отзыв кода сразу закрывает доступ. Полный код показывается только один раз при создании — сохраните его до передачи клиенту.',
            )}
          >?</button>
        </h3>
        <button className='btn ghost' disabled={!!busy} onClick={() => void load()}>Обновить</button>
      </div>

      {overview ? <p className='hint'>{modeHint}</p> : null}
      {error ? <div className='alert'><b>Ошибка:</b> {error}</div> : null}
      {note ? <p className='hint'>{note}</p> : null}

      {generated ? (
        <div className='okbox license-reveal'>
          <b>Код создан — показывается один раз</b>
          <div className='license-code-row'>
            <code>{generated.code}</code>
            <button className='btn ghost' onClick={() => void copyCode()}>Скопировать</button>
          </div>
          <p className='hint'>В базе хранится только хэш кода; повторно показать его нельзя.</p>
        </div>
      ) : null}

      <div className='license-form'>
        <label className='field'>
          <span>Тариф</span>
          <select value={planId} onChange={(e) => choosePlan(e.target.value)}>
            {(overview?.plans ?? []).map((plan) => (
              <option key={plan.id} value={plan.id}>{plan.title}</option>
            ))}
          </select>
        </label>
        <label className='field'>
          <span>Срок, дней</span>
          <input type='number' min={1} max={3650} value={durationDays} onChange={(e) => setDurationDays(e.target.value)} />
        </label>
        <label className='field'>
          <span>Устройств</span>
          <input type='number' min={1} max={20} value={maxDevices} onChange={(e) => setMaxDevices(e.target.value)} />
        </label>
        <label className='field'>
          <span>Сумма, ₽</span>
          <input type='number' min={0} max={10000000} value={amountRub} onChange={(e) => setAmountRub(e.target.value)} />
        </label>
        <label className='field license-note-field'>
          <span>Заметка об оплате</span>
          <input value={paymentNote} onChange={(e) => setPaymentNote(e.target.value)} placeholder='например, перевод 4900 от 19.12' />
        </label>
      </div>
      <div className='btnrow'>
        <button className='btn' disabled={!!busy || !planId || !overview} onClick={() => void create()}>
          {busy === 'create' ? 'Создаю…' : 'Создать код'}
        </button>
      </div>

      <div className='license-list'>
        {(overview?.codes ?? []).length ? overview?.codes.map((code) => {
          const st = STATUS[code.status];
          return (
            <div className='license-row' key={code.id}>
              <div className='license-main'>
                <div className='license-title'>
                  <code>{code.hint}</code>
                  <span className={'lic-status ' + st.tone}>{st.label}</span>
                  <span className='muted'>{code.plan_title} · {code.duration_days} дн · до {code.max_devices} устр.</span>
                </div>
                <div className='license-meta'>
                  <span>
                    {code.activated_by_login
                      ? '@' + code.activated_by_login
                      : code.activated_by_user_id
                        ? '#' + code.activated_by_user_id
                        : 'не активирован'}
                  </span>
                  {code.expires_at ? <span>до {fmt(code.expires_at)}</span> : null}
                  {code.status === 'active' ? <span>{code.devices_used} из {code.max_devices} устр.</span> : null}
                  {code.amount_rub ? <span>{code.amount_rub.toLocaleString('ru-RU')} ₽</span> : null}
                  {code.payment_note ? <span className='trunc' title={code.payment_note}>{code.payment_note}</span> : null}
                </div>
              </div>
              {code.status !== 'revoked' ? (
                <button
                  className='btn danger'
                  aria-label={'Отозвать код ' + code.id}
                  disabled={!!busy}
                  onClick={() => void revoke(code)}
                >
                  Отозвать
                </button>
              ) : (
                <span className='muted license-reason' title={code.revoke_reason || undefined}>
                  {code.revoke_reason || 'отозван'}
                </span>
              )}
            </div>
          );
        }) : <div className='access-empty'>{overview ? 'Кодов ещё нет.' : 'Загружаю лицензии…'}</div>}
      </div>

      <details className='fold'>
        <summary>Активные доступы ({activeEntitlements.length})</summary>
        {activeEntitlements.length ? (
          <div className='access-list'>
            {activeEntitlements.map((ent) => (
              <div className='access-row' key={ent.id}>
                <code>@{ent.login}</code>
                <span className='muted'>
                  {ent.plan_id} · до {fmt(ent.expires_at)} · {ent.devices_used} из {ent.max_devices} устр.
                </span>
              </div>
            ))}
          </div>
        ) : <div className='access-empty'>Активных доступов пока нет.</div>}
      </details>
    </section>
  );
}
