import type { ComponentProps, ReactNode } from 'react';

import { cn } from '@/lib/cn';

import { floatingSurface, GlassLayer, innerDepth, paneSurface, useGlassDepth } from './glass';

export interface CardProps extends ComponentProps<'div'> {
  /** Raised glass with its drop shadow (highlighted, floating-looking panels). Default: pane glass. */
  raised?: boolean;
  /** Inner padding. Default 'md' (24px). Glass keeps at least 16px so no text sits on its sheen. */
  padding?: 'none' | 'sm' | 'md';
}

const paddings = { none: '', sm: 'p-4', md: 'p-5' } as const;

/**
 * A pane that groups related content: brandkit glass (`.sg-glass`) over the
 * backdrop. Inside another glass pane or a dialog it is a plain `--surface`
 * card instead (no glass inside glass). Don't nest cards for layout.
 */
export function Card({ raised = false, padding = 'md', className, children, ...rest }: CardProps) {
  const depth = useGlassDepth();
  return (
    <div
      className={cn('text-text', raised ? floatingSurface(depth) : paneSurface(depth), paddings[padding], className)}
      {...rest}
    >
      <GlassLayer depth={innerDepth(depth)}>{children}</GlassLayer>
    </div>
  );
}

export interface PanelProps extends Omit<ComponentProps<'section'>, 'title'> {
  title: ReactNode;
  description?: ReactNode;
  /** Right side of the header: buttons, a status pill. */
  actions?: ReactNode;
  /** Remove body padding (e.g. for a flush DataList). */
  flush?: boolean;
}

/** A Card with a header row (title, description, actions). Renders a <section> labelled by its title. */
export function Panel({ title, description, actions, flush = false, className, children, ...rest }: PanelProps) {
  const depth = useGlassDepth();
  return (
    <section className={cn('text-text', paneSurface(depth), className)} {...rest}>
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="m-0 text-xl font-semibold leading-snug">{title}</h2>
          {description !== undefined && <p className="m-0 text-sm text-text-secondary">{description}</p>}
        </div>
        {actions !== undefined && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </header>
      <GlassLayer depth={innerDepth(depth)}>
        <div className={flush ? '' : 'p-5'}>{children}</div>
      </GlassLayer>
    </section>
  );
}
