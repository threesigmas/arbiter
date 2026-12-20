import type { ComponentProps } from 'react';

import { cn } from '@/lib/cn';

import { useFieldControl } from './Field';
import { controlClasses } from './Input';

export interface TextareaProps extends ComponentProps<'textarea'> {
  /** Data face (e.g. pasted calldata, PEM blocks). */
  mono?: boolean;
}

export function Textarea({ mono = false, className, rows = 4, ...rest }: TextareaProps) {
  const field = useFieldControl();
  return (
    <textarea
      {...field}
      rows={rows}
      className={cn(controlClasses, 'min-h-control resize-y px-3 py-2 leading-normal', mono && 'data text-sm', className)}
      {...rest}
    />
  );
}
