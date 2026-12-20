//! Secure storage for the operator seed and server settings.
//!
//! The service name is the Tauri `identifier` from `tauri.conf.json`, passed
//! in by the caller; it is never repeated as a literal in Rust.
//!
//! | Build | Backend |
//! |---|---|
//! | desktop release | [`native::NativeKeyStore`] (Secret Service / Keychain / Credential Manager) |
//! | desktop debug | same, or [`file::FileKeyStore`] when `ARBITER_OPERATOR_DEV_KEYSTORE` is set |
//! | Android / iOS | [`native::NativeKeyStore`] behind [`mobile::BiometricGate`] |
//! | tests | [`file::FileKeyStore`] |
//!
//! All methods block (D-Bus, Keychain, JNI); call them from
//! `spawn_blocking`.

#[cfg(any(test, debug_assertions))]
pub mod file;
#[cfg(mobile)]
pub mod mobile;
pub mod native;

use crate::{dto::KeyStoreKind, error::KeyStoreError};

use std::sync::Arc;
use zeroize::Zeroizing;

/// Entries the app keeps. Names are versioned so a format change can migrate.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum StoreEntry {
    /// 32-byte ML-DSA-87 seed. Gated by biometrics on mobile.
    OperatorSeed,
    /// Encoded ML-DSA-87 public key, so `identity_status` never touches the
    /// seed (no biometric prompt just to show a fingerprint).
    OperatorPublicKey,
    /// JSON `{host, port, ca_cert_der_b64}`.
    Server,
    /// Unused bootstrap token (UTF-8); deleted after the first successful
    /// authentication that used it.
    BootstrapToken,
}

impl StoreEntry {
    /// Account/user name of the entry within the service.
    pub const fn name(self) -> &'static str {
        match self {
            Self::OperatorSeed => "operator-identity-v1",
            Self::OperatorPublicKey => "operator-pubkey-v1",
            Self::Server => "server-v1",
            Self::BootstrapToken => "bootstrap-token-v1",
        }
    }
}

/// A secret store. Values are opaque bytes; reads come back zeroizing.
pub trait KeyStore: Send + Sync + 'static {
    /// Which backend this is (shown in the UI).
    fn kind(&self) -> KeyStoreKind;
    /// Reads an entry; `Ok(None)` if it does not exist.
    fn get(&self, entry: StoreEntry) -> Result<Option<Zeroizing<Vec<u8>>>, KeyStoreError>;
    /// Creates or replaces an entry.
    fn set(&self, entry: StoreEntry, value: &[u8]) -> Result<(), KeyStoreError>;
    /// Deletes an entry; deleting a missing entry succeeds.
    fn delete(&self, entry: StoreEntry) -> Result<(), KeyStoreError>;
}

/// Environment variable that selects [`file::FileKeyStore`] in debug builds.
#[cfg(debug_assertions)]
pub const DEV_KEYSTORE_ENV: &str = "ARBITER_OPERATOR_DEV_KEYSTORE";

/// The store for this platform and build. `service` is the Tauri identifier.
///
/// Debug builds use a plain file instead when `ARBITER_OPERATOR_DEV_KEYSTORE`
/// names a path. Release builds do not contain the file store at all.
pub fn desktop_store(service: &str) -> Arc<dyn KeyStore> {
    #[cfg(debug_assertions)]
    if let Some(path) = std::env::var_os(DEV_KEYSTORE_ENV) {
        tracing::warn!(
            path = %std::path::Path::new(&path).display(),
            "using the plain-file DEV key store; never use this with real keys"
        );
        return Arc::new(file::FileKeyStore::new(path.into()));
    }
    Arc::new(native::NativeKeyStore::new(service))
}
