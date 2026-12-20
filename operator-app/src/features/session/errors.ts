import type {
  AuthError,
  ConnectionError,
  ConnectionStage,
  EvmErrorCode,
  KeyStoreError,
  KeyStoreKind,
  Platform,
  SdkClientErrorCode,
  ServerEndpoint,
  ServerError,
  UrlError,
  VaultState,
} from '@/bindings';
import { type AppError, appErrorOf } from '@/lib/ipc';

/**
 * The one place that turns typed errors into copy. Every screen uses these;
 * never render an `AppError` (or its JSON) directly.
 *
 * `title` is a short statement of what happened, `message` one plain sentence
 * on what to do. `detail` is optional diagnostic text from Rust or the server
 * (never secrets): show it in the data face, secondary.
 */
export interface ErrorCopy {
  title: string;
  message: string;
  detail?: string;
}

/**
 * Copy for a value outside the generated types (a newer daemon, or a
 * malformed IPC value). The `switch`es below stay exhaustive for the compiler
 * and ESLint; this only keeps the UI from rendering `undefined` at runtime.
 */
function unknownErrorCopy(value: unknown): ErrorCopy {
  let detail: string | undefined;
  try {
    detail = JSON.stringify(value);
  } catch {
    detail = undefined;
  }
  return {
    title: 'Something went wrong in Arbiter',
    message: 'Try again. If it keeps failing, restart the app.',
    ...(detail === undefined ? {} : { detail }),
  };
}

/** `host:port` of an endpoint. */
export function endpointLabel(endpoint: Pick<ServerEndpoint, 'host' | 'port'>): string {
  return `${endpoint.host}:${String(endpoint.port)}`;
}

/** Human name of a key store backend. */
export function keyStoreLabel(kind: KeyStoreKind): string {
  switch (kind) {
    case 'OsKeychain':
      return 'macOS Keychain';
    case 'SecretService':
      return 'Secret Service';
    case 'WindowsCredentialManager':
      return 'Windows Credential Manager';
    case 'AndroidKeystore':
      return 'Android Keystore';
    case 'IosKeychain':
      return 'iOS Keychain';
    case 'DevFile':
      return 'Dev key store (file)';
  }
}

/** Human name of a platform. */
export function platformLabel(platform: Platform): string {
  switch (platform) {
    case 'Linux':
      return 'Linux';
    case 'Macos':
      return 'macOS';
    case 'Windows':
      return 'Windows';
    case 'Android':
      return 'Android';
    case 'Ios':
      return 'iOS';
  }
}

/** Short label for a vault state. */
export function vaultStateLabel(vault: VaultState): string {
  switch (vault.type) {
    case 'Unbootstrapped':
      return 'Not set up';
    case 'Sealed':
      return 'Sealed';
    case 'Unsealed':
      return 'Unsealed';
    case 'Error':
      return 'Vault error';
    default:
      return 'Unknown'; // unreachable for the generated types
  }
}

/** One distinct message per `AuthResult` the server can send. */
export function describeAuthError(error: AuthError): ErrorCopy {
  switch (error.type) {
    case 'InvalidKey':
      return {
        title: "This server doesn't know this operator key",
        message: 'Use an Arbiter URL with a bootstrap token, or ask an existing operator to add this key.',
      };
    case 'InvalidSignature':
      return {
        title: 'Signature rejected',
        message: "The server rejected this device's signature. Check that the key store holds the right key.",
      };
    case 'BootstrapRequired':
      return {
        title: 'Bootstrap token needed',
        message: 'Paste the Arbiter URL the server printed on its first run.',
      };
    case 'TokenInvalid':
      return {
        title: 'Bootstrap token rejected',
        message: 'It may already have been used. Ask for a fresh Arbiter URL.',
      };
    case 'Internal':
      return {
        title: 'The server failed during sign-in',
        message: 'Try again. If it keeps failing, check the server log.',
      };
    case 'Unspecified':
      return {
        title: 'Unknown sign-in result',
        message: 'The server answered with a result this version of Arbiter does not know.',
        detail: `AuthResult ${String(error.raw)}`,
      };
    default:
      return unknownErrorCopy(error satisfies never);
  }
}

