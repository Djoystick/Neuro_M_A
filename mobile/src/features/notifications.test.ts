import assert from "node:assert/strict";
import test from "node:test";

import { ApiError, appApi } from "../lib/api";
import { androidPushToken, jobIdFromNotificationData } from "./notifications";

test("a legacy subscription is not treated as Android push during the server upgrade", async (t) => {
  let state: unknown = { provider: "ntfy", available: true, subscription: { provider: "ntfy" } };
  t.mock.method(globalThis, "fetch", async () => Response.json(state));
  await assert.rejects(appApi.getPush("session"), (error) =>
    error instanceof ApiError && error.code === "unsupported_provider");

  state = { provider: "fcm", available: true, subscription: { provider: "fcm", token_ready: true, updated_at: 1 } };
  assert.equal((await appApi.getPush("session")).subscription?.token_ready, true);
});

test("only native Android tokens can be registered with FCM", () => {
  assert.equal(androidPushToken({ type: "android", data: "device-token" }), "device-token");
  assert.equal(androidPushToken({ type: "ios", data: "device-token" }), null);
  assert.equal(androidPushToken({ type: "android", data: "" }), null);
});

test("an Android job notification opens only a UUID job in the original session", () => {
  const id = "12c71948-9c6e-4f42-9a9b-702e7b8d8001";
  const data = { type: "job_status", job_id: id, device_id: "session-a", status: "done" };
  assert.equal(jobIdFromNotificationData(data, "session-a"), id);
  assert.equal(jobIdFromNotificationData({ ...data, status: "failed" }, "session-a"), id);
  assert.equal(jobIdFromNotificationData({ ...data, status: "running" }, "session-a"), null);
  assert.equal(jobIdFromNotificationData(data, "session-b"), null);
  assert.equal(jobIdFromNotificationData({ ...data, job_id: "../runs" }, "session-a"), null);
  assert.equal(jobIdFromNotificationData({ ...data, type: "other" }, "session-a"), null);
  assert.equal(jobIdFromNotificationData(null, "session-a"), null);
});
