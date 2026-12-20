import { Tooltip as TooltipPrimitive } from 'radix-ui';
import type { ReactElement, ReactNode } from 'react';

import { cn } from '@/lib/cn';

import { floatingSurface, useGlassDepth } from './glass';

export interface TooltipProps {
  /** Tooltip text. Keep it short; it is supplementary, never the only place information lives. */
  content: ReactNode;
  /** A single focusable element (button, link). */
  children: ReactElement;
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  /** Delay before opening, ms. Default 300. */
  delayMs?: number;
  /** Render the content in the data face (for full addresses, hashes). */
  data?: boolean;
  /** Controlled open state (e.g. to show "Copied"). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export function Tooltip({
  content,
  children,
  side = 'top',
  align = 'center',
  delayMs = 300,
  data = false,
  open,
  onOpenChange,
}: TooltipProps) {
  const depth = useGlassDepth();
  return (
    <TooltipPrimitive.Provider delayDuration={delayMs} skipDelayDuration={200}>
      <TooltipPrimitive.Root {...(open === undefined ? {} : { open })} {...(onOpenChange ? { onOpenChange } : {})}>
        <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
        <TooltipPrimitive.Portal>
          <TooltipPrimitive.Content
            side={side}
            align={align}
            sideOffset={6}
            collisionPadding={8}
            className={cn(
              // Raised glass (solid inside a dialog), the kit's tooltip entrance; leaves like anything else.
              'z-50 max-w-[min(90vw,28rem)] px-2 py-1 text-xs text-text',
              floatingSurface(depth),
              'data-[state=closed]:animate-dialog-out data-[state=delayed-open]:animate-tooltip-in data-[state=instant-open]:animate-tooltip-in',
              data && 'data break-all',
            )}
          >
            {content}
          </TooltipPrimitive.Content>
        </TooltipPrimitive.Portal>
      </TooltipPrimitive.Root>
    </TooltipPrimitive.Provider>
  );
}
