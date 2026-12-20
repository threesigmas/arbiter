import { useSyncExternalStore } from 'react';

/**
 * The brand kit's in-app motion and glass switches on <html>:
 *
 * - `data-sg-motion="reduced"`: every recipe becomes a 120 ms cross-fade, as
 *   under `prefers-reduced-motion: reduce` (the logo motion and loaders still
 *   follow only the media query);
 * - `data-sg-glass="solid"`: glass falls back to solid ink and runs no blur,
 *   as under `prefers-reduced-transparency: reduce` or without
 *   `backdrop-filter`.
 *
 * The OS settings apply through the media queries on their own; these only
 * add an override (the /dev/design review toggles, or a future setting).
 */

export type MotionOverride = 'system' | 'reduced';
export type GlassOverride = 'system' | 'solid';

const MOTION_ATTR = 'data-sg-motion';
const GLASS_ATTR = 'data-sg-glass';

export function motionOverride(root: HTMLElement = document.documentElement): MotionOverride {
  return root.getAttribute(MOTION_ATTR) === 'reduced' ? 'reduced' : 'system';
}

export function glassOverride(root: HTMLElement = document.documentElement): GlassOverride {
  return root.getAttribute(GLASS_ATTR) === 'solid' ? 'solid' : 'system';
}

export function setMotionOverride(value: MotionOverride, root: HTMLElement = document.documentElement): void {
  if (value === 'reduced') root.setAttribute(MOTION_ATTR, 'reduced');
  else root.removeAttribute(MOTION_ATTR);
}

export function setGlassOverride(value: GlassOverride, root: HTMLElement = document.documentElement): void {
  if (value === 'solid') root.setAttribute(GLASS_ATTR, 'solid');
  else root.removeAttribute(GLASS_ATTR);
}

function subscribe(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: [MOTION_ATTR, GLASS_ATTR] });
  return () => {
    observer.disconnect();
  };
}

/** The current overrides; re-renders when either attribute changes. */
export function useAppearanceOverrides(): { motion: MotionOverride; glass: GlassOverride } {
  const motion = useSyncExternalStore(subscribe, () => motionOverride(), () => 'system' as const);
  const glass = useSyncExternalStore(subscribe, () => glassOverride(), () => 'system' as const);
  return { motion, glass };
}
