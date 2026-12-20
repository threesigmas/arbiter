//! Lossless conversions between wire encodings and domain types.

use crate::error::{Error, ProtocolError};
use alloy::primitives::{Address, U256};
use chrono::{DateTime, TimeZone as _, Utc};
use prost_types::Timestamp;
use std::time::Duration;

pub(crate) fn address_from_wire(
    field: &'static str,
    bytes: &[u8],
) -> Result<Address, ProtocolError> {
    <[u8; 20]>::try_from(bytes).map(Address::from).map_err(|_| {
        ProtocolError::invalid(field, format!("expected 20 bytes, got {}", bytes.len()))
    })
}

pub(crate) fn address_to_wire(address: Address) -> Vec<u8> {
    address.to_vec()
}

/// U256 is sent as big-endian bytes; the server accepts up to 32 bytes and
/// always emits exactly 32.
pub(crate) fn u256_from_wire(field: &'static str, bytes: &[u8]) -> Result<U256, ProtocolError> {
    if bytes.len() > 32 {
        return Err(ProtocolError::invalid(
            field,
            format!("U256 longer than 32 bytes ({})", bytes.len()),
        ));
    }
    Ok(U256::from_be_slice(bytes))
}

pub(crate) fn u256_to_wire(value: U256) -> Vec<u8> {
    value.to_be_bytes::<32>().to_vec()
}

pub(crate) fn timestamp_from_wire(
    field: &'static str,
    timestamp: Timestamp,
) -> Result<DateTime<Utc>, ProtocolError> {
    let nanos = u32::try_from(timestamp.nanos)
        .map_err(|_| ProtocolError::invalid(field, "negative nanos"))?;
    Utc.timestamp_opt(timestamp.seconds, nanos)
        .single()
        .ok_or_else(|| ProtocolError::invalid(field, "timestamp out of range"))
}

pub(crate) fn timestamp_to_wire(time: DateTime<Utc>) -> Result<Timestamp, Error> {
    let nanos = i32::try_from(time.timestamp_subsec_nanos())
        .map_err(|_| Error::invalid_input("timestamp nanos out of range (leap second)"))?;
    Ok(Timestamp {
        seconds: time.timestamp(),
        nanos,
    })
}

/// Window durations are sent as whole seconds (`int64 window_secs`).
pub(crate) fn window_to_wire(field: &str, window: Duration) -> Result<i64, Error> {
    if window.subsec_nanos() != 0 {
        return Err(Error::invalid_input(format!(
            "{field} has sub-second precision but the wire format carries whole seconds"
        )));
    }
    i64::try_from(window.as_secs())
        .map_err(|_| Error::invalid_input(format!("{field} does not fit in i64 seconds")))
}

pub(crate) fn window_from_wire(field: &'static str, secs: i64) -> Result<Duration, ProtocolError> {
    u64::try_from(secs)
        .map(Duration::from_secs)
        .map_err(|_| ProtocolError::invalid(field, format!("negative window {secs}")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn u256_round_trip_and_short_encodings() {
        let value = U256::from(123_456_789_u64) << 100_u32;
        assert_eq!(
            u256_from_wire("v", &u256_to_wire(value)),
            Ok(value),
            "round trip"
        );
        assert_eq!(
            u256_from_wire("v", &[0x01, 0x00]),
            Ok(U256::from(256_u32)),
            "short big-endian"
        );
        assert!(u256_from_wire("v", &[0; 33]).is_err(), "too long");
    }

    #[test]
    fn address_length_is_checked() {
        assert!(
            address_from_wire("a", &[0; 19]).is_err(),
            "19 bytes rejected"
        );
        let address = Address::repeat_byte(0xab);
        assert_eq!(
            address_from_wire("a", &address_to_wire(address)),
            Ok(address),
            "round trip"
        );
    }

    #[test]
    fn precision_is_never_silently_dropped() {
        assert!(
            window_to_wire("w", Duration::from_millis(1500)).is_err(),
            "sub-second window"
        );
        assert_eq!(
            window_to_wire("w", Duration::from_mins(1)).ok(),
            Some(60),
            "whole seconds"
        );
        assert!(window_from_wire("w", -1).is_err(), "negative window");
        let time = Utc.timestamp_opt(10, 5).single().expect("valid");
        let wire = timestamp_to_wire(time).expect("encodes");
        assert_eq!(
            timestamp_from_wire("t", wire),
            Ok(time),
            "timestamp round trip"
        );
    }
}
