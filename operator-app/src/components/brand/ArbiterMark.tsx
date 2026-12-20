import { cn } from '@/lib/cn';

/**
 * The Arbiter mark ("echo" A): an open chevron with a smaller one nested
 * inside at half opacity, drawn in the 3sigmas mark's stroke language (a
 * 16-unit line, mitred joins, square ends) on the same 120 x 144 artboard.
 *
 * This is the app's own logo, not a 3sigmas asset: it lives here rather than
 * in src/brand. The stroke is `currentColor`, so the colour comes from a
 * token class (`text-accent` by default); there is no colour literal in it.
 * The same geometry is in the app icon source (src-tauri/icons/source) and
 * the favicon (public/favicon.svg).
 */
export const ARBITER_MARK_ASPECT = 120 / 144;

export interface ArbiterMarkProps {
  /** Rendered height in px; the width follows the 120:144 artboard. */
  height?: number;
  /** Accessible name. Default "" (decorative): pass "Arbiter" when the name is not shown next to it. */
  title?: string;
  className?: string;
}

export function ArbiterMark({ height = 32, title = '', className }: ArbiterMarkProps) {
  const labelled = title !== '';
  return (
    <svg
      viewBox="0 0 120 144"
      width={Math.round(height * ARBITER_MARK_ASPECT)}
      height={height}
      className={cn('block flex-none text-accent', className)}
      {...(labelled ? { role: 'img', 'aria-label': title } : { 'aria-hidden': true })}
      focusable="false"
    >
      <g
        transform="translate(10 12)"
        fill="none"
        stroke="currentColor"
        strokeWidth={16}
        strokeLinejoin="miter"
        strokeMiterlimit={2}
        strokeLinecap="square"
      >
        <polyline points="8,112 50,8 92,112" />
        <polyline points="35,112 50,75 65,112" strokeOpacity={0.5} />
      </g>
    </svg>
  );
}

export interface ArbiterLockupProps {
  /** Height of the mark in px; the word is sized from it. Default 22 (the sidebar). */
  height?: number;
  className?: string;
}

/**
 * Mark + the word "arbiter" (lowercase, Space Grotesk 600, tracked -0.02em),
 * as in the app shell. Static: it never animates. Read as "Arbiter".
 */
export function ArbiterLockup({ height = 22, className }: ArbiterLockupProps) {
  return (
    <span
      role="img"
      aria-label="Arbiter"
      className={cn('inline-flex flex-none items-center font-semibold leading-none tracking-[-0.02em] text-text select-none', className)}
      // Word size and gap follow the mark (CSSOM style: allowed by the CSP).
      style={{ gap: Math.round(height * 0.28), fontSize: Math.round(height * 0.82) }}
    >
      <ArbiterMark height={height} />
      <span aria-hidden>arbiter</span>
    </span>
  );
}
