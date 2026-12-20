//! Error types shared by every operation.

use crate::{ConnectionPhase, evm::EvmError, sdk_client::SdkClientError};

/// Why the bidirectional stream ended.
///
/// Note the server's convention: **any** request it rejects (invalid argument,
/// permission denied, unimplemented, internal error…) is answered with a gRPC
/// status that terminates the whole stream, not with a per-request error. A
/// failed request therefore always disconnects the client.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum DisconnectReason {
    /// The server terminated the stream with a gRPC status.
    #[error("server closed the stream with status {code:?}: {message}")]
    Status {
        /// gRPC status code.
        code: tonic::Code,
        /// Status message sent by the server.
        message: String,
    },
    /// The server ended the stream without a status (e.g. it dropped the
    /// connection after an authentication failure).
    #[error("server ended the stream")]
    StreamEnded,
    /// The client closed the connection (all handles dropped or
    /// [`crate::OperatorClient::close`] called).
    #[error("connection closed by the client")]
    ClosedByClient,
}

/// The server sent something that does not match the protocol.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum ProtocolError {
    /// A response payload of an unexpected type was received.
    #[error("unexpected response: expected {expected}")]
    UnexpectedResponse {
        /// What the client was waiting for.
        expected: &'static str,
    },
    /// A required field was missing.
    #[error("missing field `{0}` in server response")]
    MissingField(&'static str),
    /// A field had an invalid value (bad length, out of range, unknown enum…).
    #[error("invalid field `{field}` in server response: {reason}")]
    InvalidField {
        /// The offending field.
        field: &'static str,
        /// What was wrong with it.
        reason: String,
    },
    /// The request id counter would overflow `i32`.
    #[error("request id space exhausted")]
    RequestIdsExhausted,
}

impl ProtocolError {
    pub(crate) fn invalid(field: &'static str, reason: impl Into<String>) -> Self {
        Self::InvalidField {
            field,
            reason: reason.into(),
        }
    }
}

/// Error returned by every request method of [`crate::OperatorClient`].
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum Error {
    /// The connection is gone; see [`DisconnectReason`].
    #[error("disconnected: {0}")]
    Disconnected(#[from] DisconnectReason),
    /// The request is not valid in the current connection phase. The client
    /// refuses locally instead of letting the server terminate the stream.
    #[error("operation requires the {required:?} phase but the connection is in {current:?}")]
    WrongPhase {
        /// Phase the operation needs.
        required: ConnectionPhase,
        /// Phase the connection is in.
        current: ConnectionPhase,
    },
    /// The server's answer violated the protocol.
    #[error("protocol error: {0}")]
    Protocol(#[from] ProtocolError),
    /// The caller supplied a value that cannot be represented on the wire.
    #[error("invalid input: {0}")]
    InvalidInput(String),
    /// Domain error from an EVM request.
    #[error("EVM error: {0}")]
    Evm(#[from] EvmError),
    /// Domain error from an SDK-client request.
    #[error("SDK client error: {0}")]
    SdkClient(#[from] SdkClientError),
    /// Local cryptographic failure (e.g. encrypting a passphrase).
    #[error("crypto error: {0}")]
    Crypto(&'static str),
    /// The request exists in the protocol but today's server does not
    /// implement it. Nothing was sent: the server would answer with a status
    /// (or panic a session actor) that ends the whole stream.
    #[error("`{request}` is not implemented by the server; request not sent")]
    NotSupportedByServer {
        /// Protocol name of the request, e.g. `"sdk_client.revoke"`.
        request: &'static str,
    },
}

impl Error {
    pub(crate) fn invalid_input(message: impl Into<String>) -> Self {
        Self::InvalidInput(message.into())
    }
}
