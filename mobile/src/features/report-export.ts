import { Platform } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";

import {
  decryptBackupJson,
  encryptBackupJson,
  exportReportJson,
} from "@/lib/rust-core";
import {
  decodeBase64,
  ReportExportError,
  type ReportExportFormat,
  type ReportExportPayload,
} from "./export-utils";

export {
  buildReportPayload,
  decodeBase64,
  exportErrorMessage,
  REPORT_EXPORT_FORMATS,
  reportDateLabel,
  ReportExportError,
  type ReportExportFormat,
  type ReportExportPayload,
} from "./export-utils";

type RustExportResponse =
  | {
      ok: true;
      format: ReportExportFormat;
      mime: string;
      fileName: string;
      base64: string;
      bytes: number;
    }
  | { ok: false; error?: { code?: string; message?: string } };

type RustBackupResponse =
  | { ok: true; envelope: string }
  | { ok: true; plaintext: string }
  | { ok: false; error?: { code?: string; message?: string } };

function requireNativePlatform(): void {
  if (Platform.OS === "web") {
    throw new ReportExportError(
      "Экспорт и резервные копии работают в приложении на Android. В веб-предпросмотре недоступны.",
    );
  }
}

function parseJson<T>(raw: string, errorMessage: string): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new ReportExportError(errorMessage);
  }
}

export async function generateReportFile(
  format: ReportExportFormat,
  payload: ReportExportPayload,
): Promise<{ uri: string; fileName: string; mimeType: string; bytes: number }> {
  requireNativePlatform();
  const raw = await exportReportJson(
    format,
    JSON.stringify(format === "json" || !payload.document ? payload : { ...payload, document: undefined }),
  );
  const response = parseJson<RustExportResponse>(
    raw,
    "Ядро вернуло некорректный ответ экспорта",
  );
  if (!response.ok) {
    throw new ReportExportError(
      response.error?.message || "Не удалось сформировать файл отчёта",
    );
  }
  const bytes = decodeBase64(response.base64);
  const file = new File(Paths.cache, response.fileName);
  if (file.exists) file.delete();
  file.create({ overwrite: true });
  await file.write(bytes);
  return {
    uri: file.uri,
    fileName: response.fileName,
    mimeType: response.mime,
    bytes: bytes.length,
  };
}

export async function shareReportFile(
  format: ReportExportFormat,
  payload: ReportExportPayload,
): Promise<{ fileName: string; bytes: number }> {
  const generated = await generateReportFile(format, payload);
  const available = await Sharing.isAvailableAsync();
  if (!available) {
    throw new ReportExportError("Системное меню «Поделиться» недоступно на устройстве");
  }
  await Sharing.shareAsync(generated.uri, {
    mimeType: generated.mimeType,
    dialogTitle: `Отчёт: ${payload.title}`,
  });
  return { fileName: generated.fileName, bytes: generated.bytes };
}

export async function encryptBackupWithPassphrase(
  passphrase: string,
  plaintext: string,
): Promise<string> {
  requireNativePlatform();
  const raw = await encryptBackupJson(passphrase, plaintext);
  const response = parseJson<RustBackupResponse>(
    raw,
    "Ядро вернуло некорректный ответ шифрования",
  );
  if (!response.ok || !("envelope" in response)) {
    throw new ReportExportError(
      ("error" in response && response.error?.message) ||
        "Не удалось зашифровать резервную копию",
    );
  }
  return response.envelope;
}

export async function decryptBackupWithPassphrase(
  passphrase: string,
  envelope: string,
): Promise<string> {
  requireNativePlatform();
  const raw = await decryptBackupJson(passphrase, envelope);
  const response = parseJson<RustBackupResponse>(
    raw,
    "Ядро вернуло некорректный ответ расшифровки",
  );
  if (!response.ok || !("plaintext" in response)) {
    throw new ReportExportError(
      ("error" in response && response.error?.message) ||
        "Не удалось расшифровать резервную копию",
    );
  }
  return response.plaintext;
}

function backupFileStamp(now = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
}

export async function shareEncryptedBackup(envelope: string): Promise<{ fileName: string }> {
  requireNativePlatform();
  const fileName = `marketologai-backup-${backupFileStamp()}.json`;
  const file = new File(Paths.cache, fileName);
  if (file.exists) file.delete();
  file.create({ overwrite: true });
  await file.write(envelope);
  const available = await Sharing.isAvailableAsync();
  if (!available) {
    throw new ReportExportError("Системное меню «Поделиться» недоступно на устройстве");
  }
  await Sharing.shareAsync(file.uri, {
    mimeType: "application/json",
    dialogTitle: "Зашифрованная резервная копия",
  });
  return { fileName };
}

export async function pickBackupFileText(): Promise<string | null> {
  requireNativePlatform();
  const result = await DocumentPicker.getDocumentAsync({
    type: "*/*",
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (result.canceled || !result.assets || result.assets.length === 0) {
    return null;
  }
  const file = new File(result.assets[0].uri);
  return file.text();
}
