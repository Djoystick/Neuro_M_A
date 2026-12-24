import React, { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";

import { useAuth } from "@/auth/AuthProvider";
import { Button } from "@/components/ui/Button";
import { Screen } from "@/components/ui/Screen";
import { Heading, Kicker, Lead, Notice } from "@/components/ui/Surface";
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
  password?: string | null;
  confirm?: string | null;
};

export default function RegisterScreen() {
  const router = useRouter();
  const { register } = useAuth();
  const [loginValue, setLoginValue] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (busy) return;
    const nextErrors: FieldErrors = {
      login: validateLogin(loginValue),
      password: validatePassword(password),
      confirm: validatePasswordConfirmation(password, confirm),
    };
    setErrors(nextErrors);
    setFormError(null);
    if (nextErrors.login || nextErrors.password || nextErrors.confirm) return;

    setBusy(true);
    try {
      await register({
        login: normalizeLogin(loginValue),
        password,
        device_name: defaultDeviceName(),
        platform: devicePlatformValue(),
      });
      router.replace("/onboarding");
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
          title="Создать аккаунт"
          onPress={() => void submit()}
          loading={busy}
          disabled={busy}
          testID="register-submit"
        />
      }
    >
      <View style={styles.wordmark}>
        <Wordmark size="md" />
      </View>

      <View style={styles.header}>
        <Kicker>Регистрация</Kicker>
        <Heading>Новый аккаунт</Heading>
        <Lead>Логин и пароль — без SMS и сторонних сервисов.</Lead>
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
          hint="3–32 символа: латиница, цифры, точка, дефис"
          placeholder="your.login"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="username-new"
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
          hint="Минимум 8 символов"
          placeholder="Придумайте пароль"
          secureTextEntry
          autoCapitalize="none"
          autoComplete="new-password"
          textContentType="newPassword"
          returnKeyType="next"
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
          onPress={() => router.replace("/login")}

          accessibilityRole="link"
          hitSlop={10}
        >
          <Text style={styles.link}>Уже есть аккаунт? Войти</Text>
        </Pressable>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  wordmark: {
    marginBottom: spacing.md,
  },
  header: {
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  form: {
    gap: spacing.md,
  },
  links: {
    marginTop: spacing.lg,
  },
  link: {
    fontFamily: fonts.sans,
    fontSize: 14,
    color: colors.accent,
  },
});
