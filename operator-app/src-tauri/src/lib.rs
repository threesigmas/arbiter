//! Arbiter operator app: a thin Tauri 2 shell over `arbiter-operator-client`.
//!
//! * [`service`]: the command layer's core and the connection supervisor,
//!   independent of Tauri;
//! * [`commands`]: the Tauri commands (thin wrappers);
//! * [`dto`], [`error`], [`events`]: the IPC surface exported to
//!   `src/bindings.ts` by [`bindings`];
//! * [`keystore`], [`identity`]: secure storage of the operator seed and the
//!   server settings.

pub mod bindings;
pub mod callouts;
mod command_names;
pub mod commands;
pub mod dto;
pub mod error;
pub mod events;
pub mod identity;
pub mod keystore;
pub mod service;

pub use command_names::COMMANDS;

use crate::{
    events::TauriEventSink,
    service::{AppService, ServiceConfig},
};

use std::{sync::Arc, time::Duration};
use tauri::{Manager as _, WebviewWindow, WebviewWindowBuilder};

/// Label of the only window (`tauri.conf.json` `app.windows[0].label`).
const MAIN_WINDOW: &str = "main";

/// If the frontend never signals `window_ready` (e.g. it failed to load), the
/// window is shown anyway after this long so the app is not invisible.
const SHOW_WINDOW_FALLBACK: Duration = Duration::from_secs(5);

fn init_tracing() {
    use tracing_subscriber::{EnvFilter, fmt};
    let default = if cfg!(debug_assertions) {
        "info,arbiter_operator_app_lib=debug,arbiter_operator_client=debug"
    } else {
        "warn,arbiter_operator_app_lib=info,arbiter_operator_client=info"
    };
    let filter = EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new(default));
    let _ = fmt().with_env_filter(filter).with_target(true).try_init();
}

/// Shows and focuses the window (idempotent).
pub(crate) fn show_window(window: &WebviewWindow) {
    if window.is_visible().unwrap_or(false) {
        return;
    }
    if let Err(error) = window.show() {
        tracing::warn!(%error, "could not show the window");
    }
    let _ = window.set_focus();
}

/// Only the app's own pages may load in the webview.
fn is_app_url(url: &tauri::Url) -> bool {
    let host = url.host_str().unwrap_or_default();
    let app_origin = url.scheme() == "tauri" || host == "tauri.localhost";
    let dev_server = cfg!(debug_assertions)
        && url.scheme() == "http"
        && matches!(host, "localhost" | "127.0.0.1")
        && url.port() == Some(1420);
    app_origin || dev_server
}

fn create_main_window(app: &tauri::App) -> tauri::Result<WebviewWindow> {
    let config = app
        .config()
        .app
        .windows
        .iter()
        .find(|w| w.label == MAIN_WINDOW)
        .cloned()
        .ok_or_else(|| tauri::Error::WindowNotFound)?;
    WebviewWindowBuilder::from_config(app.handle(), &config)?
        .on_navigation(|url| {
            let allowed = is_app_url(url);
            if !allowed {
                tracing::warn!(scheme = url.scheme(), host = ?url.host_str(), "blocked navigation");
            }
            allowed
        })
        .build()
}

fn setup(
    app: &mut tauri::App,
    builder: &tauri_specta::Builder<tauri::Wry>,
) -> Result<(), Box<dyn std::error::Error>> {
    builder.mount_events(app)?;

    // The key store service name is the Tauri identifier, defined once in
    // tauri.conf.json.
    let service_name = app.config().identifier.clone();
    #[cfg(desktop)]
    let store = keystore::desktop_store(&service_name);
    #[cfg(mobile)]
    let store: Arc<dyn keystore::KeyStore> = Arc::new(keystore::mobile::BiometricGate::new(
        app.handle().clone(),
        keystore::native::NativeKeyStore::new(&service_name),
    ));
    tracing::info!(keystore = ?store.kind(), "key store selected");

    let service = AppService::new(
        store,
        Arc::new(TauriEventSink(app.handle().clone())),
        ServiceConfig::default(),
    );
    app.manage(service);

    let window = create_main_window(app)?;
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(SHOW_WINDOW_FALLBACK).await;
        if !window.is_visible().unwrap_or(true) {
            tracing::warn!("frontend did not call window_ready; showing the window anyway");
            show_window(&window);
        }
    });
    Ok(())
}

/// Runs the app.
///
/// # Panics
///
/// If Tauri fails to start (no display, invalid configuration).
#[cfg_attr(mobile, tauri::mobile_entry_point)]
#[expect(
    clippy::exit,
    reason = "`tauri::generate_context!` expands to a `process::exit` on asset errors"
)]
pub fn run() {
    init_tracing();
    let builder = bindings::specta_builder();

    #[cfg(debug_assertions)]
    if let Err(error) = bindings::export(&bindings::default_path()) {
        tracing::warn!(%error, "could not export src/bindings.ts");
    }

    let app = tauri::Builder::default();
    #[cfg(mobile)]
    let app = app.plugin(tauri_plugin_biometric::init());
    app.invoke_handler(builder.invoke_handler())
        .setup(move |app| setup(app, &builder))
        .run(tauri::generate_context!())
        .expect("error while running the Arbiter operator app");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_app_urls_may_load() {
        for ok in ["tauri://localhost/", "http://tauri.localhost/index.html"] {
            assert!(is_app_url(&tauri::Url::parse(ok).expect("url")), "{ok}");
        }
        for blocked in [
            "https://example.com/",
            "http://localhost:8080/",
            "file:///etc/passwd",
        ] {
            assert!(
                !is_app_url(&tauri::Url::parse(blocked).expect("url")),
                "{blocked}"
            );
        }
    }

    #[test]
    fn identifier_is_defined_once_in_tauri_conf() {
        let conf: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).expect("json");
        assert!(
            conf["identifier"]
                .as_str()
                .is_some_and(|id| id.contains('.')),
            "reverse-DNS identifier (the key store service name)"
        );
        assert_eq!(
            conf["app"]["windows"][0]["label"], MAIN_WINDOW,
            "main window label"
        );
        assert_eq!(
            conf["app"]["windows"][0]["create"], false,
            "window is created in setup()"
        );
    }
}
