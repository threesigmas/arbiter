//! EVM wallets, grants and operator-initiated signing (`operator/evm.proto`,
//! `evm.proto`, `shared/evm.proto`). All methods require
//! [`ConnectionPhase::Session`].

use crate::{
    ConnectionPhase, OperatorClient,
    client::unexpected,
    convert::{
        address_from_wire, address_to_wire, timestamp_from_wire, timestamp_to_wire, u256_from_wire,
        u256_to_wire, window_from_wire, window_to_wire,
    },
    error::{Error, ProtocolError},
    ids::{EvmWalletId, GrantId, SdkClientId, WalletAccessId},
};
use arbiter_proto::proto::{
    evm::{
        EtherTransferSettings as ProtoEtherTransferSettings, EvmError as ProtoEvmError,
        EvmGrantCreateRequest, EvmGrantDeleteRequest, EvmGrantListRequest,
        EvmSignTransactionRequest, GrantEntry as ProtoGrantEntry,
        SharedSettings as ProtoSharedSettings, SpecificGrant as ProtoSpecificGrant,
        TokenTransferSettings as ProtoTokenTransferSettings,
        TransactionRateLimit as ProtoTransactionRateLimit, VolumeRateLimit as ProtoVolumeRateLimit,
        WalletEntry, evm_grant_create_response::Result as GrantCreateResult,
        evm_grant_delete_response::Result as GrantDeleteResult,
        evm_grant_list_response::Result as GrantListResult,
        evm_sign_transaction_response::Result as SignResult, specific_grant::Grant as ProtoGrant,
        wallet_create_response::Result as WalletCreateResult,
        wallet_list_response::Result as WalletListResult,
    },
    operator::{
        evm::{
            self as proto_evm, SignTransactionRequest, request::Payload as EvmRequestPayload,
            response::Payload as EvmResponsePayload,
        },
        operator_request::Payload as RequestPayload,
        operator_response::Payload as ResponsePayload,
    },
    shared::evm::{
        EvalViolation as ProtoEvalViolation, SpecificMeaning as ProtoSpecificMeaning,
        TransactionEvalError as ProtoTransactionEvalError, eval_violation::Kind as ViolationKind,
        specific_meaning::Meaning as ProtoMeaning, transaction_eval_error::Kind as EvalErrorKind,
    },
};

use alloy::{
    consensus::TxEip1559,
    primitives::{Address, ChainId, Signature, U256},
    rlp::Encodable as _,
};
use chrono::{DateTime, Utc};
use std::time::Duration;

/// Whether the server handles `evm.EvmGrantDeleteRequest`.
///
/// Its session handler is a `todo!()` today (`peers/operator/session/handlers.rs`), so
/// [`OperatorClient::delete_evm_grant`] refuses locally. Flip once the server
/// implements it.
pub const SERVER_IMPLEMENTS_GRANT_DELETE: bool = false;

/// `evm.EvmError`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, thiserror::Error)]
pub enum EvmError {
    /// `EVM_ERROR_UNSPECIFIED` or an unknown value.
    #[error("unspecified EVM error")]
    Unspecified,
    /// `EVM_ERROR_VAULT_SEALED`.
    #[error("vault is sealed")]
    VaultSealed,
    /// `EVM_ERROR_INTERNAL`.
    #[error("server internal error")]
    Internal,
}

impl EvmError {
    fn from_wire(code: i32) -> Self {
        match ProtoEvmError::try_from(code) {
            Ok(ProtoEvmError::VaultSealed) => Self::VaultSealed,
            Ok(ProtoEvmError::Internal) => Self::Internal,
            Ok(ProtoEvmError::Unspecified) | Err(_) => Self::Unspecified,
        }
    }
}

/// An EVM wallet held by the vault.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct EvmWallet {
    /// Wallet id.
    pub id: EvmWalletId,
    /// Wallet address.
    pub address: Address,
}

