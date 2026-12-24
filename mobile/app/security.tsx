import React, { useState } from "react";
import { ActivityIndicator, Alert, StyleSheet, Text, View } from "react-native";
import { Redirect, useRouter } from "expo-router";

import { useAuth } from "@/auth/AuthProvider";
import { useAppLock } from "@/auth/LockProvider";
import { BackButton } from "@/components/ui/BackButton";
import { Button } from "@/components/ui/Button";
import { LoadingScreen } from "@/components/ui/LoadingScreen";
import { Screen } from "@/components/ui/Screen";
import {
  Badge,
  Heading,
  Kicker,
  Lead,
  Notice,
  Panel,
} from "@/components/ui/Surface";
import { TextField } from "@/components/ui/TextField";
import {
  normalizePinInput,
  pinValidationMessage,
} from "@/features/lock";
import { colors, fonts, spacing } from "@/theme";
import { TourTarget } from "@/tour/TourTarget";

function validatePinPair(pin: string, confirm: string): string | null {
  const pinError = pinValidationMessage(pin);
  if (pinError) return pinError;
  if (pin !== confirm) return "PIN не совпадает";
  return null;
}

export default function SecurityScreen() {
  const router = useRouter();
  const { status } = useAuth();
  const {
    ready,
    enabled,
    biometricEnabled,
    biometryAvailable,
    biometryLabel,
    setPin,
    verifyPin,
    disableProtection,
    enableBiometrics,
    disableBiometrics,
    lockNow,
  } = useAppLock();

  const [setupPin, setSetupPin] = useState("");
  const [setupPinConfirm, setSetupPinConfirm] = useState("");
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [newPinConfirm, setNewPinConfirm] = useState("");
  const [changing, setChanging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (status === "loading") return <LoadingScreen label="Проверяем вход" />;
  if (status === "signedOut") return <Redirect href="/login" />;

  const submitSetup = async () => {
    if (busy) return;
    const validation = validatePinPair(setupPin, setupPinConfirm);
    if (validation) {
      setError(validation);
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await setPin(setupPin);
      setSetupPin("");
      setSetupPinConfirm("");
      setNotice(
        biometryAvailable
          ? "PIN настроен. Теперь можно включить вход по биометрии."
          : "PIN настроен. Приложение будет спрашивать его при входе.",
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Не удалось сохранить PIN");
    } finally {
      setBusy(false);
    }
  };

  const submitChangePin = async () => {
    if (busy) return;
    const validation = validatePinPair(newPin, newPinConfirm);
    if (validation) {
      setError(validation);
      return;
    }
    if (!currentPin) {
      setError("Введите текущий PIN");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const currentOk = await verifyPin(currentPin);
      if (!currentOk) {
        setError("Неверный текущий PIN");
        return;
      }
      await setPin(newPin);
      setCurrentPin("");
      setNewPin("");
      setNewPinConfirm("");
      setChanging(false);
      setNotice("PIN изменён");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Не удалось изменить PIN");
    } finally {
      setBusy(false);
    }
  };

  const enableBiometricEntry = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const ok = await enableBiometrics();
      if (ok) {
        setNotice(`Вход ${biometryLabel} включён`);
      } else {
        setError(
          "Биометрия не подтверждена. Проверьте, что она настроена в системе, и попробуйте снова.",
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const disableBiometricEntry = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await disableBiometrics();
      setNotice("Вход по биометрии отключён. Остаётся PIN.");
    } finally {
      setBusy(false);
    }
  };

  const confirmDisableProtection = () => {
    Alert.alert(
      "Выключить защиту входа?",
      "Приложение будет открываться без PIN и биометрии. Локальные данные останутся на телефоне.",
      [
        { text: "Отмена", style: "cancel" },
        {
          text: "Выключить",
          style: "destructive",
          onPress: () => {
            void (async () => {
              if (busy) return;
              setBusy(true);
              setError(null);
              setNotice(null);
              try {
                await disableProtection();
                setChanging(false);
                setCurrentPin("");
                setNewPin("");
                setNewPinConfirm("");
                setSetupPin("");
                setSetupPinConfirm("");
                setNotice("Защита входа выключена");
              } finally {
                setBusy(false);
              }
            })();
          },
        },
      ],
    );
  };

  return (
    <Screen>
      <BackButton
        label="Назад"
        onPress={() => {
          if (router.canGoBack()) router.back();
          else router.replace("/settings");
        }}
      />

      <TourTarget id="security-panel">
        <View style={styles.header}>
          <Kicker>Безопасность</Kicker>
          <Heading>Защита входа</Heading>
          <Lead>
            PIN и биометрия защищают приложение при запуске и возврате из фона.
            Проверка проходит только на этом телефоне.
          </Lead>
        </View>
      </TourTarget>

      {notice ? <Notice tone="success">{notice}</Notice> : null}
      {error ? <Notice tone="danger">{error}</Notice> : null}

      {!ready ? (
        <Panel style={styles.loadingPanel}>
          <ActivityIndicator color={colors.accent} size="small" />
          <Text style={styles.hint}>Проверяем настройки защиты…</Text>
        </Panel>
      ) : !enabled ? (
        <>
          <Panel style={styles.panel}>
            <View style={styles.rowBetween}>
              <Text style={styles.body}>PIN на входе</Text>
              <Badge label="Выключена" tone="muted" />
            </View>
            <Text style={styles.hint}>
              Придумайте PIN из 4–6 цифр. Он хранится на телефоне только в виде
              хеша и понадобится при каждом запуске приложения.
            </Text>
            <TextField
              label="Новый PIN"
              value={setupPin}
              onChangeText={(value) => {
                setSetupPin(normalizePinInput(value));
                if (error) setError(null);
              }}
              placeholder="4–6 цифр"
              secureTextEntry
              keyboardType="number-pad"
              maxLength={6}
              editable={!busy}
              testID="security-setup-pin"
            />
            <TextField
              label="Повторите PIN"
              value={setupPinConfirm}
              onChangeText={(value) => {
                setSetupPinConfirm(normalizePinInput(value));
                if (error) setError(null);
              }}
              placeholder="Ещё раз"
              secureTextEntry
              keyboardType="number-pad"
              maxLength={6}
              editable={!busy}
              onSubmitEditing={() => void submitSetup()}
              testID="security-setup-pin-confirm"
            />
            <Button
              title="Включить защиту"
              onPress={() => void submitSetup()}
              loading={busy}
              disabled={busy}
              testID="security-enable-pin"
            />
          </Panel>
          <Panel style={styles.panel}>
            <Text style={styles.body}>Биометрия</Text>
            <Text style={styles.hint}>
              {biometryAvailable
                ? `После настройки PIN можно добавить вход ${biometryLabel} — как быстрый способ вместо ввода PIN.`
                : "На этом устройстве биометрия не настроена или недоступна. Достаточно PIN."}
            </Text>
          </Panel>
        </>
      ) : (
        <>
          <Panel style={styles.panel}>
            <View style={styles.rowBetween}>
              <Text style={styles.body}>Защита входа</Text>
              <Badge label="Включена" tone="success" />
            </View>
            <Text style={styles.hint}>
              PIN включён. Приложение спросит его при запуске и после возврата
              из фона.
            </Text>
            <Button
              title="Заблокировать сейчас"
              variant="secondary"
              small
              onPress={lockNow}
              disabled={busy}
              testID="security-lock-now"
            />
          </Panel>

          <Panel style={styles.panel}>
            <View style={styles.rowBetween}>
              <Text style={styles.body}>Вход по биометрии</Text>
              <Badge
                label={biometricEnabled ? "Включён" : "Выключен"}
                tone={biometricEnabled ? "success" : "muted"}
              />
            </View>
            <Text style={styles.hint}>
              {biometryAvailable
                ? `Системный запрос ${biometryLabel}. Если биометрия не сработает, всегда остаётся PIN.`
                : "Биометрия не настроена в системе или недоступна на этом устройстве. Используйте PIN."}
            </Text>
            {biometryAvailable ? (
              biometricEnabled ? (
                <Button
                  title="Отключить биометрию"
                  variant="secondary"
                  small
                  onPress={() => void disableBiometricEntry()}
                  loading={busy}
                  disabled={busy}
                  testID="security-disable-biometric"
                />
              ) : (
                <Button
                  title={`Включить вход ${biometryLabel}`}
                  variant="secondary"
                  small
                  onPress={() => void enableBiometricEntry()}
                  loading={busy}
                  disabled={busy}
                  testID="security-enable-biometric"
                />
              )
            ) : biometricEnabled ? (
              <Button
                title="Отключить биометрию"
                variant="secondary"
                small
                onPress={() => void disableBiometricEntry()}
                loading={busy}
                disabled={busy}
                testID="security-disable-biometric"
              />
            ) : null}
          </Panel>

          <Panel style={styles.panel}>
            <Text style={styles.body}>Изменить PIN</Text>
            {!changing ? (
              <>
                <Text style={styles.hint}>
                  Для смены PIN потребуется текущий PIN.
                </Text>
                <Button
                  title="Изменить PIN"
                  variant="secondary"
                  small
                  onPress={() => {
                    setChanging(true);
                    setError(null);
                    setNotice(null);
                  }}
                  disabled={busy}
                  testID="security-change-pin"
                />
              </>
            ) : (
              <View style={styles.form}>
                <TextField
                  label="Текущий PIN"
                  value={currentPin}
                  onChangeText={(value) => {
                    setCurrentPin(normalizePinInput(value));
                    if (error) setError(null);
                  }}
                  secureTextEntry
                  keyboardType="number-pad"
                  maxLength={6}
                  editable={!busy}
                  testID="security-current-pin"
                />
                <TextField
                  label="Новый PIN"
                  value={newPin}
                  onChangeText={(value) => {
                    setNewPin(normalizePinInput(value));
                    if (error) setError(null);
                  }}
                  secureTextEntry
                  keyboardType="number-pad"
                  maxLength={6}
                  editable={!busy}
                  testID="security-new-pin"
                />
                <TextField
                  label="Повторите новый PIN"
                  value={newPinConfirm}
                  onChangeText={(value) => {
                    setNewPinConfirm(normalizePinInput(value));
                    if (error) setError(null);
                  }}
                  secureTextEntry
                  keyboardType="number-pad"
                  maxLength={6}
                  editable={!busy}
                  onSubmitEditing={() => void submitChangePin()}
                  testID="security-new-pin-confirm"
                />
                <Button
                  title="Сохранить новый PIN"
                  onPress={() => void submitChangePin()}
                  loading={busy}
                  disabled={busy}
                  testID="security-save-pin"
                />
                <Button
                  title="Отмена"
                  variant="ghost"
                  small
                  onPress={() => {
                    setChanging(false);
                    setCurrentPin("");
                    setNewPin("");
                    setNewPinConfirm("");
                    setError(null);
                  }}
                  disabled={busy}
                />
              </View>
            )}
          </Panel>

          <Panel style={styles.panel}>
            <Text style={styles.body}>Отключение защиты</Text>
            <Text style={styles.hint}>
              Если выключить защиту, приложение будет открываться без PIN и
              биометрии. Локальные данные останутся на телефоне.
            </Text>
            <Button
              title="Выключить защиту"
              variant="danger"
              small
              onPress={confirmDisableProtection}
              disabled={busy}
              testID="security-disable"
            />
          </Panel>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  panel: {
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  loadingPanel: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  rowBetween: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  body: {
    fontFamily: fonts.sans,
    fontSize: 14,
    fontWeight: "600",
    color: colors.ink,
  },
  hint: {
    fontFamily: fonts.sans,
    fontSize: 12,
    lineHeight: 17,
    color: colors.muted,
  },
  form: {
    gap: spacing.sm,
  },
});
