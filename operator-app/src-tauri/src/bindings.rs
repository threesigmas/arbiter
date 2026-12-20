//! tauri-specta wiring: one builder for the app and for the
//! `export-bindings` example, and the export/check of `src/bindings.ts`.

use crate::{
    commands,
    events::{CalloutAdded, CalloutRemoved, ConnectionStateChanged, VaultStateChanged},
};

use specta_typescript::Typescript;
use std::path::{Path, PathBuf};
use tauri_specta::{Builder, ErrorHandlingMode, collect_commands, collect_events};

const HEADER: &str = "\
// GENERATED FILE - DO NOT EDIT.
// Source: operator-app/src-tauri (tauri-specta). Regenerate with `pnpm bindings`;
// `pnpm bindings:check` fails when this file is stale. Debug builds of the app
// also rewrite it on startup.
/* eslint-disable */";

/// Every command and event the frontend sees.
pub fn specta_builder() -> Builder<tauri::Wry> {
    Builder::<tauri::Wry>::new()
        .commands(collect_commands![
            commands::app_info,
            commands::window_ready,
            commands::identity_status,
            commands::identity_create,
            commands::server_parse_url,
            commands::server_save,
            commands::server_info,
            commands::server_forget,
            commands::connection_state,
            commands::connection_connect,
            commands::connection_disconnect,
            commands::connection_retry,
            commands::callouts_list,
            commands::callout_respond,
            commands::evm_known_tokens,
            commands::vault_state,
            commands::vault_unseal,
            commands::vault_bootstrap,
            commands::sdk_clients_list,
            commands::sdk_client_revoke,
            commands::wallet_access_list,
            commands::wallet_access_grant,
            commands::wallet_access_revoke,
            commands::evm_wallets_list,
            commands::evm_wallet_create,
            commands::evm_grants_list,
            commands::evm_grant_create,
            commands::evm_grant_delete,
        ])
        .events(collect_events![
            ConnectionStateChanged,
            VaultStateChanged,
            CalloutAdded,
            CalloutRemoved,
        ])
        // Commands resolve to `{ status: "ok", data } | { status: "error", error: AppError }`.
        .error_handling(ErrorHandlingMode::Result)
        // `mockCommands(...)` for frontend tests.
        .mocks()
}

/// `operator-app/src/bindings.ts`.
pub fn default_path() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("src")
        .join("bindings.ts")
}

/// Writes the bindings to `path` (only touches the file if it changed).
pub fn export(path: &Path) -> Result<(), String> {
    specta_builder()
        .export(Typescript::default().header(HEADER), path)
        .map_err(|e| format!("exporting bindings to {}: {e}", path.display()))
}

/// Renders the bindings to a string (via a temporary file; the exporter has
/// no in-memory API).
pub fn render() -> Result<String, String> {
    let tmp = std::env::temp_dir().join(format!(
        "arbiter-operator-bindings-{}-{:?}.ts",
        std::process::id(),
        std::thread::current().id()
    ));
    let result = export(&tmp).and_then(|()| {
        std::fs::read_to_string(&tmp).map_err(|e| format!("reading {}: {e}", tmp.display()))
    });
    let _ = std::fs::remove_file(&tmp);
    result
}

/// Whether `path` holds exactly what [`render`] produces.
pub fn check(path: &Path) -> Result<bool, String> {
    let expected = render()?;
    let actual = std::fs::read_to_string(path).unwrap_or_default();
    Ok(actual == expected)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::command_names::COMMANDS;

    #[test]
    fn committed_bindings_are_up_to_date() {
        assert!(
            check(&default_path()).expect("render bindings"),
            "src/bindings.ts is stale: run `pnpm bindings` (cargo run --example export-bindings)"
        );
    }

    #[test]
    fn every_command_is_exported_once_and_listed() {
        let ts = render().expect("render");
        for name in COMMANDS {
            let needle = format!("__TAURI_INVOKE(\"{name}\"");
            assert_eq!(
                ts.matches(&needle).count(),
                1,
                "{name} exported exactly once"
            );
        }
        assert_eq!(
            ts.matches("__TAURI_INVOKE(\"").count(),
            COMMANDS.len(),
            "no command missing from command_names.rs"
        );
    }

    #[test]
    fn wide_integers_never_become_numbers() {
        let ts = render().expect("render");
        for alias in ["DecimalI64", "DecimalU256", "ChainId", "UtcTimestamp"] {
            assert!(
                ts.contains(&format!("export type {alias} = string;")),
                "{alias} crosses as a string"
            );
        }
        assert!(!ts.contains("bigint"), "no bigint in the IPC surface");
    }

    #[test]
    fn capabilities_allow_exactly_the_app_commands() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("capabilities/default.json");
        let json: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(path).expect("read capability"))
                .expect("capability is JSON");
        let permissions: Vec<&str> = json["permissions"]
            .as_array()
            .expect("permissions array")
            .iter()
            .map(|p| p.as_str().expect("plain permission identifiers"))
            .collect();
        let mut expected: Vec<String> = COMMANDS
            .iter()
            .map(|c| format!("allow-{}", c.replace('_', "-")))
            .collect();
        // tauri-specta's `events.*.listen` / `once` call `plugin:event|listen`
        // and `|unlisten`; the webview never emits.
        expected.push("core:event:allow-listen".to_owned());
        expected.push("core:event:allow-unlisten".to_owned());
        let mut actual: Vec<String> = permissions.iter().map(|p| (*p).to_owned()).collect();
        expected.sort();
        actual.sort();
        assert_eq!(
            actual, expected,
            "capability = app commands + tauri-specta events, nothing else"
        );
    }
}
