import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from 'lucide-react';
import { Toast as ToastPrimitive } from 'radix-ui';
import { createContext, type ReactNode, useCallback, useContext, useState } from 'react';

import { cn } from '@/lib/cn';

import type { NoticeTone } from './Notice';

export interface ToastOptions {
  title: string;
  description?: string;
  /** Default `info`. `negative` toasts stay until dismissed. */
  tone?: NoticeTone;
  /** Auto-dismiss after ms. Default 5000 (Infinity for `negative`). */
  durationMs?: number;
  /** One optional action; `altText` describes it for screen readers. */
  action?: { label: string; altText: string; onClick: () => void };
}

interface ToastItem extends ToastOptions {
  id: number;
  /** False once dismissed: Radix plays the exit animation, then the item is dropped. */
  open: boolean;
}

/** How long a dismissed toast is kept for its exit animation before it is dropped from state. */
const EXIT_CLEANUP_MS = 1000;

type ToastFn = (options: ToastOptions) => void;

const ToastContext = createContext<ToastFn | null>(null);

const ICONS: Record<NoticeTone, { Icon: typeof Info; className: string }> = {
  info: { Icon: Info, className: 'text-info' },
  warning: { Icon: TriangleAlert, className: 'text-warning' },
  negative: { Icon: CircleAlert, className: 'text-down' },
  positive: { Icon: CircleCheck, className: 'text-up' },
};

let nextId = 1;

/** Mount once near the root. Provides `useToast()` and renders the viewport. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const toast = useCallback<ToastFn>((options) => {
    const id = nextId++;
    setItems((prev) => [...prev, { ...options, id, open: true }]);
  }, []);

  // Closing flips `open`, so Radix keeps the toast for its exit animation
  // (it unmounts it on animationend); the item itself is dropped a moment
  // later. Nothing waits for the animation.
  const remove = useCallback((id: number) => {
    setItems((prev) => prev.map((t) => (t.id === id ? { ...t, open: false } : t)));
    window.setTimeout(() => {
      setItems((prev) => prev.filter((t) => t.id !== id));
    }, EXIT_CLEANUP_MS);
  }, []);

  return (
    <ToastContext.Provider value={toast}>
      <ToastPrimitive.Provider swipeDirection="right" label="Notification">
        {children}
        {items.map(({ id, open, title, description, tone = 'info', durationMs, action }) => {
          const { Icon, className } = ICONS[tone];
          return (
            <ToastPrimitive.Root
              key={id}
              open={open}
              duration={durationMs ?? (tone === 'negative' ? Infinity : 5000)}
              type={tone === 'negative' ? 'foreground' : 'background'}
              onOpenChange={(o) => {
                if (!o) remove(id);
              }}
              className={cn(
                // Raised glass (solid while a dialog is open: app.css), summoned like a dialog.
                'app-toast sg-glass sg-glass--raised pointer-events-auto flex w-full items-start gap-3 p-4 text-sm text-text',
                'data-[state=closed]:animate-dialog-out data-[state=open]:animate-dialog-in',
                'data-[swipe=move]:translate-x-[var(--radix-toast-swipe-move-x)] data-[swipe=end]:translate-x-[var(--radix-toast-swipe-end-x)]',
              )}
            >
              <Icon aria-hidden className={cn('mt-px size-[18px]', className)} />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <ToastPrimitive.Title className="font-semibold">{title}</ToastPrimitive.Title>
                {description !== undefined && (
                  <ToastPrimitive.Description className="text-text-secondary">{description}</ToastPrimitive.Description>
                )}
                {action !== undefined && (
                  <ToastPrimitive.Action
                    altText={action.altText}
                    onClick={action.onClick}
                    className="sg-pressable mt-1 self-start rounded-sm text-sm font-medium text-text underline underline-offset-4 hover:text-text-secondary focus-visible:focus-ring"
                  >
                    {action.label}
                  </ToastPrimitive.Action>
                )}
              </div>
              <ToastPrimitive.Close
                aria-label="Dismiss"
                className="sg-pressable -mt-2 -mr-2 inline-flex size-touch flex-none items-center justify-center rounded-md text-text-muted hover:bg-surface-hover hover:text-text focus-visible:focus-ring"
              >
                <X aria-hidden className="size-4" />
              </ToastPrimitive.Close>
            </ToastPrimitive.Root>
          );
        })}
        <ToastPrimitive.Viewport className="pointer-events-none fixed right-0 bottom-0 z-[60] m-0 flex w-full max-w-[420px] list-none flex-col gap-2 p-4 outline-none" />
      </ToastPrimitive.Provider>
    </ToastContext.Provider>
  );
}

/** `const toast = useToast(); toast({ title: 'Grant revoked', tone: 'positive' })`. */
export function useToast(): ToastFn {
  const ctx = useContext(ToastContext);
  if (ctx === null) throw new Error('useToast must be used inside <ToastProvider>');
  return ctx;
}
