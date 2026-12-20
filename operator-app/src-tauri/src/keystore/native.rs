//! Platform credential stores through `keyring-core` (the keyring 4.x
//! ecosystem):
//!
//! * Linux/BSD: Secret Service over zbus (GNOME Keyring, `KWallet`, `KeePassXC`).
//!   No provider → [`KeyStoreError::Unavailable`]; there is no silent fallback.
//! * macOS: login keychain.
//! * Windows: Credential Manager (2560-byte blob limit → `TooLarge`).
//! * iOS: data-protection keychain (this-device-only).
//! * Android: Keystore-wrapped `SharedPreferences`.
//!
//! The platform store is opened lazily on first use (opening the Secret
//! Service talks to D-Bus), from whatever blocking thread calls first.

use super::{KeyStore, StoreEntry};
use crate::{dto::KeyStoreKind, error::KeyStoreError};

use keyring_core::{CredentialStore, Entry, Error as KeyringError};
use std::sync::{Arc, OnceLock};
use zeroize::Zeroizing;

/// OS-backed [`KeyStore`].
pub struct NativeKeyStore {
    service: String,
    store: OnceLock<Result<Arc<CredentialStore>, String>>,
}

impl std::fmt::Debug for NativeKeyStore {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("NativeKeyStore")
            .field("service", &self.service)
            .field("kind", &Self::KIND)
            .finish()
    }
}

impl NativeKeyStore {
    /// Kind of the platform store compiled into this binary.
    pub const KIND: KeyStoreKind = if cfg!(target_os = "android") {
        KeyStoreKind::AndroidKeystore
    } else if cfg!(target_os = "ios") {
        KeyStoreKind::IosKeychain
    } else if cfg!(target_os = "macos") {
        KeyStoreKind::OsKeychain
    } else if cfg!(target_os = "windows") {
        KeyStoreKind::WindowsCredentialManager
    } else {
        KeyStoreKind::SecretService
    };

    /// A store whose entries live under `service`.
    pub fn new(service: &str) -> Self {
        Self {
            service: service.to_owned(),
            store: OnceLock::new(),
        }
    }

    fn entry(&self, entry: StoreEntry) -> Result<Entry, KeyStoreError> {
        let store = self
            .store
            .get_or_init(open_platform_store)
            .as_ref()
            .map_err(|detail| KeyStoreError::Unavailable {
                detail: detail.clone(),
            })?;
        Entry::new_in_store(store, &self.service, entry.name()).map_err(|e| map_error(entry, e))
    }
}

fn open_platform_store() -> Result<Arc<CredentialStore>, String> {
    #[cfg(all(
        unix,
        not(any(target_os = "macos", target_os = "ios", target_os = "android"))
    ))]
    let opened = zbus_secret_service_keyring_store::Store::new();
    #[cfg(target_os = "macos")]
    let opened = apple_native_keyring_store::keychain::Store::new();
    #[cfg(target_os = "ios")]
    let opened = apple_native_keyring_store::protected::Store::new();
    #[cfg(target_os = "windows")]
    let opened = windows_native_keyring_store::Store::new();
    #[cfg(target_os = "android")]
    let opened = android_native_keyring_store::Store::new();

    match opened {
        Ok(store) => {
            let store: Arc<CredentialStore> = store;
            Ok(store)
        }
        Err(error) => {
            tracing::warn!(%error, "platform credential store unavailable");
            Err(error.to_string())
        }
    }
}

fn map_error(entry: StoreEntry, error: KeyringError) -> KeyStoreError {
    match error {
        KeyringError::NoStorageAccess(e) => {
            tracing::warn!(entry = entry.name(), error = %e, "credential store refused access");
            KeyStoreError::AccessDenied
        }
        KeyringError::BadEncoding(_)
        | KeyringError::BadDataFormat(..)
        | KeyringError::Ambiguous(_) => KeyStoreError::Corrupt {
            entry: entry.name().to_owned(),
        },
        KeyringError::TooLong(..) => KeyStoreError::TooLarge {
            entry: entry.name().to_owned(),
        },
        other => KeyStoreError::Unavailable {
            detail: other.to_string(),
        },
    }
}

impl KeyStore for NativeKeyStore {
    fn kind(&self) -> KeyStoreKind {
        Self::KIND
    }

    fn get(&self, entry: StoreEntry) -> Result<Option<Zeroizing<Vec<u8>>>, KeyStoreError> {
        match self.entry(entry)?.get_secret() {
            Ok(secret) => Ok(Some(Zeroizing::new(secret))),
            Err(KeyringError::NoEntry) => Ok(None),
            Err(error) => Err(map_error(entry, error)),
        }
    }

    fn set(&self, entry: StoreEntry, value: &[u8]) -> Result<(), KeyStoreError> {
        self.entry(entry)?
            .set_secret(value)
            .map_err(|e| map_error(entry, e))
    }

    fn delete(&self, entry: StoreEntry) -> Result<(), KeyStoreError> {
        match self.entry(entry)?.delete_credential() {
            Ok(()) | Err(KeyringError::NoEntry) => Ok(()),
            Err(error) => Err(map_error(entry, error)),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keyring_errors_map_to_typed_store_errors() {
        assert_eq!(
            map_error(
                StoreEntry::Server,
                KeyringError::TooLong("secret".to_owned(), 2560)
            ),
            KeyStoreError::TooLarge {
                entry: "server-v1".to_owned()
            },
            "too long"
        );
        assert_eq!(
            map_error(
                StoreEntry::OperatorSeed,
                KeyringError::BadEncoding(vec![0xff])
            ),
            KeyStoreError::Corrupt {
                entry: "operator-identity-v1".to_owned()
            },
            "bad encoding"
        );
        assert!(
            matches!(
                map_error(StoreEntry::Server, KeyringError::NoDefaultStore),
                KeyStoreError::Unavailable { .. }
            ),
            "no store"
        );
    }
}
