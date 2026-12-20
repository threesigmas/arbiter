//! The one error type every command returns.

use crate::dto::{CalloutId, ConnectionError, ConnectionStage, GrpcStatus, SetupStep, VaultState};

use arbiter_operator_client::{
    self as client, ConnectionPhase, DisconnectReason, evm::EvmError, sdk_client::SdkClientError,
};
use serde::Serialize;
use specta::Type;

/// Error of every command. Never contains secrets.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type, thiserror::Error)]
#[serde(tag = "type")]
pub enum AppError {
    /// Onboarding is not finished (no identity or no server).
    #[error("not configured: {missing:?} missing")]
    NotConfigured {
        /// First missing step.
        missing: SetupStep,
    },
    /// No authenticated connection. Call `connectionConnect`.
    #[error("not connected")]
    NotConnected,
    /// The command needs the full session but the vault is not unsealed.
    /// Nothing was sent.
    #[error("vault is not unsealed")]
    VaultGated {
        /// Last known vault state.
        vault: VaultState,
    },
    /// Unseal/bootstrap while the vault is already unsealed. Nothing was sent.
    #[error("vault is already unsealed")]
    VaultAlreadyUnsealed,
    /// A request today's server does not implement. Nothing was sent (sending
    /// it would end the stream).
    #[error("{request} is not supported by the server")]
    NotSupportedByServer {
        /// Protocol name, e.g. `"sdk_client.revoke"`.
        request: String,
    },
    /// Input rejected by Rust-side validation; `field` is the DTO field path.
    #[error("invalid {field}: {message}")]
    Validation {
        /// Dotted field path, e.g. `"shared.chain_id"`, `"specific.targets[1]"`.
        field: String,
        /// Human-readable reason.
        message: String,
    },
    /// The `arbiter://` URL could not be used.
    #[error("invalid Arbiter URL: {reason:?}")]
    InvalidArbiterUrl {
        /// Why.
        reason: UrlError,
    },
    /// Operator identity problem.
    #[error("identity: {error:?}")]
    Identity {
        /// Which problem.
        error: IdentityError,
    },
    /// The secure store failed.
    #[error("key store: {error:?}")]
    KeyStore {
        /// Which failure.
        error: KeyStoreError,
    },
    /// The request was lost with the connection. The supervisor reconnects
    /// automatically where the retry policy allows; otherwise offer
    /// `connectionRetry`.
    #[error("connection: {error:?}")]
    Connection {
        /// What happened to the connection.
        error: ConnectionError,
    },
    /// Domain error carried in the server's response.
    #[error("server: {error:?}")]
    Server {
        /// Which error.
        error: ServerError,
    },
    /// `calloutRespond` for a callout that is no longer pending (cancelled,
    /// answered, or lost with the connection). Nothing was sent.
    #[error("callout is no longer pending")]
    CalloutNotPending {
        /// The id passed in.
        id: CalloutId,
    },
    /// No response in time (30 s; unseal/bootstrap 120 s).
    #[error("timed out")]
    Timeout,
    /// The server's answer violated the protocol.
    #[error("protocol error: {detail}")]
    Protocol {
        /// Diagnostic text.
        detail: String,
    },
    /// Bug or unexpected local failure.
    #[error("internal error: {message}")]
    Internal {
        /// Diagnostic text (never secrets).
        message: String,
    },
}

/// Why an `arbiter://` URL was rejected. Mirrors `arbiter_proto::url::Error`
/// plus a check that the certificate is usable as a trust anchor.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Type)]
pub enum UrlError {
    /// Not `arbiter://…`.
    InvalidScheme,
    /// No host.
    MissingHost,
    /// No port.
    MissingPort,
    /// No `cert` parameter.
    MissingCert,
    /// `cert` is not base64url.
    InvalidCertBase64,
    /// `cert` is not a usable X.509 CA certificate.
    InvalidCertificate,
}

/// Operator identity problem.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Type)]
pub enum IdentityError {
    /// No identity on this device.
    Missing,
    /// `identityCreate` when one already exists.
    AlreadyExists,
}

/// Secure-store failure.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Type)]
#[serde(tag = "type")]
pub enum KeyStoreError {
    /// No usable store (e.g. no Secret Service provider on Linux).
    Unavailable {
        /// Diagnostic text from the platform.
        detail: String,
    },
    /// The store is locked or the user refused access.
    AccessDenied,
    /// The user cancelled the biometric prompt (mobile).
    BiometricCancelled,
    /// Biometrics are not available or not enrolled (mobile).
    BiometricUnavailable,
    /// An entry exists but its content is unusable.
    Corrupt {
        /// Entry name.
        entry: String,
    },
    /// The platform refused the size (Windows: 2560-byte blobs).
    TooLarge {
        /// Entry name.
        entry: String,
    },
}

