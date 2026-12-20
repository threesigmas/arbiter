//! Scalars and identifiers that cross the IPC boundary.
//!
//! 64-bit and 256-bit integers cross as canonical decimal **strings**
//! (`DecimalI64`, `DecimalU256`, `ChainId`). They deserialize
//! without validation so that a malformed value reaches the command and is
//! reported as a typed [`AppError::Validation`] naming the field, instead of a
//! framework-level argument error. Every input value is validated with
//! `parse(field)` before it is used.

use crate::error::AppError;

use alloy_primitives::{Address, U256};
use arbiter_operator_client as client;
use chrono::{DateTime, SecondsFormat, Utc};
use serde::{Deserialize, Serialize};
use sha2::{Digest as _, Sha256};
use specta::Type;
use std::{fmt, str::FromStr as _};
use zeroize::Zeroizing;

macro_rules! id_dto {
    ($(#[$meta:meta])* $name:ident => $client:ty) => {
        $(#[$meta])*
        #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize, Type)]
        #[serde(transparent)]
        pub struct $name(pub i32);

        impl From<$client> for $name {
            fn from(id: $client) -> Self {
                Self(id.to_raw())
            }
        }

        impl From<$name> for $client {
            fn from(id: $name) -> Self {
                <$client>::from_raw(id.0)
            }
        }
    };
}

id_dto!(
    /// `sdk_client.Entry.id`, `WalletAccess.sdk_client_id`.
    SdkClientId => client::SdkClientId
);
id_dto!(
    /// `evm.WalletEntry.id`, `WalletAccess.wallet_id`.
    EvmWalletId => client::EvmWalletId
);
id_dto!(
    /// `sdk_client.WalletAccessEntry.id`, `SharedSettings.wallet_access_id`.
    WalletAccessId => client::WalletAccessId
);
id_dto!(
    /// `evm.GrantEntry.id` (opaque: the shared-settings row id).
    EvmGrantId => client::GrantId
);

fn invalid(field: &str, message: impl Into<String>) -> AppError {
    AppError::Validation {
        field: field.to_owned(),
        message: message.into(),
    }
}

/// Checks the canonical unsigned decimal form: ASCII digits only, no sign, no
/// leading zeros (except `"0"` itself), at most `max_digits` digits.
fn check_unsigned_digits(field: &str, s: &str, max_digits: usize) -> Result<(), AppError> {
    if s.is_empty() {
        return Err(invalid(field, "must not be empty"));
    }
    if !s.bytes().all(|b| b.is_ascii_digit()) {
        return Err(invalid(field, "must be a decimal integer (digits only)"));
    }
    if s.len() > 1 && s.starts_with('0') {
        return Err(invalid(field, "must not have leading zeros"));
    }
    if s.len() > max_digits {
        return Err(invalid(field, "is out of range"));
    }
    Ok(())
}

/// Parses a canonical unsigned decimal `u64`.
fn parse_u64(field: &str, s: &str) -> Result<u64, AppError> {
    check_unsigned_digits(field, s, 20)?;
    s.parse::<u64>()
        .map_err(|_| invalid(field, "does not fit in 64 bits"))
}

/// `i64` as a canonical decimal string (optional leading `-`, never `-0`).
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize, Type)]
#[serde(transparent)]
pub struct DecimalI64(String);

impl DecimalI64 {
    /// Validates and parses the value; `field` names it in the error.
    pub fn parse(&self, field: &str) -> Result<i64, AppError> {
        let digits = self.0.strip_prefix('-').unwrap_or(&self.0);
        check_unsigned_digits(field, digits, 19)?;
        if self.0.starts_with('-') && digits == "0" {
            return Err(invalid(field, "must not be negative zero"));
        }
        self.0
            .parse::<i64>()
            .map_err(|_| invalid(field, "does not fit in a signed 64-bit integer"))
    }

    /// Validates a whole-seconds window: strictly positive.
    pub fn parse_window(&self, field: &str) -> Result<std::time::Duration, AppError> {
        let secs = self.parse(field)?;
        let secs = u64::try_from(secs)
            .ok()
            .filter(|s| *s > 0)
            .ok_or_else(|| invalid(field, "must be a positive number of seconds"))?;
        Ok(std::time::Duration::from_secs(secs))
    }

