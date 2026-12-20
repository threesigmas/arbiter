import { TriangleAlert, X } from 'lucide-react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import type { ReactNode } from 'react';

import { cn } from '@/lib/cn';

import { GlassLayer } from './glass';

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

export interface DialogContentProps {
  /** Required: announced as the dialog name. */
  title: ReactNode;
  /** Announced as the dialog description. */
  description?: ReactNode;
  children?: ReactNode;
  /** Action row (right-aligned on desktop, stacked full-width on phones). Put the primary action last. */
  footer?: ReactNode;
  /** `destructive` adds a warning icon to the title for irreversible actions. */
  tone?: 'default' | 'destructive';
  size?: 'sm' | 'md' | 'lg';
  /** Hide the close (×) button, e.g. while a mutation is in flight. */
  hideClose?: boolean;
  /** Block closing via Esc / outside click (e.g. while busy). */
  dismissible?: boolean;
  className?: string;
}

const widths = { sm: 'sm:max-w-[400px]', md: 'sm:max-w-[520px]', lg: 'sm:max-w-[720px]' } as const;

/**
 * Modal on overlay glass (`.sg-glass--overlay`) over the kit's scrim.
 * Centred on desktop, where it rises and grows in (the dialog recipe); a
 * bottom sheet at phone width, where it slides up from the edge (the sheet
 * recipe). Both leave with their exit recipe: Radix keeps the content
 * mounted until the `data-state=closed` animation has played. Focus
 * handling is Radix's, unchanged; nothing waits for an animation.
 *
 *   <Dialog open={open} onOpenChange={setOpen}>
 *     <DialogTrigger asChild><Button>Revoke</Button></DialogTrigger>
 *     <DialogContent title="Revoke grant?" tone="destructive" footer={…}>…</DialogContent>
 *   </Dialog>
 */
export function DialogContent({
  title,
  description,
  children,
  footer,
  tone = 'default',
  size = 'md',
  hideClose = false,
  dismissible = true,
  className,
}: DialogContentProps) {
  const block = (e: Event) => {
    if (!dismissible) e.preventDefault();
  };
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="sg-scrim fixed inset-0 z-40 data-[state=closed]:animate-scrim-out data-[state=open]:animate-scrim-in" />
      <DialogPrimitive.Content
        onEscapeKeyDown={block}
        onPointerDownOutside={block}
        onInteractOutside={block}
        {...(description === undefined ? { 'aria-describedby': undefined } : {})}
        className={cn(
          'sg-glass sg-glass--overlay sg-sheet--bottom fixed z-50 flex max-h-[calc(100dvh-var(--space-6))] w-full flex-col outline-none',
          'inset-x-0 bottom-0 rounded-t-lg rounded-b-none data-[state=closed]:animate-sheet-out data-[state=open]:animate-sheet-in',
          'sm:inset-auto sm:top-1/2 sm:left-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-lg',
          'sm:data-[state=closed]:animate-dialog-out sm:data-[state=open]:animate-dialog-in',
          widths[size],
          className,
        )}
      >
        <GlassLayer depth={2}>
        <div className="flex items-start gap-3 px-5 pt-5">
          {tone === 'destructive' && <TriangleAlert aria-hidden className="mt-1 size-5 text-down" />}
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <DialogPrimitive.Title className="m-0 text-xl font-semibold leading-snug">{title}</DialogPrimitive.Title>
            {description !== undefined && (
              <DialogPrimitive.Description className="m-0 text-sm text-text-secondary">{description}</DialogPrimitive.Description>
            )}
          </div>
          {!hideClose && (
            <DialogPrimitive.Close
              aria-label="Close"
              className="sg-pressable -mt-2 -mr-2 inline-flex size-touch flex-none items-center justify-center rounded-md text-text-muted hover:bg-surface-hover hover:text-text focus-visible:focus-ring"
            >
              <X aria-hidden className="size-5" />
            </DialogPrimitive.Close>
          )}
        </div>
        {children !== undefined && <div className="min-h-0 overflow-y-auto px-5 pt-4">{children}</div>}
        <div className="flex flex-col-reverse gap-2 px-5 pt-5 pb-5 sm:flex-row sm:justify-end [&>*]:w-full sm:[&>*]:w-auto">
          {footer}
        </div>
        </GlassLayer>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}
