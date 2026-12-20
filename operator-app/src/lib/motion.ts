import { useEffect, useState, useSyncExternalStore } from 'react';

/**
 * Motion helpers on top of the brand motion system
 * (src/brand/css/motion.css). Every recipe is plain
 * CSS; JavaScript only decides *when* a class goes on, and reads the timing
 * tokens so its timers match the CSS.
 */

const QUERY = '(prefers-reduced-motion: reduce)';

function subscribe(onChange: () => void): () => void {
  if (typeof window.matchMedia !== 'function') return () => undefined;
  const mql = window.matchMedia(QUERY);
  mql.addEventListener('change', onChange);
  return () => {
    mql.removeEventListener('change', onChange);
  };
}

/** Current `prefers-reduced-motion: reduce` state (false where matchMedia is unavailable). */
export function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(QUERY).matches;
}

/** React hook form of {@link prefersReducedMotion}; re-renders when the OS setting changes. */
export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, prefersReducedMotion, () => false);
}

/**
 * Fallbacks for the timing tokens JavaScript needs, used where the brand
 * stylesheet is not loaded (unit tests). Same values as tokens.css.
 */
export const MOTION_FALLBACK_MS = {
  '--motion-load-show-after': 200,
  '--motion-load-min-visible': 480,
  '--motion-item-exit': 120,
  '--motion-item-enter': 280,
} as const;

export type MotionTimingToken = keyof typeof MOTION_FALLBACK_MS;

/**
 * Milliseconds of a timing token: either a bare duration (`200ms`) or a
 * recipe (`120ms cubic-bezier(…)`, whose first value is the duration).
 * Reads the live value, so reduced motion (which shortens the recipes in
 * tokens.css) is honoured.
 */
export function motionMs(token: MotionTimingToken, root: Element = document.documentElement): number {
  const raw = getComputedStyle(root).getPropertyValue(token).trim();
  const match = /^(-?\d*\.?\d+)(ms|s)\b/.exec(raw);
  if (match === null) return MOTION_FALLBACK_MS[token];
  const value = Number(match[1]);
  return match[2] === 's' ? value * 1000 : value;
}

export interface LoadingPhase {
  /** Render the loader (with `.sg-loader-in`, which keeps it invisible for the show-after time). */
  loader: boolean;
  /** The content replaces a loader the user saw: give it `.sg-content-in`. */
  arrived: boolean;
}

/**
 * The kit's loading rules (loading → content): the loader is mounted
 * at once but stays invisible for `--motion-load-show-after` (CSS), so quick
 * work never flashes one; once it has been visible it stays up at least
 * `--motion-load-min-visible`; content that replaces a visible loader
 * resolves in with `.sg-content-in`. Content that was quick enough to beat
 * the loader just appears.
 *
 * Only timing is decided here; nothing waits for an animation to end.
 */
export function useLoadingPhase(loading: boolean): LoadingPhase {
  // When the loader became visible (performance.now()), or null.
  const [shownAt, setShownAt] = useState<number | null>(null);
  const [arrived, setArrived] = useState(false);

  useEffect(() => {
    if (!loading) return undefined;
    const timer = window.setTimeout(() => {
      setShownAt(performance.now());
      setArrived(false);
    }, motionMs('--motion-load-show-after'));
    return () => {
      window.clearTimeout(timer);
    };
  }, [loading]);

  useEffect(() => {
    if (loading || shownAt === null) return undefined;
    const remaining = Math.max(0, shownAt + motionMs('--motion-load-min-visible') - performance.now());
    const timer = window.setTimeout(() => {
      setShownAt(null);
      setArrived(true);
    }, remaining);
    return () => {
      window.clearTimeout(timer);
    };
  }, [loading, shownAt]);

  return { loader: loading || shownAt !== null, arrived: !loading && shownAt === null && arrived };
}
