//! Vault lifecycle: state query, unseal, bootstrap
//! (`operator/vault/*.proto`).
//!
//! # Passphrase handling
//!
//! Passphrases are taken as [`Passphrase`] and consumed. Its heap buffer sits
//! in a [`Zeroizing`] inside a [`SafeCell`], so it is wiped whenever the value
//! is dropped: after encryption, on any early error return (wrong phase, failed
//! handshake) and when the caller drops the future (timeout, cancellation).
//! They are never logged.
//!
//! `unseal` / `bootstrap` use the X25519 + XChaCha20-Poly1305 transport the
//! server's vault gate expects (`peers/operator/vault_gate/mod.rs`): the
//! client sends an ephemeral X25519 public key (`UnsealStart`), the server
//! answers with its own; the raw 32-byte Diffie-Hellman output is used
//! directly as the XChaCha20-Poly1305 key (no KDF — that is what the server
//! does). The 24-byte nonce is random; the associated data is chosen by the
//! client and echoed to the server, which uses it verbatim (it therefore
//! binds nothing server-side). The ciphertext is built in a buffer pre-sized
//! for the tag so the plaintext copy is overwritten in place.
//!
//! # Lockout
//!
//! The server's vault counts failed unseal attempts in memory. After five
//! failures every further unseal attempt — from any operator, even with the
//! right passphrase — is answered with `UNSEAL_RESULT_LOCKED_OUT`
//! ([`UnsealOutcome::LockedOut`]) until the server restarts. The stream stays
//! open.

use crate::{
    ConnectionPhase, OperatorClient,
    client::unexpected,
    error::{Error, ProtocolError},
};
use arbiter_crypto::safecell::{SafeCell, SafeCellHandle as _};
use arbiter_proto::proto::{
    operator::{
        operator_request::Payload as RequestPayload,
        operator_response::Payload as ResponsePayload,
        vault::{
            self as proto_vault,
            bootstrap::{self as proto_bootstrap, BootstrapEncryptedKey, BootstrapResult},
            request::Payload as VaultRequestPayload,
            response::Payload as VaultResponsePayload,
            unseal::{
                self as proto_unseal, UnsealEncryptedKey, UnsealResult, UnsealStart,
                request::Payload as UnsealRequestPayload,
                response::Payload as UnsealResponsePayload,
            },
        },
    },
    shared::VaultState as ProtoVaultState,
};

use chacha20poly1305::{AeadInPlace as _, KeyInit as _, XChaCha20Poly1305, XNonce};
use rand::RngExt as _;
use std::fmt;
use tracing::{debug, info};
use x25519_dalek::{EphemeralSecret, PublicKey};
use zeroize::{Zeroize as _, ZeroizeOnDrop, Zeroizing};

/// Associated data sent with an encrypted unseal key.
pub const UNSEAL_ASSOCIATED_DATA: &[u8] = b"arbiter-operator-unseal";
/// Associated data sent with an encrypted bootstrap key.
pub const BOOTSTRAP_ASSOCIATED_DATA: &[u8] = b"arbiter-operator-bootstrap";

const TAG_LEN: usize = 16;

/// `shared.VaultState`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum VaultState {
    /// No root key yet; the first operator must bootstrap.
    Unbootstrapped,
    /// Root key encrypted at rest; unseal required.
    Sealed,
    /// Root key available; the server can sign.
    Unsealed,
    /// The server failed to determine the state.
    Error,
}

/// `unseal.UnsealResult`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum UnsealOutcome {
    /// Vault unsealed; the connection is now a [`ConnectionPhase::Session`].
    Unsealed,
    /// Wrong passphrase (or the ciphertext did not decrypt). The server also
    /// reports other unseal failures — including an unbootstrapped vault — as
    /// `INVALID_KEY`.
    InvalidKey,
    /// The vault has not been bootstrapped. Defined by the proto; today's
    /// server reports this case as [`Self::InvalidKey`].
    Unbootstrapped,
    /// Too many failed attempts: the server refuses to unseal until it
    /// restarts (see the module docs). The connection stays open and gated.
    LockedOut,
}

