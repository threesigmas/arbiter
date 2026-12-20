import { Tooltip } from '@/components/ui/Tooltip';
import { cn } from '@/lib/cn';
import { truncateHex } from '@/lib/format';

import { CopyButton } from './CopyButton';

export interface AddressProps {
  /** Full address (0x-prefixed for EVM). */
  value: string;
  /** Hex digits kept on each side. Default 4: `0x1234…abcd`. */
  chars?: number;
  /** Show the full value instead of truncating (it wraps). Default false. */
  full?: boolean;
  /** Show the copy button. Default true. */
  copy?: boolean;
  /** Accessible noun for the copy button. Default "address". */
  noun?: string;
  className?: string;
}

/** Address in the data face: consistent truncation, full value in a tooltip, copy to clipboard. */
export function Address({ value, chars = 4, full = false, copy = true, noun = 'address', className }: AddressProps) {
  const shown = full ? value : truncateHex(value, chars);
  const truncated = shown !== value;
  const text = (
    <span
      // Focusable only when there is hidden content to reveal.
      {...(truncated ? { tabIndex: 0 } : {})}
      className={cn('data rounded-sm text-text', full && 'break-all', truncated && 'focus-visible:focus-ring')}
    >
      {truncated ? (
        <>
          <span aria-hidden>{shown}</span>
          <span className="sr-only">{value}</span>
        </>
      ) : (
        shown
      )}
    </span>
  );
  return (
    <span className={cn('inline-flex max-w-full items-center gap-1 align-middle', className)}>
      {truncated ? (
        <Tooltip content={value} data>
          {text}
        </Tooltip>
      ) : (
        text
      )}
      {copy && <CopyButton value={value} label={`Copy ${noun}`} />}
    </span>
  );
}
