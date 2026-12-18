import React, { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";

import { useAuth } from "@/auth/AuthProvider";
import { Button } from "@/components/ui/Button";
import { Screen } from "@/components/ui/Screen";
import { Heading, Kicker, Lead, Notice, Panel } from "@/components/ui/Surface";
import { TextField } from "@/components/ui/TextField";
import { Wordmark } from "@/components/ui/Wordmark";
import { errorMessage } from "@/lib/api";
import { defaultDeviceName, devicePlatformValue } from "@/lib/format";
import { colors, fonts, spacing } from "@/theme";
import {
  normalizeLogin,
  validateLogin,
  validatePassword,
  validatePasswordConfirmation,
} from "@/utils/validation";

type FieldErrors = {
  login?: string | null;
  code?: string | null;
  password?: string | null;
  confirm?: string | null;
};

export default function RecoverScreen() {
  const router = useRouter();
  const { recover } = useAuth();
  const [loginValue, setLoginValue] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);

  const submit = async () => {
    if (busy) return;
    const nextErrors: FieldErrors = {
      login: validateLogin(loginValue),
      code: code.trim() ? null : "Введите код восстановления",
      password: validatePassword(password),
      confirm: validatePasswordConfirmation(password, confirm),
    };
    setErrors(nextErrors);
    setFormError(null);
    if (nextErrors.login || nextErrors.code || nextErrors.password || nextErrors.confirm) {
      return;
    }

    setBusy(true);
    try {
      const response = await recover({
        login: normalizeLogin(loginValue),
        recovery_code: code.trim(),
        new_password: password,
        device_name: defaultDeviceName(),
        platform: devicePlatformValue(),
      });
      setRecoveryCodes(response.recovery_codes ?? []);
      setDone(true);
    } catch (error) {
      setFormError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <Screen
        footer={
          <Button
            title="Продолжить"
            onPress={() => router.replace("/")}
            testID="recover-continue"
          />
        }
      >
        <View style={styles.wordmark}>
          <Wordmark size="md" />
        </View>
        <View style={styles.header}>
          <Kicker>Восстановление</Kicker>
          <Heading>Доступ восстановлен</Heading>
          <Lead>Пароль изменён, устройство подключено к аккаунту.</Lead>
        </View>

        {recoveryCodes.length > 0 ? (
          <>
            <Notice tone="warning" title="Новые коды">
              Старые коды больше не действуют. Сохраните новые — они
              показываются один раз.
            </Notice>
            <Panel>
              <View style={styles.codesGrid}>
                {recoveryCodes.map((item) => (
                  <View key={item} style={styles.codeBox}>
                    <Text style={styles.codeText} selectable>
                      {item}
                    </Text>
                  </View>
                ))}
              </View>
            </Panel>
          </>
        ) : (
          <Notice tone="success">Пароль изменён. Вход выполнен.</Notice>
        )}
      </Screen>
    );
  }

  return (
    <Screen
      footer={
        <Button
          title="Восстановить доступ"
          onPress={() => void submit()}
          loading={busy}
          disabled={busy}
          testID="recover-submit"
        />
      }
    >
      <View style={styles.wordmark}>
        <Wordmark size="md" />
      </View>

      <View style={styles.header}>
        <Kicker>Восстановление доступа</Kicker>
        <Heading>Забыли пароль?</Heading>
        <Lead>
          Введите логин, один из кодов восстановления и новый пароль. Старые
          коды после этого перестанут работать.
        </Lead>
      </View>

      {formError ? <Notice tone="danger">{formError}</Notice> : null}

      <View style={styles.form}>
        <TextField
          label="Логин"
          value={loginValue}
          onChangeText={(value) => {
            setLoginValue(value);
            if (errors.login) setErrors((previous) => ({ ...previous, login: null }));
          }}
          error={errors.login}
          placeholder="your.login"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="username"
          textContentType="username"
          mono
        />
        <TextField
          label="Код восстановления"
          value={code}
          onChangeText={(value) => {
            setCode(value);
            if (errors.code) setErrors((previous) => ({ ...previous, code: null }));
          }}
          error={errors.code}
          placeholder="XXXX-XXXX"
          autoCapitalize="characters"
          autoCorrect={false}
          mono
        />
        <TextField
          label="Новый пароль"
          value={password}
          onChangeText={(value) => {
            setPassword(value);
            if (errors.password) setErrors((previous) => ({ ...previous, password: null }));
          }}
          error={errors.password}
          hint="Минимум 8 символов"
          placeholder="Придумайте пароль"
          secureTextEntry
          autoCapitalize="none"
          autoComplete="new-password"
          textContentType="newPassword"
          mono
        />
        <TextField
          label="Повторите пароль"
          value={confirm}
          onChangeText={(value) => {
            setConfirm(value);
            if (errors.confirm) setErrors((previous) => ({ ...previous, confirm: null }));
          }}
          error={errors.confirm}
          placeholder="Ещё раз"
          secureTextEntry
          autoCapitalize="none"
          autoComplete="new-password"
          textContentType="newPassword"
          returnKeyType="done"
          onSubmitEditing={() => void submit()}
          mono
        />
      </View>

      <View style={styles.links}>
        <Pressable
          onPress={() => router.replace("/auth/login")}
          accessibilityRole="link"
          hitSlop={10}
        >
          <Text style={styles.link}>Вернуться ко входу</Text>
        </Pressable>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  wordmark: {
    marginBottom: spacing.xl,
  },
  header: {
    gap: spacing.sm,
    marginBottom: spacing.xl,
  },
  form: {
    gap: spacing.lg,
  },
  links: {
    marginTop: spacing.xl,
  },
  link: {
    fontFamily: fonts.sans,
    fontSize: 14,
    color: colors.accent,
  },
  codesGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  codeBox: {
    width: "47%",
    flexGrow: 1,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.bg,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    alignItems: "center",
  },
  codeText: {
    fontFamily: fonts.mono,
    fontSize: 14,
    color: colors.ink,
    letterSpacing: 0.5,
  },
});
