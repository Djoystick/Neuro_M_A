import React, { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { Redirect, useRouter } from "expo-router";

import { useAuth } from "@/auth/AuthProvider";
import { OnboardingProgress } from "@/components/OnboardingProgress";
import { Button } from "@/components/ui/Button";
import { Screen } from "@/components/ui/Screen";
import { StoreErrorScreen } from "@/components/ui/StoreErrorScreen";
import {
  Heading,
  Kicker,
  Lead,
  Notice,
  Panel,
} from "@/components/ui/Surface";
import { TextField } from "@/components/ui/TextField";
import { Wordmark } from "@/components/ui/Wordmark";
import { useLocalData } from "@/db/LocalDataProvider";
import {
  completeOnboardingStep,
  onboardingProgress,
  type OnboardingStep,
} from "@/features/onboarding";
import { colors, fonts, spacing } from "@/theme";
import {
  validateProfileName,
  validateRole,
} from "@/utils/validation";

const WELCOME_POINTS = [
  {
    index: "01",
    title: "Коротко о себе",
    text: "Имя и сфера — чтобы отчёты были по делу.",
  },
  {
    index: "02",
    title: "Досье на телефоне",
    text: "Данные клиентов и отчёты не уходят на сервер.",
  },
  {
    index: "03",
    title: "Без чужих аккаунтов",
    text: "Только ваш логин и пароль.",
  },
];

export default function OnboardingScreen() {
  const router = useRouter();
  const { status } = useAuth();
  const {
    loading,
    error,
    snapshot,
    profile,
    saveOnboarding,
    saveProfile,
    retry,
  } = useLocalData();
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [errors, setErrors] = useState<{ name?: string | null; role?: string | null }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const prefilled = useRef(false);

  useEffect(() => {
    if (prefilled.current) return;
    if (profile) {
      setName(profile.displayName);
      setRole(profile.role);
      prefilled.current = true;
    }
  }, [profile]);

  if (status === "signedOut") return <Redirect href="/auth/login" />;
  if (loading || (!snapshot && !error && status === "signedIn")) {
    return (
      <View style={styles.loadingWrap}>
        <Wordmark size="md" />
      </View>
    );
  }
  if (error || !snapshot) {
    return (
      <StoreErrorScreen
        message={error ?? "Локальная база недоступна"}
        onRetry={retry}
      />
    );
  }

  const progress = onboardingProgress(snapshot);
  const step = snapshot.currentStep;

  const errorText = (cause: unknown) =>
    cause instanceof Error ? cause.message : "Не удалось сохранить данные";

  const start = async () => {
    if (busy) return;
    setBusy(true);
    setFormError(null);
    try {
      await saveOnboarding(completeOnboardingStep(snapshot, "welcome"));
    } catch (cause) {
      setFormError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };

  const skipAll = async () => {
    if (busy) return;
    setBusy(true);
    setFormError(null);
    try {
      const afterWelcome = completeOnboardingStep(snapshot, "welcome");
      const finished = completeOnboardingStep(afterWelcome, "profile");
      await saveOnboarding(finished);
      router.replace("/");
    } catch (cause) {
      setFormError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };

  const goBack = async (nextStep: OnboardingStep) => {
    if (busy) return;
    setBusy(true);
    setFormError(null);
    try {
      await saveOnboarding({ ...snapshot, currentStep: nextStep });
    } catch (cause) {
      setFormError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };

  const finishProfile = async () => {
    if (busy) return;
    const nextErrors = {
      name: validateProfileName(name),
      role: validateRole(role),
    };
    setErrors(nextErrors);
    setFormError(null);
    if (nextErrors.name || nextErrors.role) return;

    setBusy(true);
    try {
      await saveProfile({ displayName: name.trim(), role: role.trim() });
      const finished = completeOnboardingStep(snapshot, "profile");
      await saveOnboarding(finished);
      router.replace("/");
    } catch (cause) {
      setFormError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };

  const skipProfile = async () => {
    if (busy) return;
    setBusy(true);
    setFormError(null);
    try {
      const finished = completeOnboardingStep(snapshot, "profile");
      await saveOnboarding(finished);
      router.replace("/");
    } catch (cause) {
      setFormError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };

  if (step === "welcome") {
    return (
      <Screen
        footer={
          <View style={styles.footer}>
            <Button
              title="Начать"
              onPress={() => void start()}
              loading={busy}
              disabled={busy}
              testID="onboarding-start"
            />
            <Button
              title="Пропустить"
              variant="ghost"
              onPress={() => void skipAll()}
              disabled={busy}
            />
          </View>
        }
      >
        <OnboardingProgress {...progress} />

        <View style={styles.wordmark}>
          <Wordmark size="md" />
        </View>

        <View style={styles.hero}>
          <Kicker>Добро пожаловать</Kicker>
          <Heading style={styles.heroTitle}>Маркетинг под контролем.</Heading>
          <Lead>
            Начнём с короткого знакомства. Дальше появятся клиенты, досье и
            отчёты — всё на этом устройстве.
          </Lead>
        </View>

        {formError ? <Notice tone="danger">{formError}</Notice> : null}

        <View style={styles.points}>
          {WELCOME_POINTS.map((point) => (
            <Panel key={point.index} style={styles.point}>
              <Text style={styles.pointIndex}>{point.index}</Text>
              <View style={styles.pointText}>
                <Text style={styles.pointTitle}>{point.title}</Text>
                <Text style={styles.pointDesc}>{point.text}</Text>
              </View>
            </Panel>
          ))}
        </View>
      </Screen>
    );
  }

  return (
    <Screen
      footer={
        <View style={styles.footer}>
          <Button
            title="Сохранить и продолжить"
            onPress={() => void finishProfile()}
            loading={busy}
            disabled={busy}
            testID="onboarding-finish"
          />
          <Button
            title="Пропустить"
            variant="ghost"
            onPress={() => void skipProfile()}
            disabled={busy}
          />
        </View>
      }
    >
      <OnboardingProgress {...progress} />

      <Pressable
        onPress={() => void goBack("welcome")}
        style={styles.back}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel="Назад"
      >
        <Feather name="arrow-left" size={16} color={colors.muted} />
        <Text style={styles.backText}>Назад</Text>
      </Pressable>

      <View style={styles.header}>
        <Kicker>Профиль</Kicker>
        <Heading>Как к вам обращаться?</Heading>
        <Lead>
          Имя нужно, чтобы отчёты и подсказки звучали по делу. Сферу можно
          заполнить позже.
        </Lead>
      </View>

      {formError ? <Notice tone="danger">{formError}</Notice> : null}

      <View style={styles.form}>
        <TextField
          label="Имя"
          value={name}
          onChangeText={(value) => {
            setName(value);
            if (errors.name) setErrors((previous) => ({ ...previous, name: null }));
          }}
          error={errors.name}
          placeholder="Как к вам обращаться"
          autoCapitalize="words"
          autoComplete="name"
          textContentType="name"
          returnKeyType="next"
        />
        <TextField
          label="Сфера или роль"
          value={role}
          onChangeText={(value) => {
            setRole(value);
            if (errors.role) setErrors((previous) => ({ ...previous, role: null }));
          }}
          error={errors.role}
          hint="Необязательно · например: услуги, локальный бизнес"
          placeholder="Чем занимаетесь"
          returnKeyType="done"
          onSubmitEditing={() => void finishProfile()}
        />
      </View>

      <Notice tone="info" title="Хранится локально">
        Профиль и досье клиентов остаются в зашифрованной базе на телефоне.
      </Notice>
    </Screen>
  );
}

const styles = StyleSheet.create({
  loadingWrap: {
    flex: 1,
    backgroundColor: colors.bg,
    alignItems: "center",
    justifyContent: "center",
  },
  footer: {
    gap: spacing.sm,
  },
  wordmark: {
    marginTop: spacing.xxl,
    marginBottom: spacing.xl,
  },
  hero: {
    gap: spacing.md,
    marginBottom: spacing.xl,
  },
  heroTitle: {
    fontSize: 34,
    lineHeight: 38,
    letterSpacing: -0.5,
  },
  points: {
    gap: spacing.sm,
  },
  point: {
    flexDirection: "row",
    gap: spacing.md,
    alignItems: "flex-start",
  },
  pointIndex: {
    fontFamily: fonts.mono,
    fontSize: 11,
    letterSpacing: 1,
    color: colors.accent,
    paddingTop: 2,
  },
  pointText: {
    flex: 1,
    gap: 2,
  },
  pointTitle: {
    fontFamily: fonts.sans,
    fontSize: 15,
    fontWeight: "700",
    color: colors.ink,
  },
  pointDesc: {
    fontFamily: fonts.sans,
    fontSize: 13,
    lineHeight: 19,
    color: colors.muted,
  },
  back: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginTop: spacing.xl,
    alignSelf: "flex-start",
  },
  backText: {
    fontFamily: fonts.mono,
    fontSize: 10,
    letterSpacing: 1.2,
    textTransform: "uppercase",
    color: colors.muted,
  },
  header: {
    gap: spacing.sm,
    marginTop: spacing.lg,
    marginBottom: spacing.xl,
  },
  form: {
    gap: spacing.lg,
    marginBottom: spacing.xl,
  },
});
