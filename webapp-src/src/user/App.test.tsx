import React from 'react';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { App } from './App';
import { getJson, postJson } from '../shared/api';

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
    if (path === '/api/me/dashboard') return { name: 'Иван', personal: { used_today: 1, limit: 15, left: 14, goal_limit: 3, brief_limit: 10, tokens_today: 100, tokens_month: 500, tokens_daily_limit: 60000, tokens_monthly_limit: 600000 }, employees_count: 2, account: { id: 1, name: 'Иван — агентство', plan: 'free', role: 'owner' }, accounts: [{ id: 1, name: 'Иван — агентство', plan: 'free', role: 'owner' }], clients_count: 1, groups: [{ chat_id: -1001 }], onboarding: { done: 4, total: 5, steps: [{ id: 'account', title: 'Аккаунт создан', done: true, hint: 'Сам по Telegram ID' }, { id: 'goal', title: 'Первая цель поставлена', done: false, hint: '/goal в теме клиента' }] } } as never;
    if (path === '/api/me/account') return { account: { id: 1, name: 'Иван — агентство', plan: 'free', role: 'owner' }, accounts: [{ id: 1, name: 'Иван — агентство', plan: 'free', role: 'owner' }], members: [{ tg_user_id: 555, role: 'owner', status: 'active', first_name: 'Иван' }], groups: [{ chat_id: -1001 }] } as never;
    if (path === '/api/me/staff') return { catalog: [{ id: 'analyze', title: 'SEO-аналитик', does: 'Разбор конкурента', command: '/analyze', requires: [], conflicts: [], chain_cost: { seconds: 60, tokens: 8000 }, available: true, tier: 'free' }, { id: 'cluster', title: 'Кластеризатор', does: 'Кластеры ключей', command: '/cluster', requires: [], conflicts: [], chain_cost: { seconds: 70, tokens: 9000 }, available: true, tier: 'free' }, { id: 'brief', title: 'Брифёр', does: 'ТЗ копирайтеру', command: '/brief', requires: [], conflicts: [], chain_cost: { seconds: 90, tokens: 12000 }, available: true, tier: 'free' }, { id: 'smm', title: 'SMM-контент', does: 'Контент-план и посты', command: '/smm', requires: [], conflicts: [], chain_cost: { seconds: 80, tokens: 10000 }, available: true, tier: 'free' }, { id: 'copywriter', title: 'Копирайтер', does: 'Готовый текст по брифу', command: '/write', requires: ['brief'], conflicts: [], chain_cost: { seconds: 120, tokens: 16000 }, available: true, tier: 'paid' }], presets: [{ id: 'seo', title: 'SEO-продвижение', hint: '', enabled: ['analyze', 'cluster', 'brief'], chain: ['analyze', 'cluster', 'brief'], deliverable: 'Разбор сайта, кластеры ключей и ТЗ на главную страницу', requires_dossier: ['site', 'business', 'region'], manager_hint: 'Цель про сайт и поисковый трафик.', goal_example: 'Увеличить звонки с сайта в 2 раза за 2 месяца' }, { id: 'social', title: 'Соцсети', hint: '', enabled: ['smm'], chain: ['smm'], deliverable: 'Контент-план на 2 недели и 3 готовых поста под площадки клиента', requires_dossier: ['smm_platforms', 'smm_topics', 'smm_frequency', 'contacts'], manager_hint: 'Цель — только соцсети.', goal_example: 'Вести Telegram и ВК: план и посты на 2 недели' }, { id: 'content', title: 'Контент-завод', hint: '', enabled: ['cluster', 'brief', 'smm'], chain: ['cluster', 'brief', 'smm'], deliverable: 'Кластер темы, ТЗ на статью и посты-анонсы', requires_dossier: ['business'], manager_hint: 'Конвейер одной темы.', goal_example: 'Тема от ключей до постов' }, { id: 'keywords', title: 'Семантика', hint: '', enabled: ['cluster'], chain: ['cluster'], deliverable: 'Кластеры ключей по интенту', requires_dossier: ['business', 'region'], manager_hint: 'Только семантика.', goal_example: 'Собрать семантику по услугам' }], limits: { maxActive: 8, maxChain: 4 }, settings: { preset_id: 'seo', enabled: ['analyze', 'cluster', 'brief'] } } as never;
    if (path === '/api/me/clients/7/staff') return { settings: { preset_id: 'seo', enabled: ['analyze', 'cluster', 'brief'] } } as never;
    if (path === '/api/me/employees') return { employees: [{ id: 'lead', username: 'LeadBot', title: 'Тимлид', does: 'Принимает цели', command: '/goal увеличить заявки' }, { id: 'seo', username: 'SeoBot', title: 'SEO-аналитик', does: 'Анализирует конкурентов', command: '/analyze https://конкурент.ru', tier: 'free', price_usd: 0, available: true }, { id: 'copywriter', username: 'LeadBot', title: 'Копирайтер', does: 'Готовый текст по брифу', command: '/write', tier: 'paid', price_usd: 19, available: true }] } as never;
    if (path === '/api/me/shop') return { team: { id: 'team', title: 'Команда', does: 'Все платные сотрудники', command: '', price_usd: 49, kind: 'team' }, products: [{ id: 'copywriter', title: 'Копирайтер', does: 'Готовый текст по брифу', command: '/write', price_usd: 19, kind: 'employee' }, { id: 'cluster', title: 'Кластеризатор', does: 'Кластеры ключей', command: '/cluster', price_usd: 19, kind: 'employee' }, { id: 'smm', title: 'SMM-контент', does: 'Контент-план и посты', command: '/smm', price_usd: 19, kind: 'employee' }], free: [{ id: 'brief', title: 'Брифёр', does: 'ТЗ копирайтеру', command: '/brief' }, { id: 'seo', title: 'SEO-аналитик', does: 'Разбор конкурента', command: '/analyze' }], trial_available: true } as never;
    if (path === '/api/me/clients') return { clients: [{ id: 7, account_id: 1, chat_id: -1001, thread_id: 123, name: 'Клиника Вита', business: 'Стоматология', region: 'Казань', site: 'vita.ru', contacts: '+7 900', smm_platforms: 'Telegram, ВК', smm_topics: 'Советы, кейсы', smm_frequency: '3 раза в неделю', tone: 'деловой', notes: 'моя заметка', completeness: { filled: 7, total: 7, missing: [] } }] } as never;
    if (path === '/api/me/settings') return { settings: { display_name: 'Иван', appearance: 'system', language: 'ru', compact_mode: false } } as never;
    if (path === '/api/me/tasks') return { tasks: [{ run_id: 'r1', task_type: 'analyze', title: 'Разбираю конкурента', status: 'delivered', started_at: 1765000000000, finished_at: 1765000062000, duration_ms: 62000, sources: ['https://example.com/'], steps: [{ step: 'plan', title: 'Составил план работы', status: 'ok', summary: 'analyze → brief', source_url: null, duration_ms: null }, { step: 'analyze', title: '🔍 SEO-аналитик', status: 'ok', summary: null, source_url: 'https://example.com/', duration_ms: 40000 }] }] } as never;
    if (path.startsWith('/api/me/activity')) return { days: 7, series: [{ day: '2026-12-01', clients: 0, messages: 0 }, { day: '2026-12-02', clients: 1, messages: 2 }, { day: '2026-12-03', clients: 1, messages: 1 }, { day: '2026-12-04', clients: 0, messages: 0 }, { day: '2026-12-05', clients: 1, messages: 3 }, { day: '2026-12-06', clients: 0, messages: 0 }, { day: '2026-12-07', clients: 1, messages: 1 }], total_messages: 7, active_days: 4 } as never;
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
    expect(screen.getByText('Досье готово: Клиника Вита. Выбери задачу ниже или напиши Тимлиду своими словами.')).toBeTruthy();
    expect(screen.getByText('Разобрать конкурента')).toBeTruthy();
    expect(screen.getByText('Больше звонков и заявок')).toBeTruthy();
    expect(screen.getByText('Контент на 2 недели')).toBeTruthy();
    expect(screen.queryByText('один сайт: что работает и что перенять')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Подробнее: Разобрать конкурента' }));
    expect(await screen.findByText(/один сайт: что работает и что перенять/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Закрыть' }));
    expect(screen.getByText('Последние задачи')).toBeTruthy();
    expect(screen.getByText('Разбираю конкурента')).toBeTruthy();
    expect(screen.getByText('Составил план работы')).toBeTruthy();
  });

  it('главная новичка: сначала досье, три задачи, пустой timeline', async () => {
    vi.mocked(getJson).mockImplementation(async (path: string) => {
      if (path === '/api/me/dashboard') return { name: 'Иван', personal: { used_today: 0, limit: 15, left: 15, goal_limit: 3, brief_limit: 10 }, employees_count: 2 } as never;
      if (path === '/api/me/employees') return { employees: [] } as never;
      if (path === '/api/me/clients') return { clients: [] } as never;
      if (path === '/api/me/settings') return { settings: { display_name: 'Иван', appearance: 'system', language: 'ru', compact_mode: false } } as never;
      if (path === '/api/me/tasks') return { tasks: [] } as never;
      throw new Error(path);
    });
    render(<App authed />);
    expect(await screen.findByText(/Сначала досье бизнеса/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Собрать досье у Тимлида' })).toBeTruthy();
    expect(screen.getByText('Разобрать конкурента')).toBeTruthy();
    expect(screen.getByText(/После первой задачи здесь будет видно план/)).toBeTruthy();
    expect(screen.queryByText(/токенов/)).toBeNull();
  });

  it('штат компактный: состояние только переключателем и «?» с подробностями', async () => {
    mockUser();
    render(<App authed />);
    fireEvent.click(await screen.findByRole('button', { name: 'Штат' }));
    expect(await screen.findByText('Состав для /goal')).toBeTruthy();
    expect(screen.queryByText(/Выбран|Не выбран/)).toBeNull();
    expect(screen.getAllByRole('switch').some((s) => s.getAttribute('aria-checked') === 'true')).toBe(true);
    expect(screen.getAllByRole('switch').some((s) => s.getAttribute('aria-checked') === 'false')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Подробнее: Копирайтер' }));
    expect(await screen.findByText(/Что получишь:/)).toBeTruthy();
  });

  it('витрина: платный сотрудник показывает цену и бесплатную альтернативу', async () => {
    mockUser();
    render(<App authed />);
    fireEvent.click(await screen.findByRole('button', { name: 'Магазин' }));
    expect(await screen.findByText('Команда')).toBeTruthy();
    expect(screen.getAllByText('$19').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Подробнее: Копирайтер' }));
    expect(await screen.findByText(/Что получишь:/)).toBeTruthy();
    expect(screen.getByText(/Бесплатная альтернатива/)).toBeTruthy();
  });

  it('магазин: отдельная вкладка, витрина и набор по Durger King', async () => {
    mockUser();
    render(<App authed />);
    fireEvent.click(await screen.findByRole('button', { name: 'Магазин' }));
    expect(await screen.findByText('Команда')).toBeTruthy();
    expect(screen.getAllByText('$19').length).toBeGreaterThan(0);
    expect(screen.getByText('Бесплатные')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'В набор' })[1]);
    expect(await screen.findByText(/Мой набор: 1/)).toBeTruthy();
    expect(screen.getByText(/Оформить · \$19\/мес/)).toBeTruthy();
  });

  it('магазин: пробный период первым, задачи вместо токенов', async () => {
    mockUser();
    render(<App authed />);
    fireEvent.click(await screen.findByRole('button', { name: 'Магазин' }));
    expect(await screen.findByText('Попробовать бесплатно 7 дней')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Включить пробный период' })).toBeTruthy();
    expect(screen.getByText('Что откроется для задач')).toBeTruthy();
    expect(screen.queryByText(/Разобрать конкурента — Кластеризатор/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Подробнее: Что откроется для задач' }));
    expect(await screen.findByText(/Разобрать конкурента — Кластеризатор/)).toBeTruthy();
    expect(screen.queryByText(/токенов/)).toBeNull();
  });

  it('магазин: частые вопросы и пресеты в описании сотрудника', async () => {
    mockUser();
    render(<App authed />);
    fireEvent.click(await screen.findByRole('button', { name: 'Магазин' }));
    expect(await screen.findByText('Частые вопросы')).toBeTruthy();
    expect(screen.getByText('Что работает бесплатно?')).toBeTruthy();
    expect(screen.getByText('Сколько стоит?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Подробнее: SMM-контент' }));
    expect(await screen.findByText(/Входит в пресеты: Соцсети, Контент-завод/)).toBeTruthy();
  });

  it('клиент открывается формой досье со своими полями', async () => {
    mockUser();
    render(<App authed />);
    fireEvent.click(await screen.findByRole('button', { name: 'Клиенты' }));
    expect(await screen.findByText('Клиника Вита')).toBeTruthy();
    expect(screen.getByText('Досье 7/7')).toBeTruthy();
    fireEvent.click(screen.getByText('Клиника Вита'));
    expect(await screen.findByText('Досье клиента')).toBeTruthy();
    expect(screen.getByDisplayValue('Стоматология')).toBeTruthy();
    expect(screen.getByDisplayValue('vita.ru')).toBeTruthy();
    expect(screen.getByDisplayValue('Telegram, ВК')).toBeTruthy();
    expect(screen.getByDisplayValue('моя заметка')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Заполнить заново' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Сохранить' })).toBeTruthy();
  });

  it('список клиентов: активного выбирают в строке, досье не открывая', async () => {
    mockUser();
    vi.mocked(postJson).mockResolvedValue({} as never);
    render(<App authed />);
    fireEvent.click(await screen.findByRole('button', { name: 'Клиенты' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Работать с клиентом Клиника Вита' }));
    expect(await screen.findByText('Бот работает с: Клиника Вита')).toBeTruthy();
    expect(vi.mocked(postJson)).toHaveBeenCalledWith('/api/me/clients/7/activate', {});
    expect(screen.queryByText('Досье клиента')).toBeNull();
    expect(screen.getByRole('button', { name: 'Открыть досье: Клиника Вита' })).toBeTruthy();
  });

  it('новый клиент: досье собирается по ссылке и помечает неточные поля', async () => {
    vi.mocked(getJson).mockImplementation(async (path: string) => {
      if (path === '/api/me/dashboard') return { name: 'Иван', personal: { used_today: 0, limit: 15, left: 15, goal_limit: 3, brief_limit: 10 }, employees_count: 2 } as never;
      if (path === '/api/me/employees') return { employees: [] } as never;
      if (path === '/api/me/clients') return { clients: [] } as never;
      if (path === '/api/me/settings') return { settings: { display_name: 'Иван', appearance: 'system', language: 'ru', compact_mode: false } } as never;
      if (path === '/api/me/tasks') return { tasks: [] } as never;
      throw new Error(path);
    });
    vi.mocked(postJson).mockResolvedValue({ dossier: { name: 'Чек-Горит', business: 'автоэлектрик, выезд', region: 'Алчевск', site: 'chekgorit.ru', contacts: '+7 959', smm_platforms: 'ВК', smm_topics: 'советы, кейсы', smm_frequency: '2 раза в неделю', tone: 'деловой' }, confidence: { name: 0.9, business: 0.4, region: 0.8 }, sources: ['chekgorit.ru', 'vk.com/chekgorit'], socials: [] } as never);
    render(<App authed />);
    fireEvent.click(await screen.findByRole('button', { name: 'Клиенты' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Добавить клиента' }));
    fireEvent.change(screen.getByPlaceholderText('chekgorit.ru или Чек-Горит, Алчевск'), { target: { value: 'chekgorit.ru' } });
    fireEvent.click(screen.getByRole('button', { name: 'Собрать по ссылке' }));
    expect(await screen.findByDisplayValue('автоэлектрик, выезд')).toBeTruthy();
    expect(vi.mocked(postJson)).toHaveBeenCalledWith('/api/me/clients/prefill', { query: 'chekgorit.ru' });
    expect(screen.getByText('уточнить')).toBeTruthy();
    expect(screen.getByText('Контакты и география')).toBeTruthy();
    expect(screen.getByText(/Источников проверено: 2/)).toBeTruthy();
  });

  it('состав штата: пресеты и переключатели сотрудников', async () => {
    mockUser();
    render(<App authed />);
    fireEvent.click(await screen.findByRole('button', { name: 'Штат' }));
    expect(await screen.findByText('Состав для /goal')).toBeTruthy();
    expect(screen.getAllByText(/до 4 шагов/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: /Соцсети/ }));
    expect(screen.getByRole('switch', { name: 'SMM-контент' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('switch', { name: 'SEO-аналитик' }).getAttribute('aria-checked')).toBe('false');
    expect(screen.getByRole('button', { name: 'Сохранить состав' })).toBeTruthy();
  });

  it('штат: четыре частых пресета, остальные под «Ещё»', async () => {
    mockUser();
    render(<App authed />);
    fireEvent.click(await screen.findByRole('button', { name: 'Штат' }));
    expect(await screen.findByText('Состав для /goal')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Контент-завод/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Ещё 2' }));
    expect(screen.getByRole('button', { name: /Контент-завод/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Свернуть' }));
    expect(screen.queryByRole('button', { name: /Контент-завод/ })).toBeNull();
  });

  it('обучение: шаги с копированием и переходом к месту ввода', async () => {
    mockUser();
    render(<App authed />);
    fireEvent.click(await screen.findByRole('button', { name: 'Обучение' }));
    expect(await screen.findByText(/Твой прогресс: 4\/5/)).toBeTruthy();
    expect(screen.getByText('Как устроен аккаунт')).toBeTruthy();
    expect(screen.getAllByText(/\/bind/).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: /Копировать/ }).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /Открыть форму клиента/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Открыть Штат/ })).toBeTruthy();
  });

  it('обучение: кнопка перехода открывает форму клиента', async () => {
    mockUser();
    render(<App authed />);
    fireEvent.click(await screen.findByRole('button', { name: 'Обучение' }));
    fireEvent.click(await screen.findByRole('button', { name: /Открыть форму клиента/ }));
    expect(await screen.findByText('Новый клиент')).toBeTruthy();
  });

  it('график активности показывает реальные данные', async () => {
    mockUser();
    render(<App authed />);
    expect(await screen.findByText('Активность штата')).toBeTruthy();
    expect(screen.getByText(/7 команд за 7 дн\./)).toBeTruthy();
    expect(screen.queryByText(/Пока тихо/)).toBeNull();
  });

  it('дубли досье группируются в одну карточку', async () => {
    vi.mocked(getJson).mockImplementation(async (path: string) => {
      if (path === '/api/me/dashboard') return { name: 'Иван', personal: { used_today: 1, limit: 15, left: 14, goal_limit: 3, brief_limit: 10 }, employees_count: 2 } as never;
      if (path === '/api/me/employees') return { employees: [] } as never;
      if (path === '/api/me/clients') return { clients: [
        { id: 1, thread_id: 990501, name: 'Чек-Горит', business: 'выездной автоэлектрик', region: 'Алчевск', tone: 'деловой' },
        { id: 2, thread_id: 990502, name: 'Чек-Горит', business: 'выездной автоэлектрик', region: 'Алчевск', tone: 'деловой' },
      ] } as never;
      if (path === '/api/me/settings') return { settings: { display_name: 'Иван', appearance: 'system', language: 'ru', compact_mode: false } } as never;
      if (path.startsWith('/api/me/activity')) return { days: 7, series: [], total_messages: 0, active_days: 0 } as never;
      throw new Error(path);
    });
    render(<App authed />);
    fireEvent.click(await screen.findByRole('button', { name: 'Клиенты' }));
    expect(await screen.findByText('Чек-Горит')).toBeTruthy();
    expect(screen.getAllByText('Чек-Горит')).toHaveLength(1);
    expect(screen.getByText('2 темы с тем же досье')).toBeTruthy();
  });
});
