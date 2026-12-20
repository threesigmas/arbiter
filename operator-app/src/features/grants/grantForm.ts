import type { FieldPath } from 'react-hook-form';
import { z } from 'zod';

import type { NewEvmGrant_Deserialize, SharedGrantSettings_Deserialize, SpecificGrant_Deserialize } from '@/bindings';
import { parseUnits, type WindowUnit, windowToSeconds } from '@/lib/format';

/**
 * The create-grant form: UI-only validation (Rust re-validates everything)
 * and the conversion from what the operator typed to `NewEvmGrant`.
 *
 * Every amount goes string → bigint → decimal string; nothing passes through
 * a JS number. `parseUnits` throws on extra decimal places instead of rounding.
 */

export const ETH_DECIMALS = 18;
export const GWEI_DECIMALS = 9;

const U32_MAX = 0xffff_ffffn;
const I64_MAX = (1n << 63n) - 1n;
const U64_MAX = (1n << 64n) - 1n;
const U256_MAX = (1n << 256n) - 1n;

/** `0x` + 40 hex digits, any case (Rust checks the EIP-55 checksum of mixed-case input). */
export const ADDRESS_PATTERN = /^0x[0-9a-fA-F]{40}$/;

export function isAddress(value: string): boolean {
  return ADDRESS_PATTERN.test(value.trim());
}

export const WINDOW_UNITS = ['seconds', 'minutes', 'hours', 'days'] as const satisfies readonly WindowUnit[];
const windowUnit = z.enum(WINDOW_UNITS);

const schema = z.object({
  clientId: z.string(),
  walletAccessId: z.string(),
  chainId: z.string(),
  /** `datetime-local` values (local time); sent as UTC. */
  validFrom: z.string(),
  validUntil: z.string(),
  maxGasFeeGwei: z.string(),
  maxPriorityFeeGwei: z.string(),
  rateCount: z.string(),
  rateWindow: z.string(),
  rateWindowUnit: windowUnit,
  kind: z.enum(['ether', 'token']),
  targets: z.array(z.object({ address: z.string() })),
  etherLimit: z.string(),
  etherWindow: z.string(),
  etherWindowUnit: windowUnit,
  tokenContract: z.string(),
  tokenTarget: z.string(),
  volumeLimits: z.array(z.object({ amount: z.string(), window: z.string(), windowUnit: windowUnit })),
});

export type GrantFormValues = z.infer<typeof schema>;
export type GrantKind = GrantFormValues['kind'];

/**
 * Decimals of `contract` on `chainId` from the token registry, or `null` for a
 * contract Arbiter doesn't know (its limits are then entered in base units).
 */
export type TokenDecimals = (chainId: string, contract: string) => number | null;

export function emptyGrantForm(prefill: { clientId?: string; walletAccessId?: string } = {}): GrantFormValues {
  return {
    clientId: prefill.clientId ?? '',
    walletAccessId: prefill.walletAccessId ?? '',
    chainId: '1',
    validFrom: '',
    validUntil: '',
    maxGasFeeGwei: '',
    maxPriorityFeeGwei: '',
    rateCount: '',
    rateWindow: '',
    rateWindowUnit: 'hours',
    kind: 'ether',
    targets: [{ address: '' }],
    etherLimit: '',
    etherWindow: '1',
    etherWindowUnit: 'days',
    tokenContract: '',
    tokenTarget: '',
    // Shown when the operator switches to a token grant; removable (0 limits = warning).
    volumeLimits: [{ amount: '', window: '1', windowUnit: 'days' }],
  };
}

/** Decimals used for a token grant's limits: registry decimals, or 0 (raw base units). */
export function limitDecimals(values: Pick<GrantFormValues, 'chainId' | 'tokenContract'>, decimalsFor: TokenDecimals): number {
  return decimalsFor(values.chainId.trim(), values.tokenContract.trim()) ?? 0;
}

// ---------------------------------------------------------------------------
// Field checks: each returns an error message or null.

type Check = string | null;

function checkAmount(value: string, decimals: number, unit: string): Check {
  if (value.trim() === '') return 'Enter an amount.';
  let units: bigint;
  try {
    units = parseUnits(value, decimals);
  } catch {
    return decimals === 0
      ? `Enter a whole number of ${unit}.`
      : `Enter a number in ${unit} with at most ${decimals} decimal places.`;
  }
  if (units < 0n) return 'Must not be negative.';
  if (units === 0n) return 'Must be more than 0.';
  if (units > U256_MAX) return 'Too large (over 256 bits).';
  return null;
}

