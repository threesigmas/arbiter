import { describe, expect, it } from 'vitest';

import { DAI, TOKENS, USDC } from '@/features/wallets/testing';

import {
  emptyGrantForm,
  fieldForValidationPath,
  type GrantFormValues,
  localDateTimeToUtc,
  makeGrantSchema,
  toNewEvmGrant,
} from './grantForm';
import { registryDecimals } from './model';

const decimalsFor = registryDecimals(TOKENS);
const RECIPIENT = '0x1111111111111111111111111111111111111111';

function etherForm(overrides: Partial<GrantFormValues> = {}): GrantFormValues {
  return {
    ...emptyGrantForm({ walletAccessId: '11' }),
    targets: [{ address: RECIPIENT }],
    etherLimit: '1.5',
    ...overrides,
  };
}

function tokenForm(overrides: Partial<GrantFormValues> = {}): GrantFormValues {
  return {
    ...emptyGrantForm({ walletAccessId: '13' }),
    kind: 'token',
    tokenContract: USDC.contract,
    volumeLimits: [{ amount: '2500', window: '7', windowUnit: 'days' }],
    ...overrides,
  };
}

/** Field path → message for every issue. */
function errorsOf(values: GrantFormValues): Record<string, string> {
  const result = makeGrantSchema(decimalsFor).safeParse(values);
  if (result.success) return {};
  return Object.fromEntries(result.error.issues.map((i) => [i.path.join('.'), i.message]));
}

describe('toNewEvmGrant', () => {
  it('builds the exact ether-transfer payload', () => {
    const values = etherForm({
      chainId: '11155111',
      maxGasFeeGwei: '30.5',
      maxPriorityFeeGwei: '0.000000001',
      rateCount: '10',
      rateWindow: '1',
      rateWindowUnit: 'hours',
      targets: [{ address: RECIPIENT }, { address: ' 0x2222222222222222222222222222222222222222 ' }],
      etherLimit: '123456789.123456789',
      etherWindow: '24',
      etherWindowUnit: 'hours',
    });
    expect(errorsOf(values)).toEqual({});
    expect(toNewEvmGrant(values, decimalsFor)).toEqual({
      shared: {
        wallet_access_id: 11,
        chain_id: '11155111',
        valid_from: null,
        valid_until: null,
        max_gas_fee_per_gas: '30500000000',
        max_priority_fee_per_gas: '1',
        rate_limit: { count: 10, window_secs: '3600' },
      },
      specific: {
        type: 'EtherTransfer',
        targets: [RECIPIENT, '0x2222222222222222222222222222222222222222'],
        // 123456789.123456789 ETH, exact to the wei (far beyond 2^53).
        limit: { max_volume: '123456789123456789000000000', window_secs: '86400' },
      },
    });
  });

  it('builds the exact token-transfer payload in the token’s base units', () => {
    const values = tokenForm({
      chainId: '1',
      tokenContract: DAI.contract,
      tokenTarget: '0x3333333333333333333333333333333333333333',
      validFrom: '2027-01-01T09:30',
      validUntil: '2027-02-01T18:00',
      volumeLimits: [
        // 18 decimals, beyond Number precision.
        { amount: '9007199254.740993123456789012', window: '30', windowUnit: 'days' },
        { amount: '100', window: '15', windowUnit: 'minutes' },
      ],
    });
    expect(errorsOf(values)).toEqual({});
    expect(toNewEvmGrant(values, decimalsFor)).toEqual({
      shared: {
        wallet_access_id: 13,
        chain_id: '1',
        valid_from: localDateTimeToUtc('2027-01-01T09:30'),
        valid_until: localDateTimeToUtc('2027-02-01T18:00'),
        max_gas_fee_per_gas: null,
        max_priority_fee_per_gas: null,
        rate_limit: null,
      },
      specific: {
        type: 'TokenTransfer',
        token_contract: DAI.contract,
        target: '0x3333333333333333333333333333333333333333',
        volume_limits: [
          { max_volume: '9007199254740993123456789012', window_secs: '2592000' },
          { max_volume: '100000000000000000000', window_secs: '900' },
        ],
      },
    });
  });

  it('uses registry decimals per token and raw base units for unknown contracts', () => {
    const usdc = toNewEvmGrant(tokenForm(), decimalsFor);
    expect(usdc.specific).toMatchObject({ target: null, volume_limits: [{ max_volume: '2500000000', window_secs: '604800' }] });

    const unknown = tokenForm({
      tokenContract: '0x9999999999999999999999999999999999999999',
      volumeLimits: [{ amount: '123456789012345678901234567890', window: '1', windowUnit: 'seconds' }],
    });
    expect(errorsOf(unknown)).toEqual({});
    expect(toNewEvmGrant(unknown, decimalsFor).specific).toMatchObject({
      volume_limits: [{ max_volume: '123456789012345678901234567890', window_secs: '1' }],
    });
    // A registry token on another chain is unknown here.
    expect(errorsOf(tokenForm({ chainId: '10', volumeLimits: [{ amount: '1.5', window: '1', windowUnit: 'days' }] }))).toEqual({
      'volumeLimits.0.amount': 'Enter a whole number of base units.',
    });
  });

  it('converts every window unit to whole seconds', () => {
    const windowOf = (window: string, unit: GrantFormValues['etherWindowUnit']) => {
      const grant = toNewEvmGrant(etherForm({ etherWindow: window, etherWindowUnit: unit }), decimalsFor);
      return grant.specific.type === 'EtherTransfer' ? grant.specific.limit.window_secs : null;
    };
    expect(windowOf('45', 'seconds')).toBe('45');
    expect(windowOf('90', 'minutes')).toBe('5400');
    expect(windowOf('36', 'hours')).toBe('129600');
    expect(windowOf('7', 'days')).toBe('604800');
  });

  it('canonicalises the chain id and sends local times as UTC', () => {
    const grant = toNewEvmGrant(etherForm({ chainId: ' 0010 ', validFrom: '2027-03-04T05:06' }), decimalsFor);
    expect(grant.shared.chain_id).toBe('10');
    expect(grant.shared.valid_from).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    expect(new Date(grant.shared.valid_from ?? '').getTime()).toBe(new Date('2027-03-04T05:06').getTime());
  });
});

