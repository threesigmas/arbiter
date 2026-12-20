import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { commands } from '@/bindings';
import { ACCESSES, CLIENTS, DAI, fail, mockReadySession, ok, renderPage, TOKENS, WALLETS } from '@/features/wallets/testing';

import { NewGrantPage, type NewGrantPageProps } from './NewGrantPage';

vi.mock('@/bindings', async () => (await import('@/features/wallets/testing')).bindingsMock());

const RECIPIENT = '0x1111111111111111111111111111111111111111';

async function renderForm(prefill: NewGrantPageProps['prefill'] = { walletAccessId: 11 }) {
  const user = userEvent.setup();
  const view = await renderPage('/grants/new', <NewGrantPage prefill={prefill} />);
  // Wait for the wallet access options so the prefilled access resolves.
  await screen.findByText('Payments bot', { selector: '.text-base' });
  return { user, ...view };
}

const createButton = () => screen.getByRole('button', { name: 'Create grant' });

describe('NewGrantPage', () => {
  beforeEach(() => {
    mockReadySession(commands);
    vi.mocked(commands.sdkClientsList).mockImplementation(() => ok(CLIENTS));
    vi.mocked(commands.walletAccessList).mockImplementation(() => ok(ACCESSES));
    vi.mocked(commands.evmWalletsList).mockImplementation(() => ok(WALLETS));
    vi.mocked(commands.evmKnownTokens).mockImplementation(() => ok(TOKENS));
    vi.mocked(commands.evmGrantsList).mockImplementation(() => ok([]));
  });

  it('shows field errors and sends nothing when the form is incomplete', async () => {
    const user = userEvent.setup();
    await renderPage('/grants/new', <NewGrantPage />);
    await user.clear(await screen.findByLabelText(/Chain ID/));
    await user.type(screen.getByLabelText('Recipient 1'), '0x12');
    await user.type(screen.getByLabelText(/Volume limit/), '1.0000000000000000001');
    await user.type(screen.getByLabelText('Transactions'), '5');
    await user.click(createButton());

    expect(await screen.findByText('Choose the wallet this grant is for.')).toBeInTheDocument();
    expect(screen.getByText('Enter a chain ID.')).toBeInTheDocument();
    expect(screen.getByText('Enter 0x followed by 40 hex digits.')).toBeInTheDocument();
    expect(screen.getByText('Enter a number in ETH with at most 18 decimal places.')).toBeInTheDocument();
    expect(screen.getByText('Enter a window, or clear the count.')).toBeInTheDocument();
    expect(screen.getByLabelText('Recipient 1')).toHaveAttribute('aria-invalid', 'true');
    expect(commands.evmGrantCreate).not.toHaveBeenCalled();
  });

  it('sends the exact ether grant (wei-exact), then confirms and returns to the grants list', async () => {
    vi.mocked(commands.evmGrantCreate).mockImplementation(() => ok(31));
    const { user, router } = await renderForm();

    await user.clear(screen.getByLabelText(/Chain ID/));
    await user.type(screen.getByLabelText(/Chain ID/), '8453');
    await user.type(screen.getByLabelText('Max fee per gas'), '25.123456789');
    await user.type(screen.getByLabelText('Transactions'), '10');
    await user.type(screen.getByLabelText('Transaction window'), '6');
    await user.type(screen.getByLabelText('Recipient 1'), RECIPIENT);
    await user.click(screen.getByRole('button', { name: 'Add recipient' }));
    await user.type(screen.getByLabelText('Recipient 2'), '0xABCDEFabcdef0000000000000000000000000001');
    await user.type(screen.getByLabelText(/Volume limit/), '123456789.123456789');
    await user.clear(screen.getByLabelText('Volume window'));
    await user.type(screen.getByLabelText('Volume window'), '2');

    // The summary restates the exact base units.
    expect(screen.getByText('= 123456789123456789000000000 wei')).toBeInTheDocument();

    await user.click(createButton());

    await waitFor(() => {
      expect(commands.evmGrantCreate).toHaveBeenCalledOnce();
    });
    expect(vi.mocked(commands.evmGrantCreate).mock.calls[0]?.[0]).toEqual({
      shared: {
        wallet_access_id: 11,
        chain_id: '8453',
        valid_from: null,
        valid_until: null,
        max_gas_fee_per_gas: '25123456789',
        max_priority_fee_per_gas: null,
        rate_limit: { count: 10, window_secs: '21600' },
      },
      specific: {
        type: 'EtherTransfer',
        targets: [RECIPIENT, '0xABCDEFabcdef0000000000000000000000000001'],
        limit: { max_volume: '123456789123456789000000000', window_secs: '172800' },
      },
    });
    expect(await screen.findByText('Grant #31 created')).toBeInTheDocument();
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/grants');
    });
  });

  it('sends the exact token grant using the registry token’s decimals', async () => {
    vi.mocked(commands.evmGrantCreate).mockImplementation(() => ok(32));
    const { user } = await renderForm({ walletAccessId: 12 });

    await user.click(screen.getByRole('radio', { name: /Token transfer/ }));
    await user.click(screen.getByRole('combobox', { name: 'Token from Arbiter’s registry' }));
    await user.click(await screen.findByRole('option', { name: /DAI · Dai Stablecoin/ }));
    expect(screen.getByLabelText(/Token contract/)).toHaveValue(DAI.contract);
    expect(screen.getByLabelText('Recipient')).toHaveAccessibleDescription('Any recipient');

    // 18 decimals, far beyond 2^53 base units.
    await user.type(screen.getByLabelText('Limit 1 amount'), '9007199254.740993123456789012');
    await user.click(screen.getByRole('button', { name: 'Add volume limit' }));
    await user.type(screen.getByLabelText('Limit 2 amount'), '5');
    await user.clear(screen.getByLabelText('Limit 2 window'));
    await user.type(screen.getByLabelText('Limit 2 window'), '7');
    await user.click(createButton());

    await waitFor(() => {
      expect(commands.evmGrantCreate).toHaveBeenCalledOnce();
    });
    expect(vi.mocked(commands.evmGrantCreate).mock.calls[0]?.[0]).toEqual({
      shared: {
        wallet_access_id: 12,
        chain_id: '1',
        valid_from: null,
        valid_until: null,
        max_gas_fee_per_gas: null,
        max_priority_fee_per_gas: null,
        rate_limit: null,
      },
      specific: {
        type: 'TokenTransfer',
        token_contract: DAI.contract,
        target: null,
        volume_limits: [
          { max_volume: '9007199254740993123456789012', window_secs: '86400' },
          { max_volume: '5000000000000000000', window_secs: '604800' },
        ],
      },
    });
  });

  it('warns about a contract that is not in the registry and takes limits in base units', async () => {
    const { user } = await renderForm();
    await user.click(screen.getByRole('radio', { name: /Token transfer/ }));
    await user.type(screen.getByLabelText(/Token contract/), '0x9999999999999999999999999999999999999999');
    expect(await screen.findByText('Unknown contract')).toBeInTheDocument();
    expect(screen.getByText(/Transfers of this token will be rejected/)).toBeInTheDocument();
    expect(screen.getByText('(in base units)')).toBeInTheDocument();
  });

  it('blocks token amounts and submit until the token registry has loaded', async () => {
    vi.mocked(commands.evmKnownTokens).mockImplementation(() => new Promise(() => undefined));
    const { user } = await renderForm({ walletAccessId: 12 });
    await user.click(screen.getByRole('radio', { name: /Token transfer/ }));
    await user.type(screen.getByLabelText(/Token contract/), DAI.contract);

    expect(screen.getByText(/Loading Arbiter’s token registry/)).toBeInTheDocument();
    expect(screen.getByLabelText('Limit 1 amount')).toBeDisabled();
    expect(screen.getByText('(waiting for the token registry)')).toBeInTheDocument();
    // No "Unknown contract" verdict before the registry is known.
    expect(screen.queryByText('Unknown contract')).not.toBeInTheDocument();
    expect(createButton()).toBeDisabled();
  });

  it('requires an explicit opt-in to raw base units when the registry fails, and keeps that meaning', async () => {
    let calls = 0;
    vi.mocked(commands.evmKnownTokens).mockImplementation(() => {
      calls += 1;
      return calls === 1 ? fail({ type: 'Internal', message: 'registry broken' }) : ok(TOKENS);
    });
    vi.mocked(commands.evmGrantCreate).mockImplementation(() => ok(33));
    const { user } = await renderForm({ walletAccessId: 12 });
    await user.click(screen.getByRole('radio', { name: /Token transfer/ }));
    await user.type(screen.getByLabelText(/Token contract/), DAI.contract);

    expect(await screen.findByText('Couldn’t load Arbiter’s token registry')).toBeInTheDocument();
    expect(screen.getByLabelText('Limit 1 amount')).toBeDisabled();
    expect(createButton()).toBeDisabled();

    await user.click(screen.getByRole('checkbox', { name: /Enter volume limits in raw base units/ }));
    expect(screen.getByText('Limits in raw base units')).toBeInTheDocument();
    expect(screen.getByText('(in base units)')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Limit 1 amount'), '5');
    await user.click(createButton());

    await waitFor(() => {
      expect(commands.evmGrantCreate).toHaveBeenCalledOnce();
    });
    expect(vi.mocked(commands.evmGrantCreate).mock.calls[0]?.[0].specific).toEqual({
      type: 'TokenTransfer',
      token_contract: DAI.contract,
      target: null,
      volume_limits: [{ max_volume: '5', window_secs: '86400' }],
    });
  });

  it('retries a failed registry load and then uses its decimals', async () => {
    let calls = 0;
    vi.mocked(commands.evmKnownTokens).mockImplementation(() => {
      calls += 1;
      return calls === 1 ? fail({ type: 'Internal', message: 'registry broken' }) : ok(TOKENS);
    });
    const { user } = await renderForm({ walletAccessId: 12 });
    await user.click(screen.getByRole('radio', { name: /Token transfer/ }));
    await user.type(screen.getByLabelText(/Token contract/), DAI.contract);
    await user.click(await screen.findByRole('button', { name: 'Retry' }));

    await waitFor(() => {
      expect(screen.getByLabelText('Limit 1 amount')).toBeEnabled();
    });
    expect(screen.getByText('(in DAI)')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Limit 1 amount'), '5');
    expect(screen.getByText('= 5000000000000000000 base units')).toBeInTheDocument();
  });

  it('puts a Rust validation error on the matching field', async () => {
    vi.mocked(commands.evmGrantCreate).mockImplementation(() =>
      fail({ type: 'Validation', field: 'specific.targets[0]', message: 'has an invalid EIP-55 checksum' }),
    );
    const { user } = await renderForm();
    await user.type(screen.getByLabelText('Recipient 1'), '0xABCDEFabcdef0000000000000000000000000001');
    await user.type(screen.getByLabelText(/Volume limit/), '1');
    await user.click(createButton());

    expect(await screen.findByText('Rejected by Arbiter: has an invalid EIP-55 checksum.')).toBeInTheDocument();
    expect(screen.getByLabelText('Recipient 1')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Recipient 1')).toHaveFocus();
  });
});
