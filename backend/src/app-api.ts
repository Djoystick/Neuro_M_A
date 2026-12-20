// HTTP-слой мобильного API (/api/app): тонкая обёртка над app-auth.ts.
// Возвращает false для чужих путей, чтобы miniapp.ts продолжил обработку как раньше.
import type { IncomingMessage, ServerResponse } from "node:http";
import { APP_VERSION } from "./version.ts";
import {
  extractDossier,
  ExtractionFailedError,
  ExtractionInputError,
} from "./dossier-extract.ts";
import { discoverCompetitors } from "./competitors.ts";
import { prefillDossier } from "./prefill.ts";
import {
  activateLicenseCode,
  AppLicenseError,
  checkAppAccess,
} from "./app-licenses.ts";
import {
  appJobMaxBodyBytes,
  createAppJob,
  getAppJob,
  getStudioCatalog,
  JobInputError,
  listAppJobs,
  parseAppJobRequest,
  retryAppJob,
} from "./app-jobs.ts";
import {
  getPushSubscription,
  ntfyBaseUrl,
  pushAvailable,
  registerPushSubscription,
  removePushSubscription,
} from "./app-push.ts";
import {
  billingMode,
  clearRateLimit,
  countUnusedRecoveryCodes,
  findSessionByToken,
  hitRateLimit,
  isValidPassword,
  listAppDevices,
  loginAppUser,
  logoutSession,
  normalizeLogin,
  publicDevice,
  publicUser,
  recoverAppUser,
  registerAppUser,
  registrationOpen,
  revokeAppDevice,
  rotateRecoveryCodes,
  touchDevice,
  type AppDeviceRow,
  type AppUserRow,
} from "./app-auth.ts";

const MAX_BODY_BYTES = 16 * 1024;
const MAX_EXTRACT_BODY_BYTES = 4 * 1024 * 1024;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const LOGIN_RATE_MAX = 10;
const RECOVER_RATE_MAX = 10;
const REGISTER_RATE_MAX = 10;
const EXTRACT_RATE_MAX = 10;
const PREFILL_RATE_MAX = 10;
const COMPETITORS_RATE_MAX = 20;
const JOB_CREATE_RATE_MAX = 60;
const LICENSE_ACTIVATE_RATE_MAX = 10;
const RECOVERY_ROTATE_RATE_MAX = 10;

class HttpError extends Error {
  status: number;
  code: string;
  headers: Record<string, string>;

  constructor(status: number, code: string, headers: Record<string, string> = {}) {
    super(code);
    this.status = status;
    this.code = code;
    this.headers = headers;
  }
}

function sendJson(res: ServerResponse, status: number, data: unknown, headers: Record<string, string> = {}): void {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...headers,
  });
  res.end(JSON.stringify(data));
}

function bodyToString(req: IncomingMessage, maxBytes = MAX_BODY_BYTES): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let settled = false;

    const cleanup = () => {
      req.removeListener("data", onData);
      req.removeListener("end", onEnd);
      req.removeListener("error", onError);
    };

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      req.resume();
      reject(err);
    };

    const onData = (chunk: Buffer | string) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buf.length;
      if (size > maxBytes) {
        fail(new HttpError(413, "payload_too_large"));
        return;
      }
      chunks.push(buf);
    };

    const onEnd = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(Buffer.concat(chunks).toString("utf8"));
    };

    const onError = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const declared = Number(req.headers["content-length"] ?? "");
    if (Number.isFinite(declared) && declared > maxBytes) {
      fail(new HttpError(413, "payload_too_large"));
      return;
    }

    req.on("data", onData);
    req.on("end", onEnd);
    req.on("error", onError);
  });
}

async function readJsonBody(req: IncomingMessage, maxBytes = MAX_BODY_BYTES): Promise<Record<string, unknown>> {
  const text = (await bodyToString(req, maxBytes)).trim();
  if (!text) throw new HttpError(400, "invalid_json");
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new HttpError(400, "invalid_json");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new HttpError(400, "invalid_json");
  }
  return parsed as Record<string, unknown>;
}