function checkWindow(value: string, unit: WindowUnit): Check {
  if (value.trim() === '') return 'Enter a window.';
  let seconds: bigint;
  try {
    seconds = windowToSeconds(value, unit);
  } catch {
    return 'Enter a whole number greater than 0.';
  }
  return seconds > I64_MAX ? 'Window too long.' : null;
}

function checkAddress(value: string, emptyMessage: string): Check {
  if (value.trim() === '') return emptyMessage;
  return isAddress(value) ? null : 'Enter 0x followed by 40 hex digits.';
}

function checkDateTime(value: string): Check {
  return Number.isNaN(new Date(value).getTime()) ? 'Enter a valid date and time.' : null;
}

/** Validation for the whole form; `decimalsFor` resolves token decimals for limits. */
export function makeGrantSchema(decimalsFor: TokenDecimals) {
  return schema.superRefine((v, ctx) => {
    const issue = (path: (string | number)[], message: Check) => {
      if (message !== null) ctx.addIssue({ code: 'custom', path, message });
    };

    issue(['walletAccessId'], v.walletAccessId === '' ? 'Choose the wallet this grant is for.' : null);

    const chain = v.chainId.trim();
    issue(
      ['chainId'],
      chain === ''
        ? 'Enter a chain ID.'
        : !/^\d+$/.test(chain) || BigInt(chain) === 0n || BigInt(chain) > U64_MAX
          ? 'Enter a positive whole number.'
          : null,
    );

    if (v.validFrom !== '') issue(['validFrom'], checkDateTime(v.validFrom));
    if (v.validUntil !== '') issue(['validUntil'], checkDateTime(v.validUntil));
    if (
      v.validFrom !== '' &&
      v.validUntil !== '' &&
      checkDateTime(v.validFrom) === null &&
      checkDateTime(v.validUntil) === null &&
      new Date(v.validFrom).getTime() >= new Date(v.validUntil).getTime()
    ) {
      issue(['validUntil'], 'Must be after “valid from”.');
    }

    if (v.maxGasFeeGwei.trim() !== '') issue(['maxGasFeeGwei'], checkAmount(v.maxGasFeeGwei, GWEI_DECIMALS, 'gwei'));
    if (v.maxPriorityFeeGwei.trim() !== '') {
      issue(['maxPriorityFeeGwei'], checkAmount(v.maxPriorityFeeGwei, GWEI_DECIMALS, 'gwei'));
    }

    const hasCount = v.rateCount.trim() !== '';
    const hasWindow = v.rateWindow.trim() !== '';
    if (hasCount || hasWindow) {
      const count = v.rateCount.trim();
      issue(
        ['rateCount'],
        !hasCount
          ? 'Enter a count, or clear the window.'
          : !/^\d+$/.test(count) || BigInt(count) === 0n || BigInt(count) > U32_MAX
            ? 'Enter a whole number from 1 to 4,294,967,295.'
            : null,
      );
      issue(['rateWindow'], hasWindow ? checkWindow(v.rateWindow, v.rateWindowUnit) : 'Enter a window, or clear the count.');
    }

    switch (v.kind) {
      case 'ether': {
        if (v.targets.length === 0) issue(['targets'], 'Add at least one recipient.');
        v.targets.forEach((t, i) => {
          issue(['targets', i, 'address'], checkAddress(t.address, 'Enter a recipient address.'));
        });
        issue(['etherLimit'], checkAmount(v.etherLimit, ETH_DECIMALS, 'ETH'));
        issue(['etherWindow'], checkWindow(v.etherWindow, v.etherWindowUnit));
        break;
      }
      case 'token': {
        issue(['tokenContract'], checkAddress(v.tokenContract, 'Choose a token or enter its contract address.'));
        if (v.tokenTarget.trim() !== '') issue(['tokenTarget'], checkAddress(v.tokenTarget, ''));
        const decimals = limitDecimals(v, decimalsFor);
        v.volumeLimits.forEach((l, i) => {
          issue(['volumeLimits', i, 'amount'], checkAmount(l.amount, decimals, decimals === 0 ? 'base units' : 'token units'));
          issue(['volumeLimits', i, 'window'], checkWindow(l.window, l.windowUnit));
        });
        break;
      }
    }
  });
}

