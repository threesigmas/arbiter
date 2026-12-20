import { cn } from '@/lib/cn';

export interface SkeletonProps {
  className?: string;
  /** Text-line shape (rounded, 1em tall) instead of a block. */
  text?: boolean;
}

/**
 * Placeholder block while data loads. Decorative (aria-hidden): the loading
 * region should announce itself (e.g. aria-busy on the container).
 * Pulses only when motion is allowed.
 */
export function Skeleton({ className, text = false }: SkeletonProps) {
  return (
    <div
      aria-hidden
      className={cn(
        'bg-surface-hover motion-safe:animate-pulse',
        text ? 'h-[1em] rounded-sm' : 'rounded-md',
        className,
      )}
    />
  );
}
