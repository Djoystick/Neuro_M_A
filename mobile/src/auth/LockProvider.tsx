import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AppState, Platform } from "react-native";
import * as Crypto from "expo-crypto";
import * as LocalAuthentication from "expo-local-authentication";

import { useAuth } from "@/auth/AuthProvider";
import {
  INITIAL_PIN_ATTEMPT_STATE,
  canAttemptPin,
  cooldownRemainingMs,
  isValidPin,
  parseAppLockConfig,
  pinValidationMessage,
  registerFailedPinAttempt,
  type AppLockConfig,
  type PinAttemptState,
} from "@/features/lock";
import {
  getSecretJson,
  removeSecret,
  SECURE_KEYS,
  setSecretJson,
} from "@/lib/secure-storage";

export type PinUnlockResult =
  | { ok: true }
  | { ok: false; reason: "invalid" | "cooldown"; retryAfterMs?: number };

type LockContextValue = {
  ready: boolean;
  enabled: boolean;
  locked: boolean;
  biometricEnabled: boolean;
  biometryAvailable: boolean;
  biometryLabel: string;
  cooldownUntil: number;
  setPin: (pin: string) => Promise<void>;
  verifyPin: (pin: string) => Promise<boolean>;
  disableProtection: () => Promise<void>;
  enableBiometrics: () => Promise<boolean>;
  disableBiometrics: () => Promise<void>;
  unlockWithPin: (pin: string) => Promise<PinUnlockResult>;
  unlockWithBiometrics: () => Promise<boolean>;
  lockNow: () => void;
};

const LockContext = createContext<LockContextValue | null>(null);

async function hashPin(pin: string, salt: string): Promise<string> {
  return Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    `${salt}:${pin}`,
  );
}

