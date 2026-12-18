import { requireNativeModule } from "expo-modules-core";

type NativeRustCore = {
  coreVersion(): string;
  parseDocument(fileName: string, data: Uint8Array): Promise<string>;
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

/**
 * Runs the Rust document parser locally. Returns the raw JSON response
 * `{ok, document?, error?}`; the caller validates and maps it.
 */
export async function parseDocumentJson(
  fileName: string,
  data: Uint8Array,
): Promise<string> {
  if (!nativeModule) {
    throw new Error(
      "Импорт документов доступен в приложении на Android. В веб-предпросмотре парсер недоступен.",
    );
  }
  return nativeModule.parseDocument(fileName, data);
}
