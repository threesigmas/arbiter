//! Connection state machine as seen by the UI.

use super::{app::ServerEndpoint, scalars::UtcTimestamp, vault::VaultState};
use crate::error::KeyStoreError;

use arbiter_operator_client::{self as client, ConnectError, DisconnectReason, SignerError};
use serde::Serialize;
use specta::Type;

/// Everything the connect screen and route guards need.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(tag = "type")]
pub enum ConnectionState {
    /// Onboarding is not finished.
    NotConfigured {
        /// The first missing step.
        missing: SetupStep,
    },
    /// Initial state, or the user pressed Disconnect.
    Disconnected,
    /// TCP + TLS (+ opening the operator stream).
    Connecting {
        /// Target.
        server: ServerEndpoint,
        /// 1-based attempt number of the current connect/reconnect cycle.
        attempt: u32,
    },
    /// Signing the server's challenge with the operator key.
    Authenticating {
        /// Target.
        server: ServerEndpoint,
        /// Whether the stored bootstrap token is used (registers this device).
        with_bootstrap_token: bool,
    },
    /// Authenticated.
    Connected {
        /// Target.
        server: ServerEndpoint,
        /// Vault gate or full session.
        phase: SessionPhase,
        /// When this connection was established.
        since: UtcTimestamp,
    },
    /// The last attempt failed or the connection was lost.
    Error {
        /// Target, if one was configured.
        server: Option<ServerEndpoint>,
        /// What went wrong.
        error: ConnectionError,
        /// Automatic reconnect, if one is scheduled; `null` means the user
        /// has to act (`connectionRetry`, change server, unlock key store).
        retry: Option<RetryPlan>,
    },
}

/// First missing onboarding step.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Type)]
pub enum SetupStep {
    /// No operator identity on this device.
    Identity,
    /// No server configured.
    Server,
}

/// Server-side phase of an authenticated connection.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Type)]
#[serde(tag = "type")]
pub enum SessionPhase {
    /// Vault not unsealed: only vault commands work; every other wire command
    /// fails locally with `AppError::VaultGated`.
    VaultGate {
        /// Last known vault state (polled every 5 s).
        vault: VaultState,
    },
    /// Vault unsealed; full session.
    Ready,
}

/// A scheduled automatic reconnect.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
pub struct RetryPlan {
    /// Attempt number the reconnect will have.
    pub attempt: u32,
    /// When it starts.
    pub at: UtcTimestamp,
}

/// Why connecting failed or the connection ended.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(tag = "type")]
pub enum ConnectionError {
    /// DNS, refused, reset before TLS completed.
    Unreachable {
        /// Diagnostic text (no secrets).
        detail: String,
    },
    /// CA pin or name mismatch, handshake failure.
    Tls {
        /// Diagnostic text (no secrets).
        detail: String,
    },
    /// The server rejected the operator key or bootstrap token.
    Auth {
        /// Which rejection.
        error: AuthError,
    },
    /// The stream ended.
    StreamClosed {
        /// When.
        stage: ConnectionStage,
        /// The gRPC status, if the server sent one.
        status: Option<GrpcStatus>,
    },
    /// No answer in time.
    Timeout {
        /// When.
        stage: ConnectionStage,
    },
    /// Unexpected or malformed message from the server.
    Protocol {
        /// Diagnostic text.
        detail: String,
    },
    /// The operator key could not be loaded or used.
    KeyStore {
        /// Which failure.
        error: KeyStoreError,
    },
}

impl ConnectionError {
    /// Retry policy: transient failures reconnect automatically;
    /// everything else needs the user.
    pub const fn is_retryable(&self) -> bool {
        match self {
            Self::Unreachable { .. } | Self::Timeout { .. } => true,
            Self::StreamClosed { stage, .. } => !matches!(stage, ConnectionStage::Authenticating),
            Self::Tls { .. }
            | Self::Auth { .. }
            | Self::Protocol { .. }
            | Self::KeyStore { .. } => false,
        }
    }

