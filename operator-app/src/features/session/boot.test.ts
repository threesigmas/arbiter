import { isRedirect } from '@tanstack/react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ConnectionState_Serialize, VaultState } from '@/bindings';
import { commandMocks, err, ok, resetBindingsMock } from '@/test/bindings-mock';
import { createTestQueryClient } from '@/test/session-harness';
import {
  connected,
  connectionError,
  endpoint,
  identityMissing,
  identityPresent,
  ready,
  serverInfo,
} from '@/test/session-fixtures';

import { allow, type BootState, type BootTarget, guardRoute, resolveBootTarget } from './boot';

vi.mock('@/bindings', async () => (await import('@/test/bindings-mock')).bindingsModule);

const base: BootState = { identity: identityPresent, server: serverInfo, connection: ready };
const withConnection = (connection: ConnectionState_Serialize): BootState => ({ ...base, connection });

describe('resolveBootTarget', () => {
  it('sends a device without identity to onboarding, whatever else', () => {
    expect(resolveBootTarget({ ...base, identity: identityMissing })).toBe('/onboarding');
    expect(resolveBootTarget({ ...base, identity: identityMissing, server: null })).toBe('/onboarding');
  });

  it('sends a device without server to the server step', () => {
    expect(resolveBootTarget({ ...base, server: null })).toBe('/onboarding/server');
  });

  it('follows NotConfigured from the shell when the caches are behind', () => {
    expect(resolveBootTarget(withConnection({ type: 'NotConfigured', missing: 'Identity' }))).toBe('/onboarding');
    expect(resolveBootTarget(withConnection({ type: 'NotConfigured', missing: 'Server' }))).toBe('/onboarding/server');
  });

  it.each<[string, ConnectionState_Serialize]>([
    ['Disconnected', { type: 'Disconnected' }],
    ['Connecting', { type: 'Connecting', server: endpoint, attempt: 1 }],
    ['Authenticating', { type: 'Authenticating', server: endpoint, with_bootstrap_token: false }],
    ['Error (retrying)', connectionError({ type: 'Unreachable', detail: 'x' }, { attempt: 2, at: '2026-12-18T09:30:02Z' })],
    ['Error (needs user)', connectionError({ type: 'Tls', detail: 'x' })],
  ])('%s → /connect', (_name, connection) => {
    expect(resolveBootTarget(withConnection(connection))).toBe('/connect');
  });

  it.each<[VaultState['type'], BootTarget]>([
    ['Unbootstrapped', '/vault/bootstrap'],
    ['Sealed', '/vault/unseal'],
    ['Error', '/vault/status'],
    ['Unsealed', '/wallets'],
  ])('vault gate %s → %s', (vault, target) => {
    expect(resolveBootTarget(withConnection(connected({ type: vault })))).toBe(target);
  });

  it('Connected{Ready} → /wallets', () => {
    expect(resolveBootTarget(base)).toBe('/wallets');
  });
});

describe('guardRoute', () => {
  beforeEach(() => {
    resetBindingsMock();
    commandMocks.identityStatus.mockResolvedValue(ok(identityPresent));
    commandMocks.serverInfo.mockResolvedValue(ok(serverInfo));
  });

  async function redirectOf(promise: Promise<void>): Promise<string | undefined> {
    try {
      await promise;
      return undefined;
    } catch (thrown) {
      if (!isRedirect(thrown)) throw thrown;
      return thrown.options.to as string;
    }
  }

  it('lets a matching route load', async () => {
    commandMocks.connectionState.mockResolvedValue(ok(connected({ type: 'Sealed' })));
    await expect(redirectOf(guardRoute(createTestQueryClient(), allow.unseal))).resolves.toBeUndefined();
  });

  it('redirects to the resolved target otherwise', async () => {
    commandMocks.connectionState.mockResolvedValue(ok(connected({ type: 'Unbootstrapped' })));
    await expect(redirectOf(guardRoute(createTestQueryClient(), allow.ready))).resolves.toBe('/vault/bootstrap');
  });

  it('keeps the dashboard closed until the session is ready', async () => {
    commandMocks.connectionState.mockResolvedValue(ok({ type: 'Disconnected' }));
    await expect(redirectOf(guardRoute(createTestQueryClient(), allow.ready))).resolves.toBe('/connect');
  });

  it('allows changing the server from any connected state', async () => {
    commandMocks.connectionState.mockResolvedValue(ok(ready));
    await expect(redirectOf(guardRoute(createTestQueryClient(), allow.hasIdentity))).resolves.toBeUndefined();
  });

  it('goes to the splash when the state cannot be read', async () => {
    commandMocks.identityStatus.mockResolvedValue(err({ type: 'KeyStore', error: { type: 'AccessDenied' } }));
    commandMocks.connectionState.mockResolvedValue(ok(ready));
    await expect(redirectOf(guardRoute(createTestQueryClient(), allow.ready))).resolves.toBe('/');
  });
});
