import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { Redirect, useRouter } from "expo-router";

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
import { TextField } from "@/components/ui/TextField";
import {
  appApi,
  errorMessage,
  isUnauthorizedError,
  type AppAccess,
  type AppEntitlement,
} from "@/lib/api";
import { formatDate } from "@/lib/format";
import { colors, fonts, spacing } from "@/theme";
import { TourTarget } from "@/tour/TourTarget";

function activeEntitlementFor(access: AppAccess): AppEntitlement | null {
  const active = access.entitlements.filter((item) => item.status === "active");
  return active.find((item) => item.current_device) ?? active[0] ?? null;
}

export default function AccessScreen() {
  const router = useRouter();
  const { status, token, handleUnauthorized } = useAuth();

  const [access, setAccess] = useState<AppAccess | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [activating, setActivating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadAccess = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setLoadError(null);
    try {
      const response = await appApi.access(token);
      setAccess(response.access);
    } catch (cause) {
      if (isUnauthorizedError(cause)) {
        await handleUnauthorized();
        return;
      }
      setLoadError(errorMessage(cause));
    } finally {
      setLoading(false);
    }
  }, [handleUnauthorized, token]);

  useEffect(() => {
    void loadAccess();
  }, [loadAccess]);

  if (status === "loading") return <LoadingScreen label="Проверяем вход" />;
  if (status === "signedOut") return <Redirect href="/login" />;

  const submitCode = async () => {
    if (activating || !token) return;
    const trimmed = code.trim();
    if (!trimmed) {
      setFormError("Введите код доступа");
      return;
    }
    setActivating(true);
    setFormError(null);
    setNotice(null);
    try {
      const response = await appApi.activateAccess(token, trimmed);
      setAccess(response.access);
      setCode("");
      setNotice(
        response.access.allowed
          ? "Код активирован. Доступ открыт."
          : "Код активирован, но на это устройство не хватило места.",
      );
    } catch (cause) {
      if (isUnauthorizedError(cause)) {
        await handleUnauthorized();
        return;
      }
      setFormError(errorMessage(cause));
    } finally {
      setActivating(false);
    }
  };

  const entitlement = access ? activeEntitlementFor(access) : null;
  const expired = access?.entitlements.find((item) => item.status === "expired") ?? null;
  const revoked = access?.entitlements.find((item) => item.status === "revoked") ?? null;
  const allowed = access?.allowed ?? false;
  const isBeta = Boolean(access?.unlimited);

  const blockedTitle =
    access?.reason === "device_limit"
      ? "Лимит устройств"
      : expired
        ? "Срок доступа истёк"
        : revoked
          ? "Доступ отозван"
          : "Нужен код доступа";

  const blockedText =
    access?.reason === "device_limit"
      ? "Код уже активен, но на этот телефон больше нет свободных мест. Отключите лишнее устройство в «Настройках» и обновите раздел."
      : expired
        ? `Предыдущий доступ закончился ${formatDate(expired.expires_at)}. Активируйте новый код, чтобы продолжить работу.`
        : revoked
          ? "Этот доступ был отозван. Если это ошибка — свяжитесь с поддержкой или активируйте новый код."
          : "Активируйте код доступа, чтобы открыть сотрудников и отчёты. Код выдаётся после оплаты.";

  return (
    <Screen
      footer={
        allowed ? (
          <Button
            title="Продолжить"
            onPress={() => {
              if (router.canGoBack()) router.back();
              else router.replace("/studio");
            }}
            testID="access-continue"
          />
        ) : undefined
      }
    >
      <BackButton
        label="Назад"
        onPress={() => {
          if (router.canGoBack()) router.back();
          else router.replace("/settings");
        }}
      />

      <TourTarget id="access-panel">
        <View style={styles.header}>
          <Kicker>Доступ</Kicker>
          <Heading>Тариф и код</Heading>
          <Lead>
            Статус доступа, срок действия и привязанные устройства.
          </Lead>
        </View>
      </TourTarget>

      {notice ? <Notice tone="success">{notice}</Notice> : null}
      {loadError ? (
        <View style={styles.noticeBlock}>
          <Notice tone="danger">{loadError}</Notice>
          <Button
            title="Повторить"
            variant="secondary"
            small
            onPress={() => void loadAccess()}
          />
        </View>
      ) : null}

      {loading && !access ? (
        <Panel style={styles.loadingPanel}>
          <ActivityIndicator color={colors.accent} size="small" />
          <Text style={styles.loadingText}>Проверяем доступ…</Text>
        </Panel>
      ) : null}

      {access ? (
        <>
          <Panel style={styles.statusPanel}>
            {allowed && isBeta ? (
              <>
                <Badge label="Бета" tone="success" />
                <Text style={styles.statusTitle}>Доступ открыт</Text>
                <Text style={styles.statusText}>
                  Пока идёт бета, все сотрудники и отчёты доступны без кода и
                  ограничений по устройствам.
                </Text>
              </>
            ) : allowed ? (
              <>
                <View style={styles.statusHead}>
                  <Badge label="Активен" tone="success" />
                  <Feather name="check-circle" size={16} color={colors.success} />
                </View>
                <Text style={styles.statusTitle}>
                  {access.plan?.title ?? entitlement?.plan_title ?? "Доступ"}
                </Text>
                {access.plan?.description ? (
                  <Text style={styles.statusText}>{access.plan.description}</Text>
                ) : null}
                <Divider style={styles.divider} />
                <View style={styles.metaRow}>
                  <Text style={styles.metaLabel}>Действует до</Text>
                  <Text style={styles.metaValue}>
                    {formatDate(access.expires_at)}
                  </Text>
                </View>
                {entitlement ? (
                  <>
                    <View style={styles.metaRow}>
                      <Text style={styles.metaLabel}>Устройства</Text>
                      <Text style={styles.metaValue}>
                        {entitlement.devices_used} из {entitlement.max_devices}
                      </Text>
                    </View>
                    <View style={styles.metaRow}>
                      <Text style={styles.metaLabel}>Это устройство</Text>
                      <Text style={styles.metaValue}>
                        {entitlement.current_device ? "Подключено" : "Не привязано"}
                      </Text>
                    </View>
                  </>
                ) : null}
              </>
            ) : (
              <>
                <Badge label="Закрыт" tone="muted" />
                <Text style={styles.statusTitle}>{blockedTitle}</Text>
                <Text style={styles.statusText}>{blockedText}</Text>
                {access.reason === "device_limit" ? (
                  <Button
                    title="Открыть устройства"
                    variant="secondary"
                    small
                    style={styles.inlineAction}
                    onPress={() => router.replace("/settings")}
                  />
                ) : null}
              </>
            )}
          </Panel>

          {!isBeta ? (
            <>
              <Text style={styles.sectionTitle}>
                {allowed ? "Продлить доступ" : "Активация"}
              </Text>
              <Panel style={styles.codePanel}>
                <Text style={styles.hint}>
                  Код действует один раз. После активации он привязывается к
                  аккаунту и открывает доступ на указанное число устройств.
                </Text>
                <TextField
                  label="Код доступа"
                  value={code}
                  onChangeText={(value) => {
                    setCode(value.toUpperCase());
                    if (formError) setFormError(null);
                  }}
                  error={formError}
                  placeholder="MKT-XXXX-XXXX-XXXX"
                  autoCapitalize="characters"
                  autoCorrect={false}
                  autoComplete="off"
                  mono
                  returnKeyType="done"
                  onSubmitEditing={() => void submitCode()}
                />
                <Button
                  title="Активировать"
                  onPress={() => void submitCode()}
                  loading={activating}
                  disabled={activating}
                  testID="access-activate"
                />
              </Panel>
            </>
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    gap: spacing.xs,
    marginBottom: spacing.lg,
  },
  noticeBlock: {
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  loadingPanel: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  loadingText: {
    fontFamily: fonts.sans,
    fontSize: 13,
    color: colors.muted,
  },
  statusPanel: {
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  statusHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  statusTitle: {
    fontFamily: fonts.sans,
    fontSize: 20,
    lineHeight: 25,
    fontWeight: "700",
    color: colors.ink,
  },
  statusText: {
    fontFamily: fonts.sans,
    fontSize: 13,
    lineHeight: 19,
    color: colors.inkDim,
  },
  divider: {
    marginVertical: spacing.xs,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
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
  inlineAction: {
    alignSelf: "flex-start",
    marginTop: spacing.xs,
  },
  sectionTitle: {
    fontFamily: fonts.mono,
    fontSize: 9,
    letterSpacing: 1.1,
    textTransform: "uppercase",
    color: colors.muted,
    marginBottom: spacing.xs,
  },
  codePanel: {
    gap: spacing.md,
    marginBottom: spacing.lg,
  },
  hint: {
    fontFamily: fonts.sans,
    fontSize: 12,
    lineHeight: 17,
    color: colors.muted,
  },
});
