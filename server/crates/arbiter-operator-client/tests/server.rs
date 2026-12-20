//! End-to-end tests against the real `arbiter-server` stack over TLS.

mod common;

use arbiter_operator_client::{
    AuthError, BootstrapToken, ClientMetadata, ConnectError, ConnectionPhase, DisconnectReason,
    Error, GrantId, InMemorySigner, OperatorClient, OperatorSigner, SdkClientId, ServerEvent,
    SignerError, SigningRequest, authn,
    evm::{
        EtherTransferSettings, GrantSettings, SharedGrantSettings, SpecificGrantSettings,
        VolumeRateLimit,
    },
    sdk_client::WalletAccess,
    vault::{UnsealOutcome, VaultState},
};
use arbiter_server::actors::vault::Seal;
use common::{
    PASSPHRASE, bootstrapped_operator, passphrase, register_operator, start_server, within,
};

use alloy::{
    consensus::TxEip1559,
    primitives::{Address, U256},
};
use async_trait::async_trait;
use std::{sync::Arc, time::Duration};
use tokio::{sync::broadcast, task::JoinSet};

fn sdk_metadata() -> ClientMetadata {
    ClientMetadata {
        name: "e2e-sdk".to_owned(),
        description: Some("integration test".to_owned()),
        version: Some("0.0.1".to_owned()),
    }
}

