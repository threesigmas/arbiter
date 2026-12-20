//! Android / iOS: the native store behind a biometric gate.
//!
//! **Untested**: this module is compiled only for `cfg(mobile)` targets and
//! has never been built or run (no Android SDK / Xcode in the development
//! environment). What it is meant to do:
//!
//! * every read of [`StoreEntry::OperatorSeed`] first calls
//!   `tauri-plugin-biometric`'s `authenticate` (Face ID / Touch ID / Android
//!   `BiometricPrompt`, device credential allowed as fallback); the seed is
//!   only read from the store after the prompt succeeds;
//! * every other entry (public key, server, token) is read without a prompt;
//! * writes and deletes are not gated (creating an identity happens right
//!   after the user asked for it).
//!
//! The prompt is a UI gate only. Binding the seed cryptographically to user
//! presence (Keystore `setUserAuthenticationRequired`,
//! `kSecAccessControlBiometryCurrentSet`) needs a custom plugin.

use super::{KeyStore, StoreEntry, native::NativeKeyStore};
use crate::{dto::KeyStoreKind, error::KeyStoreError};

use tauri::{AppHandle, Runtime};
use tauri_plugin_biometric::{AuthOptions, BiometricExt as _};
use zeroize::Zeroizing;

/// [`NativeKeyStore`] whose seed reads require biometric authentication.
pub struct BiometricGate<R: Runtime> {
    app: AppHandle<R>,
    inner: NativeKeyStore,
}

impl<R: Runtime> BiometricGate<R> {
    /// Gates `inner` with the biometric plugin registered on `app`.
    pub const fn new(app: AppHandle<R>, inner: NativeKeyStore) -> Self {
        Self { app, inner }
    }

    fn authenticate(&self) -> Result<(), KeyStoreError> {
        let biometric = self.app.biometric();
        let status = biometric.status().map_err(|e| KeyStoreError::Unavailable {
            detail: e.to_string(),
        })?;
        if !status.is_available {
            return Err(KeyStoreError::BiometricUnavailable);
        }
        biometric
            .authenticate(
                "Unlock your Arbiter operator key".to_owned(),
                AuthOptions {
                    allow_device_credential: true,
                    title: Some("Arbiter".to_owned()),
                    subtitle: Some("Unlock your operator key".to_owned()),
                    ..AuthOptions::default()
                },
            )
            .map_err(|error| {
                tracing::info!(%error, "biometric prompt did not succeed");
                KeyStoreError::BiometricCancelled
            })
    }
}

impl<R: Runtime> KeyStore for BiometricGate<R> {
    fn kind(&self) -> KeyStoreKind {
        self.inner.kind()
    }

    fn get(&self, entry: StoreEntry) -> Result<Option<Zeroizing<Vec<u8>>>, KeyStoreError> {
        if entry == StoreEntry::OperatorSeed {
            self.authenticate()?;
        }
        self.inner.get(entry)
    }

    fn set(&self, entry: StoreEntry, value: &[u8]) -> Result<(), KeyStoreError> {
        self.inner.set(entry, value)
    }

    fn delete(&self, entry: StoreEntry) -> Result<(), KeyStoreError> {
        self.inner.delete(entry)
    }
}
