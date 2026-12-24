import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  AppState,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import Constants from "expo-constants";
import { Feather } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";

import { useAuth } from "@/auth/AuthProvider";
import { useAppLock } from "@/auth/LockProvider";
import { Button } from "@/components/ui/Button";
import { Screen } from "@/components/ui/Screen";
import {
  Badge,
  Divider,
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
  ApiError,
  appApi,
  errorMessage,
  isUnauthorizedError,
  type MeResponse,
  type PushState,
} from "@/lib/api";
import { formatDate, platformLabel } from "@/lib/format";
import { coreVersion } from "@/lib/rust-core";
import {
  getDevicePushToken,
  getNotificationPermission,
} from "@/lib/notifications";
import { colors, fonts, spacing } from "@/theme";
import { useTour } from "@/tour/TourProvider";
import { useTourTarget } from "@/tour/TourTarget";
import {
  validateProfileName,
  validateRole,
} from "@/utils/validation";

function formatDeviceLabel(device: { name: string; platform: string }): string {
  const platform = platformLabel(device.platform);
  return device.name === platform ? device.name : `${device.name} · ${platform}`;
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.metaRow}>
      <Text style={styles.metaLabel}>{label}</Text>
      <Text style={styles.metaValue}>{value}</Text>
    </View>
  );
}

function MenuRow({
  icon,
  title,
  hint,
  onPress,
  testID,
  tourId,
}: {
  icon: React.ComponentProps<typeof Feather>["name"];
  title: string;
  hint: string;
  onPress: () => void;
  testID: string;
  tourId?: string;
}) {
  const target = useTourTarget(tourId);
  return (
    <Pressable
      ref={target.ref}
      onLayout={target.onLayout}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={title}
      testID={testID}
      style={styles.accessRow}
    >
      <Feather name={icon} size={16} color={colors.accent} />
      <View style={styles.accessText}>
        <Text style={styles.body}>{title}</Text>
        <Text style={styles.hint}>{hint}</Text>
      </View>
      <Feather name="chevron-right" size={16} color={colors.muted} />
    </Pressable>
  );
}

