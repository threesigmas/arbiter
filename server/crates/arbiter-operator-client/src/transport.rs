//! Request/response multiplexing over the single `ArbiterService.Operator`
//! bidirectional stream.
//!
//! A background driver task owns both halves of the stream. It assigns every
//! outgoing request a strictly increasing `id` (the server rejects ids that are
//! not monotonically increasing, see `grpc/request_tracker.rs`), correlates
//! responses by their echoed `id`, and turns responses without an `id` into
//! [`ServerEvent`]s on a broadcast channel.

use crate::{
    error::{DisconnectReason, Error, ProtocolError},
    events::{self, ServerEvent},
};
use arbiter_proto::proto::operator::{
    OperatorRequest, OperatorResponse, operator_request::Payload as RequestPayload,
    operator_response::Payload as ResponsePayload,
};

use std::{collections::HashMap, pin::Pin};
use tokio::sync::{broadcast, mpsc, oneshot, watch};
use tokio_stream::{Stream, StreamExt as _};
use tracing::{debug, trace, warn};

/// Outbound gRPC buffer. Generous so that the driver rarely blocks on send
/// while responses are waiting to be read.
pub(crate) const OUTBOUND_BUFFER: usize = 64;
const COMMAND_BUFFER: usize = 64;
const EVENT_CAPACITY: usize = 256;

type Reply = oneshot::Sender<Result<ResponsePayload, Error>>;

enum Command {
    Request {
        payload: Box<RequestPayload>,
        reply: Option<Reply>,
    },
    Close,
}

/// Inbound half of the stream. `tonic::Streaming` in production; anything
/// that yields the same items in tests.
pub(crate) type InboundStream =
    Pin<Box<dyn Stream<Item = Result<OperatorResponse, tonic::Status>> + Send>>;

/// Cheaply cloneable handle to the driver task.
#[derive(Clone)]
pub(crate) struct Transport {
    commands: mpsc::Sender<Command>,
    events: broadcast::Sender<ServerEvent>,
    disconnect: watch::Receiver<Option<DisconnectReason>>,
}

impl Transport {
    /// Spawns the driver task over an established stream.
    pub(crate) fn spawn(
        outbound: mpsc::Sender<OperatorRequest>,
        inbound: InboundStream,
    ) -> (Self, broadcast::Receiver<ServerEvent>) {
        let (commands_tx, commands_rx) = mpsc::channel(COMMAND_BUFFER);
        let (events_tx, events_rx) = broadcast::channel(EVENT_CAPACITY);
        let (disconnect_tx, disconnect_rx) = watch::channel(None);

        let driver = Driver {
            outbound: Some(outbound),
            inbound,
            commands: commands_rx,
            pending: HashMap::new(),
            next_id: 1,
            events: events_tx.clone(),
            disconnect: disconnect_tx,
        };
        tokio::spawn(driver.run());

        (
            Self {
                commands: commands_tx,
                events: events_tx,
                disconnect: disconnect_rx,
            },
            events_rx,
        )
    }

    fn disconnected_error(&self) -> Error {
        Error::Disconnected(
            self.disconnect
                .borrow()
                .clone()
                .unwrap_or(DisconnectReason::ClosedByClient),
        )
    }

    /// Sends a request and waits for the response carrying the same `id`.
    pub(crate) async fn request(&self, payload: RequestPayload) -> Result<ResponsePayload, Error> {
        let (tx, rx) = oneshot::channel();
        self.commands
            .send(Command::Request {
                payload: Box::new(payload),
                reply: Some(tx),
            })
            .await
            .map_err(|_| self.disconnected_error())?;
        rx.await.map_err(|_| self.disconnected_error())?
    }

    /// Sends a request for which the server never sends a response (it returns
    /// `Ok(None)` from its dispatcher). Returns once the request has been handed
    /// to the driver; use [`Self::request`] afterwards as a barrier if
    /// confirmation is needed.
    pub(crate) async fn send_only(&self, payload: RequestPayload) -> Result<(), Error> {
        self.commands
            .send(Command::Request {
                payload: Box::new(payload),
                reply: None,
            })
            .await
            .map_err(|_| self.disconnected_error())
    }

    /// Asks the driver to close the stream. Pending requests fail with
    /// [`DisconnectReason::ClosedByClient`].
    pub(crate) async fn close(&self) {
        let _ = self.commands.send(Command::Close).await;
    }

    pub(crate) fn subscribe(&self) -> broadcast::Receiver<ServerEvent> {
        self.events.subscribe()
    }

