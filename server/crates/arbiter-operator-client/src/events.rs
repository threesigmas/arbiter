//! Out-of-band messages pushed by the server.
//!
//! The server marks out-of-band messages by omitting `OperatorResponse.id`
//! (`docs/IMPLEMENTATION.md`, "Request Multiplexing"). Today it only pushes
//! SDK-client connection requests and cancellations. There are **no** push
//! messages for vault-state changes or connection-phase promotion; poll
//! [`crate::OperatorClient::vault_state`] instead.

use crate::error::DisconnectReason;
use arbiter_crypto::authn;
use arbiter_proto::{
    ClientMetadata,
    proto::{
        operator::{
            operator_request::Payload as RequestPayload,
            operator_response::Payload as ResponsePayload,
            sdk_client::{
                ConnectionCancel, ConnectionRequest, response::Payload as SdkClientResponsePayload,
            },
        },
        shared::ClientInfo,
    },
};

/// An SDK client whose public key is not registered asks to connect. Answer
/// with [`crate::OperatorClient::respond_to_connection_request`].
#[derive(Debug, Clone, PartialEq)]
pub struct SdkClientConnectionRequest {
    /// The SDK client's ML-DSA public key.
    pub pubkey: authn::PublicKey,
    /// Self-reported client metadata.
    pub info: ClientMetadata,
}

/// A message the server sent that this client could not interpret.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UnrecognizedMessage {
    /// The response id, if any (a response for a request nobody waits for).
    pub id: Option<i32>,
    /// Short name of the payload variant (`"evm"`, `"sdk_client.list"`, …).
    pub kind: &'static str,
    /// Why it was not turned into a typed event.
    pub reason: String,
}

/// Server-initiated events delivered by [`crate::OperatorClient::subscribe_events`].
#[derive(Debug, Clone, PartialEq)]
pub enum ServerEvent {
    /// `sdk_client.ConnectionRequest`.
    SdkClientConnectionRequest(SdkClientConnectionRequest),
    /// `sdk_client.ConnectionCancel`: the approval flow for this key ended
    /// (another operator denied it, the flow timed out, …) before this
    /// operator answered.
    SdkClientConnectionCancel {
        /// The SDK client's ML-DSA public key.
        pubkey: authn::PublicKey,
    },
    /// Anything else unsolicited.
    Unrecognized(UnrecognizedMessage),
    /// The stream ended. Always the last event.
    Disconnected(DisconnectReason),
}

impl ServerEvent {
    /// Short name for logging.
    pub const fn kind(&self) -> &'static str {
        match self {
            Self::SdkClientConnectionRequest(_) => "sdk_client.connection_request",
            Self::SdkClientConnectionCancel { .. } => "sdk_client.connection_cancel",
            Self::Unrecognized(_) => "unrecognized",
            Self::Disconnected(_) => "disconnected",
        }
    }
}

pub(crate) const fn request_kind(payload: &RequestPayload) -> &'static str {
    match payload {
        RequestPayload::Auth(_) => "auth",
        RequestPayload::Vault(_) => "vault",
        RequestPayload::Evm(_) => "evm",
        RequestPayload::SdkClient(_) => "sdk_client",
    }
}

const fn response_kind(payload: Option<&ResponsePayload>) -> &'static str {
    match payload {
        None => "empty",
        Some(ResponsePayload::Auth(_)) => "auth",
        Some(ResponsePayload::Vault(_)) => "vault",
        Some(ResponsePayload::Evm(_)) => "evm",
        Some(ResponsePayload::SdkClient(_)) => "sdk_client",
    }
}

pub(crate) fn describe_unsolicited(
    id: Option<i32>,
    payload: Option<&ResponsePayload>,
) -> UnrecognizedMessage {
    UnrecognizedMessage {
        id,
        kind: response_kind(payload),
        reason: match id {
            Some(_) => "no pending request with this id".to_owned(),
            None => "unsupported out-of-band payload".to_owned(),
        },
    }
}

fn parse_pubkey(bytes: &[u8]) -> Result<authn::PublicKey, String> {
    authn::PublicKey::try_from(bytes).map_err(|()| "invalid ML-DSA public key".to_owned())
}

fn client_info(info: Option<ClientInfo>) -> Result<ClientMetadata, String> {
    let info = info.ok_or_else(|| "missing client info".to_owned())?;
    Ok(ClientMetadata {
        name: info.name,
        description: info.description,
        version: info.version,
    })
}

pub(crate) fn classify_unsolicited(payload: Option<ResponsePayload>) -> ServerEvent {
    let unrecognized = |kind: &'static str, reason: String| {
        ServerEvent::Unrecognized(UnrecognizedMessage {
            id: None,
            kind,
            reason,
        })
    };

    let Some(ResponsePayload::SdkClient(response)) = payload else {
        return ServerEvent::Unrecognized(describe_unsolicited(None, payload.as_ref()));
    };

    match response.payload {
        Some(SdkClientResponsePayload::ConnectionRequest(ConnectionRequest { pubkey, info })) => {
            match parse_pubkey(&pubkey).and_then(|pubkey| Ok((pubkey, client_info(info)?))) {
                Ok((pubkey, info)) => {
                    ServerEvent::SdkClientConnectionRequest(SdkClientConnectionRequest {
                        pubkey,
                        info,
                    })
                }
                Err(reason) => unrecognized("sdk_client.connection_request", reason),
            }
        }
        Some(SdkClientResponsePayload::ConnectionCancel(ConnectionCancel { pubkey })) => {
            match parse_pubkey(&pubkey) {
                Ok(pubkey) => ServerEvent::SdkClientConnectionCancel { pubkey },
                Err(reason) => unrecognized("sdk_client.connection_cancel", reason),
            }
        }
        Some(_) => unrecognized(
            "sdk_client",
            "unsupported out-of-band sdk_client payload".to_owned(),
        ),
        None => unrecognized("sdk_client", "empty sdk_client payload".to_owned()),
    }
}
