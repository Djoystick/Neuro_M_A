// Push-контур мобильного приложения без FCM/Google/Expo.
// Устройство подписывается на случайную тему ntfy; сервер публикует только job_id и статус.
// В продакшене NTFY_BASE_URL указывает на self-hosted ntfy на VDS; в тестах = off.
import { randomBytes } from "node:crypto";
import { getDb } from "./db.ts";

export type PushProvider = "ntfy";

export interface PushSubscription {
  provider: PushProvider;
  topic: string;
  subscribe_url: string;
  app_url: string;
}

const TOPIC_RE = /^[A-Za-z0-9_-]{8,64}$/;

export function ntfyBaseUrl(): string {
  return (process.env.NTFY_BASE_URL ?? "https://ntfy.sh").trim().replace(/\/+$/, "");
}

export function pushAvailable(): boolean {
  const base = ntfyBaseUrl().toLowerCase();
  return base.length > 0 && base !== "off" && base !== "none";
}

function topicForUser(userId: number): string {
  return `marketologai_${userId}_${randomBytes(9).toString("hex")}`;
}

function appLink(base: string, topic: string): string {
  try {
    const url = new URL(base);
    return `ntfy://${url.host}/${encodeURIComponent(topic)}`;
  } catch {
    return `ntfy://ntfy.sh/${encodeURIComponent(topic)}`;
  }
}

function toSubscription(topic: string): PushSubscription {
  const base = ntfyBaseUrl();
  return {
    provider: "ntfy",
    topic,
    subscribe_url: `${base}/${encodeURIComponent(topic)}`,
    app_url: appLink(base, topic),
  };
}

export function getPushSubscription(userId: number, deviceId: string): PushSubscription | null {
  const row = getDb()
    .prepare("SELECT topic, provider FROM app_push_subscriptions WHERE user_id = ? AND device_id = ?")
    .get(userId, deviceId) as { topic: string; provider: string } | undefined;
  if (!row || row.provider !== "ntfy") return null;
  return toSubscription(row.topic);
}

export function registerPushSubscription(
  userId: number,
  deviceId: string,
  input: { provider?: unknown; topic?: unknown },
): PushSubscription {
  const provider = input.provider === undefined ? "ntfy" : String(input.provider);
  if (provider !== "ntfy") throw new Error("unsupported_provider");
  let topic = typeof input.topic === "string" ? input.topic.trim() : "";
  if (!topic) topic = topicForUser(userId);
  if (!TOPIC_RE.test(topic)) throw new Error("invalid_topic");
  const now = Date.now();
  getDb()
    .prepare(
      `INSERT INTO app_push_subscriptions (user_id, device_id, provider, topic, created_at, updated_at)
       VALUES (?, ?, 'ntfy', ?, ?, ?)
       ON CONFLICT(user_id, device_id) DO UPDATE SET provider = 'ntfy', topic = excluded.topic, updated_at = excluded.updated_at`,
    )
    .run(userId, deviceId, topic, now, now);
  return toSubscription(topic);
}

export function removePushSubscription(userId: number, deviceId: string): boolean {
  const res = getDb()
    .prepare("DELETE FROM app_push_subscriptions WHERE user_id = ? AND device_id = ?")
    .run(userId, deviceId) as { changes?: number };
  return Number(res.changes ?? 0) > 0;
}

/**
 * Публикация уведомления в ntfy. В тело не попадают досье, тема задания и имена клиентов:
 * только короткий id и статус. Ошибки сети не влияют на статус задания.
 */
export async function notifyJobFinished(
  userId: number,
  jobId: string,
  status: "done" | "failed",
): Promise<void> {
  if (!pushAvailable()) return;
  const rows = getDb()
    .prepare("SELECT topic FROM app_push_subscriptions WHERE user_id = ? AND provider = 'ntfy'")
    .all(userId) as Array<{ topic: string }>;
  if (rows.length === 0) return;
  const base = ntfyBaseUrl();
  const shortId = jobId.slice(0, 8);
  const title = status === "done" ? "Задание готово" : "Задание не выполнено";
  const body = `Задание ${shortId}: ${status === "done" ? "результат готов" : "ошибка"}`;
  const tag = status === "done" ? "white_check_mark" : "warning";
  await Promise.all(
    rows.map(async ({ topic }) => {
      try {
        await fetch(`${base}/${encodeURIComponent(topic)}`, {
          method: "POST",
          headers: {
            Title: title,
            Tags: tag,
            Priority: status === "done" ? "default" : "high",
            "Content-Type": "text/plain; charset=utf-8",
          },
          body,
          signal: AbortSignal.timeout(5_000),
        });
      } catch (err) {
        console.warn(`[push] ntfy ${shortId}: ${(err as Error).message}`);
      }
    }),
  );
}
