//! Tauri commands: thin wrappers over [`AppService`].
//!
//! tauri-specta reads their signatures from Tauri's command metadata and
//! exports them as `commands.<camelCase>` in `src/bindings.ts`.
//!
//! Every command returns `Result<T, AppError>`.

use crate::{
    dto::{
        AppInfo, BootstrapOutcome, Callout, CalloutId, ChainId, ConnectionState, EvmGrant,
        EvmGrantId, EvmWallet, IdentityStatus, KnownToken, NewEvmGrant, Passphrase, Platform,
        PublicKeyInfo, SdkClient, SdkClientId, ServerInfo, UnsealOutcome, VaultState, WalletAccess,
        WalletAccessEntry, WalletAccessId,
    },
    error::AppError,
    service::AppService,
};

use tauri::{AppHandle, State, WebviewWindow};

type Service<'a> = State<'a, AppService>;

// ---------------------------------------------------------------------------
// Local

/// Build and runtime facts for the About screen.
#[tauri::command]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri injects command arguments by value"
)]
pub fn app_info(app: AppHandle, service: Service<'_>) -> Result<AppInfo, AppError> {
    Ok(AppInfo {
        app_version: app.package_info().version.to_string(),
        git_commit: env!("ARBITER_GIT_COMMIT").to_owned(),
        tauri_version: tauri::VERSION.to_owned(),
        identifier: app.config().identifier.clone(),
        platform: Platform::current(),
        keystore: service.keystore_kind(),
        proto_revision: format!(
            "arbiter-proto {} (protobufs {})",
            env!("ARBITER_PROTO_VERSION"),
            env!("ARBITER_PROTOBUFS_TREE")
        ),
        server_version: None,
    })
}

/// The frontend painted its first frame: show the (initially hidden) window.
#[tauri::command]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri injects command arguments by value"
)]
pub fn window_ready(window: WebviewWindow) -> Result<(), AppError> {
    crate::show_window(&window);
    Ok(())
}

/// Whether this device has an operator identity (public key and fingerprint
/// only; never seed bytes).
#[tauri::command]
pub async fn identity_status(service: Service<'_>) -> Result<IdentityStatus, AppError> {
    service.identity_status().await
}

/// Generates and stores a new ML-DSA-87 identity. Errors with
/// `Identity { AlreadyExists }` if one exists.
#[tauri::command]
pub async fn identity_create(service: Service<'_>) -> Result<PublicKeyInfo, AppError> {
    service.identity_create().await
}

/// Parses an `arbiter://` URL without side effects.
#[tauri::command]
pub fn server_parse_url(url: String) -> Result<ServerInfo, AppError> {
    AppService::server_parse_url(url)
}

/// Disconnects, stores host, port, CA certificate and (separately) the
/// bootstrap token in the secure store. Call `connectionConnect` next.
#[tauri::command]
pub async fn server_save(service: Service<'_>, url: String) -> Result<ServerInfo, AppError> {
    service.server_save(url).await
}

/// The configured server, if any.
#[tauri::command]
pub async fn server_info(service: Service<'_>) -> Result<Option<ServerInfo>, AppError> {
    service.server_info().await
}

/// Disconnects and deletes the server and token; the identity is kept.
#[tauri::command]
pub async fn server_forget(service: Service<'_>) -> Result<(), AppError> {
    service.server_forget().await
}

/// Current connection state.
#[tauri::command]
pub async fn connection_state(service: Service<'_>) -> Result<ConnectionState, AppError> {
    service.connection_state().await
}

/// Starts connecting (idempotent). Progress arrives as
/// `connectionStateChanged` events.
#[tauri::command]
pub async fn connection_connect(service: Service<'_>) -> Result<ConnectionState, AppError> {
    service.connection_connect().await
}

/// Closes the connection and stops reconnecting.
#[tauri::command]
pub async fn connection_disconnect(service: Service<'_>) -> Result<(), AppError> {
    service.connection_disconnect().await;
    Ok(())
}

/// Cancels any scheduled reconnect and connects now.
#[tauri::command]
pub async fn connection_retry(service: Service<'_>) -> Result<ConnectionState, AppError> {
    service.connection_retry().await
}

/// Pending callouts, oldest first.
#[tauri::command]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri injects command arguments by value"
)]
pub fn callouts_list(service: Service<'_>) -> Result<Vec<Callout>, AppError> {
    Ok(service.callouts_list())
}

