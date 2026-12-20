import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { Logo } from '@/components/brand/Logo';
import { GlassLayer } from '@/components/ui/glass';
import { cn } from '@/lib/cn';

export interface PageFrameProps {
  children: ReactNode;
  /** Content column width: `narrow` 440px (vault), `default` 480px, `wide` 960px (two columns). */
  width?: 'narrow' | 'default' | 'wide';
  /** Top bar with the mark and an About link. Onboarding shows its own lockup instead. Default true. */
  topBar?: boolean;
  /** Centre the column vertically. Default false. */
  center?: boolean;
  className?: string;
}

const widths = { narrow: 'max-w-[440px]', default: 'max-w-[480px]', wide: 'max-w-[960px]' } as const;

/**
 * Frame for the screens outside the app shell (onboarding, connect, vault).
 * The mark is static; the lockup, when a screen shows it, is static too.
 *
 * Like AppShell: the window does not scroll, the top bar is pane glass over
 * the backdrop, and the content region scrolls and is the screen-change
 * region (`.sg-route`), so only it travels between screens.
 */
export function PageFrame({ children, width = 'default', topBar = true, center = false, className }: PageFrameProps) {
  return (
    <div className="flex h-dvh flex-col text-text">
      {topBar && (
        <header className="sg-glass m-2 mb-0 flex h-[56px] flex-none items-center gap-3 px-4">
          <GlassLayer depth={1}>
          <Logo variant="mark" height={24} clearSpace={false} alt="" />
          <span className="text-md font-semibold">Arbiter</span>
          <span className="sr-only">by 3sigmas</span>
          <Link
            to="/about"
            className="sg-pressable ml-auto inline-flex min-h-touch items-center rounded-md px-3 text-sm text-text-secondary hover:bg-surface-hover hover:text-text focus-visible:focus-ring"
          >
            About
          </Link>
          </GlassLayer>
        </header>
      )}
      <main id="main" className="sg-route flex min-h-0 flex-1 flex-col overflow-y-auto">
        {/* my-auto centres the column when it is shorter than the region and scrolls it when taller. */}
        <div className={cn('flex justify-center px-4 py-7', center && 'my-auto')}>
          <div className={cn('flex w-full flex-col gap-6', widths[width], className)}>{children}</div>
        </div>
      </main>
    </div>
  );
}
