//! UI-facing DTOs. Raw protobuf and client-crate types never
//! reach the frontend; they are converted here, at the command boundary.
//!
//! Conventions: Rust `snake_case` field names are exported as-is; data enums
//! are internally tagged (`{ "type": "Variant", ... }`); unit-only enums are
//! string literals; `Option<T>` is `T | null`; input-only types implement only
//! `Deserialize`, output-only types only `Serialize`.

pub mod app;
pub mod connection;
pub mod evm;
pub mod scalars;
pub mod sdk_client;
pub mod vault;

pub use app::{
    AppInfo, IdentityStatus, KeyAlgorithm, KeyStoreKind, Platform, PublicKeyInfo, ServerEndpoint,
    ServerInfo,
};
pub use connection::{
    AuthError, ConnectionError, ConnectionStage, ConnectionState, GrpcCode, GrpcStatus, RetryPlan,
    SessionPhase, SetupStep,
};
pub use evm::{
    EvmGrant, EvmWallet, KnownToken, NewEvmGrant, SharedGrantSettings, SpecificGrant,
    TransactionRateLimit, VolumeRateLimit,
};
pub use scalars::{
    CalloutId, ChainId, DecimalI64, DecimalU256, EvmAddress, EvmGrantId, EvmWalletId, Fingerprint,
    Passphrase, SdkClientId, UtcTimestamp, WalletAccessId,
};
pub use sdk_client::{
    Callout, CalloutRemovalReason, ClientInfo, SdkClient, WalletAccess, WalletAccessEntry,
};
pub use vault::{BootstrapOutcome, UnsealOutcome, VaultState};
