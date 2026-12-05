// Клиент API пульта: авторизация тремя путями (initData, ссылка/код, session-токен)
// и типизированные вызовы. Ошибки — объектом {message, detail}, чтобы UI показывал причину.

const TOKEN_KEY = "pult-token";

type TgWebApp = {
  initData?: string;
  initDataUnsafe?: Record<string, unknown> & { hash?: string; user?: { id: number } };
  ready?: () => void;
  expand?: () => void;
  colorScheme?: string;
  HapticFeedback?: { impactOccurred?: (s: string) => void; notificationOccurred?: (t: string) => void };
  BackButton?: { hide?: () => void; show?: () => void };
  setHeaderColor?: (c: string) => void;
  openInvoice?: (url: string, callback?: (status: string) => void) => void;
  openTelegramLink?: (url: string) => void;
};

export function tg(): TgWebApp | undefined {
  return (window as unknown as { Telegram?: { WebApp?: TgWebApp } }).Telegram?.WebApp;
}

export function haptic(kind: "tap" | "ok" | "error" = "tap"): void {
  const h = tg()?.HapticFeedback;
  try {
    if (!h) return;
    if (kind === "tap") h.impactOccurred?.("light");
    else h.notificationOccurred?.(kind === "ok" ? "success" : "error");
  } catch {
    // гептика не критична
  }
}

export function openInvoiceLink(url: string): Promise<string> {
  return new Promise((resolve) => {
    const w = tg();
    if (w?.openInvoice) { w.openInvoice(url, (status: string) => resolve(status)); return; }
    if (w?.openTelegramLink) { w.openTelegramLink(url); resolve('opened'); return; }
    window.open(url, '_blank');
    resolve('opened');
  });
}

export function sessionToken(): string | null {
  return sessionStorage.getItem(TOKEN_KEY);
}

export function setSessionToken(t: string): void {
  sessionStorage.setItem(TOKEN_KEY, t);
}

export function clearSession(): void {
  sessionStorage.removeItem(TOKEN_KEY);
}

async function post(path: string, body: unknown): Promise<Response> {
  return fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

/** Обменивает код из ссылки/бота на сессию. Возвращает текст ошибки или null. */
export async function loginWithCode(code: string): Promise<string | null> {
  try {
    const r = await post("/api/auth/token", { token: code });
    const j = (await r.json()) as { token?: string; detail?: string };
    if (!r.ok || !j.token) return j.detail ?? `код не принят (${r.status})`;
    setSessionToken(j.token);
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

/** Проверяет, есть ли доступ: ссылка → сессия → initData → initDataUnsafe. */
export async function ensureAuth(): Promise<boolean> {
  const code = new URLSearchParams(location.search).get("token");
  if (code) {
    const err = await loginWithCode(code);
    if (!err) {
      history.replaceState(null, "", location.pathname);
      return true;
    }
  }
  if (sessionToken()) return true;
  const w = tg();
  if (w?.initData) return true;
  const unsafe = w?.initDataUnsafe;
  if (unsafe?.user && unsafe.hash) {
    try {
      const r = await post("/api/auth/telegram-callback", unsafe);
      const j = (await r.json()) as { token?: string };
      if (r.ok && j.token) {
        setSessionToken(j.token);
        return true;
      }
    } catch {
      // падать некуда — покажем экран входа
    }
  }
  return false;
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = { ...(init?.headers as Record<string, string>) };
  const initData = tg()?.initData;
  if (initData) headers["X-Telegram-Init-Data"] = initData;
  const token = sessionToken();
  if (token) headers["X-Pult-Token"] = token;
  if (init?.body) headers["Content-Type"] = "application/json";
  const r = await fetch(path, { ...init, headers });
  if (r.status === 401) clearSession();
  if (!r.ok) {
    let detail = "";
    try {
      const j = (await r.json()) as { detail?: string; error?: string };
      detail = j.detail ?? j.error ?? "";
    } catch {
      // тело не JSON
    }
    throw new ApiError(r.status, detail || `HTTP ${r.status}`);
  }
  return (await r.json()) as T;
}

export const getJson = <T,>(path: string): Promise<T> => api<T>(path);
export const putJson = <T,>(path: string, body: unknown): Promise<T> => api<T>(path, { method: "PUT", body: JSON.stringify(body) });
export const postJson = <T,>(path: string, body: unknown = {}): Promise<T> => api<T>(path, { method: "POST", body: JSON.stringify(body) });
export const deleteJson = <T,>(path: string): Promise<T> => api<T>(path, { method: "DELETE" });