import { ArrowLeft } from 'lucide-react';
import { createContext, type ReactNode, useContext } from 'react';
import { createPortal } from 'react-dom';

import { cn } from '@/lib/cn';

/**
 * The fixed title bar of a screen: the title on the left (after a back arrow
 * on sub-pages) and the screen's single primary action on the right.
 *
 * AppShell owns the bar (52px, outside the scrolling, travelling content
 * region), so every screen's content starts at the same height and the bar
 * stays still on a screen change; only its text cross-fades. A screen
 * renders <ScreenBar> anywhere in its tree and the bar's content is portalled
 * into the shell's slot. Outside a shell (tests, previews) it renders in
 * place with the same height.
 */

/** The shell's slot element; `null` until mounted, `undefined` outside a shell. */
export const ScreenBarSlot = createContext<HTMLElement | null | undefined>(undefined);

/** Height of the title bar. */
export const SCREEN_BAR_HEIGHT_CLASS = 'h-[52px]';

export interface ScreenBarProps {
  title: ReactNode;
  /** The screen's primary action (at most one accent button per view). */
  action?: ReactNode;
  /** A back link (see {@link backLinkClasses}), shown before the title on sub-pages. */
  back?: ReactNode;
}

export function ScreenBar({ title, action, back }: ScreenBarProps) {
  const slot = useContext(ScreenBarSlot);
  const bar = (
    <div className="flex h-full min-w-0 items-center gap-2">
      {back}
      <h1 className="m-0 min-w-0 truncate text-md font-semibold">{title}</h1>
      {action !== undefined && <div className="ml-auto flex flex-none items-center gap-2 pl-3">{action}</div>}
    </div>
  );
  if (slot === undefined) return <div className={cn(SCREEN_BAR_HEIGHT_CLASS, 'flex-none')}>{bar}</div>;
  if (slot === null) return null;
  return createPortal(bar, slot);
}

/** Classes for the back link in the title bar: a 44px square with an arrow. Give it an aria-label. */
export const backLinkClasses =
  'sg-pressable -ml-2 inline-flex size-touch flex-none items-center justify-center rounded-md text-text-secondary hover:bg-surface-hover hover:text-text focus-visible:focus-ring';

/** The arrow inside a back link. */
export function BackArrow() {
  return <ArrowLeft aria-hidden className="size-5" />;
}
