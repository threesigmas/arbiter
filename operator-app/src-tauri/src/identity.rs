//! Operator identity and server settings kept in the [`KeyStore`].
//!
//! The ML-DSA-87 seed is generated, stored and used only here. It is read
//! from the store straight into a [`SafeCell`], handed to the client crate's
//! [`InMemorySigner`] (which keeps it in that cell and derives a signing key
//! per signature) and dropped when the connection attempt finishes. Nothing
//! that implements `Serialize` ever holds it.

use crate::{
    dto::{Fingerprint, IdentityStatus, PublicKeyInfo, ServerEndpoint, ServerInfo},
    error::{AppError, IdentityError, KeyStoreError, UrlError},
    keystore::{KeyStore, StoreEntry},
};

use arbiter_operator_client::{
    ArbiterUrl, BootstrapToken, InMemorySigner, OperatorSigner as _, ServerTarget, authn,
    safecell::{SafeCell, SafeCellHandle as _},
};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use serde::{Deserialize, Serialize};
use std::sync::{Mutex, PoisonError};
use zeroize::{Zeroize as _, Zeroizing};

const SEED_LEN: usize = 32;

/// Serializes [`create`]: the exists-check and the two writes are not atomic
/// in any key store, so two concurrent calls could both pass the check and the
/// first caller would be handed the fingerprint of a key the second one then
/// overwrote.
static CREATE_LOCK: Mutex<()> = Mutex::new(());

fn corrupt(entry: StoreEntry) -> KeyStoreError {
    KeyStoreError::Corrupt {
        entry: entry.name().to_owned(),
    }
}

/// Current identity, without touching the seed.
pub fn status(store: &dyn KeyStore) -> Result<IdentityStatus, AppError> {
    Ok(
        public_key(store)?.map_or(IdentityStatus::Missing, |key| IdentityStatus::Present {
            public_key: PublicKeyInfo::of(&key),
            store: store.kind(),
        }),
    )
}

/// The stored public key, if an identity exists.
pub fn public_key(store: &dyn KeyStore) -> Result<Option<authn::PublicKey>, AppError> {
    if let Some(bytes) = store.get(StoreEntry::OperatorPublicKey)? {
        return authn::PublicKey::try_from(bytes.as_slice())
            .map(Some)
            .map_err(|()| corrupt(StoreEntry::OperatorPublicKey).into());
    }
    // Public key entry missing: only possible if a previous `create` was
    // interrupted between the two writes. Repair it from the seed.
    if store.get(StoreEntry::OperatorSeed)?.is_none() {
        return Ok(None);
    }
    let key = load_signer(store)?.public_key();
    store.set(StoreEntry::OperatorPublicKey, &key.to_bytes())?;
    Ok(Some(key))
}

/// Generates and stores a new identity. Fails if one exists.
pub fn create(store: &dyn KeyStore) -> Result<PublicKeyInfo, AppError> {
    let _serial = CREATE_LOCK.lock().unwrap_or_else(PoisonError::into_inner);
    if store.get(StoreEntry::OperatorPublicKey)?.is_some()
        || store.get(StoreEntry::OperatorSeed)?.is_some()
    {
        return Err(IdentityError::AlreadyExists.into());
    }
    let signer = InMemorySigner::generate();
    let mut seed = signer.export_seed();
    seed.read_inline(|seed| store.set(StoreEntry::OperatorSeed, seed))?;
    drop(seed);
    let key = signer.public_key();
    store.set(StoreEntry::OperatorPublicKey, &key.to_bytes())?;
    tracing::info!(fingerprint = %Fingerprint::of(&key.to_bytes()).as_str(), "operator identity created");
    Ok(PublicKeyInfo::of(&key))
}

/// Loads the signer for one connection attempt. On mobile this triggers the
/// biometric prompt.
pub fn load_signer(store: &dyn KeyStore) -> Result<InMemorySigner, AppError> {
    let bytes = store
        .get(StoreEntry::OperatorSeed)?
        .ok_or(IdentityError::Missing)?;
    if bytes.len() != SEED_LEN {
        return Err(corrupt(StoreEntry::OperatorSeed).into());
    }
    let seed = SafeCell::new_inline(|cell: &mut [u8; SEED_LEN]| cell.copy_from_slice(&bytes));
    drop(bytes);
    Ok(InMemorySigner::from_seed(seed))
}

/// Server settings as stored (`server-v1`).
#[derive(Serialize, Deserialize)]
struct ServerRecord {
    host: String,
    port: u16,
    ca_cert_der_b64: String,
}

/// A parsed `arbiter://` URL. The token is zeroized on drop and never
/// leaves Rust.
pub struct ParsedUrl {
    /// Host, port and pinned CA.
    pub target: ServerTarget,
    /// One-time bootstrap token, if the URL carried one.
    pub bootstrap_token: Option<Zeroizing<String>>,
}

impl std::fmt::Debug for ParsedUrl {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ParsedUrl")
            .field("target", &self.target)
            .field("has_bootstrap_token", &self.bootstrap_token.is_some())
            .finish()
    }
}

