import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { UnsealOutcome } from '@/bindings';
import type { AppError } from '@/lib/ipc';
import { setLogSink } from '@/lib/log';
import { commandMocks, err, ok, resetBindingsMock } from '@/test/bindings-mock';
import { renderScreen } from '@/test/session-harness';
import { connected, identityPresent, sealed, serverInfo } from '@/test/session-fixtures';

import { BootstrapPage } from './BootstrapPage';
import { UnsealPage } from './UnsealPage';

vi.mock('@/bindings', async () => (await import('@/test/bindings-mock')).bindingsModule);

const SECRET = 'correct horse battery staple';

function setup(connection = sealed) {
  commandMocks.identityStatus.mockResolvedValue(ok(identityPresent));
  commandMocks.serverInfo.mockResolvedValue(ok(serverInfo));
  commandMocks.connectionState.mockResolvedValue(ok(connection));
}

/** Every argument any command mock received, flattened to JSON. */
function allCommandArgs(except: string): string {
  return JSON.stringify(
    Object.entries(commandMocks)
      .filter(([name]) => name !== except)
      .map(([, fn]) => (fn as unknown as { mock: { calls: unknown[] } }).mock.calls),
  );
}

describe('UnsealPage', () => {
  beforeEach(() => {
    resetBindingsMock();
    setup();
  });

  it('passes the passphrase only to vaultUnseal and clears the input at once', async () => {
    const logged: string[] = [];
    const previousSink = setLogSink((r) => logged.push(JSON.stringify(r)));
    let resolveUnseal: (v: { status: 'ok'; data: UnsealOutcome }) => void = () => undefined;
    commandMocks.vaultUnseal.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveUnseal = resolve;
        }),
    );
    const { queryClient, container } = renderScreen(UnsealPage, { path: '/vault/unseal' });

    const input = await screen.findByLabelText('Vault passphrase');
    await userEvent.type(input, SECRET);
    await userEvent.click(screen.getByRole('button', { name: 'Unlock' }));

    expect(commandMocks.vaultUnseal).toHaveBeenCalledOnce();
    expect(commandMocks.vaultUnseal).toHaveBeenCalledWith(SECRET);
    // Cleared before the command finished; the loader replaces the form.
    expect((input as HTMLInputElement).value).toBe('');
    expect(await screen.findByText(/This takes a few seconds/)).toBeInTheDocument();

    resolveUnseal({ status: 'ok', data: 'InvalidPassphrase' });
    expect(await screen.findByText('Wrong passphrase.')).toBeInTheDocument();
    expect(screen.getByText('Repeated failures block unlocking until the server restarts.')).toBeInTheDocument();
    expect(screen.getByLabelText<HTMLInputElement>('Vault passphrase').value).toBe('');

    // Nowhere else: other commands, caches, DOM, logs.
    expect(allCommandArgs('vaultUnseal')).not.toContain(SECRET);
    const cached = JSON.stringify([
      queryClient.getQueryCache().getAll().map((q) => [q.queryKey, q.state.data]),
      queryClient.getMutationCache().getAll().map((m) => m.state.variables),
    ]);
    expect(cached).not.toContain(SECRET);
    expect(container.innerHTML).not.toContain(SECRET);
    expect(logged.join('\n')).not.toContain(SECRET);
    setLogSink(previousSink);
  });

  it('does not call the command for an empty passphrase', async () => {
    renderScreen(UnsealPage, { path: '/vault/unseal' });
    await userEvent.click(await screen.findByRole('button', { name: 'Unlock' }));
    expect(await screen.findByText('Enter the vault passphrase.')).toBeInTheDocument();
    expect(commandMocks.vaultUnseal).not.toHaveBeenCalled();
  });

  async function submitWith(result: Awaited<ReturnType<typeof commandMocks.vaultUnseal>>) {
    commandMocks.vaultUnseal.mockResolvedValue(result);
    const harness = renderScreen(UnsealPage, { path: '/vault/unseal' });
    await userEvent.type(await screen.findByLabelText('Vault passphrase'), SECRET);
    await userEvent.click(screen.getByRole('button', { name: 'Unlock' }));
    return harness;
  }

  it('Unsealed → success, then the connection state is re-read', async () => {
    await submitWith(ok('Unsealed'));
    expect(await screen.findByText('Opening Arbiter.')).toBeInTheDocument();
    await waitFor(() => {
      expect(commandMocks.connectionState.mock.calls.length).toBeGreaterThan(1);
    });
  });

  it('Unbootstrapped → re-reads the vault state, the guard moves to the bootstrap screen', async () => {
    const gate = connected({ type: 'Unbootstrapped' });
    commandMocks.vaultState.mockImplementation(() => {
      commandMocks.connectionState.mockResolvedValue(ok(gate));
      return Promise.resolve(ok({ type: 'Unbootstrapped' }));
    });
    const { router } = await submitWith(ok('Unbootstrapped'));
    await waitFor(() => {
      expect(commandMocks.vaultState).toHaveBeenCalled();
    });
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/vault/bootstrap');
    });
  });

  it('LockedOut → replaces the form with a warning until the operator retries', async () => {
    await submitWith(ok('LockedOut'));
    const notice = (await screen.findByText('Unlocking is blocked')).closest('[role="status"]');
    expect(notice).not.toBeNull();
    // Warning tone (token + icon + label), never the accent.
    expect(notice?.className).toContain('border-warning');
    expect(notice?.className).not.toContain('accent');
    expect(notice?.querySelector('svg')).not.toBeNull();
    expect(screen.getByText(/until it is restarted/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Vault passphrase')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Unlock' })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByLabelText('Vault passphrase')).toBeInTheDocument();
    expect(screen.queryByText('Unlocking is blocked')).not.toBeInTheDocument();
  });

  it('stream closed → connection-lost copy with the gRPC status', async () => {
    const closed: AppError = {
      type: 'Connection',
      error: { type: 'StreamClosed', stage: 'VaultGate', status: { code: 'Internal', message: 'Failed to unseal vault' } },
    };
    await submitWith(err(closed));
    expect(await screen.findByText('Connection lost')).toBeInTheDocument();
    expect(screen.getByText('Internal: Failed to unseal vault')).toBeInTheDocument();
  });

  it('timeout → plain error', async () => {
    await submitWith(err({ type: 'Timeout' }));
    expect(await screen.findByText("The server didn't answer in time")).toBeInTheDocument();
  });
});

