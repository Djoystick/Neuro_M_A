import type {
  DossierExtractRequest,
  ExtractedDossierFieldRaw,
} from "@/features/dossier";
import type { ReportDocument } from "@/features/report-document";

export type ExtractDossierResponse = {
  fields: ExtractedDossierFieldRaw[];
  truncated: boolean;
};

export type PrefillDossier = {
  name?: string;
  business?: string;
  region?: string;
  site?: string;
  contacts?: string;
  smm_platforms?: string;
  smm_topics?: string;
  smm_frequency?: string;
  tone?: string;
  notes?: string;
  competitors?: string;
};

export type PrefillClientResponse = {
  dossier: PrefillDossier;
  confidence: Record<string, number>;
  sources: string[];
  socials: unknown[];
  cached?: boolean;
};

export type CompetitorCandidate = {
  name: string;
  url: string;
  platform: string;
  score?: number;
  reasons: string[];
};

export type CompetitorsResponse = {
  candidates: CompetitorCandidate[];
};

export type CompetitorSearchInput = {
  name?: string;
  business?: string;
  region?: string;
  site?: string;
};

export type AppUser = {
  id: number;
  login: string;
  display_name?: string | null;
  created_at: string | number;
  status?: string;
};

export type AppDevice = {
  id: string;
  name: string;
  platform: string;
  created_at: string | number;
  last_seen_at?: string | number;
  current?: boolean;
};

export type RegisterResponse = {
  token: string;
  user: AppUser;
  device: AppDevice;
  recovery_codes: string[];
};

export type LoginResponse = {
  token: string;
  user: AppUser;
  device: AppDevice;
};

export type MeResponse = {
  user: AppUser;
  device: AppDevice;
  billing_mode?: string;
  registration_open?: boolean;
};

export type DevicesResponse = {
  devices: AppDevice[];
};

export type RecoveryCodesStatusResponse = {
  remaining: number;
};

export type RotateRecoveryCodesResponse = {
  recovery_codes: string[];
  remaining: number;
};

export type AppEntitlement = {
  id: number;
  plan_id: string;
  plan_title: string;
  source: string;
  status: "active" | "expired" | "revoked";
  starts_at: string;
  expires_at: string;
  max_devices: number;
  devices_used: number;
  current_device: boolean;
};

export type AppAccess = {
  mode: string;
  allowed: boolean;
  unlimited: boolean;
  reason: string;
  plan: { id: string; title: string; description: string } | null;
  expires_at: string | null;
  entitlements: AppEntitlement[];
  token: string | null;
  token_expires_at: string | null;
  public_key: string;
  server_time: string;
};

export type AccessResponse = {
  access: AppAccess;
};

export type HealthResponse = {
  ok: boolean;
  service?: string;
  version?: string;
  registration_open?: boolean;
  billing_mode?: string;
};

export type StudioEmployee = {
  id: string;
  title: string;
  does: string;
  command: string;
  tier: "free" | "paid";
  estimate: { seconds: number; tokens: number };
  requires: string[];
};

export type StudioPreset = {
  id: string;
  title: string;
  hint: string;
  chain: string[];
  deliverable: string;
  requires_dossier: string[];
  goal_example: string;
};

export type StudioResponse = {
  employees: StudioEmployee[];
  presets: StudioPreset[];
  manager: { id: "goal"; title: string; command: string; does: string };
  default_preset: string;
  default_enabled: string[];
};

export type AppJobKind =
  | "analyze"
  | "brief"
  | "cluster"
  | "smm"
  | "copywriter"
  | "compare"
  | "goal";

export type AppJobStep = {
  title: string;
  status: "running" | "done" | "failed";
  detail?: string;
};

export type AppJobResult = {
  text: string;
  full_text: string;
  html?: string;
  filename?: string;
  report_document?: ReportDocument;
  manual_checks: string[];
  failed: boolean;
};

export type AppJob = {
  id: string;
  kind: AppJobKind;
  status: "queued" | "running" | "done" | "failed";
  client_id?: string;
  project_id?: string;
  created_at: number;
  started_at?: number;
  finished_at?: number;
  expires_at: number;
  progress: { percent: number; label: string };
  steps: AppJobStep[];
  result?: AppJobResult;
  error?: string;
};

export type CreateJobInput = {
  kind: AppJobKind;
  input: string;
  dossier: Record<string, string>;
  client_id?: string;
  project_id?: string;
  preset_id?: string;
};

export type PushSubscription = {
  provider: "fcm";
  updated_at: number;
  token_ready: boolean;
};

