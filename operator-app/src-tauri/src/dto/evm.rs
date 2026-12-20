//! EVM wallets, grants and the token registry.
//!
//! Input conversions validate every field and report the failing one as a
//! dotted path (`shared.chain_id`, `specific.targets[2]`), matching the field
//! names of these DTOs so the UI can attach the message to its form field.

use super::scalars::{
    ChainId, DecimalI64, DecimalU256, EvmAddress, EvmGrantId, EvmWalletId, UtcTimestamp,
    WalletAccessId,
};
use crate::error::AppError;

use arbiter_operator_client::evm as client;
use arbiter_tokens_registry::evm::nonfungible::{TOKENS, TokenInfo};
use serde::{Deserialize, Serialize};
use specta::Type;

/// An EVM wallet held by the vault (`evm.WalletEntry`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
pub struct EvmWallet {
    /// Id.
    pub id: EvmWalletId,
    /// EIP-55 address.
    pub address: EvmAddress,
}

impl From<client::EvmWallet> for EvmWallet {
    fn from(wallet: client::EvmWallet) -> Self {
        Self {
            id: wallet.id.into(),
            address: wallet.address.into(),
        }
    }
}

/// At most `count` transactions per `window_secs` (`evm.TransactionRateLimit`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct TransactionRateLimit {
    /// Maximum number of transactions in the window.
    pub count: u32,
    /// Sliding window in whole seconds (> 0).
    pub window_secs: DecimalI64,
}

/// At most `max_volume` per `window_secs` (`evm.VolumeRateLimit`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct VolumeRateLimit {
    /// Maximum cumulative volume: wei for ether grants, token base units for
    /// token grants.
    pub max_volume: DecimalU256,
    /// Sliding window in whole seconds (> 0).
    pub window_secs: DecimalI64,
}

/// Settings common to every grant (`evm.SharedSettings`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
pub struct SharedGrantSettings {
    /// The SDK-client ↔ wallet access the grant applies to.
    pub wallet_access_id: WalletAccessId,
    /// Chain id; required and matched exactly by the server.
    pub chain_id: ChainId,
    /// Start of validity.
    pub valid_from: Option<UtcTimestamp>,
    /// End of validity; must be after `valid_from`.
    pub valid_until: Option<UtcTimestamp>,
    /// Cap on `max_fee_per_gas`, wei.
    pub max_gas_fee_per_gas: Option<DecimalU256>,
    /// Cap on `max_priority_fee_per_gas`, wei.
    pub max_priority_fee_per_gas: Option<DecimalU256>,
    /// Transaction-count limit.
    pub rate_limit: Option<TransactionRateLimit>,
}

/// Policy-specific part of a grant (`evm.SpecificGrant`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(tag = "type")]
pub enum SpecificGrant {
    /// Plain ether transfers to `targets`.
    EtherTransfer {
        /// Allowed recipients (at least one: an empty list matches nothing).
        targets: Vec<EvmAddress>,
        /// Volume limit in wei (required by the server).
        limit: VolumeRateLimit,
    },
    /// ERC-20 `transfer` of `token_contract`.
    TokenTransfer {
        /// Token contract. Only registry tokens are classified by the server.
        token_contract: EvmAddress,
        /// Allowed recipient; `null` = any recipient.
        target: Option<EvmAddress>,
        /// Zero or more volume limits in token base units.
        volume_limits: Vec<VolumeRateLimit>,
    },
}

/// Input of `evmGrantCreate`.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Type)]
pub struct NewEvmGrant {
    /// Shared settings.
    pub shared: SharedGrantSettings,
    /// Policy-specific settings.
    pub specific: SpecificGrant,
}

/// A stored grant (`evm.GrantEntry`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
pub struct EvmGrant {
    /// Id (opaque: the shared-settings row id).
    pub id: EvmGrantId,
    /// Shared settings.
    pub shared: SharedGrantSettings,
    /// Policy-specific settings.
    pub specific: SpecificGrant,
}

/// A token from Arbiter's built-in ERC-20 registry (local, no wire traffic).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
pub struct KnownToken {
    /// Name.
    pub name: String,
    /// Ticker symbol.
    pub symbol: String,
    /// Decimals for display (`formatUnits`).
    pub decimals: u32,
    /// Contract address.
    pub contract: EvmAddress,
    /// Chain id.
    pub chain_id: ChainId,
}