/// Transaction-count limit (`TransactionRateLimit`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct TransactionRateLimit {
    /// Maximum number of transactions within `window`.
    pub count: u32,
    /// Sliding window; must be whole seconds.
    pub window: Duration,
}

/// Volume limit (`VolumeRateLimit`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct VolumeRateLimit {
    /// Maximum cumulative volume (wei or token base units) within `window`.
    pub max_volume: U256,
    /// Sliding window; must be whole seconds.
    pub window: Duration,
}

/// Settings common to every grant (`SharedSettings`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SharedGrantSettings {
    /// The SDK-client ↔ wallet access the grant applies to.
    pub wallet_access_id: WalletAccessId,
    /// EVM chain id.
    pub chain_id: ChainId,
    /// Start of validity.
    pub valid_from: Option<DateTime<Utc>>,
    /// End of validity.
    pub valid_until: Option<DateTime<Utc>>,
    /// Cap on `max_fee_per_gas`.
    pub max_gas_fee_per_gas: Option<U256>,
    /// Cap on `max_priority_fee_per_gas`.
    pub max_priority_fee_per_gas: Option<U256>,
    /// Transaction-count limit.
    pub rate_limit: Option<TransactionRateLimit>,
}

/// Plain ether transfer grant (`EtherTransferSettings`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EtherTransferSettings {
    /// Allowed recipients.
    pub targets: Vec<Address>,
    /// Volume limit (required).
    pub limit: VolumeRateLimit,
}

/// ERC-20 `transfer` grant (`TokenTransferSettings`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TokenTransferSettings {
    /// Token contract (must be in the server's static token registry).
    pub token_contract: Address,
    /// Allowed recipient; `None` means any recipient.
    pub target: Option<Address>,
    /// Zero or more volume limits.
    pub volume_limits: Vec<VolumeRateLimit>,
}

/// Policy-specific part of a grant (`SpecificGrant`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SpecificGrantSettings {
    /// Plain ether transfers.
    EtherTransfer(EtherTransferSettings),
    /// ERC-20 transfers.
    TokenTransfer(TokenTransferSettings),
}

/// A full grant definition.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GrantSettings {
    /// Shared settings.
    pub shared: SharedGrantSettings,
    /// Policy-specific settings.
    pub specific: SpecificGrantSettings,
}

/// A stored grant (`GrantEntry`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GrantEntry {
    /// Grant id.
    pub id: GrantId,
    /// The wallet access the grant applies to.
    pub wallet_access_id: WalletAccessId,
    /// The grant definition.
    pub settings: GrantSettings,
}

/// Known token (`shared.evm.TokenInfo`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TokenInfo {
    /// Ticker symbol.
    pub symbol: String,
    /// Contract address.
    pub address: Address,
    /// Chain id.
    pub chain_id: ChainId,
}

/// How the server classified a transaction (`shared.evm.SpecificMeaning`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TransactionMeaning {
    /// Plain ether transfer.
    EtherTransfer {
        /// Recipient.
        to: Address,
        /// Amount in wei.
        value: U256,
    },
    /// ERC-20 transfer.
    TokenTransfer {
        /// Token.
        token: TokenInfo,
        /// Recipient.
        to: Address,
        /// Amount in token base units.
        value: U256,
    },
}

/// A grant constraint violation (`shared.evm.EvalViolation`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum EvalViolation {
    /// Recipient not allowed.
    InvalidTarget(Address),
    /// Gas fee caps exceeded (the caps that applied).
    GasLimitExceeded {
        /// The `max_fee_per_gas` cap.
        max_gas_fee_per_gas: Option<U256>,
        /// The `max_priority_fee_per_gas` cap.
        max_priority_fee_per_gas: Option<U256>,
    },
    /// Transaction-count limit hit.
    RateLimitExceeded,
    /// Volume limit hit.
    VolumetricLimitExceeded,
    /// Outside the validity window.
    InvalidTime,
    /// Transaction type not allowed.
    InvalidTransactionType,
    /// Chain mismatch.
    ChainIdMismatch {
        /// Grant chain.
        expected: ChainId,
        /// Transaction chain.
        actual: ChainId,
    },
}

