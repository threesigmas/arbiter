import { Link, type LinkProps, useRouterState } from '@tanstack/react-router';
import type { LucideIcon } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';

import { ArbiterLockup } from '@/components/brand/ArbiterMark';
import { GlassLayer } from '@/components/ui/glass';
import { cn } from '@/lib/cn';

import { SCREEN_BAR_HEIGHT_CLASS, ScreenBarSlot } from './ScreenBar';

export interface NavItem {
  /** A registered route path (typed against the route tree). */
  to: NonNullable<LinkProps['to']>;
  label: string;
  icon: LucideIcon;
  /** Active only on an exact path match (use for `/`). Default false. */
  exact?: boolean;
  /** Small count next to the label (e.g. pending items). */
  badge?: number;
}

export interface AppShellProps {
  /** Primary navigation. Phones show these as a bottom bar: keep it to 5 or 6. */
  nav: readonly NavItem[];
  /** The footer status bar's content (a StatusBar). Full width at the bottom; a strip above the phone's bottom bar. */
  statusBar?: ReactNode;
  children: ReactNode;
  /**
   * The content region is the screen-change region (`.sg-route`) and the
   * chrome is named for view transitions (it stays still). Default true;
   * turn it off for previews: a view-transition name must be unique on the
   * page.
   */
  routeRegion?: boolean;
  className?: string;
}

