/**
 * Pure formatting helpers for data shown in the operator app.
 *
 * Amounts are handled as bigint base units (wei, token atoms) or decimal
 * strings, never JS numbers: a number loses precision above 2^53 (≈ 0.009 ETH
 * in wei). Negative values use a real minus sign (U+2212), as the design
 * system requires.
 */

export const MINUS = '\u2212';
export const ELLIPSIS = '\u2026';

// ---------------------------------------------------------------------------
// Truncation
// ---------------------------------------------------------------------------

/** Keep `head` leading and `tail` trailing characters, joined by an ellipsis. */
export function truncateMiddle(value: string, head: number, tail: number): string {
  if (head < 0 || tail < 0) throw new RangeError('head and tail must be >= 0');
  if (value.length <= head + tail + 1) return value;
  return `${value.slice(0, head)}${ELLIPSIS}${tail === 0 ? '' : value.slice(-tail)}`;
}

/**
 * `0x1234…abcd`: the `0x` prefix plus `chars` hex digits on each side.
 * Values without a `0x` prefix are truncated the same way, without it.
 */
export function truncateHex(value: string, chars = 4): string {
  const prefixed = /^0x/i.test(value);
  const prefix = prefixed ? value.slice(0, 2) : '';
  const body = prefixed ? value.slice(2) : value;
  return prefix + truncateMiddle(body, chars, chars);
}

/** Address truncation used everywhere: `0x1234…abcd`. */
export const truncateAddress = truncateHex;

// ---------------------------------------------------------------------------
// Integers and units (bigint-safe)
// ---------------------------------------------------------------------------

const INTEGER = /^-?\d+$/;

function toBigInt(value: bigint | string): bigint {
  if (typeof value === 'bigint') return value;
  const trimmed = value.trim();
  if (!INTEGER.test(trimmed)) throw new SyntaxError(`Not an integer: "${value}"`);
  return BigInt(trimmed);
}

function checkDecimals(decimals: number): void {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 255) {
    throw new RangeError(`Invalid decimals: ${decimals}`);
  }
}

/** Insert a separator every three digits of a run of digits: `1234567` → `1,234,567`. */
export function groupDigits(digits: string, separator = ','): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, separator);
}

/** A grouped integer with a real minus: `-1234` → `−1,234`. */
export function formatInteger(value: bigint | number | string): string {
  const n = typeof value === 'number' ? BigInt(Math.trunc(value)) : toBigInt(value);
  const abs = n < 0n ? -n : n;
  return (n < 0n ? MINUS : '') + groupDigits(abs.toString());
}

/**
 * Exact decimal string of `value` base units at `decimals` places, trailing
 * zeros trimmed: `formatUnits(1500000000000000000n, 18)` → `"1.5"`.
 * Uses an ASCII `-` so the result round-trips through {@link parseUnits}.
 */
export function formatUnits(value: bigint | string, decimals: number): string {
  checkDecimals(decimals);
  const n = toBigInt(value);
  const negative = n < 0n;
  const digits = (negative ? -n : n).toString().padStart(decimals + 1, '0');
  const int = digits.slice(0, digits.length - decimals);
  const frac = digits.slice(digits.length - decimals).replace(/0+$/, '');
  return `${negative ? '-' : ''}${int}${frac === '' ? '' : `.${frac}`}`;
}

/**
 * Parse a decimal string into base units: `parseUnits("1.5", 18)` → `1500000000000000000n`.
 * Throws on malformed input or more fractional digits than `decimals`
 * (never rounds silently). Accepts an ASCII `-` or U+2212 minus.
 */
export function parseUnits(input: string, decimals: number): bigint {
  checkDecimals(decimals);
  const s = input.trim().replace(MINUS, '-');
  const m = /^(-)?(\d*)(?:\.(\d*))?$/.exec(s);
  const [, sign, int = '', frac = ''] = m ?? [];
  if (m === null || (int === '' && frac === '')) throw new SyntaxError(`Not a decimal number: "${input}"`);
  if (frac.length > decimals) {
    throw new RangeError(`"${input}" has more than ${decimals} decimal places`);
  }
  const units = BigInt((int === '' ? '0' : int) + frac.padEnd(decimals, '0'));
  return sign === undefined ? units : -units;
}

