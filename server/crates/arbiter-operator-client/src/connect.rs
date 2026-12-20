//! Server addressing and the pinned-CA TLS channel.

use crate::events::ServerEvent;
use crate::{
    auth::AuthError,
    transport::{InboundStream, OUTBOUND_BUFFER, Transport},
};
use arbiter_proto::{proto::arbiter_service_client::ArbiterServiceClient, url::ArbiterUrl};

use rustls_pki_types::CertificateDer;
use std::fmt;
use tokio::sync::{broadcast, mpsc};
use tokio_stream::wrappers::ReceiverStream;
use tonic::transport::{Channel, ClientTlsConfig};
use tracing::debug;
use zeroize::Zeroizing;

/// Where the server is and which CA certificate it must chain to.
///
/// This is everything a host needs to persist to reconnect later without the
/// original `arbiter://` URL (the bootstrap token is single-use and is not part
/// of it).
#[derive(Clone, PartialEq, Eq)]
pub struct ServerTarget {
    host: String,
    port: u16,
    ca_cert: CertificateDer<'static>,
}

impl fmt::Debug for ServerTarget {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("ServerTarget")
            .field("host", &self.host)
            .field("port", &self.port)
            .field("ca_cert_len", &self.ca_cert.len())
            .finish()
    }
}

impl ServerTarget {
    /// Builds a target from its parts. `ca_cert_der` is the DER-encoded CA
    /// certificate (as carried base64url-encoded in the `cert` query parameter
    /// of an `arbiter://` URL).
    pub fn new(host: impl Into<String>, port: u16, ca_cert_der: impl Into<Vec<u8>>) -> Self {
        Self {
            host: host.into(),
            port,
            ca_cert: CertificateDer::from(ca_cert_der.into()),
        }
    }

    /// Host name or IP address.
    pub fn host(&self) -> &str {
        &self.host
    }

    /// TCP port.
    pub const fn port(&self) -> u16 {
        self.port
    }

    /// DER-encoded pinned CA certificate.
    pub fn ca_cert_der(&self) -> &[u8] {
        self.ca_cert.as_ref()
    }

    /// Checks, without any network traffic, that the pinned CA certificate can
    /// serve as the TLS trust anchor (the same check [`OperatorClient::connect`]
    /// performs first). Lets a host reject a damaged `arbiter://` URL before
    /// storing it.
    ///
    /// [`OperatorClient::connect`]: crate::OperatorClient::connect
    pub fn check_ca_certificate(&self) -> Result<(), ConnectError> {
        webpki::anchor_from_trusted_cert(&self.ca_cert)
            .map(drop)
            .map_err(ConnectError::InvalidCaCertificate)
    }
}

impl From<&ArbiterUrl> for ServerTarget {
    fn from(url: &ArbiterUrl) -> Self {
        Self {
            host: url.host.clone(),
            port: url.port,
            ca_cert: url.ca_cert.clone(),
        }
    }
}

/// One-time operator bootstrap token. Zeroized on drop; never printed.
#[derive(Clone)]
pub struct BootstrapToken(Zeroizing<String>);

impl BootstrapToken {
    /// Wraps a token string.
    pub fn new(token: impl Into<String>) -> Self {
        Self(Zeroizing::new(token.into()))
    }

    pub(crate) fn to_wire(&self) -> String {
        self.0.as_str().to_owned()
    }
}

impl fmt::Debug for BootstrapToken {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("BootstrapToken(<redacted>)")
    }
}

/// Failure to establish an authenticated operator connection.
#[derive(Debug, thiserror::Error)]
pub enum ConnectError {
    /// The pinned CA certificate could not be parsed as a trust anchor.
    #[error("invalid CA certificate: {0}")]
    InvalidCaCertificate(webpki::Error),
    /// Host/port do not form a valid URI.
    #[error("invalid server endpoint: {0}")]
    InvalidEndpoint(#[from] http::uri::InvalidUri),
    /// TCP/TLS/HTTP2 connection failed. This includes a server certificate that
    /// does not chain to the pinned CA.
    #[error("could not connect: {0}")]
    Transport(#[from] tonic::transport::Error),
    /// The server refused to open the `Operator` stream.
    #[error("server rejected the operator stream: {0}")]
    StreamRejected(#[from] tonic::Status),
    /// The stream opened but authentication failed.
    #[error("authentication failed: {0}")]
    Auth(#[from] AuthError),
}

/// Opens a TLS channel that trusts **only** `target`'s CA certificate (no
/// system or webpki roots), then opens the bidirectional `Operator` stream.
pub(crate) async fn open_stream(
    target: &ServerTarget,
) -> Result<(Transport, broadcast::Receiver<ServerEvent>), ConnectError> {
    let anchor = webpki::anchor_from_trusted_cert(&target.ca_cert)
        .map_err(ConnectError::InvalidCaCertificate)?
        .to_owned();
    let tls = ClientTlsConfig::new().trust_anchor(anchor);

    let endpoint = format!("https://{}:{}", target.host, target.port);
    debug!(host = %target.host, port = target.port, "connecting to arbiter server");
    let channel = Channel::from_shared(endpoint)?
        .tls_config(tls)?
        .connect()
        .await?;

    let mut client = ArbiterServiceClient::new(channel);
    let (tx, rx) = mpsc::channel(OUTBOUND_BUFFER);
    let inbound = client.operator(ReceiverStream::new(rx)).await?.into_inner();
    let inbound: InboundStream = Box::pin(inbound);

    Ok(Transport::spawn(tx, inbound))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn garbage_ca_certificate_is_rejected_locally() {
        let target = ServerTarget::new("127.0.0.1", 1, b"not a certificate".to_vec());
        assert!(
            matches!(
                target.check_ca_certificate(),
                Err(ConnectError::InvalidCaCertificate(_))
            ),
            "non-DER bytes cannot be a trust anchor"
        );
    }
}
