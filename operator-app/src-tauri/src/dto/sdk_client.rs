//! SDK clients, wallet access and callouts.

use super::{
    app::PublicKeyInfo,
    scalars::{CalloutId, EvmWalletId, SdkClientId, UtcTimestamp, WalletAccessId},
};

use arbiter_operator_client::{ClientMetadata, SdkClientConnectionRequest, sdk_client as client};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use specta::Type;

/// Self-reported SDK client metadata (`shared.ClientInfo`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
pub struct ClientInfo {
    /// Name.
    pub name: String,
    /// Description, if given.
    pub description: Option<String>,
    /// Version, if given.
    pub version: Option<String>,
}

impl From<ClientMetadata> for ClientInfo {
    fn from(info: ClientMetadata) -> Self {
        Self {
            name: info.name,
            description: info.description,
            version: info.version,
        }
    }
}

/// A registered SDK client (`sdk_client.Entry`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
pub struct SdkClient {
    /// Id.
    pub id: SdkClientId,
    /// The client's ML-DSA public key.
    pub public_key: PublicKeyInfo,
    /// Self-reported metadata.
    pub info: ClientInfo,
    /// Registration time (whole seconds on the wire).
    pub registered_at: UtcTimestamp,
}

impl From<client::SdkClientEntry> for SdkClient {
    fn from(entry: client::SdkClientEntry) -> Self {
        Self {
            id: entry.id.into(),
            public_key: PublicKeyInfo::of(&entry.pubkey),
            info: entry.info.into(),
            registered_at: entry.created_at.into(),
        }
    }
}

/// Input: let `sdk_client_id` see `wallet_id`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Type)]
pub struct WalletAccess {
    /// The wallet.
    pub wallet_id: EvmWalletId,
    /// The SDK client.
    pub sdk_client_id: SdkClientId,
}

impl From<WalletAccess> for client::WalletAccess {
    fn from(access: WalletAccess) -> Self {
        Self {
            wallet_id: access.wallet_id.into(),
            client_id: access.sdk_client_id.into(),
        }
    }
}

/// A stored wallet access (`sdk_client.WalletAccessEntry`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
pub struct WalletAccessEntry {
    /// Id, referenced by grants as `wallet_access_id`.
    pub id: WalletAccessId,
    /// The wallet.
    pub wallet_id: EvmWalletId,
    /// The SDK client.
    pub sdk_client_id: SdkClientId,
}

impl From<client::WalletAccessEntry> for WalletAccessEntry {
    fn from(entry: client::WalletAccessEntry) -> Self {
        Self {
            id: entry.id.into(),
            wallet_id: entry.access.wallet_id.into(),
            sdk_client_id: entry.access.client_id.into(),
        }
    }
}

/// Something the server asks the operator to decide, pushed out of band.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(tag = "type")]
pub enum Callout {
    /// `sdk_client.ConnectionRequest`: an unregistered SDK client wants to
    /// connect. Answer with `calloutRespond`.
    SdkClientConnection {
        /// Shell-assigned id (SHA-256 of the client's public key).
        id: CalloutId,
        /// The client's public key.
        public_key: PublicKeyInfo,
        /// Self-reported metadata.
        info: ClientInfo,
        /// When this app received it (local clock).
        received_at: UtcTimestamp,
    },
}

impl Callout {
    /// Builds the callout for a connection request.
    pub fn sdk_client_connection(request: &SdkClientConnectionRequest, now: DateTime<Utc>) -> Self {
        Self::SdkClientConnection {
            id: CalloutId::for_public_key(&request.pubkey),
            public_key: PublicKeyInfo::of(&request.pubkey),
            info: request.info.clone().into(),
            received_at: now.into(),
        }
    }

    /// The callout's id.
    pub const fn id(&self) -> &CalloutId {
        match self {
            Self::SdkClientConnection { id, .. } => id,
        }
    }
}

/// Why a callout left the pending list.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Type)]
pub enum CalloutRemovalReason {
    /// `ConnectionCancel`: the client gave up, another operator denied, or the
    /// server's approval timed out.
    CancelledByClient,
    /// This operator answered with `calloutRespond`.
    Answered,
    /// The connection ended; the server forgets pending requests with it.
    ConnectionLost,
}

#[cfg(test)]
mod tests {
    use super::*;
    use arbiter_operator_client::{InMemorySigner, OperatorSigner as _};
    use chrono::TimeZone as _;

    #[test]
    fn connection_request_becomes_a_tagged_callout() {
        let key = InMemorySigner::generate().public_key();
        let request = SdkClientConnectionRequest {
            pubkey: key.clone(),
            info: ClientMetadata {
                name: "bot".to_owned(),
                description: None,
                version: Some("1.2.3".to_owned()),
            },
        };
        let now = Utc
            .timestamp_opt(1_800_000_000, 0)
            .single()
            .expect("valid time");
        let callout = Callout::sdk_client_connection(&request, now);
        assert_eq!(
            callout.id(),
            &CalloutId::for_public_key(&key),
            "id from pubkey"
        );
        let json = serde_json::to_value(&callout).expect("json");
        assert_eq!(json["type"], "SdkClientConnection", "tag");
        assert_eq!(
            json["info"]["description"],
            serde_json::Value::Null,
            "absent description is null"
        );
        assert_eq!(json["received_at"], "2027-01-15T08:00:00Z", "timestamp");
        assert_eq!(json["public_key"]["algorithm"], "MlDsa87", "algorithm");
    }

    #[test]
    fn wallet_access_conversions() {
        let input = WalletAccess {
            wallet_id: EvmWalletId(2),
            sdk_client_id: SdkClientId(5),
        };
        let wire = client::WalletAccess::from(input);
        assert_eq!(wire.wallet_id.to_raw(), 2, "wallet");
        assert_eq!(wire.client_id.to_raw(), 5, "client");
        let entry = WalletAccessEntry::from(client::WalletAccessEntry {
            id: arbiter_operator_client::WalletAccessId::from_raw(9),
            access: wire,
        });
        assert_eq!(
            entry,
            WalletAccessEntry {
                id: WalletAccessId(9),
                wallet_id: EvmWalletId(2),
                sdk_client_id: SdkClientId(5)
            },
            "entry"
        );
    }
}
