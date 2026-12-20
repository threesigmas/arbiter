import { Slot } from 'radix-ui';
import type { ComponentProps, ReactNode } from 'react';

import { cn } from '@/lib/cn';

import { Spinner } from './Spinner';

export type ButtonVariant = 'primary' | 'secondary' | 'destructive' | 'ghost';
export type ButtonSize = 'md' | 'lg';

export interface ButtonProps extends ComponentProps<'button'> {
  /**
   * `primary` is sigma green: one per view, for the action that matters.
   * `destructive` uses --down; pair it with a clear label ("Revoke grant").
   */
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Busy: shows a spinner, keeps the width, blocks clicks and sets aria-busy. */
  loading?: boolean;
  /** Icon before the label (a lucide icon element). Replaced by the spinner while loading. */
  icon?: ReactNode;
  /** Render the child element instead (e.g. a router <Link>). `loading` and `icon` are ignored. */
  asChild?: boolean;
}

const base =
  'relative inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md border border-transparent font-medium leading-none select-none ' +
  // Press and hover feedback from the kit: dip on pointer down, spring back.
  'sg-pressable ' +
  'focus-visible:focus-ring ' +
  'disabled:cursor-not-allowed disabled:opacity-45 aria-disabled:cursor-not-allowed aria-disabled:opacity-45 ' +
  '[&_svg.lucide]:size-[18px]';

export const buttonVariants: Record<ButtonVariant, string> = {
  primary:
    'bg-accent text-on-accent enabled:hover:bg-accent-hover enabled:active:bg-accent-pressed',
  secondary:
    'bg-transparent text-text border-border-control enabled:hover:bg-surface-hover',
  destructive:
    'bg-transparent text-down border-down enabled:hover:bg-down-tint',
  ghost:
    'bg-transparent text-text-secondary enabled:hover:bg-surface-hover enabled:hover:text-text',
};

export const buttonSizes: Record<ButtonSize, string> = {
  md: 'h-control min-w-touch px-4 text-base',
  lg: 'h-control-lg min-w-touch px-5 text-md',
};

export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  icon,
  asChild = false,
  disabled,
  className,
  children,
  type = 'button',
  onClick,
  ...rest
}: ButtonProps) {
  const classes = cn(base, buttonVariants[variant], buttonSizes[size], loading && 'cursor-progress', className);

  if (asChild) {
    return (
      <Slot.Root className={classes} {...rest}>
        {children}
      </Slot.Root>
    );
  }

  return (
    <button
      type={type}
      className={classes}
      disabled={disabled === true || loading}
      aria-busy={loading || undefined}
      onClick={onClick}
      {...rest}
    >
      {/* While loading the content stays (opacity only) so the width and accessible name hold. */}
      <span className={cn('inline-flex items-center gap-2', loading && 'opacity-0')}>
        {icon}
        {children}
      </span>
      {loading && (
        <span className="absolute inset-0 flex items-center justify-center">
          <Spinner size={size === 'lg' ? 20 : 16} label={null} />
        </span>
      )}
    </button>
  );
}