function clientIp(req: IncomingMessage): string {
  const remote = req.socket.remoteAddress ?? "unknown";
  const isLoopback = remote === "127.0.0.1" || remote === "::1" || remote === "::ffff:127.0.0.1" || remote.startsWith("127.");
  if (isLoopback) {
    const raw = req.headers["x-forwarded-for"];
    const value = Array.isArray(raw) ? raw[0] : raw;
    const first = value?.split(",")[0]?.trim();
    if (first) return first;
  }
  return remote;
}

function bearerToken(req: IncomingMessage): string | null {
  const raw = req.headers.authorization;
  const header = Array.isArray(raw) ? raw[0] : raw;
  if (!header) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  if (!match) return null;
  const token = match[1] ?? "";
  return token.length > 0 && token.length <= 512 ? token : null;
}

function authenticate(req: IncomingMessage, res: ServerResponse): { user: AppUserRow; device: AppDeviceRow; rawToken: string } | null {
  const rawToken = bearerToken(req);
  if (!rawToken) {
    sendJson(res, 401, { error: "unauthorized" });
    return null;
  }
  const session = findSessionByToken(rawToken);
  if (!session) {
    sendJson(res, 401, { error: "unauthorized" });
    return null;
  }
  if (session.user.status !== "active") {
    sendJson(res, 403, { error: "account_blocked" });
    return null;
  }
  return { ...session, rawToken };
}

function methodNotAllowed(res: ServerResponse, allow: string): true {
  sendJson(res, 405, { error: "method_not_allowed" }, { Allow: allow });
  return true;
}

function rateLimited(res: ServerResponse, retryAfterSec: number): true {
  sendJson(res, 429, { error: "rate_limited" }, { "Retry-After": String(retryAfterSec) });
  return true;
}

function ensureMechanicAccess(userId: number, deviceId: string, res: ServerResponse): boolean {
  const access = checkAppAccess(userId, deviceId);
  if (access.allowed) return true;
  sendJson(res, 402, { error: access.reason });
  return false;
}

