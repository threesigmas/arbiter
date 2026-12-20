/*
  Markup for the animated logo, framework-free. Pair with logo-motion.css.

  Both logos are built as one small element tree, so every renderer (the SVG
  string below, the React components in react.js) draws the same thing.
*/
import {
  MARK_POINTS,
  ECHO_SPACING,
  ECHO_VIEWBOX,
  ECHO_PLACEMENT,
  WORDMARK_VIEWBOX,
  WORDMARK_PLACEMENT,
  WORDMARK_LETTERS,
} from './geometry.js';

export * from './geometry.js';

const sigma = (cls) => ['polyline', { class: cls, points: MARK_POINTS }];
const shift = (layers) => `translate(${-layers * ECHO_SPACING} 0)`;

/* Each back layer sits at its open position in an outer group; the inner group
   is what the CSS slides onto the front layer. */
function echo(placement) {
  return ['g', { transform: placement }, [
    ['g', { transform: shift(2) }, [
      ['g', { class: 'sg-logo__layer sg-logo__layer--1' }, [
        sigma('sg-logo__out sg-logo__out--far'),
        sigma('sg-logo__out'),
        sigma('sg-logo__sigma sg-logo__sigma--1'),
      ]],
    ]],
    ['g', { transform: shift(1) }, [
      ['g', { class: 'sg-logo__layer sg-logo__layer--2' }, [
        sigma('sg-logo__sigma sg-logo__sigma--2'),
      ]],
    ]],
    sigma('sg-logo__sigma sg-logo__sigma--3'),
  ]];
}

const clamp01 = (n) => Math.min(1, Math.max(0, Number(n) || 0));

function root(variant, viewBox, opts, children) {
  const {
    progress,
    pulse = true,
    intro = true,
    zoom,
    transitionMs,
    label = '3sigmas',
    className,
    style,
    attrs,
  } = opts;

  const cls = ['sg-logo', `sg-logo--${variant}`];
  if (!pulse) cls.push('sg-logo--no-pulse');
  if (!intro) cls.push('sg-logo--no-intro');
  if (className) cls.push(className);

  const css = {};
  if (progress !== undefined) css['--sg-logo-progress'] = clamp01(progress);
  if (zoom !== undefined) css['--sg-logo-zoom'] = zoom;
  if (transitionMs !== undefined) css['--sg-logo-transition'] = `${transitionMs}ms`;
  Object.assign(css, style);

  const a11y = label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': 'true', focusable: 'false' };
  return ['svg', { class: cls.join(' '), viewBox, ...a11y, ...attrs, style: css }, children];
}

/**
 * The echo mark, pulsing: three sigmas, one in front of the other.
 * progress (default 0) closes it into the single mark.
 */
export function echoMarkTree(opts = {}) {
  return root('echo', ECHO_VIEWBOX, opts, [echo(ECHO_PLACEMENT)]);
}

/**
 * The wordmark, revealed from the echo mark: progress 0 is the pulsing echo
 * mark centred on the wordmark's box, progress 1 the finished wordmark.
 * Leave progress out to drive it from CSS (an animation or an ancestor's
 * --sg-logo-progress).
 */
export function logoRevealTree(opts = {}) {
  return root('reveal', WORDMARK_VIEWBOX, opts, [
    echo(WORDMARK_PLACEMENT),
    ['path', { class: 'sg-logo__letters', d: WORDMARK_LETTERS }],
  ]);
}

const escape = (v) => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const styleText = (style) => Object.entries(style).map(([k, v]) => `${k}: ${v}`).join('; ');

/** Serialise a tree to an SVG string. */
export function toSVG([tag, attrs, children = []]) {
  const attrText = Object.entries(attrs)
    .filter(([k, v]) => v !== undefined && v !== null && !(k === 'style' && !Object.keys(v).length))
    .map(([k, v]) => ` ${k}="${escape(k === 'style' ? styleText(v) : v)}"`)
    .join('');
  const xmlns = tag === 'svg' ? ' xmlns="http://www.w3.org/2000/svg"' : '';
  return `<${tag}${xmlns}${attrText}>${children.map(toSVG).join('')}</${tag}>`;
}

/** The pulsing echo mark as an SVG string. */
export const echoMarkSVG = (opts) => toSVG(echoMarkTree(opts));

/** The echo-mark-to-wordmark reveal as an SVG string. */
export const logoRevealSVG = (opts) => toSVG(logoRevealTree(opts));

/** Set the progress of a rendered logo (or any ancestor of one) without re-rendering. */
export function setLogoProgress(el, progress) {
  el.style.setProperty('--sg-logo-progress', String(clamp01(progress)));
}
