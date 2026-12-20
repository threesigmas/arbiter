//! The connected, authenticated operator client.

use crate::{
    auth::authenticate,
    connect::{BootstrapToken, ConnectError, ServerTarget, open_stream},
    error::{DisconnectReason, Error, ProtocolError},
    events::ServerEvent,
    signer::OperatorSigner,
    transport::Transport,
};
use arbiter_proto::{
    proto::operator::{
        operator_request::Payload as RequestPayload, operator_response::Payload as ResponsePayload,
    },
    url::ArbiterUrl,
};

use std::sync::Mutex;
use tokio::sync::{broadcast, watch};
use tracing::{debug, info};

/// Server-side phase of an authenticated operator connection.
///
/// After authentication the server (`peers/operator/mod.rs::start`) runs a
/// **vault gate** while the vault is not unsealed: only `vault` requests are
/// accepted, anything else terminates the stream with `PERMISSION_DENIED`.
/// Once the vault becomes unsealed — through this connection's `unseal` /
/// `bootstrap`, or through *another* operator — the server silently promotes
/// the connection to a full **session**. In a session, `unseal` and
/// `bootstrap` are rejected (again terminating the stream).
///
/// The server never announces the promotion, so the client tracks it:
/// * right after authentication it queries the vault state (allowed in both
///   phases) — `Unsealed` means session, anything else means vault gate;
/// * a successful unseal/bootstrap switches to [`ConnectionPhase::Session`];
/// * any [`crate::OperatorClient::vault_state`] call that returns
///   [`crate::vault::VaultState::Unsealed`] switches to [`ConnectionPhase::Session`]
///   (use this to notice a promotion caused by another operator).
///
/// Requests that the server would reject in the current phase fail locally
/// with [`Error::WrongPhase`] instead of killing the connection.
///
/// Promotion has no explicit wire message. The vault gate signals it through
/// an internal channel that its loop polls alongside the next inbound request;
/// after a bootstrap the signal only fires once the gate has written the
/// operator's integrity envelope (a DB round-trip). A request that reaches the
/// gate loop before that is handled by the gate: non-vault requests are
/// rejected with `PERMISSION_DENIED`. The client therefore stays in
/// [`ConnectionPhase::VaultGate`] until one extra vault-state round-trip after
/// a successful unseal/bootstrap: the gate actor answers that query only after
/// processing the queued promotion event, so by the time the client sends its
/// next request the server has promoted. Requests issued concurrently with
/// `unseal`/`bootstrap` are refused locally ([`Error::WrongPhase`]) meanwhile.
///
/// This relies on the server's gate (a) answering requests it already
/// accepted after promotion and (b) preferring the promotion signal
/// (`biased` select) — both part of the accompanying server change. Against a
/// server where the gate stops itself on promotion, the barrier query can hit
/// a stopped gate and the server ends the stream.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ConnectionPhase {
    /// Vault sealed or unbootstrapped; only vault operations are allowed.
    VaultGate,
    /// Full session; everything except unseal/bootstrap is allowed.
    Session,
}

/// An authenticated connection to an Arbiter server, speaking the operator
/// protocol. All methods take `&self` and may be called concurrently; requests
/// are multiplexed over one gRPC stream.
///
/// Dropping the client closes the stream.
pub struct OperatorClient {
    transport: Transport,
    phase: watch::Sender<ConnectionPhase>,
    initial_events: Mutex<Option<broadcast::Receiver<ServerEvent>>>,
}

impl std::fmt::Debug for OperatorClient {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("OperatorClient")
            .field("phase", &*self.phase.borrow())
            .field("disconnect_reason", &self.transport.disconnect_reason())
            .finish()
    }
}

impl OperatorClient {
    /// Connects using an `arbiter://` URL. Uses the URL's bootstrap token if it
    /// carries one.
    pub async fn connect_url(
        url: &ArbiterUrl,
        signer: &dyn OperatorSigner,
    ) -> Result<Self, ConnectError> {
        let token = url.bootstrap_token.clone().map(BootstrapToken::new);
        Self::connect(&ServerTarget::from(url), signer, token).await
    }

    /// Connects to `target` (TLS pinned to its CA certificate only),
    /// authenticates with `signer`, and determines the [`ConnectionPhase`].
    ///
    /// `bootstrap_token` must be given exactly when registering the first
    /// operator.
    pub async fn connect(
        target: &ServerTarget,
        signer: &dyn OperatorSigner,
        bootstrap_token: Option<BootstrapToken>,
    ) -> Result<Self, ConnectError> {
        Self::connect_with_hook(target, signer, bootstrap_token, || {}).await
    }