    /// The raw string.
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl From<i64> for DecimalI64 {
    fn from(value: i64) -> Self {
        Self(value.to_string())
    }
}

impl From<&str> for DecimalI64 {
    fn from(value: &str) -> Self {
        Self(value.to_owned())
    }
}

/// Window length in whole seconds, as carried by the protocol.
impl From<std::time::Duration> for DecimalI64 {
    fn from(value: std::time::Duration) -> Self {
        // `Duration::as_secs` is `u64`; print it directly so nothing is lost
        // even above `i64::MAX` (the client crate never produces such values).
        Self(value.as_secs().to_string())
    }
}

/// `U256` as a canonical decimal string (wei, token base units).
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize, Type)]
#[serde(transparent)]
pub struct DecimalU256(String);

impl DecimalU256 {
    /// Validates and parses the value; `field` names it in the error.
    pub fn parse(&self, field: &str) -> Result<U256, AppError> {
        check_unsigned_digits(field, &self.0, 78)?;
        U256::from_str_radix(&self.0, 10).map_err(|_| invalid(field, "does not fit in 256 bits"))
    }

    /// The raw string.
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl From<U256> for DecimalU256 {
    fn from(value: U256) -> Self {
        Self(value.to_string())
    }
}

impl From<&str> for DecimalU256 {
    fn from(value: &str) -> Self {
        Self(value.to_owned())
    }
}

/// EVM chain id (proto `uint64`) as a canonical decimal string.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize, Type)]
#[serde(transparent)]
pub struct ChainId(String);

impl ChainId {
    /// Validates and parses the value; `field` names it in the error.
    pub fn parse(&self, field: &str) -> Result<u64, AppError> {
        parse_u64(field, &self.0)
    }

    /// The raw string.
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl From<u64> for ChainId {
    fn from(value: u64) -> Self {
        Self(value.to_string())
    }
}

impl From<&str> for ChainId {
    fn from(value: &str) -> Self {
        Self(value.to_owned())
    }
}

/// `0x` + 40 hex digits. Output is EIP-55 checksummed; input may be all lower
/// or all upper case, and mixed case must pass the checksum.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize, Type)]
#[serde(transparent)]
pub struct EvmAddress(String);

impl EvmAddress {
    /// Validates and parses the value; `field` names it in the error.
    pub fn parse(&self, field: &str) -> Result<Address, AppError> {
        let s = self.0.as_str();
        let hex = s
            .strip_prefix("0x")
            .ok_or_else(|| invalid(field, "must start with 0x"))?;
        if hex.len() != 40 || !hex.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err(invalid(field, "must be 0x followed by 40 hex digits"));
        }
        let has_lower = hex.bytes().any(|b| b.is_ascii_lowercase());
        let has_upper = hex.bytes().any(|b| b.is_ascii_uppercase());
        if has_lower && has_upper {
            Address::parse_checksummed(s, None)
                .map_err(|_| invalid(field, "has an invalid EIP-55 checksum"))
        } else {
            Address::from_str(s).map_err(|_| invalid(field, "is not a valid address"))
        }
    }

    /// The raw string.
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl From<Address> for EvmAddress {
    fn from(value: Address) -> Self {
        Self(value.to_checksum(None))
    }
}

impl From<&str> for EvmAddress {
    fn from(value: &str) -> Self {
        Self(value.to_owned())
    }
}

/// RFC 3339 timestamp in UTC, e.g. `"2026-12-18T09:30:00Z"`.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize, Type)]
#[serde(transparent)]
pub struct UtcTimestamp(String);

impl UtcTimestamp {
    /// Validates and parses the value (any RFC 3339 offset is accepted and
    /// converted to UTC); `field` names it in the error.
    pub fn parse(&self, field: &str) -> Result<DateTime<Utc>, AppError> {
        DateTime::parse_from_rfc3339(&self.0)
            .map(|t| t.with_timezone(&Utc))
            .map_err(|_| invalid(field, "must be an RFC 3339 timestamp"))
    }

    /// The raw string.
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl From<DateTime<Utc>> for UtcTimestamp {
    fn from(value: DateTime<Utc>) -> Self {
        Self(value.to_rfc3339_opts(SecondsFormat::AutoSi, true))
    }
}

impl From<&str> for UtcTimestamp {
    fn from(value: &str) -> Self {
        Self(value.to_owned())
    }
}

/// SHA-256 as 64 lowercase hex characters. The UI groups it by 4.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize, Type)]
#[serde(transparent)]
pub struct Fingerprint(String);

impl Fingerprint {
    /// SHA-256 of `bytes`.
    pub fn of(bytes: &[u8]) -> Self {
        Self(hex_lower(&Sha256::digest(bytes)))
    }