impl ParsedUrl {
    /// Parses and validates `url`, then wipes the input string (it carries
    /// the bootstrap token).
    pub fn parse(mut url: String) -> Result<Self, AppError> {
        let parsed = ArbiterUrl::try_from(url.trim());
        url.zeroize();
        let ArbiterUrl {
            host,
            port,
            ca_cert,
            bootstrap_token,
        } = parsed.map_err(|e| AppError::InvalidArbiterUrl { reason: e.into() })?;
        let bootstrap_token = bootstrap_token.map(Zeroizing::new);
        let target = ServerTarget::new(host, port, ca_cert.to_vec());
        target
            .check_ca_certificate()
            .map_err(|_| AppError::InvalidArbiterUrl {
                reason: UrlError::InvalidCertificate,
            })?;
        Ok(Self {
            target,
            bootstrap_token: bootstrap_token.filter(|t| !t.is_empty()),
        })
    }

    /// What the UI may see.
    pub fn info(&self) -> ServerInfo {
        ServerInfo {
            endpoint: endpoint(&self.target),
            has_bootstrap_token: self.bootstrap_token.is_some(),
        }
    }
}

/// The UI-facing description of `target`.
pub fn endpoint(target: &ServerTarget) -> ServerEndpoint {
    ServerEndpoint {
        host: target.host().to_owned(),
        port: target.port(),
        ca_fingerprint: Fingerprint::of(target.ca_cert_der()),
    }
}

/// Stores the server and its token (or deletes a stale token).
pub fn save_server(store: &dyn KeyStore, parsed: &ParsedUrl) -> Result<(), AppError> {
    let record = ServerRecord {
        host: parsed.target.host().to_owned(),
        port: parsed.target.port(),
        ca_cert_der_b64: STANDARD.encode(parsed.target.ca_cert_der()),
    };
    let json = serde_json::to_vec(&record).map_err(|e| AppError::Internal {
        message: format!("encode server record: {e}"),
    })?;
    store.set(StoreEntry::Server, &json)?;
    match &parsed.bootstrap_token {
        Some(token) => store.set(StoreEntry::BootstrapToken, token.as_bytes())?,
        None => store.delete(StoreEntry::BootstrapToken)?,
    }
    Ok(())
}

/// The stored server, if any.
pub fn load_server(store: &dyn KeyStore) -> Result<Option<ServerTarget>, AppError> {
    let Some(json) = store.get(StoreEntry::Server)? else {
        return Ok(None);
    };
    let record: ServerRecord =
        serde_json::from_slice(&json).map_err(|_| corrupt(StoreEntry::Server))?;
    let der = STANDARD
        .decode(record.ca_cert_der_b64)
        .map_err(|_| corrupt(StoreEntry::Server))?;
    Ok(Some(ServerTarget::new(record.host, record.port, der)))
}

/// The stored, not yet used bootstrap token.
pub fn load_bootstrap_token(store: &dyn KeyStore) -> Result<Option<BootstrapToken>, AppError> {
    let Some(bytes) = store.get(StoreEntry::BootstrapToken)? else {
        return Ok(None);
    };
    let token = std::str::from_utf8(&bytes).map_err(|_| corrupt(StoreEntry::BootstrapToken))?;
    Ok(Some(BootstrapToken::new(token)))
}

/// The stored server as the UI sees it.
pub fn server_info(store: &dyn KeyStore) -> Result<Option<ServerInfo>, AppError> {
    let Some(target) = load_server(store)? else {
        return Ok(None);
    };
    Ok(Some(ServerInfo {
        endpoint: endpoint(&target),
        has_bootstrap_token: store.get(StoreEntry::BootstrapToken)?.is_some(),
    }))
}

