import React from 'react';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { App } from './App';
import { getJson } from '../shared/api';

vi.mock('../shared/api', () => ({
  ApiError: class ApiError extends Error { constructor(public status: number, message: string) { super(message); } },
  clearSession: vi.fn(),
  getJson: vi.fn(),
  haptic: vi.fn(),
  loginWithCode: vi.fn(),
  setSessionToken: vi.fn(),
  postJson: vi.fn(),
  putJson: vi.fn(),
  deleteJson: vi.fn(),
}));

afterEach(() => cleanup());

const dash = { version: '0.7.0', commit: 'abc1234', started_at: new Date().toISOString(), bots: [{ id: 'lead', username: 'LeadBot', role: 'lead', commands: ['goal'] }], clients: [{ thread_id: 301, name: 'Клиент-тест', business: 'Кофейня', region: 'Казань', tone: 'дружелюбный', notes: 'заметка только владельца', updated_at: '2026-01-01' }], recent_tasks: [], limits: { global_used: 10, global_limit: 300, free_user_daily: 15, goal_per_day: 3 }, usage_today: { calls: 5, total: 1000, cache_hits: 1 }, models: [] };
const licenses = { server_time: new Date().toISOString(), billing_mode: 'paid', plans: [{ id: 'team', title: 'Команда', description: 'Один пользователь, все сотрудники и отчёты', duration_days: 30, max_devices: 2, price_rub: 4900, active: 1, created_at: 0 }], codes: [{ id: 7, hint: 'MKT-****-****-4XQ2', plan_id: 'team', plan_title: 'Команда', duration_days: 30, max_devices: 2, amount_rub: 4900, payment_note: 'перевод 4900', status: 'unused', created_at: new Date().toISOString(), activated_at: null, activated_by_user_id: null, activated_by_login: null, entitlement_id: null, expires_at: null, revoked_at: null, revoke_reason: '', devices_used: 0 }], entitlements: [] };

const mockAdmin = () => {
  vi.mocked(getJson).mockImplementation(async (path: string) => {
    if (path === '/api/admin/dashboard') return dash as never;
    if (path.startsWith('/api/admin/usage')) return { days: 7, rows: [{ slot: 'writing', model: 'claude-sonnet-5', calls: 3, total: 800, cache_hits: 0 }], totals: { calls: 3, total: 800, cache_hits: 0 } } as never;
    if (path === '/api/admin/settings') return { settings: { limits: { free_user_daily: 15, global_daily_limit: 300, goal_per_day: 3, brief_per_day: 10 }, access: { mode: 'allowlist', allowed_chats: [-1006060760534], admin_count: 2, beta_users: [111222333], beta_message: 'Закрытая бета' }, cache: { ttl_hours: 24 }, notify: { daily_report: false, time: '09:00' }, models: { overrides: {} } }, meta: { models: [{ slot: 'writing', current: 'claude-sonnet-5', models: [{ model: 'claude-sonnet-5', provider: 'positionapi' }] }], cache_entries: 5, owner_id: 6208918931, is_owner: true } } as never;
    if (path === '/api/admin/diagnostics') return { version: '0.7.0', commit: 'abc1234', started_at: new Date().toISOString(), bots: [{ id: 'lead', username: 'LeadBot', role: 'lead' }], access: { mode: 'allowlist', allowed_chats: 1, admin_count: 2 }, owner_id: 6208918931 } as never;
    if (path === '/api/admin/app/licenses') return licenses as never;
    throw new Error(path);
  });
};

describe('Админка владельца', () => {
  it('показывает вход неавторизованному', () => {
    render(<App authed={false} />);
    expect(screen.getByText(/@AdmnSet_Bot/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Войти' })).toBeNull();
  });

  it('обзор показывает версию и бюджет', async () => {
    mockAdmin();
    render(<App authed />);
    expect(await screen.findByText(/0\.7\.0/)).toBeTruthy();
    expect(screen.getAllByText('Обзор').length).toBeGreaterThan(0);
  });


  it('вкладка «Доступ»: список доступов и отзыв одного id', async () => {
    mockAdmin();
    const { putJson } = await import('../shared/api');
    render(<App authed />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Доступ' })[0]);
    expect(await screen.findByText('111222333')).toBeTruthy();
    expect(screen.getByText('-1006060760534')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Убрать доступ 111222333' }));
    expect(vi.mocked(putJson)).toHaveBeenCalledWith('/api/admin/settings', { access: { mode: 'allowlist', allowed_chats: [-1006060760534], beta_users: [], beta_message: 'Закрытая бета' } });
  });
  it('вкладка «Доступ»: лицензия создаётся, код показывается один раз', async () => {
    mockAdmin();
    const { postJson } = await import('../shared/api');
    vi.mocked(postJson).mockResolvedValueOnce({ code: 'MKT-ABCD-EFGH-JKLM', license: { ...licenses.codes[0], id: 8, hint: 'MKT-****-****-JKLM' } } as never);
    render(<App authed />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Доступ' })[0]);
    expect(await screen.findByText('MKT-****-****-4XQ2')).toBeTruthy();
    const createButton = screen.getByRole('button', { name: 'Создать код' }) as HTMLButtonElement;
    await waitFor(() => expect(createButton.disabled).toBe(false));
    fireEvent.click(createButton);
    expect(await screen.findByText('MKT-ABCD-EFGH-JKLM')).toBeTruthy();
    expect(postJson).toHaveBeenCalledWith('/api/admin/app/licenses/generate', {
      plan_id: 'team',
      duration_days: 30,
      max_devices: 2,
      amount_rub: 4900,
      payment_note: '',
    });
  });

  it('вкладка «Доступ»: отзыв кода лицензии', async () => {
    mockAdmin();
    const { postJson } = await import('../shared/api');
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
    vi.mocked(postJson).mockResolvedValueOnce({ ok: true, changed: true } as never);
    render(<App authed />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Доступ' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Отозвать код 7' }));
    await waitFor(() => expect(postJson).toHaveBeenCalledWith('/api/admin/app/licenses/7/revoke', {}));
    confirmSpy.mockRestore();
  });

  it('403 показывает закрытый экран', async () => {
    const { ApiError } = await import('../shared/api');
    vi.mocked(getJson).mockRejectedValue(new ApiError(403, 'Это настройки владельца проекта'));
    render(<App authed />);
    expect(await screen.findByText('Доступ закрыт')).toBeTruthy();
  });
});