export type PushState = {
  available: boolean;
  provider: "fcm";
  subscription: PushSubscription | null;
};

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, status: number, message?: string) {
    super(message ?? code);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

const BASE_URL = (
  process.env.EXPO_PUBLIC_API_URL ?? "https://staff-chekgorit.duckdns.org"
).replace(/\/+$/, "");

const REQUEST_TIMEOUT_MS = 12_000;
const PREFILL_TIMEOUT_MS = 75_000;
const COMPETITORS_TIMEOUT_MS = 30_000;

type RequestOptions = {
  method?: "GET" | "POST" | "DELETE";
  body?: Record<string, unknown>;
  token?: string;
  timeoutMs?: number;
};

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    options.timeoutMs ?? REQUEST_TIMEOUT_MS,
  );
  const headers: Record<string, string> = { Accept: "application/json" };
  if (options.body) headers["Content-Type"] = "application/json";
  if (options.token) headers.Authorization = `Bearer ${options.token}`;

  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method: options.method ?? "GET",
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });
  } catch (error) {
    const aborted = error instanceof Error && error.name === "AbortError";
    throw new ApiError(
      "network",
      0,
      aborted ? "Сервер не ответил вовремя" : "Нет связи с сервером",
    );
  } finally {
    clearTimeout(timer);
  }

  const raw = await response.text();
  let data: unknown = null;
  if (raw) {
    try {
      data = JSON.parse(raw);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const code =
      data &&
      typeof data === "object" &&
      "error" in data &&
      typeof (data as { error: unknown }).error === "string"
        ? (data as { error: string }).error
        : `http_${response.status}`;
    throw new ApiError(code, response.status);
  }

  return data as T;
}

type AuthInput = {
  login: string;
  password: string;
  device_name: string;
  platform: string;
};

export const appApi = {
  health(): Promise<HealthResponse> {
    return request<HealthResponse>("/api/app/health");
  },

  register(input: AuthInput): Promise<RegisterResponse> {
    return request<RegisterResponse>("/api/app/auth/register", {
      method: "POST",
      body: input,
    });
  },

  login(input: AuthInput): Promise<LoginResponse> {
    return request<LoginResponse>("/api/app/auth/login", {
      method: "POST",
      body: input,
    });
  },

  logout(token: string): Promise<{ ok: boolean }> {
    return request<{ ok: boolean }>("/api/app/auth/logout", {
      method: "POST",
      token,
    });
  },

  recover(input: {
    login: string;
    recovery_code: string;
    new_password: string;
    device_name: string;
    platform: string;
  }): Promise<LoginResponse & { recovery_codes?: string[] }> {
    return request<LoginResponse & { recovery_codes?: string[] }>(
      "/api/app/auth/recover",
      { method: "POST", body: input },
    );
  },

  me(token: string): Promise<MeResponse> {
    return request<MeResponse>("/api/app/me", { token });
  },

  recoveryCodesStatus(token: string): Promise<RecoveryCodesStatusResponse> {
    return request<RecoveryCodesStatusResponse>(
      "/api/app/auth/recovery-codes",
      { token },
    );
  },

  rotateRecoveryCodes(
    token: string,
    password: string,
  ): Promise<RotateRecoveryCodesResponse> {
    return request<RotateRecoveryCodesResponse>(
      "/api/app/auth/recovery-codes/rotate",
      { method: "POST", token, body: { password } },
    );
  },

  devices(token: string): Promise<DevicesResponse> {
    return request<DevicesResponse>("/api/app/devices", { token });
  },

  access(token: string): Promise<AccessResponse> {
    return request<AccessResponse>("/api/app/access", { token });
  },

  activateAccess(
    token: string,
    code: string,
  ): Promise<{ ok: boolean; access: AppAccess }> {
    return request<{ ok: boolean; access: AppAccess }>(
      "/api/app/access/activate",
      { method: "POST", token, body: { code } },
    );
  },

  extractDossier(
    token: string,
    body: DossierExtractRequest,
  ): Promise<ExtractDossierResponse> {
    return request<ExtractDossierResponse>("/api/app/dossier/extract", {
      method: "POST",
      token,
      body,
    });
  },

  prefillClient(
    token: string,
    query: string,
  ): Promise<PrefillClientResponse> {
    return request<PrefillClientResponse>("/api/app/clients/prefill", {
      method: "POST",
      token,
      body: { query },
      timeoutMs: PREFILL_TIMEOUT_MS,
    });
  },

  findCompetitors(
    token: string,
    input: CompetitorSearchInput,
  ): Promise<CompetitorsResponse> {
    return request<CompetitorsResponse>("/api/app/clients/competitors", {
      method: "POST",
      token,
      body: {
        name: input.name ?? "",
        business: input.business ?? "",
        region: input.region ?? "",
        site: input.site ?? "",
      },
      timeoutMs: COMPETITORS_TIMEOUT_MS,
    });
  },

  revokeDevice(token: string, deviceId: string): Promise<{ ok: boolean }> {
    return request<{ ok: boolean }>(
      `/api/app/devices/${encodeURIComponent(deviceId)}`,
      {
        method: "DELETE",
        token,
      },
    );
  },

  studio(token: string): Promise<StudioResponse> {
    return request<StudioResponse>("/api/app/studio", { token });
  },

  createJob(
    token: string,
    body: CreateJobInput,
  ): Promise<{ job: AppJob }> {
    return request<{ job: AppJob }>("/api/app/jobs", {
      method: "POST",
      token,
      body: body as unknown as Record<string, unknown>,
      timeoutMs: 20_000,
    });
  },

  getJob(token: string, jobId: string): Promise<{ job: AppJob }> {
    return request<{ job: AppJob }>(
      `/api/app/jobs/${encodeURIComponent(jobId)}`,
      { token },
    );
  },

  retryJob(token: string, jobId: string): Promise<{ job: AppJob }> {
    return request<{ job: AppJob }>(
      `/api/app/jobs/${encodeURIComponent(jobId)}/retry`,
      { method: "POST", token, timeoutMs: 20_000 },
    );
  },

  async getPush(token: string): Promise<PushState> {
    const state = await request<PushState | null>("/api/app/push", { token });
    if (state?.provider !== "fcm") throw new ApiError("unsupported_provider", 0);
    return state;
  },

  registerPush(
    token: string,
    deviceToken: string,
  ): Promise<{ subscription: PushSubscription; available: boolean }> {
    return request<{ subscription: PushSubscription; available: boolean }>(
      "/api/app/push/register",
      {
        method: "POST",
        token,
        body: { provider: "fcm", token: deviceToken },
      },
    );
  },

  refreshPush(
    token: string,
    deviceToken: string,
  ): Promise<PushState> {
    return request<PushState>("/api/app/push/refresh", {
      method: "POST",
      token,
      body: { provider: "fcm", token: deviceToken },
    });
  },

  unregisterPush(token: string): Promise<{ ok: boolean }> {
    return request<{ ok: boolean }>("/api/app/push/register", {
      method: "DELETE",
      token,
    });
  },
};

