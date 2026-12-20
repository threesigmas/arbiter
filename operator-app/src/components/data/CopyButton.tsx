import { Check, Copy } from 'lucide-react';
import { useEffect, useState } from 'react';

import { Tooltip } from '@/components/ui/Tooltip';
import { copyText } from '@/lib/clipboard';
import { cn } from '@/lib/cn';

export interface CopyButtonProps {
  /** The exact text to copy. Never a secret. */
  value: string;
  /** What is being copied, for the accessible name: "Copy address". Default "Copy". */
  label?: string;
  className?: string;
}

/** Small copy control: icon swaps to a check and the tooltip says "Copied" for 1.5s. */
export function CopyButton({ value, label = 'Copy', className }: CopyButtonProps) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');

  useEffect(() => {
    if (state === 'idle') return undefined;
    const t = window.setTimeout(() => {
      setState('idle');
    }, 1500);
    return () => {
      window.clearTimeout(t);
    };
  }, [state]);

  const tip = state === 'copied' ? 'Copied' : state === 'failed' ? 'Copy failed' : label;

  return (
    <Tooltip content={tip} {...(state === 'idle' ? {} : { open: true })}>
      <button
        type="button"
        aria-label={label}
        onClick={() => {
          void copyText(value).then((ok) => {
            setState(ok ? 'copied' : 'failed');
          });
        }}
        className={cn(
          'relative inline-flex size-6 flex-none items-center justify-center rounded-sm text-text-muted',
          // 44px hit area around the 32px visual.
          'before:absolute before:-inset-[6px] before:content-[""]',
          'sg-pressable hover:bg-surface-hover hover:text-text focus-visible:focus-ring',
          className,
        )}
      >
        {state === 'copied' ? <Check aria-hidden className="size-4" /> : <Copy aria-hidden className="size-4" />}
        <span className="sr-only" aria-live="polite">
          {state === 'copied' ? 'Copied' : state === 'failed' ? 'Copy failed' : ''}
        </span>
      </button>
    </Tooltip>
  );
}