/// Tokens from Arbiter's built-in ERC-20 registry, optionally for one chain.
#[tauri::command]
pub fn evm_known_tokens(chain_id: Option<ChainId>) -> Result<Vec<KnownToken>, AppError> {
    let chain = chain_id.map(|c| c.parse("chain_id")).transpose()?;
    Ok(crate::dto::evm::known_tokens(chain))
}

// ---------------------------------------------------------------------------
// Wire

/// `vault.query_state` (vault gate and session).
#[tauri::command]
pub async fn vault_state(service: Service<'_>) -> Result<VaultState, AppError> {
    service.vault_state().await
}

/// Unseals the vault (vault gate only). The passphrase is moved into a
/// zeroizing buffer on arrival and never stored or logged.
#[tauri::command]
pub async fn vault_unseal(
    service: Service<'_>,
    passphrase: Passphrase,
) -> Result<UnsealOutcome, AppError> {
    service.vault_unseal(passphrase).await
}

/// Bootstraps an unbootstrapped vault with a new passphrase (vault gate only).
#[tauri::command]
pub async fn vault_bootstrap(
    service: Service<'_>,
    passphrase: Passphrase,
) -> Result<BootstrapOutcome, AppError> {
    service.vault_bootstrap(passphrase).await
}

/// Registered SDK clients.
#[tauri::command]
pub async fn sdk_clients_list(service: Service<'_>) -> Result<Vec<SdkClient>, AppError> {
    service.sdk_clients_list().await
}

/// Always `NotSupportedByServer` today (the server does not implement
/// revoke); nothing is sent.
#[tauri::command]
pub async fn sdk_client_revoke(
    service: Service<'_>,
    client_id: SdkClientId,
) -> Result<(), AppError> {
    service.sdk_client_revoke(client_id).await
}

/// All wallet access entries.
#[tauri::command]
pub async fn wallet_access_list(service: Service<'_>) -> Result<Vec<WalletAccessEntry>, AppError> {
    service.wallet_access_list().await
}

/// Grants wallet access; returns the fresh list.
#[tauri::command]
pub async fn wallet_access_grant(
    service: Service<'_>,
    accesses: Vec<WalletAccess>,
) -> Result<Vec<WalletAccessEntry>, AppError> {
    service.wallet_access_grant(accesses).await
}

/// Revokes wallet access entries; returns the fresh list.
#[tauri::command]
pub async fn wallet_access_revoke(
    service: Service<'_>,
    access_ids: Vec<WalletAccessId>,
) -> Result<Vec<WalletAccessEntry>, AppError> {
    service.wallet_access_revoke(access_ids).await
}

/// EVM wallets.
#[tauri::command]
pub async fn evm_wallets_list(service: Service<'_>) -> Result<Vec<EvmWallet>, AppError> {
    service.evm_wallets_list().await
}

/// Creates an EVM wallet (key generated inside the vault).
#[tauri::command]
pub async fn evm_wallet_create(service: Service<'_>) -> Result<EvmWallet, AppError> {
    service.evm_wallet_create().await
}

/// Grants, optionally for one wallet access (filtered locally: the server
/// ignores the filter).
#[tauri::command]
pub async fn evm_grants_list(
    service: Service<'_>,
    wallet_access_id: Option<WalletAccessId>,
) -> Result<Vec<EvmGrant>, AppError> {
    service.evm_grants_list(wallet_access_id).await
}

/// Creates a grant. Every field is validated in Rust; failures are
/// `Validation { field }` with the DTO field path.
#[tauri::command]
pub async fn evm_grant_create(
    service: Service<'_>,
    grant: NewEvmGrant,
) -> Result<EvmGrantId, AppError> {
    service.evm_grant_create(grant).await
}

/// Always `NotSupportedByServer` today (the server does not implement grant
/// deletion); nothing is sent.
#[tauri::command]
pub async fn evm_grant_delete(service: Service<'_>, grant_id: EvmGrantId) -> Result<(), AppError> {
    service.evm_grant_delete(grant_id).await
}

/// Approves or denies an SDK-client connection callout.
#[tauri::command]
pub async fn callout_respond(
    service: Service<'_>,
    callout_id: CalloutId,
    approved: bool,
) -> Result<(), AppError> {
    service.callout_respond(callout_id, approved).await
}
