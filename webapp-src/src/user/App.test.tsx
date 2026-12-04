import React from 'react';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { App } from './App';
import { getJson } from '../shared/api';

vi.mock('../shared/api', () => ({
  ApiError: class ApiError extends Error { status = 401; },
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

const mockUser = () => {
  vi.mocked(getJson).mockImplementation(async (path: string) => {
    if (path === '/api/me/dashboard') return { name: 'Иван', personal: { used_today: 1, limit: 15, left: 14, goal_limit: 3, brief_limit: 10 }, employees_count: 2 } as never;
    if (path === '/api/me/employees') return { employees: [{ id: 'lead', username: 'LeadBot', title: 'Тимлид', does: 'Принимает цели', command: '/goal увеличить заявки' }, { id: 'seo', username: 'SeoBot', title: 'SEO-аналитик', does: 'Анализирует конкурентов', command: '/analyze https://конкурент.ru' }] } as never;
    if (path === '/api/me/clients') return { clients: [{ thread_id: 123, name: 'Клиника Вита', business: 'Стоматология', region: 'Казань', tone: 'деловой' }] } as never;
    if (path === '/api/me/settings') return { settings: { display_name: 'Иван', appearance: 'system', language: 'ru', compact_mode: false } } as never;
    throw new Error(path);
  });
};

describe('Пульт пользователя', () => {
  it('показывает вход неавторизованному', () => {
    render(<App authed={false} />);
    expect(screen.getByRole('button', { name: 'Войти' })).toBeTruthy();
  });

  it('главная без технических терминов', async () => {
    mockUser();
    render(<App authed />);
    expect(await screen.findByText(/Привет, Иван/)).toBeTruthy();
    expect(screen.getByText('Сегодня использовано 1 из 15 запросов')).toBeTruthy();
    expect(screen.queryByText(/токенов/)).toBeNull();
    expect(screen.queryByText(/версия/)).toBeNull();
    expect(screen.queryByText(/модел/)).toBeNull();
  });

  it('поиск фильтрует сотрудников', async () => {
    mockUser();
    render(<App authed />);
    fireEvent.click(await screen.findByRole('button', { name: 'Штат' }));
    fireEvent.change(screen.getByPlaceholderText('Поиск по сотрудникам…'), { target: { value: 'конкурентов' } });
    expect(screen.getByText('SEO-аналитик')).toBeTruthy();
    expect(screen.queryByText('Тимлид')).toBeNull();
  });

  it('клиенты без заметок владельца', async () => {
    mockUser();
    render(<App authed />);
    fireEvent.click(await screen.findByRole('button', { name: 'Клиенты' }));
    expect(await screen.findByText('Клиника Вита')).toBeTruthy();
    fireEvent.click(screen.getByText('Клиника Вита'));
    expect(await screen.findByText('Чем занимается:')).toBeTruthy();
    expect(screen.queryByText(/заметк/)).toBeNull();
  });
});
