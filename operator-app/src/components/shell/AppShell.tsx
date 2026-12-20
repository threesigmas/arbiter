import { Link, type LinkProps } from '@tanstack/react-router';
import { Bell, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import { Logo } from '@/components/brand/Logo';
import { GlassLayer } from '@/components/ui/glass';
import { Tooltip } from '@/components/ui/Tooltip';
import { cn } from '@/lib/cn';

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

export interface CalloutIndicatorProps {
  /** Number of items waiting for the operator; 0 hides the count. */
  count: number;
  /** Accessible description, e.g. "Pending approvals". The count is prepended. */
  label: string;
  onClick: () => void;
}

export interface AppShellProps {
  /** Primary navigation. Phones show these as a bottom bar: keep it to 5 or fewer. */
  nav: readonly NavItem[];
  /** Vault / connection state, e.g. a StatusPill. Shown at the bottom of the sidebar and in the phone top bar. */
  status?: ReactNode;
  /** Compact variant of `status` for the phone top bar. Defaults to `status`. */
  statusCompact?: ReactNode;
  /** Bell with a count for things that need the operator (approvals, callouts). */
  callout?: CalloutIndicatorProps;
  children: ReactNode;
  /**
   * The content region is the screen-change region (`.sg-route`): it travels
   * on navigation while the chrome stays put. Default true; turn it off for
   * previews (a view-transition name must be unique on the page).
   */
  routeRegion?: boolean;
  className?: string;
}

/**
 * The app frame. Layout follows the shell's own width (container queries),
 * not the viewport, so it also previews correctly inside /dev/design:
 * a sidebar from 768px up, a top bar + bottom nav below that.
 *
 * The 3sigmas wordmark in the sidebar is static (never animated). The
 * wordmark is used rather than the primary lockup because at sidebar width
 * the lockup's CAPITAL MANAGEMENT line would fall under 10px, below the
 * brand guidelines' minimum.
 *
 * Chrome is pane glass floating over the app's backdrop: the sidebar, or the phone's top bar and bottom nav. Only the content
 * region scrolls, and only it moves on a screen change.
 */
export function AppShell({ nav, status, statusCompact, callout, children, routeRegion = true, className }: AppShellProps) {
  return (
    <div className={cn('@container/shell h-dvh w-full text-text', className)}>
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-surface-raised px-4 py-2 text-sm focus-visible:not-sr-only focus-visible:absolute focus-visible:top-2 focus-visible:left-2"
      >
        Skip to content
      </a>
      <div className="flex h-full min-h-0 flex-col @3xl/shell:flex-row">
        {/* Desktop sidebar */}
        <aside className="sg-glass m-3 mr-0 hidden w-[248px] flex-none flex-col @3xl/shell:flex">
          <GlassLayer depth={1}>
          <div className="flex flex-col gap-1 px-3 pt-4 pb-2">
            <Logo variant="wordmark" height={36} />
            <span className="px-3 text-sm font-medium text-text-secondary">Arbiter</span>
          </div>
          <nav aria-label="Primary" className="min-h-0 flex-1 overflow-y-auto px-3 py-4">
            <ul className="m-0 flex list-none flex-col gap-1 p-0">
              {nav.map((item) => (
                <li key={item.to}>
                  <SidebarLink item={item} />
                </li>
              ))}
            </ul>
          </nav>
          {(status !== undefined || callout !== undefined) && (
            <div className="flex flex-col gap-3 border-t border-border p-4">
              {callout !== undefined && <CalloutButton {...callout} wide />}
              {status !== undefined && <div className="flex flex-wrap items-center gap-2">{status}</div>}
            </div>
          )}
          </GlassLayer>
        </aside>

        {/* Phone top bar */}
        <header className="sg-glass m-2 mb-0 flex h-[56px] flex-none items-center gap-3 px-4 @3xl/shell:hidden">
          <GlassLayer depth={1}>
          <Logo variant="mark" height={24} clearSpace={false} alt="" />
          <span className="text-md font-semibold">Arbiter</span>
          <span className="sr-only">by 3sigmas</span>
          <div className="ml-auto flex min-w-0 items-center gap-2">
            {(statusCompact ?? status) !== undefined && (
              <div className="flex min-w-0 items-center">{statusCompact ?? status}</div>
            )}
            {callout !== undefined && <CalloutButton {...callout} />}
          </div>
          </GlassLayer>
        </header>

        <main
          id="main"
          tabIndex={-1}
          className={cn('min-h-0 min-w-0 flex-1 overflow-y-auto outline-none', routeRegion && 'sg-route')}
        >
          <div className="mx-auto w-full max-w-page px-4 py-5 @3xl/shell:px-6 @3xl/shell:py-6">{children}</div>
        </main>

        {/* Phone bottom nav */}
        <div className="flex-none px-2 pt-0 pb-[max(var(--space-2),env(safe-area-inset-bottom))] @3xl/shell:hidden">
          <nav aria-label="Primary" className="sg-glass overflow-hidden">
            <GlassLayer depth={1}>
              <ul className="m-0 flex list-none p-0">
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
    </div>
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

function SidebarLink({ item }: { item: NavItem }) {
  const Icon = item.icon;
  return (
    <Link
      to={item.to}
      activeOptions={{ exact: item.exact ?? false }}
      className={cn(
        'sg-pressable flex min-h-touch items-center gap-3 rounded-md px-3 text-sm font-medium text-text-secondary',
        'hover:bg-surface-hover hover:text-text focus-visible:focus-ring',
        // Neutral active state ("green is earned"): the solid hover surface (the
        // kit's selected row on glass) + text + weight, plus a --text bar so it
        // never relies on colour alone.
        'aria-[current=page]:bg-surface-hover aria-[current=page]:font-semibold aria-[current=page]:text-text aria-[current=page]:shadow-[inset_2px_0_0_var(--text)]',
      )}
    >
      <Icon aria-hidden className="size-5" />
      <span className="truncate">{item.label}</span>
      {item.badge !== undefined && <NavBadge count={item.badge} />}
    </Link>
  );
}

function BottomLink({ item }: { item: NavItem }) {
  const Icon = item.icon;
  return (
    <Link
      to={item.to}
      activeOptions={{ exact: item.exact ?? false }}
      className={cn(
        'sg-pressable relative flex min-h-[56px] flex-col items-center justify-center gap-1 px-1 text-xs text-text-muted',
        'hover:text-text focus-visible:focus-ring',
        'aria-[current=page]:font-semibold aria-[current=page]:text-text aria-[current=page]:shadow-[inset_0_2px_0_var(--text)]',
      )}
    >
      <span className="relative">
        <Icon aria-hidden className="size-5" />
        {item.badge !== undefined && item.badge > 0 && (
          <span className="data absolute -top-1 -right-2 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-text px-1 text-xs leading-none text-bg">
            {item.badge > 99 ? '99+' : item.badge}
          </span>
        )}
      </span>
      <span className="max-w-full truncate">{item.label}</span>
    </Link>
  );
}

function CalloutButton({ count, label, onClick, wide = false }: CalloutIndicatorProps & { wide?: boolean }) {
  const name = count > 0 ? `${count} ${label.toLowerCase()}` : `No ${label.toLowerCase()}`;
  const button = (
    <button
      type="button"
      onClick={onClick}
      aria-label={name}
      className={cn(
        'sg-pressable relative inline-flex items-center gap-2 rounded-md text-sm text-text-secondary',
        'hover:bg-surface-hover hover:text-text focus-visible:focus-ring',
        wide ? 'min-h-touch w-full px-3' : 'size-touch justify-center',
      )}
    >
      <span className="relative inline-flex">
        <Bell aria-hidden className="size-5" />
        {count > 0 && (
          <span className="data absolute -top-1 -right-2 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-warning px-1 text-xs leading-none font-medium text-bg">
            {count > 99 ? '99+' : count}
          </span>
        )}
      </span>
      {wide && <span className="truncate">{label}</span>}
    </button>
  );
  return wide ? button : <Tooltip content={name}>{button}</Tooltip>;
}
