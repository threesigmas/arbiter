import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { commands } from '@/bindings';
import {
  ACCESSES,
  CLIENTS,
  ETHER_GRANT,
  mockReadySession,
  ok,
  renderPage,
  TOKEN_GRANT,
  WALLETS,
} from '@/features/wallets/testing';

import { ClientDetailPage } from './ClientDetailPage';

vi.mock('@/bindings', async () => (await import('@/features/wallets/testing')).bindingsMock());

async function renderClient(clientId: number) {
  const user = userEvent.setup();
  const view = await renderPage('/clients/$clientId', <ClientDetailPage clientId={clientId} />, `/clients/${clientId}`);
  return { user, ...view };
}

const accessTable = () => screen.getByRole('table', { name: 'Wallets Payments bot can use' });

describe('ClientDetailPage', () => {
  beforeEach(() => {
    mockReadySession(commands);
    vi.mocked(commands.sdkClientsList).mockImplementation(() => ok(CLIENTS));
    vi.mocked(commands.walletAccessList).mockImplementation(() => ok(ACCESSES));
    vi.mocked(commands.evmWalletsList).mockImplementation(() => ok(WALLETS));
    vi.mocked(commands.evmGrantsList).mockImplementation(() => ok([ETHER_GRANT, TOKEN_GRANT]));
  });

  it('shows metadata, the full fingerprint and the wallets this app can use', async () => {
    await renderClient(7);
    expect(await screen.findByRole('heading', { level: 1, name: 'Payments bot' })).toBeInTheDocument();
    expect(screen.getByText('Pays invoices')).toBeInTheDocument();
    expect(screen.getByText('1.4.0')).toBeInTheDocument();
    expect(screen.getByText('0123 4567 89AB CDEF 0123 4567 89AB CDEF 0123 4567 89AB CDEF 0123 4567 89AB CDEF')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy fingerprint' })).toBeInTheDocument();

    const table = await screen.findByRole('table', { name: 'Wallets Payments bot can use' });
    await within(table).findByText('#1');
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    // Rules link filtered to this app's use of the wallet.
    expect(within(table).getByRole('link', { name: '1 rule' })).toHaveAttribute('href', '/grants?walletAccessId=11');
    expect(within(table).getByRole('link', { name: 'No rules yet' })).toHaveAttribute('href', '/grants?walletAccessId=12');
    expect(screen.getByRole('link', { name: 'New rule' })).toHaveAttribute('href', '/grants/new?clientId=7');
    expect(screen.getByRole('link', { name: 'Back to apps' })).toHaveAttribute('href', '/clients');
    expect(screen.getByRole('heading', { name: 'Wallets this app can use' })).toBeInTheDocument();
  });

  it('presents removing the app as unsupported, disabled, with the reason', async () => {
    await renderClient(7);
    const revoke = await screen.findByRole('button', { name: 'Remove app' });
    expect(revoke).toBeDisabled();
    expect(revoke).toHaveAccessibleDescription('Not supported by this server yet');
    expect(commands.sdkClientRevoke).not.toHaveBeenCalled();
  });

  it('adds the selected wallets with the right ids', async () => {
    const fresh = [...ACCESSES, { id: 14, wallet_id: 3, sdk_client_id: 7 }];
    vi.mocked(commands.walletAccessGrant).mockImplementation(() => ok(fresh));
    const { user } = await renderClient(7);

    const list = await screen.findByRole('list', { name: 'Wallets this app can’t use yet' });
    const grant = screen.getByRole('button', { name: 'Add selected' });
    expect(grant).toBeDisabled();
    await user.click(within(list).getByRole('checkbox', { name: `Wallet #3 ${WALLETS[2]?.address ?? ''}` }));
    expect(screen.getByText('1 selected')).toBeInTheDocument();
    await user.click(grant);

    expect(commands.walletAccessGrant).toHaveBeenCalledWith([{ wallet_id: 3, sdk_client_id: 7 }]);
    expect(await screen.findByText('Wallet added')).toBeInTheDocument();
    // The returned list is the new truth: wallet 3 moves into the table.
    await waitFor(() => {
      expect(within(accessTable()).getAllByRole('row')).toHaveLength(4);
    });
    expect(screen.getByText('This app can already use every wallet.', { exact: false })).toBeInTheDocument();
  });

  it('stops the app using one wallet after confirmation, sending its link id', async () => {
    vi.mocked(commands.walletAccessRevoke).mockImplementation(() => ok(ACCESSES.filter((a) => a.id !== 12)));
    const { user } = await renderClient(7);
    await within(await screen.findByRole('table', { name: 'Wallets Payments bot can use' })).findByText('#2');

    const [revokeTable] = screen.getAllByRole('button', { name: 'Stop using wallet #2' });
    if (revokeTable === undefined) throw new Error('no revoke button');
    await user.click(revokeTable);

    const dialog = await screen.findByRole('dialog', { name: 'Stop this app using the wallet?' });
    expect(dialog).toHaveTextContent('Payments bot will no longer be able to use 0x8617…070D.');
    expect(commands.walletAccessRevoke).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Stop using it' }));

    expect(commands.walletAccessRevoke).toHaveBeenCalledWith([12]);
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(await screen.findByText('Payments bot can no longer use this wallet')).toBeInTheDocument();
    await waitFor(() => {
      expect(within(accessTable()).getAllByRole('row')).toHaveLength(2);
    });
  });

  it('cancelling the revoke dialog sends nothing', async () => {
    const { user } = await renderClient(7);
    await within(await screen.findByRole('table', { name: 'Wallets Payments bot can use' })).findByText('#2');
    const [button] = screen.getAllByRole('button', { name: 'Stop using wallet #1' });
    if (button === undefined) throw new Error('no revoke button');
    await user.click(button);
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(commands.walletAccessRevoke).not.toHaveBeenCalled();
  });

  it('shows a not-found view for an unknown id', async () => {
    await renderClient(99);
    expect(await screen.findByText('App not found')).toBeInTheDocument();
  });
});
