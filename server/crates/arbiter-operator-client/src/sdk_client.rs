//! SDK-client management (`operator/sdk_client.proto`). All methods require
//! [`ConnectionPhase::Session`].

use crate::{
    ConnectionPhase, OperatorClient,
    client::unexpected,
    error::{Error, ProtocolError},
    ids::{EvmWalletId, SdkClientId, WalletAccessId},
};
use arbiter_crypto::authn;
use arbiter_proto::{
    ClientMetadata,
    proto::operator::{
        operator_request::Payload as RequestPayload,
        operator_response::Payload as ResponsePayload,
        sdk_client::{
            self as proto_sdk_client, ConnectionResponse, Entry, Error as ProtoSdkClientError,
            GrantWalletAccess, RevokeRequest, RevokeWalletAccess,
            WalletAccess as ProtoWalletAccess, WalletAccessEntry as ProtoWalletAccessEntry,
            list_response::Result as ListResult, request::Payload as SdkClientRequestPayload,
            response::Payload as SdkClientResponsePayload, revoke_response::Result as RevokeResult,
        },
    },
};

use chrono::{DateTime, Utc};
use tracing::info;

/// Whether the server handles `sdk_client.RevokeRequest`.
///
/// It answers `Status::unimplemented` today (`grpc/operator/sdk_client.rs`), so
/// [`OperatorClient::revoke_sdk_client`] refuses locally. Flip once the server
/// implements it.
pub const SERVER_IMPLEMENTS_REVOKE: bool = false;

/// `sdk_client.Error`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, thiserror::Error)]
pub enum SdkClientError {
    /// `ERROR_UNSPECIFIED` or an unknown value.
    #[error("unspecified SDK client error")]
    Unspecified,
    /// `ERROR_ALREADY_EXISTS`.
    #[error("SDK client already exists")]
    AlreadyExists,
    /// `ERROR_NOT_FOUND`.
    #[error("SDK client not found")]
    NotFound,
    /// `ERROR_HAS_RELATED_DATA`: hard-delete blocked (grants or transaction logs).
    #[error("SDK client has related data")]
    HasRelatedData,
    /// `ERROR_INTERNAL`.
    #[error("server internal error")]
    Internal,
}

impl SdkClientError {
    fn from_wire(code: i32) -> Self {
        match ProtoSdkClientError::try_from(code) {
            Ok(ProtoSdkClientError::AlreadyExists) => Self::AlreadyExists,
            Ok(ProtoSdkClientError::NotFound) => Self::NotFound,
            Ok(ProtoSdkClientError::HasRelatedData) => Self::HasRelatedData,
            Ok(ProtoSdkClientError::Internal) => Self::Internal,
            Ok(ProtoSdkClientError::Unspecified) | Err(_) => Self::Unspecified,
        }
    }
}

/// A registered SDK client (`sdk_client.Entry`).
#[derive(Debug, Clone, PartialEq)]
pub struct SdkClientEntry {
    /// Client id.
    pub id: SdkClientId,
    /// The client's ML-DSA public key.
    pub pubkey: authn::PublicKey,
    /// Self-reported metadata.
    pub info: ClientMetadata,
    /// Registration time (the wire carries whole seconds in an `int32`).
    pub created_at: DateTime<Utc>,
}

/// An SDK client ↔ wallet visibility pair (`sdk_client.WalletAccess`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct WalletAccess {
    /// The wallet.
    pub wallet_id: EvmWalletId,
    /// The SDK client allowed to see it.
    pub client_id: SdkClientId,
}

/// A stored wallet access (`sdk_client.WalletAccessEntry`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct WalletAccessEntry {
    /// Access id (referenced by grants as `wallet_access_id`).
    pub id: WalletAccessId,
    /// The access pair.
    pub access: WalletAccess,
}

const fn sdk_client_payload(payload: SdkClientRequestPayload) -> RequestPayload {
    RequestPayload::SdkClient(proto_sdk_client::Request {
        payload: Some(payload),
    })
}

fn expect_sdk_client(response: ResponsePayload) -> Result<SdkClientResponsePayload, Error> {
    match response {
        ResponsePayload::SdkClient(proto_sdk_client::Response {
            payload: Some(payload),
        }) => Ok(payload),
        ResponsePayload::SdkClient(_) => {
            Err(ProtocolError::MissingField("sdk_client.Response.payload").into())
        }
        _ => Err(unexpected("sdk_client response")),
    }
}

fn entry_from_wire(entry: Entry) -> Result<SdkClientEntry, ProtocolError> {
    let pubkey = authn::PublicKey::try_from(entry.pubkey.as_slice())
        .map_err(|()| ProtocolError::invalid("Entry.pubkey", "invalid ML-DSA public key"))?;
    let info = entry
        .info
        .ok_or(ProtocolError::MissingField("Entry.info"))?;
    let created_at = DateTime::from_timestamp(i64::from(entry.created_at), 0)
        .ok_or_else(|| ProtocolError::invalid("Entry.created_at", "out of range"))?;
    Ok(SdkClientEntry {
        id: SdkClientId::from_raw(entry.id),
        pubkey,
        info: ClientMetadata {
            name: info.name,
            description: info.description,
            version: info.version,
        },
        created_at,
    })
}

