//! ML-DSA-87 challenge-response authentication (`operator/auth.proto`).
//!
//! Wire sequence, both messages correlated by request id:
//!
//! 1. `AuthChallengeRequest { pubkey, bootstrap_token? }` → `AuthChallenge`
//! 2. sign `nonce ‖ timestamp_nanos (i64, big-endian)` under
//!    [`arbiter_crypto::authn::OPERATOR_CONTEXT`];
//!    `AuthChallengeSolution { signature }` → `AuthResult`.
//!
//! Server behaviour worth knowing (see
//! `arbiter-server/src/peers/operator/auth/state.rs`):
//! * An unregistered key **without** a bootstrap token is not answered with
//!   `AUTH_RESULT_INVALID_KEY`; the server just ends the stream, which surfaces
//!   as [`AuthError::Disconnected`] carrying [`DisconnectReason::StreamEnded`].
//! * With a bootstrap token the key check is skipped; the token is validated
//!   only after the signature, yielding `TOKEN_INVALID`.
//! * `AUTH_RESULT_BOOTSTRAP_REQUIRED` is defined in the proto but never sent.

use crate::{
    connect::BootstrapToken,
    error::{DisconnectReason, Error, ProtocolError},
    signer::{OperatorSigner, SignerError, SigningPurpose, SigningRequest},
    transport::Transport,
};
use arbiter_crypto::authn::{AuthChallenge, OPERATOR_CONTEXT};
use arbiter_proto::proto::operator::{
    auth::{
        self as proto_auth, AuthChallengeRequest, AuthChallengeSolution, AuthResult,
        request::Payload as AuthRequestPayload, response::Payload as AuthResponsePayload,
    },
    operator_request::Payload as RequestPayload,
    operator_response::Payload as ResponsePayload,
};
use tracing::{debug, warn};

/// Authentication failure. One variant per non-success `AuthResult`, plus the
/// ways the exchange itself can fail.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum AuthError {
    /// `AUTH_RESULT_UNSPECIFIED`.
    #[error("server returned an unspecified auth result")]
    Unspecified,
    /// `AUTH_RESULT_INVALID_KEY`: the public key is not registered.
    #[error("public key is not registered")]
    InvalidKey,
    /// `AUTH_RESULT_INVALID_SIGNATURE`: the challenge signature did not verify.
    #[error("challenge signature rejected")]
    InvalidSignature,
    /// `AUTH_RESULT_BOOTSTRAP_REQUIRED`: a bootstrap token is required.
    #[error("bootstrap token required")]
    BootstrapRequired,
    /// `AUTH_RESULT_TOKEN_INVALID`: the bootstrap token was wrong or consumed.
    #[error("bootstrap token invalid")]
    TokenInvalid,
    /// `AUTH_RESULT_INTERNAL`: server-side failure.
    #[error("server internal error during authentication")]
    Internal,
    /// The stream ended during authentication.
    #[error("disconnected during authentication: {0}")]
    Disconnected(DisconnectReason),
    /// The server's answer did not follow the protocol.
    #[error("protocol error during authentication: {0}")]
    Protocol(ProtocolError),
    /// The [`OperatorSigner`] failed.
    #[error("signer failed: {0}")]
    Signer(#[from] SignerError),
}

impl From<Error> for AuthError {
    fn from(error: Error) -> Self {
        match error {
            Error::Disconnected(reason) => Self::Disconnected(reason),
            Error::Protocol(protocol) => Self::Protocol(protocol),
            other => Self::Protocol(ProtocolError::invalid("auth", other.to_string())),
        }
    }
}

fn map_failure(code: i32) -> Result<AuthError, ProtocolError> {
    match AuthResult::try_from(code) {
        Ok(AuthResult::Unspecified) => Ok(AuthError::Unspecified),
        Ok(AuthResult::InvalidKey) => Ok(AuthError::InvalidKey),
        Ok(AuthResult::InvalidSignature) => Ok(AuthError::InvalidSignature),
        Ok(AuthResult::BootstrapRequired) => Ok(AuthError::BootstrapRequired),
        Ok(AuthResult::TokenInvalid) => Ok(AuthError::TokenInvalid),
        Ok(AuthResult::Internal) => Ok(AuthError::Internal),
        Ok(AuthResult::Success) => Err(ProtocolError::UnexpectedResponse {
            expected: "auth challenge",
        }),
        Err(_) => Err(ProtocolError::invalid(
            "AuthResult",
            format!("unknown value {code}"),
        )),
    }
}

