import { requireNativeModule } from "expo-modules-core";

type NativeRustCore = {
  coreVersion(): string;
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