/// Why the server refused to sign (`shared.evm.TransactionEvalError`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TransactionEvalError {
    /// Contract creation is not supported.
    ContractCreationNotSupported,
    /// The transaction could not be classified.
    UnsupportedTransactionType,
    /// Classified, but no grant covers it.
    NoMatchingGrant {
        /// Classification.
        meaning: TransactionMeaning,
    },
    /// A grant was found but its constraints were violated.
    PolicyViolations {
        /// Classification.
        meaning: TransactionMeaning,
        /// The violations.
        violations: Vec<EvalViolation>,
    },
}

/// Result of [`OperatorClient::sign_transaction`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SignTransactionOutcome {
    /// The transaction was signed.
    Signed(Signature),
    /// The policy engine refused.
    Rejected(TransactionEvalError),
}

// ---------------------------------------------------------------------------
// Encoding

const fn evm_payload(payload: EvmRequestPayload) -> RequestPayload {
    RequestPayload::Evm(proto_evm::Request {
        payload: Some(payload),
    })
}

fn expect_evm(response: ResponsePayload) -> Result<EvmResponsePayload, Error> {
    match response {
        ResponsePayload::Evm(proto_evm::Response {
            payload: Some(payload),
        }) => Ok(payload),
        ResponsePayload::Evm(_) => Err(ProtocolError::MissingField("evm.Response.payload").into()),
        _ => Err(unexpected("evm response")),
    }
}

fn volume_limit_to_wire(limit: &VolumeRateLimit) -> Result<ProtoVolumeRateLimit, Error> {
    Ok(ProtoVolumeRateLimit {
        max_volume: u256_to_wire(limit.max_volume),
        window_secs: window_to_wire("VolumeRateLimit.window", limit.window)?,
    })
}

fn volume_limit_from_wire(limit: &ProtoVolumeRateLimit) -> Result<VolumeRateLimit, ProtocolError> {
    Ok(VolumeRateLimit {
        max_volume: u256_from_wire("VolumeRateLimit.max_volume", &limit.max_volume)?,
        window: window_from_wire("VolumeRateLimit.window_secs", limit.window_secs)?,
    })
}

fn rate_limit_window_secs(limit: &TransactionRateLimit) -> Result<i64, Error> {
    window_to_wire("TransactionRateLimit.window", limit.window)
}

fn shared_to_wire(shared: &SharedGrantSettings) -> Result<ProtoSharedSettings, Error> {
    Ok(ProtoSharedSettings {
        wallet_access_id: shared.wallet_access_id.to_raw(),
        chain_id: shared.chain_id,
        valid_from: shared.valid_from.map(timestamp_to_wire).transpose()?,
        valid_until: shared.valid_until.map(timestamp_to_wire).transpose()?,
        max_gas_fee_per_gas: shared.max_gas_fee_per_gas.map(u256_to_wire),
        max_priority_fee_per_gas: shared.max_priority_fee_per_gas.map(u256_to_wire),
        rate_limit: shared
            .rate_limit
            .as_ref()
            .map(|limit| {
                Ok::<_, Error>(ProtoTransactionRateLimit {
                    count: limit.count,
                    window_secs: rate_limit_window_secs(limit)?,
                })
            })
            .transpose()?,
    })
}

