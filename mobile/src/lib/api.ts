import type {
  DossierExtractRequest,
  ExtractedDossierFieldRaw,
} from "@/features/dossier";

export type ExtractDossierResponse = {
  fields: ExtractedDossierFieldRaw[];
  truncated: boolean;
};

export type AppUser = {
  id: number;
  login: string;
  display_name?: string | null;
  created_at: string | number;
  status?: string;
};

export type AppDevice = {
  id: number;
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

export type HealthResponse = {
  ok: boolean;
  service?: string;
  version?: string;
  registration_open?: boolean;
  billing_mode?: string;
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

type RequestOptions = {
  method?: "GET" | "POST" | "DELETE";
  body?: Record<string, unknown>;
  token?: string;
};

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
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

  devices(token: string): Promise<DevicesResponse> {
    return request<DevicesResponse>("/api/app/devices", { token });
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

  revokeDevice(token: string, deviceId: number): Promise<{ ok: boolean }> {
    return request<{ ok: boolean }>(`/api/app/devices/${deviceId}`, {
      method: "DELETE",
      token,
    });
  },
};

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
        return "Нет связи с сервером. Проверьте интернет и попробуйте ещё раз.";
    case "not_found":
      return "Устройство не найдено";
    case "empty_document":
      return "В выбранных блоках нет текста для досье";
    case "extraction_failed":
      return "Не удалось разобрать документ. Попробуйте ещё раз или загрузите другой файл.";
    case "payload_too_large":
      return "Документ слишком большой для обработки";
      default:
        return error.status >= 500
          ? "Сервер временно недоступен. Попробуйте позже."
          : "Не удалось выполнить запрос";
    }
  }
  return "Не удалось выполнить запрос. Попробуйте ещё раз.";
}
