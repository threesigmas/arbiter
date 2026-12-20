//! End to end: [`AppService`] (the layer under every Tauri command) against
//! the real `arbiter-server` stack on localhost, with the plain-file key store
//! and a collecting event sink in place of Tauri.
//!
//! The file key store only exists in debug builds, hence the `cfg`.
#![cfg(debug_assertions)]

use arbiter_operator_app_lib::{
    dto::{
        BootstrapOutcome, ConnectionState, EvmGrantId, IdentityStatus, Passphrase, SdkClientId,
        SessionPhase, VaultState,
    },
    error::AppError,
    events::{AppEvent, EventSink},
    keystore::{KeyStore, StoreEntry, file::FileKeyStore},
    service::{AppService, ServiceConfig},
};
use arbiter_proto::proto::arbiter_service_server::ArbiterServiceServer;
use arbiter_proto::url::ArbiterUrl;
use arbiter_server::{Server, actors::bootstrap::GetToken, context::ServerContext, db};

use std::{
    sync::{Arc, Mutex},
    time::Duration,
};
use tokio::net::TcpListener;
use tokio_stream::wrappers::TcpListenerStream;
use tonic::transport::{Identity, ServerTlsConfig};

const STEP: Duration = Duration::from_secs(30);

#[derive(Default)]
struct Collect(Mutex<Vec<AppEvent>>);

impl EventSink for Collect {
    fn emit(&self, event: AppEvent) {
        self.0.lock().expect("events lock").push(event);
    }
}

impl Collect {
    fn connection_states(&self) -> Vec<ConnectionState> {
        self.0
            .lock()
            .expect("events lock")
            .iter()
            .filter_map(|e| match e {
                AppEvent::ConnectionState(s) => Some(s.clone()),
                _ => None,
            })
            .collect()
    }
}

/// The server keeps its bootstrap token under `$HOME/.arbiter`; keep tests
/// away from the developer's real one.
fn isolate_home() {
    static ONCE: std::sync::Once = std::sync::Once::new();
    ONCE.call_once(|| {
        let home =
            std::env::temp_dir().join(format!("arbiter-operator-app-test-{}", std::process::id()));
        std::fs::create_dir_all(&home).expect("create test home");
        // SAFETY: runs once, before any server code in this process reads the
        // environment; concurrent callers block on the `Once`.
        unsafe {
            std::env::set_var("HOME", &home);
        }
    });
}

async fn start_server() -> (ServerContext, ArbiterUrl) {
    isolate_home();
    let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();
    let ctx = ServerContext::new(db::create_test_pool().await)
        .await
        .expect("server context");
    let token = ctx
        .actors
        .bootstrapper
        .ask(GetToken)
        .await
        .expect("bootstrap token");
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind");
    let addr = listener.local_addr().expect("local addr");
    let tls =
        ServerTlsConfig::new().identity(Identity::from_pem(ctx.tls.cert_pem(), ctx.tls.key_pem()));
    tokio::spawn(
        tonic::transport::Server::builder()
            .tls_config(tls)
            .expect("tls config")
            .add_service(ArbiterServiceServer::new(Server::new(ctx.clone())))
            .serve_with_incoming(TcpListenerStream::new(listener)),
    );
    let url = ArbiterUrl {
        host: addr.ip().to_string(),
        port: addr.port(),
        ca_cert: ctx.tls.ca_cert().clone().into_owned(),
        bootstrap_token: token,
    };
    (ctx, url)
}

