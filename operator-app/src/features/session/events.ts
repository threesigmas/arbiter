import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import {
  type Callout_Serialize,
  type CalloutRemoved,
  type ConnectionState_Serialize,
  events,
  type VaultState,
} from '@/bindings';
import { queryKeys, sessionQueryKeys } from '@/lib/ipc';
import { log } from '@/lib/log';

import { isSessionReady, vaultFromConnection } from './queries';

const eventLog = log.child('events');

/**
 * The one bridge from Tauri events to the TanStack Query cache.
 * Handlers only touch the cache; screens react to the cache.
 */

/** A callout left the pending list, with the callout as it was (if it was cached). */
export interface CalloutRemoval extends CalloutRemoved {
  callout: Callout_Serialize | undefined;
}

type RemovalListener = (removal: CalloutRemoval) => void;
const removalListeners = new Set<RemovalListener>();

/**
 * Subscribe to callout removals (the callout modal uses it to say why a
 * request disappeared). Fed by the event bridge; no Tauri listener of its own.
 */
export function subscribeCalloutRemovals(listener: RemovalListener): () => void {
  removalListeners.add(listener);
  return () => {
    removalListeners.delete(listener);
  };
}

function dropSessionData(queryClient: QueryClient): void {
  for (const queryKey of sessionQueryKeys) {
    void queryClient.cancelQueries({ queryKey });
    queryClient.removeQueries({ queryKey });
  }
}

/** `connectionStateChanged`: set the cache; drop session data when the session is lost. */
export function applyConnectionState(queryClient: QueryClient, next: ConnectionState_Serialize): void {
  const previous = queryClient.getQueryData<ConnectionState_Serialize>(queryKeys.connection);
  queryClient.setQueryData(queryKeys.connection, next);

  const wasReady = isSessionReady(previous);
  const isReady = isSessionReady(next);
  const wasConnected = previous?.type === 'Connected';
  const isConnected = next.type === 'Connected';

  // Session lost: the connection ended, or the vault was resealed.
  if ((wasConnected && !isConnected) || (wasReady && !isReady)) {
    dropSessionData(queryClient);
  }

  const vault = vaultFromConnection(next);
  if (vault !== undefined) queryClient.setQueryData(queryKeys.vault, vault);

  if (isReady && !wasReady) {
    for (const queryKey of sessionQueryKeys) {
      if (queryKey === queryKeys.vault) continue;
      void queryClient.invalidateQueries({ queryKey });
    }
  }

  // Onboarding state changed underneath us (e.g. forgotten server).
  if (next.type === 'NotConfigured') {
    void queryClient.invalidateQueries({ queryKey: queryKeys.identity });
    void queryClient.invalidateQueries({ queryKey: queryKeys.server });
  }
}

/** `vaultStateChanged`: set the cache. */
export function applyVaultState(queryClient: QueryClient, vault: VaultState): void {
  queryClient.setQueryData(queryKeys.vault, vault);
}

/** `calloutAdded`: append (once) to the pending list. */
export function applyCalloutAdded(queryClient: QueryClient, callout: Callout_Serialize): void {
  const current = queryClient.getQueryData<Callout_Serialize[]>(queryKeys.callouts);
  if (current === undefined) {
    // Never fetched (or dropped): fetch the full list instead of guessing.
    void queryClient.invalidateQueries({ queryKey: queryKeys.callouts });
    return;
  }
  if (current.some((c) => c.id === callout.id)) return;
  queryClient.setQueryData<Callout_Serialize[]>(queryKeys.callouts, [...current, callout]);
}

/** `calloutRemoved`: remove from the pending list and notify subscribers. */
export function applyCalloutRemoved(queryClient: QueryClient, removed: CalloutRemoved): void {
  const current = queryClient.getQueryData<Callout_Serialize[]>(queryKeys.callouts);
  const callout = current?.find((c) => c.id === removed.id);
  if (current !== undefined) {
    queryClient.setQueryData<Callout_Serialize[]>(
      queryKeys.callouts,
      current.filter((c) => c.id !== removed.id),
    );
  }
  const removal: CalloutRemoval = { ...removed, callout };
  for (const listener of removalListeners) listener(removal);
}

/**
 * Subscribes to every session event. Returns the unsubscribe function, which
 * is safe to call before the subscriptions have finished registering.
 */
export function startSessionEvents(queryClient: QueryClient): () => void {
  let disposed = false;
  const unlisteners: (() => void)[] = [];

  const pending = [
    events.connectionStateChanged.listen((e) => {
      applyConnectionState(queryClient, e.payload);
    }),
    events.vaultStateChanged.listen((e) => {
      applyVaultState(queryClient, e.payload);
    }),
    events.calloutAdded.listen((e) => {
      applyCalloutAdded(queryClient, e.payload);
    }),
    events.calloutRemoved.listen((e) => {
      applyCalloutRemoved(queryClient, e.payload);
    }),
  ];

  void Promise.allSettled(pending).then((results) => {
    let failed = 0;
    for (const result of results) {
      if (result.status === 'fulfilled') {
        if (disposed) result.value();
        else unlisteners.push(result.value);
      } else {
        failed += 1;
      }
    }
    if (failed > 0) eventLog.warn('event subscription failed', { failed });
    if (disposed) return;
    // Events emitted before the listeners were registered are lost: re-read
    // the state they would have carried.
    void queryClient.invalidateQueries({ queryKey: queryKeys.connection });
    void queryClient.invalidateQueries({ queryKey: queryKeys.callouts });
  });

  return () => {
    disposed = true;
    for (const unlisten of unlisteners.splice(0)) unlisten();
  };
}

/** Mount once, at the root. Renders nothing. */
export function SessionEventBridge() {
  const queryClient = useQueryClient();
  useEffect(() => startSessionEvents(queryClient), [queryClient]);
  return null;
}
