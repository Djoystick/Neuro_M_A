import {
  normalizePendingRecoveryCodes,
  pendingRecoveryCodesForUser,
  type PendingRecoveryCodes,
} from "@/features/recovery-codes";
import {
  getSecretJson,
  removeSecret,
  SECURE_KEYS,
  setSecretJson,
} from "./secure-storage";

let memory: PendingRecoveryCodes | null = null;

export async function savePendingRecoveryCodes(
  userId: number,
  codes: string[],
): Promise<void> {
  const pending = normalizePendingRecoveryCodes({
    version: 1,
    userId,
    codes,
    savedAt: Date.now(),
  });
  if (!pending) return;
  memory = pending;
  await setSecretJson(SECURE_KEYS.pendingRecoveryCodes, pending).catch(
    () => undefined,
  );
}

export async function getPendingRecoveryCodes(
  userId: number,
): Promise<string[] | null> {
  if (memory?.userId === userId) return [...memory.codes];
  const stored = await getSecretJson<unknown>(
    SECURE_KEYS.pendingRecoveryCodes,
  ).catch(() => null);
  const codes = pendingRecoveryCodesForUser(stored, userId);
  if (codes) {
    memory = normalizePendingRecoveryCodes(stored);
  }
  return codes;
}

export async function clearPendingRecoveryCodes(): Promise<void> {
  memory = null;
  await removeSecret(SECURE_KEYS.pendingRecoveryCodes).catch(() => undefined);
}
