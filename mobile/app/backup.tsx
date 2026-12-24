import React, { useState } from "react";
import { Alert, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";

import { BackButton } from "@/components/ui/BackButton";
import { Button } from "@/components/ui/Button";
import { Screen } from "@/components/ui/Screen";
import {
  Heading,
  Kicker,
  Lead,
  Notice,
  Panel,
} from "@/components/ui/Surface";
import { TextField } from "@/components/ui/TextField";
import { useLocalData } from "@/db/LocalDataProvider";
import type { LocalBackupData } from "@/db/types";
import {
  backupErrorMessage,
  backupSummary,
  parseBackupData,
  validateBackupPassphrase,
} from "@/features/backup";
import {
  decryptBackupWithPassphrase,
  encryptBackupWithPassphrase,
  exportErrorMessage,
  pickBackupFileText,
  shareEncryptedBackup,
} from "@/features/report-export";
import { colors, fonts, spacing } from "@/theme";

export default function BackupScreen() {
  const router = useRouter();
  const { exportBackupData, restoreBackupData } = useLocalData();

  const [createPass, setCreatePass] = useState("");
  const [createConfirm, setCreateConfirm] = useState("");
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createNotice, setCreateNotice] = useState<string | null>(null);

  const [restorePass, setRestorePass] = useState("");
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [restoreNotice, setRestoreNotice] = useState<string | null>(null);

  const createBackup = async () => {
    if (createBusy) return;
    setCreateError(null);
    setCreateNotice(null);
    const passError = validateBackupPassphrase(createPass);
    if (passError) {
      setCreateError(passError);
      return;
    }
    if (createPass !== createConfirm) {
      setCreateError("Парольные фразы не совпадают");
      return;
    }
    setCreateBusy(true);
    try {
      const data = await exportBackupData();
      const summary = backupSummary(data);
      const plaintext = JSON.stringify(data);
      const envelope = await encryptBackupWithPassphrase(createPass, plaintext);
      const file = await shareEncryptedBackup(envelope);
      setCreateNotice(
        `Копия зашифрована и передана в меню «Поделиться»: ${file.fileName}. ` +
          `Клиентов: ${summary.clients}, прогонов: ${summary.runs}, отчётов: ${summary.reports}.`,
      );
      setCreatePass("");
      setCreateConfirm("");
    } catch (cause) {
      setCreateError(exportErrorMessage(cause));
    } finally {
      setCreateBusy(false);
    }
  };

  const applyRestore = async (
    data: LocalBackupData,
    summary: ReturnType<typeof backupSummary>,
  ) => {
    setRestoreBusy(true);
    setRestoreError(null);
    setRestoreNotice(null);
    try {
      await restoreBackupData(data);
      setRestoreNotice(
        `Данные восстановлены. Клиентов: ${summary.clients}, прогонов: ${summary.runs}, отчётов: ${summary.reports}.`,
      );
      setRestorePass("");
    } catch (cause) {
      setRestoreError(backupErrorMessage(cause));
    } finally {
      setRestoreBusy(false);
    }
  };

  const restoreBackup = async () => {
    if (restoreBusy) return;
    setRestoreError(null);
    setRestoreNotice(null);
    const passError = validateBackupPassphrase(restorePass);
    if (passError) {
      setRestoreError(passError);
      return;
    }
    setRestoreBusy(true);
    try {
      const envelope = await pickBackupFileText();
      if (envelope === null) return;
      if (!envelope.trim()) {
        throw new Error("Выбранный файл пустой");
      }
      const plaintext = await decryptBackupWithPassphrase(
        restorePass,
        envelope.trim(),
      );
      let parsed: unknown;
      try {
        parsed = JSON.parse(plaintext);
      } catch {
        throw new Error("Внутри резервной копии повреждён JSON");
      }
      const data = parseBackupData(parsed);
      const summary = backupSummary(data);
      setRestoreBusy(false);
      Alert.alert(
        "Восстановить резервную копию?",
        `Текущие клиенты, досье, прогоны и отчёты на этом телефоне будут заменены.\n\n` +
          `В копии: клиентов — ${summary.clients}, проектов — ${summary.projects}, ` +
          `документов — ${summary.documents}, прогонов — ${summary.runs}, отчётов — ${summary.reports}.`,
        [
          { text: "Отмена", style: "cancel" },
          {
            text: "Восстановить",
            style: "destructive",
            onPress: () => void applyRestore(data, summary),
          },
        ],
      );
    } catch (cause) {
      setRestoreError(exportErrorMessage(cause));
    } finally {
      setRestoreBusy(false);
    }
  };

  return (
    <Screen>
      <BackButton label="Настройки" onPress={() => router.back()} />

      <View style={styles.header}>
        <Kicker>Резервная копия</Kicker>
        <Heading>Перенос данных</Heading>
        <Lead>
          Один зашифрованный файл со всеми клиентами, досье, прогонами и
          отчётами. Парольная фраза не сохраняется и не покидает телефон.
        </Lead>
      </View>

      <Text style={styles.sectionTitle}>Создать копию</Text>
      <Panel style={styles.panel}>
        <Text style={styles.body}>
          Файл шифруется на устройстве (Argon2id + AES-256-GCM). После создания
          откроется меню «Поделиться» — отправьте файл в мессенджер или
          сохраните в «Файлы».
        </Text>
        {createError ? <Notice tone="danger">{createError}</Notice> : null}
        {createNotice ? <Notice tone="success">{createNotice}</Notice> : null}
        <TextField
          label="Парольная фраза"
          value={createPass}
          onChangeText={(value) => {
            setCreatePass(value);
            if (createError) setCreateError(null);
          }}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          hint="Минимум 8 символов. Запомните её — восстановить пароль нельзя."
          placeholder="Придумайте парольную фразу"
          testID="backup-create-pass"
        />
        <TextField
          label="Повторите"
          value={createConfirm}
          onChangeText={(value) => {
            setCreateConfirm(value);
            if (createError) setCreateError(null);
          }}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="Ещё раз"
          testID="backup-create-confirm"
        />
        <Button
          title={createBusy ? "Шифруем…" : "Создать и поделиться"}
          onPress={() => void createBackup()}
          loading={createBusy}
          disabled={createBusy}
          testID="backup-create"
          tourId="backup-create"
        />
      </Panel>

      <Text style={styles.sectionTitle}>Восстановить из копии</Text>
      <Panel style={styles.panel}>
        <Text style={styles.body}>
          Выберите зашифрованный файл, созданный этим приложением, и введите
          парольную фразу. Текущие локальные данные будут заменены после
          подтверждения.
        </Text>
        {restoreError ? <Notice tone="danger">{restoreError}</Notice> : null}
        {restoreNotice ? <Notice tone="success">{restoreNotice}</Notice> : null}
        <TextField
          label="Парольная фраза от копии"
          value={restorePass}
          onChangeText={(value) => {
            setRestorePass(value);
            if (restoreError) setRestoreError(null);
          }}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="Введите парольную фразу"
          testID="backup-restore-pass"
        />
        <Button
          title={restoreBusy ? "Проверяем…" : "Выбрать файл и восстановить"}
          variant="secondary"
          onPress={() => void restoreBackup()}
          loading={restoreBusy}
          disabled={restoreBusy}
          testID="backup-restore"
        />
      </Panel>

      <Notice tone="warning" title="Пароль не хранится в приложении">
        Без парольной фразы файл расшифровать невозможно. Если забыть фразу,
        восстановить данные из этой копии нельзя.
      </Notice>
    </Screen>
  );
}

const styles = StyleSheet.create({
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
    marginTop: spacing.md,
    marginBottom: spacing.sm,
  },
  panel: {
    gap: spacing.md,
  },
  body: {
    fontFamily: fonts.sans,
    fontSize: 13,
    lineHeight: 19,
    color: colors.inkDim,
  },
});