    pub(crate) fn disconnect_reason(&self) -> Option<DisconnectReason> {
        self.disconnect.borrow().clone()
    }

    pub(crate) async fn wait_disconnected(&self) -> DisconnectReason {
        let mut rx = self.disconnect.clone();
        rx.wait_for(Option::is_some)
            .await
            .ok()
            .and_then(|reason| reason.clone())
            .unwrap_or(DisconnectReason::ClosedByClient)
    }
}

struct Driver {
    outbound: Option<mpsc::Sender<OperatorRequest>>,
    inbound: InboundStream,
    commands: mpsc::Receiver<Command>,
    pending: HashMap<i32, Reply>,
    next_id: i32,
    events: broadcast::Sender<ServerEvent>,
    disconnect: watch::Sender<Option<DisconnectReason>>,
}

impl Driver {
    async fn run(mut self) {
        let reason = loop {
            tokio::select! {
                command = self.commands.recv() => {
                    match command {
                        None | Some(Command::Close) => {
                            debug!("client closed the operator stream");
                            break DisconnectReason::ClosedByClient;
                        }
                        Some(Command::Request { payload, reply }) => {
                            if let Some(reason) = self.dispatch(*payload, reply).await {
                                break reason;
                            }
                        }
                    }
                }
                message = self.inbound.next() => {
                    match message {
                        Some(Ok(response)) => self.on_response(response),
                        None => break DisconnectReason::StreamEnded,
                        Some(Err(status)) => break DisconnectReason::Status {
                            code: status.code(),
                            message: status.message().to_owned(),
                        },
                    }
                }
            }
        };

        self.shutdown(reason);
    }

    /// Returns `Some` if the stream is unusable afterwards.
    async fn dispatch(
        &mut self,
        payload: RequestPayload,
        reply: Option<Reply>,
    ) -> Option<DisconnectReason> {
        let id = self.next_id;
        let Some(next) = id.checked_add(1) else {
            if let Some(reply) = reply {
                let _ = reply.send(Err(ProtocolError::RequestIdsExhausted.into()));
            }
            return None;
        };
        self.next_id = next;

        let kind = events::request_kind(&payload);
        trace!(id, kind, "sending operator request");

        if let Some(reply) = reply {
            self.pending.insert(id, reply);
        }

        let outbound = self.outbound.as_ref()?;
        if outbound
            .send(OperatorRequest {
                id,
                payload: Some(payload),
            })
            .await
            .is_err()
        {
            warn!("outbound request stream closed");
            return Some(DisconnectReason::StreamEnded);
        }
        None
    }

    fn on_response(&mut self, response: OperatorResponse) {
        let Some(id) = response.id else {
            let event = events::classify_unsolicited(response.payload);
            debug!(event = event.kind(), "received out-of-band server message");
            let _ = self.events.send(event);
            return;
        };
        let Some(reply) = self.pending.remove(&id) else {
            warn!(id, "response for unknown request id");
            let _ = self
                .events
                .send(ServerEvent::Unrecognized(events::describe_unsolicited(
                    Some(id),
                    response.payload.as_ref(),
                )));
            return;
        };
        let result = response
            .payload
            .ok_or_else(|| ProtocolError::MissingField("OperatorResponse.payload").into());
        let _ = reply.send(result);
    }

