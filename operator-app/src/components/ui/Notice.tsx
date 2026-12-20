import { CircleAlert, CircleCheck, Info, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';

import { cn } from '@/lib/cn';

export type NoticeTone = 'info' | 'warning' | 'negative' | 'positive';

const NOTICE: Record<NoticeTone, { box: string; icon: string; Icon: typeof Info }> = {
  info: { box: 'bg-info-tint border-info', icon: 'text-info', Icon: Info },
  warning: { box: 'bg-warning-tint border-warning', icon: 'text-warning', Icon: TriangleAlert },
  negative: { box: 'bg-down-tint border-down', icon: 'text-down', Icon: CircleAlert },
  positive: { box: 'bg-accent-tint border-up', icon: 'text-up', Icon: CircleCheck },
};

export interface NoticeProps {
  tone?: NoticeTone;
  title?: ReactNode;
  children?: ReactNode;
  /** Trailing actions (buttons). */
  actions?: ReactNode;
  /** `alert` interrupts screen readers; use only for urgent problems. Default: `alert` for negative, else `status`. */
  role?: 'status' | 'alert' | 'none';
  className?: string;
}

/** Inline notice: tinted box, signal border, icon + text. */
export function Notice({ tone = 'info', title, children, actions, role, className }: NoticeProps) {
  const { box, icon, Icon } = NOTICE[tone];
  const resolvedRole = role ?? (tone === 'negative' ? 'alert' : 'status');
  return (
    <div
      {...(resolvedRole === 'none' ? {} : { role: resolvedRole })}
      className={cn('flex flex-wrap items-start gap-3 rounded-md border px-4 py-3 text-sm text-text', box, className)}
    >
      <Icon aria-hidden className={cn('mt-px size-[18px]', icon)} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {title !== undefined && <div className="font-semibold">{title}</div>}
        {children !== undefined && <div className="text-text-secondary">{children}</div>}
      </div>
      {actions !== undefined && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}
