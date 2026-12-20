import { Tooltip } from '@/components/ui/Tooltip';
import { cn } from '@/lib/cn';
import { formatRelative, formatTimestamp, type TimeInput, type TimestampStyle, type TimeUnit, toDate } from '@/lib/format';

export interface TimestampProps {
  value: TimeInput;
  /** Unit for numeric/bigint epochs. Default 'ms'. */
  unit?: TimeUnit;
  /** `relative` shows "5 minutes ago"; the absolute time is in the tooltip. Default 'datetime'. */
  format?: TimestampStyle | 'relative';
  /** Reference time for `relative` (tests, synchronised lists). Default now. */
  now?: Date;
  /** IANA zone; default the system zone. */
  timeZone?: string;
  className?: string;
}

/** A <time> in the data face, absolute UTC ISO value in the tooltip. */
export function Timestamp({ value, unit = 'ms', format = 'datetime', now, timeZone, className }: TimestampProps) {
  const date = toDate(value, unit);
  if (Number.isNaN(date.getTime())) {
    return <span className={cn('data text-text-muted', className)}>Invalid date</span>;
  }
  const shown = format === 'relative' ? formatRelative(date, now) : formatTimestamp(date, format, timeZone);
  const iso = date.toISOString();
  return (
    <Tooltip content={format === 'relative' ? `${formatTimestamp(date, 'datetime', timeZone)} (${iso})` : iso} data>
      <time dateTime={iso} tabIndex={0} className={cn('data rounded-sm whitespace-nowrap focus-visible:focus-ring', className)}>
        {shown}
      </time>
    </Tooltip>
  );
}
