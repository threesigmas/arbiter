import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { commands } from '@/bindings';
import { queryKeys } from '@/lib/ipc';

import { ACCESSES, CLIENTS, fail, mockReadySession, ok, renderPage, WALLETS } from './testing';
import { WalletsPage } from './WalletsPage';

vi.mock('@/bindings', async () => (await import('./testing')).bindingsMock());

const table = () => screen.getByRole('table', { name: 'Wallets' });

describe('WalletsPage', () => {
  beforeEach(() => {
    mockReadySession(commands);
    vi.mocked(commands.walletAccessList).mockImplementation(() => ok(ACCESSES));
    vi.mocked(commands.sdkClientsList).mockImplementation(() => ok(CLIENTS));
  });

  it('lists wallets with full addresses, the apps that use them and their rule count', async () => {
    vi.mocked(commands.evmWalletsList).mockImplementation(() => ok(WALLETS));
    await renderPage('/wallets', <WalletsPage />);

    await within(await screen.findByRole('table', { name: 'Wallets' })).findByText('#1');
    const rows = within(table()).getAllByRole('row');
    expect(rows).toHaveLength(4);
    const first = rows[1];
    if (first === undefined) throw new Error('no row');
    // Full address on desktop (plus the truncated phone variant, hidden by CSS).
    expect(within(first).getAllByText(WALLETS[0]?.address ?? '')[0]).not.toHaveClass('sr-only');
    expect(within(first).getByText('#1')).toBeInTheDocument();
    expect(await within(first).findByRole('link', { name: 'Payments bot' })).toHaveAttribute('href', '/clients/7');
    expect(within(table()).getAllByRole('row')[3]).toHaveTextContent('Treasury sweeper');
    expect(within(table()).getByRole('columnheader', { name: 'Used by' })).toBeInTheDocument();
  });

  it('shows skeleton rows while loading', async () => {
    vi.mocked(commands.evmWalletsList).mockImplementation(() => new Promise(() => undefined));
    const { container } = await renderPage('/wallets', <WalletsPage />);
    await waitFor(() => {
      expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
    });
  });

  it('shows the empty state', async () => {
    vi.mocked(commands.evmWalletsList).mockImplementation(() => ok([]));
    await renderPage('/wallets', <WalletsPage />);
    expect(await screen.findByText('No wallets yet')).toBeInTheDocument();
    expect(screen.getByText('A new wallet’s key is created inside the vault and never leaves it.')).toBeInTheDocument();
  });

  it('shows an error with retry', async () => {
    vi.mocked(commands.evmWalletsList)
      .mockImplementationOnce(() => fail({ type: 'Timeout' }))
      .mockImplementation(() => ok(WALLETS));
    const user = userEvent.setup();
    await renderPage('/wallets', <WalletsPage />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Couldn’t load wallets');
    expect(alert).toHaveTextContent('Check the connection and try again.');
    await user.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('table', { name: 'Wallets' })).toBeInTheDocument();
    expect(commands.evmWalletsList).toHaveBeenCalledTimes(2);
  });

  it('creates a wallet, appends it and confirms with a toast', async () => {
    const created = { id: 4, address: '0x4444444444444444444444444444444444444444' };
    vi.mocked(commands.evmWalletsList).mockImplementation(() => ok(WALLETS));
    let resolveCreate: (value: Awaited<ReturnType<typeof ok<typeof created>>>) => void = () => undefined;
    vi.mocked(commands.evmWalletCreate).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveCreate = resolve;
        }),
    );
    const user = userEvent.setup();
    const { queryClient } = await renderPage('/wallets', <WalletsPage />);
    await screen.findByRole('table', { name: 'Wallets' });

    // The server answers with the new list on the follow-up refetch.
    vi.mocked(commands.evmWalletsList).mockImplementation(() => ok([...WALLETS, created]));
    await user.click(screen.getByRole('button', { name: 'New wallet' }));
    expect(screen.getByRole('button', { name: 'New wallet' })).toHaveAttribute('aria-busy', 'true');
    resolveCreate({ status: 'ok', data: created });

    expect(await screen.findByText('Wallet #4 created')).toBeInTheDocument();
    expect(queryClient.getQueryData(queryKeys.evmWallets)).toContainEqual(created);
    expect(await within(table()).findByText('#4')).toBeInTheDocument();
    expect(within(table()).getAllByText(created.address).length).toBeGreaterThan(0);
    expect(commands.evmWalletCreate).toHaveBeenCalledOnce();
  });

  it('reports a failed create without touching the list', async () => {
    vi.mocked(commands.evmWalletsList).mockImplementation(() => ok(WALLETS));
    vi.mocked(commands.evmWalletCreate).mockImplementation(() =>
      fail({ type: 'Server', error: { type: 'Evm', code: 'VaultSealed' } }),
    );
    const user = userEvent.setup();
    await renderPage('/wallets', <WalletsPage />);
    await screen.findByRole('table', { name: 'Wallets' });
    await user.click(screen.getByRole('button', { name: 'New wallet' }));
    expect(await screen.findByText('The vault was locked')).toBeInTheDocument();
    expect(within(table()).getAllByRole('row')).toHaveLength(4);
    expect(commands.evmWalletCreate).toHaveBeenCalledOnce();
  });
});