async fn next_connection_request(
    events: &mut broadcast::Receiver<ServerEvent>,
) -> arbiter_operator_client::SdkClientConnectionRequest {
    loop {
        match within(events.recv()).await.expect("event stream open") {
            ServerEvent::SdkClientConnectionRequest(request) => return request,
            other => assert!(
                !matches!(other, ServerEvent::Disconnected(_)),
                "disconnected: {other:?}"
            ),
        }
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn first_operator_bootstraps_through_vault_gate_into_session() {
    let server = start_server().await;
    let signer = InMemorySigner::generate();

    let client = within(OperatorClient::connect_url(&server.url, &signer))
        .await
        .expect("bootstrap-token auth of the first operator");
    assert_eq!(
        client.phase(),
        ConnectionPhase::VaultGate,
        "unbootstrapped vault gates the connection"
    );
    assert_eq!(
        within(client.vault_state()).await,
        Ok(VaultState::Unbootstrapped),
        "state query in gate"
    );

    // Non-vault requests are refused locally instead of killing the stream.
    assert_eq!(
        within(client.list_evm_wallets()).await,
        Err(Error::WrongPhase {
            required: ConnectionPhase::Session,
            current: ConnectionPhase::VaultGate,
        }),
        "wallet list refused in gate"
    );
    assert!(client.is_connected(), "local refusal keeps the stream open");

    let outcome = within(client.bootstrap(passphrase(PASSPHRASE)))
        .await
        .expect("bootstrap");
    assert_eq!(
        outcome,
        arbiter_operator_client::vault::BootstrapOutcome::Bootstrapped,
        "bootstrapped"
    );
    assert_eq!(
        client.phase(),
        ConnectionPhase::Session,
        "promoted to session"
    );
    assert_eq!(
        within(client.vault_state()).await,
        Ok(VaultState::Unsealed),
        "unsealed after bootstrap"
    );

    let wallet = within(client.create_evm_wallet())
        .await
        .expect("wallet create");
    let wallets = within(client.list_evm_wallets())
        .await
        .expect("wallet list");
    assert_eq!(
        wallets,
        vec![wallet],
        "listed wallet matches created wallet"
    );

    // unseal/bootstrap are refused locally in a session.
    assert!(
        matches!(
            within(client.unseal(passphrase(PASSPHRASE))).await,
            Err(Error::WrongPhase {
                required: ConnectionPhase::VaultGate,
                ..
            })
        ),
        "unseal refused in session"
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn sealed_vault_unseal_round_trip() {
    let server = start_server().await;
    let signer = InMemorySigner::generate();
    let first = bootstrapped_operator(&server, &signer).await;
    first.close().await;

    server.ctx.actors.vault.ask(Seal).await.expect("seal vault");

    // Registered key, no token; reconnect from stored host/port/CA.
    let client = within(OperatorClient::connect(&server.target(), &signer, None))
        .await
        .expect("registered-key auth");
    assert_eq!(
        client.phase(),
        ConnectionPhase::VaultGate,
        "sealed vault gates the connection"
    );
    assert_eq!(
        within(client.vault_state()).await,
        Ok(VaultState::Sealed),
        "sealed"
    );

    let wrong = within(client.unseal(passphrase(b"wrong passphrase"))).await;
    assert_eq!(wrong, Ok(UnsealOutcome::InvalidKey), "wrong passphrase");
    assert_eq!(
        client.phase(),
        ConnectionPhase::VaultGate,
        "still gated after failure"
    );

    let right = within(client.unseal(passphrase(PASSPHRASE))).await;
    assert_eq!(right, Ok(UnsealOutcome::Unsealed), "correct passphrase");
    assert_eq!(
        client.phase(),
        ConnectionPhase::Session,
        "promoted to session"
    );

    let wallet = within(client.create_evm_wallet())
        .await
        .expect("wallet create after unseal");
    assert!(
        within(client.list_evm_wallets())
            .await
            .expect("list")
            .contains(&wallet),
        "wallet listed"
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn repeated_wrong_unseals_lock_out_and_keep_the_stream() {
    let server = start_server().await;
    let signer = InMemorySigner::generate();
    let first = bootstrapped_operator(&server, &signer).await;
    first.close().await;
    server.ctx.actors.vault.ask(Seal).await.expect("seal vault");

    let client = within(OperatorClient::connect(&server.target(), &signer, None))
        .await
        .expect("registered-key auth");

    // The vault allows five failed attempts.
    for attempt in 1..=5 {
        assert_eq!(
            within(client.unseal(passphrase(b"wrong passphrase"))).await,
            Ok(UnsealOutcome::InvalidKey),
            "attempt {attempt}"
        );
    }

    // From then on even the right passphrase is refused, as a result.
    assert_eq!(
        within(client.unseal(passphrase(PASSPHRASE))).await,
        Ok(UnsealOutcome::LockedOut),
        "locked out"
    );
    assert!(client.is_connected(), "lockout keeps the stream open");
    assert_eq!(
        client.phase(),
        ConnectionPhase::VaultGate,
        "still gated after lockout"
    );
    assert_eq!(
        within(client.vault_state()).await,
        Ok(VaultState::Sealed),
        "vault stays sealed"
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn auth_errors_are_typed() {
    let server = start_server().await;

    // Unregistered key, no token: the server closes the stream without an AuthResult.
    let stranger = InMemorySigner::generate();
    let err = within(OperatorClient::connect(&server.target(), &stranger, None))
        .await
        .expect_err("unregistered key rejected");
    assert!(
        matches!(
            err,
            ConnectError::Auth(AuthError::Disconnected(DisconnectReason::StreamEnded))
        ),
        "unregistered key: {err:?}"
    );

    // Wrong bootstrap token.
    let err = within(OperatorClient::connect(
        &server.target(),
        &stranger,
        Some(BootstrapToken::new("definitely-not-the-token")),
    ))
    .await
    .expect_err("wrong token rejected");
    assert!(
        matches!(err, ConnectError::Auth(AuthError::TokenInvalid)),
        "token invalid: {err:?}"
    );

    // Signature that does not verify.
    let mismatched = MismatchedSigner {
        claimed: InMemorySigner::generate(),
        actual: InMemorySigner::generate(),
    };
    let err = within(OperatorClient::connect_url(&server.url, &mismatched))
        .await
        .expect_err("bad signature rejected");
    assert!(
        matches!(err, ConnectError::Auth(AuthError::InvalidSignature)),
        "invalid signature: {err:?}"
    );

    // The host refuses to sign (e.g. biometric prompt cancelled).
    let err = within(OperatorClient::connect_url(
        &server.url,
        &DenyingSigner(InMemorySigner::generate()),
    ))
    .await
    .expect_err("signer denial surfaces");
    assert!(
        matches!(
            err,
            ConnectError::Auth(AuthError::Signer(SignerError::Denied))
        ),
        "signer: {err:?}"
    );

    // None of the failures consumed the token: the real operator can still bootstrap.
    let _client = bootstrapped_operator(&server, &InMemorySigner::generate()).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn sdk_client_connection_request_approve_and_wallet_access() {
    let server = start_server().await;
    let operator = bootstrapped_operator(&server, &InMemorySigner::generate()).await;
    let mut events = operator.subscribe_events();
    let wallet = within(operator.create_evm_wallet()).await.expect("wallet");

    let sdk_key = authn::SigningKey::generate();
    let sdk_pubkey = sdk_key.public_key();
    let url = server.url_without_token();
    let sdk = tokio::spawn(arbiter_client::ArbiterClient::connect_with_key(
        url,
        sdk_metadata(),
        sdk_key,
    ));

    let request = next_connection_request(&mut events).await;
    assert_eq!(request.pubkey, sdk_pubkey, "request carries the SDK key");
    assert_eq!(request.info, sdk_metadata(), "request carries metadata");
    within(operator.respond_to_connection_request(&request.pubkey, true))
        .await
        .expect("approve");

    within(sdk)
        .await
        .expect("join")
        .expect("SDK client authenticated after approval");

    let clients = within(operator.list_sdk_clients())
        .await
        .expect("list clients");
    let entry = clients
        .iter()
        .find(|c| c.pubkey == sdk_pubkey)
        .expect("approved client is registered");
    assert_eq!(entry.info.name, "e2e-sdk", "metadata stored");

    let access = WalletAccess {
        wallet_id: wallet.id,
        client_id: entry.id,
    };
    within(operator.grant_wallet_access(&[access]))
        .await
        .expect("grant access");
    let accesses = within(operator.list_wallet_access())
        .await
        .expect("list access");
    let access_entry = accesses
        .iter()
        .find(|a| a.access == access)
        .copied()
        .expect("granted access listed");

    // Revoke while nothing depends on the access: the server refuses to
    // revoke an access that a grant still uses, and it cannot delete grants.
    within(operator.revoke_wallet_access(&[access_entry.id]))
        .await
        .expect("revoke access");
    assert!(
        !within(operator.list_wallet_access())
            .await
            .expect("list access")
            .iter()
            .any(|a| a.id == access_entry.id),
        "revoked access gone"
    );

    within(operator.grant_wallet_access(&[access]))
        .await
        .expect("grant access again");
    let access_entry = within(operator.list_wallet_access())
        .await
        .expect("list access")
        .iter()
        .find(|a| a.access == access)
        .copied()
        .expect("re-granted access listed");

    let settings = GrantSettings {
        shared: SharedGrantSettings {
            wallet_access_id: access_entry.id,
            chain_id: 1,
            valid_from: None,
            valid_until: None,
            max_gas_fee_per_gas: Some(U256::from(100_000_000_000_u64)),
            max_priority_fee_per_gas: None,
            rate_limit: None,
        },
        specific: SpecificGrantSettings::EtherTransfer(EtherTransferSettings {
            targets: vec![Address::repeat_byte(0x42)],
            limit: VolumeRateLimit {
                max_volume: U256::from(10_u64).pow(U256::from(18_u64)),
                window: Duration::from_hours(24),
            },
        }),
    };
    let grant_id = within(operator.create_evm_grant(&settings))
        .await
        .expect("create grant");
    let grants = within(operator.list_evm_grants(Some(access_entry.id)))
        .await
        .expect("list grants");
    let grant = grants
        .iter()
        .find(|g| g.id == grant_id)
        .expect("grant listed");
    assert_eq!(
        grant.settings, settings,
        "grant round-trips through the server"
    );

}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn sdk_client_connection_cancel_when_another_operator_denies() {
    let server = start_server().await;
    let first = bootstrapped_operator(&server, &InMemorySigner::generate()).await;
    let second_signer = InMemorySigner::generate();
    register_operator(&server, &second_signer).await;
    let second = within(OperatorClient::connect(
        &server.target(),
        &second_signer,
        None,
    ))
    .await
    .expect("second operator auth");
    assert_eq!(
        second.phase(),
        ConnectionPhase::Session,
        "unsealed vault skips the gate"
    );

    let mut first_events = first.subscribe_events();
    let mut second_events = second.subscribe_events();

    let sdk_key = authn::SigningKey::generate();
    let sdk_pubkey = sdk_key.public_key();
    let sdk = tokio::spawn(arbiter_client::ArbiterClient::connect_with_key(
        server.url_without_token(),
        sdk_metadata(),
        sdk_key,
    ));

    let first_request = next_connection_request(&mut first_events).await;
    let second_request = next_connection_request(&mut second_events).await;
    assert_eq!(first_request.pubkey, sdk_pubkey, "first operator asked");
    assert_eq!(second_request.pubkey, sdk_pubkey, "second operator asked");

    within(second.respond_to_connection_request(&second_request.pubkey, false))
        .await
        .expect("deny");

    let cancelled = loop {
        match within(first_events.recv()).await.expect("event") {
            ServerEvent::SdkClientConnectionCancel { pubkey } => break pubkey,
            other => assert!(!matches!(other, ServerEvent::Disconnected(_)), "{other:?}"),
        }
    };
    assert_eq!(
        cancelled, sdk_pubkey,
        "first operator sees the cancellation"
    );

    assert!(
        within(sdk).await.expect("join").is_err(),
        "SDK client denied"
    );
    assert!(
        !within(first.list_sdk_clients())
            .await
            .expect("list")
            .iter()
            .any(|c| c.pubkey == sdk_pubkey),
        "denied client not registered"
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn concurrent_requests_are_correlated() {
    let server = start_server().await;
    let client = Arc::new(bootstrapped_operator(&server, &InMemorySigner::generate()).await);
    let wallet = within(client.create_evm_wallet()).await.expect("wallet");

    let mut tasks = JoinSet::new();
    for i in 0..48_u32 {
        let client = Arc::clone(&client);
        tasks.spawn(async move {
            match i % 3 {
                0 => {
                    let wallets = client.list_evm_wallets().await.expect("wallets");
                    assert_eq!(wallets, vec![wallet], "wallet list answer");
                }
                1 => assert_eq!(
                    client.vault_state().await,
                    Ok(VaultState::Unsealed),
                    "vault answer"
                ),
                _ => assert!(
                    client
                        .list_wallet_access()
                        .await
                        .expect("accesses")
                        .is_empty(),
                    "access answer"
                ),
            }
        });
    }
    while let Some(result) = within(tasks.join_next()).await {
        result.expect("task succeeded");
    }
    assert!(client.is_connected(), "stream healthy after concurrency");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn server_status_terminates_the_stream_and_is_observable() {
    let server = start_server().await;
    let client = bootstrapped_operator(&server, &InMemorySigner::generate()).await;
    let mut events = client.subscribe_events();

    // No SDK client is connected: the server answers with a
    // `PERMISSION_DENIED` status instead of a per-request error.
    let err = within(client.sign_transaction(
        SdkClientId::from_raw(9_999),
        Address::ZERO,
        &TxEip1559::default(),
    ))
    .await
    .expect_err("server refuses to sign for an unknown client");
    let Error::Disconnected(DisconnectReason::Status { code, .. }) = &err else {
        panic!("expected disconnect, got {err:?}");
    };
    assert_eq!(*code, tonic::Code::PermissionDenied, "status code surfaced");
    assert!(!client.is_connected(), "stream closed");
    assert!(
        matches!(
            within(client.disconnected()).await,
            DisconnectReason::Status { .. }
        ),
        "observable"
    );
    assert!(
        matches!(
            within(client.vault_state()).await,
            Err(Error::Disconnected(_))
        ),
        "later requests fail fast"
    );
    loop {
        if let ServerEvent::Disconnected(_) = within(events.recv()).await.expect("event") {
            break;
        }
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn unimplemented_requests_are_refused_locally_and_keep_the_stream() {
    let server = start_server().await;
    assert!(
        server.target().check_ca_certificate().is_ok(),
        "the server's real CA is a valid trust anchor"
    );
    let client = bootstrapped_operator(&server, &InMemorySigner::generate()).await;

    let err = within(client.revoke_sdk_client(SdkClientId::from_raw(1)))
        .await
        .expect_err("revoke refused");
    assert_eq!(
        err,
        Error::NotSupportedByServer {
            request: "sdk_client.revoke"
        },
        "revoke is not sent"
    );
    let err = within(client.delete_evm_grant(GrantId::from_raw(1)))
        .await
        .expect_err("grant delete refused");
    assert_eq!(
        err,
        Error::NotSupportedByServer {
            request: "evm.grant_delete"
        },
        "grant delete is not sent"
    );

    assert!(client.is_connected(), "stream still open");
    assert_eq!(
        within(client.vault_state()).await.expect("still usable"),
        VaultState::Unsealed,
        "session still works"
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn server_certificate_not_from_pinned_ca_is_rejected() {
    let server_a = start_server().await;
    let server_b = start_server().await;

    // Server B's address, server A's CA.
    let target = arbiter_operator_client::ServerTarget::new(
        server_b.url.host.clone(),
        server_b.url.port,
        server_a.url.ca_cert.to_vec(),
    );
    let err = within(OperatorClient::connect(
        &target,
        &InMemorySigner::generate(),
        None,
    ))
    .await
    .expect_err("foreign certificate must be rejected");
    assert!(
        matches!(err, ConnectError::Transport(_)),
        "TLS failure: {err:?}"
    );

    // Sanity: the right CA works.
    let ok = within(OperatorClient::connect_url(
        &server_b.url,
        &InMemorySigner::generate(),
    ))
    .await;
    assert!(ok.is_ok(), "pinned CA accepted");
}

/// Claims one key but signs with another.
struct MismatchedSigner {
    claimed: InMemorySigner,
    actual: InMemorySigner,
}

#[async_trait]
impl OperatorSigner for MismatchedSigner {
    fn public_key(&self) -> authn::PublicKey {
        self.claimed.public_key()
    }

    async fn sign(&self, request: SigningRequest<'_>) -> Result<authn::Signature, SignerError> {
        self.actual.sign(request).await
    }
}

/// Always refuses to sign.
struct DenyingSigner(InMemorySigner);

#[async_trait]
impl OperatorSigner for DenyingSigner {
    fn public_key(&self) -> authn::PublicKey {
        self.0.public_key()
    }

    async fn sign(&self, _request: SigningRequest<'_>) -> Result<authn::Signature, SignerError> {
        Err(SignerError::Denied)
    }
}
