import { Tooltip } from '@/components/ui/Tooltip';
import { cn } from '@/lib/cn';
import { type FormatAmountOptions, formatAmount } from '@/lib/format';

export interface AmountProps extends FormatAmountOptions {
  /** Base units (wei, token atoms) as bigint or an integer string. Never a JS number. */
  value: bigint | string;
  /** Token decimals (18 for ETH). */
  decimals: number;
  /** Unit symbol shown after the number: `ETH`, `USDC`. */
  symbol?: string;
  className?: string;
}

/**
 * Amount in the data face with tabular digits. Extra fraction digits are cut
 * (never rounded up); when that hides digits the exact value is in a tooltip.
 * No colour by default: if you colour a change, it already carries its sign.
 */
export function Amount({ value, decimals, symbol, className, ...options }: AmountProps) {
  const { text, exact, truncated } = formatAmount(value, decimals, options);
  const withSymbol = (s: string) => (symbol === undefined ? s : `${s} ${symbol}`);
  const node = (
    <span
      {...(truncated ? { tabIndex: 0 } : {})}
      className={cn('data rounded-sm whitespace-nowrap', truncated && 'focus-visible:focus-ring', className)}
    >
      <span {...(truncated ? { 'aria-hidden': true } : {})}>
        {text}
        {symbol !== undefined && <span className="text-text-muted"> {symbol}</span>}
      </span>
      {truncated && <span className="sr-only">{withSymbol(exact)}</span>}
    </span>
  );
  return truncated ? (
    <Tooltip content={withSymbol(exact)} data>
      {node}
    </Tooltip>
  ) : (
    node
  );
}
