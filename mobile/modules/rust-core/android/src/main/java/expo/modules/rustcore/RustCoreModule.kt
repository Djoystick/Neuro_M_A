package expo.modules.rustcore

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class RustCoreModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("RustCore")

    OnCreate {
      // JNA ищет libjnidispatch.so и libmarketologai_core.so в nativeLibraryDir APK.
      val nativeDir = appContext.reactContext?.applicationInfo?.nativeLibraryDir
      if (!nativeDir.isNullOrEmpty()) {
        System.setProperty("jna.library.path", nativeDir)
        System.setProperty("jna.boot.library.path", nativeDir)
      }
    }

      Function("coreVersion") {
        uniffi.marketologai_core.coreVersion()
      }
      AsyncFunction("parseDocument") { fileName: String, data: ByteArray ->
        uniffi.marketologai_core.parseDocument(fileName, data)
      }
      AsyncFunction("exportReport") { format: String, payloadJson: String ->
        uniffi.marketologai_core.exportReport(format, payloadJson)
      }
      AsyncFunction("encryptBackup") { password: String, plaintext: String ->
        uniffi.marketologai_core.encryptBackup(password, plaintext)
      }
      AsyncFunction("decryptBackup") { password: String, envelopeJson: String ->
        uniffi.marketologai_core.decryptBackup(password, envelopeJson)
      }
  }
}