    /// Maps a failed [`client::OperatorClient::connect`]. `stage` is how far
    /// the attempt got (whether the signer had been asked to sign).
    pub fn from_connect(error: &ConnectError, stage: ConnectionStage) -> Self {
        match error {
            ConnectError::InvalidCaCertificate(e) => Self::Tls {
                detail: format!("pinned CA certificate unusable: {e}"),
            },
            ConnectError::InvalidEndpoint(e) => Self::Unreachable {
                detail: format!("invalid endpoint: {e}"),
            },
            ConnectError::Transport(e) => {
                let detail = error_chain(e);
                if looks_like_tls(&detail) {
                    Self::Tls { detail }
                } else {
                    Self::Unreachable { detail }
                }
            }
            ConnectError::StreamRejected(status) => Self::StreamClosed {
                stage: ConnectionStage::Connecting,
                status: Some(GrpcStatus::from_parts(status.code(), status.message())),
            },
            ConnectError::Auth(auth) => Self::from_auth(auth, stage),
        }
    }

    fn from_auth(error: &client::AuthError, stage: ConnectionStage) -> Self {
        let auth = |error| Self::Auth { error };
        match error {
            client::AuthError::Unspecified => auth(AuthError::Unspecified { raw: 0 }),
            client::AuthError::InvalidKey => auth(AuthError::InvalidKey),
            client::AuthError::InvalidSignature => auth(AuthError::InvalidSignature),
            client::AuthError::BootstrapRequired => auth(AuthError::BootstrapRequired),
            client::AuthError::TokenInvalid => auth(AuthError::TokenInvalid),
            client::AuthError::Internal => auth(AuthError::Internal),
            client::AuthError::Disconnected(reason) => Self::StreamClosed {
                stage: match stage {
                    ConnectionStage::Connecting => ConnectionStage::Authenticating,
                    other => other,
                },
                status: GrpcStatus::from_reason(reason),
            },
            client::AuthError::Protocol(p) => Self::Protocol {
                detail: p.to_string(),
            },
            client::AuthError::Signer(s) => Self::KeyStore {
                error: KeyStoreError::from_signer(s),
            },
        }
    }
}

fn error_chain(error: &dyn std::error::Error) -> String {
    let mut out = error.to_string();
    let mut source = error.source();
    while let Some(e) = source {
        out.push_str(": ");
        out.push_str(&e.to_string());
        source = e.source();
    }
    out
}

fn looks_like_tls(detail: &str) -> bool {
    let lower = detail.to_ascii_lowercase();
    [
        "certificate",
        "tls",
        "handshake",
        "unknownissuer",
        "notvalidforname",
    ]
    .iter()
    .any(|needle| lower.contains(needle))
}

/// How far a connection got.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Type)]
pub enum ConnectionStage {
    /// TCP/TLS/stream open.
    Connecting,
    /// Challenge-response.
    Authenticating,
    /// Authenticated, vault gate.
    VaultGate,
    /// Authenticated, full session.
    Session,
}

/// A gRPC status sent by the server.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
pub struct GrpcStatus {
    /// Status code.
    pub code: GrpcCode,
    /// Server-provided message.
    pub message: String,
}

impl GrpcStatus {
    fn from_parts(code: tonic::Code, message: &str) -> Self {
        Self {
            code: GrpcCode::from(code),
            message: message.to_owned(),
        }
    }

    /// The status carried by `reason`, if any.
    pub fn from_reason(reason: &DisconnectReason) -> Option<Self> {
        match reason {
            DisconnectReason::Status { code, message } => Some(Self::from_parts(*code, message)),
            DisconnectReason::StreamEnded | DisconnectReason::ClosedByClient => None,
        }
    }
}

