//! The command layer's core and the connection supervisor, independent of
//! Tauri.
//!
//! [`AppService`] owns the key store, the connection supervisor and the
//! pending callouts. Tauri commands are one-line wrappers around its methods,
//! so the whole layer can be driven in tests without a webview.
//!
//! # Supervisor
//!
//! One background task per connection cycle (a *generation*):
//!
//! 1. `Connecting { attempt }` → load server, token and seed (biometric prompt
//!    on mobile) → TCP/TLS → `Authenticating` (emitted when the signer is
//!    asked to sign) → `Connected { phase }`. The seed is dropped as soon as
//!    the attempt finishes.
//! 2. While connected it listens for out-of-band callouts, follows the client's
//!    phase (vault gate → session) and polls the vault state every 5 s in the
//!    gate and every 30 s in a session (the server pushes no vault-state changes).
//! 3. When the stream ends, every pending callout is dropped
//!    (`CalloutRemoved { reason: ConnectionLost }`) and, if the retry policy
//!    allows, it reconnects with backoff 1, 2, 4, 8, 16, 30, 30… s.
//!
//! `connectionDisconnect`, `connectionRetry`, `serverSave` and `serverForget`
//! start a new generation; anything a stale task tries to publish afterwards
//! is ignored.

use crate::{
    callouts::PendingCallouts,
    dto::{
        BootstrapOutcome, Callout, CalloutId, CalloutRemovalReason, ConnectionError,
        ConnectionStage, ConnectionState, EvmGrant, EvmGrantId, EvmWallet, IdentityStatus,
        KeyStoreKind, NewEvmGrant, Passphrase, PublicKeyInfo, RetryPlan, SdkClient, SdkClientId,
        ServerEndpoint, ServerInfo, SessionPhase, SetupStep, UnsealOutcome, UtcTimestamp,
        VaultState, WalletAccess, WalletAccessEntry, WalletAccessId,
    },
    error::{AppError, ErrorContext, IdentityError},
    events::{AppEvent, EventSink},
    identity::{self, ParsedUrl},
    keystore::{KeyStore, StoreEntry},
};

use arbiter_operator_client::{
    self as client, ConnectionPhase, DisconnectReason, InMemorySigner, OperatorClient,
    OperatorSigner, ServerEvent, SignerError, SigningRequest, authn,
};
use chrono::Utc;
use std::{
    sync::{
        Arc, Mutex, MutexGuard, PoisonError,
        atomic::{AtomicBool, Ordering},
    },
    time::Duration,
};
use tokio::{sync::broadcast, task::JoinHandle, time::Instant};
use tracing::{debug, info, warn};

/// Timeouts, poll intervals and backoff. Tests shorten them.
#[derive(Debug, Clone)]
pub struct ServiceConfig {
    /// Ordinary requests.
    pub request_timeout: Duration,
    /// Unseal / bootstrap (Argon2 on the server).
    pub vault_timeout: Duration,
    /// Whole connect (TLS + auth + first vault query).
    pub connect_timeout: Duration,
    /// Vault-state poll period in the vault gate.
    pub gate_poll: Duration,
    /// Vault-state poll period in a session.
    pub session_poll: Duration,
    /// Reconnect delays; the last one repeats.
    pub backoff: Vec<Duration>,
}

impl Default for ServiceConfig {
    fn default() -> Self {
        Self {
            request_timeout: Duration::from_secs(30),
            vault_timeout: Duration::from_mins(2),
            connect_timeout: Duration::from_secs(30),
            gate_poll: Duration::from_secs(5),
            session_poll: Duration::from_secs(30),
            backoff: [1, 2, 4, 8, 16, 30]
                .into_iter()
                .map(Duration::from_secs)
                .collect(),
        }
    }
}

impl ServiceConfig {
    fn backoff(&self, failures: u32) -> Duration {
        let index = usize::try_from(failures.saturating_sub(1)).unwrap_or(usize::MAX);
        self.backoff
            .get(index)
            .or_else(|| self.backoff.last())
            .copied()
            .unwrap_or(Duration::from_secs(30))
    }
}

struct Shared {
    state: ConnectionState,
    vault: Option<VaultState>,
    client: Option<Arc<OperatorClient>>,
    server: Option<ServerEndpoint>,
    since: Option<UtcTimestamp>,
    generation: u64,
    task: Option<JoinHandle<()>>,
    callouts: PendingCallouts,
}

