import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert,
  AppState,
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";

import { useAuth } from "@/auth/AuthProvider";
import { useAppLock } from "@/auth/LockProvider";
import { Button } from "@/components/ui/Button";
import {
  Heading,
  Kicker,
  Lead,
  Notice,
} from "@/components/ui/Surface";
import { TextField } from "@/components/ui/TextField";
import { Wordmark } from "@/components/ui/Wordmark";
import { isValidPin, normalizePinInput } from "@/features/lock";
import { colors, layout, spacing } from "@/theme";

export function AppLockScreen() {
  const { user, logout } = useAuth();
  const {
    biometricEnabled,
    biometryAvailable,
    biometryLabel,
    cooldownUntil,
    disableProtection,
    unlockWithBiometrics,
    unlockWithPin,
  } = useAppLock();

  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [appActive, setAppActive] = useState(
    AppState.currentState === "active",
  );
  const busyRef = useRef(false);
  const autoPromptRef = useRef(false);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      setAppActive(state === "active");
    });
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => true,
    );
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (cooldownUntil <= Date.now()) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [cooldownUntil]);

  const cooldownSeconds = Math.max(
    0,
    Math.ceil((cooldownUntil - now) / 1000),
  );
  const inCooldown = cooldownSeconds > 0;

  const handleBiometric = useCallback(
    async (silent = false) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      setError(null);
      const unlocked = await unlockWithBiometrics();
      busyRef.current = false;
      setBusy(false);
      if (!unlocked && !silent) {
        setError("Биометрия не подтверждена. Введите PIN.");
      }
    },
    [unlockWithBiometrics],
  );

  useEffect(() => {
    if (
      !appActive ||
      !biometricEnabled ||
      !biometryAvailable ||
      autoPromptRef.current
    ) {
      return;
    }
    autoPromptRef.current = true;
    void handleBiometric(true);
  }, [appActive, biometricEnabled, biometryAvailable, handleBiometric]);

  const submitPin = async () => {
    if (busyRef.current || inCooldown) return;
    if (!pin.trim()) {
      setError("Введите PIN");
      return;
    }
    if (!isValidPin(pin)) {
      setError("PIN состоит из 4–6 цифр");
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setError(null);
    const result = await unlockWithPin(pin);
    busyRef.current = false;
    setBusy(false);
    if (!result.ok) {
      setPin("");
      if (result.reason === "cooldown") {
        setError(
          `Слишком много попыток. Повторите через ${Math.max(
            1,
            Math.ceil((result.retryAfterMs ?? 0) / 1000),
          )} с.`,
        );
      } else {
        setError("Неверный PIN. Попробуйте ещё раз.");
      }
    }
  };

  const forgotPin = () => {
    Alert.alert(
      "Забыли PIN?",
      "Выйдите из аккаунта и войдите снова по логину и паролю. Локальные данные останутся на телефоне — после входа защиту можно настроить заново.",
      [
        { text: "Отмена", style: "cancel" },
        {
          text: "Выйти из аккаунта",
          style: "destructive",
          onPress: () => {
            void (async () => {
              await disableProtection();
              await logout();
            })();
          },
        },
      ],
    );
  };

  return (
    <View style={styles.overlay} accessibilityViewIsModal>
      <SafeAreaView style={styles.safe} edges={["top", "bottom", "left", "right"]}>
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <View style={styles.content}>
            <View style={styles.wordmark}>
              <Wordmark size="md" />
            </View>

            <View style={styles.lockMark}>
              <Feather name="lock" size={22} color={colors.accent} />
            </View>

            <View style={styles.header}>
              <Kicker>Защита входа</Kicker>
              <Heading>Приложение заблокировано</Heading>
              <Lead>
                {user?.login
                  ? `Аккаунт @${user.login}. Введите PIN, чтобы продолжить.`
                  : "Введите PIN, чтобы продолжить."}
              </Lead>
            </View>

            {inCooldown ? (
              <Notice tone="warning" title="Пауза после ошибок">
                Слишком много попыток. Повторите через {cooldownSeconds} с.
              </Notice>
            ) : error ? (
              <Notice tone="danger">{error}</Notice>
            ) : null}

            <View style={styles.form}>
              <TextField
                label="PIN"
                value={pin}
                onChangeText={(value) => {
                  setPin(normalizePinInput(value));
                  if (error) setError(null);
                }}
                placeholder="••••"
                secureTextEntry
                keyboardType="number-pad"
                maxLength={6}
                editable={!inCooldown && !busy}
                returnKeyType="done"
                onSubmitEditing={() => void submitPin()}
                testID="lock-pin-input"
              />
              <Button
                title="Открыть"
                onPress={() => void submitPin()}
                loading={busy && !inCooldown}
                disabled={busy || inCooldown || pin.length === 0}
                testID="lock-unlock-pin"
              />
              {biometricEnabled && biometryAvailable ? (
                <Button
                  title={`Войти ${biometryLabel}`}
                  variant="secondary"
                  onPress={() => void handleBiometric(false)}
                  disabled={busy || inCooldown}
                  testID="lock-unlock-biometric"
                />
              ) : null}
            </View>

            <Text style={styles.hint}>
              PIN и биометрия проверяются только на этом устройстве. Сервер не
              получает PIN и не может его восстановить.
            </Text>

            <Button
              title="Забыли PIN?"
              variant="ghost"
              small
              onPress={forgotPin}
              testID="lock-forgot-pin"
            />
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.bg,
    zIndex: 100,
    elevation: 24,
  },
  safe: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  flex: {
    flex: 1,
  },
  content: {
    flex: 1,
    width: "100%",
    maxWidth: layout.maxContentWidth,
    alignSelf: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.xl,
    gap: spacing.md,
  },
  wordmark: {
    marginBottom: spacing.sm,
  },
  lockMark: {
    width: 48,
    height: 48,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.panel,
  },
  header: {
    gap: spacing.xs,
  },
  form: {
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  hint: {
    color: colors.muted,
    fontSize: 12,
    lineHeight: 17,
  },
});
