import React, { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Redirect, useRouter } from "expo-router";

import { useAuth } from "@/auth/AuthProvider";
import { Button } from "@/components/ui/Button";
import { Screen } from "@/components/ui/Screen";
import { Heading, Kicker, Lead, Notice } from "@/components/ui/Surface";
import { TextField } from "@/components/ui/TextField";
import { Wordmark } from "@/components/ui/Wordmark";
import { errorMessage } from "@/lib/api";
import { defaultDeviceName, devicePlatformValue } from "@/lib/format";
import { colors, fonts, spacing } from "@/theme";
import { normalizeLogin, validateLogin } from "@/utils/validation";

export default function LoginScreen() {
  const router = useRouter();
  const { status, login } = useAuth();
  const [loginValue, setLoginValue] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<{ login?: string | null; password?: string | null }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (status === "signedIn") return <Redirect href="/" />;

  const submit = async () => {
    if (busy) return;
    const loginError = validateLogin(loginValue);
    const passwordError = password ? null : "Введите пароль";
    setErrors({ login: loginError, password: passwordError });
    setFormError(null);
    if (loginError || passwordError) return;

    setBusy(true);
    try {
      await login({
        login: normalizeLogin(loginValue),
        password,
        device_name: defaultDeviceName(),
        platform: devicePlatformValue(),
      });
    } catch (error) {
      setFormError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      footer={
        <Button
          title="Войти"
          onPress={() => void submit()}
          loading={busy}
          disabled={busy}
          testID="login-submit"
        />
      }
    >
      <View style={styles.wordmark}>
        <Wordmark size="md" />
      </View>

      <View style={styles.header}>
        <Kicker>Вход</Kicker>
        <Heading>Вернуться к работе</Heading>
        <Lead>
          Аккаунт живёт на сервере. Данные клиентов остаются на этом телефоне.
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
          returnKeyType="next"
          mono
        />
        <TextField
          label="Пароль"
          value={password}
          onChangeText={(value) => {
            setPassword(value);
            if (errors.password) setErrors((previous) => ({ ...previous, password: null }));
          }}
          error={errors.password}
          placeholder="Ваш пароль"
          secureTextEntry
          autoCapitalize="none"
          autoComplete="current-password"
          textContentType="password"
          returnKeyType="done"
          onSubmitEditing={() => void submit()}
          mono
        />
      </View>

      <View style={styles.links}>
        <Pressable
          onPress={() => router.push("/auth/register")}
          accessibilityRole="link"
          hitSlop={10}
        >
          <Text style={styles.link}>Нет аккаунта? Создать</Text>
        </Pressable>
        <Pressable
          onPress={() => router.push("/auth/recover")}
          accessibilityRole="link"
          hitSlop={10}
        >
          <Text style={styles.linkMuted}>Забыли пароль?</Text>
        </Pressable>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  wordmark: {
    marginBottom: spacing.xxxl,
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
    gap: spacing.md,
  },
  link: {
    fontFamily: fonts.sans,
    fontSize: 14,
    color: colors.accent,
  },
  linkMuted: {
    fontFamily: fonts.sans,
    fontSize: 14,
    color: colors.muted,
  },
});
