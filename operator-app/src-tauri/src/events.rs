//! Typed events pushed to the frontend.
//!
//! Wire names are the kebab-case struct names (`connection-state-changed`, …); the frontend uses
//! `events.connectionStateChanged.listen(...)` from the generated bindings.

use crate::dto::{Callout, CalloutId, CalloutRemovalReason, ConnectionState, VaultState};

use serde::Serialize;
use specta::Type;
use tauri_specta::Event;

/// Every supervisor transition.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type, Event)]
pub struct ConnectionStateChanged(pub ConnectionState);

/// The vault state the supervisor knows changed (auth, own unseal/bootstrap,
/// or polling: every 5 s in the vault gate, every 30 s in a session).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type, Event)]
pub struct VaultStateChanged(pub VaultState);

/// A callout arrived (out-of-band `ConnectionRequest`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type, Event)]
pub struct CalloutAdded(pub Callout);

/// A callout left the pending list.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type, Event)]
pub struct CalloutRemoved {
    /// Which callout.
    pub id: CalloutId,
    /// Why.
    pub reason: CalloutRemovalReason,
}

/// Events the service emits, independent of Tauri (tests collect them).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AppEvent {
    /// See [`ConnectionStateChanged`].
    ConnectionState(ConnectionState),
    /// See [`VaultStateChanged`].
    VaultState(VaultState),
    /// See [`CalloutAdded`].
    CalloutAdded(Callout),
    /// See [`CalloutRemoved`].
    CalloutRemoved(CalloutId, CalloutRemovalReason),
}

/// Where the service sends events.
pub trait EventSink: Send + Sync + 'static {
    /// Delivers one event. Must not block.
    fn emit(&self, event: AppEvent);
}

/// Emits through Tauri to every window.
pub struct TauriEventSink<R: tauri::Runtime>(pub tauri::AppHandle<R>);

impl<R: tauri::Runtime> EventSink for TauriEventSink<R> {
    fn emit(&self, event: AppEvent) {
        let app = &self.0;
        let result = match event {
            AppEvent::ConnectionState(state) => ConnectionStateChanged(state).emit(app),
            AppEvent::VaultState(state) => VaultStateChanged(state).emit(app),
            AppEvent::CalloutAdded(callout) => CalloutAdded(callout).emit(app),
            AppEvent::CalloutRemoved(id, reason) => CalloutRemoved { id, reason }.emit(app),
        };
        if let Err(error) = result {
            tracing::warn!(%error, "failed to emit event");
        }
    }
}