impl From<&TokenInfo> for KnownToken {
    fn from(token: &TokenInfo) -> Self {
        // `logo_uri` is dropped on purpose: no remote origins.
        Self {
            name: token.name.to_owned(),
            symbol: token.symbol.to_owned(),
            decimals: token.decimals,
            contract: token.contract.into(),
            chain_id: token.chain.into(),
        }
    }
}

/// Registry tokens, optionally for one chain, sorted by chain then symbol.
pub fn known_tokens(chain_id: Option<u64>) -> Vec<KnownToken> {
    let mut tokens: Vec<&TokenInfo> = TOKENS
        .iter()
        .copied()
        .filter(|t| chain_id.is_none_or(|c| t.chain == c))
        .collect();
    tokens.sort_by(|a, b| (a.chain, a.symbol, a.name).cmp(&(b.chain, b.symbol, b.name)));
    tokens.into_iter().map(KnownToken::from).collect()
}

// ---------------------------------------------------------------------------
// Output conversions (infallible: the client crate already validated the wire).

impl From<&client::TransactionRateLimit> for TransactionRateLimit {
    fn from(limit: &client::TransactionRateLimit) -> Self {
        Self {
            count: limit.count,
            window_secs: limit.window.into(),
        }
    }
}

impl From<&client::VolumeRateLimit> for VolumeRateLimit {
    fn from(limit: &client::VolumeRateLimit) -> Self {
        Self {
            max_volume: limit.max_volume.into(),
            window_secs: limit.window.into(),
        }
    }
}

impl From<&client::SharedGrantSettings> for SharedGrantSettings {
    fn from(shared: &client::SharedGrantSettings) -> Self {
        Self {
            wallet_access_id: shared.wallet_access_id.into(),
            chain_id: shared.chain_id.into(),
            valid_from: shared.valid_from.map(Into::into),
            valid_until: shared.valid_until.map(Into::into),
            max_gas_fee_per_gas: shared.max_gas_fee_per_gas.map(Into::into),
            max_priority_fee_per_gas: shared.max_priority_fee_per_gas.map(Into::into),
            rate_limit: shared.rate_limit.as_ref().map(Into::into),
        }
    }
}

impl From<&client::SpecificGrantSettings> for SpecificGrant {
    fn from(specific: &client::SpecificGrantSettings) -> Self {
        match specific {
            client::SpecificGrantSettings::EtherTransfer(s) => Self::EtherTransfer {
                targets: s.targets.iter().copied().map(Into::into).collect(),
                limit: (&s.limit).into(),
            },
            client::SpecificGrantSettings::TokenTransfer(s) => Self::TokenTransfer {
                token_contract: s.token_contract.into(),
                target: s.target.map(Into::into),
                volume_limits: s.volume_limits.iter().map(Into::into).collect(),
            },
        }
    }
}

impl From<client::GrantEntry> for EvmGrant {
    fn from(entry: client::GrantEntry) -> Self {
        Self {
            id: entry.id.into(),
            shared: (&entry.settings.shared).into(),
            specific: (&entry.settings.specific).into(),
        }
    }
}

// ---------------------------------------------------------------------------
// Input conversions (validating).

impl TransactionRateLimit {
    fn parse(&self, field: &str) -> Result<client::TransactionRateLimit, AppError> {
        Ok(client::TransactionRateLimit {
            count: self.count,
            window: self
                .window_secs
                .parse_window(&format!("{field}.window_secs"))?,
        })
    }
}

impl VolumeRateLimit {
    fn parse(&self, field: &str) -> Result<client::VolumeRateLimit, AppError> {
        Ok(client::VolumeRateLimit {
            max_volume: self.max_volume.parse(&format!("{field}.max_volume"))?,
            window: self
                .window_secs
                .parse_window(&format!("{field}.window_secs"))?,
        })
    }
}