export interface FormatAmountOptions {
  /** Fraction digits to show at most; extra digits are cut (toward zero), never rounded up. Default 6. */
  maxFractionDigits?: number;
  /** Pad the fraction with zeros to at least this many digits. Default 0. */
  minFractionDigits?: number;
  /** Prefix positive values with `+` (changes, deltas). Default false. */
  signed?: boolean;
  /** Thousands separators in the integer part. Default true. */
  grouping?: boolean;
}

export interface FormattedAmount {
  /** What to display, e.g. `1,234.567891` or `<0.000001`. */
  text: string;
  /** The exact value with every significant digit, e.g. `1234.5678912345` (for tooltips / copy). */
  exact: string;
  /** True when `text` hides digits that `exact` has. */
  truncated: boolean;
}

/** Display form of a base-unit amount. See {@link FormatAmountOptions}. */
export function formatAmount(
  value: bigint | string,
  decimals: number,
  options: FormatAmountOptions = {},
): FormattedAmount {
  const { maxFractionDigits = 6, minFractionDigits = 0, signed = false, grouping = true } = options;
  if (minFractionDigits > maxFractionDigits) throw new RangeError('minFractionDigits > maxFractionDigits');

  const exactAscii = formatUnits(value, decimals);
  const negative = exactAscii.startsWith('-');
  const unsigned = negative ? exactAscii.slice(1) : exactAscii;
  const [int = '0', frac = ''] = unsigned.split('.');

  const shownFrac = frac.slice(0, maxFractionDigits).replace(/0+$/, '').padEnd(minFractionDigits, '0');
  const truncated = frac.length > maxFractionDigits && /[1-9]/.test(frac.slice(maxFractionDigits));
  const isZero = !/[1-9]/.test(int + frac);
  const shownIsZero = !/[1-9]/.test(int + shownFrac);

  const sign = negative ? MINUS : signed && !isZero ? '+' : '';
  const exact = (negative ? MINUS : '') + unsigned;

  if (!isZero && shownIsZero) {
    // Non-zero but too small to show: `<0.000001` / `>−0.000001`.
    const smallest = maxFractionDigits === 0 ? '1' : `0.${'0'.repeat(maxFractionDigits - 1)}1`;
    const text = negative ? `>${MINUS}${smallest}` : `${signed ? '+' : ''}<${smallest}`;
    return { text, exact, truncated: true };
  }

  const intText = grouping ? groupDigits(int) : int;
  const text = `${sign}${intText}${shownFrac === '' ? '' : `.${shownFrac}`}`;
  return { text, exact, truncated };
}

// ---------------------------------------------------------------------------
// Fingerprints
// ---------------------------------------------------------------------------

/** `ab12cd34…` → `AB12 CD34 …`: upper-case hex in groups (separators and `0x` stripped). */
export function formatFingerprint(value: string, groupSize = 4): string {
  const hex = value.replace(/^0x/i, '').replace(/[\s:_-]/g, '').toUpperCase();
  const groups = hex.match(new RegExp(`.{1,${groupSize}}`, 'g')) ?? [];
  return groups.join(' ');
}

/** First and last `keep` groups of a formatted fingerprint: `AB12 CD34 … 9F0E 11AA`. */
export function truncateFingerprint(value: string, keep = 2, groupSize = 4): string {
  const groups = formatFingerprint(value, groupSize).split(' ');
  if (groups.length <= keep * 2 + 1) return groups.join(' ');
  return [...groups.slice(0, keep), ELLIPSIS, ...groups.slice(-keep)].join(' ');
}

// ---------------------------------------------------------------------------
// Time
// ---------------------------------------------------------------------------

export type TimeInput = Date | number | bigint | string;
export type TimeUnit = 'ms' | 's';

/** Normalise a timestamp (Date, epoch number/bigint in `unit`, or ISO string). */
export function toDate(value: TimeInput, unit: TimeUnit = 'ms'): Date {
  if (value instanceof Date) return value;
  if (typeof value === 'string') return new Date(value);
  const ms = typeof value === 'bigint' ? Number(unit === 's' ? value * 1000n : value) : unit === 's' ? value * 1000 : value;
  return new Date(ms);
}

export type TimestampStyle = 'datetime' | 'date' | 'time';

const DATE_PARTS: Record<TimestampStyle, Intl.DateTimeFormatOptions> = {
  datetime: {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  },
  date: { day: '2-digit', month: 'short', year: 'numeric' },
  time: { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' },
};

/** `18 Dec 2026, 14:03:22` (24-hour, fixed en-GB order so columns align). */
export function formatTimestamp(date: Date, style: TimestampStyle = 'datetime', timeZone?: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    ...DATE_PARTS[style],
    ...(timeZone === undefined ? {} : { timeZone }),
  }).format(date);
}