    fn shutdown(mut self, reason: DisconnectReason) {
        debug!(%reason, "operator stream closed");
        // Dropping the sender ends the request stream towards the server.
        self.outbound = None;
        // Publish the reason first so that anyone woken by a failed request
        // already observes the client as disconnected.
        self.disconnect.send_replace(Some(reason.clone()));
        for (_, reply) in self.pending.drain() {
            let _ = reply.send(Err(Error::Disconnected(reason.clone())));
        }
        let _ = self.events.send(ServerEvent::Disconnected(reason));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use arbiter_crypto::authn::SigningKey;
    use arbiter_proto::proto::operator::{
        sdk_client::{self as proto_sdk_client, ConnectionCancel},
        vault::{self as proto_vault, request::Payload as VaultRequestPayload},
    };
    use tokio_stream::wrappers::ReceiverStream;

    fn query_state() -> RequestPayload {
        RequestPayload::Vault(proto_vault::Request {
            payload: Some(VaultRequestPayload::QueryState(())),
        })
    }

    fn state_response(id: Option<i32>, state: i32) -> OperatorResponse {
        OperatorResponse {
            id,
            payload: Some(ResponsePayload::Vault(proto_vault::Response {
                payload: Some(proto_vault::response::Payload::State(state)),
            })),
        }
    }

    struct Harness {
        transport: Transport,
        events: broadcast::Receiver<ServerEvent>,
        requests: mpsc::Receiver<OperatorRequest>,
        responses: mpsc::Sender<Result<OperatorResponse, tonic::Status>>,
    }

    fn harness() -> Harness {
        let (out_tx, out_rx) = mpsc::channel(16);
        let (in_tx, in_rx) = mpsc::channel(16);
        let (transport, events) = Transport::spawn(out_tx, Box::pin(ReceiverStream::new(in_rx)));
        Harness {
            transport,
            events,
            requests: out_rx,
            responses: in_tx,
        }
    }

    #[tokio::test]
    async fn responses_are_correlated_by_id_even_out_of_order() {
        let mut h = harness();
        let t1 = h.transport.clone();
        let t2 = h.transport.clone();
        let first = tokio::spawn(async move { t1.request(query_state()).await });
        let r1 = h.requests.recv().await.expect("first request");
        let second = tokio::spawn(async move { t2.request(query_state()).await });
        let r2 = h.requests.recv().await.expect("second request");
        assert!(r2.id > r1.id, "ids strictly increase in wire order");

        // Answer in reverse order with distinguishable payloads.
        h.responses
            .send(Ok(state_response(Some(r2.id), 22)))
            .await
            .expect("send");
        h.responses
            .send(Ok(state_response(Some(r1.id), 11)))
            .await
            .expect("send");

        let state = |r: Result<ResponsePayload, Error>| match r.expect("ok") {
            ResponsePayload::Vault(proto_vault::Response {
                payload: Some(proto_vault::response::Payload::State(s)),
            }) => s,
            other => panic!("unexpected {other:?}"),
        };
        assert_eq!(
            state(first.await.expect("join")),
            11,
            "first gets its own answer"
        );
        assert_eq!(
            state(second.await.expect("join")),
            22,
            "second gets its own answer"
        );
    }

    #[tokio::test]
    async fn responses_without_id_become_events_and_disconnect_fails_pending() {
        let mut h = harness();
        let pubkey = SigningKey::generate().public_key();
        h.responses
            .send(Ok(OperatorResponse {
                id: None,
                payload: Some(ResponsePayload::SdkClient(proto_sdk_client::Response {
                    payload: Some(proto_sdk_client::response::Payload::ConnectionCancel(
                        ConnectionCancel {
                            pubkey: pubkey.to_bytes(),
                        },
                    )),
                })),
            }))
            .await
            .expect("send");
        assert_eq!(
            h.events.recv().await.expect("event"),
            ServerEvent::SdkClientConnectionCancel { pubkey },
            "cancel event"
        );

        // An answer to an id nobody waits for is surfaced, not dropped.
        h.responses
            .send(Ok(state_response(Some(999), 1)))
            .await
            .expect("send");
        assert!(
            matches!(h.events.recv().await.expect("event"), ServerEvent::Unrecognized(m) if m.id == Some(999)),
            "unknown id event"
        );

        let t = h.transport.clone();
        let pending = tokio::spawn(async move { t.request(query_state()).await });
        let _ = h.requests.recv().await.expect("request sent");
        h.responses
            .send(Err(tonic::Status::permission_denied("nope")))
            .await
            .expect("send");
        let expected = DisconnectReason::Status {
            code: tonic::Code::PermissionDenied,
            message: "nope".to_owned(),
        };
        assert_eq!(
            pending.await.expect("join"),
            Err(Error::Disconnected(expected.clone())),
            "pending request fails with the status"
        );
        assert_eq!(
            h.transport.wait_disconnected().await,
            expected,
            "disconnect observable"
        );
        assert_eq!(
            h.events.recv().await.expect("event"),
            ServerEvent::Disconnected(expected.clone()),
            "disconnect event"
        );
        assert_eq!(
            h.transport.request(query_state()).await,
            Err(Error::Disconnected(expected)),
            "later requests fail fast"
        );
    }

    #[tokio::test]
    async fn close_ends_the_stream() {
        let mut h = harness();
        h.transport.close().await;
        assert_eq!(
            h.transport.wait_disconnected().await,
            DisconnectReason::ClosedByClient,
            "closed"
        );
        assert!(
            h.requests.recv().await.is_none(),
            "outbound request stream ended"
        );
    }
}