impl SharedGrantSettings {
    /// Validates and converts; field paths start with `shared.`.
    pub fn parse(&self) -> Result<client::SharedGrantSettings, AppError> {
        let valid_from = self
            .valid_from
            .as_ref()
            .map(|t| t.parse("shared.valid_from"))
            .transpose()?;
        let valid_until = self
            .valid_until
            .as_ref()
            .map(|t| t.parse("shared.valid_until"))
            .transpose()?;
        if let (Some(from), Some(until)) = (valid_from, valid_until)
            && from >= until
        {
            return Err(AppError::Validation {
                field: "shared.valid_until".to_owned(),
                message: "must be after valid_from".to_owned(),
            });
        }
        Ok(client::SharedGrantSettings {
            wallet_access_id: self.wallet_access_id.into(),
            chain_id: self.chain_id.parse("shared.chain_id")?,
            valid_from,
            valid_until,
            max_gas_fee_per_gas: self
                .max_gas_fee_per_gas
                .as_ref()
                .map(|v| v.parse("shared.max_gas_fee_per_gas"))
                .transpose()?,
            max_priority_fee_per_gas: self
                .max_priority_fee_per_gas
                .as_ref()
                .map(|v| v.parse("shared.max_priority_fee_per_gas"))
                .transpose()?,
            rate_limit: self
                .rate_limit
                .as_ref()
                .map(|l| l.parse("shared.rate_limit"))
                .transpose()?,
        })
    }
}

impl SpecificGrant {
    /// Validates and converts; field paths start with `specific.`.
    pub fn parse(&self) -> Result<client::SpecificGrantSettings, AppError> {
        match self {
            Self::EtherTransfer { targets, limit } => {
                if targets.is_empty() {
                    return Err(AppError::Validation {
                        field: "specific.targets".to_owned(),
                        message: "needs at least one recipient (an empty list matches nothing)"
                            .to_owned(),
                    });
                }
                Ok(client::SpecificGrantSettings::EtherTransfer(
                    client::EtherTransferSettings {
                        targets: targets
                            .iter()
                            .enumerate()
                            .map(|(i, t)| t.parse(&format!("specific.targets[{i}]")))
                            .collect::<Result<_, _>>()?,
                        limit: limit.parse("specific.limit")?,
                    },
                ))
            }
            Self::TokenTransfer {
                token_contract,
                target,
                volume_limits,
            } => Ok(client::SpecificGrantSettings::TokenTransfer(
                client::TokenTransferSettings {
                    token_contract: token_contract.parse("specific.token_contract")?,
                    target: target
                        .as_ref()
                        .map(|t| t.parse("specific.target"))
                        .transpose()?,
                    volume_limits: volume_limits
                        .iter()
                        .enumerate()
                        .map(|(i, l)| l.parse(&format!("specific.volume_limits[{i}]")))
                        .collect::<Result<_, _>>()?,
                },
            )),
        }
    }
}