/// `bootstrap.BootstrapResult`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum BootstrapOutcome {
    /// Vault bootstrapped (and unsealed); the connection is now a
    /// [`ConnectionPhase::Session`].
    Bootstrapped,
    /// The vault already has a root key.
    AlreadyBootstrapped,
    /// The encrypted key could not be decrypted/used.
    InvalidKey,
}

const fn vault_payload(payload: VaultRequestPayload) -> RequestPayload {
    RequestPayload::Vault(proto_vault::Request {
        payload: Some(payload),
    })
}

const fn unseal_payload(payload: UnsealRequestPayload) -> RequestPayload {
    vault_payload(VaultRequestPayload::Unseal(proto_unseal::Request {
        payload: Some(payload),
    }))
}

const fn bootstrap_payload(encrypted_key: BootstrapEncryptedKey) -> RequestPayload {
    vault_payload(VaultRequestPayload::Bootstrap(proto_bootstrap::Request {
        encrypted_key: Some(encrypted_key),
    }))
}

fn expect_vault(response: ResponsePayload) -> Result<VaultResponsePayload, Error> {
    match response {
        ResponsePayload::Vault(proto_vault::Response {
            payload: Some(payload),
        }) => Ok(payload),
        ResponsePayload::Vault(_) => {
            Err(ProtocolError::MissingField("vault.Response.payload").into())
        }
        _ => Err(unexpected("vault response")),
    }
}

pub(crate) fn map_vault_state(code: i32) -> Result<VaultState, ProtocolError> {
    match ProtoVaultState::try_from(code) {
        Ok(ProtoVaultState::Unbootstrapped) => Ok(VaultState::Unbootstrapped),
        Ok(ProtoVaultState::Sealed) => Ok(VaultState::Sealed),
        Ok(ProtoVaultState::Unsealed) => Ok(VaultState::Unsealed),
        Ok(ProtoVaultState::Error) => Ok(VaultState::Error),
        Ok(ProtoVaultState::Unspecified) | Err(_) => Err(ProtocolError::invalid(
            "VaultState",
            format!("unexpected value {code}"),
        )),
    }
}

fn map_unseal_result(code: i32) -> Result<UnsealOutcome, ProtocolError> {
    match UnsealResult::try_from(code) {
        Ok(UnsealResult::Success) => Ok(UnsealOutcome::Unsealed),
        Ok(UnsealResult::InvalidKey) => Ok(UnsealOutcome::InvalidKey),
        Ok(UnsealResult::Unbootstrapped) => Ok(UnsealOutcome::Unbootstrapped),
        Ok(UnsealResult::LockedOut) => Ok(UnsealOutcome::LockedOut),
        Ok(UnsealResult::Unspecified) | Err(_) => Err(ProtocolError::invalid(
            "UnsealResult",
            format!("unexpected value {code}"),
        )),
    }
}

fn map_bootstrap_result(code: i32) -> Result<BootstrapOutcome, ProtocolError> {
    match BootstrapResult::try_from(code) {
        Ok(BootstrapResult::Success) => Ok(BootstrapOutcome::Bootstrapped),
        Ok(BootstrapResult::AlreadyBootstrapped) => Ok(BootstrapOutcome::AlreadyBootstrapped),
        Ok(BootstrapResult::InvalidKey) => Ok(BootstrapOutcome::InvalidKey),
        Ok(BootstrapResult::Unspecified) | Err(_) => Err(ProtocolError::invalid(
            "BootstrapResult",
            format!("unexpected value {code}"),
        )),
    }
}

