import type { ComponentProps, ReactNode } from 'react';

import { cn } from '@/lib/cn';

import { type ButtonVariant, buttonVariants } from './Button';
import { Spinner } from './Spinner';
import { Tooltip } from './Tooltip';

export interface IconButtonProps extends Omit<ComponentProps<'button'>, 'children' | 'aria-label'> {
  /** Accessible name, also shown as the tooltip. Required: icon-only buttons need a name. */
  label: string;
  /** A lucide icon element. */
  icon: ReactNode;
  variant?: Exclude<ButtonVariant, 'primary'> | 'primary';
  loading?: boolean;
  /** Show `label` in a tooltip on hover/focus. Default true. */
  tooltip?: boolean;
  /** 44px touch target by default; `sm` is 32px for dense rows (keep a 44px row around it). */
  size?: 'md' | 'sm';
}

export function IconButton({
  label,
  icon,
  variant = 'ghost',
  loading = false,
  tooltip = true,
  size = 'md',
  disabled,
  className,
  type = 'button',
  ...rest
}: IconButtonProps) {
  const button = (
    <button
      type={type}
      aria-label={label}
      aria-busy={loading || undefined}
      disabled={disabled === true || loading}
      className={cn(
        'inline-flex flex-none items-center justify-center rounded-md border border-transparent',
        'sg-pressable',
        'focus-visible:focus-ring disabled:cursor-not-allowed disabled:opacity-45',
        size === 'md' ? 'size-touch [&_svg.lucide]:size-5' : 'size-6 [&_svg.lucide]:size-4',
        buttonVariants[variant],
        className,
      )}
      {...rest}
    >
      {loading ? <Spinner size={size === 'md' ? 20 : 14} label={null} /> : icon}
    </button>
  );
  return tooltip ? <Tooltip content={label}>{button}</Tooltip> : button;
}
