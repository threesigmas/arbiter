// Every command the app exposes, in one place. `build.rs` includes this file
// to generate one `allow-<command>` permission per command (so nothing is
// callable without a capability), and tests check it against the tauri-specta
// builder and `capabilities/default.json`.

/// Rust names of all app commands.
pub const COMMANDS: &[&str] = &[
    "app_info",
    "window_ready",
    "identity_status",
    "identity_create",
    "server_parse_url",
    "server_save",
    "server_info",
    "server_forget",
    "connection_state",
    "connection_connect",
    "connection_disconnect",
    "connection_retry",
    "callouts_list",
    "callout_respond",
    "evm_known_tokens",
    "vault_state",
    "vault_unseal",
    "vault_bootstrap",
    "sdk_clients_list",
    "sdk_client_revoke",
    "wallet_access_list",
    "wallet_access_grant",
    "wallet_access_revoke",
    "evm_wallets_list",
    "evm_wallet_create",
    "evm_grants_list",
    "evm_grant_create",
    "evm_grant_delete",
];
