//! Plain-file key store for tests and local development.
//!
//! **Not secure**: compiled only into tests and debug builds (`cfg(any(test,
//! debug_assertions))`), selected at runtime by
//! `ARBITER_OPERATOR_DEV_KEYSTORE`. Release builds do not contain it.
//!
//! Format: a JSON object `{ "<entry name>": "<standard base64>" }`, written
//! atomically (temp file + rename) with mode 0600 on Unix.

use super::{KeyStore, StoreEntry};
use crate::{dto::KeyStoreKind, error::KeyStoreError};

use base64::{Engine as _, engine::general_purpose::STANDARD};
use std::{collections::BTreeMap, io::Write as _, path::PathBuf, sync::Mutex};
use zeroize::Zeroizing;

type Entries = BTreeMap<String, Zeroizing<String>>;

/// JSON-file [`KeyStore`].
#[derive(Debug)]
pub struct FileKeyStore {
    path: PathBuf,
    lock: Mutex<()>,
}

impl FileKeyStore {
    /// A store backed by `path` (created on first write).
    pub const fn new(path: PathBuf) -> Self {
        Self {
            path,
            lock: Mutex::new(()),
        }
    }

    fn unavailable(&self, what: &str, error: &dyn std::fmt::Display) -> KeyStoreError {
        KeyStoreError::Unavailable {
            detail: format!("dev key store {}: {what}: {error}", self.path.display()),
        }
    }

    fn read_all(&self) -> Result<Entries, KeyStoreError> {
        let text = match std::fs::read_to_string(&self.path) {
            Ok(text) => Zeroizing::new(text),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Entries::new()),
            Err(e) => return Err(self.unavailable("read", &e)),
        };
        let raw: BTreeMap<String, String> =
            serde_json::from_str(&text).map_err(|_| KeyStoreError::Corrupt {
                entry: "<file>".to_owned(),
            })?;
        Ok(raw
            .into_iter()
            .map(|(k, v)| (k, Zeroizing::new(v)))
            .collect())
    }

    fn write_all(&self, entries: &Entries) -> Result<(), KeyStoreError> {
        let plain: BTreeMap<&str, &str> = entries
            .iter()
            .map(|(k, v)| (k.as_str(), v.as_str()))
            .collect();
        let text = Zeroizing::new(
            serde_json::to_string_pretty(&plain).map_err(|e| self.unavailable("encode", &e))?,
        );
        let tmp = self.path.with_extension("tmp");
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create(true).truncate(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt as _;
            options.mode(0o600);
        }
        let mut file = options
            .open(&tmp)
            .map_err(|e| self.unavailable("create", &e))?;
        file.write_all(text.as_bytes())
            .and_then(|()| file.sync_all())
            .map_err(|e| self.unavailable("write", &e))?;
        std::fs::rename(&tmp, &self.path).map_err(|e| self.unavailable("rename", &e))
    }

    fn locked<T>(&self, f: impl FnOnce() -> Result<T, KeyStoreError>) -> Result<T, KeyStoreError> {
        let _guard = self
            .lock
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        f()
    }
}

impl KeyStore for FileKeyStore {
    fn kind(&self) -> KeyStoreKind {
        KeyStoreKind::DevFile
    }

    fn get(&self, entry: StoreEntry) -> Result<Option<Zeroizing<Vec<u8>>>, KeyStoreError> {
        self.locked(|| {
            let entries = self.read_all()?;
            entries
                .get(entry.name())
                .map(|b64| {
                    STANDARD
                        .decode(b64.as_bytes())
                        .map(Zeroizing::new)
                        .map_err(|_| KeyStoreError::Corrupt {
                            entry: entry.name().to_owned(),
                        })
                })
                .transpose()
        })
    }

    fn set(&self, entry: StoreEntry, value: &[u8]) -> Result<(), KeyStoreError> {
        self.locked(|| {
            let mut entries = self.read_all()?;
            entries.insert(
                entry.name().to_owned(),
                Zeroizing::new(STANDARD.encode(value)),
            );
            self.write_all(&entries)
        })
    }

    fn delete(&self, entry: StoreEntry) -> Result<(), KeyStoreError> {
        self.locked(|| {
            let mut entries = self.read_all()?;
            if entries.remove(entry.name()).is_some() {
                self.write_all(&entries)?;
            }
            Ok(())
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn set_get_delete_round_trip() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("keys.json");
        let store = FileKeyStore::new(path.clone());

        assert_eq!(
            store.get(StoreEntry::Server).expect("read"),
            None,
            "empty store"
        );
        store
            .delete(StoreEntry::Server)
            .expect("deleting a missing entry is fine");

        store
            .set(StoreEntry::Server, b"{\"host\":\"h\"}")
            .expect("write");
        store
            .set(StoreEntry::OperatorSeed, &[7_u8; 32])
            .expect("write");
        assert_eq!(
            store
                .get(StoreEntry::Server)
                .expect("read")
                .as_deref()
                .map(Vec::as_slice),
            Some(&b"{\"host\":\"h\"}"[..]),
            "value round trip"
        );

        // A second instance on the same file sees the data (persistence).
        let reopened = FileKeyStore::new(path.clone());
        assert_eq!(
            reopened
                .get(StoreEntry::OperatorSeed)
                .expect("read")
                .as_deref()
                .map(Vec::len),
            Some(32),
            "persisted"
        );

        store.delete(StoreEntry::OperatorSeed).expect("delete");
        assert_eq!(
            store.get(StoreEntry::OperatorSeed).expect("read"),
            None,
            "deleted"
        );
        assert!(
            store.get(StoreEntry::Server).expect("read").is_some(),
            "others kept"
        );
        assert_eq!(store.kind(), KeyStoreKind::DevFile, "kind");

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt as _;
            let mode = std::fs::metadata(&path).expect("stat").permissions().mode();
            assert_eq!(mode & 0o777, 0o600, "owner-only permissions");
        }
    }

    #[test]
    fn corrupt_file_is_reported() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("keys.json");
        std::fs::write(&path, "not json").expect("write");
        let store = FileKeyStore::new(path.clone());
        assert!(
            matches!(
                store.get(StoreEntry::Server),
                Err(KeyStoreError::Corrupt { .. })
            ),
            "corrupt file"
        );
        std::fs::write(&path, r#"{"server-v1":"%%%"}"#).expect("write");
        assert_eq!(
            store.get(StoreEntry::Server),
            Err(KeyStoreError::Corrupt {
                entry: "server-v1".to_owned()
            }),
            "corrupt entry"
        );
    }
}