fn shared_from_wire(shared: &ProtoSharedSettings) -> Result<SharedGrantSettings, ProtocolError> {
    Ok(SharedGrantSettings {
        wallet_access_id: WalletAccessId::from_raw(shared.wallet_access_id),
        chain_id: shared.chain_id,
        valid_from: shared
            .valid_from
            .map(|t| timestamp_from_wire("SharedSettings.valid_from", t))
            .transpose()?,
        valid_until: shared
            .valid_until
            .map(|t| timestamp_from_wire("SharedSettings.valid_until", t))
            .transpose()?,
        max_gas_fee_per_gas: shared
            .max_gas_fee_per_gas
            .as_deref()
            .map(|b| u256_from_wire("SharedSettings.max_gas_fee_per_gas", b))
            .transpose()?,
        max_priority_fee_per_gas: shared
            .max_priority_fee_per_gas
            .as_deref()
            .map(|b| u256_from_wire("SharedSettings.max_priority_fee_per_gas", b))
            .transpose()?,
        rate_limit: shared
            .rate_limit
            .as_ref()
            .map(|limit| {
                Ok::<_, ProtocolError>(TransactionRateLimit {
                    count: limit.count,
                    window: window_from_wire(
                        "TransactionRateLimit.window_secs",
                        limit.window_secs,
                    )?,
                })
            })
            .transpose()?,
    })
}

fn specific_to_wire(specific: &SpecificGrantSettings) -> Result<ProtoSpecificGrant, Error> {
    let grant = match specific {
        SpecificGrantSettings::EtherTransfer(settings) => {
            ProtoGrant::EtherTransfer(ProtoEtherTransferSettings {
                targets: settings
                    .targets
                    .iter()
                    .copied()
                    .map(address_to_wire)
                    .collect(),
                limit: Some(volume_limit_to_wire(&settings.limit)?),
            })
        }
        SpecificGrantSettings::TokenTransfer(settings) => {
            ProtoGrant::TokenTransfer(ProtoTokenTransferSettings {
                token_contract: address_to_wire(settings.token_contract),
                target: settings.target.map(address_to_wire),
                volume_limits: settings
                    .volume_limits
                    .iter()
                    .map(volume_limit_to_wire)
                    .collect::<Result<_, _>>()?,
            })
        }
    };
    Ok(ProtoSpecificGrant { grant: Some(grant) })
}

fn specific_from_wire(
    specific: ProtoSpecificGrant,
) -> Result<SpecificGrantSettings, ProtocolError> {
    match specific.grant {
        Some(ProtoGrant::EtherTransfer(settings)) => Ok(SpecificGrantSettings::EtherTransfer(
            EtherTransferSettings {
                targets: settings
                    .targets
                    .iter()
                    .map(|t| address_from_wire("EtherTransferSettings.targets", t))
                    .collect::<Result<_, _>>()?,
                limit: volume_limit_from_wire(
                    settings
                        .limit
                        .as_ref()
                        .ok_or(ProtocolError::MissingField("EtherTransferSettings.limit"))?,
                )?,
            },
        )),
        Some(ProtoGrant::TokenTransfer(settings)) => Ok(SpecificGrantSettings::TokenTransfer(
            TokenTransferSettings {
                token_contract: address_from_wire(
                    "TokenTransferSettings.token_contract",
                    &settings.token_contract,
                )?,
                target: settings
                    .target
                    .as_deref()
                    .map(|t| address_from_wire("TokenTransferSettings.target", t))
                    .transpose()?,
                volume_limits: settings
                    .volume_limits
                    .iter()
                    .map(volume_limit_from_wire)
                    .collect::<Result<_, _>>()?,
            },
        )),
        None => Err(ProtocolError::MissingField("SpecificGrant.grant")),
    }
}

/// `GrantEntry.wallet_access_id` duplicates `GrantEntry.shared.wallet_access_id`
/// (the server fills both from the same row). A mismatch is a protocol error
/// rather than a silent pick of one side.
fn grant_entry_from_wire(entry: ProtoGrantEntry) -> Result<GrantEntry, ProtocolError> {
    let shared = shared_from_wire(
        entry
            .shared
            .as_ref()
            .ok_or(ProtocolError::MissingField("GrantEntry.shared"))?,
    )?;
    let wallet_access_id = WalletAccessId::from_raw(entry.wallet_access_id);
    if shared.wallet_access_id != wallet_access_id {
        return Err(ProtocolError::invalid(
            "GrantEntry.wallet_access_id",
            format!(
                "{wallet_access_id} differs from shared.wallet_access_id {}",
                shared.wallet_access_id
            ),
        ));
    }
    Ok(GrantEntry {
        id: GrantId::from_raw(entry.id),
        wallet_access_id,
        settings: GrantSettings {
            shared,
            specific: specific_from_wire(
                entry
                    .specific
                    .ok_or(ProtocolError::MissingField("GrantEntry.specific"))?,
            )?,
        },
    })
}

