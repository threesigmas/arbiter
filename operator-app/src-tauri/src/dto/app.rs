//! Identity, server and app information.

use super::scalars::Fingerprint;

use arbiter_operator_client::authn;
use base64::{Engine as _, engine::general_purpose::STANDARD};
use serde::Serialize;
use specta::Type;

/// Whether this device has an operator identity. Never carries key material
/// beyond the public key.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(tag = "type")]
pub enum IdentityStatus {
    /// No identity yet: onboarding.
    Missing,
    /// An identity exists in `store`.
    Present {
        /// The public half.
        public_key: PublicKeyInfo,
        /// Where the seed is kept.
        store: KeyStoreKind,
    },
}

/// A public ML-DSA key with its fingerprint.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
pub struct PublicKeyInfo {
    /// Always `MlDsa87` today.
    pub algorithm: KeyAlgorithm,
    /// SHA-256 of the encoded verifying key.
    pub fingerprint: Fingerprint,
    /// The encoded verifying key (2592 bytes), standard base64.
    pub public_key_b64: String,
}

impl PublicKeyInfo {
    /// Describes `key`.
    pub fn of(key: &authn::PublicKey) -> Self {
        let bytes = key.to_bytes();
        Self {
            algorithm: KeyAlgorithm::MlDsa87,
            fingerprint: Fingerprint::of(&bytes),
            public_key_b64: STANDARD.encode(&bytes),
        }
    }
}

/// Signature algorithm of an identity.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Type)]
pub enum KeyAlgorithm {
    /// ML-DSA-87 (FIPS 204).
    MlDsa87,
}

/// Backend that holds the operator seed and server settings.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Type)]
pub enum KeyStoreKind {
    /// macOS login keychain.
    OsKeychain,
    /// Linux/BSD Secret Service (GNOME Keyring, `KWallet`, `KeePassXC`).
    SecretService,
    /// Windows Credential Manager.
    WindowsCredentialManager,
    /// Android Keystore-wrapped storage (biometric-gated seed).
    AndroidKeystore,
    /// iOS data-protection keychain (biometric-gated seed).
    IosKeychain,
    /// Plain JSON file; debug builds and tests only. The UI shows a warning.
    DevFile,
}

/// Where the server is. The CA certificate itself stays in Rust.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
pub struct ServerEndpoint {
    /// Host name or IP address.
    pub host: String,
    /// TCP port.
    pub port: u16,
    /// SHA-256 of the pinned CA certificate (DER).
    pub ca_fingerprint: Fingerprint,
}

/// Configured server. The bootstrap token never leaves Rust.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
pub struct ServerInfo {
    /// Where it is.
    pub endpoint: ServerEndpoint,
    /// Whether an unused bootstrap token is stored (or, for a parsed URL,
    /// included). Connecting with it registers this device as an operator.
    pub has_bootstrap_token: bool,
}

/// Host platform.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Type)]
pub enum Platform {
    /// Linux and other non-Apple Unix desktops.
    Linux,
    /// macOS.
    Macos,
    /// Windows.
    Windows,
    /// Android.
    Android,
    /// iOS / iPadOS.
    Ios,
}

impl Platform {
    /// The platform this binary was built for.
    pub const fn current() -> Self {
        if cfg!(target_os = "android") {
            Self::Android
        } else if cfg!(target_os = "ios") {
            Self::Ios
        } else if cfg!(target_os = "macos") {
            Self::Macos
        } else if cfg!(target_os = "windows") {
            Self::Windows
        } else {
            Self::Linux
        }
    }
}

/// Build and runtime facts for the About screen.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
pub struct AppInfo {
    /// App version (`tauri.conf.json` `version`).
    pub app_version: String,
    /// Git commit the app was built from (`"unknown"` outside a checkout).
    pub git_commit: String,
    /// Tauri crate version.
    pub tauri_version: String,
    /// Tauri identifier, read from `tauri.conf.json`.
    pub identifier: String,
    /// Host platform.
    pub platform: Platform,
    /// Active key store backend.
    pub keystore: KeyStoreKind,
    /// `arbiter-proto` crate version and git tree hash of `protobufs/`.
    pub proto_revision: String,
    /// Always `null` today: no RPC reports the server version.
    pub server_version: Option<String>,
}
