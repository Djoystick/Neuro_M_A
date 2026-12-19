mod backup;
mod document;
mod export;
mod pdf;

uniffi::setup_scaffolding!();

/// Generates a report file (HTML/PDF/DOCX/XLSX/JSON) and returns base64 JSON.
#[uniffi::export]
pub fn export_report(format: String, payload_json: String) -> String {
    export::export_report(format, payload_json)
}

/// Encrypts a JSON backup with a passphrase and returns a JSON envelope response.
#[uniffi::export]
pub fn encrypt_backup(password: String, plaintext: String) -> String {
    backup::encrypt_backup(password, plaintext)
}

/// Decrypts a backup envelope with a passphrase.
#[uniffi::export]
pub fn decrypt_backup(password: String, envelope_json: String) -> String {
    backup::decrypt_backup(password, envelope_json)
}

/// Parses an imported HTML/DOCX/XLSX file into a normalized JSON document.
#[uniffi::export]
pub fn parse_document(file_name: String, data: Vec<u8>) -> String {
    document::parse_document_json(&file_name, &data)
}

/// Version of the local document/export core.
#[uniffi::export]
pub fn core_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

/// P0 smoke check: proves the native core is loadable and callable.
#[uniffi::export]
pub fn probe() -> String {
    format!("marketologai-core {} ok", core_version())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn core_version_is_reported() {
        assert_eq!(core_version(), "0.1.0");
    }

    #[test]
    fn probe_mentions_core_and_ok() {
        let value = probe();
        assert!(value.contains("marketologai-core 0.1.0"));
        assert!(value.ends_with(" ok"));
    }
}
