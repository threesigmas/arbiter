import { EchoMark } from '@/brand/motion/react.js';
import { cn } from '@/lib/cn';

/** The echo mark is never shown below this height (brand guidelines). */
export const ECHO_MIN_HEIGHT = 48;

export interface EchoLoaderProps {
  /** Height in px; values below 48 are raised to 48. Use <Spinner /> for small spaces. Default 64. */
  size?: number;
  /** Accessible name. Default "Loading". */
  label?: string;
  /** Status line under the mark, in --text-muted. */
  status?: string;
  className?: string;
}

/**
 * In-app loading state built on the brandkit's pulsing <EchoMark />. For
 * section- or page-level waits; once per view. Reduced motion: static mark.
 */
export function EchoLoader({ size = 64, label = 'Loading', status, className }: EchoLoaderProps) {
  const height = Math.max(ECHO_MIN_HEIGHT, size);
  return (
    <div role="status" aria-live="polite" className={cn('flex flex-col items-center gap-4', className)}>
      <EchoMark label={label} style={{ height, width: (height * 190) / 150 }} />
      {status !== undefined && <p className="m-0 text-sm text-text-muted">{status}</p>}
    </div>
  );
}