impl Shared {
    fn task_active(&self) -> bool {
        self.task.as_ref().is_some_and(|t| !t.is_finished())
    }
}

struct Inner {
    store: Arc<dyn KeyStore>,
    events: Arc<dyn EventSink>,
    config: ServiceConfig,
    shared: Mutex<Shared>,
}

/// See the module docs. Cheap to clone.
#[derive(Clone)]
pub struct AppService {
    inner: Arc<Inner>,
}

impl std::fmt::Debug for AppService {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("AppService")
            .field("keystore", &self.inner.store.kind())
            .finish_non_exhaustive()
    }
}

/// How a session ended.
enum SessionEnd {
    /// Local disconnect or a newer generation took over.
    Superseded,
    /// The stream ended on its own.
    Lost(ConnectionError),
}

/// How a connect attempt failed.
enum AttemptFailure {
    /// Configuration disappeared (server forgotten, identity missing).
    NotConfigured(SetupStep),
    /// A newer generation took over.
    Superseded,
    /// The attempt failed.
    Failed(ConnectionError),
}

fn now() -> UtcTimestamp {
    Utc::now().into()
}

impl AppService {
    /// A service over `store`, emitting to `events`.
    pub fn new(
        store: Arc<dyn KeyStore>,
        events: Arc<dyn EventSink>,
        config: ServiceConfig,
    ) -> Self {
        Self {
            inner: Arc::new(Inner {
                store,
                events,
                config,
                shared: Mutex::new(Shared {
                    state: ConnectionState::Disconnected,
                    vault: None,
                    client: None,
                    server: None,
                    since: None,
                    generation: 0,
                    task: None,
                    callouts: PendingCallouts::default(),
                }),
            }),
        }
    }

    /// Active key store backend.
    pub fn keystore_kind(&self) -> KeyStoreKind {
        self.inner.store.kind()
    }

