import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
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
import { documentErrorMessage } from "@/features/documents";
import {
  completeOnboardingStep,
  onboardingProgress,
  type OnboardingStep,
} from "@/features/onboarding";
import {
  clearPendingRecoveryCodes,
  getPendingRecoveryCodes,
} from "@/lib/pending-recovery-codes";
import { colors, fonts, spacing } from "@/theme";
import { useTour } from "@/tour/TourProvider";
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
  const { status, user } = useAuth();
  const { startTour, skipTour } = useTour();
  const {
    loading,
    error,
    snapshot,
    profile,
    clients,
    saveOnboarding,
    saveProfile,
    createDemoClient,
    importDocument,
    retry,
  } = useLocalData();
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [errors, setErrors] = useState<{ name?: string | null; role?: string | null }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingCodes, setPendingCodes] = useState<string[] | null>(null);
  const [pendingLoaded, setPendingLoaded] = useState(false);
  const prefilled = useRef(false);
  const userId = user?.id;

  useEffect(() => {
    if (prefilled.current) return;
    if (profile) {
      setName(profile.displayName);
      setRole(profile.role);
      prefilled.current = true;
    }
  }, [profile]);

  useEffect(() => {
    let cancelled = false;
    if (!userId) {
      setPendingCodes(null);
      setPendingLoaded(true);
      return;
    }
    setPendingLoaded(false);
    void getPendingRecoveryCodes(userId)
      .then((codes) => {
        if (cancelled) return;
        setPendingCodes(codes);
        setPendingLoaded(true);
      })
      .catch(() => {
        if (cancelled) return;
        setPendingCodes(null);
        setPendingLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  if (status === "signedOut") return <Redirect href="/login" />;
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
      const afterProfile = completeOnboardingStep(afterWelcome, "profile");
      const afterClient = completeOnboardingStep(afterProfile, "first_client");
      const afterRun = completeOnboardingStep(afterClient, "first_run");
      const afterResult = completeOnboardingStep(afterRun, "first_result");
      await saveOnboarding(afterResult);
      router.replace("/onboarding");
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
      const next = completeOnboardingStep(snapshot, "profile");
      await saveOnboarding(next);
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
      const next = completeOnboardingStep(snapshot, "profile");
      await saveOnboarding(next);
    } catch (cause) {
      setFormError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };

  const openDemo = async () => {
    if (busy) return;
    setBusy(true);
    setFormError(null);
    try {
      await createDemoClient();
      const finished = completeOnboardingStep(snapshot, "first_client");
      await saveOnboarding(finished);
      router.replace("/onboarding");
    } catch (cause) {
      setFormError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };

  const skipFirstClient = async () => {
    if (busy) return;
    setBusy(true);
    setFormError(null);
    try {
      const finished = completeOnboardingStep(snapshot, "first_client");
      await saveOnboarding(finished);
      router.replace("/onboarding");
    } catch (cause) {
      setFormError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };

  const recommendedClient = [...clients].sort(
    (a, b) => b.updatedAt - a.updatedAt,
  )[0];

  const skipRest = async (fromStep: "first_run" | "first_result") => {
    if (busy) return;
    setBusy(true);
    setFormError(null);
    try {
      let next = snapshot;
      if (fromStep === "first_run") {
        next = completeOnboardingStep(next, "first_run");
      }
      next = completeOnboardingStep(next, "first_result");
      await saveOnboarding(next);
      router.replace("/onboarding");
    } catch (cause) {
      setFormError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };

  const openCodes = async () => {
    if (busy) return;
    setBusy(true);
    setFormError(null);
    try {
      await saveOnboarding(completeOnboardingStep(snapshot, "first_result"));
      router.replace("/onboarding");
    } catch (cause) {
      setFormError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };

  const finishOnboarding = async (startLearning: boolean) => {
    if (busy) return;
    setBusy(true);
    setFormError(null);
    try {
      await saveOnboarding(completeOnboardingStep(snapshot, "codes"));
      await clearPendingRecoveryCodes();
      if (startLearning) {
        await startTour({ fromStart: true });
      } else {
        await skipTour();
      }
      router.replace("/");
    } catch (cause) {
      setFormError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };

  const launchFirstRun = async () => {
    if (busy) return;
    setBusy(true);
    setFormError(null);
    try {
      await saveOnboarding(completeOnboardingStep(snapshot, "first_run"));
      router.push({
        pathname: "/run/new",
        params: {
          kind: "smm",
          ...(recommendedClient ? { clientId: recommendedClient.id } : {}),
        },
      });
    } catch (cause) {
      setFormError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };

  const importFirstDocument = async () => {
    if (busy) return;
    setBusy(true);
    setFormError(null);
    try {
      const imported = await importDocument(null, null);
      if (!imported) return;
      const finished = completeOnboardingStep(snapshot, "first_client");
      await saveOnboarding(finished);
      router.replace({
        pathname: "/import/[id]",
        params: { id: imported.id, from: "onboarding" },
      });
    } catch (cause) {
      setFormError(documentErrorMessage(cause));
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

  if (step === "profile") {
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

      <Panel style={styles.securityPanel}>
        <View style={styles.securityText}>
          <Text style={styles.pointTitle}>Защита входа</Text>
          <Text style={styles.pointDesc}>
            PIN и биометрия при запуске приложения и возврате из фона. Можно
            настроить сейчас или позже в «Настройках».
          </Text>
        </View>
        <Button
          title="Настроить защиту"
          variant="secondary"
          small
          onPress={() => router.push("/security")}
          testID="onboarding-security"
        />
      </Panel>
    </Screen>
    );
  }

  if (step === "first_run") {
    return (
      <Screen
        footer={
          <View style={styles.footer}>
            <Button
              title="Запустить SMM-контент"
              onPress={() => void launchFirstRun()}
              loading={busy}
              disabled={busy}
              testID="onboarding-run"
            />
            <Button
              title="Выбрать другого сотрудника"
              variant="secondary"
              onPress={() =>
                router.push({
                  pathname: "/studio",
                  params: recommendedClient
                    ? { clientId: recommendedClient.id }
                    : {},
                })
              }
              disabled={busy}
              testID="onboarding-studio"
            />
            <Button
              title="Пропустить"
              variant="ghost"
              onPress={() => void skipRest("first_run")}
              disabled={busy}
            />
          </View>
        }
      >
        <OnboardingProgress {...progress} />

        <Pressable
          onPress={() => void goBack("first_client")}
          style={styles.back}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Назад"
        >
          <Feather name="arrow-left" size={16} color={colors.muted} />
          <Text style={styles.backText}>Назад</Text>
        </Pressable>

        <View style={styles.header}>
          <Kicker>Первый сотрудник</Kicker>
          <Heading>Попробуем в деле?</Heading>
          <Lead>
            {recommendedClient
              ? `Соберём первый контент-план для «${recommendedClient.name}» с учётом досье.`
              : "Запустим SMM-контент без клиента — досье можно добавить позже."}
          </Lead>
        </View>

        {formError ? <Notice tone="danger">{formError}</Notice> : null}

        <Panel style={styles.point}>
          <Text style={styles.pointIndex}>01</Text>
          <View style={styles.pointText}>
            <Text style={styles.pointTitle}>SMM-контент</Text>
            <Text style={styles.pointDesc}>
              Подготовит темы, готовые посты и календарь публикаций на 2 недели.
              Результат появится на телефоне, HTML-отчёт сохранится локально.
            </Text>
          </View>
        </Panel>

        <Notice tone="info" title="Что произойдёт">
          Задание выполнится на сервере за 1–3 минуты. Прогресс по шагам будет
          виден в приложении; если свернуть его, придёт уведомление.
        </Notice>
      </Screen>
    );
  }

  if (step === "first_result") {
    return (
      <Screen
        footer={
          <View style={styles.footer}>
            <Button
              title="Дальше: коды восстановления"
              onPress={() => void openCodes()}
              loading={busy}
              disabled={busy}
              testID="onboarding-codes-next"
            />
            <Button
              title="Пропустить"
              variant="ghost"
              onPress={() => void skipRest("first_result")}
              loading={busy}
              disabled={busy}
            />
          </View>
        }
      >
        <OnboardingProgress {...progress} />

        <Pressable
          onPress={() => void goBack("first_run")}
          style={styles.back}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Назад"
        >
          <Feather name="arrow-left" size={16} color={colors.muted} />
          <Text style={styles.backText}>Назад</Text>
        </Pressable>

        <View style={styles.header}>
          <Kicker>Результат</Kicker>
          <Heading>Посмотрите, что получилось</Heading>
          <Lead>
            Готовый результат, шаги выполнения и HTML-отчёт сохраняются в
            разделе «Прогоны». Оттуда же можно повторить запуск или изменить
            задачу.
          </Lead>
        </View>

        {formError ? <Notice tone="danger">{formError}</Notice> : null}

        <Notice tone="info" title="Всё остаётся на телефоне">
          Отчёт и история заданий не уходят в мессенджеры и хранятся в локальной
          базе. Если системные уведомления подключены, Android сообщит о
          готовности задания.
        </Notice>
      </Screen>
    );
  }

  if (step === "codes") {
    return (
      <Screen
        footer={
          <View style={styles.footer}>
            <Button
              title="С чего начать"
              onPress={() => void finishOnboarding(true)}
              loading={busy}
              disabled={busy}
              testID="onboarding-quick-start"
            />
            <Button
              title="Начать без обучения"
              variant="ghost"
              onPress={() => void finishOnboarding(false)}
              disabled={busy}
              testID="onboarding-quick-skip"
            />
          </View>
        }
      >
        <OnboardingProgress {...progress} />

        <Pressable
          onPress={() => void goBack("first_result")}
          style={styles.back}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Назад"
        >
          <Feather name="arrow-left" size={16} color={colors.muted} />
          <Text style={styles.backText}>Назад</Text>
        </Pressable>

        <View style={styles.header}>
          <Kicker>Ключи доступа</Kicker>
          <Heading>Сохраните коды восстановления</Heading>
          <Lead>
            Если забыть пароль, доступ вернёт только один из этих кодов. Они
            показываются один раз.
          </Lead>
        </View>

        {formError ? <Notice tone="danger">{formError}</Notice> : null}

        {!pendingLoaded ? (
          <Panel style={styles.codesLoading}>
            <ActivityIndicator color={colors.accent} size="small" />
            <Text style={styles.pointDesc}>Загружаем коды…</Text>
          </Panel>
        ) : pendingCodes && pendingCodes.length > 0 ? (
          <>
            <Notice tone="warning" title="Не потеряйте">
              Перепишите или сфотографируйте коды. Повторно мы их не покажем.
            </Notice>
            <Panel>
              <Text style={styles.codesMeta}>
                {pendingCodes.length} кодов · каждый одноразовый
              </Text>
              <View style={styles.codesGrid}>
                {pendingCodes.map((code) => (
                  <View key={code} style={styles.codeBox}>
                    <Text style={styles.codeText} selectable>
                      {code}
                    </Text>
                  </View>
                ))}
              </View>
            </Panel>
          </>
        ) : (
          <>
            <Notice tone="info" title="Коды восстановления">
              Если коды уже сохранены, проверьте остаток или выпустите новые в
              разделе «Коды восстановления». Если при регистрации сервер не
              вернул коды, выпустите их заново.
            </Notice>
            <Button
              title="Открыть коды восстановления"
              variant="secondary"
              onPress={() => router.push("/recovery-codes")}
              testID="onboarding-open-recovery"
            />
          </>
        )}

        <Notice tone="info" title="Дальше — 6 шагов">
          Короткое обучение подсветит основные разделы: главную, клиентов,
          студию, запуск, прогоны и файлы. Его можно пропустить и запустить
          позже в «Настройках».
        </Notice>
      </Screen>
    );
  }

  return (
    <Screen
      footer={
        <View style={styles.footer}>
          <Button
            title="Создать клиента"
            onPress={() =>
              router.push({
                pathname: "/client/new",
                params: { onboarding: "1" },
              })
            }
            disabled={busy}
            testID="onboarding-create"
          />
          <Button
            title="Посмотреть на демо-клиенте"
            variant="secondary"
            onPress={() => void openDemo()}
            loading={busy}
            disabled={busy}
            testID="onboarding-demo"
          />
          <Button
            title="Импортировать документ"
            variant="secondary"
            onPress={() => void importFirstDocument()}
            disabled={busy}
            testID="onboarding-import"
          />
          <Button
            title="Пропустить"
            variant="ghost"
            onPress={() => void skipFirstClient()}
            disabled={busy}
          />
        </View>
      }
    >
      <OnboardingProgress {...progress} />

      <Pressable
        onPress={() => void goBack("profile")}
        style={styles.back}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel="Назад"
      >
        <Feather name="arrow-left" size={16} color={colors.muted} />
        <Text style={styles.backText}>Назад</Text>
      </Pressable>

      <View style={styles.header}>
        <Kicker>Первый клиент</Kicker>
        <Heading>С чего начнём?</Heading>
        <Lead>
          Создайте клиента: вставьте сайт или «Название, Город» — Тимлид сам
          заполнит досье и предложит конкурентов. Демо-клиент покажет, как
          устроено дерево. Импорт документа — необязательный источник.
        </Lead>
      </View>

      {formError ? <Notice tone="danger">{formError}</Notice> : null}

      <Notice tone="info" title="Документ необязателен">
        HTML, Word и Excel до 20 МБ разбираются локально — это альтернативный
        источник истины. Досье можно собрать и без файлов: по сайту, вопросами
        или вручную.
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
    marginTop: spacing.md,
    marginBottom: spacing.md,
  },
  hero: {
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  heroTitle: {
    fontSize: 28,
    lineHeight: 32,
    letterSpacing: -0.4,
  },
  points: {
    gap: spacing.sm,
  },
  point: {
    flexDirection: "row",
    gap: spacing.sm,
    alignItems: "flex-start",
  },
  pointIndex: {
    fontFamily: fonts.mono,
    fontSize: 10,
    letterSpacing: 1,
    color: colors.accent,
    paddingTop: 1,
  },
  pointText: {
    flex: 1,
    gap: 1,
  },
  pointTitle: {
    fontFamily: fonts.sans,
    fontSize: 14,
    fontWeight: "700",
    color: colors.ink,
  },
  pointDesc: {
    fontFamily: fonts.sans,
    fontSize: 12,
    lineHeight: 17,
    color: colors.muted,
  },
  back: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginTop: spacing.md,
    alignSelf: "flex-start",
  },
  backText: {
    fontFamily: fonts.mono,
    fontSize: 9,
    letterSpacing: 1.1,
    textTransform: "uppercase",
    color: colors.muted,
  },
  header: {
    gap: spacing.xs,
    marginTop: spacing.sm,
    marginBottom: spacing.md,
  },
  form: {
    gap: spacing.md,
    marginBottom: spacing.md,
  },
  securityPanel: {
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  securityText: {
    gap: 2,
  },
  codesLoading: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginBottom: spacing.sm,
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
