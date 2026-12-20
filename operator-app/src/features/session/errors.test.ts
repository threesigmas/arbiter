import { describe, expect, it } from 'vitest';

import type { AuthError, ConnectionError, KeyStoreError, ServerError, UrlError } from '@/bindings';
import { type AppError, appErrorOf, CommandError, type CommandResult, unwrap } from '@/lib/ipc';
import { endpoint } from '@/test/session-fixtures';

import {
  describeAppError,
  describeAuthError,
  describeConnectionError,
  describeError,
  describeKeyStoreError,
  describeServerError,
  describeUrlError,
  type ErrorCopy,
} from './errors';

const AUTH: AuthError[] = [
  { type: 'InvalidKey' },
  { type: 'InvalidSignature' },
  { type: 'BootstrapRequired' },
  { type: 'TokenInvalid' },
  { type: 'Internal' },
  { type: 'Unspecified', raw: 0 },
];

const KEYSTORE: KeyStoreError[] = [
  { type: 'Unavailable', detail: 'no provider' },
  { type: 'AccessDenied' },
  { type: 'BiometricCancelled' },
  { type: 'BiometricUnavailable' },
  { type: 'Corrupt', entry: 'server-v1' },
  { type: 'TooLarge', entry: 'server-v1' },
];

const CONNECTION: ConnectionError[] = [
  { type: 'Unreachable', detail: 'refused' },
  { type: 'Tls', detail: 'unknown issuer' },
  ...AUTH.map((error) => ({ type: 'Auth' as const, error })),
  { type: 'StreamClosed', stage: 'Authenticating', status: null },
  {
    type: 'StreamClosed',
    stage: 'VaultGate',
    status: { code: 'PermissionDenied', message: 'Only vault operations are permitted before unsealing' },
  },
  { type: 'Timeout', stage: 'Connecting' },
  { type: 'Protocol', detail: 'bad frame' },
  ...KEYSTORE.map((error) => ({ type: 'KeyStore' as const, error })),
];

const URL_ERRORS: UrlError[] = [
  'InvalidScheme',
  'MissingHost',
  'MissingPort',
  'MissingCert',
  'InvalidCertBase64',
  'InvalidCertificate',
];

const SERVER: ServerError[] = [
  { type: 'Evm', code: 'VaultSealed' },
  { type: 'Evm', code: 'Internal' },
  { type: 'Evm', code: 'Unspecified' },
  { type: 'SdkClient', code: 'AlreadyExists' },
  { type: 'SdkClient', code: 'NotFound' },
  { type: 'SdkClient', code: 'HasRelatedData' },
  { type: 'SdkClient', code: 'Internal' },
  { type: 'SdkClient', code: 'Unspecified' },
];

/** One value of every `AppError` variant (and sub-variant where copy differs). */
const APP_ERRORS: AppError[] = [
  { type: 'NotConfigured', missing: 'Identity' },
  { type: 'NotConfigured', missing: 'Server' },
  { type: 'NotConnected' },
  { type: 'VaultGated', vault: { type: 'Sealed' } },
  { type: 'VaultAlreadyUnsealed' },
  { type: 'NotSupportedByServer', request: 'sdk_client.revoke' },
  { type: 'Validation', field: 'shared.chain_id', message: 'must be a positive integer' },
  ...URL_ERRORS.map((reason) => ({ type: 'InvalidArbiterUrl' as const, reason })),
  { type: 'Identity', error: 'Missing' },
  { type: 'Identity', error: 'AlreadyExists' },
  ...KEYSTORE.map((error) => ({ type: 'KeyStore' as const, error })),
  ...CONNECTION.map((error) => ({ type: 'Connection' as const, error: error as Extract<AppError, { type: 'Connection' }>['error'] })),
  ...SERVER.map((error) => ({ type: 'Server' as const, error })),
  { type: 'CalloutNotPending', id: 'ff'.repeat(32) },
  { type: 'Timeout' },
  { type: 'Protocol', detail: 'x' },
  { type: 'Internal', message: 'x' },
];

function expectPlain(copy: ErrorCopy) {
  expect(copy.title.length).toBeGreaterThan(0);
  expect(copy.message.length).toBeGreaterThan(0);
  // Voice: no exclamation marks, no raw JSON.
  expect(copy.title + copy.message).not.toMatch(/[!{}]/);
}

describe('describeAuthError', () => {
  it('has exactly one distinct title and message per AuthResult variant', () => {
    const copies = AUTH.map(describeAuthError);
    copies.forEach(expectPlain);
    expect(new Set(copies.map((c) => c.title)).size).toBe(AUTH.length);
    expect(new Set(copies.map((c) => c.message)).size).toBe(AUTH.length);
  });

  it('mentions the bootstrap token for an unknown key', () => {
    expect(describeAuthError({ type: 'InvalidKey' }).message).toMatch(/bootstrap token/);
  });
});

