export const TOUR_VERSION = 2;

export type TourStatus = "pending" | "in_progress" | "completed" | "skipped";

export type TourState = {
  version: number;
  status: TourStatus;
  stepId: string | null;
  updatedAt: number;
};

export type TourStep = {
  id: string;
  route: string;
  targetId: string;
  kicker: string;
  title: string;
  body: string;
};

export const TOUR_STEPS: TourStep[] = [
  {
    id: "home-steps",
    route: "/",
    targetId: "home-steps",
    kicker: "Главная",
    title: "С чего начать",
    body: "Здесь собраны первые шаги и рабочий стол: клиенты, прогоны и отчёты. Кнопка «Обучение» на главной запускает эти 6 шагов заново.",
  },
  {
    id: "clients-new",
    route: "/clients",
    targetId: "clients-new",
    kicker: "Клиенты",
    title: "Клиентская база",
    body: "Заведите первого клиента или откройте демо-клиента: внутри — досье, проекты и документы.",
  },
  {
    id: "studio-employees",
    route: "/studio",
    targetId: "studio-employees",
    kicker: "Студия",
    title: "Сотрудники",
    body: "Выберите сотрудника — откроется форма задания. Досье выбранного клиента подставится автоматически.",
  },
  {
    id: "run-new",
    route: "/run/new?kind=smm",
    targetId: "run-new-header",
    kicker: "Запуск",
    title: "Новое задание",
    body: "Опишите задачу сотруднику. Прогресс и готовый HTML-отчёт появятся в «Прогонах» и «Файлах».",
  },
  {
    id: "runs",
    route: "/runs",
    targetId: "runs-files",
    kicker: "Прогоны",
    title: "История заданий",
    body: "Статус, прогресс и результат каждого запуска. Кнопка «Файлы» открывает сохранённые отчёты и экспорт.",
  },
  {
    id: "files",
    route: "/files",
    targetId: "files-header",
    kicker: "Файлы",
    title: "Отчёты и экспорт",
    body: "HTML-отчёт открывается офлайн, а PDF, Word, Excel и JSON можно сохранить или отправить через «Поделиться».",
  },
];

export function buildTourSteps(): TourStep[] {
  return TOUR_STEPS.map((step) => ({ ...step }));
}

export function routePathname(route: string): string {
  const queryIndex = route.indexOf("?");
  return queryIndex >= 0 ? route.slice(0, queryIndex) : route;
}

export function initialTourState(): TourState {
  return {
    version: TOUR_VERSION,
    status: "pending",
    stepId: null,
    updatedAt: 0,
  };
}

const TOUR_STATUSES: TourStatus[] = [
  "pending",
  "in_progress",
  "completed",
  "skipped",
];

export function normalizeTourState(raw: unknown): TourState {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return initialTourState();
  }
  const record = raw as Record<string, unknown>;
  if (record.version !== TOUR_VERSION) return initialTourState();
  const status = TOUR_STATUSES.includes(record.status as TourStatus)
    ? (record.status as TourStatus)
    : "pending";
  const updatedAt =
    typeof record.updatedAt === "number" && Number.isFinite(record.updatedAt)
      ? record.updatedAt
      : 0;
  if (status === "in_progress") {
    return {
      version: TOUR_VERSION,
      status,
      stepId:
        typeof record.stepId === "string" && record.stepId.trim().length > 0
          ? record.stepId
          : null,
      updatedAt,
    };
  }
  return {
    version: TOUR_VERSION,
    status,
    stepId: null,
    updatedAt,
  };
}

export function shouldAutoStartTour(state: TourState): boolean {
  return state.status === "pending" || state.status === "in_progress";
}

export function beginTourState(
  stepId: string | null,
  now = Date.now(),
): TourState {
  return {
    version: TOUR_VERSION,
    status: "in_progress",
    stepId,
    updatedAt: now,
  };
}

export function completeTourState(now = Date.now()): TourState {
  return {
    version: TOUR_VERSION,
    status: "completed",
    stepId: null,
    updatedAt: now,
  };
}

export function skipTourState(now = Date.now()): TourState {
  return {
    version: TOUR_VERSION,
    status: "skipped",
    stepId: null,
    updatedAt: now,
  };
}

export function resolveTourStepIndex(
  steps: Pick<TourStep, "id">[],
  stepId: string | null,
): number {
  if (steps.length === 0) return 0;
  if (!stepId) return 0;
  const index = steps.findIndex((step) => step.id === stepId);
  return index >= 0 ? index : 0;
}

export function nextTourStep(
  steps: Pick<TourStep, "id">[],
  stepIndex: number,
): { index: number; completed: boolean } {
  if (steps.length === 0) return { index: 0, completed: true };
  if (stepIndex >= steps.length - 1) {
    return { index: steps.length - 1, completed: true };
  }
  return { index: Math.max(0, stepIndex) + 1, completed: false };
}

export function previousTourStep(stepIndex: number): number {
  return Math.max(0, stepIndex - 1);
}

export function tourProgress(
  steps: Pick<TourStep, "id">[],
  stepIndex: number,
): { current: number; total: number; label: string } {
  const total = steps.length;
  const current = total === 0 ? 0 : Math.min(Math.max(stepIndex + 1, 1), total);
  return {
    current,
    total,
    label: `Шаг ${current} из ${total}`,
  };
}