fn wallet_from_wire(entry: &WalletEntry) -> Result<EvmWallet, ProtocolError> {
    Ok(EvmWallet {
        id: EvmWalletId::from_raw(entry.id),
        address: address_from_wire("WalletEntry.address", &entry.address)?,
    })
}

fn meaning_from_wire(
    meaning: Option<ProtoSpecificMeaning>,
) -> Result<TransactionMeaning, ProtocolError> {
    match meaning.and_then(|m| m.meaning) {
        Some(ProtoMeaning::EtherTransfer(m)) => Ok(TransactionMeaning::EtherTransfer {
            to: address_from_wire("EtherTransferMeaning.to", &m.to)?,
            value: u256_from_wire("EtherTransferMeaning.value", &m.value)?,
        }),
        Some(ProtoMeaning::TokenTransfer(m)) => {
            let token = m
                .token
                .ok_or(ProtocolError::MissingField("TokenTransferMeaning.token"))?;
            Ok(TransactionMeaning::TokenTransfer {
                token: TokenInfo {
                    symbol: token.symbol,
                    address: address_from_wire("TokenInfo.address", &token.address)?,
                    chain_id: token.chain_id,
                },
                to: address_from_wire("TokenTransferMeaning.to", &m.to)?,
                value: u256_from_wire("TokenTransferMeaning.value", &m.value)?,
            })
        }
        None => Err(ProtocolError::MissingField("SpecificMeaning.meaning")),
    }
}

fn violation_from_wire(violation: ProtoEvalViolation) -> Result<EvalViolation, ProtocolError> {
    Ok(match violation.kind {
        Some(ViolationKind::InvalidTarget(target)) => EvalViolation::InvalidTarget(
            address_from_wire("EvalViolation.invalid_target", &target)?,
        ),
        Some(ViolationKind::GasLimitExceeded(v)) => EvalViolation::GasLimitExceeded {
            max_gas_fee_per_gas: v
                .max_gas_fee_per_gas
                .as_deref()
                .map(|b| u256_from_wire("GasLimitExceededViolation.max_gas_fee_per_gas", b))
                .transpose()?,
            max_priority_fee_per_gas: v
                .max_priority_fee_per_gas
                .as_deref()
                .map(|b| u256_from_wire("GasLimitExceededViolation.max_priority_fee_per_gas", b))
                .transpose()?,
        },
        Some(ViolationKind::RateLimitExceeded(())) => EvalViolation::RateLimitExceeded,
        Some(ViolationKind::VolumetricLimitExceeded(())) => EvalViolation::VolumetricLimitExceeded,
        Some(ViolationKind::InvalidTime(())) => EvalViolation::InvalidTime,
        Some(ViolationKind::InvalidTransactionType(())) => EvalViolation::InvalidTransactionType,
        Some(ViolationKind::ChainIdMismatch(m)) => EvalViolation::ChainIdMismatch {
            expected: m.expected,
            actual: m.actual,
        },
        None => return Err(ProtocolError::MissingField("EvalViolation.kind")),
    })
}

