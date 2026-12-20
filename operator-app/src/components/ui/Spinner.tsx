import { cn } from '@/lib/cn';

export type SpinnerSize = 14 | 16 | 20 | 24 | 32;

export interface SpinnerProps {
  /** Pixel size; the spinner is for small spaces only (< 48px). Use EchoLoader at 48px and up. Default 16. */
  size?: SpinnerSize;
  /** Accessible name; pass null when a parent already announces the busy state. Default "Loading". */
  label?: string | null;
  className?: string;
}

/**
 * Neutral spinner in `currentColor`. Under reduced motion it stops turning
 * (the arc stays visible, and the label still announces the state).
 */
export function Spinner({ size = 16, label = 'Loading', className }: SpinnerProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      className={cn('motion-safe:animate-spin', className)}
      {...(label === null ? { 'aria-hidden': true } : { role: 'img', 'aria-label': label })}
    >
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2.5" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2.5" strokeLinecap="square" />
    </svg>
  );
}
