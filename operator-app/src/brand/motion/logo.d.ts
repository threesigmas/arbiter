export * from './geometry.js';

export interface LogoOptions {
  /** 0 is the open, pulsing echo mark; 1 the closed mark (echo) or the finished wordmark (reveal). Clamped to 0–1. Leave out to drive it from CSS. */
  progress?: number;
  /** Run the pulse while the echo is open. Default true. */
  pulse?: boolean;
  /** Build the echo up on mount, one sigma at a time. Default true. */
  intro?: boolean;
  /** Reveal only: how large the echo mark opens, relative to the wordmark. Default 2.6; 1 keeps it in place. */
  zoom?: number;
  /** Glide to a new progress over this many milliseconds instead of jumping. Default 0. */
  transitionMs?: number;
  /** Accessible name. Default "3sigmas"; pass null or "" to hide the logo from assistive tech. */
  label?: string | null;
  /** Extra classes on the <svg>. */
  className?: string;
  /** Extra inline styles on the <svg>, custom properties included. */
  style?: Record<string, string | number>;
  /** Extra attributes on the <svg> (string renderer only). */
  attrs?: Record<string, string | number>;
}

export type LogoTree = [tag: string, attrs: Record<string, any>, children?: LogoTree[]];

export function echoMarkTree(opts?: LogoOptions): LogoTree;
export function logoRevealTree(opts?: LogoOptions): LogoTree;
export function toSVG(tree: LogoTree): string;
export function echoMarkSVG(opts?: LogoOptions): string;
export function logoRevealSVG(opts?: LogoOptions): string;
export function setLogoProgress(el: HTMLElement | SVGElement, progress: number): void;
