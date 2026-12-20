import { type ClassValue, clsx } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

/** tailwind-merge taught the brand scales defined in src/styles/app.css. */
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      spacing: ['control', 'control-lg', 'touch', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'px'],
      shadow: ['raised', 'overlay', 'focus'],
      text: ['xs', 'sm', 'base', 'md', 'lg', 'xl', '2xl', '3xl', '4xl', '5xl'],
      font: ['sans', 'display', 'data'],
    },
  },
});

/** Join class names; later Tailwind utilities win over earlier conflicting ones. */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