/** Key store failures; `platform` refines the setup hint where it helps. */
export function describeKeyStoreError(error: KeyStoreError, platform?: Platform): ErrorCopy {
  switch (error.type) {
    case 'Unavailable':
      return {
        title: 'No system key store available',
        message:
          platform === 'Linux' || platform === undefined
            ? 'Install and unlock GNOME Keyring, KWallet or KeePassXC (Secret Service), then try again.'
            : 'The system key store could not be opened. Unlock it and try again.',
        detail: error.detail,
      };
    case 'AccessDenied':
      return {
        title: 'Key store access denied',
        message: 'The key store is locked or access was refused. Unlock it and try again.',
      };
    case 'BiometricCancelled':
      return { title: 'Unlock cancelled', message: 'Unlock the operator key to continue.' };
    case 'BiometricUnavailable':
      return {
        title: 'Biometric unlock unavailable',
        message: 'Set up fingerprint or face unlock on this device, then try again.',
      };
    case 'Corrupt':
      return {
        title: 'Key store entry is damaged',
        message: 'An entry Arbiter needs cannot be read.',
        detail: error.entry,
      };
    case 'TooLarge':
      return {
        title: 'Key store entry too large',
        message: 'The system key store refused to save this entry.',
        detail: error.entry,
      };
    default:
      return unknownErrorCopy(error satisfies never);
  }
}

function stageLabel(stage: ConnectionStage): string {
  switch (stage) {
    case 'Connecting':
      return 'while connecting';
    case 'Authenticating':
      return 'during sign-in';
    case 'VaultGate':
      return 'while the vault was locked';
    case 'Session':
      return 'during the session';
    default:
      return 'unexpectedly'; // unreachable for the generated types
  }
}

/** Why connecting failed or the connection ended. */
export function describeConnectionError(error: ConnectionError, server?: ServerEndpoint | null): ErrorCopy {
  const where = server === undefined || server === null ? 'the server' : endpointLabel(server);
  switch (error.type) {
    case 'Unreachable':
      return {
        title: `Can't reach ${where}`,
        message: 'Check that the server is running and reachable from this device.',
        detail: error.detail,
      };
    case 'Tls':
      return {
        title: 'Certificate mismatch',
        message:
          "The server isn't presenting the certificate from your Arbiter URL. Don't continue unless you expected a new server.",
        detail: error.detail,
      };
    case 'Auth':
      return describeAuthError(error.error);
    case 'StreamClosed': {
      const status = error.status ?? null;
      const detail = status === null ? undefined : `${status.code}: ${status.message}`;
      const base: ErrorCopy =
        error.stage === 'Authenticating'
          ? {
              title: 'The server closed the connection during sign-in',
              message:
                'This usually means the server does not know this operator key. Use an Arbiter URL with a bootstrap token.',
            }
          : {
              title: 'Connection lost',
              message: `The server closed the connection ${stageLabel(error.stage)}.`,
            };
      return detail === undefined ? base : { ...base, detail };
    }
    case 'Timeout':
      return {
        title: "The server didn't answer in time",
        message: `No answer ${stageLabel(error.stage)}. Check the server and try again.`,
      };
    case 'Protocol':
      return {
        title: 'Unexpected answer from the server',
        message: 'The server and this app may be different versions.',
        detail: error.detail,
      };
    case 'KeyStore': {
      const inner = describeKeyStoreError(error.error);
      return error.error.type === 'BiometricCancelled' ? inner : { ...inner, title: "Can't read the operator key" };
    }
    default:
      return unknownErrorCopy(error satisfies never);
  }
}

/** Plain field message for a rejected `arbiter://` URL. */
export function describeUrlError(reason: UrlError): string {
  switch (reason) {
    case 'InvalidScheme':
      return 'Not an Arbiter URL. It must start with arbiter://';
    case 'MissingHost':
      return 'The URL has no host.';
    case 'MissingPort':
      return 'The URL has no port.';
    case 'MissingCert':
      return 'The URL has no cert parameter.';
    case 'InvalidCertBase64':
      return 'The certificate in the URL is damaged (not base64url).';
    case 'InvalidCertificate':
      return 'The certificate in the URL is not a usable CA certificate.';
    default:
      return 'The URL could not be read.'; // unreachable for the generated types
  }
}

