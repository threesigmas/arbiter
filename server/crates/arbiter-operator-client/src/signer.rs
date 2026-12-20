//! Pluggable operator identity.
//!
//! The operator authenticates with an ML-DSA-87 key. The client never needs the
//! raw key: it only asks an [`OperatorSigner`] for the public key and for
//! signatures. A host application can therefore keep the key in a platform
//! keystore and gate every signature behind user presence (biometrics, PIN…),
//! because [`OperatorSigner::sign`] is `async`.
//!
//! [`InMemorySigner`] is the bundled implementation; it keeps the 32-byte
//! ML-DSA seed in an [`arbiter_crypto::safecell::SafeCell`].

use arbiter_crypto::{
    authn::{self, SigningKey},
    safecell::{SafeCell, SafeCellHandle as _},
};
use async_trait::async_trait;
use std::{fmt, sync::Mutex};
use zeroize::Zeroize as _;

/// Why the client is asking for a signature. Lets a host show a meaningful
/// prompt before unlocking the key.
#[non_exhaustive]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SigningPurpose {
    /// Signing the server's authentication challenge (`AuthChallenge.format()`)
    /// under [`authn::OPERATOR_CONTEXT`].
    AuthChallenge,
}

/// A signing request handed to an [`OperatorSigner`].
#[derive(Debug, Clone, Copy)]
pub struct SigningRequest<'a> {
    /// What the signature is used for.
    pub purpose: SigningPurpose,
    /// The exact bytes to sign.
    pub message: &'a [u8],
    /// The ML-DSA context string (domain separator) to sign under.
    pub context: &'static [u8],
}

/// Failure reported by an [`OperatorSigner`].
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum SignerError {
    /// The user declined (e.g. cancelled a biometric prompt).
    #[error("signing was denied by the user")]
    Denied,
    /// The key is not available (locked keystore, missing key…).
    #[error("signing key unavailable: {0}")]
    Unavailable(String),
    /// The signing operation itself failed.
    #[error("signing failed: {0}")]
    Failed(String),
}

/// Source of the operator's ML-DSA-87 identity.
///
/// Implementations must sign `request.message` under `request.context` with
/// ML-DSA-87 (`sign_with_context` semantics, as
/// [`authn::SigningKey::sign_message`] does). The server verifies auth
/// signatures with [`authn::PublicKey::verify`] and
/// [`authn::OPERATOR_CONTEXT`].
#[async_trait]
pub trait OperatorSigner: Send + Sync {
    /// The operator's public key, sent in `AuthChallengeRequest.pubkey`.
    fn public_key(&self) -> authn::PublicKey;

    /// Produces a signature for `request`.
    async fn sign(&self, request: SigningRequest<'_>) -> Result<authn::Signature, SignerError>;
}

/// In-memory ML-DSA-87 signer. The 32-byte seed lives in a hardened
/// [`SafeCell`]; a transient [`SigningKey`] is derived for each signature and
/// dropped immediately afterwards.
pub struct InMemorySigner {
    seed: Mutex<SafeCell<[u8; 32]>>,
    public_key: authn::PublicKey,
}

impl fmt::Debug for InMemorySigner {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("InMemorySigner")
            .field("seed", &"<redacted>")
            .finish()
    }
}

impl InMemorySigner {
    /// Generates a fresh random identity.
    pub fn generate() -> Self {
        let key = SigningKey::generate();
        let mut seed = key.to_seed();
        let cell = SafeCell::new(seed);
        seed.zeroize();
        Self::from_parts(cell, &key)
    }

    /// Restores an identity from a previously exported seed.
    pub fn from_seed(mut seed: SafeCell<[u8; 32]>) -> Self {
        let key = seed.read_inline(|seed| SigningKey::from_seed(*seed));
        Self::from_parts(seed, &key)
    }

    fn from_parts(seed: SafeCell<[u8; 32]>, key: &SigningKey) -> Self {
        Self {
            public_key: key.public_key(),
            seed: Mutex::new(seed),
        }
    }

    /// Exports the seed (e.g. to persist it in a platform keystore).
    pub fn export_seed(&self) -> SafeCell<[u8; 32]> {
        let mut guard = self
            .seed
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        guard.read_inline(|seed| SafeCell::new(*seed))
    }

    fn sign_blocking(
        &self,
        message: &[u8],
        context: &[u8],
    ) -> Result<authn::Signature, SignerError> {
        let key = {
            let mut guard = self
                .seed
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner);
            guard.read_inline(|seed| SigningKey::from_seed(*seed))
        };
        key.sign_message(message, context)
            .map_err(|_| SignerError::Failed("ML-DSA signing failed".to_owned()))
    }
}

#[async_trait]
impl OperatorSigner for InMemorySigner {
    fn public_key(&self) -> authn::PublicKey {
        self.public_key.clone()
    }

    async fn sign(&self, request: SigningRequest<'_>) -> Result<authn::Signature, SignerError> {
        self.sign_blocking(request.message, request.context)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use arbiter_crypto::authn::{AuthChallenge, OPERATOR_CONTEXT};

    #[tokio::test]
    async fn in_memory_signer_signs_verifiable_challenges() {
        let signer = InMemorySigner::generate();
        let challenge = AuthChallenge::generate(&mut rand::rng());
        let message = challenge.format();
        let signature = signer
            .sign(SigningRequest {
                purpose: SigningPurpose::AuthChallenge,
                message: &message,
                context: OPERATOR_CONTEXT,
            })
            .await
            .expect("signing succeeds");
        assert!(
            signer
                .public_key()
                .verify(&challenge, OPERATOR_CONTEXT, &signature),
            "signature must verify under the operator context"
        );
    }

    #[test]
    fn seed_export_restores_same_identity() {
        let signer = InMemorySigner::generate();
        let restored = InMemorySigner::from_seed(signer.export_seed());
        assert_eq!(
            restored.public_key(),
            signer.public_key(),
            "restored signer must have the same public key"
        );
        assert_eq!(
            format!("{signer:?}"),
            "InMemorySigner { seed: \"<redacted>\" }",
            "debug output is redacted"
        );
    }
}
