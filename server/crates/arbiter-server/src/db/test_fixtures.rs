//! Real parent rows for tests.
//!
//! Foreign keys are enforced on every pooled connection, so a test that needs
//! an `evm_wallet_access` row (or anything referencing one) must first create
//! the wallet and the SDK client it points to. These helpers insert minimal,
//! unique rows for that purpose.
//!
//! Like [`create_test_pool`](super::create_test_pool), this module is public
//! and always compiled so that both the unit tests in `src/` and the
//! integration tests in `tests/` share one set of fixtures.

use arbiter_proto::ClientMetadata;
use diesel::{ExpressionMethods as _, insert_into};
use diesel_async::RunQueryDsl as _;

use super::{
    DatabaseConnection,
    models::{EvmWalletAccess, EvmWalletId},
    schema::{
        aead_encrypted, client_metadata, evm_wallet, evm_wallet_access, program_client,
        root_key_history,
    },
};

/// Inserts an EVM wallet backed by placeholder key material (its own root key
/// row and AEAD row) and returns its id.
pub async fn insert_wallet(conn: &mut DatabaseConnection) -> EvmWalletId {
    let root_key_id: i32 = insert_into(root_key_history::table)
        .values((
            root_key_history::ciphertext.eq(vec![0_u8; 32]),
            root_key_history::tag.eq(vec![0_u8; 16]),
            root_key_history::root_key_encryption_nonce.eq(vec![0_u8; 24]),
            root_key_history::data_encryption_nonce.eq(vec![0_u8; 24]),
            root_key_history::salt.eq(vec![0_u8; 16]),
        ))
        .returning(root_key_history::id)
        .get_result(conn)
        .await
        .expect("insert fixture root key");

    let aead_id: i32 = insert_into(aead_encrypted::table)
        .values((
            aead_encrypted::ciphertext.eq(vec![0_u8; 32]),
            aead_encrypted::tag.eq(vec![0_u8; 16]),
            aead_encrypted::current_nonce.eq(vec![0_u8; 24]),
            aead_encrypted::associated_root_key_id.eq(root_key_id),
        ))
        .returning(aead_encrypted::id)
        .get_result(conn)
        .await
        .expect("insert fixture aead row");

    insert_into(evm_wallet::table)
        .values((
            evm_wallet::address.eq(rand::random::<[u8; 20]>().to_vec()),
            evm_wallet::aead_encrypted_id.eq(aead_id),
        ))
        .returning(evm_wallet::id)
        .get_result(conn)
        .await
        .expect("insert fixture wallet")
}

/// Inserts an SDK client with a random public key and placeholder metadata
/// and returns the client id.
pub async fn insert_client(conn: &mut DatabaseConnection) -> i32 {
    let metadata = ClientMetadata {
        name: "fixture client".to_owned(),
        description: None,
        version: None,
    };
    insert_client_with(conn, rand::random::<[u8; 32]>().to_vec(), &metadata).await
}

/// Inserts an SDK client with the given public key and metadata and returns
/// the client id. No integrity envelope is written; sign the row separately
/// when the test needs one.
pub async fn insert_client_with(
    conn: &mut DatabaseConnection,
    public_key: Vec<u8>,
    metadata: &ClientMetadata,
) -> i32 {
    let metadata_id: i32 = insert_into(client_metadata::table)
        .values((
            client_metadata::name.eq(&metadata.name),
            client_metadata::description.eq(&metadata.description),
            client_metadata::version.eq(&metadata.version),
        ))
        .returning(client_metadata::id)
        .get_result(conn)
        .await
        .expect("insert fixture client metadata");

    insert_into(program_client::table)
        .values((
            program_client::public_key.eq(public_key),
            program_client::metadata_id.eq(metadata_id),
        ))
        .returning(program_client::id)
        .get_result(conn)
        .await
        .expect("insert fixture client")
}

/// Inserts a wallet-access row with the given `id`, pointing to a freshly
/// inserted wallet and SDK client.
pub async fn insert_wallet_access(conn: &mut DatabaseConnection, id: i32) -> EvmWalletAccess {
    let wallet_id = insert_wallet(conn).await;
    let client_id = insert_client(conn).await;

    insert_into(evm_wallet_access::table)
        .values((
            evm_wallet_access::id.eq(id),
            evm_wallet_access::wallet_id.eq(wallet_id),
            evm_wallet_access::client_id.eq(client_id),
        ))
        .returning(<EvmWalletAccess as diesel::SelectableHelper<_>>::as_select())
        .get_result(conn)
        .await
        .expect("insert fixture wallet access")
}
