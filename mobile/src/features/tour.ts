export const TOUR_VERSION = 2;

export type TourStatus = "pending" | "in_progress" | "completed" | "skipped";

export type TourState = {
  version: number;
  status: TourStatus;
  stepId: string | null;
  updatedAt: number;
};

export type TourData = {
  latestClientId?: string | null;
  latestProjectId?: string | null;
  latestRunId?: string | null;
  latestReportRunId?: string | null;
  latestDocumentId?: string | null;
};

export type TourStep = {
  id: string;
  route: string;
  targetId: string;
  kicker: string;
  title: string;
  body: string;
};

export type TourStepDefinition = Omit<TourStep, "route"> & {
  route: string;
};

export const TOUR_STEPS: TourStepDefinition[] = [
  {
    id: "home-intro",
    route: "/",
    targetId: "home-tour",
    kicker: "Обучение",
    title: "Экскурсия по приложению",
    body: "Подсветим кнопки и элементы меню и объясним, как всё устроено. Кнопка «Обучение» на главной всегда запускает экскурсию заново.",
  },
  {
    id: "home-profile",
    route: "/",
    targetId: "home-profile",
    kicker: "Главная",
    title: "Профиль",
    body: "Имя и сфера подставляются в отчёты. Изменить их можно здесь или в Настройках.",
  },
  {
    id: "home-local",
    route: "/",
    targetId: "home-local",
    kicker: "Главная",
    title: "Данные на телефоне",
    body: "Клиенты, досье, прогоны и отчёты хранятся локально. В Android-сборке база зашифрована SQLCipher.",
  },
  {
    id: "home-steps",
    route: "/",
    targetId: "home-steps",
    kicker: "Главная",
    title: "Первые шаги",
    body: "Пять шагов запуска: клиент → досье → документ → прогон → отчёт. Когда все выполнены, блок заменяется «Рабочим столом»: последний прогон, статистика и быстрые действия.",
  },
  {
    id: "tab-bar",
    route: "/",
    targetId: "tab-bar",
    kicker: "Навигация",
    title: "Пять разделов",
    body: "Нижняя панель — главная навигация: Главная, Клиенты, Студия, Прогоны и Настройки. Сейчас пройдём по каждому разделу и основным механикам.",
  },
  {
    id: "clients-new",
    route: "/clients",
    targetId: "clients-new",
    kicker: "Клиенты",
    title: "Клиентская база",
    body: "Здесь карточки клиентов, проекты и документы. Нажмите «Новый клиент» или «Создать клиента», чтобы завести первого; демо-клиент покажет структуру.",
  },
  {
    id: "client-detail",
    route: "/client/:latestClientId",
    targetId: "client-run",
    kicker: "Клиенты",
    title: "Карточка клиента",
    body: "В карточке — заметки, досье, проекты и документы. Кнопка «Запустить сотрудника» сразу передаёт клиента в работу, а «Импортировать документ» добавляет источник.",
  },
  {
    id: "dossier",
    route: "/dossier/:latestClientId",
    targetId: "dossier-header",
    kicker: "Клиенты",
    title: "Досье",
    body: "Досье можно собрать по сайту, вопросами или вручную, а также разобрать документ. Эти факты Тимлид передаёт сотрудникам при каждом запуске.",
  },
  {
    id: "project",
    route: "/project/:latestProjectId",
    targetId: "project-header",
    kicker: "Проекты",
    title: "Проект",
    body: "Проект группирует документы и задачи внутри клиента. Отсюда можно импортировать файл или запустить сотрудника в контексте проекта.",
  },
  {
    id: "import",
    route: "/import/:latestDocumentId",
    targetId: "document-header",
    kicker: "Документы",
    title: "Разбор документа",
    body: "Приложение показывает, что прочитано на телефоне. Отметьте блоки для досье и сохраните — факты попадут в карточку клиента без отправки файла в облако.",
  },
  {
    id: "client-new",
    route: "/client/new",
    targetId: "client-prefill",
    kicker: "Клиенты",
    title: "Новый клиент",
    body: "Вставьте сайт или «Название, Город» — Тимлид заполнит досье и предложит конкурентов. Поля ниже можно поправить вручную перед созданием.",
  },
  {
    id: "studio-employees",
    route: "/studio",
    targetId: "studio-employees",
    kicker: "Студия",
    title: "Сотрудники",
    body: "Выберите специалиста — откроется форма задания. Досье выбранного клиента подставляется в работу автоматически.",
  },
  {
    id: "studio-manager",
    route: "/studio",
    targetId: "studio-manager",
    kicker: "Студия",
    title: "Команда и сценарии",
    body: "«Цель для команды» запускает Тимлида: он соберёт цепочку сотрудников. Готовые сценарии помогают стартовать в один тап.",
  },
  {
    id: "run-new",
    route: "/run/new?kind=smm",
    targetId: "run-new-header",
    kicker: "Запуск",
    title: "Новое задание",
    body: "Опишите задачу сотруднику. Клиент, проект и досье выбираются автоматически; для СММ можно взять готовый сценарий.",
  },
  {
    id: "run-submit",
    route: "/run/new?kind=smm",
    targetId: "run-submit",
    kicker: "Запуск",
    title: "Старт и результат",
    body: "Задание выполняется 1–3 минуты. Прогресс и готовый HTML-отчёт появятся в «Прогонах» и «Файлах»; Android уведомит о готовности, если уведомления включены.",
  },
  {
    id: "runs",
    route: "/runs",
    targetId: "runs-files",
    kicker: "Прогоны",
    title: "История заданий",
    body: "Здесь статус, прогресс и результат каждого прогона. Кнопка «Файлы» открывает сохранённые отчёты и экспорт.",
  },
  {
    id: "run-detail",
    route: "/run/:latestRunId",
    targetId: "run-header",
    kicker: "Прогоны",
    title: "Карточка прогона",
    body: "Следите за шагами выполнения, читайте результат и «Что проверить вручную». Отсюда можно открыть отчёт, повторить запуск или изменить задачу.",
  },
  {
    id: "files",
    route: "/files",
    targetId: "files-header",
    kicker: "Файлы",
    title: "Отчёты и экспорт",
    body: "HTML-отчёт открывается офлайн. PDF, Word, Excel и JSON собираются кнопкой «Поделиться» в карточке отчёта — файл уходит в системное меню.",
  },
  {
    id: "report",
    route: "/report/:latestReportRunId",
    targetId: "report-header",
    kicker: "Отчёт",
    title: "Просмотр и экспорт",
    body: "Отчёт можно читать без сети, а в разделе «Экспорт» — сохранить в нужный формат или отправить из меню «Поделиться».",
  },
  {
    id: "settings-learning",
    route: "/settings",
    targetId: "settings-tour",
    kicker: "Настройки",
    title: "Обучение",
    body: "Экскурсию можно пройти заново в любой момент. Полный сброс шагов онбординга — кнопка «Пройти визард заново» в разделе «Локальные данные».",
  },
  {
    id: "settings-security",
    route: "/settings",
    targetId: "settings-security",
    kicker: "Настройки",
    title: "Доступ и безопасность",
    body: "В настройках — тариф и код доступа, PIN и биометрия, коды восстановления, активные устройства и уведомления.",
  },
  {
    id: "access",
    route: "/access",
    targetId: "access-panel",
    kicker: "Доступ",
    title: "Тариф и код",
    body: "Статус тарифа, срок действия и привязанные устройства. Код активации привязывается к аккаунту и открывает доступ на указанное число устройств.",
  },
  {
    id: "security",
    route: "/security",
    targetId: "security-panel",
    kicker: "Безопасность",
    title: "Защита входа",
    body: "PIN и биометрия защищают приложение при запуске и возврате из фона. Настройка и смена PIN — на этом экране.",
  },
  {
    id: "devices",
    route: "/devices",
    targetId: "devices-header",
    kicker: "Безопасность",
    title: "Устройства",
    body: "Здесь все телефоны с активным входом. Лишние или потерянные устройства можно отключить — они сразу потеряют доступ.",
  },
  {
    id: "recovery-codes",
    route: "/recovery-codes",
    targetId: "recovery-header",
    kicker: "Безопасность",
    title: "Коды восстановления",
    body: "Одноразовые коды помогут вернуть вход, если забыть пароль. Перевыпуск создаёт новые коды и отменяет старые.",
  },
  {
    id: "backup",
    route: "/backup",
    targetId: "backup-create",
    kicker: "Данные",
    title: "Резервная копия",
    body: "Создайте зашифрованный файл со всеми данными для переноса на другое устройство. Парольная фраза не сохраняется — без неё копию не восстановить.",
  },
  {
    id: "finish",
    route: "/",
    targetId: "home-steps",
    kicker: "Готово",
    title: "Обучение завершено",
    body: "Основные экраны и механики пройдены. Возвращайтесь к обучению через кнопку «Обучение» на главной или в Настройках.",
  },
];

const ROUTE_PARAM_RE = /:([A-Za-z][A-Za-z0-9]*)/g;

export function resolveTourRoute(
  template: string,
  data: TourData = {},
): string | null {
  let missing = false;
  const route = template.replace(ROUTE_PARAM_RE, (_match, key: string) => {
    const value = data[key as keyof TourData];
    if (typeof value !== "string" || value.trim().length === 0) {
      missing = true;
      return "";
    }
    return encodeURIComponent(value);
  });
  return missing ? null : route;
}

export function buildTourSteps(data: TourData = {}): TourStep[] {
  const steps: TourStep[] = [];
  for (const definition of TOUR_STEPS) {
    const route = resolveTourRoute(definition.route, data);
    if (route === null) continue;
    steps.push({ ...definition, route });
  }
  return steps;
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
