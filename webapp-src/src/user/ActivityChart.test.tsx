import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ActivityChart, UsageRing } from './ActivityChart';
import type { PersonalActivity } from '../shared/types';

const data: PersonalActivity = {
  days: 7,
  series: [
    { day: '2026-12-01', clients: 0, messages: 0 },
    { day: '2026-12-02', clients: 1, messages: 2 },
    { day: '2026-12-03', clients: 1, messages: 1 },
    { day: '2026-12-04', clients: 0, messages: 0 },
    { day: '2026-12-05', clients: 1, messages: 3 },
    { day: '2026-12-06', clients: 0, messages: 0 },
    { day: '2026-12-07', clients: 1, messages: 1 },
  ],
  total_messages: 7,
  active_days: 4,
};

const emptyData: PersonalActivity = {
  days: 7,
  series: [
    { day: '2026-12-01', clients: 0, messages: 0 },
    { day: '2026-12-02', clients: 0, messages: 0 },
    { day: '2026-12-03', clients: 0, messages: 0 },
    { day: '2026-12-04', clients: 0, messages: 0 },
    { day: '2026-12-05', clients: 0, messages: 0 },
    { day: '2026-12-06', clients: 0, messages: 0 },
    { day: '2026-12-07', clients: 0, messages: 0 },
  ],
  total_messages: 0,
  active_days: 0,
};

describe('ActivityChart', () => {
  it('показывает график и итоги по реальным данным', () => {
    render(<ActivityChart data={data} />);
    expect(screen.getByText('Активность штата')).toBeTruthy();
    expect(screen.getByText(/7 команд за 7 дн\./)).toBeTruthy();
    expect(document.querySelector('.bar-chart')).toBeTruthy();
    expect(document.querySelectorAll('.bar-col').length).toBe(7);
    expect(screen.getByText(/понедельник, 7 декабря — 1 команда, 1 клиент/)).toBeTruthy();
  });

  it('пустое состояние не выдумывает активность', () => {
    render(<ActivityChart data={emptyData} />);
    expect(screen.getByText(/Пока тихо/)).toBeTruthy();
    expect(screen.getByText(/0 команд за 7 дн\./)).toBeTruthy();
  });

  it('скелетон показывается без данных', () => {
    render(<ActivityChart data={null} />);
    expect(document.querySelector('.chart-skeleton')).toBeTruthy();
  });

  it('кольцо лимита показывает процент использования', () => {
    render(<UsageRing used={3} limit={15} />);
    expect(screen.getByLabelText(/Использовано 3 из 15/)).toBeTruthy();
    expect(screen.getByText('20%')).toBeTruthy();
  });

  it('кольцо без лимита показывает число запросов', () => {
    render(<UsageRing used={5} limit={0} />);
    expect(screen.getByLabelText(/лимит не задан/)).toBeTruthy();
  });
});