    fn shared(&self) -> MutexGuard<'_, Shared> {
        self.inner
            .shared
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }

    fn emit(&self, event: AppEvent) {
        self.inner.events.emit(event);
    }

    /// Runs `f` against the key store on a blocking thread.
    async fn blocking<T, F>(&self, f: F) -> Result<T, AppError>
    where
        T: Send + 'static,
        F: FnOnce(&dyn KeyStore) -> Result<T, AppError> + Send + 'static,
    {
        let store = Arc::clone(&self.inner.store);
        tokio::task::spawn_blocking(move || f(store.as_ref()))
            .await
            .map_err(|e| AppError::Internal {
                message: format!("key store task failed: {e}"),
            })?
    }

    // -----------------------------------------------------------------------
    // State publication

    /// Publishes `state` if `generation` is current. Returns whether it is.
    fn publish(&self, generation: u64, state: ConnectionState) -> bool {
        let mut shared = self.shared();
        if shared.generation != generation {
            return false;
        }
        Self::publish_locked(&mut shared, &*self.inner.events, state);
        drop(shared);
        true
    }

    fn publish_locked(shared: &mut Shared, events: &dyn EventSink, state: ConnectionState) {
        if shared.state != state {
            info!(state = state_name(&state), "connection state");
            shared.state = state.clone();
            events.emit(AppEvent::ConnectionState(state));
        }
    }

    /// Rebuilds `Connected` from the client's phase and the known vault state.
    fn publish_connected_locked(shared: &mut Shared, events: &dyn EventSink) {
        let (Some(client), Some(server), Some(since)) =
            (&shared.client, shared.server.clone(), shared.since.clone())
        else {
            return;
        };
        let phase = match client.phase() {
            ConnectionPhase::Session => SessionPhase::Ready,
            ConnectionPhase::VaultGate => SessionPhase::VaultGate {
                vault: shared.vault.unwrap_or(VaultState::Sealed),
            },
        };
        Self::publish_locked(
            shared,
            events,
            ConnectionState::Connected {
                server,
                phase,
                since,
            },
        );
    }

    /// Records a vault state seen on `generation`'s connection.
    fn update_vault(&self, generation: u64, vault: VaultState) {
        let mut shared = self.shared();
        if shared.generation != generation {
            return;
        }
        if shared.vault != Some(vault) {
            debug!(?vault, "vault state");
            shared.vault = Some(vault);
            self.emit(AppEvent::VaultState(vault));
        }
        Self::publish_connected_locked(&mut shared, &*self.inner.events);
        drop(shared);
    }

    /// After the client's phase changed (own unseal, or promotion noticed by
    /// polling): a session implies an unsealed vault.
    fn refresh_phase(&self, generation: u64) {
        let session = {
            let shared = self.shared();
            shared
                .client
                .as_ref()
                .is_some_and(|c| c.phase() == ConnectionPhase::Session)
        };
        if session {
            self.update_vault(generation, VaultState::Unsealed);
        } else {
            let mut shared = self.shared();
            if shared.generation == generation {
                Self::publish_connected_locked(&mut shared, &*self.inner.events);
            }
        }
    }

    async fn idle_state(&self) -> Result<ConnectionState, AppError> {
        self.blocking(|store| {
            if identity::public_key(store)?.is_none() {
                return Ok(ConnectionState::NotConfigured {
                    missing: SetupStep::Identity,
                });
            }
            if store.get(StoreEntry::Server)?.is_none() {
                return Ok(ConnectionState::NotConfigured {
                    missing: SetupStep::Server,
                });
            }
            Ok(ConnectionState::Disconnected)
        })
        .await
    }

    /// Recomputes `NotConfigured`/`Disconnected` when nothing is running.
    async fn refresh_idle(&self) -> Result<ConnectionState, AppError> {
        let idle = self.idle_state().await?;
        let mut shared = self.shared();
        if shared.task_active() || shared.client.is_some() {
            return Ok(shared.state.clone());
        }
        let replace = matches!(
            shared.state,
            ConnectionState::Disconnected | ConnectionState::NotConfigured { .. }
        ) || matches!(idle, ConnectionState::NotConfigured { .. });
        if replace {
            Self::publish_locked(&mut shared, &*self.inner.events, idle);
        }
        Ok(shared.state.clone())
    }

    // -----------------------------------------------------------------------
    // Local commands

    /// `identity_status`.
    pub async fn identity_status(&self) -> Result<IdentityStatus, AppError> {
        self.blocking(identity::status).await
    }

    /// `identity_create`.
    pub async fn identity_create(&self) -> Result<PublicKeyInfo, AppError> {
        let info = self.blocking(identity::create).await?;
        self.refresh_idle().await?;
        Ok(info)
    }

    /// `server_parse_url`: no side effects.
    pub fn server_parse_url(url: String) -> Result<ServerInfo, AppError> {
        ParsedUrl::parse(url).map(|parsed| parsed.info())
    }

    /// `server_save`: disconnects, stores the server (and token), and leaves
    /// the state `Disconnected`; the UI then calls `connection_connect`.
    pub async fn server_save(&self, url: String) -> Result<ServerInfo, AppError> {
        let parsed = ParsedUrl::parse(url)?;
        let info = parsed.info();
        self.connection_disconnect().await;
        self.blocking(move |store| identity::save_server(store, &parsed))
            .await?;
        info!(host = %info.endpoint.host, port = info.endpoint.port, "server saved");
        self.refresh_idle().await?;
        Ok(info)
    }

    /// `server_info`.
    pub async fn server_info(&self) -> Result<Option<ServerInfo>, AppError> {
        self.blocking(identity::server_info).await
    }

    /// `server_forget`: disconnects and deletes the server and token.
    pub async fn server_forget(&self) -> Result<(), AppError> {
        self.connection_disconnect().await;
        self.blocking(identity::forget_server).await?;
        self.refresh_idle().await?;
        Ok(())
    }

    /// `connection_state`.
    pub async fn connection_state(&self) -> Result<ConnectionState, AppError> {
        self.refresh_idle().await
    }

    /// `connection_connect`: idempotent; returns at once, progress arrives as
    /// `ConnectionStateChanged` events.
    pub async fn connection_connect(&self) -> Result<ConnectionState, AppError> {
        {
            let shared = self.shared();
            if shared.task_active() {
                return Ok(shared.state.clone());
            }
        }
        self.start().await
    }

    /// `connection_retry`: cancels any backoff or attempt and starts over.
    pub async fn connection_retry(&self) -> Result<ConnectionState, AppError> {
        self.start().await
    }

    /// `connection_disconnect`.
    pub async fn connection_disconnect(&self) {
        let (task, client) = {
            let mut shared = self.shared();
            shared.generation = shared.generation.wrapping_add(1);
            let task = shared.task.take();
            let client = shared.client.take();
            self.drop_callouts_locked(&mut shared);
            shared.since = None;
            Self::publish_locked(
                &mut shared,
                &*self.inner.events,
                ConnectionState::Disconnected,
            );
            drop(shared);
            (task, client)
        };
        if let Some(task) = task {
            task.abort();
        }
        if let Some(client) = client {
            let _ = tokio::time::timeout(Duration::from_secs(5), client.close()).await;
        }
    }

    /// `callouts_list`: pending callouts, oldest first.
    pub fn callouts_list(&self) -> Vec<Callout> {
        self.shared().callouts.list()
    }

    fn drop_callouts_locked(&self, shared: &mut Shared) {
        for id in shared.callouts.clear() {
            self.emit(AppEvent::CalloutRemoved(
                id,
                CalloutRemovalReason::ConnectionLost,
            ));
        }
    }

    // -----------------------------------------------------------------------
    // Supervisor

    async fn start(&self) -> Result<ConnectionState, AppError> {
        let idle = self.idle_state().await?;
        if let ConnectionState::NotConfigured { .. } = idle {
            self.connection_disconnect().await;
            let mut shared = self.shared();
            Self::publish_locked(&mut shared, &*self.inner.events, idle.clone());
            return Ok(idle);
        }
        let (generation, old_task, old_client) = {
            let mut shared = self.shared();
            shared.generation = shared.generation.wrapping_add(1);
            let old_task = shared.task.take();
            let old_client = shared.client.take();
            self.drop_callouts_locked(&mut shared);
            (shared.generation, old_task, old_client)
        };
        if let Some(task) = old_task {
            task.abort();
        }
        drop(old_client);

        let service = self.clone();
        let handle = tokio::spawn(async move { service.run_connection(generation).await });
        let mut shared = self.shared();
        if shared.generation == generation {
            shared.task = Some(handle);
        } else {
            handle.abort();
        }
        Ok(shared.state.clone())
    }

    async fn run_connection(self, generation: u64) {
        let mut failures: u32 = 0;
        loop {
            let error = match self.attempt(generation, failures.saturating_add(1)).await {
                Ok(client) => {
                    failures = 0;
                    match self.run_session(generation, client).await {
                        SessionEnd::Superseded => return,
                        SessionEnd::Lost(error) => error,
                    }
                }
                Err(AttemptFailure::Superseded) => return,
                Err(AttemptFailure::NotConfigured(missing)) => {
                    self.publish(generation, ConnectionState::NotConfigured { missing });
                    return;
                }
                Err(AttemptFailure::Failed(error)) => error,
            };
            failures = failures.saturating_add(1);
            let server = self.shared().server.clone();
            if !error.is_retryable() {
                warn!(?error, "connection failed; waiting for the user");
                self.publish(
                    generation,
                    ConnectionState::Error {
                        server,
                        error,
                        retry: None,
                    },
                );
                return;
            }
            let delay = self.inner.config.backoff(failures);
            let at = Utc::now()
                + chrono::Duration::from_std(delay).unwrap_or_else(|_| chrono::Duration::zero());
            info!(
                ?error,
                delay_secs = delay.as_secs(),
                "connection failed; retrying"
            );
            let still_current = self.publish(
                generation,
                ConnectionState::Error {
                    server,
                    error,
                    retry: Some(RetryPlan {
                        attempt: failures.saturating_add(1),
                        at: at.into(),
                    }),
                },
            );
            if !still_current {
                return;
            }
            tokio::time::sleep(delay).await;
        }
    }

    async fn attempt(
        &self,
        generation: u64,
        attempt: u32,
    ) -> Result<Arc<OperatorClient>, AttemptFailure> {
        let keystore_failure = |error: AppError| match error {
            AppError::KeyStore { error } => {
                AttemptFailure::Failed(ConnectionError::KeyStore { error })
            }
            AppError::Identity {
                error: IdentityError::Missing,
            } => AttemptFailure::NotConfigured(SetupStep::Identity),
            other => AttemptFailure::Failed(ConnectionError::Protocol {
                detail: other.to_string(),
            }),
        };

        let target = self
            .blocking(identity::load_server)
            .await
            .map_err(keystore_failure)?
            .ok_or(AttemptFailure::NotConfigured(SetupStep::Server))?;
        let server = identity::endpoint(&target);
        self.shared().server = Some(server.clone());
        if !self.publish(
            generation,
            ConnectionState::Connecting {
                server: server.clone(),
                attempt,
            },
        ) {
            return Err(AttemptFailure::Superseded);
        }

        let (token, signer) = self
            .blocking(|store| {
                let token = identity::load_bootstrap_token(store)?;
                let signer = identity::load_signer(store)?;
                Ok((token, signer))
            })
            .await
            .map_err(keystore_failure)?;
        let with_bootstrap_token = token.is_some();

        let signer = NotifyingSigner {
            inner: signer,
            signed: AtomicBool::new(false),
            on_first_sign: {
                let service = self.clone();
                let server = server.clone();
                Box::new(move || {
                    service.publish(
                        generation,
                        ConnectionState::Authenticating {
                            server: server.clone(),
                            with_bootstrap_token,
                        },
                    );
                })
            },
        };
        let authenticated = AtomicBool::new(false);
        let result = tokio::time::timeout(
            self.inner.config.connect_timeout,
            OperatorClient::connect_with_hook(&target, &signer, token, || {
                authenticated.store(true, Ordering::SeqCst);
            }),
        )
        .await;
        let stage = if signer.signed.load(Ordering::SeqCst) {
            ConnectionStage::Authenticating
        } else {
            ConnectionStage::Connecting
        };
        drop(signer);

        if with_bootstrap_token && authenticated.load(Ordering::SeqCst) {
            // The server consumed the single-use token when it accepted the
            // authentication, even if the rest of the connect failed or timed
            // out; later attempts must authenticate without it.
            if let Err(error) = self
                .blocking(|store| Ok(store.delete(StoreEntry::BootstrapToken)?))
                .await
            {
                warn!(%error, "could not delete the used bootstrap token");
            }
        }

        match result {
            Err(_) => Err(AttemptFailure::Failed(ConnectionError::Timeout { stage })),
            Ok(Err(error)) => Err(AttemptFailure::Failed(ConnectionError::from_connect(
                &error, stage,
            ))),
            Ok(Ok(client)) => Ok(Arc::new(client)),
        }
    }

    async fn run_session(&self, generation: u64, client: Arc<OperatorClient>) -> SessionEnd {
        let mut events = Some(client.subscribe_events());
        let mut phase_rx = client.watch_phase();

        let vault =
            match tokio::time::timeout(self.inner.config.request_timeout, client.vault_state())
                .await
            {
                Ok(Ok(v)) => VaultState::from(v),
                Ok(Err(e)) => return SessionEnd::Lost(stream_error(&e, client.phase())),
                Err(_) => {
                    return SessionEnd::Lost(ConnectionError::Timeout {
                        stage: stage_of(client.phase()),
                    });
                }
            };
        {
            let mut shared = self.shared();
            if shared.generation != generation {
                return SessionEnd::Superseded;
            }
            shared.client = Some(Arc::clone(&client));
            shared.since = Some(now());
            if shared.vault != Some(vault) {
                shared.vault = Some(vault);
                self.emit(AppEvent::VaultState(vault));
            }
            Self::publish_connected_locked(&mut shared, &*self.inner.events);
            drop(shared);
        }

        let mut poll = self.poll_timer(client.phase());
        let reason = loop {
            tokio::select! {
                biased;
                reason = client.disconnected() => break reason,
                changed = phase_rx.changed() => {
                    if changed.is_ok() {
                        self.refresh_phase(generation);
                        poll = self.poll_timer(client.phase());
                    }
                }
                event = next_event(&mut events) => self.on_server_event(generation, event, &mut events),
                _ = poll.tick() => {
                    match tokio::time::timeout(self.inner.config.request_timeout, client.vault_state()).await {
                        Ok(Ok(v)) => self.update_vault(generation, v.into()),
                        Ok(Err(error)) => debug!(%error, "vault poll failed"),
                        Err(_) => warn!("vault poll timed out"),
                    }
                }
            }
        };

        let phase = client.phase();
        {
            let mut shared = self.shared();
            if shared.generation != generation {
                return SessionEnd::Superseded;
            }
            shared.client = None;
            shared.since = None;
            self.drop_callouts_locked(&mut shared);
            drop(shared);
        }
        match reason {
            DisconnectReason::ClosedByClient => SessionEnd::Superseded,
            reason => SessionEnd::Lost(ConnectionError::StreamClosed {
                stage: stage_of(phase),
                status: crate::dto::GrpcStatus::from_reason(&reason),
            }),
        }
    }

    fn poll_timer(&self, phase: ConnectionPhase) -> tokio::time::Interval {
        let period = match phase {
            ConnectionPhase::VaultGate => self.inner.config.gate_poll,
            ConnectionPhase::Session => self.inner.config.session_poll,
        };
        let mut timer = tokio::time::interval_at(Instant::now() + period, period);
        timer.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        timer
    }

    fn on_server_event(
        &self,
        generation: u64,
        event: Result<ServerEvent, broadcast::error::RecvError>,
        events: &mut Option<broadcast::Receiver<ServerEvent>>,
    ) {
        match event {
            Ok(ServerEvent::SdkClientConnectionRequest(request)) => {
                let mut shared = self.shared();
                if shared.generation != generation {
                    return;
                }
                if let Some(callout) = shared.callouts.add_connection_request(&request, Utc::now())
                {
                    info!(client = %request.info.name, "SDK client connection request");
                    self.emit(AppEvent::CalloutAdded(callout));
                }
            }
            Ok(ServerEvent::SdkClientConnectionCancel { pubkey }) => {
                let mut shared = self.shared();
                if shared.generation != generation {
                    return;
                }
                if let Some(id) = shared.callouts.cancel(&pubkey) {
                    info!("SDK client connection request cancelled");
                    self.emit(AppEvent::CalloutRemoved(
                        id,
                        CalloutRemovalReason::CancelledByClient,
                    ));
                }
            }
            Ok(ServerEvent::Unrecognized(message)) => {
                warn!(kind = message.kind, reason = %message.reason, "unrecognized server message");
            }
            Ok(ServerEvent::Disconnected(_)) | Err(broadcast::error::RecvError::Closed) => {
                // `disconnected()` ends the loop; stop polling the channel.
                *events = None;
            }
            Err(broadcast::error::RecvError::Lagged(missed)) => {
                warn!(missed, "out-of-band events were dropped");
            }
        }
    }

    // -----------------------------------------------------------------------
    // Wire commands

    fn session(&self) -> Result<(Arc<OperatorClient>, ErrorContext, u64), AppError> {
        let shared = self.shared();
        let client = shared.client.clone().ok_or(AppError::NotConnected)?;
        let ctx = ErrorContext {
            phase: client.phase(),
            vault: shared.vault,
        };
        Ok((client, ctx, shared.generation))
    }

    async fn call<T, F, Fut>(&self, timeout: Duration, f: F) -> Result<(T, u64), AppError>
    where
        F: FnOnce(Arc<OperatorClient>) -> Fut,
        Fut: Future<Output = Result<T, client::Error>>,
    {
        let (client, ctx, generation) = self.session()?;
        match tokio::time::timeout(timeout, f(client)).await {
            Err(_) => Err(AppError::Timeout),
            Ok(Ok(value)) => Ok((value, generation)),
            Ok(Err(error)) => Err(AppError::from_client(error, ctx)),
        }
    }

    async fn request<T, F, Fut>(&self, f: F) -> Result<T, AppError>
    where
        F: FnOnce(Arc<OperatorClient>) -> Fut,
        Fut: Future<Output = Result<T, client::Error>>,
    {
        self.call(self.inner.config.request_timeout, f)
            .await
            .map(|(value, _)| value)
    }

    /// `vault_state`.
    pub async fn vault_state(&self) -> Result<VaultState, AppError> {
        let (state, generation) = self
            .call(self.inner.config.request_timeout, |c| async move {
                c.vault_state().await
            })
            .await?;
        let state = VaultState::from(state);
        self.update_vault(generation, state);
        Ok(state)
    }

    /// `vault_unseal`.
    pub async fn vault_unseal(&self, passphrase: Passphrase) -> Result<UnsealOutcome, AppError> {
        if passphrase.is_empty() {
            return Err(validation("passphrase", "must not be empty"));
        }
        let passphrase = passphrase.into_client();
        let (outcome, generation) = self
            .call(self.inner.config.vault_timeout, |c| async move {
                c.unseal(passphrase).await
            })
            .await?;
        let outcome = UnsealOutcome::from(outcome);
        if outcome == UnsealOutcome::Unsealed {
            self.refresh_phase(generation);
        }
        Ok(outcome)
    }

    /// `vault_bootstrap`.
    pub async fn vault_bootstrap(
        &self,
        passphrase: Passphrase,
    ) -> Result<BootstrapOutcome, AppError> {
        if passphrase.is_empty() {
            return Err(validation("passphrase", "must not be empty"));
        }
        let passphrase = passphrase.into_client();
        let (outcome, generation) = self
            .call(self.inner.config.vault_timeout, |c| async move {
                c.bootstrap(passphrase).await
            })
            .await?;
        let outcome = BootstrapOutcome::from(outcome);
        if outcome == BootstrapOutcome::Bootstrapped {
            self.refresh_phase(generation);
        }
        Ok(outcome)
    }

    /// `sdk_clients_list`.
    pub async fn sdk_clients_list(&self) -> Result<Vec<SdkClient>, AppError> {
        let clients = self
            .request(|c| async move { c.list_sdk_clients().await })
            .await?;
        Ok(clients.into_iter().map(SdkClient::from).collect())
    }

    /// `sdk_client_revoke`: refused locally (`NotSupportedByServer`: the server
    /// does not implement it).
    pub async fn sdk_client_revoke(&self, client_id: SdkClientId) -> Result<(), AppError> {
        self.request(|c| async move { c.revoke_sdk_client(client_id.into()).await })
            .await
    }

    /// `wallet_access_list`.
    pub async fn wallet_access_list(&self) -> Result<Vec<WalletAccessEntry>, AppError> {
        let entries = self
            .request(|c| async move { c.list_wallet_access().await })
            .await?;
        Ok(entries.into_iter().map(WalletAccessEntry::from).collect())
    }

    /// `wallet_access_grant`: returns the fresh list.
    pub async fn wallet_access_grant(
        &self,
        accesses: Vec<WalletAccess>,
    ) -> Result<Vec<WalletAccessEntry>, AppError> {
        if !accesses.is_empty() {
            let accesses: Vec<client::sdk_client::WalletAccess> =
                accesses.into_iter().map(Into::into).collect();
            self.request(|c| async move { c.grant_wallet_access(&accesses).await })
                .await?;
        }
        self.wallet_access_list().await
    }

    /// `wallet_access_revoke`: returns the fresh list.
    pub async fn wallet_access_revoke(
        &self,
        access_ids: Vec<WalletAccessId>,
    ) -> Result<Vec<WalletAccessEntry>, AppError> {
        if !access_ids.is_empty() {
            let ids: Vec<client::WalletAccessId> = access_ids.into_iter().map(Into::into).collect();
            self.request(|c| async move { c.revoke_wallet_access(&ids).await })
                .await?;
        }
        self.wallet_access_list().await
    }

    /// `evm_wallets_list`.
    pub async fn evm_wallets_list(&self) -> Result<Vec<EvmWallet>, AppError> {
        let wallets = self
            .request(|c| async move { c.list_evm_wallets().await })
            .await?;
        Ok(wallets.into_iter().map(EvmWallet::from).collect())
    }

    /// `evm_wallet_create`.
    pub async fn evm_wallet_create(&self) -> Result<EvmWallet, AppError> {
        let wallet = self
            .request(|c| async move { c.create_evm_wallet().await })
            .await?;
        info!(id = %wallet.id, "EVM wallet created");
        Ok(wallet.into())
    }

    /// `evm_grants_list`.
    pub async fn evm_grants_list(
        &self,
        wallet_access_id: Option<WalletAccessId>,
    ) -> Result<Vec<EvmGrant>, AppError> {
        let grants = self
            .request(|c| async move { c.list_evm_grants(wallet_access_id.map(Into::into)).await })
            .await?;
        Ok(grants.into_iter().map(EvmGrant::from).collect())
    }

    /// `evm_grant_create`.
    pub async fn evm_grant_create(&self, grant: NewEvmGrant) -> Result<EvmGrantId, AppError> {
        let settings = grant.parse()?;
        let id = self
            .request(|c| async move { c.create_evm_grant(&settings).await })
            .await?;
        Ok(id.into())
    }

    /// `evm_grant_delete`: refused locally (`NotSupportedByServer`: the server
    /// does not implement it).
    pub async fn evm_grant_delete(&self, grant_id: EvmGrantId) -> Result<(), AppError> {
        self.request(|c| async move { c.delete_evm_grant(grant_id.into()).await })
            .await
    }

    /// `callout_respond`. The callout is removed (`CalloutRemoved { Answered }`)
    /// before the answer is sent; answering one that is no longer pending
    /// fails with `CalloutNotPending` and sends nothing (the server would end the
    /// stream).
    pub async fn callout_respond(
        &self,
        callout_id: CalloutId,
        approved: bool,
    ) -> Result<(), AppError> {
        callout_id.validate("callout_id")?;
        let (client, ctx, _) = self.session()?;
        if client.phase() != ConnectionPhase::Session {
            return Err(AppError::VaultGated {
                vault: ctx.vault.unwrap_or(VaultState::Sealed),
            });
        }
        let taken = self.shared().callouts.take_for_answer(&callout_id);
        let pubkey: authn::PublicKey = taken.ok_or_else(|| AppError::CalloutNotPending {
            id: callout_id.clone(),
        })?;
        self.emit(AppEvent::CalloutRemoved(
            callout_id,
            CalloutRemovalReason::Answered,
        ));
        info!(approved, "answering callout");
        tokio::time::timeout(
            self.inner.config.request_timeout,
            client.respond_to_connection_request(&pubkey, approved),
        )
        .await
        .map_or(Err(AppError::Timeout), |result| {
            result.map_err(|e| AppError::from_client(e, ctx))
        })
    }
}

