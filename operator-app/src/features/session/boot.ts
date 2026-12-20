import type { QueryClient } from '@tanstack/react-query';
import { redirect, useNavigate } from '@tanstack/react-router';
import { useEffect } from 'react';

import type { ConnectionState_Serialize, IdentityStatus, ServerInfo, SetupStep, VaultState } from '@/bindings';

import {
  connectionQuery,
  identityQuery,
  isTransientConnection,
  serverQuery,
  useConnectionState,
  useIdentity,
  useServerInfo,
} from './queries';

/**
 * Route resolution. One function, `resolveBootTarget`, maps the
 * typed identity / server / connection state to the screen the operator
 * should be on; every guard uses it.
 */

export interface BootState {
  identity: IdentityStatus;
  server: ServerInfo | null;
  connection: ConnectionState_Serialize;
}

/** Default landing page of a ready session. */
export const READY_PATH = '/wallets';

export type BootTarget =
  | '/onboarding'
  | '/onboarding/server'
  | '/connect'
  | '/vault/bootstrap'
  | '/vault/unseal'
  | '/vault/status'
  | typeof READY_PATH;

function targetForVault(vault: VaultState): BootTarget {
  switch (vault.type) {
    case 'Unbootstrapped':
      return '/vault/bootstrap';
    case 'Sealed':
      return '/vault/unseal';
    case 'Error':
      return '/vault/status';
    case 'Unsealed':
      // Polling saw `Unsealed` before the phase moved: the shell promotes
      // the session next; treat it as ready.
      return READY_PATH;
  }
}

function targetForSetup(missing: SetupStep): BootTarget {
  switch (missing) {
    case 'Identity':
      return '/onboarding';
    case 'Server':
      return '/onboarding/server';
  }
}

export function resolveBootTarget({ identity, server, connection }: BootState): BootTarget {
  if (identity.type === 'Missing') return '/onboarding';
  if (server === null) return '/onboarding/server';
  switch (connection.type) {
    case 'NotConfigured':
      // The shell's view wins if the caches are behind.
      return targetForSetup(connection.missing);
    case 'Disconnected':
    case 'Connecting':
    case 'Authenticating':
    case 'Error':
      return '/connect';
    case 'Connected':
      switch (connection.phase.type) {
        case 'Ready':
          return READY_PATH;
        case 'VaultGate':
          return targetForVault(connection.phase.vault);
      }
  }
}

/** Which targets a guarded route accepts. */
export type BootAllow = (target: BootTarget) => boolean;

export const allow = {
  onboardingWelcome: (t: BootTarget) => t === '/onboarding',
  /** Needs an identity; anything else is fine (also used to change the server). */
  hasIdentity: (t: BootTarget) => t !== '/onboarding',
  connect: (t: BootTarget) => t === '/connect',
  unseal: (t: BootTarget) => t === '/vault/unseal',
  bootstrap: (t: BootTarget) => t === '/vault/bootstrap',
  vaultStatus: (t: BootTarget) => t === '/vault/status',
  ready: (t: BootTarget) => t === READY_PATH,
} satisfies Record<string, BootAllow>;

export type BootLoad = { ok: true; state: BootState } | { ok: false; error: unknown };

/** Reads (or fetches) the three inputs of `resolveBootTarget`. */
export async function loadBootState(queryClient: QueryClient): Promise<BootLoad> {
  try {
    const [identity, server, connection] = await Promise.all([
      queryClient.query(identityQuery),
      queryClient.query(serverQuery),
      queryClient.query(connectionQuery),
    ]);
    return { ok: true, state: { identity, server, connection } };
  } catch (error) {
    return { ok: false, error };
  }
}

/**
 * `beforeLoad` guard: redirects to the resolved target unless `accept` takes
 * it (or, with `tolerateReconnect`, the supervisor is reconnecting by itself).
 * If the state cannot be read, goes to `/`, which explains the failure.
 */
export async function guardRoute(
  queryClient: QueryClient,
  accept: BootAllow,
  { tolerateReconnect = false }: BootGuardOptions = {},
): Promise<void> {
  const load = await loadBootState(queryClient);
  if (!load.ok) {
    // eslint-disable-next-line @typescript-eslint/only-throw-error -- TanStack Router's redirect() is meant to be thrown
    throw redirect({ to: '/' });
  }
  const target = resolveBootTarget(load.state);
  if (tolerateReconnect && isTransientConnection(load.state.connection)) return;
  if (!accept(target)) {
    // eslint-disable-next-line @typescript-eslint/only-throw-error -- TanStack Router's redirect() is meant to be thrown
    throw redirect({ to: target });
  }
}

/** The live boot state from the cache, or undefined while any part is loading/failed. */
export function useBootState(): BootState | undefined {
  const identity = useIdentity().data;
  const server = useServerInfo().data;
  const connection = useConnectionState().data;
  if (identity === undefined || server === undefined || connection === undefined) return undefined;
  return { identity, server, connection };
}

export interface BootGuardOptions {
  /**
   * Stay on this screen while the supervisor is reconnecting by itself
   * (`Connecting`, `Authenticating`, `Error` with a retry scheduled).
   */
  tolerateReconnect?: boolean;
}

/**
 * Reactive half of a guard: when events move the state so that this screen
 * no longer applies, navigate to the resolved target. Returns the target.
 */
export function useBootGuard(accept: BootAllow, { tolerateReconnect = false }: BootGuardOptions = {}): BootTarget | undefined {
  const state = useBootState();
  const navigate = useNavigate();
  const target = state === undefined ? undefined : resolveBootTarget(state);
  const tolerated = tolerateReconnect && isTransientConnection(state?.connection);
  const leave = target !== undefined && !accept(target) && !tolerated;
  useEffect(() => {
    if (leave) void navigate({ to: target, replace: true });
  }, [leave, target, navigate]);
  return target;
}
