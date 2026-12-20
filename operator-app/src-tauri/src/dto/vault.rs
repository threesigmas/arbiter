//! Vault state and outcomes.

use arbiter_operator_client::vault as client;
use serde::Serialize;
use specta::Type;

/// `shared.VaultState`. `UNSPECIFIED` and unknown values never get here: the
/// client crate rejects them as protocol errors.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Type)]
#[serde(tag = "type")]
pub enum VaultState {
    /// No root key yet; the first operator must bootstrap.
    Unbootstrapped,
    /// Root key encrypted at rest; unseal required.
    Sealed,
    /// Root key available; the server can sign.
    Unsealed,
    /// The server failed to determine the state (`VAULT_STATE_ERROR`).
    Error,
}

impl From<client::VaultState> for VaultState {
    fn from(state: client::VaultState) -> Self {
        match state {
            client::VaultState::Unbootstrapped => Self::Unbootstrapped,
            client::VaultState::Sealed => Self::Sealed,
            client::VaultState::Unsealed => Self::Unsealed,
            client::VaultState::Error => Self::Error,
        }
    }
}

/// `unseal.UnsealResult`: expected results, not errors.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Type)]
pub enum UnsealOutcome {
    /// Vault unsealed; the supervisor moves the connection to `Ready`.
    Unsealed,
    /// Wrong passphrase (today's server also reports other unseal failures,
    /// including an unbootstrapped vault, this way).
    InvalidPassphrase,
    /// The vault has not been bootstrapped (not sent by today's server).
    Unbootstrapped,
    /// Too many failed attempts: the server refuses every unseal, even with
    /// the right passphrase, until it restarts. The connection stays open and
    /// gated.
    LockedOut,
}

impl From<client::UnsealOutcome> for UnsealOutcome {
    fn from(outcome: client::UnsealOutcome) -> Self {
        match outcome {
            client::UnsealOutcome::Unsealed => Self::Unsealed,
            client::UnsealOutcome::InvalidKey => Self::InvalidPassphrase,
            client::UnsealOutcome::Unbootstrapped => Self::Unbootstrapped,
            client::UnsealOutcome::LockedOut => Self::LockedOut,
        }
    }
}

/// `bootstrap.BootstrapResult`: expected results, not errors.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Type)]
pub enum BootstrapOutcome {
    /// Vault bootstrapped and unsealed.
    Bootstrapped,
    /// The vault already has a root key.
    AlreadyBootstrapped,
    /// The server could not use the passphrase.
    InvalidKey,
}

impl From<client::BootstrapOutcome> for BootstrapOutcome {
    fn from(outcome: client::BootstrapOutcome) -> Self {
        match outcome {
            client::BootstrapOutcome::Bootstrapped => Self::Bootstrapped,
            client::BootstrapOutcome::AlreadyBootstrapped => Self::AlreadyBootstrapped,
            client::BootstrapOutcome::InvalidKey => Self::InvalidKey,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_vault_state_maps_and_serializes_tagged() {
        let cases = [
            (
                client::VaultState::Unbootstrapped,
                r#"{"type":"Unbootstrapped"}"#,
            ),
            (client::VaultState::Sealed, r#"{"type":"Sealed"}"#),
            (client::VaultState::Unsealed, r#"{"type":"Unsealed"}"#),
            (client::VaultState::Error, r#"{"type":"Error"}"#),
        ];
        for (state, json) in cases {
            let dto = VaultState::from(state);
            assert_eq!(
                serde_json::to_string(&dto).expect("json"),
                json,
                "{state:?}"
            );
        }
    }

    #[test]
    fn every_outcome_maps() {
        assert_eq!(
            UnsealOutcome::from(client::UnsealOutcome::Unsealed),
            UnsealOutcome::Unsealed,
            "unsealed"
        );
        assert_eq!(
            UnsealOutcome::from(client::UnsealOutcome::InvalidKey),
            UnsealOutcome::InvalidPassphrase,
            "invalid"
        );
        assert_eq!(
            UnsealOutcome::from(client::UnsealOutcome::Unbootstrapped),
            UnsealOutcome::Unbootstrapped,
            "unbootstrapped"
        );
        assert_eq!(
            UnsealOutcome::from(client::UnsealOutcome::LockedOut),
            UnsealOutcome::LockedOut,
            "locked out"
        );
        assert_eq!(
            BootstrapOutcome::from(client::BootstrapOutcome::Bootstrapped),
            BootstrapOutcome::Bootstrapped,
            "ok"
        );
        assert_eq!(
            BootstrapOutcome::from(client::BootstrapOutcome::AlreadyBootstrapped),
            BootstrapOutcome::AlreadyBootstrapped,
            "already"
        );
        assert_eq!(
            BootstrapOutcome::from(client::BootstrapOutcome::InvalidKey),
            BootstrapOutcome::InvalidKey,
            "invalid"
        );
        assert_eq!(
            serde_json::to_string(&UnsealOutcome::InvalidPassphrase).expect("json"),
            "\"InvalidPassphrase\"",
            "unit enums are string literals"
        );
    }
}
