//! Pending-callout bookkeeping.
//!
//! The server pushes `ConnectionRequest` / `ConnectionCancel` out of band and
//! forgets pending requests when the session ends. Answering a request that is
//! no longer pending makes the server end the stream, so an
//! answer is only sent for a callout that is still in this list, and it is
//! removed *before* sending.

use crate::dto::{Callout, CalloutId};

use arbiter_operator_client::{SdkClientConnectionRequest, authn};
use chrono::{DateTime, Utc};

struct Pending {
    callout: Callout,
    pubkey: authn::PublicKey,
}

/// Pending callouts, oldest first.
#[derive(Default)]
pub struct PendingCallouts {
    items: Vec<Pending>,
}

impl std::fmt::Debug for PendingCallouts {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("PendingCallouts")
            .field("len", &self.items.len())
            .finish()
    }
}

impl PendingCallouts {
    /// Records a connection request. Returns the new callout, or `None` when
    /// the same client is already pending (the server repeated the request).
    pub fn add_connection_request(
        &mut self,
        request: &SdkClientConnectionRequest,
        now: DateTime<Utc>,
    ) -> Option<Callout> {
        let callout = Callout::sdk_client_connection(request, now);
        if self.position(callout.id()).is_some() {
            return None;
        }
        self.items.push(Pending {
            callout: callout.clone(),
            pubkey: request.pubkey.clone(),
        });
        Some(callout)
    }

    /// Handles `ConnectionCancel`. Returns the removed id, or `None` for a
    /// client that is not pending (already answered: a stale cancel).
    pub fn cancel(&mut self, pubkey: &authn::PublicKey) -> Option<CalloutId> {
        let id = CalloutId::for_public_key(pubkey);
        let index = self.position(&id)?;
        self.items.remove(index);
        Some(id)
    }

    /// Removes a callout the operator is answering and returns the key to
    /// answer for. `None` means it is no longer pending: drop the answer.
    pub fn take_for_answer(&mut self, id: &CalloutId) -> Option<authn::PublicKey> {
        let index = self.position(id)?;
        Some(self.items.remove(index).pubkey)
    }

    /// Drops everything (connection lost). Returns the removed ids, oldest
    /// first.
    pub fn clear(&mut self) -> Vec<CalloutId> {
        self.items
            .drain(..)
            .map(|p| p.callout.id().clone())
            .collect()
    }

    /// Snapshot, oldest first.
    pub fn list(&self) -> Vec<Callout> {
        self.items.iter().map(|p| p.callout.clone()).collect()
    }

    /// Number of pending callouts.
    pub const fn len(&self) -> usize {
        self.items.len()
    }

    /// Whether nothing is pending.
    pub const fn is_empty(&self) -> bool {
        self.items.is_empty()
    }

    fn position(&self, id: &CalloutId) -> Option<usize> {
        self.items.iter().position(|p| p.callout.id() == id)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use arbiter_operator_client::{ClientMetadata, InMemorySigner, OperatorSigner as _};

    fn request(name: &str) -> SdkClientConnectionRequest {
        SdkClientConnectionRequest {
            pubkey: InMemorySigner::generate().public_key(),
            info: ClientMetadata {
                name: name.to_owned(),
                description: None,
                version: None,
            },
        }
    }

    #[test]
    fn add_list_answer_cancel_clear() {
        let mut pending = PendingCallouts::default();
        let (a, b, c) = (request("a"), request("b"), request("c"));
        let now = Utc::now();

        let added_a = pending.add_connection_request(&a, now).expect("new");
        assert!(
            pending.add_connection_request(&a, now).is_none(),
            "duplicate ignored"
        );
        let added_b = pending.add_connection_request(&b, now).expect("new");
        pending.add_connection_request(&c, now).expect("new");
        assert_eq!(pending.len(), 3, "three pending");
        assert_eq!(pending.list().first(), Some(&added_a), "oldest first");

        // Answer b: removed before sending; a second answer is stale.
        let key = pending.take_for_answer(added_b.id()).expect("pending");
        assert_eq!(key, b.pubkey, "answers for b's key");
        assert!(
            pending.take_for_answer(added_b.id()).is_none(),
            "stale answer dropped"
        );
        // A cancel racing the answer is ignored.
        assert!(pending.cancel(&b.pubkey).is_none(), "stale cancel ignored");

        // Cancel a.
        assert_eq!(
            pending.cancel(&a.pubkey),
            Some(added_a.id().clone()),
            "cancelled"
        );
        assert!(
            pending.take_for_answer(added_a.id()).is_none(),
            "answer after cancel dropped"
        );

        // Connection lost.
        let cleared = pending.clear();
        assert_eq!(
            cleared,
            vec![CalloutId::for_public_key(&c.pubkey)],
            "c dropped"
        );
        assert!(pending.is_empty(), "empty");
    }
}
