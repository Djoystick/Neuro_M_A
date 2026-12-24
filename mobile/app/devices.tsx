import React, { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { Redirect, useFocusEffect, useRouter } from "expo-router";

import { useAuth } from "@/auth/AuthProvider";
import { BackButton } from "@/components/ui/BackButton";
import { Button } from "@/components/ui/Button";
import { LoadingScreen } from "@/components/ui/LoadingScreen";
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
import { appApi, errorMessage, isUnauthorizedError, type AppDevice } from "@/lib/api";
import { formatDate, platformLabel } from "@/lib/format";
import { colors, fonts, spacing } from "@/theme";
import { TourTarget } from "@/tour/TourTarget";

export default function DevicesScreen() {
  const router = useRouter();
  const { status, token, device, handleUnauthorized } = useAuth();
  const [devices, setDevices] = useState<AppDevice[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [revokingAll, setRevokingAll] = useState(false);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const response = await appApi.devices(token);
      setDevices(response.devices);
    } catch (cause) {
      if (isUnauthorizedError(cause)) {
        await handleUnauthorized();
        return;
      }
      setError(errorMessage(cause));
    } finally {
      setLoading(false);
    }
  }, [handleUnauthorized, token]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  if (status === "loading") return <LoadingScreen label="Проверяем вход" />;
  if (status === "signedOut") return <Redirect href="/login" />;

  const isCurrentDevice = (item: AppDevice) =>
    item.id === device?.id || item.current === true;

  const otherDevices = devices.filter((item) => !isCurrentDevice(item));

  const revokeOne = (item: AppDevice) => {
    Alert.alert(
      "Отключить устройство?",
      `${item.name} потеряет доступ к аккаунту. Если это ваш телефон, на нём потребуется войти заново.`,
      [
        { text: "Отмена", style: "cancel" },
        {
          text: "Отключить",
          style: "destructive",
          onPress: () => {
            void (async () => {
              if (!token || busyId || revokingAll) return;
              setBusyId(item.id);
              setError(null);
              setNotice(null);
              try {
                await appApi.revokeDevice(token, item.id);
                setNotice(`Устройство «${item.name}» отключено`);
                await load();
              } catch (cause) {
                if (isUnauthorizedError(cause)) {
                  await handleUnauthorized();
                } else {
                  setError(errorMessage(cause));
                }
              } finally {
                setBusyId(null);
              }
            })();
          },
        },
      ],
    );
  };

  const revokeOthers = () => {
    if (!token || otherDevices.length === 0 || busyId || revokingAll) return;
    Alert.alert(
      "Отключить все другие устройства?",
      `Будут отключены устройств: ${otherDevices.length}. На текущем устройстве вход сохранится.`,
      [
        { text: "Отмена", style: "cancel" },
        {
          text: "Отключить все",
          style: "destructive",
          onPress: () => {
            void (async () => {
              setRevokingAll(true);
              setError(null);
              setNotice(null);
              const failed: AppDevice[] = [];
              try {
                for (const item of otherDevices) {
                  try {
                    await appApi.revokeDevice(token, item.id);
                  } catch (cause) {
                    if (isUnauthorizedError(cause)) {
                      await handleUnauthorized();
                      return;
                    }
                    failed.push(item);
                  }
                }
                if (failed.length > 0) {
                  setError(
                    `Не удалось отключить: ${failed.map((item) => item.name).join(", ")}`,
                  );
                } else {
                  setNotice("Другие устройства отключены");
                }
                await load();
              } finally {
                setRevokingAll(false);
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

      <TourTarget id="devices-header">
        <View style={styles.header}>
          <Kicker>Безопасность</Kicker>
          <Heading>Устройства</Heading>
          <Lead>
            Все телефоны, где выполнен вход в аккаунт. Отключите лишние или
            потерянные — они сразу потеряют доступ.
          </Lead>
        </View>
      </TourTarget>

      {notice ? <Notice tone="success">{notice}</Notice> : null}
      {error ? <Notice tone="danger">{error}</Notice> : null}

      <View style={styles.toolbar}>
        <Text style={styles.count}>
          {devices.length > 0
            ? `Активных: ${devices.length}`
            : loading
              ? "Загружаем…"
              : "Нет данных"}
        </Text>
        <Pressable
          onPress={() => void load()}
          disabled={loading}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Обновить список устройств"
          style={styles.refresh}
          testID="devices-refresh"
        >
          <Feather name="refresh-cw" size={13} color={colors.muted} />
          <Text style={styles.refreshText}>Обновить</Text>
        </Pressable>
      </View>

      <Panel style={styles.panel}>
        {loading && devices.length === 0 ? (
          <View style={styles.loadingRow}>
            <ActivityIndicator color={colors.accent} size="small" />
            <Text style={styles.hint}>Загружаем устройства…</Text>
          </View>
        ) : null}
        {!loading && devices.length === 0 && !error ? (
          <Text style={styles.hint}>
            Сервер не вернул активных устройств. Обновите список или войдите
            заново.
          </Text>
        ) : null}
        {devices.map((item, index) => {
          const current = isCurrentDevice(item);
          const busy = busyId === item.id || revokingAll;
          return (
            <View key={item.id}>
              {index > 0 ? <Divider /> : null}
              <View style={styles.deviceRow}>
                <View style={styles.deviceInfo}>
                  <View style={styles.deviceNameRow}>
                    <Text style={styles.deviceName}>{item.name}</Text>
                    {current ? (
                      <Badge label="Это устройство" tone="accent" />
                    ) : null}
                  </View>
                  <Text style={styles.hint}>
                    {platformLabel(item.platform)} · активность{" "}
                    {formatDate(item.last_seen_at)}
                  </Text>
                </View>
                {!current ? (
                  <Button
                    title={busyId === item.id ? "…" : "Отключить"}
                    variant="danger"
                    small
                    disabled={busy || loading}
                    onPress={() => revokeOne(item)}
                    testID={`device-revoke-${item.id}`}
                  />
                ) : null}
              </View>
            </View>
          );
        })}
      </Panel>

      {otherDevices.length > 0 ? (
        <Button
          title={revokingAll ? "Отключаем…" : "Отключить все другие устройства"}
          variant="danger"
          small
          onPress={revokeOthers}
          loading={revokingAll}
          disabled={revokingAll || busyId !== null || loading}
          testID="devices-revoke-others"
        />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  toolbar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: spacing.xs,
  },
  count: {
    fontFamily: fonts.mono,
    fontSize: 9,
    letterSpacing: 1,
    textTransform: "uppercase",
    color: colors.muted,
  },
  refresh: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  refreshText: {
    fontFamily: fonts.mono,
    fontSize: 9,
    letterSpacing: 0.8,
    textTransform: "uppercase",
    color: colors.muted,
  },
  panel: {
    marginBottom: spacing.md,
  },
  loadingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.sm,
  },
  deviceRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
    paddingVertical: 8,
  },
  deviceInfo: {
    flex: 1,
    gap: 3,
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
  hint: {
    fontFamily: fonts.sans,
    fontSize: 12,
    lineHeight: 17,
    color: colors.muted,
  },
});
