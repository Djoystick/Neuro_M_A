import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import Constants from "expo-constants";
import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";

import { useAuth } from "@/auth/AuthProvider";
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
  type AppDevice,
  type MeResponse,
  type PushState,
} from "@/lib/api";
import { formatDate, platformLabel } from "@/lib/format";
import { coreVersion } from "@/lib/rust-core";
import { colors, fonts, spacing } from "@/theme";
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

  const [serverInfo, setServerInfo] = useState<MeResponse | null>(null);
  const [devices, setDevices] = useState<AppDevice[]>([]);
  const [devicesLoading, setDevicesLoading] = useState(true);
  const [devicesError, setDevicesError] = useState<string | null>(null);
  const [busyDeviceId, setBusyDeviceId] = useState<number | null>(null);
  const [pushState, setPushState] = useState<PushState | null>(null);
  const [pushLoading, setPushLoading] = useState(true);
  const [pushBusy, setPushBusy] = useState(false);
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

  const loadDevices = useCallback(async () => {
    if (!token) return;
    setDevicesLoading(true);
    setDevicesError(null);
    try {
      const [me, list] = await Promise.all([
        appApi.me(token),
        appApi.devices(token),
      ]);
      setServerInfo(me);
      setDevices(list.devices);
    } catch (error) {
      if (isUnauthorizedError(error)) {
        await handleUnauthorized();
        return;
      }
      setDevicesError(errorMessage(error));
    } finally {
      setDevicesLoading(false);
    }
  }, [handleUnauthorized, token]);

  useEffect(() => {
    void loadDevices();
  }, [loadDevices]);

  const loadPush = useCallback(async () => {
    if (!token) return;
    setPushLoading(true);
    setPushError(null);
    try {
      setPushState(await appApi.getPush(token));
    } catch (error) {
      if (isUnauthorizedError(error)) {
        await handleUnauthorized();
        return;
      }
      setPushError(errorMessage(error));
    } finally {
      setPushLoading(false);
    }
  }, [handleUnauthorized, token]);

  useEffect(() => {
    void loadPush();
  }, [loadPush]);

  const togglePush = async () => {
    if (!token || pushBusy || !pushState) return;
    setPushBusy(true);
    setPushError(null);
    setPushNotice(null);
    try {
      if (pushState.subscription) {
        await appApi.unregisterPush(token);
        setPushState({ ...pushState, subscription: null });
        setPushNotice("Уведомления отключены для этого устройства");
      } else {
        const result = await appApi.registerPush(token);
        setPushState({
          ...pushState,
          available: result.available,
          subscription: result.subscription,
        });
        setPushNotice(
          result.available
            ? "Уведомления подключены. Откройте ссылку в приложении ntfy, чтобы получать их при закрытом приложении."
            : "Сервер уведомлений недоступен — уведомления будут только внутри приложения.",
        );
      }
    } catch (error) {
      if (isUnauthorizedError(error)) {
        await handleUnauthorized();
        return;
      }
      setPushError(errorMessage(error));
    } finally {
      setPushBusy(false);
    }
  };

  const openNtfy = async () => {
    const link = pushState?.subscription?.app_url;
    if (!link) return;
    setPushError(null);
    try {
      await Linking.openURL(link);
    } catch {
      setPushError("Не удалось открыть ntfy. Установите приложение ntfy и откройте ссылку вручную.");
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
      "Токен этого устройства будет отозван. Локальные данные останутся на телефоне.",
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

  const revoke = (item: AppDevice, isCurrent: boolean) => {
    Alert.alert(
      "Отключить устройство?",
      `${item.name} потеряет доступ к аккаунту.`,
      [
        { text: "Отмена", style: "cancel" },
        {
          text: "Отключить",
          style: "destructive",
          onPress: () => {
            void (async () => {
              if (!token || busyDeviceId !== null) return;
              setBusyDeviceId(item.id);
              setDevicesError(null);
              try {
                await appApi.revokeDevice(token, item.id);
                if (isCurrent) {
                  await handleUnauthorized();
                  return;
                }
                const list = await appApi.devices(token);
                setDevices(list.devices);
              } catch (error) {
                if (isUnauthorizedError(error)) {
                  await handleUnauthorized();
                } else {
                  setDevicesError(errorMessage(error));
                }
              } finally {
                setBusyDeviceId(null);
              }
            })();
          },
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

      <Text style={styles.sectionTitle}>Доступ</Text>
      <Panel style={styles.panel}>
        <Pressable
          onPress={() => router.push("/access")}
          accessibilityRole="button"
          accessibilityLabel="Открыть доступ и тариф"
          testID="settings-access"
          style={styles.accessRow}
        >
          <Feather name="key" size={16} color={colors.accent} />
          <View style={styles.accessText}>
            <Text style={styles.body}>Тариф и код доступа</Text>
            <Text style={styles.hint}>Срок, устройства и активация кода</Text>
          </View>
          <Feather name="chevron-right" size={16} color={colors.muted} />
        </Pressable>
      </Panel>

      <Text style={styles.sectionTitle}>Аккаунт</Text>
      <Panel style={styles.panel}>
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
        {pushLoading && !pushState ? (
          <View style={styles.loadingDevices}>
            <ActivityIndicator color={colors.accent} size="small" />
            <Text style={styles.hint}>Проверяем уведомления…</Text>
          </View>
        ) : (
          <>
            <View style={styles.rowBetween}>
              <Text style={styles.body}>Уведомления о готовности</Text>
              <Badge
                label={pushState?.subscription ? "Включены" : "Выключены"}
                tone={pushState?.subscription ? "success" : "muted"}
              />
            </View>
            <Text style={styles.hint}>
              Работают без Google и FCM через ntfy: в сообщении только номер и
              статус задания, без данных досье. Для закрытого приложения нужен
              ntfy на телефоне.
            </Text>
            {pushState?.subscription ? (
              <Text style={styles.hint}>
                Тема: {pushState.subscription.topic}
              </Text>
            ) : null}
            {pushState && !pushState.available ? (
              <Notice tone="info">
                Сервер ntfy не настроен. Пока приложение открыто, прогресс и
                готовность приходят локально.
              </Notice>
            ) : null}
            <View style={styles.pushActions}>
              <Button
                title={
                  pushState?.subscription
                    ? "Отключить уведомления"
                    : "Подключить уведомления"
                }
                variant={pushState?.subscription ? "secondary" : "primary"}
                small
                onPress={() => void togglePush()}
                loading={pushBusy}
                disabled={pushBusy || !pushState}
                testID="settings-push-toggle"
              />
              {pushState?.subscription ? (
                <Button
                  title="Открыть в ntfy"
                  variant="secondary"
                  small
                  onPress={() => void openNtfy()}
                  testID="settings-push-open"
                />
              ) : null}
            </View>
          </>
        )}
      </Panel>

      <View style={styles.devicesHeader}>
        <Text style={styles.sectionTitle}>Устройства</Text>
        <Pressable
          onPress={() => void loadDevices()}
          disabled={devicesLoading}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Обновить список устройств"
          style={styles.refresh}
        >
          <Feather name="refresh-cw" size={13} color={colors.muted} />
          <Text style={styles.refreshText}>Обновить</Text>
        </Pressable>
      </View>
      <Panel style={styles.panel}>
        {devicesError ? (
          <Notice tone="danger">
            {devicesError}
          </Notice>
        ) : null}
        {devicesLoading && devices.length === 0 ? (
          <View style={styles.loadingDevices}>
            <ActivityIndicator color={colors.accent} size="small" />
            <Text style={styles.hint}>Загружаем устройства…</Text>
          </View>
        ) : null}
        {!devicesLoading && devices.length === 0 && !devicesError ? (
          <Text style={styles.hint}>Активных устройств нет.</Text>
        ) : null}
        {devices.map((item, index) => {
          const isCurrent =
            item.id === currentDevice?.id ||
            item.id === device?.id ||
            item.current === true;
          return (
            <View key={item.id}>
              {index > 0 ? <Divider /> : null}
              <View style={styles.deviceRow}>
                <View style={styles.deviceInfo}>
                  <View style={styles.deviceNameRow}>
                    <Text style={styles.deviceName}>{item.name}</Text>
                    {isCurrent ? <Badge label="Это устройство" tone="accent" /> : null}
                  </View>
                  <Text style={styles.hint}>
                    {platformLabel(item.platform)} · активность{" "}
                    {formatDate(item.last_seen_at)}
                  </Text>
                </View>
                {!isCurrent ? (
                  <Button
                    title={busyDeviceId === item.id ? "…" : "Отключить"}
                    variant="danger"
                    small
                    disabled={busyDeviceId !== null}
                    onPress={() => revoke(item, false)}
                  />
                ) : null}
              </View>
            </View>
          );
        })}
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
  devicesHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  refresh: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    marginBottom: spacing.xs,
    marginTop: spacing.md,
  },
  refreshText: {
    fontFamily: fonts.mono,
    fontSize: 9,
    letterSpacing: 0.8,
    textTransform: "uppercase",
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
  deviceRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
    paddingVertical: 6,
  },
  deviceInfo: {
    flex: 1,
    gap: 2,
  },
  deviceNameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    flexWrap: "wrap",
  },
  deviceName: {
    fontFamily: fonts.sans,
    fontSize: 14,
    fontWeight: "700",
    color: colors.ink,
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
