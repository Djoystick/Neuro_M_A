import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";

type WebStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

function webStorage(): WebStorage | null {
  const scope = globalThis as unknown as { localStorage?: WebStorage };
  return scope.localStorage ?? null;
}

/** SecureStore on device (Keychain/Keystore); localStorage only for the web design preview. */
export async function getSecret(key: string): Promise<string | null> {
  if (Platform.OS === "web") return webStorage()?.getItem(key) ?? null;
  return SecureStore.getItemAsync(key);
}

export async function setSecret(key: string, value: string): Promise<void> {
  if (Platform.OS === "web") {
    webStorage()?.setItem(key, value);
    return;
  }
  await SecureStore.setItemAsync(key, value);
}

export async function removeSecret(key: string): Promise<void> {
  if (Platform.OS === "web") {
    webStorage()?.removeItem(key);
    return;
  }
  await SecureStore.deleteItemAsync(key);
}

export async function getSecretJson<T>(key: string): Promise<T | null> {
  const raw = await getSecret(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function setSecretJson(key: string, value: unknown): Promise<void> {
  await setSecret(key, JSON.stringify(value));
}

export const SECURE_KEYS = {
  dbKey: "marketologai.db.key",
  authToken: "marketologai.auth.token",
  authUser: "marketologai.auth.user",
  authDevice: "marketologai.auth.device",
  lockConfig: "marketologai.lock.config",
  pendingRecoveryCodes: "marketologai.recovery.pending",
  tourState: "marketologai.tour.state",
} as const;