fn eval_error_from_wire(
    error: ProtoTransactionEvalError,
) -> Result<TransactionEvalError, ProtocolError> {
    Ok(match error.kind {
        Some(EvalErrorKind::ContractCreationNotSupported(())) => {
            TransactionEvalError::ContractCreationNotSupported
        }
        Some(EvalErrorKind::UnsupportedTransactionType(())) => {
            TransactionEvalError::UnsupportedTransactionType
        }
        Some(EvalErrorKind::NoMatchingGrant(e)) => TransactionEvalError::NoMatchingGrant {
            meaning: meaning_from_wire(e.meaning)?,
        },
        Some(EvalErrorKind::PolicyViolations(e)) => TransactionEvalError::PolicyViolations {
            meaning: meaning_from_wire(e.meaning)?,
            violations: e
                .violations
                .into_iter()
                .map(violation_from_wire)
                .collect::<Result<_, _>>()?,
        },
        None => return Err(ProtocolError::MissingField("TransactionEvalError.kind")),
    })
}

/// Validates and encodes grant settings without sending them.
fn grant_to_wire(
    settings: &GrantSettings,
) -> Result<(ProtoSharedSettings, ProtoSpecificGrant), Error> {
    Ok((
        shared_to_wire(&settings.shared)?,
        specific_to_wire(&settings.specific)?,
    ))
}

impl OperatorClient {
    /// Creates a new EVM wallet.
    pub async fn create_evm_wallet(&self) -> Result<EvmWallet, Error> {
        self.require_phase(ConnectionPhase::Session)?;
        let response = self
            .request(evm_payload(EvmRequestPayload::WalletCreate(())))
            .await?;
        match expect_evm(response)? {
            EvmResponsePayload::WalletCreate(r) => match r.result {
                Some(WalletCreateResult::Wallet(wallet)) => Ok(wallet_from_wire(&wallet)?),
                Some(WalletCreateResult::Error(code)) => Err(EvmError::from_wire(code).into()),
                None => Err(ProtocolError::MissingField("WalletCreateResponse.result").into()),
            },
            _ => Err(unexpected("evm wallet create")),
        }
    }

    /// Lists EVM wallets.
    pub async fn list_evm_wallets(&self) -> Result<Vec<EvmWallet>, Error> {
        self.require_phase(ConnectionPhase::Session)?;
        let response = self
            .request(evm_payload(EvmRequestPayload::WalletList(())))
            .await?;
        match expect_evm(response)? {
            EvmResponsePayload::WalletList(r) => match r.result {
                Some(WalletListResult::Wallets(list)) => Ok(list
                    .wallets
                    .iter()
                    .map(wallet_from_wire)
                    .collect::<Result<_, _>>()?),
                Some(WalletListResult::Error(code)) => Err(EvmError::from_wire(code).into()),
                None => Err(ProtocolError::MissingField("WalletListResponse.result").into()),
            },
            _ => Err(unexpected("evm wallet list")),
        }
    }

    /// Creates a grant. Windows must be whole seconds.
    pub async fn create_evm_grant(&self, settings: &GrantSettings) -> Result<GrantId, Error> {
        self.require_phase(ConnectionPhase::Session)?;
        let (shared, specific) = grant_to_wire(settings)?;
        let response = self
            .request(evm_payload(EvmRequestPayload::GrantCreate(
                EvmGrantCreateRequest {
                    shared: Some(shared),
                    specific: Some(specific),
                },
            )))
            .await?;
        match expect_evm(response)? {
            EvmResponsePayload::GrantCreate(r) => match r.result {
                Some(GrantCreateResult::GrantId(id)) => Ok(GrantId::from_raw(id)),
                Some(GrantCreateResult::Error(code)) => Err(EvmError::from_wire(code).into()),
                None => Err(ProtocolError::MissingField("EvmGrantCreateResponse.result").into()),
            },
            _ => Err(unexpected("evm grant create")),
        }
    }

