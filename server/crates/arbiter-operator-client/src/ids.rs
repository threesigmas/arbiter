//! Typed entity identifiers.
//!
//! These mirror the `declare_id!` newtypes in `arbiter-server`'s `db::models`
//! (which are not reachable without depending on the server crate). On the wire
//! every identifier is an `int32`; the newtypes only exist so that a wallet id
//! cannot be passed where an SDK-client id is expected.

use std::fmt;

macro_rules! declare_id {
    ($(#[$meta:meta])* $name:ident) => {
        $(#[$meta])*
        #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
        #[repr(transparent)]
        pub struct $name(i32);

        impl $name {
            /// Wraps a raw wire identifier.
            pub const fn from_raw(raw: i32) -> Self {
                Self(raw)
            }

            /// Returns the raw wire identifier.
            pub const fn to_raw(self) -> i32 {
                self.0
            }
        }

        impl fmt::Display for $name {
            fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                fmt::Display::fmt(&self.0, f)
            }
        }
    };
}

declare_id!(
    /// Identifier of a registered SDK client (`program_client.id` on the server).
    SdkClientId
);
declare_id!(
    /// Identifier of an EVM wallet.
    EvmWalletId
);
declare_id!(
    /// Identifier of an SDK-client ↔ wallet access entry (`evm_wallet_access.id`).
    WalletAccessId
);
declare_id!(
    /// Identifier of an EVM grant (the shared `evm_basic_grant` row id).
    GrantId
);

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn raw_round_trip() {
        assert_eq!(
            EvmWalletId::from_raw(7).to_raw(),
            7,
            "raw id must round-trip"
        );
        assert_eq!(
            SdkClientId::from_raw(-1).to_string(),
            "-1",
            "display is the raw id"
        );
    }
}