describe('describeConnectionError', () => {
  it('covers every variant with plain copy', () => {
    CONNECTION.forEach((e) => {
      expectPlain(describeConnectionError(e, endpoint));
    });
  });

  it('explains a pinned-CA mismatch plainly', () => {
    const copy = describeConnectionError({ type: 'Tls', detail: 'invalid peer certificate: UnknownIssuer' });
    expect(copy.title).toBe('Certificate mismatch');
    expect(copy.message).toMatch(/certificate from your Arbiter URL/);
    expect(copy.detail).toBe('invalid peer certificate: UnknownIssuer');
  });

  it('names the server and passes the gRPC status through as detail', () => {
    expect(describeConnectionError({ type: 'Unreachable', detail: 'refused' }, endpoint).title).toBe("Can't reach 127.0.0.1:50051");
    const closed = describeConnectionError({
      type: 'StreamClosed',
      stage: 'VaultGate',
      status: { code: 'PermissionDenied', message: 'Only vault operations are permitted before unsealing' },
    });
    expect(closed.detail).toBe('PermissionDenied: Only vault operations are permitted before unsealing');
  });

  it('uses the auth copy for auth errors', () => {
    expect(describeConnectionError({ type: 'Auth', error: { type: 'TokenInvalid' } })).toEqual(
      describeAuthError({ type: 'TokenInvalid' }),
    );
  });
});

describe('describeKeyStoreError / describeServerError / describeUrlError', () => {
  it('gives distinct copy per key store failure', () => {
    const copies = KEYSTORE.map((e) => describeKeyStoreError(e));
    copies.forEach(expectPlain);
    expect(new Set(copies.map((c) => c.title)).size).toBe(KEYSTORE.length);
  });

  it('gives distinct field messages per URL error', () => {
    const messages = URL_ERRORS.map(describeUrlError);
    expect(new Set(messages).size).toBe(URL_ERRORS.length);
    expect(describeUrlError('InvalidScheme')).toMatch(/arbiter:\/\//);
  });

  it('covers every server error code', () => {
    SERVER.forEach((e) => {
      expectPlain(describeServerError(e));
    });
  });
});

describe('describeAppError', () => {
  it('covers every variant with plain copy', () => {
    APP_ERRORS.forEach((e) => {
      expectPlain(describeAppError(e));
    });
  });

  it('never leaks the variant name as the only copy', () => {
    for (const e of APP_ERRORS) expect(describeAppError(e).title).not.toBe(e.type);
  });
});

describe('describeError', () => {
  it('unwraps CommandError and falls back for anything else', () => {
    expect(describeError(new CommandError({ type: 'NotConnected' }))).toEqual(describeAppError({ type: 'NotConnected' }));
    const fallback = describeError(new Error('IPC broken'));
    expectPlain(fallback);
    expect(fallback.detail).toBe('IPC broken');
    expectPlain(describeError('weird'));
  });
});

describe('non-AppError rejections', () => {
  // `typedError` puts any non-`Error` rejection in the error arm; Tauri
  // rejects with plain strings for ACL denials, unknown commands and argument
  // deserialization failures.
  const rejected = (error: unknown) =>
    Promise.resolve({ status: 'error', error } as unknown as CommandResult<null>);

  it('turns a string rejection into a well-formed Internal AppError', async () => {
    const thrown: unknown = await unwrap(rejected('Command server_save not allowed by ACL')).catch((e: unknown) => e);
    expect(thrown).toBeInstanceOf(CommandError);
    expect(appErrorOf(thrown)).toEqual({ type: 'Internal', message: 'Command server_save not allowed by ACL' });
    const copy = describeError(thrown);
    expectPlain(copy);
    expect(copy.detail).toBe('Command server_save not allowed by ACL');
  });

  it('normalizes other shapes too', () => {
    for (const raw of [undefined, null, 42, { kind: 'x' }, { type: 7 }, '']) {
      const appError = new CommandError(raw).appError;
      expect(appError.type).toBe('Internal');
      expectPlain(describeAppError(appError));
    }
    expect(new CommandError({ type: 'NotConnected' }).appError).toEqual({ type: 'NotConnected' });
  });

  it('describes variants outside the generated types without crashing', () => {
    const unknownApp = { type: 'FromTheFuture' } as unknown as AppError;
    expectPlain(describeAppError(unknownApp));
    expectPlain(describeConnectionError({ type: 'Nope' } as unknown as ConnectionError));
    expectPlain(describeAuthError({ type: 'Nope' } as unknown as AuthError));
    expectPlain(describeKeyStoreError({ type: 'Nope' } as unknown as KeyStoreError));
    expectPlain(describeServerError({ type: 'Evm', code: 'Nope' } as unknown as ServerError));
    expect(describeUrlError('Nope' as unknown as UrlError).length).toBeGreaterThan(0);
    expectPlain(describeError(new CommandError(unknownApp)));
    expectPlain(describeAppError({ type: 'VaultGated', vault: { type: 'Nope' } } as unknown as AppError));
  });
});