/// A vault passphrase (bytes exactly as typed).
///
/// The bytes live in a heap buffer wrapped in [`Zeroizing`], held in a
/// [`SafeCell`]: dropping a `Passphrase` — on success, on an early error, or
/// because the future that owns it was cancelled — wipes the whole buffer
/// before it is freed. (`SafeCell<Vec<u8>>` alone would only wipe the `Vec`
/// header, not the heap allocation.) `Debug` is redacted.
pub struct Passphrase(SafeCell<Zeroizing<Vec<u8>>>);

impl Passphrase {
    /// Takes ownership of `bytes` without copying them: the heap buffer moves
    /// into the protected cell and is wiped when the passphrase is dropped.
    pub fn new(bytes: Vec<u8>) -> Self {
        Self(SafeCell::new(Zeroizing::new(bytes)))
    }

    /// Builds the passphrase in place. Reserve the final length up front:
    /// a reallocation while filling would free an unwiped partial copy.
    pub fn new_inline(fill: impl FnOnce(&mut Vec<u8>)) -> Self {
        Self(SafeCell::new_inline(|buf: &mut Zeroizing<Vec<u8>>| {
            fill(buf);
        }))
    }

    /// Length in bytes.
    pub fn len(&mut self) -> usize {
        self.0.read_inline(|bytes| bytes.len())
    }

    /// Whether the passphrase is empty.
    #[must_use]
    pub fn is_empty(&mut self) -> bool {
        self.len() == 0
    }

    /// Runs `f` on the plaintext bytes. Anything `f` copies out is the
    /// caller's to wipe.
    pub fn with_bytes<R>(&mut self, f: impl FnOnce(&[u8]) -> R) -> R {
        self.0.read_inline(|bytes| f(bytes))
    }
}

/// Dropping a [`Passphrase`] drops the inner [`Zeroizing`] in place, which
/// wipes the buffer (covered by the `passphrase_wipe` integration test).
impl ZeroizeOnDrop for Passphrase {}

impl fmt::Debug for Passphrase {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Passphrase(<redacted>)")
    }
}

/// Ciphertext produced for the vault gate.
pub(crate) struct SealedKey {
    pub(crate) nonce: Vec<u8>,
    pub(crate) ciphertext: Vec<u8>,
    pub(crate) associated_data: Vec<u8>,
}

/// Encrypts `passphrase` for the vault gate with the DH shared secret; the
/// passphrase is wiped when it drops at the end of this call.
pub(crate) fn seal_passphrase(
    secret: EphemeralSecret,
    server_pubkey: &PublicKey,
    mut passphrase: Passphrase,
    associated_data: &[u8],
) -> Result<SealedKey, Error> {
    let shared = secret.diffie_hellman(server_pubkey);
    let cipher = XChaCha20Poly1305::new(shared.as_bytes().into());

    let mut nonce = [0u8; 24];
    rand::rng().fill(&mut nonce);

    let result = passphrase.with_bytes(|plaintext| {
        let mut buffer = Vec::with_capacity(plaintext.len().saturating_add(TAG_LEN));
        buffer.extend_from_slice(plaintext);
        let encrypted =
            cipher.encrypt_in_place(XNonce::from_slice(&nonce), associated_data, &mut buffer);
        if encrypted.is_ok() {
            Ok(buffer)
        } else {
            buffer.zeroize();
            Err(Error::Crypto("failed to encrypt passphrase"))
        }
    });

    Ok(SealedKey {
        nonce: nonce.to_vec(),
        ciphertext: result?,
        associated_data: associated_data.to_vec(),
    })
}

impl OperatorClient {
    /// Queries `shared.VaultState`. Allowed in both phases. Seeing
    /// [`VaultState::Unsealed`] marks the connection as
    /// [`ConnectionPhase::Session`] (the server promotes gated connections as
    /// soon as the vault is unsealed). There are no push notifications for
    /// vault-state changes; poll this.
    pub async fn vault_state(&self) -> Result<VaultState, Error> {
        let response = self
            .request(vault_payload(VaultRequestPayload::QueryState(())))
            .await?;
        let state = match expect_vault(response)? {
            VaultResponsePayload::State(code) => map_vault_state(code)?,
            _ => return Err(unexpected("vault state")),
        };
        if state == VaultState::Unsealed {
            self.set_phase(ConnectionPhase::Session);
        }
        Ok(state)
    }

