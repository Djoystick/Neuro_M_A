use aes_gcm::aead::{Aead, Payload};
use aes_gcm::{Aes256Gcm, KeyInit, Nonce};
use argon2::{Algorithm, Argon2, Params, Version};
use base64::Engine;
use serde::{Deserialize, Serialize};

const BACKUP_FORMAT: &str = "marketologai-backup";
const BACKUP_VERSION: u32 = 1;
const BACKUP_AAD: &[u8] = b"marketologai-backup-v1";
const SALT_LEN: usize = 16;
const NONCE_LEN: usize = 12;
const KEY_LEN: usize = 32;
const MIN_PASSWORD_CHARS: usize = 8;
const MAX_BACKUP_BYTES: usize = 64 * 1024 * 1024;
const DEFAULT_M_COST: u32 = 19_456;
const DEFAULT_T_COST: u32 = 2;
const DEFAULT_P_COST: u32 = 1;

#[derive(Debug, Serialize, Deserialize)]
struct BackupEnvelope {
    format: String,
    version: u32,
    kdf: String,
    m_cost: u32,
    t_cost: u32,
    p_cost: u32,
    salt: String,
    nonce: String,
    ciphertext: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct BackupResponse {
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    envelope: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    plaintext: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<BackupError>,
}

#[derive(Debug, Serialize)]
struct BackupError {
    code: String,
    message: String,
}

impl BackupError {
    fn new(code: &str, message: impl Into<String>) -> Self {
        Self {
            code: code.to_string(),
            message: message.into(),
        }
    }
}

fn random_bytes(length: usize) -> Result<Vec<u8>, BackupError> {
    let mut bytes = vec![0u8; length];
    getrandom::getrandom(&mut bytes)
        .map_err(|_| BackupError::new("random_failed", "Не удалось получить случайные данные."))?;
    Ok(bytes)
}

fn derive_key(
    password: &str,
    salt: &[u8],
    m_cost: u32,
    t_cost: u32,
    p_cost: u32,
) -> Result<[u8; KEY_LEN], BackupError> {
    let params = Params::new(m_cost, t_cost, p_cost, Some(KEY_LEN))
        .map_err(|_| BackupError::new("kdf_failed", "Некорректные параметры шифрования."))?;
    let argon = Argon2::new(Algorithm::Argon2id, Version::V0x13, params);
    let mut key = [0u8; KEY_LEN];
    argon
        .hash_password_into(password.as_bytes(), salt, &mut key)
        .map_err(|_| BackupError::new("kdf_failed", "Не удалось получить ключ шифрования."))?;
    Ok(key)
}

/// Encrypts a plaintext backup with a passphrase (Argon2id + AES-256-GCM).
/// Returns JSON `{ok, envelope? , error?}` where envelope is a JSON string.
pub fn encrypt_backup(password: String, plaintext: String) -> String {
    let response = match encrypt_inner(&password, &plaintext) {
        Ok(envelope) => BackupResponse {
            ok: true,
            envelope: Some(envelope),
            plaintext: None,
            error: None,
        },
        Err(error) => BackupResponse {
            ok: false,
            envelope: None,
            plaintext: None,
            error: Some(error),
        },
    };
    serde_json::to_string(&response).unwrap_or_else(|_| {
        "{\"ok\":false,\"error\":{\"code\":\"internal\",\"message\":\"Не удалось зашифровать бэкап\"}}"
            .to_string()
    })
}

/// Decrypts a backup envelope. Returns JSON `{ok, plaintext?, error?}`.
pub fn decrypt_backup(password: String, envelope_json: String) -> String {
    let response = match decrypt_inner(&password, &envelope_json) {
        Ok(plaintext) => BackupResponse {
            ok: true,
            envelope: None,
            plaintext: Some(plaintext),
            error: None,
        },
        Err(error) => BackupResponse {
            ok: false,
            envelope: None,
            plaintext: None,
            error: Some(error),
        },
    };
    serde_json::to_string(&response).unwrap_or_else(|_| {
        "{\"ok\":false,\"error\":{\"code\":\"internal\",\"message\":\"Не удалось прочитать бэкап\"}}"
            .to_string()
    })
}

fn encrypt_inner(password: &str, plaintext: &str) -> Result<String, BackupError> {
    if password.chars().count() < MIN_PASSWORD_CHARS {
        return Err(BackupError::new(
            "weak_password",
            format!("Парольная фраза должна быть не короче {MIN_PASSWORD_CHARS} символов."),
        ));
    }
    if plaintext.len() > MAX_BACKUP_BYTES {
        return Err(BackupError::new(
            "backup_too_large",
            "Данные для резервной копии слишком большие.",
        ));
    }
    let salt = random_bytes(SALT_LEN)?;
    let nonce = random_bytes(NONCE_LEN)?;
    let key = derive_key(password, &salt, DEFAULT_M_COST, DEFAULT_T_COST, DEFAULT_P_COST)?;
    let cipher = Aes256Gcm::new_from_slice(&key)
        .map_err(|_| BackupError::new("cipher_failed", "Не удалось создать шифр."))?;
    let ciphertext = cipher
        .encrypt(
            Nonce::from_slice(&nonce),
            Payload {
                msg: plaintext.as_bytes(),
                aad: BACKUP_AAD,
            },
        )
        .map_err(|_| BackupError::new("encrypt_failed", "Не удалось зашифровать бэкап."))?;
    let engine = base64::engine::general_purpose::STANDARD;
    let envelope = BackupEnvelope {
        format: BACKUP_FORMAT.to_string(),
        version: BACKUP_VERSION,
        kdf: "argon2id".to_string(),
        m_cost: DEFAULT_M_COST,
        t_cost: DEFAULT_T_COST,
        p_cost: DEFAULT_P_COST,
        salt: engine.encode(&salt),
        nonce: engine.encode(&nonce),
        ciphertext: engine.encode(&ciphertext),
    };
    serde_json::to_string(&envelope)
        .map_err(|_| BackupError::new("serialize_failed", "Не удалось сохранить бэкап."))
}

fn decrypt_inner(password: &str, envelope_json: &str) -> Result<String, BackupError> {
    if envelope_json.len() > MAX_BACKUP_BYTES + 1024 * 1024 {
        return Err(BackupError::new(
            "backup_too_large",
            "Файл резервной копии слишком большой.",
        ));
    }
    let envelope: BackupEnvelope = serde_json::from_str(envelope_json).map_err(|_| {
        BackupError::new(
            "invalid_envelope",
            "Файл не похож на резервную копию Маркетолог.AI.",
        )
    })?;
    if envelope.format != BACKUP_FORMAT || envelope.version != BACKUP_VERSION {
        return Err(BackupError::new(
            "unsupported_backup",
            "Версия или формат резервной копии не поддерживается.",
        ));
    }
    if envelope.kdf != "argon2id" {
        return Err(BackupError::new(
            "unsupported_kdf",
            "Неизвестный способ шифрования резервной копии.",
        ));
    }
    if envelope.m_cost < 8_192
        || envelope.m_cost > 65_536
        || envelope.t_cost == 0
        || envelope.t_cost > 4
        || envelope.p_cost == 0
        || envelope.p_cost > 4
    {
        return Err(BackupError::new(
            "invalid_params",
            "Повреждённые параметры резервной копии.",
        ));
    }
    let engine = base64::engine::general_purpose::STANDARD;
    let salt = engine
        .decode(&envelope.salt)
        .map_err(|_| BackupError::new("invalid_envelope", "Повреждённый файл резервной копии."))?;
    let nonce = engine
        .decode(&envelope.nonce)
        .map_err(|_| BackupError::new("invalid_envelope", "Повреждённый файл резервной копии."))?;
    let ciphertext = engine
        .decode(&envelope.ciphertext)
        .map_err(|_| BackupError::new("invalid_envelope", "Повреждённый файл резервной копии."))?;
    if salt.len() != SALT_LEN || nonce.len() != NONCE_LEN || ciphertext.is_empty() {
        return Err(BackupError::new(
            "invalid_envelope",
            "Повреждённый файл резервной копии.",
        ));
    }
    let key = derive_key(
        password,
        &salt,
        envelope.m_cost,
        envelope.t_cost,
        envelope.p_cost,
    )?;
    let cipher = Aes256Gcm::new_from_slice(&key)
        .map_err(|_| BackupError::new("cipher_failed", "Не удалось создать шифр."))?;
    let plaintext = cipher
        .decrypt(
            Nonce::from_slice(&nonce),
            Payload {
                msg: &ciphertext,
                aad: BACKUP_AAD,
            },
        )
        .map_err(|_| {
            BackupError::new(
                "bad_password",
                "Не удалось расшифровать бэкап. Проверьте парольную фразу или файл.",
            )
        })?;
    String::from_utf8(plaintext)
        .map_err(|_| BackupError::new("invalid_payload", "Внутри бэкапа повреждённые данные."))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse(raw: &str) -> serde_json::Value {
        serde_json::from_str(raw).unwrap()
    }

    #[test]
    fn backup_roundtrip_and_wrong_password() {
        let plaintext = "{\"clients\":[{\"name\":\"Кофейня\"}]}";
        let encrypted = parse(&encrypt_backup(
            "correct horse battery".to_string(),
            plaintext.to_string(),
        ));
        assert_eq!(encrypted["ok"], true);
        let envelope = encrypted["envelope"].as_str().unwrap().to_string();
        assert!(envelope.contains("argon2id"));
        assert!(!envelope.contains("Кофейня"));

        let decrypted = parse(&decrypt_backup(
            "correct horse battery".to_string(),
            envelope.clone(),
        ));
        assert_eq!(decrypted["ok"], true);
        assert_eq!(decrypted["plaintext"], plaintext);

        let wrong = parse(&decrypt_backup("wrong password".to_string(), envelope));
        assert_eq!(wrong["ok"], false);
        assert_eq!(wrong["error"]["code"], "bad_password");
    }

    #[test]
    fn backup_rejects_short_password_and_corrupted_file() {
        let weak = parse(&encrypt_backup("123".to_string(), "{}".to_string()));
        assert_eq!(weak["ok"], false);
        assert_eq!(weak["error"]["code"], "weak_password");

        let broken = parse(&decrypt_backup(
            "correct horse battery".to_string(),
            "{not json".to_string(),
        ));
        assert_eq!(broken["ok"], false);
        assert_eq!(broken["error"]["code"], "invalid_envelope");
    }
}
