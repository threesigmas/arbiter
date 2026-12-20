import { X } from 'lucide-react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import type { ReactNode } from 'react';

import { cn } from '@/lib/cn';

import { GlassLayer } from './glass';

export const Sheet = DialogPrimitive.Root;
export const SheetTrigger = DialogPrimitive.Trigger;
export const SheetClose = DialogPrimitive.Close;

export interface SheetContentProps {
  /** Required: announced as the sheet's name. */
  title: ReactNode;
  description?: ReactNode;
  /** The window edge it belongs to. Default `end` (the inline end). */
  side?: 'end' | 'start' | 'bottom';
  children?: ReactNode;
  className?: string;
}

const sides = {
  end: 'inset-y-2 right-2 w-[min(400px,calc(100vw-var(--space-4)))]',
  start: 'sg-sheet--start inset-y-2 left-2 w-[min(400px,calc(100vw-var(--space-4)))]',
  bottom: 'sg-sheet--bottom inset-x-2 bottom-2 max-h-[min(70dvh,560px)]',
} as const;

/**
 * A modal pane that belongs to a window edge (the kit's sheet recipe on
 * raised glass): it slides 32px in from its edge over the scrim and
 * leaves the same way, quicker. Radix handles focus and keeps it mounted for
 * the exit animation.
 */
export function SheetContent({ title, description, side = 'end', children, className }: SheetContentProps) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="sg-scrim fixed inset-0 z-40 data-[state=closed]:animate-scrim-out data-[state=open]:animate-scrim-in" />
      <DialogPrimitive.Content
        {...(description === undefined ? { 'aria-describedby': undefined } : {})}
        className={cn(
          'sg-glass sg-glass--raised fixed z-50 flex flex-col gap-4 overflow-y-auto p-5 outline-none',
          'data-[state=closed]:animate-sheet-out data-[state=open]:animate-sheet-in',
          sides[side],
          className,
        )}
      >
        <GlassLayer depth={2}>
          <div className="flex items-start gap-3">
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <DialogPrimitive.Title className="m-0 text-xl font-semibold leading-snug">{title}</DialogPrimitive.Title>
              {description !== undefined && (
                <DialogPrimitive.Description className="m-0 text-sm text-text-secondary">{description}</DialogPrimitive.Description>
              )}
            </div>
            <DialogPrimitive.Close
              aria-label="Close"
              className="sg-pressable -mt-2 -mr-2 inline-flex size-touch flex-none items-center justify-center rounded-md text-text-muted hover:bg-surface-hover hover:text-text focus-visible:focus-ring"
            >
              <X aria-hidden className="size-5" />
            </DialogPrimitive.Close>
          </div>
          {children}
        </GlassLayer>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}