const fn auth_payload(payload: AuthRequestPayload) -> RequestPayload {
    RequestPayload::Auth(proto_auth::Request {
        payload: Some(payload),
    })
}

fn expect_auth(response: ResponsePayload) -> Result<AuthResponsePayload, AuthError> {
    match response {
        ResponsePayload::Auth(proto_auth::Response {
            payload: Some(payload),
        }) => Ok(payload),
        ResponsePayload::Auth(_) => Err(AuthError::Protocol(ProtocolError::MissingField(
            "auth.Response.payload",
        ))),
        _ => Err(AuthError::Protocol(ProtocolError::UnexpectedResponse {
            expected: "auth response",
        })),
    }
}

pub(crate) async fn authenticate(
    transport: &Transport,
    signer: &dyn OperatorSigner,
    bootstrap_token: Option<&BootstrapToken>,
) -> Result<(), AuthError> {
    debug!(
        with_bootstrap_token = bootstrap_token.is_some(),
        "requesting operator auth challenge"
    );
    let response = transport
        .request(auth_payload(AuthRequestPayload::ChallengeRequest(
            AuthChallengeRequest {
                pubkey: signer.public_key().to_bytes(),
                bootstrap_token: bootstrap_token.map(BootstrapToken::to_wire),
            },
        )))
        .await?;

    let challenge = match expect_auth(response)? {
        AuthResponsePayload::Challenge(challenge) => challenge,
        AuthResponsePayload::Result(code) => {
            let error = map_failure(code).map_err(AuthError::Protocol)?;
            warn!(%error, "operator auth rejected before challenge");
            return Err(error);
        }
    };

    // The server encodes `timestamp_nanos_opt().cast_unsigned()`; reverse the
    // bit-cast exactly.
    let challenge =
        AuthChallenge::from_parts(&challenge.random, challenge.timestamp_nanos.cast_signed())
            .map_err(|e| {
                AuthError::Protocol(ProtocolError::invalid(
                    "AuthChallenge.random",
                    e.to_string(),
                ))
            })?;
    let message = challenge.format();

    let signature = signer
        .sign(SigningRequest {
            purpose: SigningPurpose::AuthChallenge,
            message: &message,
            context: OPERATOR_CONTEXT,
        })
        .await?;

    let response = transport
        .request(auth_payload(AuthRequestPayload::ChallengeSolution(
            AuthChallengeSolution {
                signature: signature.to_bytes(),
            },
        )))
        .await?;

    match expect_auth(response)? {
        AuthResponsePayload::Result(code) if code == i32::from(AuthResult::Success) => {
            debug!("operator authenticated");
            Ok(())
        }
        AuthResponsePayload::Result(code) => {
            let error = map_failure(code).map_err(AuthError::Protocol)?;
            warn!(%error, "operator auth rejected");
            Err(error)
        }
        AuthResponsePayload::Challenge(_) => {
            Err(AuthError::Protocol(ProtocolError::UnexpectedResponse {
                expected: "auth result",
            }))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_failure_code_maps_to_its_own_variant() {
        let cases = [
            (AuthResult::Unspecified, AuthError::Unspecified),
            (AuthResult::InvalidKey, AuthError::InvalidKey),
            (AuthResult::InvalidSignature, AuthError::InvalidSignature),
            (AuthResult::BootstrapRequired, AuthError::BootstrapRequired),
            (AuthResult::TokenInvalid, AuthError::TokenInvalid),
            (AuthResult::Internal, AuthError::Internal),
        ];
        for (code, expected) in cases {
            assert_eq!(
                map_failure(code.into()),
                Ok(expected),
                "mapping of {code:?}"
            );
        }
        assert!(
            map_failure(AuthResult::Success.into()).is_err(),
            "success is not a failure"
        );
        assert!(
            map_failure(999).is_err(),
            "unknown codes are protocol errors"
        );
    }
}
