import echoMarkUrl from '@/brand/logo/svg/3sigmas-echo-mark.svg';
import lockupUrl from '@/brand/logo/svg/3sigmas-lockup-on-dark.svg';
import markUrl from '@/brand/logo/svg/3sigmas-mark.svg';
import wordmarkUrl from '@/brand/logo/svg/3sigmas-wordmark-on-dark.svg';
import faviconUrl from '@/brand/icon/favicon.svg';
import { cn } from '@/lib/cn';
import { log } from '@/lib/log';

/**
 * Static logos from the brand assets in src/brand (never redrawn). The
 * brand guidelines' logo rules are enforced here:
 *
 * - minimum sizes (lockup ≥ 160px wide, echo mark ≥ 48px tall, mark ≥ 16px;
 *   below 24px the heavier favicon artwork is used); smaller requests are
 *   raised to the minimum and logged in dev
 * - clear space of half the mark's height on every side (`clearSpace`)
 * - static: these never animate (only <EchoMark />/<LogoReveal /> move)
 *
 * Never put the echo mark and the signature graphic in the same view.
 */
export type LogoVariant = 'lockup' | 'wordmark' | 'mark' | 'echo';

interface Art {
  src: string;
  /** Artboard width / height. */
  aspect: number;
  /** Height of the mark as a fraction of the artboard height (for clear space). */
  markRatio: number;
  /** Minimum rendered size in px, on the given axis. */
  min: { axis: 'width' | 'height'; px: number };
}

// Ratios measured from the SVG artboards: the mark is the 104-unit polyline
// plus a 16-unit stroke, scaled 0.7933 in the lockup and wordmark.
const ART: Record<LogoVariant, Art> = {
  lockup: { src: lockupUrl, aspect: 541 / 194, markRatio: 95.2 / 194, min: { axis: 'width', px: 160 } },
  wordmark: { src: wordmarkUrl, aspect: 541 / 171, markRatio: 95.2 / 171, min: { axis: 'height', px: 29 } },
  mark: { src: markUrl, aspect: 120 / 144, markRatio: 120 / 144, min: { axis: 'height', px: 16 } },
  echo: { src: echoMarkUrl, aspect: 190 / 150, markRatio: 120 / 150, min: { axis: 'height', px: 48 } },
};

export interface LogoProps {
  variant: LogoVariant;
  /** Rendered height in px (width follows the artboard). For `lockup` prefer `width`. */
  height?: number;
  /** Rendered width in px; overrides `height`. */
  width?: number;
  /** Pad by half the mark's height on every side. Default true. */
  clearSpace?: boolean;
  /** Default "3sigmas". Pass "" when the name is already present (decorative). */
  alt?: string;
  className?: string;
}

const MIN_DESCRIPTION: Record<LogoVariant, string> = {
  lockup: 'Primary lockup: at least 160px wide.',
  wordmark: 'Wordmark: mark at least 16px tall.',
  mark: 'Mark: at least 16px.',
  echo: 'Echo mark: at least 48px tall; use the plain mark below that.',
};

export function Logo({ variant, height, width, clearSpace = true, alt = '3sigmas', className }: LogoProps) {
  const art = ART[variant];
  let h = width === undefined ? (height ?? 32) : width / art.aspect;
  const requested = art.min.axis === 'width' ? h * art.aspect : h;
  if (requested < art.min.px) {
    if (import.meta.env.DEV) log.warn('logo below minimum size, raised', { variant, requested, min: art.min.px });
    h = art.min.axis === 'width' ? art.min.px / art.aspect : art.min.px;
  }
  // Below 24px the plain mark switches to the favicon artwork (square, redrawn heavier).
  const favicon = variant === 'mark' && h < 24;
  const src = favicon ? faviconUrl : art.src;
  const w = favicon ? h : h * art.aspect;
  const pad = clearSpace ? (h * art.markRatio) / 2 : 0;

  return (
    <span
      className={cn('inline-flex flex-none', className)}
      title={import.meta.env.DEV ? MIN_DESCRIPTION[variant] : undefined}
      style={{ padding: pad }}
    >
      <img src={src} alt={alt} width={Math.round(w)} height={Math.round(h)} draggable={false} className="block select-none" />
    </span>
  );
}