/// Domain error from a server response.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Type)]
#[serde(tag = "type")]
pub enum ServerError {
    /// `evm.EvmError`.
    Evm {
        /// Code.
        code: EvmErrorCode,
    },
    /// `sdk_client.Error`.
    SdkClient {
        /// Code.
        code: SdkClientErrorCode,
    },
}

/// `evm.EvmError`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Type)]
pub enum EvmErrorCode {
    /// The vault was sealed; unseal and retry.
    VaultSealed,
    /// Server-side failure.
    Internal,
    /// `UNSPECIFIED` or unknown.
    Unspecified,
}

/// `sdk_client.Error`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Type)]
pub enum SdkClientErrorCode {
    /// Already exists.
    AlreadyExists,
    /// Not found.
    NotFound,
    /// Has grants or transaction logs.
    HasRelatedData,
    /// Server-side failure.
    Internal,
    /// `UNSPECIFIED` or unknown.
    Unspecified,
}

impl From<EvmError> for EvmErrorCode {
    fn from(error: EvmError) -> Self {
        match error {
            EvmError::VaultSealed => Self::VaultSealed,
            EvmError::Internal => Self::Internal,
            EvmError::Unspecified => Self::Unspecified,
        }
    }
}

impl From<SdkClientError> for SdkClientErrorCode {
    fn from(error: SdkClientError) -> Self {
        match error {
            SdkClientError::AlreadyExists => Self::AlreadyExists,
            SdkClientError::NotFound => Self::NotFound,
            SdkClientError::HasRelatedData => Self::HasRelatedData,
            SdkClientError::Internal => Self::Internal,
            SdkClientError::Unspecified => Self::Unspecified,
        }
    }
}

impl From<arbiter_proto::url::Error> for UrlError {
    fn from(error: arbiter_proto::url::Error) -> Self {
        match error {
            arbiter_proto::url::Error::InvalidScheme => Self::InvalidScheme,
            arbiter_proto::url::Error::MissingHost => Self::MissingHost,
            arbiter_proto::url::Error::MissingPort => Self::MissingPort,
            arbiter_proto::url::Error::MissingCert => Self::MissingCert,
            arbiter_proto::url::Error::InvalidCertBase64(_) => Self::InvalidCertBase64,
        }
    }
}

impl From<KeyStoreError> for AppError {
    fn from(error: KeyStoreError) -> Self {
        Self::KeyStore { error }
    }
}

impl From<IdentityError> for AppError {
    fn from(error: IdentityError) -> Self {
        Self::Identity { error }
    }
}

/// What the supervisor knows when a request fails; needed to classify
/// connection losses and phase refusals.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ErrorContext {
    /// Phase the connection was in.
    pub phase: ConnectionPhase,
    /// Last known vault state.
    pub vault: Option<VaultState>,
}

impl AppError {
    /// Maps a client-crate request error.
    pub fn from_client(error: client::Error, ctx: ErrorContext) -> Self {
        match error {
            client::Error::Disconnected(DisconnectReason::ClosedByClient) => Self::NotConnected,
            client::Error::Disconnected(reason) => Self::Connection {
                error: ConnectionError::StreamClosed {
                    stage: match ctx.phase {
                        ConnectionPhase::VaultGate => ConnectionStage::VaultGate,
                        ConnectionPhase::Session => ConnectionStage::Session,
                    },
                    status: GrpcStatus::from_reason(&reason),
                },
            },
            client::Error::WrongPhase {
                required: ConnectionPhase::Session,
                ..
            } => Self::VaultGated {
                vault: ctx.vault.unwrap_or(VaultState::Sealed),
            },
            client::Error::WrongPhase {
                required: ConnectionPhase::VaultGate,
                ..
            } => Self::VaultAlreadyUnsealed,
            client::Error::Protocol(p) => Self::Protocol {
                detail: p.to_string(),
            },
            client::Error::InvalidInput(message) => Self::Validation {
                field: String::new(),
                message,
            },
            client::Error::Evm(e) => Self::Server {
                error: ServerError::Evm { code: e.into() },
            },
            client::Error::SdkClient(e) => Self::Server {
                error: ServerError::SdkClient { code: e.into() },
            },
            client::Error::Crypto(what) => Self::Internal {
                message: format!("local crypto failure: {what}"),
            },
            client::Error::NotSupportedByServer { request } => Self::NotSupportedByServer {
                request: request.to_owned(),
            },
        }
    }