export async function handleAppApi(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
  const path = url.pathname;
  if (path !== "/api/app" && !path.startsWith("/api/app/")) return false;

  try {
    if (path === "/api/app/health") {
      if (req.method !== "GET") return methodNotAllowed(res, "GET");
      sendJson(res, 200, {
        ok: true,
        service: "marketologai-app",
        version: APP_VERSION,
        registration_open: registrationOpen(),
        billing_mode: billingMode(),
      });
      return true;
    }

    if (path === "/api/app/auth/register") {
      if (req.method !== "POST") return methodNotAllowed(res, "POST");
      const body = await readJsonBody(req);
      if (!registrationOpen()) {
        sendJson(res, 403, { error: "registration_closed" });
        return true;
      }
      const limit = hitRateLimit(`register:${clientIp(req)}`, REGISTER_RATE_MAX, RATE_WINDOW_MS);
      if (!limit.allowed) return rateLimited(res, limit.retryAfterSec);
      const result = registerAppUser(body);
      if (!result.ok) {
        sendJson(res, result.status, { error: result.error });
        return true;
      }
      sendJson(res, 201, {
        token: result.token,
        user: result.user,
        device: result.device,
        recovery_codes: result.recovery_codes,
      });
      return true;
    }

    if (path === "/api/app/auth/login") {
      if (req.method !== "POST") return methodNotAllowed(res, "POST");
      const body = await readJsonBody(req);
      const key = `login:${clientIp(req)}:${normalizeLogin(body.login)}`;
      const limit = hitRateLimit(key, LOGIN_RATE_MAX, RATE_WINDOW_MS);
      if (!limit.allowed) return rateLimited(res, limit.retryAfterSec);
      const result = loginAppUser(body);
      if (!result.ok) {
        sendJson(res, result.status, { error: result.error });
        return true;
      }
      clearRateLimit(key);
      sendJson(res, 200, { token: result.token, user: result.user, device: result.device });
      return true;
    }

    if (path === "/api/app/auth/logout") {
      if (req.method !== "POST") return methodNotAllowed(res, "POST");
      const session = authenticate(req, res);
      if (!session) return true;
      logoutSession(session.rawToken);
      sendJson(res, 200, { ok: true });
      return true;
    }

    if (path === "/api/app/auth/recover") {
      if (req.method !== "POST") return methodNotAllowed(res, "POST");
      const body = await readJsonBody(req);
      if (!isValidPassword(body.new_password)) {
        sendJson(res, 400, { error: "invalid_password" });
        return true;
      }
      const key = `recover:${clientIp(req)}:${normalizeLogin(body.login)}`;
      const limit = hitRateLimit(key, RECOVER_RATE_MAX, RATE_WINDOW_MS);
      if (!limit.allowed) return rateLimited(res, limit.retryAfterSec);
      const result = recoverAppUser(body);
      if (!result.ok) {
        sendJson(res, result.status, { error: result.error });
        return true;
      }
      clearRateLimit(key);
      sendJson(res, 200, {
        token: result.token,
        user: result.user,
        device: result.device,
        recovery_codes: result.recovery_codes,
      });
      return true;
    }

    if (path === "/api/app/auth/recovery-codes") {
      if (req.method !== "GET") return methodNotAllowed(res, "GET");
      const session = authenticate(req, res);
      if (!session) return true;
      sendJson(res, 200, { remaining: countUnusedRecoveryCodes(session.user.id) });
      return true;
    }

    if (path === "/api/app/auth/recovery-codes/rotate") {
      if (req.method !== "POST") return methodNotAllowed(res, "POST");
      const session = authenticate(req, res);
      if (!session) return true;
      const limit = hitRateLimit(
        `recovery-rotate:${session.user.id}`,
        RECOVERY_ROTATE_RATE_MAX,
        RATE_WINDOW_MS,
      );
      if (!limit.allowed) return rateLimited(res, limit.retryAfterSec);
      const body = await readJsonBody(req);
      const result = rotateRecoveryCodes(session.user.id, body.password);
      if (!result.ok) {
        sendJson(res, result.status, { error: result.error });
        return true;
      }
      sendJson(res, 200, {
        recovery_codes: result.recovery_codes,
        remaining: result.recovery_codes.length,
      });
      return true;
    }

    if (path === "/api/app/me") {
      if (req.method !== "GET") return methodNotAllowed(res, "GET");
      const session = authenticate(req, res);
      if (!session) return true;
      const seenAt = touchDevice(session.device.id);
      const device = publicDevice({ ...session.device, last_seen_at: seenAt });
      sendJson(res, 200, {
        user: publicUser(session.user),
        device,
        billing_mode: billingMode(),
        registration_open: registrationOpen(),
      });
      return true;
    }

    if (path === "/api/app/access") {
      if (req.method !== "GET") return methodNotAllowed(res, "GET");
      const session = authenticate(req, res);
      if (!session) return true;
      sendJson(res, 200, { access: checkAppAccess(session.user.id, session.device.id) });
      return true;
    }

    if (path === "/api/app/access/activate") {
      if (req.method !== "POST") return methodNotAllowed(res, "POST");
      const session = authenticate(req, res);
      if (!session) return true;
      const limit = hitRateLimit(
        `app-license-activate:${session.user.id}`,
        LICENSE_ACTIVATE_RATE_MAX,
        RATE_WINDOW_MS,
      );
      if (!limit.allowed) return rateLimited(res, limit.retryAfterSec);
      const body = await readJsonBody(req);
      try {
        const result = activateLicenseCode(session.user.id, body.code, session.device.id);
        sendJson(res, 200, { ok: true, access: result.access });
      } catch (err) {
        if (err instanceof AppLicenseError) {
          sendJson(res, err.status, { error: err.code });
          return true;
        }
        throw err;
      }
      return true;
    }

    if (path === "/api/app/clients/prefill") {
      if (req.method !== "POST") return methodNotAllowed(res, "POST");
      const session = authenticate(req, res);
      if (!session) return true;
      if (!ensureMechanicAccess(session.user.id, session.device.id, res)) return true;
      const limit = hitRateLimit(`app-prefill:${session.user.id}`, PREFILL_RATE_MAX, RATE_WINDOW_MS);
      if (!limit.allowed) return rateLimited(res, limit.retryAfterSec);
      const body = await readJsonBody(req);
      const query = typeof body.query === "string" ? body.query.trim() : "";
      try {
        const result = await prefillDossier(query);
        if (!result.ok) {
          sendJson(res, 400, { error: "invalid_query", detail: result.reason });
          return true;
        }
        sendJson(res, 200, { ...result.payload, cached: result.cached });
      } catch (err) {
        console.error(`[app-api] prefill user=${session.user.id}: ${(err as Error).message}`);
        sendJson(res, 502, { error: "prefill_failed" });
      }
      return true;
    }

    if (path === "/api/app/clients/competitors") {
      if (req.method !== "POST") return methodNotAllowed(res, "POST");
      const session = authenticate(req, res);
      if (!session) return true;
      if (!ensureMechanicAccess(session.user.id, session.device.id, res)) return true;
      const limit = hitRateLimit(`app-competitors:${session.user.id}`, COMPETITORS_RATE_MAX, RATE_WINDOW_MS);
      if (!limit.allowed) return rateLimited(res, limit.retryAfterSec);
      const body = await readJsonBody(req);
      const field = (key: string, max: number): string =>
        typeof body[key] === "string" ? body[key].trim().slice(0, max) : "";
      try {
        const candidates = await discoverCompetitors({
          name: field("name", 80),
          business: field("business", 240),
          region: field("region", 120),
          site: field("site", 200),
        });
        sendJson(res, 200, { candidates });
      } catch (err) {
        console.error(`[app-api] competitors user=${session.user.id}: ${(err as Error).message}`);
        sendJson(res, 502, { error: "competitors_failed" });
      }
      return true;
    }

    if (path === "/api/app/dossier/extract") {
      if (req.method !== "POST") return methodNotAllowed(res, "POST");
      const session = authenticate(req, res);
      if (!session) return true;
      if (!ensureMechanicAccess(session.user.id, session.device.id, res)) return true;
      const limit = hitRateLimit(`dossier-extract:${session.user.id}`, EXTRACT_RATE_MAX, RATE_WINDOW_MS);
      if (!limit.allowed) return rateLimited(res, limit.retryAfterSec);
      const body = await readJsonBody(req, MAX_EXTRACT_BODY_BYTES);
      try {
        const result = await extractDossier(body);
        sendJson(res, 200, { fields: result.fields, truncated: result.truncated });
      } catch (err) {
        if (err instanceof ExtractionInputError) {
          sendJson(res, err.status, { error: err.code });
          return true;
        }
        if (err instanceof ExtractionFailedError) {
          console.error(`[app-api] dossier extract user=${session.user.id}: ${err.message}`);
          sendJson(res, 502, { error: "extraction_failed" });
          return true;
        }
        throw err;
      }
      return true;
    }

    if (path === "/api/app/studio") {
      if (req.method !== "GET") return methodNotAllowed(res, "GET");
      const session = authenticate(req, res);
      if (!session) return true;
      if (!ensureMechanicAccess(session.user.id, session.device.id, res)) return true;
      sendJson(res, 200, getStudioCatalog());
      return true;
    }

    if (path === "/api/app/jobs") {
      if (req.method === "GET") {
        const session = authenticate(req, res);
        if (!session) return true;
        sendJson(res, 200, { jobs: listAppJobs(session.user.id) });
        return true;
      }
      if (req.method !== "POST") return methodNotAllowed(res, "GET, POST");
      const session = authenticate(req, res);
      if (!session) return true;
      if (!ensureMechanicAccess(session.user.id, session.device.id, res)) return true;
      const limit = hitRateLimit(`app-jobs:${session.user.id}`, JOB_CREATE_RATE_MAX, RATE_WINDOW_MS);
      if (!limit.allowed) return rateLimited(res, limit.retryAfterSec);
      const body = await readJsonBody(req, appJobMaxBodyBytes());
      try {
        const request = parseAppJobRequest(body);
        const job = createAppJob(session.user.id, request);
        sendJson(res, 202, { job });
      } catch (err) {
        if (err instanceof JobInputError) {
          sendJson(res, err.status, { error: err.code, ...(err.message && err.message !== err.code ? { detail: err.message } : {}) });
          return true;
        }
        throw err;
      }
      return true;
    }

    const jobRetryMatch = /^\/api\/app\/jobs\/([^/]+)\/retry$/.exec(path);
    if (jobRetryMatch) {
      if (req.method !== "POST") return methodNotAllowed(res, "POST");
      const session = authenticate(req, res);
      if (!session) return true;
      if (!ensureMechanicAccess(session.user.id, session.device.id, res)) return true;
      const limit = hitRateLimit(`app-jobs:${session.user.id}`, JOB_CREATE_RATE_MAX, RATE_WINDOW_MS);
      if (!limit.allowed) return rateLimited(res, limit.retryAfterSec);
      const jobId = decodeURIComponent(jobRetryMatch[1] ?? "");
      const job = retryAppJob(session.user.id, jobId);
      if (!job) {
        sendJson(res, 404, { error: "not_found" });
        return true;
      }
      sendJson(res, 202, { job });
      return true;
    }

    const jobMatch = /^\/api\/app\/jobs\/([^/]+)$/.exec(path);
    if (jobMatch) {
      if (req.method !== "GET") return methodNotAllowed(res, "GET");
      const session = authenticate(req, res);
      if (!session) return true;
      const jobId = decodeURIComponent(jobMatch[1] ?? "");
      const job = getAppJob(session.user.id, jobId);
      if (!job) {
        sendJson(res, 404, { error: "not_found" });
        return true;
      }
      sendJson(res, 200, { job });
      return true;
    }

    if (path === "/api/app/push") {
      if (req.method !== "GET") return methodNotAllowed(res, "GET");
      const session = authenticate(req, res);
      if (!session) return true;
      sendJson(res, 200, {
        available: pushAvailable(),
        provider: "ntfy",
        subscription: getPushSubscription(session.user.id, session.device.id),
        base_url: pushAvailable() ? ntfyBaseUrl() : null,
      });
      return true;
    }

    if (path === "/api/app/push/register") {
      if (req.method === "DELETE") {
        const session = authenticate(req, res);
        if (!session) return true;
        removePushSubscription(session.user.id, session.device.id);
        sendJson(res, 200, { ok: true });
        return true;
      }
      if (req.method !== "POST") return methodNotAllowed(res, "POST, DELETE");
      const session = authenticate(req, res);
      if (!session) return true;
      const body = await readJsonBody(req);
      try {
        const subscription = registerPushSubscription(session.user.id, session.device.id, body);
        sendJson(res, 200, { subscription, available: pushAvailable() });
      } catch (err) {
        const code = (err as Error).message;
        sendJson(res, 400, { error: code === "unsupported_provider" || code === "invalid_topic" ? code : "invalid_request" });
      }
      return true;
    }

    if (path === "/api/app/devices") {
      if (req.method !== "GET") return methodNotAllowed(res, "GET");
      const session = authenticate(req, res);
      if (!session) return true;
      sendJson(res, 200, { devices: listAppDevices(session.user.id, session.device.id) });
      return true;
    }

    const deviceMatch = /^\/api\/app\/devices\/([^/]+)$/.exec(path);
    if (deviceMatch) {
      if (req.method !== "DELETE") return methodNotAllowed(res, "DELETE");
      const session = authenticate(req, res);
      if (!session) return true;
      let deviceId = deviceMatch[1] ?? "";
      try {
        deviceId = decodeURIComponent(deviceId);
      } catch {
        // оставляем как есть — такого id всё равно нет
      }
      if (!revokeAppDevice(session.user.id, deviceId)) {
        sendJson(res, 404, { error: "not_found" });
        return true;
      }
      sendJson(res, 200, { ok: true });
      return true;
    }

    sendJson(res, 404, { error: "not_found" });
    return true;
  } catch (err) {
    if (err instanceof HttpError) {
      sendJson(res, err.status, { error: err.code }, err.headers);
      return true;
    }
    console.error(`[app-api] ${req.method ?? "?"} ${path}: ${(err as Error)?.message ?? "unknown error"}`);
    if (!res.headersSent) sendJson(res, 500, { error: "internal_error" });
    return true;
  }
}
