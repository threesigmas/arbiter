import { Tabs as TabsPrimitive } from 'radix-ui';
import type { ComponentProps } from 'react';

import { cn } from '@/lib/cn';

export const Tabs = TabsPrimitive.Root;

export function TabsList({ className, ...rest }: ComponentProps<typeof TabsPrimitive.List>) {
  return (
    <TabsPrimitive.List
      className={cn('flex gap-1 overflow-x-auto border-b border-border [scrollbar-width:none]', className)}
      {...rest}
    />
  );
}

/**
 * Active tab: --text, semibold, with a --text underline. Deliberately not a
 * green underline: green is earned by the one primary action per view.
 */
export function TabsTrigger({ className, ...rest }: ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        'inline-flex min-h-touch flex-none items-center gap-2 px-4 text-sm font-medium whitespace-nowrap text-text-muted',
        'sg-pressable hover:text-text focus-visible:focus-ring',
        'data-[state=active]:font-semibold data-[state=active]:text-text data-[state=active]:shadow-[inset_0_-2px_0_var(--text)]',
        'disabled:cursor-not-allowed disabled:opacity-45 [&_svg.lucide]:size-4',
        className,
      )}
      {...rest}
    />
  );
}

export function TabsContent({ className, ...rest }: ComponentProps<typeof TabsPrimitive.Content>) {
  return <TabsPrimitive.Content className={cn('pt-5 outline-none focus-visible:focus-ring', className)} {...rest} />;
}
