import type { DevicePushToken } from "expo-notifications";

export function androidPushToken(token: DevicePushToken | null | undefined): string | null {
  return token?.type === "android" && typeof token.data === "string" && token.data.length > 0
    ? token.data
    : null;
}

export function jobIdFromNotificationData(data: unknown, deviceId: string): string | null {
  if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
  const { type, device_id, job_id: jobId, status } = data as Record<string, unknown>;
  if (type !== "job_status" || device_id !== deviceId || (status !== "done" && status !== "failed")) return null;
  return typeof jobId === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(jobId)
    ? jobId
    : null;
}