    /// The raw string.
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// Validates the 64-lowercase-hex form.
fn check_sha256_hex(field: &str, s: &str) -> Result<(), AppError> {
    if s.len() == 64 && s.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')) {
        Ok(())
    } else {
        Err(invalid(field, "must be 64 lowercase hex characters"))
    }
}

pub(crate) fn hex_lower(bytes: &[u8]) -> String {
    use fmt::Write as _;
    bytes.iter().fold(String::with_capacity(64), |mut out, b| {
        let _ = write!(out, "{b:02x}");
        out
    })
}

/// Shell-assigned callout id: hex SHA-256 of the SDK client's public key.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize, Type)]
#[serde(transparent)]
pub struct CalloutId(String);

impl CalloutId {
    /// Id of the callout for `pubkey`.
    pub fn for_public_key(pubkey: &client::authn::PublicKey) -> Self {
        Self(Fingerprint::of(&pubkey.to_bytes()).0)
    }

    /// Validates the 64-lowercase-hex form; `field` names it in the error.
    pub fn validate(&self, field: &str) -> Result<(), AppError> {
        check_sha256_hex(field, &self.0)
    }

    /// The raw string.
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl From<&str> for CalloutId {
    fn from(value: &str) -> Self {
        Self(value.to_owned())
    }
}

/// Input-only passphrase. The `String` the IPC layer deserialized is moved
/// (not copied) into a [`Zeroizing`] buffer, so it is wiped on drop. Never
/// serialized, never logged.
#[derive(Deserialize, Type)]
#[serde(from = "String")]
pub struct Passphrase(#[specta(type = String)] Zeroizing<String>);

impl Passphrase {
    /// Moves the passphrase's heap buffer (no copy) into the client crate's
    /// [`client::Passphrase`], which wipes it on drop on every path (success,
    /// error, timeout). The emptied `Zeroizing` source drops here.
    pub fn into_client(mut self) -> client::Passphrase {
        client::Passphrase::new(std::mem::take(&mut *self.0).into_bytes())
    }

    /// Whether the passphrase is empty.
    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }
}

impl From<String> for Passphrase {
    fn from(value: String) -> Self {
        Self(Zeroizing::new(value))
    }
}

impl fmt::Debug for Passphrase {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Passphrase([redacted])")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn field_of(err: AppError) -> String {
        match err {
            AppError::Validation { field, .. } => field,
            other => panic!("expected a validation error, got {other:?}"),
        }
    }

    #[test]
    fn u64_chain_id_round_trips_and_rejects_bad_input() {
        for value in [0, 1, 42, u64::MAX] {
            let dto = ChainId::from(value);
            assert_eq!(dto.parse("f").expect("valid"), value, "round trip {value}");
            let json = serde_json::to_string(&dto).expect("serializes");
            assert_eq!(json, format!("\"{value}\""), "crosses as a string");
            let back: ChainId = serde_json::from_str(&json).expect("deserializes");
            assert_eq!(back, dto, "json round trip");
        }
        for bad in [
            "",
            "-1",
            "+1",
            "01",
            "1.0",
            "1e3",
            " 1",
            "18446744073709551616",
            "0x10",
        ] {
            assert_eq!(
                field_of(ChainId::from(bad).parse("amount").expect_err(bad)),
                "amount",
                "{bad}"
            );
        }
        assert!(
            serde_json::from_str::<ChainId>("42").is_err(),
            "a JSON number is not accepted"
        );
    }

    #[test]
    fn decimal_i64_round_trips_and_rejects_bad_input() {
        for value in [i64::MIN, -1, 0, 1, i64::MAX] {
            let dto = DecimalI64::from(value);
            assert_eq!(dto.parse("f").expect("valid"), value, "round trip {value}");
        }
        for bad in [
            "",
            "-",
            "-0",
            "--1",
            "+5",
            "007",
            "9223372036854775808",
            "-9223372036854775809",
        ] {
            assert!(DecimalI64::from(bad).parse("f").is_err(), "{bad} rejected");
        }
        assert_eq!(
            DecimalI64::from("3600").parse_window("w").expect("valid"),
            std::time::Duration::from_hours(1),
            "window"
        );
        assert!(
            DecimalI64::from("0").parse_window("w").is_err(),
            "zero window"
        );
        assert!(
            DecimalI64::from("-5").parse_window("w").is_err(),
            "negative window"
        );
        assert_eq!(
            DecimalI64::from(std::time::Duration::from_hours(24)).as_str(),
            "86400",
            "duration output"
        );
    }