    /// Ensures the connection is (still) gated: refreshes the phase from the
    /// vault state first so a promotion by another operator is noticed before
    /// sending a request the session would reject.
    async fn require_gate(&self) -> Result<(), Error> {
        self.require_phase(ConnectionPhase::VaultGate)?;
        self.vault_state().await?;
        self.require_phase(ConnectionPhase::VaultGate)
    }

    /// Waits until the server has (almost certainly) promoted the connection
    /// after a successful unseal/bootstrap; see [`ConnectionPhase`] for why a
    /// vault-state round-trip is used as the barrier.
    async fn promotion_barrier(&self) -> Result<(), Error> {
        self.vault_state().await?;
        self.set_phase(ConnectionPhase::Session);
        Ok(())
    }

    async fn handshake(&self) -> Result<(EphemeralSecret, PublicKey), Error> {
        let secret = EphemeralSecret::random();
        let client_pubkey = PublicKey::from(&secret);
        let response = self
            .request(unseal_payload(UnsealRequestPayload::Start(UnsealStart {
                client_pubkey: client_pubkey.as_bytes().to_vec(),
            })))
            .await?;
        let server_pubkey = match expect_vault(response)? {
            VaultResponsePayload::Unseal(proto_unseal::Response {
                payload: Some(UnsealResponsePayload::Start(start)),
            }) => start.server_pubkey,
            _ => return Err(unexpected("unseal start response")),
        };
        let server_pubkey = <[u8; 32]>::try_from(server_pubkey.as_slice()).map_err(|_| {
            ProtocolError::invalid("UnsealStartResponse.server_pubkey", "expected 32 bytes")
        })?;
        Ok((secret, PublicKey::from(server_pubkey)))
    }

    async fn send_unseal(&self, encrypted_key: UnsealEncryptedKey) -> Result<UnsealOutcome, Error> {
        let response = self
            .request(unseal_payload(UnsealRequestPayload::EncryptedKey(
                encrypted_key,
            )))
            .await?;
        let outcome = match expect_vault(response)? {
            VaultResponsePayload::Unseal(proto_unseal::Response {
                payload: Some(UnsealResponsePayload::Result(code)),
            }) => map_unseal_result(code)?,
            _ => return Err(unexpected("unseal result")),
        };
        if outcome == UnsealOutcome::Unsealed {
            info!("vault unsealed");
            self.promotion_barrier().await?;
        }
        Ok(outcome)
    }

    async fn send_bootstrap(
        &self,
        encrypted_key: BootstrapEncryptedKey,
    ) -> Result<BootstrapOutcome, Error> {
        let response = self.request(bootstrap_payload(encrypted_key)).await?;
        let outcome = match expect_vault(response)? {
            VaultResponsePayload::Bootstrap(proto_bootstrap::Response { result }) => {
                map_bootstrap_result(result)?
            }
            _ => return Err(unexpected("bootstrap result")),
        };
        if outcome == BootstrapOutcome::Bootstrapped {
            info!("vault bootstrapped");
            self.promotion_barrier().await?;
        }
        Ok(outcome)
    }

    /// Unseals the vault with the user passphrase. Requires
    /// [`ConnectionPhase::VaultGate`]. A [`UnsealOutcome::LockedOut`] result
    /// leaves the connection open and gated.
    pub async fn unseal(&self, passphrase: Passphrase) -> Result<UnsealOutcome, Error> {
        self.require_gate().await?;
        let (secret, server_pubkey) = self.handshake().await?;
        let sealed = seal_passphrase(secret, &server_pubkey, passphrase, UNSEAL_ASSOCIATED_DATA)?;
        debug!("sending encrypted unseal key");
        self.send_unseal(UnsealEncryptedKey {
            nonce: sealed.nonce,
            ciphertext: sealed.ciphertext,
            associated_data: sealed.associated_data,
        })
        .await
    }

