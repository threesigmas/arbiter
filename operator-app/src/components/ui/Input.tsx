import type { ComponentProps } from 'react';

import { cn } from '@/lib/cn';

import { useFieldControl } from './Field';

/** Shared control surface: --bg fill, control border, accent focus ring, --down when invalid. */
export const controlClasses =
  'w-full rounded-sm border border-border-control bg-bg text-base text-text placeholder:text-text-muted ' +
  'transition-[border-color,box-shadow] duration-fast ease-out ' +
  'enabled:hover:border-text-muted ' +
  'focus-visible:border-accent focus-visible:shadow-[0_0_0_3px_var(--accent-tint)] focus-visible:outline-none ' +
  'aria-invalid:border-down aria-invalid:focus-visible:shadow-[0_0_0_3px_var(--down-tint)] ' +
  'disabled:cursor-not-allowed disabled:opacity-45 read-only:bg-surface';

export interface InputProps extends ComponentProps<'input'> {
  /** Numbers and amounts: data face, tabular digits, right-aligned. */
  numeric?: boolean;
  /** Data face without right alignment (addresses, hashes). */
  mono?: boolean;
}

/** Text input. Works uncontrolled with react-hook-form `register()`; wired by <Field>. */
export function Input({ numeric = false, mono = false, className, ...rest }: InputProps) {
  const field = useFieldControl();
  return (
    <input
      {...field}
      className={cn(controlClasses, 'h-control px-3', (numeric || mono) && 'data', numeric && 'text-right', className)}
      {...(numeric ? { inputMode: 'decimal' as const } : {})}
      {...rest}
    />
  );
}
