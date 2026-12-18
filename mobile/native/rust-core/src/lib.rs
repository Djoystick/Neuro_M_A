mod document;

uniffi::setup_scaffolding!();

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