    /// Bootstraps an unbootstrapped vault with a new user passphrase.
    /// Requires [`ConnectionPhase::VaultGate`].
    pub async fn bootstrap(&self, passphrase: Passphrase) -> Result<BootstrapOutcome, Error> {
        self.require_gate().await?;
        let (secret, server_pubkey) = self.handshake().await?;
        let sealed = seal_passphrase(
            secret,
            &server_pubkey,
            passphrase,
            BOOTSTRAP_ASSOCIATED_DATA,
        )?;
        debug!("sending encrypted bootstrap key");
        self.send_bootstrap(BootstrapEncryptedKey {
            nonce: sealed.nonce,
            ciphertext: sealed.ciphertext,
            associated_data: sealed.associated_data,
        })
        .await
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chacha20poly1305::aead::Aead as _;

    #[test]
    fn sealed_passphrase_decrypts_like_the_vault_gate() {
        // Mirrors `VaultGate::handle_handshake` + `decrypt_key`.
        let client_secret = EphemeralSecret::random();
        let client_public = PublicKey::from(&client_secret);
        let server_secret = EphemeralSecret::random();
        let server_public = PublicKey::from(&server_secret);

        let sealed = seal_passphrase(
            client_secret,
            &server_public,
            Passphrase::new(b"correct horse".to_vec()),
            UNSEAL_ASSOCIATED_DATA,
        )
        .expect("encryption succeeds");

        let server_shared = server_secret.diffie_hellman(&client_public);
        let cipher = XChaCha20Poly1305::new(server_shared.as_bytes().into());
        let plaintext = cipher
            .decrypt(
                XNonce::from_slice(&sealed.nonce),
                chacha20poly1305::aead::Payload {
                    msg: &sealed.ciphertext,
                    aad: &sealed.associated_data,
                },
            )
            .expect("server-side decryption succeeds");
        assert_eq!(plaintext, b"correct horse", "round trip");
        assert_eq!(sealed.nonce.len(), 24, "XChaCha nonce length");
    }

    #[test]
    fn vault_state_mapping_covers_every_variant() {
        let cases = [
            (ProtoVaultState::Unbootstrapped, VaultState::Unbootstrapped),
            (ProtoVaultState::Sealed, VaultState::Sealed),
            (ProtoVaultState::Unsealed, VaultState::Unsealed),
            (ProtoVaultState::Error, VaultState::Error),
        ];
        for (proto, expected) in cases {
            assert_eq!(map_vault_state(proto.into()), Ok(expected), "{proto:?}");
        }
        assert!(
            map_vault_state(ProtoVaultState::Unspecified.into()).is_err(),
            "unspecified is a protocol error"
        );
    }

    #[test]
    fn result_mappings() {
        assert_eq!(
            map_unseal_result(UnsealResult::LockedOut.into()),
            Ok(UnsealOutcome::LockedOut),
            "unseal lockout"
        );
        assert_eq!(
            map_unseal_result(UnsealResult::InvalidKey.into()),
            Ok(UnsealOutcome::InvalidKey),
            "unseal invalid key"
        );
        assert!(map_unseal_result(42).is_err(), "unknown unseal result");
        assert_eq!(
            map_bootstrap_result(BootstrapResult::AlreadyBootstrapped.into()),
            Ok(BootstrapOutcome::AlreadyBootstrapped),
            "bootstrap"
        );
        assert!(
            map_bootstrap_result(BootstrapResult::Unspecified.into()).is_err(),
            "unspecified bootstrap result"
        );
    }
}