const SERVER_FAILED: ErrorCopy = {
  title: 'The server failed',
  message: 'Try again. If it keeps failing, check the server log.',
};
const SERVER_UNKNOWN: ErrorCopy = { title: 'The server reported an unknown error', message: 'Try again.' };

function describeEvmError(code: EvmErrorCode): ErrorCopy {
  switch (code) {
    case 'VaultSealed':
      return { title: 'The vault was sealed', message: 'Unseal it and try again.' };
    case 'Internal':
      return SERVER_FAILED;
    case 'Unspecified':
      return SERVER_UNKNOWN;
    default:
      return unknownErrorCopy(code satisfies never);
  }
}

function describeSdkClientError(code: SdkClientErrorCode): ErrorCopy {
  switch (code) {
    case 'AlreadyExists':
      return { title: 'Already exists', message: 'The server already has this entry.' };
    case 'NotFound':
      return { title: 'Not found', message: 'The server has no such SDK client. Refresh and try again.' };
    case 'HasRelatedData':
      return { title: 'Still in use', message: 'This SDK client still has grants or a transaction history.' };
    case 'Internal':
      return SERVER_FAILED;
    case 'Unspecified':
      return SERVER_UNKNOWN;
    default:
      return unknownErrorCopy(code satisfies never);
  }
}

/** Domain errors carried in server responses. */
export function describeServerError(error: ServerError): ErrorCopy {
  switch (error.type) {
    case 'Evm':
      return describeEvmError(error.code);
    case 'SdkClient':
      return describeSdkClientError(error.code);
    default:
      return unknownErrorCopy(error satisfies never);
  }
}

/** Copy for every `AppError` variant. */
export function describeAppError(error: AppError): ErrorCopy {
  switch (error.type) {
    case 'NotConfigured':
      return error.missing === 'Identity'
        ? { title: 'No operator key', message: 'Create an operator key for this device first.' }
        : { title: 'No server configured', message: 'Add the Arbiter URL of your server first.' };
    case 'NotConnected':
      return { title: 'Not connected', message: 'Connect to the server and try again.' };
    case 'VaultGated':
      return {
        title: 'The vault is not unsealed',
        message: `The vault is ${vaultStateLabel(error.vault).toLowerCase()}. Unseal it, then try again.`,
      };
    case 'VaultAlreadyUnsealed':
      return { title: 'The vault is already unsealed', message: 'Nothing to do.' };
    case 'NotSupportedByServer':
      return {
        title: 'Not supported by this server yet',
        message: 'The server does not implement this request. Nothing was sent.',
        detail: error.request,
      };
    case 'Validation':
      return { title: 'Check this value', message: error.message, detail: error.field };
    case 'InvalidArbiterUrl':
      return { title: 'Invalid Arbiter URL', message: describeUrlError(error.reason) };
    case 'Identity':
      return error.error === 'Missing'
        ? { title: 'No operator key', message: 'Create an operator key for this device first.' }
        : { title: 'This device already has an operator key', message: 'Arbiter keeps one key per device.' };
    case 'KeyStore':
      return describeKeyStoreError(error.error);
    case 'Connection':
      return describeConnectionError(error.error);
    case 'Server':
      return describeServerError(error.error);
    case 'CalloutNotPending':
      return {
        title: 'Request no longer pending',
        message: 'It was answered, withdrawn, or dropped with the connection.',
      };
    case 'Timeout':
      return { title: "The server didn't answer in time", message: 'Check the connection and try again.' };
    case 'Protocol':
      return {
        title: 'Unexpected answer from the server',
        message: 'The server and this app may be different versions.',
        detail: error.detail,
      };
    case 'Internal':
      return { title: 'Something went wrong in Arbiter', message: 'Try again.', detail: error.message };
    default:
      return unknownErrorCopy(error satisfies never);
  }
}

/**
 * Copy for any thrown value: a `CommandError` (from `unwrap`) is described
 * by its `AppError`; anything else (IPC broken, not running in Tauri) gets a
 * generic message.
 */
export function describeError(error: unknown): ErrorCopy {
  const appError = appErrorOf(error);
  if (appError !== null) return describeAppError(appError);
  return {
    title: 'Something went wrong in Arbiter',
    message: 'Try again. If it keeps failing, restart the app.',
    ...(error instanceof Error && error.message !== '' ? { detail: error.message } : {}),
  };
}