async fn wait_for(
    service: &AppService,
    what: &str,
    done: impl Fn(&ConnectionState) -> bool,
) -> ConnectionState {
    tokio::time::timeout(STEP, async {
        loop {
            let state = service.connection_state().await.expect("connection_state");
            if done(&state) {
                return state;
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    })
    .await
    .unwrap_or_else(|_| panic!("timed out waiting for {what}"))
}

fn passphrase(text: &str) -> Passphrase {
    serde_json::from_value(serde_json::Value::String(text.to_owned())).expect("passphrase")
}

#[tokio::test(flavor = "multi_thread")]
async fn first_operator_bootstraps_and_uses_a_session() {
    let (_ctx, url) = start_server().await;
    assert!(
        url.bootstrap_token.is_some(),
        "fresh server has a bootstrap token"
    );

    let dir = tempfile::tempdir().expect("tempdir");
    let store = Arc::new(FileKeyStore::new(dir.path().join("keys.json")));
    let events = Arc::new(Collect::default());
    let dyn_store: Arc<dyn KeyStore> = Arc::<FileKeyStore>::clone(&store);
    let dyn_events: Arc<dyn EventSink> = Arc::<Collect>::clone(&events);
    let service = AppService::new(
        dyn_store,
        dyn_events,
        ServiceConfig {
            backoff: vec![Duration::from_millis(100)],
            ..ServiceConfig::default()
        },
    );

    // Nothing configured yet.
    assert!(matches!(
        service.connection_connect().await.expect("connect"),
        ConnectionState::NotConfigured { .. }
    ));

    // Identity: only public data crosses the boundary.
    let key = service.identity_create().await.expect("identity_create");
    assert!(matches!(
        service.identity_create().await,
        Err(AppError::Identity { .. })
    ));
    match service.identity_status().await.expect("identity_status") {
        IdentityStatus::Present { public_key, .. } => assert_eq!(public_key, key),
        IdentityStatus::Missing => panic!("identity was just created"),
    }

    // Server settings, including the one-time bootstrap token.
    let info = service
        .server_save(url.to_string())
        .await
        .expect("server_save");
    assert!(info.has_bootstrap_token);
    assert!(
        store
            .get(StoreEntry::BootstrapToken)
            .expect("get")
            .is_some()
    );

    // Connect: registers with the token and lands in the vault gate.
    service
        .connection_connect()
        .await
        .expect("connection_connect");
    let state = wait_for(&service, "vault gate", |s| {
        matches!(
            s,
            ConnectionState::Connected {
                phase: SessionPhase::VaultGate { .. },
                ..
            }
        )
    })
    .await;
    assert!(
        matches!(
            state,
            ConnectionState::Connected {
                phase: SessionPhase::VaultGate {
                    vault: VaultState::Unbootstrapped
                },
                ..
            }
        ),
        "{state:?}"
    );
    assert!(
        store
            .get(StoreEntry::BootstrapToken)
            .expect("get")
            .is_none(),
        "the consumed bootstrap token is deleted after registration"
    );
    assert!(
        events.connection_states().iter().any(|s| matches!(
            s,
            ConnectionState::Authenticating {
                with_bootstrap_token: true,
                ..
            }
        )),
        "Authenticating was published"
    );

    // Wire commands other than vault ones are gated locally.
    assert!(matches!(
        service.evm_wallets_list().await,
        Err(AppError::VaultGated { .. })
    ));
    assert!(matches!(
        service.vault_bootstrap(passphrase("")).await,
        Err(AppError::Validation { .. })
    ));

    let outcome = service
        .vault_bootstrap(passphrase("correct horse battery staple"))
        .await
        .expect("vault_bootstrap");
    assert_eq!(outcome, BootstrapOutcome::Bootstrapped);
    wait_for(&service, "ready", |s| {
        matches!(
            s,
            ConnectionState::Connected {
                phase: SessionPhase::Ready,
                ..
            }
        )
    })
    .await;
    assert!(matches!(
        service.vault_unseal(passphrase("x")).await,
        Err(AppError::VaultAlreadyUnsealed)
    ));

    // Session.
    let wallet = service
        .evm_wallet_create()
        .await
        .expect("evm_wallet_create");
    let wallets = service.evm_wallets_list().await.expect("evm_wallets_list");
    assert!(wallets.contains(&wallet), "{wallets:?}");
    assert!(
        service
            .sdk_clients_list()
            .await
            .expect("sdk_clients_list")
            .is_empty()
    );

    // Requests the server does not implement are refused before the wire and
    // leave the connection up.
    assert!(matches!(
        service.sdk_client_revoke(SdkClientId(1)).await,
        Err(AppError::NotSupportedByServer { .. })
    ));
    assert!(matches!(
        service.evm_grant_delete(EvmGrantId(1)).await,
        Err(AppError::NotSupportedByServer { .. })
    ));
    assert!(matches!(
        service.connection_state().await.expect("state"),
        ConnectionState::Connected {
            phase: SessionPhase::Ready,
            ..
        }
    ));
    service.evm_wallets_list().await.expect("still connected");

    // Disconnect is final until the next connect.
    service.connection_disconnect().await;
    assert_eq!(
        service.connection_state().await.expect("state"),
        ConnectionState::Disconnected
    );
    assert!(matches!(
        service.evm_wallets_list().await,
        Err(AppError::NotConnected)
    ));

    // Reconnect with the stored identity alone (no token any more): the vault
    // is still unsealed on the server, so this is a session straight away.
    service.connection_connect().await.expect("reconnect");
    wait_for(&service, "ready after reconnect", |s| {
        matches!(
            s,
            ConnectionState::Connected {
                phase: SessionPhase::Ready,
                ..
            }
        )
    })
    .await;
    service.connection_disconnect().await;
}

/// The server consumes the bootstrap token when it accepts the
/// authentication. If the connect fails after that point (here: the vault
/// actor is gone, so the server ends the stream right after `AuthResult::
/// Success`), the stored token must already be gone, and the next attempt
/// must authenticate without it instead of failing with `TokenInvalid`.
#[tokio::test(flavor = "multi_thread")]
async fn bootstrap_token_is_deleted_once_authentication_succeeded() {
    let (ctx, url) = start_server().await;
    let dir = tempfile::tempdir().expect("tempdir");
    let store = Arc::new(FileKeyStore::new(dir.path().join("keys.json")));
    let events = Arc::new(Collect::default());
    let dyn_store: Arc<dyn KeyStore> = Arc::<FileKeyStore>::clone(&store);
    let dyn_events: Arc<dyn EventSink> = Arc::<Collect>::clone(&events);
    let service = AppService::new(dyn_store, dyn_events, ServiceConfig::default());
    service.identity_create().await.expect("identity_create");
    service
        .server_save(url.to_string())
        .await
        .expect("server_save");

    // Authentication does not involve the vault; everything after it does.
    ctx.actors.vault.kill();
    ctx.actors.vault.wait_for_shutdown().await;

    service
        .connection_connect()
        .await
        .expect("connection_connect");
    let state = wait_for(&service, "error after auth", |s| {
        matches!(s, ConnectionState::Error { .. })
    })
    .await;
    assert!(
        store
            .get(StoreEntry::BootstrapToken)
            .expect("get")
            .is_none(),
        "token deleted although the connect failed after auth: {state:?}"
    );

    service.connection_retry().await.expect("connection_retry");
    let authenticating = || -> Vec<bool> {
        events
            .connection_states()
            .iter()
            .filter_map(|s| match s {
                ConnectionState::Authenticating {
                    with_bootstrap_token,
                    ..
                } => Some(*with_bootstrap_token),
                _ => None,
            })
            .collect()
    };
    tokio::time::timeout(STEP, async {
        while authenticating().len() < 2 {
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    })
    .await
    .expect("second attempt reached authentication");
    let authenticating = authenticating();
    assert_eq!(
        authenticating,
        [true, false],
        "first attempt used the token, the retry did not"
    );
    service.connection_disconnect().await;
}