/// `tonic::Code` as string literals (the gRPC status codes).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Type)]
pub enum GrpcCode {
    Ok,
    Cancelled,
    Unknown,
    InvalidArgument,
    DeadlineExceeded,
    NotFound,
    AlreadyExists,
    PermissionDenied,
    ResourceExhausted,
    FailedPrecondition,
    Aborted,
    OutOfRange,
    Unimplemented,
    Internal,
    Unavailable,
    DataLoss,
    Unauthenticated,
}

impl From<tonic::Code> for GrpcCode {
    fn from(code: tonic::Code) -> Self {
        match code {
            tonic::Code::Ok => Self::Ok,
            tonic::Code::Cancelled => Self::Cancelled,
            tonic::Code::Unknown => Self::Unknown,
            tonic::Code::InvalidArgument => Self::InvalidArgument,
            tonic::Code::DeadlineExceeded => Self::DeadlineExceeded,
            tonic::Code::NotFound => Self::NotFound,
            tonic::Code::AlreadyExists => Self::AlreadyExists,
            tonic::Code::PermissionDenied => Self::PermissionDenied,
            tonic::Code::ResourceExhausted => Self::ResourceExhausted,
            tonic::Code::FailedPrecondition => Self::FailedPrecondition,
            tonic::Code::Aborted => Self::Aborted,
            tonic::Code::OutOfRange => Self::OutOfRange,
            tonic::Code::Unimplemented => Self::Unimplemented,
            tonic::Code::Internal => Self::Internal,
            tonic::Code::Unavailable => Self::Unavailable,
            tonic::Code::DataLoss => Self::DataLoss,
            tonic::Code::Unauthenticated => Self::Unauthenticated,
        }
    }
}

/// `operator/auth.proto` `AuthResult`, one variant per non-success value.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Type)]
#[serde(tag = "type")]
pub enum AuthError {
    /// `AUTH_RESULT_INVALID_KEY`: key not registered. Today's server instead
    /// closes the stream for an unknown key without a token, which surfaces as
    /// `StreamClosed { stage: "Authenticating" }`.
    InvalidKey,
    /// `AUTH_RESULT_INVALID_SIGNATURE`.
    InvalidSignature,
    /// `AUTH_RESULT_BOOTSTRAP_REQUIRED` (never sent by today's server).
    BootstrapRequired,
    /// `AUTH_RESULT_TOKEN_INVALID`: wrong or already used bootstrap token.
    TokenInvalid,
    /// `AUTH_RESULT_INTERNAL`.
    Internal,
    /// `AUTH_RESULT_UNSPECIFIED` (`raw` = 0). Unknown values are protocol
    /// errors.
    Unspecified {
        /// Raw wire value.
        raw: i32,
    },
}

