import { queryOptions, useQuery } from '@tanstack/react-query';

import { type ConnectionState_Serialize, commands, type VaultState } from '@/bindings';
import { queryKeys, unwrap } from '@/lib/ipc';

/**
 * Query options and hooks for the session-level state the shell owns:
 * connection, vault, identity, server, callouts, app info.
 *
 * Connection, vault and callouts are kept current by the event bridge
 * (`SessionEventBridge`), so they never go stale on their own. Identity and
 * server change only through this app's own mutations, which invalidate them.
 */

export const connectionQuery = queryOptions({
  queryKey: queryKeys.connection,
  queryFn: () => unwrap(commands.connectionState()),
  staleTime: Infinity,
});

export const identityQuery = queryOptions({
  queryKey: queryKeys.identity,
  queryFn: () => unwrap(commands.identityStatus()),
  staleTime: Infinity,
});

export const serverQuery = queryOptions({
  queryKey: queryKeys.server,
  queryFn: () => unwrap(commands.serverInfo()),
  staleTime: Infinity,
});

export const appInfoQuery = queryOptions({
  queryKey: queryKeys.appInfo,
  queryFn: () => unwrap(commands.appInfo()),
  staleTime: Infinity,
});

export const vaultQuery = queryOptions({
  queryKey: queryKeys.vault,
  queryFn: () => unwrap(commands.vaultState()),
  staleTime: Infinity,
});

export const calloutsQuery = queryOptions({
  queryKey: queryKeys.callouts,
  queryFn: () => unwrap(commands.calloutsList()),
  staleTime: Infinity,
});

/** True when the connection is authenticated and the vault unsealed (full session). */
export function isSessionReady(state: ConnectionState_Serialize | undefined): boolean {
  return state?.type === 'Connected' && state.phase.type === 'Ready';
}

/**
 * The vault state implied by a connection state, when it implies one:
 * `Connected{VaultGate{vault}}` → `vault`, `Connected{Ready}` → `Unsealed`.
 */
export function vaultFromConnection(state: ConnectionState_Serialize | undefined): VaultState | undefined {
  if (state?.type !== 'Connected') return undefined;
  switch (state.phase.type) {
    case 'Ready':
      return { type: 'Unsealed' };
    case 'VaultGate':
      return state.phase.vault;
  }
}

/**
 * A connection state in which the supervisor is already working on getting
 * back: connecting, authenticating, or an error with an automatic retry
 * scheduled. Screens may stay put (showing "Reconnecting") instead of
 * routing away.
 */
export function isTransientConnection(state: ConnectionState_Serialize | undefined): boolean {
  if (state === undefined) return false;
  switch (state.type) {
    case 'Connecting':
    case 'Authenticating':
      return true;
    case 'Error':
      return state.retry !== null;
    case 'NotConfigured':
    case 'Disconnected':
    case 'Connected':
      return false;
  }
}

export function useConnectionState() {
  return useQuery(connectionQuery);
}

export function useIdentity() {
  return useQuery(identityQuery);
}

export function useServerInfo() {
  return useQuery(serverQuery);
}

export function useAppInfo() {
  return useQuery(appInfoQuery);
}

/** Vault state; only queried while connected (gate or session). */
export function useVaultState() {
  const connection = useConnectionState();
  return useQuery({ ...vaultQuery, enabled: connection.data?.type === 'Connected' });
}

/** Pending callouts, oldest first (held by the shell; no wire traffic). */
export function useCallouts() {
  return useQuery(calloutsQuery);
}

/**
 * Whether the full session is up. Dashboard queries use this as `enabled`
 * (session queries run only in `Connected{Ready}`).
 */
export function useSessionReady(): boolean {
  return isSessionReady(useConnectionState().data);
}
