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
  const [done, setDone] = useState(false);
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);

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
      const response = await register({
        login: normalizeLogin(loginValue),
        password,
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
            title="Я сохранил коды — продолжить"
            onPress={() => router.replace("/onboarding")}
            testID="register-continue"
          />
        }
      >
        <View style={styles.wordmark}>
          <Wordmark size="md" />
        </View>
        <View style={styles.header}>
          <Kicker>Ключи доступа</Kicker>
          <Heading>Сохраните коды восстановления</Heading>
          <Lead>
            Если забыть пароль, доступ вернёт только один из этих кодов. Они
            показываются один раз.
          </Lead>
        </View>

        <Notice tone="warning" title="Не потеряйте">
          Перепишите или сфотографируйте коды. Мы не покажем их повторно.
        </Notice>

        {recoveryCodes.length > 0 ? (
          <Panel>
            <Text style={styles.codesMeta}>
              {recoveryCodes.length} кодов · каждый одноразовый
            </Text>
            <View style={styles.codesGrid}>
              {recoveryCodes.map((code) => (
                <View key={code} style={styles.codeBox}>
                  <Text style={styles.codeText} selectable>
                    {code}
                  </Text>
                </View>
              ))}
            </View>
          </Panel>
        ) : (
          <Notice tone="danger" title="Коды не получены">
            Сервер не вернул коды восстановления. Сохраните доступ к аккаунту
            и обратитесь к администратору.
          </Notice>
        )}
      </Screen>
    );
  }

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
          onPress={() => router.replace("/auth/login")}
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
  codesMeta: {
    fontFamily: fonts.mono,
    fontSize: 10,
    letterSpacing: 1.2,
    textTransform: "uppercase",
    color: colors.muted,
    marginBottom: spacing.md,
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
