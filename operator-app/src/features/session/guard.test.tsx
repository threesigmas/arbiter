import { act, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { commandMocks, emitEvent, ok, resetBindingsMock } from '@/test/bindings-mock';
import { renderScreen } from '@/test/session-harness';
import { connected, connectionError, endpoint, identityPresent, ready, sealed, serverInfo } from '@/test/session-fixtures';

import { allow, useBootGuard } from './boot';
import { startSessionEvents } from './events';

vi.mock('@/bindings', async () => (await import('@/test/bindings-mock')).bindingsModule);

function UnsealScreen() {
  useBootGuard(allow.unseal, { tolerateReconnect: true });
  return <p>unseal screen</p>;
}

function DashboardScreen() {
  useBootGuard(allow.ready, { tolerateReconnect: true });
  return <p>dashboard screen</p>;
}

function ConnectScreen() {
  useBootGuard(allow.connect);
  return <p>connect screen</p>;
}

async function mount(Screen: () => React.JSX.Element, path: string) {
  const harness = renderScreen(Screen, { path });
  const stop = startSessionEvents(harness.queryClient);
  await screen.findByText(/screen$/);
  return { ...harness, stop };
}

describe('useBootGuard (reactive redirects)', () => {
  beforeEach(() => {
    resetBindingsMock();
    commandMocks.identityStatus.mockResolvedValue(ok(identityPresent));
    commandMocks.serverInfo.mockResolvedValue(ok(serverInfo));
    commandMocks.calloutsList.mockResolvedValue(ok([]));
  });

  it('unseal → dashboard when the shell reports Ready', async () => {
    commandMocks.connectionState.mockResolvedValue(ok(sealed));
    const { router, stop } = await mount(UnsealScreen, '/vault/unseal');
    commandMocks.connectionState.mockResolvedValue(ok(ready));
    act(() => {
      emitEvent('connectionStateChanged', ready);
    });
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/wallets');
    });
    stop();
  });

  it('connect → vault bootstrap when connected to an unbootstrapped vault', async () => {
    commandMocks.connectionState.mockResolvedValue(ok({ type: 'Connecting', server: endpoint, attempt: 1 }));
    const { router, stop } = await mount(ConnectScreen, '/connect');
    const gate = connected({ type: 'Unbootstrapped' });
    commandMocks.connectionState.mockResolvedValue(ok(gate));
    act(() => {
      emitEvent('connectionStateChanged', gate);
    });
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/vault/bootstrap');
    });
    stop();
  });

  it('dashboard stays put while the supervisor reconnects by itself', async () => {
    commandMocks.connectionState.mockResolvedValue(ok(ready));
    const { router, stop } = await mount(DashboardScreen, '/wallets');
    const retrying = connectionError({ type: 'StreamClosed', stage: 'Session', status: null }, { attempt: 1, at: '2026-12-18T09:30:01Z' });
    commandMocks.connectionState.mockResolvedValue(ok(retrying));
    act(() => {
      emitEvent('connectionStateChanged', retrying);
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(router.state.location.pathname).toBe('/wallets');
    stop();
  });

  it('dashboard → connect when the error needs the operator', async () => {
    commandMocks.connectionState.mockResolvedValue(ok(ready));
    const { router, stop } = await mount(DashboardScreen, '/wallets');
    const failed = connectionError({ type: 'Tls', detail: 'x' });
    commandMocks.connectionState.mockResolvedValue(ok(failed));
    act(() => {
      emitEvent('connectionStateChanged', failed);
    });
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/connect');
    });
    stop();
  });

  it('dashboard → unseal when the vault is resealed', async () => {
    commandMocks.connectionState.mockResolvedValue(ok(ready));
    const { router, stop } = await mount(DashboardScreen, '/wallets');
    commandMocks.connectionState.mockResolvedValue(ok(sealed));
    act(() => {
      emitEvent('connectionStateChanged', sealed);
    });
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/vault/unseal');
    });
    stop();
  });
});
