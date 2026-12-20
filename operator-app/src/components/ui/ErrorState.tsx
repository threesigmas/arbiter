import { CircleAlert, RotateCw } from 'lucide-react';
import type { ReactNode } from 'react';

import { cn } from '@/lib/cn';

import { Button } from './Button';

export interface ErrorStateProps {
  /** What failed, plainly: "Could not load wallets." */
  title?: ReactNode;
  /** Detail or next step. Never raw stack traces or secrets. */
  message?: ReactNode;
  /** Retry handler; omit for errors a retry cannot fix. */
  onRetry?: () => void;
  retryLabel?: string;
  /** Retry in flight: the button shows its loading state. */
  retrying?: boolean;
  /** `compact` for inline use inside a panel or table. */
  size?: 'default' | 'compact';
  className?: string;
}

/** Failure with a way forward. Announced via role="alert". */
export function ErrorState({
  title = 'Something went wrong.',
  message,
  onRetry,
  retryLabel = 'Try again',
  retrying = false,
  size = 'default',
  className,
}: ErrorStateProps) {
  const compact = size === 'compact';
  return (
    <div
      role="alert"
      className={cn(
        'flex flex-col gap-3',
        compact ? 'items-start px-4 py-4' : 'items-center px-5 py-7 text-center',
        className,
      )}
    >
      <div className={cn('flex gap-3', compact ? 'items-start' : 'flex-col items-center')}>
        <span
          className={cn(
            'flex flex-none items-center justify-center rounded-md bg-down-tint text-down',
            compact ? 'size-6 [&_svg.lucide]:size-[18px]' : 'size-7 [&_svg.lucide]:size-5',
          )}
        >
          <CircleAlert aria-hidden />
        </span>
        <div className="flex max-w-[48ch] flex-col gap-1">
          <p className="m-0 text-md font-medium text-text">{title}</p>
          {message !== undefined && <p className="m-0 text-sm text-text-secondary">{message}</p>}
        </div>
      </div>
      {onRetry !== undefined && (
        <Button variant="secondary" icon={<RotateCw aria-hidden />} loading={retrying} onClick={onRetry}>
          {retryLabel}
        </Button>
      )}
    </div>
  );
}
