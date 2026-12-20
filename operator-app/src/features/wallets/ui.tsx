import type { ReactNode } from 'react';

/**
 * Small pieces shared by the wallets, clients and grants screens.
 */

/** Inline text link (client names, "show grants"): underlined, never green. */
export const linkClasses =
  'rounded-sm font-medium text-text underline decoration-border-control underline-offset-4 transition-colors hover:decoration-text focus-visible:focus-ring';

export interface PageHeaderProps {
  title: ReactNode;
  description?: ReactNode;
  /** The page's primary action (at most one accent button per view). */
  action?: ReactNode;
}

/** Page title, one plain sentence, and the page's action on the right (stacked on phones). */
export function PageHeader({ title, description, action }: PageHeaderProps) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="m-0 text-2xl font-semibold">{title}</h1>
        {description !== undefined && <p className="m-0 max-w-[64ch] text-sm text-text-secondary">{description}</p>}
      </div>
      {action !== undefined && <div className="flex flex-wrap items-center gap-2">{action}</div>}
    </header>
  );
}