describe('makeGrantSchema', () => {
  it('accepts a minimal ether grant', () => {
    expect(errorsOf(etherForm())).toEqual({});
  });

  it('requires a wallet access, a chain id, recipients and a limit', () => {
    expect(
      errorsOf({
        ...emptyGrantForm(),
        chainId: '',
        targets: [{ address: '0x123' }],
        etherLimit: '',
        etherWindow: '0',
      }),
    ).toEqual({
      walletAccessId: 'Choose the wallet this grant is for.',
      chainId: 'Enter a chain ID.',
      'targets.0.address': 'Enter 0x followed by 40 hex digits.',
      etherLimit: 'Enter an amount.',
      etherWindow: 'Enter a whole number greater than 0.',
    });
    expect(errorsOf(etherForm({ targets: [] }))).toEqual({ targets: 'Add at least one recipient.' });
  });

  it('rejects amounts it would have to round, and zero', () => {
    expect(errorsOf(etherForm({ etherLimit: '0.0000000000000000001' }))).toEqual({
      etherLimit: 'Enter a number in ETH with at most 18 decimal places.',
    });
    expect(errorsOf(etherForm({ maxGasFeeGwei: '1.0000000001' }))).toEqual({
      maxGasFeeGwei: 'Enter a number in gwei with at most 9 decimal places.',
    });
    expect(errorsOf(etherForm({ etherLimit: '0' }))).toEqual({ etherLimit: 'Must be more than 0.' });
    expect(errorsOf(tokenForm({ volumeLimits: [{ amount: '0.0000001', window: '1', windowUnit: 'days' }] }))).toEqual({
      'volumeLimits.0.amount': 'Enter a number in token units with at most 6 decimal places.',
    });
  });

  it('needs both or neither of the transaction count and window', () => {
    expect(errorsOf(etherForm({ rateCount: '5' }))).toEqual({ rateWindow: 'Enter a window, or clear the count.' });
    expect(errorsOf(etherForm({ rateWindow: '1' }))).toEqual({ rateCount: 'Enter a count, or clear the window.' });
    expect(errorsOf(etherForm({ rateCount: '4294967296', rateWindow: '1' }))).toEqual({
      rateCount: 'Enter a whole number from 1 to 4,294,967,295.',
    });
  });

  it('requires valid until after valid from', () => {
    expect(errorsOf(etherForm({ validFrom: '2027-01-02T00:00', validUntil: '2027-01-01T00:00' }))).toEqual({
      validUntil: 'Must be after “valid from”.',
    });
  });

  it('validates token fields only for token grants', () => {
    expect(errorsOf(tokenForm({ tokenContract: '', tokenTarget: 'nope' }))).toEqual({
      tokenContract: 'Choose a token or enter its contract address.',
      tokenTarget: 'Enter 0x followed by 40 hex digits.',
    });
    // Ether fields are ignored for a token grant, and zero limits are allowed (with a warning in the UI).
    expect(errorsOf(tokenForm({ targets: [], etherLimit: '', volumeLimits: [] }))).toEqual({});
  });
});

describe('fieldForValidationPath', () => {
  it('maps Rust DTO paths onto form fields', () => {
    expect(fieldForValidationPath('shared.chain_id')).toBe('chainId');
    expect(fieldForValidationPath('shared.valid_until')).toBe('validUntil');
    expect(fieldForValidationPath('shared.max_gas_fee_per_gas')).toBe('maxGasFeeGwei');
    expect(fieldForValidationPath('shared.max_priority_fee_per_gas')).toBe('maxPriorityFeeGwei');
    expect(fieldForValidationPath('shared.rate_limit.window_secs')).toBe('rateWindow');
    expect(fieldForValidationPath('specific.targets')).toBe('targets');
    expect(fieldForValidationPath('specific.targets[1]')).toBe('targets.1.address');
    expect(fieldForValidationPath('specific.limit.max_volume')).toBe('etherLimit');
    expect(fieldForValidationPath('specific.limit.window_secs')).toBe('etherWindow');
    expect(fieldForValidationPath('specific.token_contract')).toBe('tokenContract');
    expect(fieldForValidationPath('specific.target')).toBe('tokenTarget');
    expect(fieldForValidationPath('specific.volume_limits[2].max_volume')).toBe('volumeLimits.2.amount');
    expect(fieldForValidationPath('specific.volume_limits[0].window_secs')).toBe('volumeLimits.0.window');
  });

  it('returns null for paths with no field', () => {
    expect(fieldForValidationPath('')).toBeNull();
    expect(fieldForValidationPath('grant')).toBeNull();
  });
});