impl KeyStoreError {
    /// Maps a signer failure (the signer wraps the key store).
    pub fn from_signer(error: &SignerError) -> Self {
        match error {
            SignerError::Denied => Self::BiometricCancelled,
            SignerError::Unavailable(detail) | SignerError::Failed(detail) => Self::Unavailable {
                detail: detail.clone(),
            },
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_auth_result_maps_to_its_own_variant() {
        let cases = [
            (client::AuthError::InvalidKey, AuthError::InvalidKey),
            (
                client::AuthError::InvalidSignature,
                AuthError::InvalidSignature,
            ),
            (
                client::AuthError::BootstrapRequired,
                AuthError::BootstrapRequired,
            ),
            (client::AuthError::TokenInvalid, AuthError::TokenInvalid),
            (client::AuthError::Internal, AuthError::Internal),
            (
                client::AuthError::Unspecified,
                AuthError::Unspecified { raw: 0 },
            ),
        ];
        for (client_error, expected) in cases {
            let mapped = ConnectionError::from_connect(
                &ConnectError::Auth(client_error.clone()),
                ConnectionStage::Authenticating,
            );
            assert_eq!(
                mapped,
                ConnectionError::Auth { error: expected },
                "{client_error:?}"
            );
            assert!(!mapped.is_retryable(), "auth errors need the user");
        }
    }

    #[test]
    fn auth_stream_end_and_signer_failures() {
        let ended = ConnectionError::from_connect(
            &ConnectError::Auth(client::AuthError::Disconnected(
                DisconnectReason::StreamEnded,
            )),
            ConnectionStage::Connecting,
        );
        assert_eq!(
            ended,
            ConnectionError::StreamClosed {
                stage: ConnectionStage::Authenticating,
                status: None
            },
            "unknown key without token: server just closes"
        );
        assert!(
            !ended.is_retryable(),
            "needs a bootstrap token or another operator"
        );

        let denied = ConnectionError::from_connect(
            &ConnectError::Auth(client::AuthError::Signer(SignerError::Denied)),
            ConnectionStage::Authenticating,
        );
        assert_eq!(
            denied,
            ConnectionError::KeyStore {
                error: KeyStoreError::BiometricCancelled
            },
            "cancelled unlock"
        );
    }

    #[test]
    fn retry_policy_matches_readme() {
        let retryable = [
            ConnectionError::Unreachable {
                detail: String::new(),
            },
            ConnectionError::Timeout {
                stage: ConnectionStage::Connecting,
            },
            ConnectionError::StreamClosed {
                stage: ConnectionStage::VaultGate,
                status: None,
            },
            ConnectionError::StreamClosed {
                stage: ConnectionStage::Session,
                status: None,
            },
        ];
        for error in retryable {
            assert!(error.is_retryable(), "{error:?} retries");
        }
        let manual = [
            ConnectionError::Tls {
                detail: String::new(),
            },
            ConnectionError::Protocol {
                detail: String::new(),
            },
            ConnectionError::KeyStore {
                error: KeyStoreError::AccessDenied,
            },
            ConnectionError::StreamClosed {
                stage: ConnectionStage::Authenticating,
                status: None,
            },
        ];
        for error in manual {
            assert!(!error.is_retryable(), "{error:?} needs the user");
        }
    }

    #[test]
    fn grpc_status_from_disconnect() {
        let status = GrpcStatus::from_reason(&DisconnectReason::Status {
            code: tonic::Code::PermissionDenied,
            message: "nope".to_owned(),
        });
        assert_eq!(
            status,
            Some(GrpcStatus {
                code: GrpcCode::PermissionDenied,
                message: "nope".to_owned()
            }),
            "status kept"
        );
        assert_eq!(
            GrpcStatus::from_reason(&DisconnectReason::ClosedByClient),
            None,
            "no status"
        );
        assert_eq!(
            serde_json::to_string(&GrpcCode::Unimplemented).expect("json"),
            "\"Unimplemented\"",
            "codes are string literals"
        );
    }

    #[test]
    fn tls_failures_are_classified() {
        assert!(
            looks_like_tls("transport error: invalid peer certificate: UnknownIssuer"),
            "pin mismatch"
        );
        assert!(
            !looks_like_tls("transport error: Connection refused (os error 111)"),
            "refused"
        );
    }

    #[test]
    fn connection_state_serializes_as_tagged_union() {
        let state = ConnectionState::Connected {
            server: ServerEndpoint {
                host: "127.0.0.1".to_owned(),
                port: 50051,
                ca_fingerprint: crate::dto::Fingerprint::of(b"ca"),
            },
            phase: SessionPhase::VaultGate {
                vault: VaultState::Sealed,
            },
            since: UtcTimestamp::from("2026-12-18T09:30:00Z"),
        };
        let json = serde_json::to_value(&state).expect("json");
        assert_eq!(json["type"], "Connected", "tag");
        assert_eq!(json["phase"]["type"], "VaultGate", "nested tag");
        assert_eq!(json["phase"]["vault"]["type"], "Sealed", "vault tag");
        assert_eq!(json["server"]["port"], 50051, "u16 is a number");
    }
}