    /// Deletes a grant.
    ///
    /// **Refused locally** with [`Error::NotSupportedByServer`] while
    /// [`SERVER_IMPLEMENTS_GRANT_DELETE`] is `false`: the server's session
    /// handler is a `todo!()` that panics the session actor, after which the
    /// session is unusable.
    pub async fn delete_evm_grant(&self, grant_id: GrantId) -> Result<(), Error> {
        self.require_phase(ConnectionPhase::Session)?;
        if !SERVER_IMPLEMENTS_GRANT_DELETE {
            return Err(Error::NotSupportedByServer {
                request: "evm.grant_delete",
            });
        }
        let response = self
            .request(evm_payload(EvmRequestPayload::GrantDelete(
                EvmGrantDeleteRequest {
                    grant_id: grant_id.to_raw(),
                },
            )))
            .await?;
        match expect_evm(response)? {
            EvmResponsePayload::GrantDelete(r) => match r.result {
                Some(GrantDeleteResult::Ok(())) => Ok(()),
                Some(GrantDeleteResult::Error(code)) => Err(EvmError::from_wire(code).into()),
                None => Err(ProtocolError::MissingField("EvmGrantDeleteResponse.result").into()),
            },
            _ => Err(unexpected("evm grant delete")),
        }
    }

    /// Lists grants, optionally restricted to one wallet access.
    ///
    /// The filter is sent on the wire (`EvmGrantListRequest.wallet_access_id`)
    /// but the server currently ignores it, so it is also applied client-side.
    pub async fn list_evm_grants(
        &self,
        wallet_access_id: Option<WalletAccessId>,
    ) -> Result<Vec<GrantEntry>, Error> {
        self.require_phase(ConnectionPhase::Session)?;
        let response = self
            .request(evm_payload(EvmRequestPayload::GrantList(
                EvmGrantListRequest {
                    wallet_access_id: wallet_access_id.map(WalletAccessId::to_raw),
                },
            )))
            .await?;
        let grants: Vec<GrantEntry> = match expect_evm(response)? {
            EvmResponsePayload::GrantList(r) => match r.result {
                Some(GrantListResult::Grants(list)) => list
                    .grants
                    .into_iter()
                    .map(grant_entry_from_wire)
                    .collect::<Result<_, _>>()?,
                Some(GrantListResult::Error(code)) => return Err(EvmError::from_wire(code).into()),
                None => {
                    return Err(ProtocolError::MissingField("EvmGrantListResponse.result").into());
                }
            },
            _ => return Err(unexpected("evm grant list")),
        };
        Ok(match wallet_access_id {
            Some(filter) => grants
                .into_iter()
                .filter(|g| g.wallet_access_id == filter)
                .collect(),
            None => grants,
        })
    }