// ---------------------------------------------------------------------------
// Conversion (call only with values that passed `makeGrantSchema`).

/** A `datetime-local` value (local time) as an RFC 3339 UTC timestamp, whole seconds. */
export function localDateTimeToUtc(value: string): string {
  return new Date(value).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function optionalUnits(value: string, decimals: number): string | null {
  return value.trim() === '' ? null : parseUnits(value, decimals).toString();
}

/** The `evmGrantCreate` payload for validated form values. */
export function toNewEvmGrant(v: GrantFormValues, decimalsFor: TokenDecimals): NewEvmGrant_Deserialize {
  const shared: SharedGrantSettings_Deserialize = {
    wallet_access_id: Number(v.walletAccessId),
    chain_id: BigInt(v.chainId.trim()).toString(),
    valid_from: v.validFrom === '' ? null : localDateTimeToUtc(v.validFrom),
    valid_until: v.validUntil === '' ? null : localDateTimeToUtc(v.validUntil),
    max_gas_fee_per_gas: optionalUnits(v.maxGasFeeGwei, GWEI_DECIMALS),
    max_priority_fee_per_gas: optionalUnits(v.maxPriorityFeeGwei, GWEI_DECIMALS),
    rate_limit:
      v.rateCount.trim() === ''
        ? null
        : {
            count: Number(v.rateCount.trim()),
            window_secs: windowToSeconds(v.rateWindow, v.rateWindowUnit).toString(),
          },
  };

  let specific: SpecificGrant_Deserialize;
  switch (v.kind) {
    case 'ether':
      specific = {
        type: 'EtherTransfer',
        targets: v.targets.map((t) => t.address.trim()),
        limit: {
          max_volume: parseUnits(v.etherLimit, ETH_DECIMALS).toString(),
          window_secs: windowToSeconds(v.etherWindow, v.etherWindowUnit).toString(),
        },
      };
      break;
    case 'token': {
      const decimals = limitDecimals(v, decimalsFor);
      specific = {
        type: 'TokenTransfer',
        token_contract: v.tokenContract.trim(),
        target: v.tokenTarget.trim() === '' ? null : v.tokenTarget.trim(),
        volume_limits: v.volumeLimits.map((l) => ({
          max_volume: parseUnits(l.amount, decimals).toString(),
          window_secs: windowToSeconds(l.window, l.windowUnit).toString(),
        })),
      };
      break;
    }
  }

  return { shared, specific };
}

// ---------------------------------------------------------------------------
// Rust `Validation { field }` → form field.

const FIXED_FIELDS: Readonly<Record<string, FieldPath<GrantFormValues>>> = {
  'shared.wallet_access_id': 'walletAccessId',
  'shared.chain_id': 'chainId',
  'shared.valid_from': 'validFrom',
  'shared.valid_until': 'validUntil',
  'shared.max_gas_fee_per_gas': 'maxGasFeeGwei',
  'shared.max_priority_fee_per_gas': 'maxPriorityFeeGwei',
  'shared.rate_limit': 'rateCount',
  'shared.rate_limit.count': 'rateCount',
  'shared.rate_limit.window_secs': 'rateWindow',
  'specific.targets': 'targets',
  'specific.limit': 'etherLimit',
  'specific.limit.max_volume': 'etherLimit',
  'specific.limit.window_secs': 'etherWindow',
  'specific.token_contract': 'tokenContract',
  'specific.target': 'tokenTarget',
};

/**
 * The form field behind a Rust validation path (`"specific.targets[1]"` →
 * `targets.1.address`), or `null` when it maps to no field (shown at form level).
 */
export function fieldForValidationPath(path: string): FieldPath<GrantFormValues> | null {
  const fixed = FIXED_FIELDS[path];
  if (fixed !== undefined) return fixed;
  const target = /^specific\.targets\[(\d+)\]$/.exec(path);
  if (target?.[1] !== undefined) return `targets.${Number(target[1])}.address`;
  const limit = /^specific\.volume_limits\[(\d+)\](?:\.(max_volume|window_secs))?$/.exec(path);
  if (limit?.[1] !== undefined) {
    return `volumeLimits.${Number(limit[1])}.${limit[2] === 'window_secs' ? 'window' : 'amount'}`;
  }
  return null;
}