fn validation(field: &str, message: &str) -> AppError {
    AppError::Validation {
        field: field.to_owned(),
        message: message.to_owned(),
    }
}

const fn stage_of(phase: ConnectionPhase) -> ConnectionStage {
    match phase {
        ConnectionPhase::VaultGate => ConnectionStage::VaultGate,
        ConnectionPhase::Session => ConnectionStage::Session,
    }
}

fn stream_error(error: &client::Error, phase: ConnectionPhase) -> ConnectionError {
    match error {
        client::Error::Disconnected(reason) => ConnectionError::StreamClosed {
            stage: stage_of(phase),
            status: crate::dto::GrpcStatus::from_reason(reason),
        },
        other => ConnectionError::Protocol {
            detail: other.to_string(),
        },
    }
}

async fn next_event(
    events: &mut Option<broadcast::Receiver<ServerEvent>>,
) -> Result<ServerEvent, broadcast::error::RecvError> {
    match events {
        Some(rx) => rx.recv().await,
        None => std::future::pending().await,
    }
}

const fn state_name(state: &ConnectionState) -> &'static str {
    match state {
        ConnectionState::NotConfigured { .. } => "not-configured",
        ConnectionState::Disconnected => "disconnected",
        ConnectionState::Connecting { .. } => "connecting",
        ConnectionState::Authenticating { .. } => "authenticating",
        ConnectionState::Connected { .. } => "connected",
        ConnectionState::Error { .. } => "error",
    }
}

/// Wraps the identity for one connect attempt and reports when the client
/// asks for the challenge signature (that is when `Authenticating` starts).
struct NotifyingSigner {
    inner: InMemorySigner,
    signed: AtomicBool,
    on_first_sign: Box<dyn Fn() + Send + Sync>,
}

#[async_trait::async_trait]
impl OperatorSigner for NotifyingSigner {
    fn public_key(&self) -> authn::PublicKey {
        self.inner.public_key()
    }

    async fn sign(&self, request: SigningRequest<'_>) -> Result<authn::Signature, SignerError> {
        if !self.signed.swap(true, Ordering::SeqCst) {
            (self.on_first_sign)();
        }
        self.inner.sign(request).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn backoff_sequence_matches_readme() {
        let config = ServiceConfig::default();
        let secs: Vec<u64> = (1..=8).map(|n| config.backoff(n).as_secs()).collect();
        assert_eq!(
            secs,
            [1, 2, 4, 8, 16, 30, 30, 30],
            "1, 2, 4, 8, 16, 30, 30 ... s"
        );
    }
}
