import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ConnectionState_Serialize } from '@/bindings';
import { queryKeys } from '@/lib/ipc';
import { commandMocks, emitEvent, err, ok, resetBindingsMock } from '@/test/bindings-mock';
import { renderScreen } from '@/test/session-harness';
import {
  connected,
  connectionError,
  endpoint,
  identityMissing,
  identityPresent,
  ready,
  serverInfo,
} from '@/test/session-fixtures';

import { startSessionEvents } from '@/features/session/events';

import { bootView } from './bootView';
import { SplashPage } from './SplashPage';

vi.mock('@/bindings', async () => (await import('@/test/bindings-mock')).bindingsModule);

const base = { identity: identityPresent, server: serverInfo };

describe('bootView', () => {
  it('starts while loading', () => {
    expect(bootView({ state: undefined })).toMatchObject({ status: 'Starting', ready: false, shouldConnect: false });
  });

  it('routes straight to onboarding when not configured', () => {
    expect(bootView({ state: { ...base, identity: identityMissing, connection: { type: 'NotConfigured', missing: 'Identity' } } })).toMatchObject({
      ready: true,
      target: '/onboarding',
    });
    expect(bootView({ state: { ...base, server: null, connection: { type: 'NotConfigured', missing: 'Server' } } })).toMatchObject({
      ready: true,
      target: '/onboarding/server',
    });
  });

  it('Disconnected → starts connecting', () => {
    expect(bootView({ state: { ...base, connection: { type: 'Disconnected' } } })).toMatchObject({
      status: 'Connecting',
      ready: false,
      shouldConnect: true,
    });
  });

  it('Connecting → "Connecting", with the attempt on reconnects', () => {
    expect(bootView({ state: { ...base, connection: { type: 'Connecting', server: endpoint, attempt: 1 } } }).status).toBe('Connecting');
    expect(bootView({ state: { ...base, connection: { type: 'Connecting', server: endpoint, attempt: 3 } } }).status).toBe(
      'Connecting · attempt 3',
    );
  });

  it('Authenticating → "Authenticating" (or registering with a token)', () => {
    expect(
      bootView({ state: { ...base, connection: { type: 'Authenticating', server: endpoint, with_bootstrap_token: false } } }).status,
    ).toBe('Authenticating');
    expect(
      bootView({ state: { ...base, connection: { type: 'Authenticating', server: endpoint, with_bootstrap_token: true } } }).status,
    ).toBe('Registering with bootstrap token');
  });

  it('Connected → "Checking vault", ready, target from the vault state', () => {
    expect(bootView({ state: { ...base, connection: connected({ type: 'Sealed' }) } })).toMatchObject({
      status: 'Checking vault',
      ready: true,
      target: '/vault/unseal',
    });
    expect(bootView({ state: { ...base, connection: ready } })).toMatchObject({ ready: true, target: '/wallets' });
  });

  it('Error → message instead of the mark, with the retry plan', () => {
    const view = bootView({
      state: { ...base, connection: connectionError({ type: 'Unreachable', detail: 'refused' }, { attempt: 4, at: '2026-12-18T09:30:08Z' }) },
    });
    expect(view.ready).toBe(false);
    expect(view.error).toMatchObject({ title: "Can't reach 127.0.0.1:50051", kind: 'connection', retry: { attempt: 4 } });
  });

  it('load failure → error to retry the reads', () => {
    expect(bootView({ state: undefined, loadError: new Error('x') }).error?.kind).toBe('load');
  });
});

describe('SplashPage', () => {
  beforeEach(() => {
    resetBindingsMock();
    commandMocks.identityStatus.mockResolvedValue(ok(identityPresent));
    commandMocks.serverInfo.mockResolvedValue(ok(serverInfo));
    commandMocks.calloutsList.mockResolvedValue(ok([]));
    // Reduced motion: the reveal resolves at once.
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: (query: string) => ({
        matches: query.includes('reduce'),
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }),
    });
  });

  afterEach(() => {
    Reflect.deleteProperty(window, 'matchMedia');
  });

  it('auto-connects when configured, shows progress, then routes to the target', async () => {
    commandMocks.connectionState.mockResolvedValue(ok({ type: 'Disconnected' }));
    const connecting: ConnectionState_Serialize = { type: 'Connecting', server: endpoint, attempt: 1 };
    commandMocks.connectionConnect.mockResolvedValue(ok(connecting));
    const { router, queryClient } = renderScreen(SplashPage);
    const stop = startSessionEvents(queryClient);

    await waitFor(() => {
      expect(commandMocks.connectionConnect).toHaveBeenCalledOnce();
    });
    expect(await screen.findByRole('status')).toHaveTextContent('Connecting');

    act(() => {
      emitEvent('connectionStateChanged', { type: 'Authenticating', server: endpoint, with_bootstrap_token: false });
    });
    expect(await screen.findByText('Authenticating')).toBeInTheDocument();

    act(() => {
      emitEvent('connectionStateChanged', connected({ type: 'Sealed' }));
    });
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/vault/unseal');
    });
    stop();
  });

  it('shows the error with "Retry now" (connectionRetry) and the scheduled retry', async () => {
    const at = new Date(Date.now() + 8_000).toISOString();
    commandMocks.connectionState.mockResolvedValue(ok(connectionError({ type: 'Unreachable', detail: 'refused' }, { attempt: 3, at })));
    commandMocks.connectionRetry.mockResolvedValue(ok({ type: 'Connecting', server: endpoint, attempt: 1 }));
    renderScreen(SplashPage);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent("Can't reach 127.0.0.1:50051");
    expect(alert).toHaveTextContent(/Retrying in \d+ s · attempt 3/);
    expect(screen.queryByTestId('boot-logo')).not.toBeInTheDocument();
    expect(commandMocks.connectionConnect).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Retry now' }));
    expect(commandMocks.connectionRetry).toHaveBeenCalledOnce();
    expect(await screen.findByRole('status')).toHaveTextContent('Connecting');
  });

  it('explains auth errors that need the operator (no scheduled retry)', async () => {
    commandMocks.connectionState.mockResolvedValue(ok(connectionError({ type: 'Auth', error: { type: 'TokenInvalid' } })));
    renderScreen(SplashPage);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Bootstrap token rejected');
    expect(alert).not.toHaveTextContent('Retrying');
    expect(screen.getByRole('link', { name: 'Connection details' })).toBeInTheDocument();
  });

  it('routes a new device to onboarding', async () => {
    commandMocks.identityStatus.mockResolvedValue(ok(identityMissing));
    commandMocks.connectionState.mockResolvedValue(ok({ type: 'NotConfigured', missing: 'Identity' }));
    const { router } = renderScreen(SplashPage);
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/onboarding');
    });
    expect(commandMocks.connectionConnect).not.toHaveBeenCalled();
  });

  it('shows a key store failure with a retry that re-reads', async () => {
    commandMocks.identityStatus.mockResolvedValue(err({ type: 'KeyStore', error: { type: 'AccessDenied' } }));
    commandMocks.connectionState.mockResolvedValue(ok({ type: 'Disconnected' }));
    const { queryClient } = renderScreen(SplashPage);
    expect(await screen.findByRole('alert')).toHaveTextContent('Key store access denied');
    commandMocks.identityStatus.mockResolvedValue(ok(identityPresent));
    await userEvent.click(screen.getByRole('button', { name: 'Retry now' }));
    await waitFor(() => {
      expect(queryClient.getQueryData(queryKeys.identity)).toEqual(identityPresent);
    });
  });
});
