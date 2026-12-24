import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Redirect, useRouter } from "expo-router";

import { useAuth } from "@/auth/AuthProvider";
import { BackButton } from "@/components/ui/BackButton";
import { Button } from "@/components/ui/Button";
import { LoadingScreen } from "@/components/ui/LoadingScreen";
import { Screen } from "@/components/ui/Screen";
import {
  Badge,
  Heading,
  Kicker,
  Lead,
  Notice,
  Panel,
} from "@/components/ui/Surface";
import { TextField } from "@/components/ui/TextField";
import { ApiError, appApi, errorMessage, isUnauthorizedError } from "@/lib/api";
import { colors, fonts, spacing } from "@/theme";
import { TourTarget } from "@/tour/TourTarget";

export default function RecoveryCodesScreen() {
  const router = useRouter();
  const { status, token, handleUnauthorized } = useAuth();
  const [remaining, setRemaining] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [newCodes, setNewCodes] = useState<string[]>([]);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setLoadError(null);
    try {
      const result = await appApi.recoveryCodesStatus(token);
      setRemaining(result.remaining);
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
    void load();
  }, [load]);

  if (status === "loading") return <LoadingScreen label="Проверяем вход" />;
  if (status === "signedOut") return <Redirect href="/login" />;

  const rotate = async () => {
    if (busy || !token) return;
    if (!password) {
      setFormError("Введите пароль от аккаунта");
      return;
    }
    setBusy(true);
    setFormError(null);
    setNotice(null);
    try {
      const result = await appApi.rotateRecoveryCodes(token, password);
      setNewCodes(result.recovery_codes);
      setRemaining(result.remaining);
      setPassword("");
      setNotice("Новые коды выпущены. Старые коды больше не действуют.");
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === "invalid_current_password") {
        setFormError("Неверный пароль");
        return;
      }
      if (isUnauthorizedError(cause)) {
        await handleUnauthorized();
        return;
      }
      setFormError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  const confirmRotate = () => {
    if (busy) return;
    if (!password) {
      setFormError("Введите пароль от аккаунта");
      return;
    }
    Alert.alert(
      "Выпустить новые коды?",
      "Все старые коды восстановления перестанут работать. Новые 8 кодов будут показаны один раз.",
      [
        { text: "Отмена", style: "cancel" },
        {
          text: "Выпустить",
          style: "destructive",
          onPress: () => void rotate(),
        },
      ],
    );
  };

  if (newCodes.length > 0) {
    return (
      <Screen
        footer={
          <Button
            title="Я сохранил новые коды"
            onPress={() => {
              setNewCodes([]);
              router.back();
            }}
            testID="recovery-codes-continue"
          />
        }
      >
        <BackButton
          label="Назад"
          onPress={() => {
            setNewCodes([]);
            router.back();
          }}
        />

        <TourTarget id="recovery-header">
          <View style={styles.header}>
            <Kicker>Коды восстановления</Kicker>
            <Heading>Сохраните новые коды</Heading>
            <Lead>
              Они показываются один раз. Если забыть пароль, вход вернёт один
              из этих кодов.
            </Lead>
          </View>
        </TourTarget>

        <Notice tone="warning" title="Старые коды больше не действуют">
          Перепишите или сфотографируйте коды. Повторно мы их не покажем.
        </Notice>

        <Panel>
          <Text style={styles.codesMeta}>
            {newCodes.length} кодов · каждый одноразовый
          </Text>
          <View style={styles.codesGrid}>
            {newCodes.map((code) => (
              <View key={code} style={styles.codeBox}>
                <Text style={styles.codeText} selectable>
                  {code}
                </Text>
              </View>
            ))}
          </View>
        </Panel>
      </Screen>
    );
  }

  return (
    <Screen>
      <BackButton
        label="Назад"
        onPress={() => {
          if (router.canGoBack()) router.back();
          else router.replace("/settings");
        }}
      />

      <TourTarget id="recovery-header">
        <View style={styles.header}>
          <Kicker>Безопасность</Kicker>
          <Heading>Коды восстановления</Heading>
          <Lead>
            Одноразовые коды помогут вернуть вход, если забыть пароль. Каждый
            код работает один раз.
          </Lead>
        </View>
      </TourTarget>

      {notice ? <Notice tone="success">{notice}</Notice> : null}
      {formError ? <Notice tone="danger">{formError}</Notice> : null}
      {loadError ? (
        <View style={styles.noticeBlock}>
          <Notice tone="danger">{loadError}</Notice>
          <Button
            title="Повторить"
            variant="secondary"
            small
            onPress={() => void load()}
          />
        </View>
      ) : null}

      <Panel style={styles.panel}>
        {loading && remaining === null ? (
          <View style={styles.loadingRow}>
            <ActivityIndicator color={colors.accent} size="small" />
            <Text style={styles.hint}>Проверяем коды…</Text>
          </View>
        ) : remaining !== null ? (
          <>
            <View style={styles.rowBetween}>
              <Text style={styles.body}>Осталось кодов</Text>
              <Badge
                label={`${remaining} из 8`}
                tone={remaining > 0 ? "success" : "muted"}
              />
            </View>
            <Text style={styles.hint}>
              {remaining > 0
                ? "Использованный код исчезает. Если коды потеряны или могли попасть к другому человеку, выпустите новые."
                : "Свободных кодов не осталось. Выпустите новые, пока есть доступ к аккаунту."}
            </Text>
          </>
        ) : null}
        <Text style={styles.hint}>
          Как использовать: на экране входа нажмите «Забыли пароль?», введите
          логин, один из кодов и новый пароль. Все устройства будут отключены, а
          вход выполнится заново.
        </Text>
      </Panel>

      <Panel style={styles.panel}>
        <Text style={styles.body}>Выпустить новые коды</Text>
        <Text style={styles.hint}>
          Для безопасности подтвердите пароль от аккаунта. Старые коды сразу
          перестанут работать.
        </Text>
        <TextField
          label="Пароль от аккаунта"
          value={password}
          onChangeText={(value) => {
            setPassword(value);
            if (formError) setFormError(null);
          }}
          placeholder="Текущий пароль"
          secureTextEntry
          autoCapitalize="none"
          autoComplete="current-password"
          textContentType="password"
          editable={!busy}
          onSubmitEditing={confirmRotate}
          testID="recovery-codes-password"
        />
        <Button
          title="Выпустить новые коды"
          variant="secondary"
          small
          onPress={confirmRotate}
          loading={busy}
          disabled={busy || !password}
          testID="recovery-codes-rotate"
        />
      </Panel>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  panel: {
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  loadingRow: {
    flexDirection: "row",
    alignItems: "center",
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
    fontSize: 14,
    fontWeight: "600",
    color: colors.ink,
  },
  hint: {
    fontFamily: fonts.sans,
    fontSize: 12,
    lineHeight: 17,
    color: colors.muted,
  },
  noticeBlock: {
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  codesMeta: {
    fontFamily: fonts.mono,
    fontSize: 9,
    letterSpacing: 1,
    textTransform: "uppercase",
    color: colors.muted,
    marginBottom: spacing.sm,
  },
  codesGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  codeBox: {
    width: "48%",
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 4,
    backgroundColor: colors.panel2,
    paddingVertical: 8,
    paddingHorizontal: spacing.sm,
    alignItems: "center",
  },
  codeText: {
    fontFamily: fonts.mono,
    fontSize: 12,
    letterSpacing: 0.6,
    color: colors.ink,
  },
});
