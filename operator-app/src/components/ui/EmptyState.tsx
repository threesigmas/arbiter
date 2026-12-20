import type { ReactNode } from 'react';

import { cn } from '@/lib/cn';

export interface EmptyStateProps {
  title: ReactNode;
  description?: ReactNode;
  /** A lucide icon element, shown muted. */
  icon?: ReactNode;
  /** The next step, usually one Button. */
  action?: ReactNode;
  className?: string;
}

/** Nothing here yet: say what would be here and how to get it. */
export function EmptyState({ title, description, icon, action, className }: EmptyStateProps) {
  return (
    <div className={cn('flex flex-col items-center gap-3 px-5 py-7 text-center', className)}>
      {icon !== undefined && (
        <div className="flex size-7 items-center justify-center rounded-md border border-border text-text-muted [&_svg.lucide]:size-5">
          {icon}
        </div>
      )}
      <div className="flex max-w-[40ch] flex-col gap-1">
        <p className="m-0 text-md font-medium text-text">{title}</p>
        {description !== undefined && <p className="m-0 text-sm text-text-muted">{description}</p>}
      </div>
      {action !== undefined && <div className="pt-2">{action}</div>}
    </div>
  );
}