    /// Whether the connection is gone (the UI should offer reconnect).
    pub const fn is_disconnect(&self) -> bool {
        matches!(self, Self::NotConnected | Self::Connection { .. })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const GATE: ErrorContext = ErrorContext {
        phase: ConnectionPhase::VaultGate,
        vault: Some(VaultState::Unbootstrapped),
    };
    const SESSION: ErrorContext = ErrorContext {
        phase: ConnectionPhase::Session,
        vault: Some(VaultState::Unsealed),
    };

    #[test]
    fn client_errors_map_to_typed_app_errors() {
        assert_eq!(
            AppError::from_client(
                client::Error::WrongPhase {
                    required: ConnectionPhase::Session,
                    current: ConnectionPhase::VaultGate
                },
                GATE
            ),
            AppError::VaultGated {
                vault: VaultState::Unbootstrapped
            },
            "gated"
        );
        assert_eq!(
            AppError::from_client(
                client::Error::WrongPhase {
                    required: ConnectionPhase::VaultGate,
                    current: ConnectionPhase::Session
                },
                SESSION
            ),
            AppError::VaultAlreadyUnsealed,
            "already unsealed"
        );
        let lost = AppError::from_client(
            client::Error::Disconnected(DisconnectReason::Status {
                code: tonic::Code::Internal,
                message: "boom".to_owned(),
            }),
            SESSION,
        );
        assert_eq!(
            lost,
            AppError::Connection {
                error: ConnectionError::StreamClosed {
                    stage: ConnectionStage::Session,
                    status: Some(GrpcStatus {
                        code: crate::dto::GrpcCode::Internal,
                        message: "boom".to_owned()
                    })
                }
            },
            "stream closed with status"
        );
        assert!(lost.is_disconnect(), "offer reconnect");
        assert_eq!(
            AppError::from_client(
                client::Error::Disconnected(DisconnectReason::ClosedByClient),
                GATE
            ),
            AppError::NotConnected,
            "closed locally"
        );
        assert_eq!(
            AppError::from_client(client::Error::Evm(EvmError::VaultSealed), SESSION),
            AppError::Server {
                error: ServerError::Evm {
                    code: EvmErrorCode::VaultSealed
                }
            },
            "evm"
        );
        assert_eq!(
            AppError::from_client(
                client::Error::SdkClient(SdkClientError::HasRelatedData),
                SESSION
            ),
            AppError::Server {
                error: ServerError::SdkClient {
                    code: SdkClientErrorCode::HasRelatedData
                }
            },
            "sdk client"
        );
        assert_eq!(
            AppError::from_client(
                client::Error::NotSupportedByServer {
                    request: "evm.grant_delete"
                },
                SESSION
            ),
            AppError::NotSupportedByServer {
                request: "evm.grant_delete".to_owned()
            },
            "not supported"
        );
        assert!(
            matches!(
                AppError::from_client(
                    client::Error::Protocol(client::ProtocolError::MissingField("x")),
                    SESSION
                ),
                AppError::Protocol { .. }
            ),
            "protocol"
        );
        assert!(
            matches!(
                AppError::from_client(client::Error::Crypto("aead"), GATE),
                AppError::Internal { .. }
            ),
            "crypto"
        );
        assert!(
            matches!(
                AppError::from_client(client::Error::InvalidInput("x".to_owned()), SESSION),
                AppError::Validation { .. }
            ),
            "input"
        );
    }

    #[test]
    fn every_error_code_maps() {
        for (e, c) in [
            (EvmError::VaultSealed, EvmErrorCode::VaultSealed),
            (EvmError::Internal, EvmErrorCode::Internal),
            (EvmError::Unspecified, EvmErrorCode::Unspecified),
        ] {
            assert_eq!(EvmErrorCode::from(e), c, "{e:?}");
        }
        for (e, c) in [
            (
                SdkClientError::AlreadyExists,
                SdkClientErrorCode::AlreadyExists,
            ),
            (SdkClientError::NotFound, SdkClientErrorCode::NotFound),
            (
                SdkClientError::HasRelatedData,
                SdkClientErrorCode::HasRelatedData,
            ),
            (SdkClientError::Internal, SdkClientErrorCode::Internal),
            (SdkClientError::Unspecified, SdkClientErrorCode::Unspecified),
        ] {
            assert_eq!(SdkClientErrorCode::from(e), c, "{e:?}");
        }
    }

    #[test]
    fn errors_serialize_as_tagged_unions() {
        let json = serde_json::to_value(AppError::Validation {
            field: "shared.chain_id".to_owned(),
            message: "bad".to_owned(),
        })
        .expect("json");
        assert_eq!(json["type"], "Validation", "tag");
        assert_eq!(json["field"], "shared.chain_id", "field");
        let json = serde_json::to_value(AppError::KeyStore {
            error: KeyStoreError::Corrupt {
                entry: "server-v1".to_owned(),
            },
        })
        .expect("json");
        assert_eq!(json["error"]["type"], "Corrupt", "nested tag");
        let json = serde_json::to_value(AppError::InvalidArbiterUrl {
            reason: UrlError::MissingCert,
        })
        .expect("json");
        assert_eq!(json["reason"], "MissingCert", "unit enum literal");
    }
}