impl NewEvmGrant {
    /// Validates and converts.
    pub fn parse(&self) -> Result<client::GrantSettings, AppError> {
        Ok(client::GrantSettings {
            shared: self.shared.parse()?,
            specific: self.specific.parse()?,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use alloy_primitives::{Address, U256};

    fn sample() -> NewEvmGrant {
        NewEvmGrant {
            shared: SharedGrantSettings {
                wallet_access_id: WalletAccessId(4),
                chain_id: ChainId::from("1"),
                valid_from: Some(UtcTimestamp::from("2026-12-18T00:00:00Z")),
                valid_until: Some(UtcTimestamp::from("2027-12-18T00:00:00Z")),
                max_gas_fee_per_gas: Some(DecimalU256::from("100000000000")),
                max_priority_fee_per_gas: None,
                rate_limit: Some(TransactionRateLimit {
                    count: 10,
                    window_secs: DecimalI64::from("3600"),
                }),
            },
            specific: SpecificGrant::EtherTransfer {
                targets: vec![EvmAddress::from(Address::repeat_byte(0x22))],
                limit: VolumeRateLimit {
                    max_volume: DecimalU256::from("1500000000000000000"),
                    window_secs: DecimalI64::from("86400"),
                },
            },
        }
    }

    fn validation_field(result: Result<client::GrantSettings, AppError>) -> String {
        match result {
            Err(AppError::Validation { field, .. }) => field,
            other => panic!("expected validation error, got {other:?}"),
        }
    }

    #[test]
    fn grant_round_trips_losslessly() {
        let input = sample();
        let settings = input.parse().expect("valid");
        assert_eq!(settings.shared.chain_id, 1, "chain");
        assert_eq!(
            settings.shared.max_gas_fee_per_gas,
            Some(U256::from(100_000_000_000_u64)),
            "gas cap"
        );
        let entry = client::GrantEntry {
            id: arbiter_operator_client::GrantId::from_raw(3),
            wallet_access_id: settings.shared.wallet_access_id,
            settings,
        };
        let out = EvmGrant::from(entry);
        assert_eq!(
            out.shared, input.shared,
            "shared settings survive the round trip"
        );
        assert_eq!(
            out.specific, input.specific,
            "specific settings survive the round trip"
        );
        assert_eq!(out.id, EvmGrantId(3), "id");
    }

    #[test]
    fn token_grant_round_trips() {
        let input = NewEvmGrant {
            specific: SpecificGrant::TokenTransfer {
                token_contract: EvmAddress::from(Address::repeat_byte(0x11)),
                target: None,
                volume_limits: vec![VolumeRateLimit {
                    max_volume: DecimalU256::from(U256::MAX),
                    window_secs: DecimalI64::from("604800"),
                }],
            },
            ..sample()
        };
        let settings = input.parse().expect("valid");
        let back = SpecificGrant::from(&settings.specific);
        assert_eq!(back, input.specific, "token grant round trip");
        let json = serde_json::to_value(&back).expect("json");
        assert_eq!(json["type"], "TokenTransfer", "tag");
        assert_eq!(json["target"], serde_json::Value::Null, "any recipient");
    }

    #[test]
    fn invalid_fields_are_named() {
        let mut g = sample();
        g.shared.chain_id = ChainId::from("one");
        assert_eq!(validation_field(g.parse()), "shared.chain_id", "chain");

        let mut g = sample();
        g.shared.valid_until = Some(UtcTimestamp::from("2020-01-01T00:00:00Z"));
        assert_eq!(
            validation_field(g.parse()),
            "shared.valid_until",
            "ordering"
        );

        let mut g = sample();
        g.shared.rate_limit = Some(TransactionRateLimit {
            count: 1,
            window_secs: DecimalI64::from("0"),
        });
        assert_eq!(
            validation_field(g.parse()),
            "shared.rate_limit.window_secs",
            "zero window"
        );

        let mut g = sample();
        g.specific = SpecificGrant::EtherTransfer {
            targets: vec![
                EvmAddress::from(Address::repeat_byte(1)),
                EvmAddress::from("0x12"),
            ],
            limit: VolumeRateLimit {
                max_volume: DecimalU256::from("1"),
                window_secs: DecimalI64::from("1"),
            },
        };
        assert_eq!(
            validation_field(g.parse()),
            "specific.targets[1]",
            "second target"
        );

        let mut g = sample();
        g.specific = SpecificGrant::EtherTransfer {
            targets: vec![],
            limit: VolumeRateLimit {
                max_volume: DecimalU256::from("1"),
                window_secs: DecimalI64::from("1"),
            },
        };
        assert_eq!(
            validation_field(g.parse()),
            "specific.targets",
            "no targets"
        );

        let mut g = sample();
        g.specific = SpecificGrant::TokenTransfer {
            token_contract: EvmAddress::from(Address::repeat_byte(1)),
            target: None,
            volume_limits: vec![VolumeRateLimit {
                max_volume: DecimalU256::from("-1"),
                window_secs: DecimalI64::from("1"),
            }],
        };
        assert_eq!(
            validation_field(g.parse()),
            "specific.volume_limits[0].max_volume",
            "volume"
        );
    }

    #[test]
    fn known_tokens_filter_by_chain() {
        let all = known_tokens(None);
        assert!(!all.is_empty(), "registry is not empty");
        let sepolia = known_tokens(Some(11_155_111));
        assert!(!sepolia.is_empty(), "sepolia has tokens");
        assert!(
            sepolia.iter().all(|t| t.chain_id.as_str() == "11155111"),
            "only sepolia"
        );
        assert!(
            known_tokens(Some(424_242_424_242)).is_empty(),
            "unknown chain"
        );
    }
}
