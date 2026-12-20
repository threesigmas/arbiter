import { Tooltip } from '@/components/ui/Tooltip';
import { cn } from '@/lib/cn';
import { formatFingerprint, truncateFingerprint } from '@/lib/format';

import { Address, type AddressProps } from './Address';
import { CopyButton } from './CopyButton';

export type HashProps = Omit<AddressProps, 'noun'> & { noun?: string };

/** Transaction / block / content hash. Same treatment as Address (`0x1234…abcd`). */
export function Hash({ noun = 'hash', ...rest }: HashProps) {
  return <Address noun={noun} {...rest} />;
}

export interface FingerprintProps {
  /** Hex fingerprint (any of `0x…`, `ab:cd`, plain). */
  value: string;
  /** Show every group instead of the first and last two. Default false. */
  full?: boolean;
  copy?: boolean;
  className?: string;
}

/** Key fingerprint as upper-case 4-character groups: `AB12 CD34 … 1122 3344`. */
export function Fingerprint({ value, full = false, copy = true, className }: FingerprintProps) {
  const all = formatFingerprint(value);
  const shown = full ? all : truncateFingerprint(value);
  const truncated = shown !== all;
  const text = (
    <span
      {...(truncated ? { tabIndex: 0 } : {})}
      className={cn('data rounded-sm text-text', full && 'break-words', truncated && 'focus-visible:focus-ring')}
    >
      {truncated ? (
        <>
          <span aria-hidden>{shown}</span>
          <span className="sr-only">{all}</span>
        </>
      ) : (
        shown
      )}
    </span>
  );
  return (
    <span className={cn('inline-flex max-w-full items-center gap-1 align-middle', className)}>
      {truncated ? (
        <Tooltip content={all} data>
          {text}
        </Tooltip>
      ) : (
        text
      )}
      {copy && <CopyButton value={all.replaceAll(' ', '')} label="Copy fingerprint" />}
    </span>
  );
}