fn access_entry_from_wire(
    entry: ProtoWalletAccessEntry,
) -> Result<WalletAccessEntry, ProtocolError> {
    let access = entry
        .access
        .ok_or(ProtocolError::MissingField("WalletAccessEntry.access"))?;
    Ok(WalletAccessEntry {
        id: WalletAccessId::from_raw(entry.id),
        access: WalletAccess {
            wallet_id: EvmWalletId::from_raw(access.wallet_id),
            client_id: SdkClientId::from_raw(access.sdk_client_id),
        },
    })
}

impl OperatorClient {
    /// Lists registered SDK clients.
    pub async fn list_sdk_clients(&self) -> Result<Vec<SdkClientEntry>, Error> {
        self.require_phase(ConnectionPhase::Session)?;
        let response = self
            .request(sdk_client_payload(SdkClientRequestPayload::List(())))
            .await?;
        match expect_sdk_client(response)? {
            SdkClientResponsePayload::List(list) => match list.result {
                Some(ListResult::Clients(list)) => Ok(list
                    .clients
                    .into_iter()
                    .map(entry_from_wire)
                    .collect::<Result<_, _>>()?),
                Some(ListResult::Error(code)) => Err(SdkClientError::from_wire(code).into()),
                None => Err(ProtocolError::MissingField("ListResponse.result").into()),
            },
            _ => Err(unexpected("sdk_client list")),
        }
    }

    /// Revokes an SDK client (`sdk_client.RevokeRequest`).
    ///
    /// **Refused locally** with [`Error::NotSupportedByServer`] while
    /// [`SERVER_IMPLEMENTS_REVOKE`] is `false`: today's server answers
    /// `UNIMPLEMENTED`, which would terminate the stream.
    pub async fn revoke_sdk_client(&self, client_id: SdkClientId) -> Result<(), Error> {
        self.require_phase(ConnectionPhase::Session)?;
        if !SERVER_IMPLEMENTS_REVOKE {
            return Err(Error::NotSupportedByServer {
                request: "sdk_client.revoke",
            });
        }
        let response = self
            .request(sdk_client_payload(SdkClientRequestPayload::Revoke(
                RevokeRequest {
                    client_id: client_id.to_raw(),
                },
            )))
            .await?;
        match expect_sdk_client(response)? {
            SdkClientResponsePayload::Revoke(revoke) => match revoke.result {
                Some(RevokeResult::Ok(())) => Ok(()),
                Some(RevokeResult::Error(code)) => Err(SdkClientError::from_wire(code).into()),
                None => Err(ProtocolError::MissingField("RevokeResponse.result").into()),
            },
            _ => Err(unexpected("sdk_client revoke")),
        }
    }

    /// Answers a [`crate::ServerEvent::SdkClientConnectionRequest`].
    ///
    /// The server sends no response to `ConnectionResponse`; on failure (e.g.
    /// the request is unknown or was already cancelled) it terminates the
    /// stream with `INTERNAL`. This method waits for a barrier round-trip so
    /// that `Ok(())` means the server processed the answer.
    ///
    /// Note: the server's approval controller requires *every* connected
    /// operator to approve; one denial (or a 30 s timeout) rejects the client.
    pub async fn respond_to_connection_request(
        &self,
        pubkey: &authn::PublicKey,
        approved: bool,
    ) -> Result<(), Error> {
        self.require_phase(ConnectionPhase::Session)?;
        info!(approved, "answering SDK client connection request");
        self.send_with_barrier(sdk_client_payload(
            SdkClientRequestPayload::ConnectionResponse(ConnectionResponse {
                approved,
                pubkey: pubkey.to_bytes(),
            }),
        ))
        .await
    }

    /// Grants SDK clients visibility of wallets. The server sends no response
    /// on success; this waits for a barrier round-trip (see
    /// [`Self::respond_to_connection_request`]). Use
    /// [`Self::list_wallet_access`] to learn the new access ids.
    pub async fn grant_wallet_access(&self, accesses: &[WalletAccess]) -> Result<(), Error> {
        self.require_phase(ConnectionPhase::Session)?;
        self.send_with_barrier(sdk_client_payload(
            SdkClientRequestPayload::GrantWalletAccess(GrantWalletAccess {
                accesses: accesses
                    .iter()
                    .map(|access| ProtoWalletAccess {
                        wallet_id: access.wallet_id.to_raw(),
                        sdk_client_id: access.client_id.to_raw(),
                    })
                    .collect(),
            }),
        ))
        .await
    }

    /// Revokes wallet accesses by id. Same no-response/barrier semantics as
    /// [`Self::grant_wallet_access`].
    pub async fn revoke_wallet_access(&self, access_ids: &[WalletAccessId]) -> Result<(), Error> {
        self.require_phase(ConnectionPhase::Session)?;
        self.send_with_barrier(sdk_client_payload(
            SdkClientRequestPayload::RevokeWalletAccess(RevokeWalletAccess {
                accesses: access_ids.iter().map(|id| id.to_raw()).collect(),
            }),
        ))
        .await
    }

    /// Lists every wallet access entry.
    pub async fn list_wallet_access(&self) -> Result<Vec<WalletAccessEntry>, Error> {
        self.require_phase(ConnectionPhase::Session)?;
        let response = self
            .request(sdk_client_payload(
                SdkClientRequestPayload::ListWalletAccess(()),
            ))
            .await?;
        match expect_sdk_client(response)? {
            SdkClientResponsePayload::ListWalletAccess(list) => Ok(list
                .accesses
                .into_iter()
                .map(access_entry_from_wire)
                .collect::<Result<_, _>>()?),
            _ => Err(unexpected("sdk_client wallet access list")),
        }
    }
}