function within(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`);
}

/** Index of the nav item for `pathname`, or -1. */
export function activeNavIndex(nav: readonly NavItem[], pathname: string): number {
  const path = pathname.replace(/\/+$/, '') || '/';
  return nav.findIndex((item) => (item.exact === true ? path === item.to : within(path, item.to)));
}

// The highlight's last position, so a shell that mounts in a new place (the
// standalone Settings screen has its own shell) glides from where the
// previous one left off instead of appearing.
let lastHighlight = -1;

/** Where the nav highlight is drawn: starts at the last position and moves to `index` on the next frame. */
function useHighlightIndex(index: number, remember: boolean): number {
  const [shown, setShown] = useState(() => (remember && lastHighlight >= 0 && index >= 0 ? lastHighlight : index));
  useEffect(() => {
    if (remember && index >= 0) lastHighlight = index;
    if (shown === index) return undefined;
    const frame = requestAnimationFrame(() => {
      setShown(index);
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [index, shown, remember]);
  return shown;
}

/**
 * The app frame. Layout follows the shell's own width (container queries),
 * not the viewport, so it also previews correctly inside /dev/design: a
 * sidebar from 768px up, a top bar + bottom nav below that.
 *
 * - The Arbiter lockup heads the sidebar (the phone's top bar); it is static.
 * - Each screen's fixed title bar (<ScreenBar>, 52px) sits above the content
 *   region, so content starts at the same height on every screen.
 * - The footer status bar spans the window; on phones it is a strip above
 *   the bottom bar.
 * - The active-nav highlight glides between items.
 *
 * Chrome is pane glass floating over the app's backdrop. Only the content
 * region scrolls, and only it moves on a screen change.
 */
export function AppShell({ nav, statusBar, children, routeRegion = true, className }: AppShellProps) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const active = activeNavIndex(nav, pathname);
  const highlight = useHighlightIndex(active, routeRegion);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const vt = (name: string) => (routeRegion ? name : undefined);

  return (
    <ScreenBarSlot.Provider value={slot}>
      <div className={cn('@container/shell flex h-dvh w-full flex-col text-text', className)}>
        <a
          href="#main"
          className="sr-only z-50 rounded-md bg-surface-raised px-4 py-2 text-sm focus-visible:not-sr-only focus-visible:absolute focus-visible:top-2 focus-visible:left-2"
        >
          Skip to content
        </a>
        <div className="flex min-h-0 flex-1 flex-col @3xl/shell:flex-row">
          {/* Desktop sidebar */}
          <aside className={cn('sg-glass m-3 mr-0 hidden w-[232px] flex-none flex-col @3xl/shell:flex', vt('app-vt-sidebar'))}>
            <GlassLayer depth={1}>
              <div className="flex h-[52px] flex-none items-center px-5">
                <ArbiterLockup height={22} />
              </div>
              <nav aria-label="Primary" className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
                <ul className="relative m-0 flex list-none flex-col gap-1 p-0">
                  {highlight >= 0 && (
                    <li
                      aria-hidden
                      className="app-nav-highlight pointer-events-none absolute inset-x-0 top-0 h-touch rounded-md bg-surface-hover shadow-[inset_2px_0_0_var(--text)]"
                      style={{ transform: `translateY(calc(${String(highlight)} * (var(--layout-touch-min) + var(--space-1))))` }}
                    />
                  )}
                  {nav.map((item) => (
                    <li key={item.to} className="relative">
                      <SidebarLink item={item} />
                    </li>
                  ))}
                </ul>
              </nav>
            </GlassLayer>
          </aside>

          {/* Phone top bar */}
          <header className={cn('sg-glass m-2 mb-0 flex h-[48px] flex-none items-center px-4 @3xl/shell:hidden', vt('app-vt-topbar'))}>
            <GlassLayer depth={1}>
              <ArbiterLockup height={20} />
            </GlassLayer>
          </header>

          <div className="flex min-h-0 min-w-0 flex-1 flex-col @3xl/shell:pt-3">
            <div className={cn(SCREEN_BAR_HEIGHT_CLASS, 'flex-none border-b border-border', vt('app-vt-titlebar'))}>
              <div ref={setSlot} className="mx-auto h-full w-full max-w-page px-4 @3xl/shell:px-6" />
            </div>
            <main
              id="main"
              tabIndex={-1}
              className={cn('min-h-0 min-w-0 flex-1 overflow-y-auto outline-none', routeRegion && 'sg-route')}
            >
              <div className="mx-auto w-full max-w-page px-4 py-5 @3xl/shell:px-6">{children}</div>
            </main>
          </div>
        </div>

        {statusBar !== undefined && (
          <footer
            aria-label="Status"
            className={cn(
              'sg-glass mx-2 mb-1 h-[28px] flex-none px-3 @3xl/shell:m-0 @3xl/shell:h-[30px] @3xl/shell:rounded-none',
              vt('app-vt-statusbar'),
            )}
          >
            <GlassLayer depth={1}>{statusBar}</GlassLayer>
          </footer>
        )}

        {/* Phone bottom nav */}
        <div className={cn('flex-none px-2 pt-0 pb-[max(var(--space-2),env(safe-area-inset-bottom))] @3xl/shell:hidden', vt('app-vt-bottomnav'))}>
          <nav aria-label="Primary" className="sg-glass overflow-hidden">
            <GlassLayer depth={1}>
              <ul className="relative m-0 flex list-none p-0">
                {highlight >= 0 && (
                  <li
                    aria-hidden
                    className="app-nav-highlight pointer-events-none absolute top-0 left-0 h-[2px] bg-text"
                    style={{ width: `${String(100 / nav.length)}%`, transform: `translateX(${String(highlight * 100)}%)` }}
                  />
                )}
                {nav.map((item) => (
                  <li key={item.to} className="min-w-0 flex-1">
                    <BottomLink item={item} />
                  </li>
                ))}
              </ul>
            </GlassLayer>
          </nav>
        </div>
      </div>
    </ScreenBarSlot.Provider>
  );
}

function NavBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span className="data ml-auto inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-text px-1 text-xs leading-none text-bg">
      {count > 99 ? '99+' : count}
    </span>
  );
}

function badgeLabel(count: number | undefined): string | undefined {
  return count === undefined || count <= 0 ? undefined : `, ${String(count)} pending`;
}

function SidebarLink({ item }: { item: NavItem }) {
  const Icon = item.icon;
  const extra = badgeLabel(item.badge);
  return (
    <Link
      to={item.to}
      activeOptions={{ exact: item.exact ?? false }}
      className={cn(
        'sg-pressable relative flex h-touch items-center gap-3 rounded-md px-3 text-sm font-medium text-text-secondary',
        'hover:bg-surface-hover hover:text-text focus-visible:focus-ring',
        // Neutral active state ("green is earned"): text + weight here; the
        // gliding highlight behind the item draws the hover surface and a
        // --text bar, so it never relies on colour alone.
        'aria-[current=page]:font-semibold aria-[current=page]:text-text aria-[current=page]:hover:bg-transparent',
      )}
    >
      <Icon aria-hidden className="size-5" />
      <span className="truncate">{item.label}</span>
      {extra !== undefined && <span className="sr-only">{extra}</span>}
      {item.badge !== undefined && (
        <span aria-hidden className="ml-auto inline-flex">
          <NavBadge count={item.badge} />
        </span>
      )}
    </Link>
  );
}

function BottomLink({ item }: { item: NavItem }) {
  const Icon = item.icon;
  const extra = badgeLabel(item.badge);
  return (
    <Link
      to={item.to}
      activeOptions={{ exact: item.exact ?? false }}
      className={cn(
        'sg-pressable relative flex min-h-[56px] flex-col items-center justify-center gap-1 px-1 text-xs text-text-muted',
        'hover:text-text focus-visible:focus-ring',
        // Text + weight; the gliding --text bar along the top marks it too.
        'aria-[current=page]:font-semibold aria-[current=page]:text-text',
      )}
    >
      <span className="relative">
        <Icon aria-hidden className="size-5" />
        {item.badge !== undefined && item.badge > 0 && (
          <span
            aria-hidden
            className="data absolute -top-1 -right-2 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-text px-1 text-xs leading-none text-bg"
          >
            {item.badge > 99 ? '99+' : item.badge}
          </span>
        )}
      </span>
      <span className="max-w-full truncate">{item.label}</span>
      {extra !== undefined && <span className="sr-only">{extra}</span>}
    </Link>
  );
}
