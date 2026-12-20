import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { ConnectionState_Serialize, VaultState } from '@/bindings';
import { StatusBar } from '@/components/shell/StatusBar';
import { endpoint } from '@/test/session-fixtures';

import { CONNECTION_ACTION_LABEL, connectionAction, connectionIndicator, vaultIndicator } from './status';

const connected: ConnectionState_Serialize = {
  type: 'Connected',
  server: endpoint,
  since: '2026-12-18T09:30:00Z',
  phase: { type: 'Ready' },
};
const unreachable = { type: 'Unreachable', detail: 'refused' } as const;

describe('footer connection indicator', () => {
  it.each<[string, ConnectionState_Serialize | undefined, ReturnType<typeof connectionIndicator>]>([
    ['connected', connected, { tone: 'ok', label: 'Connected', detail: '127.0.0.1:50051', pulse: 'slow' }],
    [
      'connected, vault locked',
      { ...connected, phase: { type: 'VaultGate', vault: { type: 'Sealed' } } },
      { tone: 'ok', label: 'Connected', detail: '127.0.0.1:50051', pulse: 'slow' },
    ],
    ['connecting', { type: 'Connecting', server: endpoint, attempt: 1 }, { tone: 'progress', label: 'Connecting…', detail: '127.0.0.1:50051', pulse: 'fast' }],
    ['connecting again', { type: 'Connecting', server: endpoint, attempt: 3 }, { tone: 'warning', label: 'Reconnecting…', detail: 'attempt 3', pulse: 'fast' }],
    [
      'signing in',
      { type: 'Authenticating', server: endpoint, with_bootstrap_token: false },
      { tone: 'progress', label: 'Signing in…', detail: '127.0.0.1:50051', pulse: 'fast' },
    ],
    [
      'retry scheduled',
      { type: 'Error', server: endpoint, error: unreachable, retry: { attempt: 2, at: '2026-12-18T09:30:08Z' } },
      { tone: 'warning', label: 'Reconnecting…', detail: 'attempt 2', pulse: 'fast' },
    ],
    ['offline', { type: 'Error', server: endpoint, error: unreachable, retry: null }, { tone: 'error', label: 'Offline', detail: '127.0.0.1:50051', pulse: 'none' }],
    ['offline, no server', { type: 'Error', server: null, error: unreachable, retry: null }, { tone: 'error', label: 'Offline', pulse: 'none' }],
    ['disconnected', { type: 'Disconnected' }, { tone: 'off', label: 'Disconnected', pulse: 'none' }],
    ['not set up', { type: 'NotConfigured', missing: 'Server' }, { tone: 'off', label: 'Not set up', pulse: 'none' }],
    ['unknown yet', undefined, { tone: 'progress', label: 'Checking…', pulse: 'none' }],
  ])('%s', (_name, state, expected) => {
    expect(connectionIndicator(state)).toEqual(expected);
  });

  it('never puts a separator character between the label and the address', () => {
    const { label, detail } = connectionIndicator(connected);
    expect(`${label}${detail ?? ''}`).not.toMatch(/[·•|]/);
  });
});

describe('footer vault indicator', () => {
  it.each<[VaultState, ReturnType<typeof vaultIndicator>]>([
    [{ type: 'Unsealed' }, { tone: 'neutral', icon: 'unlocked', label: 'Vault unlocked' }],
    [{ type: 'Sealed' }, { tone: 'warning', icon: 'locked', label: 'Vault locked' }],
    [{ type: 'Unbootstrapped' }, { tone: 'warning', icon: 'setup', label: 'Vault not set up' }],
    [{ type: 'Error' }, { tone: 'error', icon: 'error', label: 'Vault error' }],
  ])('%o', (vault, expected) => {
    expect(vaultIndicator(vault)).toEqual(expected);
  });
});

describe('footer connection action', () => {
  it('retries a failed connection, opens the connection screen when idle, otherwise settings', () => {
    expect(connectionAction({ type: 'Error', server: endpoint, error: unreachable, retry: null })).toBe('retry');
    expect(connectionAction({ type: 'Error', server: endpoint, error: unreachable, retry: { attempt: 2, at: '2026-12-18T09:30:08Z' } })).toBe(
      'retry',
    );
    expect(connectionAction({ type: 'Disconnected' })).toBe('connect');
    expect(connectionAction({ type: 'NotConfigured', missing: 'Server' })).toBe('connect');
    expect(connectionAction(connected)).toBe('settings');
    expect(connectionAction({ type: 'Connecting', server: endpoint, attempt: 1 })).toBe('settings');
    expect(connectionAction(undefined)).toBe('settings');
  });
});

describe('StatusBar', () => {
  it('pairs the dot with words, pulses while connected and is a named, keyboard-reachable button', async () => {
    const onConnection = vi.fn();
    render(
      <StatusBar
        connection={connectionIndicator(connected)}
        vault={vaultIndicator({ type: 'Unsealed' })}
        version="0.1.0"
        connectionAction={CONNECTION_ACTION_LABEL.settings}
        onConnection={onConnection}
      />,
    );
    const button = screen.getByRole('button', { name: /Connected.*127\.0\.0\.1:50051.*Open settings/ });
    const dot = button.querySelector('.app-status-dot');
    expect(dot).toHaveAttribute('data-pulse', 'slow');
    expect(dot).toHaveClass('text-up');
    expect(dot).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByText('Vault unlocked')).toBeInTheDocument();
    expect(screen.getByText('v0.1.0')).toBeInTheDocument();
    const user = userEvent.setup();
    await user.tab();
    expect(button).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(onConnection).toHaveBeenCalledOnce();
  });

  it('keeps the dot still and red when offline, and amber and fast while reconnecting', () => {
    const { rerender } = render(
      <StatusBar connection={connectionIndicator({ type: 'Error', server: endpoint, error: unreachable, retry: null })} />,
    );
    let dot = document.querySelector('.app-status-dot');
    expect(dot).not.toHaveAttribute('data-pulse');
    expect(dot).toHaveClass('text-down');
    expect(screen.getByText('Offline')).toBeInTheDocument();

    rerender(
      <StatusBar
        connection={connectionIndicator({ type: 'Error', server: endpoint, error: unreachable, retry: { attempt: 2, at: '2026-12-18T09:30:08Z' } })}
        vault={vaultIndicator({ type: 'Sealed' })}
      />,
    );
    dot = document.querySelector('.app-status-dot');
    expect(dot).toHaveAttribute('data-pulse', 'fast');
    expect(dot).toHaveClass('text-warning');
    expect(screen.getByText('Reconnecting…')).toBeInTheDocument();
    expect(screen.getByText('Vault locked')).toHaveClass('truncate');
  });
});
