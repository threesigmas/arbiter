import type { AppError_Serialize, ChainId, SdkClientId, WalletAccessId } from '@/bindings';

/**
 * Shared glue between the generated `commands.*` and TanStack Query.
 *
 * Generated commands resolve to `{ status: "ok", data } | { status: "error", error }`.
 * Query and mutation functions want a thrown error instead, so `unwrap` turns the
 * error arm into a `CommandError` that keeps the typed `AppError` for the UI to
 * switch on.
 */

export type AppError = AppError_Serialize;

export type CommandResult<T> = { status: 'ok'; data: T } | { status: 'error'; error: AppError };

/**
 * Whether a command's error arm really is a serialized `AppError` (an object
 * with a string `type`). The generated `typedError` puts *every* non-`Error`
 * rejection into the error arm, including the plain strings Tauri rejects with
 * for ACL denials, unknown commands and argument-deserialization failures.
 */
export function isAppError(value: unknown): value is AppError {
  return typeof value === 'object' && value !== null && 'type' in value && typeof value.type === 'string';
}

/** `value` if it is an `AppError`, otherwise an `Internal` one describing it. */
export function toAppError(value: unknown): AppError {
  if (isAppError(value)) return value;
  let message: string;
  if (typeof value === 'string') message = value;
  else if (value instanceof Error) message = value.message;
  else {
    // `JSON.stringify` returns `undefined` for `undefined` and throws on cycles.
    let json: string | undefined;
    try {
      json = JSON.stringify(value);
    } catch {
      json = undefined;
    }
    message = json ?? String(value);
  }
  return { type: 'Internal', message: message === '' ? 'IPC call rejected' : message };
}

export class CommandError extends Error {
  readonly appError: AppError;

  /** `error` is a command's error arm; anything not shaped like an `AppError` becomes `Internal`. */
  constructor(error: unknown) {
    const appError = toAppError(error);
    super(appError.type);
    this.name = 'CommandError';
    this.appError = appError;
  }
}

/** Awaits a generated command and throws `CommandError` on its error arm. */
export async function unwrap<T>(result: Promise<CommandResult<T>>): Promise<T> {
  const settled = await result;
  if (settled.status === 'error') {
    throw new CommandError(settled.error);
  }
  return settled.data;
}

/** The typed `AppError` behind a thrown value, or `null` when it is something else. */
export function appErrorOf(error: unknown): AppError | null {
  return error instanceof CommandError ? error.appError : null;
}

/**
 * Query keys. Every query and every event handler uses these, so a Tauri event
 * can invalidate or update exactly the cache entries it affects.
 */
export const queryKeys = {
  appInfo: ['app', 'info'] as const,
  identity: ['identity'] as const,
  server: ['server'] as const,
  connection: ['connection'] as const,
  vault: ['vault'] as const,
  callouts: ['callouts'] as const,
  sdkClients: ['sdk-clients'] as const,
  walletAccess: ['wallet-access'] as const,
  evmWallets: ['evm', 'wallets'] as const,
  evmGrantsAll: ['evm', 'grants'] as const,
  evmGrants: (walletAccessId: WalletAccessId | null) => ['evm', 'grants', walletAccessId] as const,
  knownTokens: (chainId: ChainId | null) => ['evm', 'known-tokens', chainId] as const,
  sdkClient: (clientId: SdkClientId) => ['sdk-clients', clientId] as const,
} as const;

/** Keys that hold server data and must be dropped when the session is lost. */
export const sessionQueryKeys = [
  queryKeys.vault,
  queryKeys.callouts,
  queryKeys.sdkClients,
  queryKeys.walletAccess,
  queryKeys.evmWallets,
  queryKeys.evmGrantsAll,
] as const;
