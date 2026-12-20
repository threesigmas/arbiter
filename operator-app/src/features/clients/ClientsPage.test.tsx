import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { commands } from '@/bindings';
import { CLIENTS, mockReadySession, ok, renderPage } from '@/features/wallets/testing';

import { ClientsPage } from './ClientsPage';
import { SDK_CLIENTS_REFETCH_MS } from './queries';

vi.mock('@/bindings', async () => (await import('@/features/wallets/testing')).bindingsMock());

describe('ClientsPage', () => {
  beforeEach(() => {
    mockReadySession(commands);
  });

  it('lists apps with version, key fingerprint, date added and a details link', async () => {
    vi.mocked(commands.sdkClientsList).mockImplementation(() => ok(CLIENTS));
    await renderPage('/clients', <ClientsPage />);

    const table = await screen.findByRole('table', { name: 'Apps' });
    const link = await within(table).findByRole('link', { name: 'Payments bot' });
    expect(link).toHaveAttribute('href', '/clients/7');
    const row = link.closest('tr');
    if (row === null) throw new Error('no row');
    expect(within(row).getByText('Pays invoices')).toBeInTheDocument();
    expect(within(row).getByText('1.4.0')).toBeInTheDocument();
    expect(within(row).getByText('0123 4567 … 89AB CDEF')).toBeInTheDocument();
    expect(within(row).getByText('01 Dec 2026')).toBeInTheDocument();
    expect(within(row).getByText('#7')).toBeInTheDocument();
    // Missing metadata is said, not left blank.
    expect(within(table).getByText('Not reported')).toBeInTheDocument();
  });

  it('has no primary action and explains how apps appear', async () => {
    vi.mocked(commands.sdkClientsList).mockImplementation(() => ok([]));
    await renderPage('/clients', <ClientsPage />);
    expect(await screen.findByText('No apps yet')).toBeInTheDocument();
    expect(screen.getByText(/When an app asks to connect, you’ll be asked to approve it/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Apps' })).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('polls for new apps every 15 s', async () => {
    vi.mocked(commands.sdkClientsList).mockImplementation(() => ok(CLIENTS));
    const { queryClient } = await renderPage('/clients', <ClientsPage />);
    await screen.findAllByRole('link', { name: 'Payments bot' });
    const query = queryClient.getQueryCache().find({ queryKey: ['sdk-clients'] });
    const observer = query?.observers[0];
    expect(observer?.options.refetchInterval).toBe(SDK_CLIENTS_REFETCH_MS);
    expect(SDK_CLIENTS_REFETCH_MS).toBe(15_000);
  });
});
