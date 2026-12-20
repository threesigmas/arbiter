import { CircleAlert, CircleCheck, CircleDashed, CircleDot, Info, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';

import { cn } from '@/lib/cn';

export type Tone = 'neutral' | 'positive' | 'info' | 'warning' | 'negative';

/** Tone → tinted background + signal colour. `positive` uses --up (sigma green): keep it rare. */
export const toneClasses: Record<Tone, string> = {
  neutral: 'bg-surface-hover text-text-secondary',
  positive: 'bg-accent-tint text-up',
  info: 'bg-info-tint text-info',
  warning: 'bg-warning-tint text-warning',
  negative: 'bg-down-tint text-down',
};

export interface BadgeProps {
  children: ReactNode;
  tone?: Tone;
  /** Optional leading icon element. Signal tones should carry one (StatusPill does it for you). */
  icon?: ReactNode;
  className?: string;
}

/** Short status word in sentence case: `Sealed`, `Pending`, `Revoked`. */
export function Badge({ children, tone = 'neutral', icon, className }: BadgeProps) {
  return (
    <span
      className={cn(
        'data inline-flex h-[22px] items-center gap-1 rounded-sm px-2 text-xs leading-none font-medium whitespace-nowrap',
        '[&_svg.lucide]:size-[13px]',
        toneClasses[tone],
        className,
      )}
    >
      {icon}
      {children}
    </span>
  );
}

export type Status = 'ok' | 'pending' | 'info' | 'warning' | 'error' | 'inactive';

const STATUS: Record<Status, { tone: Tone; Icon: typeof CircleCheck }> = {
  ok: { tone: 'positive', Icon: CircleCheck },
  pending: { tone: 'neutral', Icon: CircleDashed },
  info: { tone: 'info', Icon: Info },
  warning: { tone: 'warning', Icon: TriangleAlert },
  error: { tone: 'negative', Icon: CircleAlert },
  inactive: { tone: 'neutral', Icon: CircleDot },
};

export interface StatusPillProps {
  status: Status;
  /** Required: the state in words. Colour and icon never carry meaning alone. */
  label: string;
  className?: string;
}

/** Signal colour + icon + label, e.g. `<StatusPill status="warning" label="Sealed" />`. */
export function StatusPill({ status, label, className }: StatusPillProps) {
  const { tone, Icon } = STATUS[status];
  return (
    <Badge tone={tone} icon={<Icon aria-hidden />} className={cn('rounded-full pr-3 pl-2', className)}>
      {label}
    </Badge>
  );
}