    /// [`Self::connect`], calling `on_authenticated` as soon as the server
    /// answered `AuthResult::Success` — before the vault-state query that
    /// completes the connect.
    ///
    /// The server consumes a bootstrap token at that point, so a host that
    /// stores the token must discard it once `on_authenticated` ran, even if
    /// the connect then fails or is cancelled (timeout): resending a consumed
    /// token fails with [`crate::AuthError::TokenInvalid`].
    pub async fn connect_with_hook(
        target: &ServerTarget,
        signer: &dyn OperatorSigner,
        bootstrap_token: Option<BootstrapToken>,
        on_authenticated: impl FnOnce() + Send,
    ) -> Result<Self, ConnectError> {
        let (transport, events) = open_stream(target).await?;

        if let Err(error) = authenticate(&transport, signer, bootstrap_token.as_ref()).await {
            transport.close().await;
            return Err(error.into());
        }
        drop(bootstrap_token);
        on_authenticated();

        let client = Self {
            transport,
            phase: watch::Sender::new(ConnectionPhase::VaultGate),
            initial_events: Mutex::new(Some(events)),
        };

        let state = client
            .vault_state()
            .await
            .map_err(crate::auth::AuthError::from)?;
        info!(?state, phase = ?client.phase(), "operator connection established");
        Ok(client)
    }

    /// The current connection phase.
    pub fn phase(&self) -> ConnectionPhase {
        *self.phase.borrow()
    }

    /// Watch channel that changes when the phase changes.
    pub fn watch_phase(&self) -> watch::Receiver<ConnectionPhase> {
        self.phase.subscribe()
    }

    pub(crate) fn set_phase(&self, phase: ConnectionPhase) {
        self.phase.send_if_modified(|current| {
            if *current == phase {
                false
            } else {
                debug!(from = ?*current, to = ?phase, "connection phase changed");
                *current = phase;
                true
            }
        });
    }

    pub(crate) fn require_phase(&self, required: ConnectionPhase) -> Result<(), Error> {
        let current = self.phase();
        if current == required {
            Ok(())
        } else {
            Err(Error::WrongPhase { required, current })
        }
    }

    /// Subscribes to out-of-band [`ServerEvent`]s.
    ///
    /// The **first** call returns a receiver that has buffered every event
    /// since the stream was opened (up to the channel capacity), so nothing
    /// pushed between `connect` and subscription is lost. Later calls only see
    /// subsequent events. A slow receiver gets
    /// [`broadcast::error::RecvError::Lagged`].
    pub fn subscribe_events(&self) -> broadcast::Receiver<ServerEvent> {
        let initial = self
            .initial_events
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .take();
        initial.unwrap_or_else(|| self.transport.subscribe())
    }

    /// Whether the stream is still open.
    #[must_use]
    pub fn is_connected(&self) -> bool {
        self.transport.disconnect_reason().is_none()
    }

    /// Why the stream ended, if it has.
    pub fn disconnect_reason(&self) -> Option<DisconnectReason> {
        self.transport.disconnect_reason()
    }

    /// Resolves when the stream ends.
    pub async fn disconnected(&self) -> DisconnectReason {
        self.transport.wait_disconnected().await
    }

    /// Closes the stream. Pending requests fail with
    /// [`DisconnectReason::ClosedByClient`].
    pub async fn close(&self) {
        self.transport.close().await;
        let _ = self.transport.wait_disconnected().await;
    }

    pub(crate) async fn request(&self, payload: RequestPayload) -> Result<ResponsePayload, Error> {
        self.transport.request(payload).await
    }

    pub(crate) async fn send_only(&self, payload: RequestPayload) -> Result<(), Error> {
        self.transport.send_only(payload).await
    }

    /// Several server handlers (`sdk_client.ConnectionResponse`,
    /// `GrantWalletAccess`, `RevokeWalletAccess`) never answer on success and
    /// terminate the stream on failure. The server processes one request at a
    /// time per connection, so a subsequent answered request proves the
    /// earlier one succeeded. A vault state query is used as that barrier.
    pub(crate) async fn send_with_barrier(&self, payload: RequestPayload) -> Result<(), Error> {
        self.send_only(payload).await?;
        self.vault_state().await.map(drop)
    }
}

pub(crate) fn unexpected(expected: &'static str) -> Error {
    ProtocolError::UnexpectedResponse { expected }.into()
}
