import { describe, expect, it } from 'vitest';

import {
  chainName,
  formatAmount,
  formatFingerprint,
  formatInteger,
  formatPerWindow,
  formatRelative,
  formatTimestamp,
  formatUnits,
  formatWindow,
  groupDigits,
  MINUS,
  parseUnits,
  splitWindow,
  toDate,
  truncateAddress,
  truncateFingerprint,
  truncateMiddle,
  windowToSeconds,
} from './format';

const ADDRESS = '0x52908400098527886E0F7030069857D2E4169EE7';

describe('truncation', () => {
  it('truncates addresses as 0x1234…abcd', () => {
    expect(truncateAddress(ADDRESS)).toBe('0x5290…9EE7');
    expect(truncateAddress(ADDRESS, 6)).toBe('0x529084…169EE7');
  });

  it('leaves short values alone', () => {
    expect(truncateAddress('0x1234abcd')).toBe('0x1234abcd');
    expect(truncateMiddle('abcdefghi', 4, 4)).toBe('abcdefghi');
    expect(truncateMiddle('abcdefghij', 4, 4)).toBe('abcd…ghij');
  });

  it('handles values without 0x', () => {
    expect(truncateAddress('deadbeefcafebabe')).toBe('dead…babe');
  });
});

describe('formatUnits / parseUnits', () => {
  it('converts wei exactly, beyond Number precision', () => {
    expect(formatUnits(1_500_000_000_000_000_000n, 18)).toBe('1.5');
    expect(formatUnits('123456789012345678901234567890', 18)).toBe('123456789012.34567890123456789');
    expect(formatUnits(1n, 18)).toBe('0.000000000000000001');
    expect(formatUnits(0n, 18)).toBe('0');
    expect(formatUnits(-25n, 1)).toBe('-2.5');
    expect(formatUnits(42n, 0)).toBe('42');
  });

  it('rejects non-integers', () => {
    expect(() => formatUnits('1.5', 18)).toThrow(SyntaxError);
    expect(() => formatUnits('abc', 18)).toThrow(SyntaxError);
    expect(() => formatUnits(1n, -1)).toThrow(RangeError);
  });

  it('parses decimals into base units', () => {
    expect(parseUnits('1.5', 18)).toBe(1_500_000_000_000_000_000n);
    expect(parseUnits('.5', 6)).toBe(500_000n);
    expect(parseUnits('7', 6)).toBe(7_000_000n);
    expect(parseUnits(`${MINUS}0.25`, 2)).toBe(-25n);
    expect(parseUnits('0.000000000000000001', 18)).toBe(1n);
  });

  it('never rounds silently', () => {
    expect(() => parseUnits('0.1234567', 6)).toThrow(RangeError);
    expect(() => parseUnits('1e18', 18)).toThrow(SyntaxError);
    expect(() => parseUnits('', 18)).toThrow(SyntaxError);
    expect(() => parseUnits('.', 18)).toThrow(SyntaxError);
  });

  it('round-trips', () => {
    for (const v of [0n, 1n, 10n ** 18n, 123_456_789_123_456_789_123n, -987_654_321n]) {
      expect(parseUnits(formatUnits(v, 18), 18)).toBe(v);
    }
  });
});

describe('formatAmount', () => {
  it('groups and cuts (never rounds up) the fraction', () => {
    const r = formatAmount(1_234_567_891_234_567_891_234n, 18);
    expect(r.text).toBe('1,234.567891');
    expect(r.exact).toBe('1234.567891234567891234');
    expect(r.truncated).toBe(true);
    expect(formatAmount(999_999_999n, 9, { maxFractionDigits: 2 }).text).toBe('0.99');
  });

  it('marks exact values as not truncated', () => {
    const r = formatAmount(1_500_000n, 6);
    expect(r).toEqual({ text: '1.5', exact: '1.5', truncated: false });
  });

  it('uses a real minus and optional plus', () => {
    expect(formatAmount(-1_500_000n, 6).text).toBe(`${MINUS}1.5`);
    expect(formatAmount(1_500_000n, 6, { signed: true }).text).toBe('+1.5');
    expect(formatAmount(0n, 6, { signed: true }).text).toBe('0');
  });

  it('pads to minFractionDigits', () => {
    expect(formatAmount(1_000_000n, 6, { minFractionDigits: 2 }).text).toBe('1.00');
  });

  it('shows dust as a bound instead of zero', () => {
    expect(formatAmount(1n, 18).text).toBe('<0.000001');
    expect(formatAmount(-1n, 18).text).toBe(`>${MINUS}0.000001`);
    expect(formatAmount(1n, 18).truncated).toBe(true);
  });

  it('can skip grouping', () => {
    expect(formatAmount(1_234_000_000n, 6, { grouping: false }).text).toBe('1234');
  });
});