/// Deletes the server and token (the identity is kept).
pub fn forget_server(store: &dyn KeyStore) -> Result<(), AppError> {
    store.delete(StoreEntry::BootstrapToken)?;
    store.delete(StoreEntry::Server)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::keystore::file::FileKeyStore;
    use arbiter_operator_client::{SigningPurpose, SigningRequest, authn::OPERATOR_CONTEXT};

    fn store() -> (tempfile::TempDir, FileKeyStore) {
        let dir = tempfile::tempdir().expect("tempdir");
        let store = FileKeyStore::new(dir.path().join("keys.json"));
        (dir, store)
    }

    #[tokio::test]
    async fn create_load_and_status_never_expose_the_seed() {
        let (_dir, store) = store();
        assert_eq!(
            status(&store).expect("status"),
            IdentityStatus::Missing,
            "fresh"
        );

        let info = create(&store).expect("create");
        assert!(
            matches!(
                create(&store),
                Err(AppError::Identity {
                    error: IdentityError::AlreadyExists
                })
            ),
            "second create refused"
        );

        let seed = store
            .get(StoreEntry::OperatorSeed)
            .expect("read")
            .expect("stored");
        assert_eq!(seed.len(), SEED_LEN, "seed stored as 32 raw bytes");

        // Nothing the frontend can receive contains the seed.
        let status = status(&store).expect("status");
        let IdentityStatus::Present { public_key, .. } = &status else {
            panic!("identity present expected, got {status:?}");
        };
        assert_eq!(public_key, &info, "status reports the created key");
        let exported = serde_json::to_string(&status).expect("json");
        for needle in [
            STANDARD.encode(seed.as_slice()),
            crate::dto::scalars::hex_lower(&seed),
        ] {
            assert!(
                !exported.contains(&needle),
                "seed must not appear in the DTO"
            );
        }

        // The loaded signer is the same identity and its Debug is redacted.
        let signer = load_signer(&store).expect("load");
        assert_eq!(PublicKeyInfo::of(&signer.public_key()), info, "same key");
        assert!(
            !format!("{signer:?}").contains(&STANDARD.encode(seed.as_slice())),
            "redacted"
        );
        let challenge = authn::AuthChallenge::generate(&mut rand::rng());
        let signature = signer
            .sign(SigningRequest {
                purpose: SigningPurpose::AuthChallenge,
                message: &challenge.format(),
                context: OPERATOR_CONTEXT,
            })
            .await
            .expect("signs");
        assert!(
            signer
                .public_key()
                .verify(&challenge, OPERATOR_CONTEXT, &signature),
            "verifies"
        );
    }

    /// Widens the race window: the seed write takes a while.
    struct SlowSeedWrites(FileKeyStore);

    impl KeyStore for SlowSeedWrites {
        fn kind(&self) -> crate::dto::KeyStoreKind {
            self.0.kind()
        }
        fn get(&self, entry: StoreEntry) -> Result<Option<Zeroizing<Vec<u8>>>, KeyStoreError> {
            self.0.get(entry)
        }
        fn set(&self, entry: StoreEntry, value: &[u8]) -> Result<(), KeyStoreError> {
            if entry == StoreEntry::OperatorSeed {
                std::thread::sleep(std::time::Duration::from_millis(50));
            }
            self.0.set(entry, value)
        }
        fn delete(&self, entry: StoreEntry) -> Result<(), KeyStoreError> {
            self.0.delete(entry)
        }
    }

    #[test]
    fn concurrent_creates_yield_one_identity() {
        let (_dir, inner) = store();
        let store = SlowSeedWrites(inner);
        let barrier = std::sync::Barrier::new(4);
        let results: Vec<_> = std::thread::scope(|scope| {
            let handles: Vec<_> = std::iter::repeat_with(|| {
                scope.spawn(|| {
                    barrier.wait();
                    create(&store)
                })
            })
            .take(4)
            .collect();
            handles
                .into_iter()
                .map(|h| h.join().expect("thread"))
                .collect()
        });
        let created: Vec<_> = results.iter().filter_map(|r| r.as_ref().ok()).collect();
        assert_eq!(created.len(), 1, "exactly one create succeeds");
        assert!(
            results.iter().filter(|r| r.is_err()).all(|r| matches!(
                r,
                Err(AppError::Identity {
                    error: IdentityError::AlreadyExists
                })
            )),
            "the others fail with AlreadyExists"
        );
        let stored = public_key(&store).expect("read").expect("present");
        assert_eq!(
            Some(&PublicKeyInfo::of(&stored)),
            created.first().copied(),
            "the returned fingerprint is the stored key"
        );
        assert_eq!(
            PublicKeyInfo::of(&load_signer(&store).expect("load").public_key()),
            PublicKeyInfo::of(&stored),
            "seed and public key belong together"
        );
    }

    #[test]
    fn missing_public_key_entry_is_repaired_from_the_seed() {
        let (_dir, store) = store();
        let info = create(&store).expect("create");
        store.delete(StoreEntry::OperatorPublicKey).expect("delete");
        let repaired = public_key(&store).expect("repair").expect("present");
        assert_eq!(PublicKeyInfo::of(&repaired), info, "same key");
        assert!(
            store
                .get(StoreEntry::OperatorPublicKey)
                .expect("read")
                .is_some(),
            "rewritten"
        );
    }

    #[test]
    fn corrupt_seed_is_reported() {
        let (_dir, store) = store();
        store
            .set(StoreEntry::OperatorSeed, &[1, 2, 3])
            .expect("write");
        assert!(
            matches!(
                load_signer(&store),
                Err(AppError::KeyStore {
                    error: KeyStoreError::Corrupt { .. }
                })
            ),
            "wrong length"
        );
        let (_dir2, empty) = self::store();
        assert!(
            matches!(
                load_signer(&empty),
                Err(AppError::Identity {
                    error: IdentityError::Missing
                })
            ),
            "missing"
        );
    }

    #[test]
    fn url_parsing_errors_are_typed() {
        for (url, reason) in [
            ("https://x:1?cert=AA", UrlError::InvalidScheme),
            ("arbiter://host?cert=AA", UrlError::MissingPort),
            ("arbiter://host:1", UrlError::MissingCert),
            ("arbiter://host:1?cert=%%%", UrlError::InvalidCertBase64),
            ("arbiter://host:1?cert=AAAA", UrlError::InvalidCertificate),
        ] {
            assert!(
                matches!(ParsedUrl::parse(url.to_owned()), Err(AppError::InvalidArbiterUrl { reason: r }) if r == reason),
                "{url} -> {reason:?}"
            );
        }
    }
}