export function isAccessDeniedError(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    (error.status === 402 ||
      error.code === "license_required" ||
      error.code === "device_limit" ||
      error.code === "license_code_revoked")
  );
}

export function isUnauthorizedError(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    (error.status === 401 ||
      error.code === "unauthorized" ||
      error.code === "invalid_token" ||
      error.code === "device_revoked")
  );
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case "login_taken":
        return "Этот логин уже занят";
      case "invalid_credentials":
        return "Неверный логин или пароль";
      case "invalid_current_password":
        return "Неверный пароль";
      case "account_blocked":
        return "Аккаунт заблокирован";
      case "registration_closed":
        return "Регистрация временно закрыта";
      case "rate_limited":
        return "Слишком много попыток. Попробуйте позже.";
      case "invalid_recovery_code":
        return "Код восстановления не подошёл";
      case "invalid_request":
        return "Проверьте заполненные поля";
      case "network":
        return error.message === "Сервер не ответил вовремя"
          ? "Сервер не ответил вовремя. Попробуйте ещё раз."
          : "Нет связи с сервером. Проверьте интернет и попробуйте ещё раз.";
      case "invalid_query":
        return "Пришлите ссылку на сайт или «Название, Город»";
      case "prefill_failed":
        return "Не удалось собрать досье. Попробуйте ещё раз или заполните вручную.";
      case "competitors_failed":
        return "Не удалось найти конкурентов. Попробуйте позже.";
      case "not_found":
        return "Не найдено";
      case "invalid_kind":
        return "Неизвестный сотрудник";
      case "invalid_preset":
        return "Неизвестный сценарий работы";
      case "empty_input":
        return "Заполните, что именно нужно сделать";
      case "invalid_dossier":
        return "Проверьте поля досье: возможно, ссылка на сайт указана неверно";
      case "input_too_long":
        return "Слишком длинная задача — сократите текст";
      case "unsupported_provider":
        return "Сервер пока не поддерживает системные уведомления Android. Результат задания доступен в «Прогонах».";
      case "invalid_push_token":
        return "Не удалось зарегистрировать уведомления. Попробуйте подключить их ещё раз.";
      case "invalid_device":
        return "Системные уведомления можно подключить только на активном Android-устройстве.";
      case "empty_document":
        return "В выбранных блоках нет текста для досье";
      case "extraction_failed":
        return "Не удалось разобрать документ. Попробуйте ещё раз или загрузите другой файл.";
      case "payload_too_large":
        return "Документ слишком большой для обработки";
      case "license_required":
        return "Нужен код доступа. Активируйте его в разделе «Доступ».";
      case "device_limit":
        return "Достигнут лимит устройств. Отключите лишнее устройство в настройках или активируйте доступ на другом устройстве.";
      case "invalid_license_code":
        return "Код не найден. Проверьте раскладку и символы.";
      case "license_code_used":
        return "Этот код уже активирован.";
      case "license_code_revoked":
        return "Этот код отозван.";
      case "device_not_found":
        return "Устройство не найдено. Войдите в аккаунт заново.";
      case "invalid_plan":
        return "Этот тариф сейчас недоступен.";
      default:
        return error.status >= 500
          ? "Сервер временно недоступен. Попробуйте позже."
          : "Не удалось выполнить запрос";
    }
  }
  return "Не удалось выполнить запрос. Попробуйте ещё раз.";
}