export default function SettingsScreen() {
  const router = useRouter();
  const {
    token,
    user,
    device,
    logout,
    handleUnauthorized,
  } = useAuth();
  const {
    profile,
    encrypted,
    saveProfile,
    resetOnboarding,
  } = useLocalData();
  const { startTour } = useTour();
  const { enabled: lockEnabled, biometricEnabled, biometryLabel } = useAppLock();

  const [serverInfo, setServerInfo] = useState<MeResponse | null>(null);
  const [accountError, setAccountError] = useState<string | null>(null);
  const [pushState, setPushState] = useState<PushState | null>(null);
  const [pushPermission, setPushPermission] = useState<boolean | null>(null);
  const [pushLoading, setPushLoading] = useState(true);
  const [pushBusy, setPushBusy] = useState(false);
  const pushMutation = useRef(false);
  const [pushError, setPushError] = useState<string | null>(null);
  const [pushNotice, setPushNotice] = useState<string | null>(null);

  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(profile?.displayName ?? "");
  const [role, setRole] = useState(profile?.role ?? "");
  const [fieldErrors, setFieldErrors] = useState<{ name?: string | null; role?: string | null }>({});
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileNotice, setProfileNotice] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [resetting, setResetting] = useState(false);

  useEffect(() => {
    if (!editing) {
      setName(profile?.displayName ?? "");
      setRole(profile?.role ?? "");
    }
  }, [editing, profile]);

  const loadServerInfo = useCallback(async () => {
    if (!token) return;
    setAccountError(null);
    try {
      setServerInfo(await appApi.me(token));
    } catch (error) {
      if (isUnauthorizedError(error)) {
        await handleUnauthorized();
        return;
      }
      setAccountError(errorMessage(error));
    }
  }, [handleUnauthorized, token]);

  useEffect(() => {
    void loadServerInfo();
  }, [loadServerInfo]);

  useFocusEffect(useCallback(() => {
    if (Platform.OS !== "android" || !token) return;
    let cancelled = false;
    let request = 0;
    const loadPush = async () => {
      if (pushMutation.current) return;
      const id = ++request;
      setPushLoading(true);
      setPushError(null);
      try {
        const [state, permission] = await Promise.all([
          appApi.getPush(token),
          getNotificationPermission(),
        ]);
        if (cancelled || id !== request) return;
        setPushState(state);
        setPushPermission(permission);
      } catch (error) {
        if (cancelled || id !== request) return;
        if (isUnauthorizedError(error)) {
          await handleUnauthorized();
          return;
        }
        setPushState(null);
        setPushNotice(null);
        setPushError(errorMessage(error));
      } finally {
        if (!cancelled && id === request) setPushLoading(false);
      }
    };
    void loadPush();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void loadPush();
    });
    return () => {
      cancelled = true;
      subscription.remove();
    };
  }, [handleUnauthorized, token]));

  const updatePush = async (enable: boolean) => {
    if (!token || pushLoading || pushMutation.current || !pushState) return;
    pushMutation.current = true;
    setPushBusy(true);
    setPushError(null);
    setPushNotice(null);
    try {
      if (!enable) {
        await appApi.unregisterPush(token);
        setPushState({ ...pushState, subscription: null });
        setPushNotice("Уведомления отключены для этого устройства");
      } else {
        const deviceToken = await getDevicePushToken();
        const permission = await getNotificationPermission();
        setPushPermission(permission);
        if (!deviceToken) {
          setPushError(permission
            ? "Не удалось подключить уведомления. Проверьте сеть и наличие сервисов Google Play."
            : "Разрешите уведомления и включите канал «Статус заданий» в настройках Android.");
          return;
        }
        const result = await appApi.registerPush(token, deviceToken);
        setPushState({
          ...pushState,
          available: result.available,
          subscription: result.subscription,
        });
        setPushNotice(
          result.available
            ? "Системные уведомления подключены для этого устройства."
            : "Устройство зарегистрировано; серверная доставка пока не настроена.",
        );
      }
    } catch (error) {
      if (isUnauthorizedError(error)) {
        await handleUnauthorized();
        return;
      }
      setPushError(errorMessage(error));
    } finally {
      pushMutation.current = false;
      setPushBusy(false);
    }
  };

  const currentUser = serverInfo?.user ?? user;
  const currentDevice = serverInfo?.device ?? device;

  const startEditing = () => {
    setName(profile?.displayName ?? "");
    setRole(profile?.role ?? "");
    setFieldErrors({});
    setProfileError(null);
    setProfileNotice(null);
    setEditing(true);
  };

  const cancelEditing = () => {
    setEditing(false);
    setFieldErrors({});
    setProfileError(null);
  };

  const submitProfile = async () => {
    if (profileSaving) return;
    const nextErrors = {
      name: validateProfileName(name),
      role: validateRole(role),
    };
    setFieldErrors(nextErrors);
    setProfileError(null);
    setProfileNotice(null);
    if (nextErrors.name || nextErrors.role) return;

    setProfileSaving(true);
    try {
      await saveProfile({ displayName: name.trim(), role: role.trim() });
      setEditing(false);
      setProfileNotice("Профиль сохранён");
    } catch (error) {
      setProfileError(errorMessage(error));
    } finally {
      setProfileSaving(false);
    }
  };

  const confirmLogout = () => {
    Alert.alert(
      "Выйти из аккаунта?",
      "Токен этого устройства будет отозван. Локальные данные и PIN останутся на телефоне.",
      [
        { text: "Отмена", style: "cancel" },
        {
          text: "Выйти",
          style: "destructive",
          onPress: () => void logout(),
        },
      ],
    );
  };

  const confirmResetWizard = () => {
    Alert.alert(
      "Пройти визард заново?",
      "Шаги онбординга сбросятся. Профиль, клиенты и отчёты останутся на месте.",
      [
        { text: "Отмена", style: "cancel" },
        {
          text: "Сбросить",
          style: "destructive",
          onPress: () => {
            void (async () => {
              if (resetting) return;
              setResetting(true);
              setProfileError(null);
              try {
                await resetOnboarding();
                router.replace("/onboarding");
              } catch (error) {
                setProfileError(errorMessage(error));
              } finally {
                setResetting(false);
              }
            })();
          },
        },
      ],
    );
  };

  const appVersion = Constants.expoConfig?.version ?? "0.1.0";
  const rustVersion = coreVersion();

  return (
    <Screen>
      <View style={styles.wordmark}>
        <Wordmark size="sm" />
      </View>

      <View style={styles.header}>
        <Kicker>Настройки</Kicker>
        <Heading>Аккаунт и данные</Heading>
        <Lead>
          Профиль, устройства и локальная база.
        </Lead>
      </View>

      {profileError ? (
        <Notice tone="danger">{profileError}</Notice>
      ) : null}
      {profileNotice ? (
        <Notice tone="success">{profileNotice}</Notice>
      ) : null}

      <Text style={styles.sectionTitle}>Обучение</Text>
      <Panel style={styles.panel}>
        <Text style={styles.hint}>
          Интерактивная экскурсия подсветит кнопки и элементы меню. Данные
          клиентов, прогоны и отчёты останутся на месте.
        </Text>
        <Button
          title="Пройти обучение заново"
          variant="secondary"
          small
          onPress={() => void startTour({ fromStart: true })}
          style={styles.action}
          testID="settings-tour"
          tourId="settings-tour"
        />
      </Panel>

      <Text style={styles.sectionTitle}>Доступ</Text>
      <Panel style={styles.panel}>
        <MenuRow
          icon="key"
          title="Тариф и код доступа"
          hint="Срок, устройства и активация кода"
          onPress={() => router.push("/access")}
          testID="settings-access"
        />
      </Panel>

      <Text style={styles.sectionTitle}>Безопасность</Text>
      <Panel style={styles.panel}>
        <MenuRow
          icon="shield"
          title="Защита входа"
          hint={
            lockEnabled
              ? biometricEnabled
                ? `PIN и вход ${biometryLabel}`
                : "PIN включён · биометрия выключена"
              : "PIN и биометрия выключены"
          }
          onPress={() => router.push("/security")}
          testID="settings-security"
          tourId="settings-security"
        />
        <Divider />
        <MenuRow
          icon="refresh-cw"
          title="Коды восстановления"
          hint="Остаток и перевыпуск кодов"
          onPress={() => router.push("/recovery-codes")}
          testID="settings-recovery-codes"
        />
        <Divider />
        <MenuRow
          icon="smartphone"
          title="Устройства"
          hint="Активные сеансы и отключение"
          onPress={() => router.push("/devices")}
          testID="settings-devices"
        />
      </Panel>

      <Text style={styles.sectionTitle}>Аккаунт</Text>
      <Panel style={styles.panel}>
        {accountError ? <Notice tone="danger">{accountError}</Notice> : null}
        <Row label="Логин" value={currentUser?.login ? `@${currentUser.login}` : "—"} />
        <Divider />
        <Row label="Создан" value={formatDate(currentUser?.created_at)} />
        <Divider />
        <Row
          label="Устройство"
          value={currentDevice ? formatDeviceLabel(currentDevice) : "—"}
        />
        <Button
          title="Выйти из аккаунта"
          variant="danger"
          small
          onPress={confirmLogout}
          style={styles.action}
          testID="settings-logout"
        />
      </Panel>

      <Text style={styles.sectionTitle}>Профиль</Text>
      <Panel style={styles.panel}>
        {editing ? (
          <View style={styles.form}>
            <TextField
              label="Имя"
              value={name}
              onChangeText={(value) => {
                setName(value);
                if (fieldErrors.name) {
                  setFieldErrors((previous) => ({ ...previous, name: null }));
                }
              }}
              error={fieldErrors.name}
              placeholder="Как к вам обращаться"
              autoCapitalize="words"
              autoComplete="name"
              textContentType="name"
            />
            <TextField
              label="Сфера или роль"
              value={role}
              onChangeText={(value) => {
                setRole(value);
                if (fieldErrors.role) {
                  setFieldErrors((previous) => ({ ...previous, role: null }));
                }
              }}
              error={fieldErrors.role}
              hint="Необязательно"
              placeholder="Чем занимаетесь"
              returnKeyType="done"
              onSubmitEditing={() => void submitProfile()}
            />
            <View style={styles.editActions}>
              <Button
                title="Сохранить"
                onPress={() => void submitProfile()}
                loading={profileSaving}
                disabled={profileSaving}
                testID="profile-save"
              />
              <Button
                title="Отмена"
                variant="ghost"
                onPress={cancelEditing}
                disabled={profileSaving}
              />
            </View>
          </View>
        ) : (
          <>
            <Row
              label="Имя"
              value={profile?.displayName?.trim() || "Не указано"}
            />
            <Divider />
            <Row
              label="Сфера"
              value={profile?.role?.trim() || "Не указана"}
            />
            <Button
              title={profile ? "Изменить" : "Заполнить"}
              variant="secondary"
              small
              onPress={startEditing}
              style={styles.action}
              testID="profile-edit"
            />
          </>
        )}
      </Panel>

      <Text style={styles.sectionTitle}>Локальные данные</Text>
      <Panel style={styles.panel}>
        <Row
          label="Ядро документов"
          value={rustVersion ? `RustCore ${rustVersion}` : "Веб-предпросмотр"}
        />
        <Divider />
        <View style={styles.rowBetween}>
          <Text style={styles.body}>База на этом телефоне</Text>
          <Badge
            label={encrypted ? "SQLCipher" : "Без шифрования"}
            tone={encrypted ? "success" : "muted"}
          />
        </View>
        <Text style={styles.hint}>
          {encrypted
            ? "SQLCipher включён. Досье и отчёты защищены и не уходят на сервер."
            : "Веб-предпросмотр: локальные данные не шифруются. В Android-сборке включён SQLCipher."}
        </Text>
        <Button
          title="Пройти визард заново"
          variant="secondary"
          small
          onPress={confirmResetWizard}
          loading={resetting}
          disabled={resetting}
          style={styles.action}
          testID="settings-reset-wizard"
        />
      </Panel>

      <Text style={styles.sectionTitle}>Данные и отчёты</Text>
      <Panel style={styles.panel}>
        <Text style={styles.hint}>
          Зашифрованная резервная копия для переноса на другое устройство и
          сохранённые отчёты для экспорта.
        </Text>
        <Button
          title="Резервная копия"
          variant="secondary"
          small
          onPress={() => router.push("/backup")}
          style={styles.action}
          testID="settings-backup"
        />
        <Button
          title="Отчёты и файлы"
          variant="secondary"
          small
          onPress={() => router.push("/files")}
          style={styles.action}
          testID="settings-files"
        />
      </Panel>

      <Text style={styles.sectionTitle}>Уведомления</Text>
      <Panel style={styles.panel}>
        {pushError ? <Notice tone="danger">{pushError}</Notice> : null}
        {pushNotice ? <Notice tone="success">{pushNotice}</Notice> : null}
        {Platform.OS !== "android" ? (
          <Text style={styles.hint}>Системные уведомления доступны в приложении для Android.</Text>
        ) : pushLoading && !pushState ? (
          <View style={styles.loadingDevices}>
            <ActivityIndicator color={colors.accent} size="small" />
            <Text style={styles.hint}>Проверяем уведомления…</Text>
          </View>
        ) : (
          <>
            <View style={styles.rowBetween}>
              <Text style={styles.body}>Уведомления о готовности</Text>
              <Badge
                label={
                  pushState?.subscription
                    ? pushPermission === false
                      ? "Нет разрешения"
                      : !pushState.available
                        ? "Доставка не настроена"
                        : pushState.subscription.token_ready
                          ? "Включены"
                          : "Нужно восстановить"
                    : pushState ? "Выключены" : "Нет данных"
                }
                tone={
                  pushState?.subscription?.token_ready &&
                  pushPermission &&
                  pushState.available
                    ? "success"
                    : "muted"
                }
              />
            </View>
            <Text style={styles.hint}>
              Android сообщит о готовности или ошибке задания, даже если
              приложение закрыто. Нажмите на уведомление, чтобы открыть прогон.
            </Text>
            {pushState && !pushState.available ? (
              <Notice tone="info">
                Серверная доставка ещё не настроена. Пока приложение открыто,
                прогресс и готовность видны здесь.
              </Notice>
            ) : null}
            <View style={styles.pushActions}>
              {pushState && !pushState.subscription?.token_ready ? (
                <Button
                  title={pushState.subscription ? "Восстановить подключение" : "Подключить уведомления"}
                  small
                  onPress={() => void updatePush(true)}
                  loading={pushBusy}
                  disabled={pushLoading || pushBusy}
                  testID="settings-push-enable"
                />
              ) : null}
              {pushState?.subscription ? (
                <Button
                  title="Отключить уведомления"
                  variant="secondary"
                  small
                  onPress={() => void updatePush(false)}
                  loading={pushBusy}
                  disabled={pushLoading || pushBusy}
                  testID="settings-push-disable"
                />
              ) : null}
              {pushPermission === false ? (
                <Button
                  title="Настройки Android"
                  variant="secondary"
                  small
                  onPress={() => void Linking.openSettings()}
                  testID="settings-push-os-settings"
                />
              ) : null}
            </View>
          </>
        )}
      </Panel>

      <View style={styles.footer}>
        <Wordmark size="sm" />
        <Text style={styles.version}>Версия {appVersion}</Text>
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
  sectionTitle: {
    fontFamily: fonts.mono,
    fontSize: 9,
    letterSpacing: 1.1,
    textTransform: "uppercase",
    color: colors.muted,
    marginBottom: spacing.xs,
    marginTop: spacing.md,
  },
  panel: {
    marginBottom: spacing.sm,
    gap: 2,
  },
  accessRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: 2,
  },
  accessText: {
    flex: 1,
    gap: 2,
  },
  metaRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: spacing.md,
    paddingVertical: 3,
  },
  metaLabel: {
    fontFamily: fonts.sans,
    fontSize: 12,
    color: colors.muted,
  },
  metaValue: {
    fontFamily: fonts.sans,
    fontSize: 13,
    color: colors.ink,
    flexShrink: 1,
    textAlign: "right",
  },
  action: {
    marginTop: spacing.xs,
    alignSelf: "flex-start",
  },
  form: {
    gap: spacing.md,
    paddingVertical: 2,
  },
  editActions: {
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
    fontSize: 13,
    fontWeight: "600",
    color: colors.ink,
  },
  hint: {
    fontFamily: fonts.sans,
    fontSize: 12,
    lineHeight: 17,
    color: colors.muted,
  },
  loadingDevices: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.sm,
  },
  pushActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  footer: {
    marginTop: spacing.md,
    marginBottom: spacing.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  version: {
    fontFamily: fonts.mono,
    fontSize: 9,
    letterSpacing: 0.8,
    textTransform: "uppercase",
    color: colors.muted,
  },
});