    #[test]
    fn decimal_u256_is_lossless_up_to_max() {
        let max = "115792089237316195423570985008687907853269984665640564039457584007913129639935";
        let dto = DecimalU256::from(max);
        assert_eq!(dto.parse("f").expect("valid"), U256::MAX, "max parses");
        assert_eq!(
            DecimalU256::from(U256::MAX).as_str(),
            max,
            "max prints exactly"
        );
        let one_wei_over =
            "115792089237316195423570985008687907853269984665640564039457584007913129639936";
        assert!(
            DecimalU256::from(one_wei_over).parse("f").is_err(),
            "overflow"
        );
        for bad in ["", "-1", "00", "1_000", "0x1"] {
            assert!(DecimalU256::from(bad).parse("f").is_err(), "{bad} rejected");
        }
        let wei = DecimalU256::from(U256::from(1_500_000_000_000_000_000_u128));
        assert_eq!(wei.as_str(), "1500000000000000000", "1.5 ETH in wei");
    }

    #[test]
    fn chain_id_round_trips() {
        assert_eq!(
            ChainId::from(11_155_111).parse("c").expect("valid"),
            11_155_111,
            "sepolia"
        );
        assert_eq!(
            ChainId::from(u64::MAX).parse("c").expect("valid"),
            u64::MAX,
            "max"
        );
        assert_eq!(
            field_of(
                ChainId::from("x")
                    .parse("shared.chain_id")
                    .expect_err("bad")
            ),
            "shared.chain_id",
            "field"
        );
    }

    #[test]
    fn evm_address_checksum_rules() {
        let address = Address::repeat_byte(0xab);
        let checksummed = EvmAddress::from(address);
        assert_eq!(
            checksummed.parse("a").expect("valid"),
            address,
            "round trip"
        );
        let lower = EvmAddress::from(checksummed.as_str().to_ascii_lowercase().as_str());
        assert_eq!(
            lower.parse("a").expect("lower ok"),
            address,
            "all lower case accepted"
        );
        let upper = format!(
            "0x{}",
            checksummed
                .as_str()
                .trim_start_matches("0x")
                .to_ascii_uppercase()
        );
        assert_eq!(
            EvmAddress::from(upper.as_str())
                .parse("a")
                .expect("upper ok"),
            address,
            "all upper case accepted"
        );

        // Vitalik's address with one checksum letter flipped.
        let good = "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045";
        assert!(EvmAddress::from(good).parse("a").is_ok(), "valid checksum");
        let bad = "0xD8dA6BF26964aF9D7eEd9e03E53415D37aA96045";
        assert!(EvmAddress::from(bad).parse("a").is_err(), "bad checksum");
        for bad in [
            "",
            "0x",
            "d8da6bf26964af9d7eed9e03e53415d37aa96045",
            "0xzz",
            "0xd8da6bf26964af9d7eed9e03e53415d37aa9604",
        ] {
            assert!(EvmAddress::from(bad).parse("a").is_err(), "{bad} rejected");
        }
    }

    #[test]
    fn utc_timestamps() {
        let t = UtcTimestamp::from("2026-12-18T10:30:00+01:00")
            .parse("t")
            .expect("valid");
        assert_eq!(
            UtcTimestamp::from(t).as_str(),
            "2026-12-18T09:30:00Z",
            "normalized to UTC with Z"
        );
        assert!(
            UtcTimestamp::from("2026-12-18 09:30").parse("t").is_err(),
            "not RFC 3339"
        );
    }

    #[test]
    fn fingerprints_and_callout_ids() {
        let fp = Fingerprint::of(b"abc");
        assert_eq!(
            fp.as_str(),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
            "SHA-256 test vector"
        );
        assert!(
            CalloutId::from(fp.as_str()).validate("id").is_ok(),
            "hex id valid"
        );
        assert!(
            CalloutId::from("ABC").validate("id").is_err(),
            "short id rejected"
        );
        assert!(
            CalloutId::from(fp.as_str().to_ascii_uppercase().as_str())
                .validate("id")
                .is_err(),
            "upper case rejected"
        );
    }

    #[test]
    fn passphrase_is_redacted_and_byte_exact() {
        let p: Passphrase = serde_json::from_str("\"  p\u{e4}ssword \"").expect("deserializes");
        assert_eq!(
            format!("{p:?}"),
            "Passphrase([redacted])",
            "debug is redacted"
        );
        let mut passphrase = p.into_client();
        passphrase.with_bytes(|bytes| {
            assert_eq!(
                bytes,
                "  p\u{e4}ssword ".as_bytes(),
                "no trim, no normalization"
            );
        });
    }

    #[test]
    fn ids_convert_both_ways() {
        let id = SdkClientId::from(client::SdkClientId::from_raw(7));
        assert_eq!(id, SdkClientId(7), "from client");
        assert_eq!(client::SdkClientId::from(id).to_raw(), 7, "to client");
        assert_eq!(
            serde_json::to_string(&id).expect("json"),
            "7",
            "ids are plain numbers"
        );
    }
}
