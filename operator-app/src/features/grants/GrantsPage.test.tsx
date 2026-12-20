import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { commands } from '@/bindings';
import {
  ACCESSES,
  CLIENTS,
  ETHER_GRANT,
  fail,
  mockReadySession,
  ok,
  renderPage,
  TOKEN_GRANT,
  TOKENS,
  UNKNOWN_TOKEN_GRANT,
  WALLETS,
} from '@/features/wallets/testing';

import { GrantsPage } from './GrantsPage';

vi.mock('@/bindings', async () => (await import('@/features/wallets/testing')).bindingsMock());

const NOW = new Date('2026-12-18T12:00:00Z');

describe('GrantsPage', () => {
  beforeEach(() => {
    mockReadySession(commands);
    vi.mocked(commands.sdkClientsList).mockImplementation(() => ok(CLIENTS));
    vi.mocked(commands.walletAccessList).mockImplementation(() => ok(ACCESSES));
    vi.mocked(commands.evmWalletsList).mockImplementation(() => ok(WALLETS));
    vi.mocked(commands.evmKnownTokens).mockImplementation(() => ok(TOKENS));
    vi.mocked(commands.evmGrantsList).mockImplementation(() => ok([ETHER_GRANT, TOKEN_GRANT, UNKNOWN_TOKEN_GRANT]));
  });

  it('renders an ether grant with its recipient, limits and gas cap', async () => {
    await renderPage('/grants', <GrantsPage now={NOW} />);
    const grant = await screen.findByRole('article', { name: 'Ether transfer grant #21' });
    expect(grant).toHaveTextContent('Ethereum');
    expect(within(grant).getByText('0x1111…1111')).toBeInTheDocument();
    expect(grant).toHaveTextContent(/≤1\.5 ETHper day/);
    expect(grant).toHaveTextContent(/≤ 10 txper hour/);
    expect(grant).toHaveTextContent(/≤100 gwei/);
    expect(grant).toHaveTextContent('No time limit');
    // Grouped under its client and wallet.
    const group = screen.getByRole('region', { name: 'Payments bot · 0x5290…9EE7' });
    expect(within(group).getByRole('article', { name: 'Ether transfer grant #21' })).toBeInTheDocument();
  });

  it('renders a token grant with the registry symbol and flags it as expiring', async () => {
    await renderPage('/grants', <GrantsPage now={NOW} />);
    const grant = await screen.findByRole('article', { name: 'Token transfer grant #22' });
    expect(await within(grant).findByText('USD Coin')).toBeInTheDocument();
    expect(grant).toHaveTextContent(/≤2,500 USDCper 7 days/);
    expect(within(grant).getByText('Any recipient')).toBeInTheDocument();
    expect(within(grant).getByText('Expires soon')).toBeInTheDocument();
  });

  it('falls back to raw base units for a token Arbiter does not know, and flags expired grants', async () => {
    await renderPage('/grants', <GrantsPage now={NOW} />);
    const grant = await screen.findByRole('article', { name: 'Token transfer grant #23' });
    expect(await within(grant).findByText('Unknown token')).toBeInTheDocument();
    expect(within(grant).getByText('Volume limits (base units)')).toBeInTheDocument();
    expect(grant).toHaveTextContent(/≤123,456,789 base unitsper hour/);
    expect(within(grant).getByText('Expired')).toBeInTheDocument();
  });

  it('shows delete as disabled with the reason', async () => {
    await renderPage('/grants', <GrantsPage now={NOW} />);
    const grant = await screen.findByRole('article', { name: 'Ether transfer grant #21' });
    const button = within(grant).getByRole('button', { name: 'Delete grant' });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription('Not supported by this server yet');
  });

  it('filters by wallet access from the search param', async () => {
    await renderPage('/grants', <GrantsPage walletAccessId={13} now={NOW} />, '/grants?walletAccessId=13');
    expect(await screen.findByRole('article', { name: 'Token transfer grant #22' })).toBeInTheDocument();
    expect(screen.queryByRole('article', { name: 'Ether transfer grant #21' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'New grant' })).toHaveAttribute('href', '/grants/new?walletAccessId=13');
  });

  it('shows the empty state and an error with retry', async () => {
    vi.mocked(commands.evmGrantsList).mockImplementation(() => ok([]));
    const first = await renderPage('/grants', <GrantsPage now={NOW} />);
    expect(await screen.findByText('No grants yet')).toBeInTheDocument();
    first.unmount();

    vi.mocked(commands.evmGrantsList).mockImplementation(() => fail({ type: 'NotConnected' }));
    await renderPage('/grants', <GrantsPage now={NOW} />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Couldn’t load grants');
    expect(within(alert).getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
