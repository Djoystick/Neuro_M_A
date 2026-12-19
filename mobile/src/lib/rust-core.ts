import { requireNativeModule } from "expo-modules-core";

type NativeRustCore = {
  coreVersion(): string;
  parseDocument(fileName: string, data: Uint8Array): Promise<string>;
  exportReport(format: string, payloadJson: string): Promise<string>;
  encryptBackup(password: string, plaintext: string): Promise<string>;
  decryptBackup(password: string, envelopeJson: string): Promise<string>;
};

let nativeModule: NativeRustCore | null = null;

try {
  nativeModule = requireNativeModule<NativeRustCore>("RustCore");
} catch {
  nativeModule = null;
}

/**
 * Returns the Rust core version on Android, or null where the native
 * module is not available (web preview / unit tests).
 */
export function coreVersion(): string | null {
  if (!nativeModule) {
    return null;
  }
  try {
    return nativeModule.coreVersion();
  } catch {
    return null;
  }
}

function requireNative(): NativeRustCore {
  if (!nativeModule) {
    throw new Error(
      "Функция доступна в приложении на Android. В веб-предпросмотре локальное ядро недоступно.",
    );
  }
  return nativeModule;
}

/**
 * Runs the Rust document parser locally. Returns the raw JSON response
 * `{ok, document?, error?}`; the caller validates and maps it.
 */
export async function parseDocumentJson(
  fileName: string,
  data: Uint8Array,
): Promise<string> {
  return requireNative().parseDocument(fileName, data);
}

/** Generates a report file in Rust and returns raw JSON response. */
export async function exportReportJson(
  format: string,
  payloadJson: string,
): Promise<string> {
  return requireNative().exportReport(format, payloadJson);
}

/** Encrypts a backup with a passphrase and returns raw JSON response. */
export async function encryptBackupJson(
  password: string,
  plaintext: string,
): Promise<string> {
  return requireNative().encryptBackup(password, plaintext);
}

/** Decrypts a backup with a passphrase and returns raw JSON response. */
export async function decryptBackupJson(
  password: string,
  envelopeJson: string,
): Promise<string> {
  return requireNative().decryptBackup(password, envelopeJson);
}
