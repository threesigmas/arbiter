import type { ForwardRefExoticComponent, RefAttributes, SVGProps } from 'react';
import type { LogoOptions } from './logo.js';

export type LogoProps = Omit<LogoOptions, 'attrs' | 'style'> &
  Omit<SVGProps<SVGSVGElement>, 'ref' | 'style' | 'className'> & {
    style?: SVGProps<SVGSVGElement>['style'] & Record<`--${string}`, string | number>;
  };

type LogoComponent = ForwardRefExoticComponent<LogoProps & RefAttributes<SVGSVGElement>>;

/** The echo mark, pulsing. `progress` (default 0) closes it into the single mark. */
export const EchoMark: LogoComponent;
/** The echo mark closing into the wordmark, driven by `progress` (0 to 1). */
export const LogoReveal: LogoComponent;
export { setLogoProgress } from './logo.js';