function randomSalt(): string {
  return Array.from(Crypto.getRandomBytes(16), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

export function LockProvider({ children }: { children: React.ReactNode }) {
  const { status, user } = useAuth();
  const [config, setConfig] = useState<AppLockConfig | null>(null);
  const [ready, setReady] = useState(false);
  const [locked, setLocked] = useState(false);
  const [attempts, setAttempts] = useState<PinAttemptState>(
    INITIAL_PIN_ATTEMPT_STATE,
  );
  const [biometry, setBiometry] = useState({
    available: false,
    label: "по биометрии",
  });

  const configRef = useRef<AppLockConfig | null>(null);
  const attemptsRef = useRef<PinAttemptState>(INITIAL_PIN_ATTEMPT_STATE);
  const statusRef = useRef(status);
  const authPromptRef = useRef(false);
  const lockGraceUntilRef = useRef(0);
  const appStateRef = useRef(AppState.currentState);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  const refreshBiometry = useCallback(async () => {
    if (Platform.OS === "web") {
      setBiometry({ available: false, label: "по биометрии" });
      return;
    }
    try {
      const [hardware, enrolled, types] = await Promise.all([
        LocalAuthentication.hasHardwareAsync(),
        LocalAuthentication.isEnrolledAsync(),
        LocalAuthentication.supportedAuthenticationTypesAsync(),
      ]);
      const label = types.includes(
        LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION,
      )
        ? "по лицу"
        : types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT)
          ? "по отпечатку"
          : "по биометрии";
      setBiometry({ available: hardware && enrolled, label });
    } catch {
      setBiometry({ available: false, label: "по биометрии" });
    }
  }, []);

  useEffect(() => {
    void refreshBiometry();
  }, [refreshBiometry]);

  const runBiometricPrompt = useCallback(
    async (promptMessage: string): Promise<boolean> => {
      if (Platform.OS === "web") return false;
      authPromptRef.current = true;
      try {
        const [hardware, enrolled] = await Promise.all([
          LocalAuthentication.hasHardwareAsync(),
          LocalAuthentication.isEnrolledAsync(),
        ]);
        if (!hardware || !enrolled) {
          setBiometry((previous) => ({ ...previous, available: false }));
          return false;
        }
        const result = await LocalAuthentication.authenticateAsync({
          promptMessage,
          cancelLabel: "Ввести PIN",
          disableDeviceFallback: true,
          requireConfirmation: true,
        });
        return result.success;
      } catch {
        return false;
      } finally {
        authPromptRef.current = false;
        lockGraceUntilRef.current = Date.now() + 1500;
      }
    },
    [],
  );

  useEffect(() => {
    if (status === "loading") return;
    let cancelled = false;
    setReady(false);
    setAttempts(INITIAL_PIN_ATTEMPT_STATE);
    attemptsRef.current = INITIAL_PIN_ATTEMPT_STATE;

    (async () => {
      try {
        if (status !== "signedIn" || !user) {
          await removeSecret(SECURE_KEYS.lockConfig).catch(() => undefined);
          if (cancelled) return;
          configRef.current = null;
          setConfig(null);
          setLocked(false);
          return;
        }
        const stored = parseAppLockConfig(
          await getSecretJson<unknown>(SECURE_KEYS.lockConfig).catch(
            () => null,
          ),
        );
        if (cancelled) return;
        if (stored && stored.userId === user.id) {
          configRef.current = stored;
          setConfig(stored);
          setLocked(true);
        } else {
          if (stored) {
            await removeSecret(SECURE_KEYS.lockConfig).catch(() => undefined);
          }
          if (cancelled) return;
          configRef.current = null;
          setConfig(null);
          setLocked(false);
        }
      } catch {
        if (!cancelled) {
          configRef.current = null;
          setConfig(null);
          setLocked(false);
        }
      } finally {
        if (!cancelled) setReady(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [status, user?.id]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (nextState) => {
      const previous = appStateRef.current;
      appStateRef.current = nextState;
      if (nextState === "active") {
        void refreshBiometry();
        return;
      }
      if (
        nextState === "background" &&
        previous !== "background" &&
        !authPromptRef.current &&
        Date.now() >= lockGraceUntilRef.current &&
        statusRef.current === "signedIn" &&
        configRef.current
      ) {
        setLocked(true);
      }
    });
    return () => subscription.remove();
  }, [refreshBiometry]);

  const persistConfig = useCallback(async (next: AppLockConfig) => {
    await setSecretJson(SECURE_KEYS.lockConfig, next);
    configRef.current = next;
    setConfig(next);
  }, []);

  const setPin = useCallback(
    async (pin: string) => {
      if (!user) throw new Error("Вход не выполнен");
      if (!isValidPin(pin)) {
        throw new Error(pinValidationMessage(pin) ?? "Некорректный PIN");
      }
      const salt = randomSalt();
      const hash = await hashPin(pin, salt);
      const next: AppLockConfig = {
        version: 1,
        userId: user.id,
        pinSalt: salt,
        pinHash: hash,
        biometric: configRef.current?.biometric ?? false,
        updatedAt: Date.now(),
      };
      await persistConfig(next);
      attemptsRef.current = INITIAL_PIN_ATTEMPT_STATE;
      setAttempts(INITIAL_PIN_ATTEMPT_STATE);
      setLocked(false);
    },
    [persistConfig, user],
  );

  const verifyPin = useCallback(async (pin: string): Promise<boolean> => {
    const current = configRef.current;
    if (!current || !isValidPin(pin)) return false;
    const hash = await hashPin(pin, current.pinSalt);
    return hash === current.pinHash;
  }, []);

  const disableProtection = useCallback(async () => {
    await removeSecret(SECURE_KEYS.lockConfig).catch(() => undefined);
    configRef.current = null;
    setConfig(null);
    setLocked(false);
    attemptsRef.current = INITIAL_PIN_ATTEMPT_STATE;
    setAttempts(INITIAL_PIN_ATTEMPT_STATE);
  }, []);

  const enableBiometrics = useCallback(async (): Promise<boolean> => {
    const current = configRef.current;
    if (!current) return false;
    const confirmed = await runBiometricPrompt(
      "Подтвердите вход по биометрии в Маркетолог.AI",
    );
    if (!confirmed) return false;
    const next: AppLockConfig = {
      ...current,
      biometric: true,
      updatedAt: Date.now(),
    };
    await persistConfig(next);
    return true;
  }, [persistConfig, runBiometricPrompt]);

  const disableBiometrics = useCallback(async () => {
    const current = configRef.current;
    if (!current) return;
    const next: AppLockConfig = {
      ...current,
      biometric: false,
      updatedAt: Date.now(),
    };
    await persistConfig(next);
  }, [persistConfig]);

  const unlockWithPin = useCallback(
    async (pin: string): Promise<PinUnlockResult> => {
      const current = configRef.current;
      if (!current) {
        setLocked(false);
        return { ok: true };
      }
      const now = Date.now();
      if (!canAttemptPin(attemptsRef.current, now)) {
        return {
          ok: false,
          reason: "cooldown",
          retryAfterMs: cooldownRemainingMs(attemptsRef.current, now),
        };
      }
      if (!isValidPin(pin)) return { ok: false, reason: "invalid" };
      const matches = (await hashPin(pin, current.pinSalt)) === current.pinHash;
      if (!matches) {
        const next = registerFailedPinAttempt(attemptsRef.current, Date.now());
        attemptsRef.current = next;
        setAttempts(next);
        if (!canAttemptPin(next, Date.now())) {
          return {
            ok: false,
            reason: "cooldown",
            retryAfterMs: cooldownRemainingMs(next, Date.now()),
          };
        }
        return { ok: false, reason: "invalid" };
      }
      attemptsRef.current = INITIAL_PIN_ATTEMPT_STATE;
      setAttempts(INITIAL_PIN_ATTEMPT_STATE);
      setLocked(false);
      return { ok: true };
    },
    [],
  );

  const unlockWithBiometrics = useCallback(async (): Promise<boolean> => {
    const current = configRef.current;
    if (!current?.biometric) return false;
    const confirmed = await runBiometricPrompt("Вход в Маркетолог.AI");
    if (!confirmed) return false;
    attemptsRef.current = INITIAL_PIN_ATTEMPT_STATE;
    setAttempts(INITIAL_PIN_ATTEMPT_STATE);
    setLocked(false);
    return true;
  }, [runBiometricPrompt]);

  const lockNow = useCallback(() => {
    if (configRef.current) setLocked(true);
  }, []);

  const value = useMemo<LockContextValue>(
    () => ({
      ready,
      enabled: Boolean(config),
      locked,
      biometricEnabled: Boolean(config?.biometric),
      biometryAvailable: biometry.available,
      biometryLabel: biometry.label,
      cooldownUntil: attempts.lockedUntil,
      setPin,
      verifyPin,
      disableProtection,
      enableBiometrics,
      disableBiometrics,
      unlockWithPin,
      unlockWithBiometrics,
      lockNow,
    }),
    [
      attempts.lockedUntil,
      biometry.available,
      biometry.label,
      config,
      disableBiometrics,
      disableProtection,
      enableBiometrics,
      lockNow,
      locked,
      ready,
      setPin,
      unlockWithBiometrics,
      unlockWithPin,
      verifyPin,
    ],
  );

  return <LockContext.Provider value={value}>{children}</LockContext.Provider>;
}

export function useAppLock(): LockContextValue {
  const value = useContext(LockContext);
  if (!value) throw new Error("useAppLock must be used inside LockProvider");
  return value;
}
