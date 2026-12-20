import type { ReactNode } from 'react';

import { cn } from '@/lib/cn';

export function Section({ id, title, intro, children }: { id: string; title: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-6 border-b border-border py-8 last:border-b-0">
      <h2 id={`${id}-title`} className="m-0 text-3xl font-semibold">
        {title}
      </h2>
      {intro !== undefined && <p className="m-0 mt-3 max-w-[70ch] text-base text-text-secondary">{intro}</p>}
      <div className="mt-6 flex flex-col gap-7">{children}</div>
    </section>
  );
}

export function Group({ title, note, children, className }: { title: string; note?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-4', className)}>
      <div className="flex flex-col gap-1">
        <h3 className="m-0 text-xl font-semibold">{title}</h3>
        {note !== undefined && <p className="m-0 max-w-[70ch] text-sm text-text-muted">{note}</p>}
      </div>
      {children}
    </div>
  );
}

/** A labelled specimen cell. */
export function Spec({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-2', className)}>
      <span className="data text-xs text-text-muted">{label}</span>
      <div className="flex min-w-0 flex-wrap items-center gap-3">{children}</div>
    </div>
  );
}

export function Grid({ children, min = 220 }: { children: ReactNode; min?: 160 | 220 | 280 | 360 }) {
  const cols = {
    160: 'grid-cols-[repeat(auto-fill,minmax(160px,1fr))]',
    220: 'grid-cols-[repeat(auto-fill,minmax(220px,1fr))]',
    280: 'grid-cols-[repeat(auto-fill,minmax(280px,1fr))]',
    360: 'grid-cols-[repeat(auto-fill,minmax(min(360px,100%),1fr))]',
  }[min];
  return <div className={cn('grid gap-5', cols)}>{children}</div>;
}

/** A bordered stage for specimens that need their own background or size. */
export function Stage({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('rounded-md border border-border bg-surface p-5', className)}>{children}</div>;
}

export function Rule({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <li className="flex items-start gap-2 text-sm text-text-secondary">
      <span className={cn('data mt-px w-[3ch] flex-none font-medium', ok ? 'text-up' : 'text-down')}>{ok ? 'Do' : 'No'}</span>
      <span>{children}</span>
    </li>
  );
}