describe('BootstrapPage', () => {
  beforeEach(() => {
    resetBindingsMock();
    setup(connected({ type: 'Unbootstrapped' }));
  });

  async function fill(passphrase: string, confirm: string) {
    renderScreen(BootstrapPage, { path: '/vault/bootstrap' });
    const first = await screen.findByLabelText('Passphrase');
    const second = screen.getByLabelText('Confirm passphrase');
    await userEvent.type(first, passphrase);
    await userEvent.type(second, confirm);
    await userEvent.click(screen.getByRole('button', { name: 'Set up vault' }));
    return { first: first as HTMLInputElement, second: second as HTMLInputElement };
  }

  it('rejects a short passphrase without calling the command, and clears both fields', async () => {
    const { first, second } = await fill('short', 'short');
    expect(await screen.findByText('Use at least 12 characters.')).toBeInTheDocument();
    expect(commandMocks.vaultBootstrap).not.toHaveBeenCalled();
    expect(first.value).toBe('');
    expect(second.value).toBe('');
  });

  it('rejects a mismatch without calling the command', async () => {
    await fill(SECRET, `${SECRET}x`);
    expect(await screen.findByText(/don't match/)).toBeInTheDocument();
    expect(commandMocks.vaultBootstrap).not.toHaveBeenCalled();
  });

  it('passes the passphrase only to vaultBootstrap and clears the fields', async () => {
    commandMocks.vaultBootstrap.mockResolvedValue(ok('Bootstrapped'));
    const { first, second } = await fill(SECRET, SECRET);
    expect(commandMocks.vaultBootstrap).toHaveBeenCalledWith(SECRET);
    expect(first.value).toBe('');
    expect(second.value).toBe('');
    expect(await screen.findByText('Opening Arbiter.')).toBeInTheDocument();
    expect(allCommandArgs('vaultBootstrap')).not.toContain(SECRET);
  });

  it.each([
    ['InvalidKey', "The server couldn't use this passphrase"],
    ['AlreadyBootstrapped', 'This vault already has a passphrase'],
  ] as const)('%s → %s', async (outcome, text) => {
    commandMocks.vaultBootstrap.mockResolvedValue(ok(outcome));
    commandMocks.vaultState.mockResolvedValue(ok({ type: 'Sealed' }));
    await fill(SECRET, SECRET);
    expect(await screen.findByText(text)).toBeInTheDocument();
  });
});