    /// Asks the server to sign an EIP-1559 transaction on behalf of an SDK
    /// client (`operator.evm.SignTransactionRequest`). The transaction is sent
    /// RLP-encoded as the server decodes it (`TxEip1559::decode`, no type byte).
    ///
    /// The server only signs for SDK clients that are currently connected /
    /// approved in this operator session; otherwise it terminates the stream
    /// with `PERMISSION_DENIED`.
    pub async fn sign_transaction(
        &self,
        client_id: SdkClientId,
        wallet_address: Address,
        transaction: &TxEip1559,
    ) -> Result<SignTransactionOutcome, Error> {
        self.require_phase(ConnectionPhase::Session)?;
        let mut rlp_transaction = Vec::with_capacity(transaction.length());
        transaction.encode(&mut rlp_transaction);
        let response = self
            .request(evm_payload(EvmRequestPayload::SignTransaction(
                SignTransactionRequest {
                    client_id: client_id.to_raw(),
                    request: Some(EvmSignTransactionRequest {
                        wallet_address: address_to_wire(wallet_address),
                        rlp_transaction,
                    }),
                },
            )))
            .await?;
        match expect_evm(response)? {
            EvmResponsePayload::SignTransaction(r) => match r.result {
                Some(SignResult::Signature(bytes)) => Signature::try_from(bytes.as_slice())
                    .map(SignTransactionOutcome::Signed)
                    .map_err(|e| {
                        ProtocolError::invalid(
                            "EvmSignTransactionResponse.signature",
                            e.to_string(),
                        )
                        .into()
                    }),
                Some(SignResult::EvalError(error)) => Ok(SignTransactionOutcome::Rejected(
                    eval_error_from_wire(error)?,
                )),
                Some(SignResult::Error(code)) => Err(EvmError::from_wire(code).into()),
                None => {
                    Err(ProtocolError::MissingField("EvmSignTransactionResponse.result").into())
                }
            },
            _ => Err(unexpected("evm sign transaction")),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone as _;

    fn sample_settings() -> GrantSettings {
        GrantSettings {
            shared: SharedGrantSettings {
                wallet_access_id: WalletAccessId::from_raw(3),
                chain_id: 1,
                valid_from: Utc.timestamp_opt(1_700_000_000, 0).single(),
                valid_until: None,
                max_gas_fee_per_gas: Some(U256::from(50_000_000_000_u64)),
                max_priority_fee_per_gas: None,
                rate_limit: Some(TransactionRateLimit {
                    count: 10,
                    window: Duration::from_hours(1),
                }),
            },
            specific: SpecificGrantSettings::TokenTransfer(TokenTransferSettings {
                token_contract: Address::repeat_byte(0x11),
                target: Some(Address::repeat_byte(0x22)),
                volume_limits: vec![VolumeRateLimit {
                    max_volume: U256::MAX,
                    window: Duration::from_hours(24),
                }],
            }),
        }
    }

    #[test]
    fn grant_settings_round_trip_through_wire_types() {
        let settings = sample_settings();
        let (shared, specific) = grant_to_wire(&settings).expect("encodes");
        let entry = ProtoGrantEntry {
            id: 9,
            wallet_access_id: 3,
            shared: Some(shared),
            specific: Some(specific),
        };
        let decoded = grant_entry_from_wire(entry).expect("decodes");
        assert_eq!(decoded.settings, settings, "lossless round trip");
        assert_eq!(decoded.id, GrantId::from_raw(9), "id");
    }

    #[test]
    fn grant_entry_with_mismatched_wallet_access_ids_is_rejected() {
        let (shared, specific) = grant_to_wire(&sample_settings()).expect("encodes");
        let entry = ProtoGrantEntry {
            id: 9,
            wallet_access_id: 4,
            shared: Some(shared),
            specific: Some(specific),
        };
        assert!(
            matches!(
                grant_entry_from_wire(entry),
                Err(ProtocolError::InvalidField {
                    field: "GrantEntry.wallet_access_id",
                    ..
                })
            ),
            "duplicate id must agree with shared settings"
        );
    }

    #[test]
    fn sub_second_windows_are_rejected() {
        let mut settings = sample_settings();
        settings.shared.rate_limit = Some(TransactionRateLimit {
            count: 1,
            window: Duration::from_millis(10),
        });
        assert!(
            matches!(grant_to_wire(&settings), Err(Error::InvalidInput(_))),
            "rejected"
        );
    }

    #[test]
    fn eval_errors_decode() {
        let wire = ProtoTransactionEvalError {
            kind: Some(EvalErrorKind::PolicyViolations(
                arbiter_proto::proto::shared::evm::PolicyViolationsError {
                    meaning: Some(ProtoSpecificMeaning {
                        meaning: Some(ProtoMeaning::EtherTransfer(
                            arbiter_proto::proto::shared::evm::EtherTransferMeaning {
                                to: vec![0x33; 20],
                                value: u256_to_wire(U256::from(5_u8)),
                            },
                        )),
                    }),
                    violations: vec![ProtoEvalViolation {
                        kind: Some(ViolationKind::RateLimitExceeded(())),
                    }],
                },
            )),
        };
        assert_eq!(
            eval_error_from_wire(wire),
            Ok(TransactionEvalError::PolicyViolations {
                meaning: TransactionMeaning::EtherTransfer {
                    to: Address::repeat_byte(0x33),
                    value: U256::from(5_u8),
                },
                violations: vec![EvalViolation::RateLimitExceeded],
            }),
            "policy violations decode"
        );
    }
}
