import { CircleAlert, RotateCw } from 'lucide-react';
import { type TransitionEvent, useEffect, useRef, useState } from 'react';

import { LogoReveal } from '@/brand/motion/react.js';
import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/cn';
import { prefersReducedMotion } from '@/lib/motion';

/** Duration of the echo-mark → wordmark hand-off. */
export const REVEAL_MS = 1600;
/**
 * Safety net only: if no `transitionend` arrives (e.g. a webview without
 * `@property` support, where the custom property cannot transition), the
 * reveal still resolves this long after the transition should have finished.
 */
const REVEAL_GRACE_MS = 400;

export interface BootScreenError {
  /** Plain statement of what failed: "Could not reach the Arbiter daemon." */
  title: string;
  /** What to check or do next. */
  message?: string;
  onRetry?: () => void;
  retryLabel?: string;
  /** Retry in flight. */
  retrying?: boolean;
}

export interface BootScreenProps {
  /** One-line status under the mark: "Connecting to the daemon…". */
  status: string;
  /** Flip to true when booting is done: the echo mark closes into the wordmark. */
  ready: boolean;
  /** Replaces the mark with a message and a retry action (never an endless pulse). */
  error?: BootScreenError | undefined;
  /** Called once when the reveal has finished (immediately under reduced motion). Navigate on it. */
  onRevealed?: () => void;
  className?: string;
}

/**
 * Full-screen boot state. Pure and prop-driven: the route maps the typed
 * connection state (from the generated bindings) onto `status`/`ready`/`error`.
 *
 * While `ready` is false the brandkit's <LogoReveal /> sits at progress 0,
 * which is the open, pulsing echo mark; `ready` glides it to 1, the still
 * wordmark, over 1600ms. One component for both phases, so the hand-off
 * has no jump.
 */
export function BootScreen({ status, ready, error, onRevealed, className }: BootScreenProps) {
  // Start at progress 0 for one frame even if `ready` is already true, so the
  // reveal still plays (a transition needs a change to transition from).
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      setArmed(true);
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, []);

  const revealing = ready && armed && error === undefined;

  // Fire onRevealed exactly once per reveal.
  const firedRef = useRef(false);
  const onRevealedRef = useRef(onRevealed);
  useEffect(() => {
    onRevealedRef.current = onRevealed;
  });

  const finish = () => {
    if (firedRef.current) return;
    firedRef.current = true;
    onRevealedRef.current?.();
  };

  useEffect(() => {
    if (!revealing) {
      firedRef.current = false;
      return undefined;
    }
    // Reduced motion: logo-motion.css turns the transition off, so the
    // progress jumps and there is no transitionend to wait for.
    if (prefersReducedMotion()) {
      finish();
      return undefined;
    }
    const fallback = window.setTimeout(finish, REVEAL_MS + REVEAL_GRACE_MS);
    return () => {
      window.clearTimeout(fallback);
    };
  }, [revealing]);

  const onTransitionEnd = (event: TransitionEvent<SVGSVGElement>) => {
    if (event.target !== event.currentTarget) return;
    if (event.propertyName === '--sg-logo-progress' && revealing) finish();
  };

  return (
    <main
      aria-busy={!ready && error === undefined}
      className={cn('flex min-h-dvh flex-col items-center justify-center gap-7 bg-bg px-5 py-8 text-center', className)}
    >
      {error === undefined ? (
        <>
          <div className="flex items-center justify-center py-6" data-testid="boot-logo">
            <LogoReveal
              progress={revealing ? 1 : 0}
              transitionMs={REVEAL_MS}
              onTransitionEnd={onTransitionEnd}
              className="block h-auto w-[min(64vw,280px)]"
            />
          </div>
          <p role="status" aria-live="polite" className="m-0 min-h-[1.5em] text-sm text-text-muted">
            {status}
          </p>
        </>
      ) : (
        <div role="alert" className="flex max-w-[44ch] flex-col items-center gap-5">
          <span className="flex size-8 items-center justify-center rounded-lg bg-down-tint text-down [&_svg.lucide]:size-6">
            <CircleAlert aria-hidden />
          </span>
          <div className="flex flex-col gap-2">
            <h1 className="m-0 text-xl font-semibold leading-snug text-text">{error.title}</h1>
            {error.message !== undefined && <p className="m-0 text-sm text-text-secondary">{error.message}</p>}
          </div>
          {error.onRetry !== undefined && (
            <Button
              variant="primary"
              size="lg"
              icon={<RotateCw aria-hidden />}
              loading={error.retrying ?? false}
              onClick={error.onRetry}
            >
              {error.retryLabel ?? 'Try again'}
            </Button>
          )}
        </div>
      )}
    </main>
  );
}
