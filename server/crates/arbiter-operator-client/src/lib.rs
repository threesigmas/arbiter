//! Headless async client for the Arbiter **operator** protocol
//! (`ArbiterService.Operator`, `protobufs/operator.proto`).
//!
//! The crate has no GUI dependency; it is meant to be embedded in a desktop or
//! mobile shell.
//!
//! # Connection lifecycle
//!
//! 1. [`OperatorClient::connect`] opens a TLS channel that trusts **only** the
//!    CA certificate of the [`ServerTarget`] (from an `arbiter://` URL or from
//!    stored host/port/CA), opens the bidirectional stream and authenticates
//!    with ML-DSA-87 through an [`OperatorSigner`]. The first operator passes
//!    the one-time [`BootstrapToken`].
//! 2. The connection starts in [`ConnectionPhase::VaultGate`] unless the vault
//!    is already unsealed. In the gate only vault operations work:
//!    [`OperatorClient::bootstrap`], [`OperatorClient::unseal`],
//!    [`OperatorClient::vault_state`].
//! 3. Once unsealed it is a [`ConnectionPhase::Session`] and the EVM,
//!    SDK-client methods become available.
//!
//! Out-of-band messages (SDK-client connection requests/cancellations) arrive
//! on [`OperatorClient::subscribe_events`].
//!
//! # Failure model
//!
//! The server answers a rejected request by terminating the whole stream with
//! a gRPC status (see [`DisconnectReason`]). Every in-flight request then fails
//! with [`Error::Disconnected`], and the client must reconnect. Methods that
//! the server would reject in the current phase are refused locally with
//! [`Error::WrongPhase`].
//!
//! # Secrets
//!
//! Passphrases are taken as [`Passphrase`], whose buffer is wiped on drop on
//! every path (success, error, cancellation); the bootstrap token is zeroized
//! on drop. Neither, nor keys or signatures, are ever logged.

mod auth;
mod client;
mod connect;
mod convert;
mod error;
mod events;
pub mod evm;
mod ids;
pub mod sdk_client;
mod signer;
mod transport;
pub mod vault;

pub use auth::AuthError;
pub use client::{ConnectionPhase, OperatorClient};
pub use connect::{BootstrapToken, ConnectError, ServerTarget};
pub use error::{DisconnectReason, Error, ProtocolError};
pub use events::{SdkClientConnectionRequest, ServerEvent, UnrecognizedMessage};
pub use ids::{EvmWalletId, GrantId, SdkClientId, WalletAccessId};
pub use signer::{InMemorySigner, OperatorSigner, SignerError, SigningPurpose, SigningRequest};
pub use vault::Passphrase;

/// Re-exports used in the public API.
pub use arbiter_crypto::{authn, safecell};
pub use arbiter_proto::{ClientMetadata, url::ArbiterUrl};