describe('integers', () => {
  it('groups digits', () => {
    expect(groupDigits('1234567')).toBe('1,234,567');
    expect(groupDigits('123')).toBe('123');
    expect(formatInteger(-1234n)).toBe(`${MINUS}1,234`);
    expect(formatInteger(11155111)).toBe('11,155,111');
  });
});

describe('fingerprints', () => {
  it('groups hex', () => {
    expect(formatFingerprint('0xab12cd34ef56')).toBe('AB12 CD34 EF56');
    expect(formatFingerprint('ab:12:cd:34')).toBe('AB12 CD34');
  });

  it('truncates to the first and last groups', () => {
    const fp = 'ab12cd34ef567890aabbccdd11223344';
    expect(truncateFingerprint(fp)).toBe('AB12 CD34 … 1122 3344');
    expect(truncateFingerprint('ab12cd34ef56')).toBe('AB12 CD34 EF56');
  });
});

describe('time', () => {
  const date = new Date(Date.UTC(2026, 11, 18, 14, 3, 22));

  it('normalises epoch inputs', () => {
    expect(toDate(1_797_602_602n, 's').getTime()).toBe(1_797_602_602_000);
    expect(toDate(1_797_602_602, 's').getTime()).toBe(1_797_602_602_000);
    expect(toDate('2026-12-18T14:03:22Z').getTime()).toBe(date.getTime());
  });

  it('formats in a fixed 24-hour order', () => {
    expect(formatTimestamp(date, 'datetime', 'UTC')).toBe('18 Dec 2026, 14:03:22');
    expect(formatTimestamp(date, 'date', 'UTC')).toBe('18 Dec 2026');
    expect(formatTimestamp(date, 'time', 'UTC')).toBe('14:03:22');
  });

  it('formats relative time', () => {
    expect(formatRelative(new Date(date.getTime() - 10_000), date)).toBe('just now');
    expect(formatRelative(new Date(date.getTime() - 5 * 60_000), date)).toBe('5 minutes ago');
    expect(formatRelative(new Date(date.getTime() + 2 * 3_600_000), date)).toBe('in 2 hours');
    expect(formatRelative(new Date(date.getTime() - 86_400_000), date)).toBe('yesterday');
  });
});

describe('chainName', () => {
  it('knows common chains', () => {
    expect(chainName(1)).toBe('Ethereum');
    expect(chainName(11155111n)).toBe('Sepolia');
    expect(chainName('999999')).toBeUndefined();
  });
});

describe('time windows', () => {
  it('converts number + unit to whole seconds', () => {
    expect(windowToSeconds('90', 'seconds')).toBe(90n);
    expect(windowToSeconds('15', 'minutes')).toBe(900n);
    expect(windowToSeconds('24', 'hours')).toBe(86_400n);
    expect(windowToSeconds(' 7 ', 'days')).toBe(604_800n);
    // Beyond Number precision stays exact.
    expect(windowToSeconds('106751991167300', 'days')).toBe(106_751_991_167_300n * 86_400n);
  });

  it('rejects fractions, signs and zero instead of rounding', () => {
    expect(() => windowToSeconds('1.5', 'hours')).toThrow(SyntaxError);
    expect(() => windowToSeconds('-1', 'hours')).toThrow(SyntaxError);
    expect(() => windowToSeconds('', 'hours')).toThrow(SyntaxError);
    expect(() => windowToSeconds('0', 'days')).toThrow(RangeError);
  });

  it('splits and formats windows by the largest exact unit', () => {
    expect(splitWindow('86400')).toEqual({ value: 1n, unit: 'days' });
    expect(splitWindow(5400n)).toEqual({ value: 90n, unit: 'minutes' });
    expect(splitWindow('0')).toEqual({ value: 0n, unit: 'seconds' });
    expect(formatWindow('86400')).toBe('1 day');
    expect(formatWindow('604800')).toBe('7 days');
    expect(formatWindow('3600')).toBe('1 hour');
    expect(formatWindow('90')).toBe('90 seconds');
    expect(formatPerWindow('3600')).toBe('per hour');
    expect(formatPerWindow('2592000')).toBe('per 30 days');
  });
});
