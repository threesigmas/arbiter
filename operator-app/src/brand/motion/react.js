/*
  React components for the animated logo. Plain ESM (no JSX, no build step).
  Import logo-motion.css once in your app.

    import { EchoMark, LogoReveal } from '@3sigmas/brandkit/motion/react';
    import '@3sigmas/brandkit/motion/logo-motion.css';

    <EchoMark style={{ width: 96 }} />
    <LogoReveal progress={done ? 1 : 0} transitionMs={1600} />
*/
import { createElement, forwardRef } from 'react';
import { echoMarkTree, logoRevealTree } from './logo.js';

const OPTION_KEYS = ['progress', 'pulse', 'intro', 'zoom', 'transitionMs', 'label', 'className', 'style'];

const ATTR_NAMES = { class: 'className' };

function render([tag, attrs, children = []], key, rootProps) {
  const props = { key };
  for (const [k, v] of Object.entries(attrs)) props[ATTR_NAMES[k] ?? k] = v;
  if (rootProps) Object.assign(props, rootProps);
  return createElement(tag, props, ...children.map((child, i) => render(child, i)));
}

function component(build, displayName) {
  const Logo = forwardRef(function Logo(props, ref) {
    const opts = {};
    const rest = {};
    for (const [k, v] of Object.entries(props)) (OPTION_KEYS.includes(k) ? opts : rest)[k] = v;
    return render(build(opts), undefined, { ...rest, ref });
  });
  Logo.displayName = displayName;
  return Logo;
}

/** The echo mark, pulsing. */
export const EchoMark = component(echoMarkTree, 'EchoMark');

/** The echo mark closing into the wordmark, driven by `progress` (0 to 1). */
export const LogoReveal = component(logoRevealTree, 'LogoReveal');

export { setLogoProgress } from './logo.js';
