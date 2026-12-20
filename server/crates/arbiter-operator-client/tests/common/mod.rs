#![allow(
    dead_code,
    reason = "shared test helpers; not every test binary uses all of them"
)]

use arbiter_operator_client::{
    ArbiterUrl, InMemorySigner, OperatorClient, OperatorSigner as _, Passphrase, ServerTarget,
};
use arbiter_proto::proto::arbiter_service_server::ArbiterServiceServer;
use arbiter_server::{
    Server,
    actors::bootstrap::GetToken,
    context::ServerContext,
    crypto::integrity,
    db::{self, schema},
    peers::operator::Credentials,
};

use diesel::{ExpressionMethods as _, insert_into};
use diesel_async::RunQueryDsl as _;
use std::time::Duration;
use tokio::net::TcpListener;
use tokio_stream::wrappers::TcpListenerStream;
use tonic::transport::{Identity, ServerTlsConfig};

pub const PASSPHRASE: &[u8] = b"correct horse battery staple";
const TIMEOUT: Duration = Duration::from_secs(30);

pub struct TestServer {
    pub ctx: ServerContext,
    /// URL including the bootstrap token.
    pub url: ArbiterUrl,
}

impl TestServer {
    pub fn target(&self) -> ServerTarget {
        ServerTarget::from(&self.url)
    }

    pub fn url_without_token(&self) -> ArbiterUrl {
        ArbiterUrl {
            bootstrap_token: None,
            ..self.url.clone()
        }
    }
}

/// The server writes its bootstrap token to `$HOME/.arbiter/bootstrap_token`
/// and deletes it on consumption. Point `HOME` at a per-process directory so
/// tests neither race each other (nextest runs one process per test) nor touch
/// the developer's real token file.
fn isolate_home() {
    static ONCE: std::sync::Once = std::sync::Once::new();
    ONCE.call_once(|| {
        let home = std::env::temp_dir().join(format!(
            "arbiter-operator-client-test-{}",
            std::process::id()
        ));
        std::fs::create_dir_all(&home).expect("create test home");
        // SAFETY: runs once, before this test process starts any server code
        // that reads the environment; concurrent callers block on the `Once`.
        unsafe {
            std::env::set_var("HOME", &home);
        }
    });
}

/// Real server stack (DB, actors, TLS) on an ephemeral localhost port.
pub async fn start_server() -> TestServer {
    isolate_home();
    let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();

    let db = db::create_test_pool().await;
    let ctx = ServerContext::new(db).await.expect("server context");
    let token = ctx
        .actors
        .bootstrapper
        .ask(GetToken)
        .await
        .expect("bootstrap token query");

    let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind");
    let addr = listener.local_addr().expect("local addr");
    let tls =
        ServerTlsConfig::new().identity(Identity::from_pem(ctx.tls.cert_pem(), ctx.tls.key_pem()));
    let service = ArbiterServiceServer::new(Server::new(ctx.clone()));
    tokio::spawn(
        tonic::transport::Server::builder()
            .tls_config(tls)
            .expect("tls config")
            .add_service(service)
            .serve_with_incoming(TcpListenerStream::new(listener)),
    );

    let url = ArbiterUrl {
        host: addr.ip().to_string(),
        port: addr.port(),
        ca_cert: ctx.tls.ca_cert().clone().into_owned(),
        bootstrap_token: token,
    };
    TestServer { ctx, url }
}

pub fn passphrase(bytes: &[u8]) -> Passphrase {
    Passphrase::new(bytes.to_vec())
}

pub async fn within<F: Future>(future: F) -> F::Output {
    tokio::time::timeout(TIMEOUT, future)
        .await
        .expect("test step timed out")
}

/// Registers the first operator with the bootstrap token and bootstraps the
/// vault, returning a client in session phase.
pub async fn bootstrapped_operator(server: &TestServer, signer: &InMemorySigner) -> OperatorClient {
    let client = within(OperatorClient::connect_url(&server.url, signer))
        .await
        .expect("bootstrap-token auth");
    let outcome = within(client.bootstrap(passphrase(PASSPHRASE)))
        .await
        .expect("bootstrap request");
    assert_eq!(
        outcome,
        arbiter_operator_client::vault::BootstrapOutcome::Bootstrapped,
        "bootstrap succeeds"
    );
    client
}

/// Registers an additional operator directly in the DB (there is no protocol
/// for adding operators yet), including its integrity envelope.
pub async fn register_operator(server: &TestServer, signer: &InMemorySigner) {
    let pubkey = signer.public_key();
    let mut conn = server.ctx.db.get().await.expect("db conn");
    let id: i32 = insert_into(schema::operator_identity::table)
        .values((schema::operator_identity::public_key.eq(pubkey.to_bytes()),))
        .returning(schema::operator_identity::id)
        .get_result(&mut conn)
        .await
        .expect("insert operator");
    integrity::sign_entity(
        &mut conn,
        &server.ctx.actors.vault,
        &Credentials { id, pubkey },
        id,
    )
    .await
    .expect("sign operator integrity");
}