const RELATIVE_STEPS: readonly [Intl.RelativeTimeFormatUnit, number][] = [
  ['second', 60],
  ['minute', 60],
  ['hour', 24],
  ['day', 30],
];

/** `just now`, `5 minutes ago`, `in 2 hours`; beyond 30 days falls back to the date. */
export function formatRelative(date: Date, now: Date = new Date()): string {
  let delta = (date.getTime() - now.getTime()) / 1000;
  if (Math.abs(delta) < 45) return 'just now';
  const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  for (const [unit, size] of RELATIVE_STEPS) {
    if (Math.abs(delta) < size) return rtf.format(Math.round(delta), unit);
    delta /= size;
  }
  return formatTimestamp(date, 'date');
}

// ---------------------------------------------------------------------------
// Time windows (rate and volume limits; whole seconds on the wire)
// ---------------------------------------------------------------------------

export type WindowUnit = 'seconds' | 'minutes' | 'hours' | 'days';

/** Seconds per unit, largest first. */
export const WINDOW_UNIT_SECONDS: Readonly<Record<WindowUnit, bigint>> = {
  days: 86_400n,
  hours: 3_600n,
  minutes: 60n,
  seconds: 1n,
};

const WINDOW_UNITS_DESC: readonly WindowUnit[] = ['days', 'hours', 'minutes', 'seconds'];

const WINDOW_NAMES: Readonly<Record<WindowUnit, readonly [singular: string, plural: string]>> = {
  days: ['day', 'days'],
  hours: ['hour', 'hours'],
  minutes: ['minute', 'minutes'],
  seconds: ['second', 'seconds'],
};

/**
 * `value` `unit`s as whole seconds: `windowToSeconds("7", "days")` → `604800n`.
 * Throws unless `value` is a positive integer (no fractions: the protocol
 * carries whole seconds and this never rounds).
 */
export function windowToSeconds(value: string, unit: WindowUnit): bigint {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) throw new SyntaxError(`Not a whole number: "${value}"`);
  const n = BigInt(trimmed);
  if (n <= 0n) throw new RangeError('A window must be longer than zero');
  return n * WINDOW_UNIT_SECONDS[unit];
}

/** Largest unit that divides `seconds` exactly: `86400` → `{ value: 1n, unit: 'days' }`. */
export function splitWindow(seconds: bigint | string): { value: bigint; unit: WindowUnit } {
  const s = toBigInt(seconds);
  if (s > 0n) {
    for (const unit of WINDOW_UNITS_DESC) {
      const size = WINDOW_UNIT_SECONDS[unit];
      if (s % size === 0n) return { value: s / size, unit };
    }
  }
  return { value: s, unit: 'seconds' };
}

/** `86400` → `1 day`, `604800` → `7 days`, `90` → `90 seconds`. */
export function formatWindow(seconds: bigint | string): string {
  const { value, unit } = splitWindow(seconds);
  const [one, many] = WINDOW_NAMES[unit];
  return `${formatInteger(value)} ${value === 1n ? one : many}`;
}

/** `86400` → `per day`, `604800` → `per 7 days` (for "≤ 10 tx per day"). */
export function formatPerWindow(seconds: bigint | string): string {
  const { value, unit } = splitWindow(seconds);
  return value === 1n ? `per ${WINDOW_NAMES[unit][0]}` : `per ${formatWindow(seconds)}`;
}

// ---------------------------------------------------------------------------
// Chains
// ---------------------------------------------------------------------------

const CHAIN_NAMES: Readonly<Record<string, string>> = {
  '1': 'Ethereum',
  '10': 'OP Mainnet',
  '56': 'BNB Chain',
  '100': 'Gnosis',
  '137': 'Polygon',
  '8453': 'Base',
  '42161': 'Arbitrum One',
  '43114': 'Avalanche C-Chain',
  '17000': 'Holesky',
  '560048': 'Hoodi',
  '11155111': 'Sepolia',
  '31337': 'Local (Anvil)',
};

/** Human name of a well-known EVM chain id, or undefined. */
export function chainName(id: bigint | number | string): string | undefined {
  return CHAIN_NAMES[String(id)];
}
