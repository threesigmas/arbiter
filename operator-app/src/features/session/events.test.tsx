import { QueryClientProvider } from '@tanstack/react-query';
import { render, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Callout_Serialize, ConnectionState_Serialize, VaultState } from '@/bindings';
import { queryKeys } from '@/lib/ipc';
import { commandMocks, emitEvent, listenerCount, ok, resetBindingsMock, unlistenSpies } from '@/test/bindings-mock';
import { createTestQueryClient } from '@/test/session-harness';
import { callout, connectionError, ready, sealed } from '@/test/session-fixtures';

import { type CalloutRemoval, SessionEventBridge, startSessionEvents, subscribeCalloutRemovals } from './events';

vi.mock('@/bindings', async () => (await import('@/test/bindings-mock')).bindingsModule);

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

async function started() {
  const queryClient = createTestQueryClient();
  const stop = startSessionEvents(queryClient);
  await flush();
  return { queryClient, stop };
}

describe('session event bridge', () => {
  beforeEach(() => {
    resetBindingsMock();
    commandMocks.connectionState.mockResolvedValue(ok({ type: 'Disconnected' }));
    commandMocks.calloutsList.mockResolvedValue(ok([]));
  });

  it('subscribes to the four session events', async () => {
    const { stop } = await started();
    expect(listenerCount('connectionStateChanged')).toBe(1);
    expect(listenerCount('vaultStateChanged')).toBe(1);
    expect(listenerCount('calloutAdded')).toBe(1);
    expect(listenerCount('calloutRemoved')).toBe(1);
    stop();
  });

  it('writes connection state into the cache', async () => {
    const { queryClient, stop } = await started();
    emitEvent('connectionStateChanged', sealed);
    expect(queryClient.getQueryData(queryKeys.connection)).toEqual(sealed);
    // The vault state implied by the gate is written too.
    expect(queryClient.getQueryData(queryKeys.vault)).toEqual({ type: 'Sealed' });
    stop();
  });

  it('drops session data when the session is lost', async () => {
    const { queryClient, stop } = await started();
    emitEvent('connectionStateChanged', ready);
    queryClient.setQueryData(queryKeys.evmWallets, [{ id: 1, address: '0x0' }]);
    queryClient.setQueryData(queryKeys.sdkClients, []);
    queryClient.setQueryData(queryKeys.callouts, [callout('aa')]);

    const lost: ConnectionState_Serialize = connectionError(
      { type: 'StreamClosed', stage: 'Session', status: null },
      { attempt: 1, at: '2026-12-18T09:30:01Z' },
    );
    emitEvent('connectionStateChanged', lost);

    expect(queryClient.getQueryData(queryKeys.connection)).toEqual(lost);
    expect(queryClient.getQueryData(queryKeys.evmWallets)).toBeUndefined();
    expect(queryClient.getQueryData(queryKeys.sdkClients)).toBeUndefined();
    expect(queryClient.getQueryData(queryKeys.callouts)).toBeUndefined();
    expect(queryClient.getQueryData(queryKeys.vault)).toBeUndefined();
    stop();
  });

  it('drops session data on reseal but keeps the vault state from the gate', async () => {
    const { queryClient, stop } = await started();
    emitEvent('connectionStateChanged', ready);
    queryClient.setQueryData(queryKeys.evmWallets, []);
    emitEvent('connectionStateChanged', sealed);
    expect(queryClient.getQueryData(queryKeys.evmWallets)).toBeUndefined();
    expect(queryClient.getQueryData(queryKeys.vault)).toEqual({ type: 'Sealed' });
    stop();
  });

  it('keeps session data across unrelated transitions', async () => {
    const { queryClient, stop } = await started();
    emitEvent('connectionStateChanged', ready);
    queryClient.setQueryData(queryKeys.evmWallets, []);
    emitEvent('connectionStateChanged', { ...ready, since: '2026-12-18T10:00:00Z' });
    expect(queryClient.getQueryData(queryKeys.evmWallets)).toEqual([]);
    stop();
  });

  it('writes vault state into the cache', async () => {
    const { queryClient, stop } = await started();
    const vault: VaultState = { type: 'Unbootstrapped' };
    emitEvent('vaultStateChanged', vault);
    expect(queryClient.getQueryData(queryKeys.vault)).toEqual(vault);
    stop();
  });

  it('appends added callouts once and removes them, telling subscribers why', async () => {
    const { queryClient, stop } = await started();
    queryClient.setQueryData<Callout_Serialize[]>(queryKeys.callouts, [callout('aa')]);
    emitEvent('calloutAdded', callout('bb', 'Payroll'));
    emitEvent('calloutAdded', callout('bb', 'Payroll'));
    expect(queryClient.getQueryData<Callout_Serialize[]>(queryKeys.callouts)?.map((c) => c.id)).toEqual(['aa', 'bb']);

    const seen: CalloutRemoval[] = [];
    const unsubscribe = subscribeCalloutRemovals((r) => seen.push(r));
    emitEvent('calloutRemoved', { id: 'bb', reason: 'CancelledByClient' });
    expect(queryClient.getQueryData<Callout_Serialize[]>(queryKeys.callouts)?.map((c) => c.id)).toEqual(['aa']);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.reason).toBe('CancelledByClient');
    expect(seen[0]?.callout?.info.name).toBe('Payroll');
    unsubscribe();
    stop();
  });

  it('fetches the full list when a callout arrives before the list was loaded', async () => {
    const { queryClient, stop } = await started();
    commandMocks.calloutsList.mockResolvedValue(ok([callout('cc')]));
    queryClient.removeQueries({ queryKey: queryKeys.callouts });
    emitEvent('calloutAdded', callout('cc'));
    expect(queryClient.getQueryData(queryKeys.callouts)).toBeUndefined();
    stop();
  });

  it('unsubscribes everything on stop', async () => {
    const { stop } = await started();
    stop();
    expect(unlistenSpies).toHaveLength(4);
    for (const spy of unlistenSpies) expect(spy).toHaveBeenCalledOnce();
    expect(listenerCount('connectionStateChanged')).toBe(0);
  });

  it('unsubscribes even when stopped before the listeners finished registering', async () => {
    const stop = startSessionEvents(createTestQueryClient());
    stop();
    await flush();
    expect(unlistenSpies).toHaveLength(4);
    for (const spy of unlistenSpies) expect(spy).toHaveBeenCalledOnce();
    expect(listenerCount('calloutAdded')).toBe(0);
  });

  it('re-reads the connection state once subscribed (no lost events)', async () => {
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(queryKeys.connection, { type: 'Disconnected' });
    const stop = startSessionEvents(queryClient);
    await flush();
    expect(queryClient.getQueryState(queryKeys.connection)?.isInvalidated).toBe(true);
    stop();
  });

  it('as a component: subscribes on mount and unsubscribes on unmount', async () => {
    const queryClient = createTestQueryClient();
    const { unmount } = render(
      <QueryClientProvider client={queryClient}>
        <SessionEventBridge />
      </QueryClientProvider>,
    );
    await waitFor(() => {
      expect(listenerCount('connectionStateChanged')).toBe(1);
    });
    emitEvent('connectionStateChanged', ready);
    expect(queryClient.getQueryData(queryKeys.connection)).toEqual(ready);
    unmount();
    expect(listenerCount('connectionStateChanged')).toBe(0);
    expect(listenerCount('calloutRemoved')).toBe(0);
  });
});
