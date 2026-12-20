import { type ReactNode, useState } from 'react';

import { cn } from '@/lib/cn';

export interface StateSwapProps {
  /** What the pane is showing (`form`, `pending`, `locked`, …). A change replaces the content and plays `enter`. */
  stateKey: string;
  /**
   * Class for the new content after a change. Default `sg-state-in` (the kit's
   * in-pane state change: unblur and settle). Use `sg-content-in` when the
   * content replaces a loader the user saw, or `null` for none (a loader that
   * brings its own `.sg-loader-in`).
   */
  enter?: string | null;
  className?: string;
  children: ReactNode;
}

/**
 * A pane region whose content changes with its state (the kit's "state
 * change in a pane" recipe): the content is keyed on `stateKey`, so a new
 * state mounts fresh and plays `enter`. The first state does not animate:
 * it arrives with its screen, and one change gets one movement.
 */
export function StateSwap({ stateKey, enter = 'sg-state-in', className, children }: StateSwapProps) {
  const changed = useStateChanged(stateKey);
  return (
    <div key={stateKey} data-state-key={stateKey} className={cn(changed && enter, className)}>
      {children}
    </div>
  );
}

/**
 * Whether `stateKey` has changed since the component mounted (and stays true
 * after). For panes that key their own root on the state instead of using
 * <StateSwap>: put `sg-state-in` on the new root only once this is true.
 */
export function useStateChanged(stateKey: string): boolean {
  const [initial] = useState(stateKey);
  const [changed, setChanged] = useState(false);
  if (!changed && stateKey !== initial) setChanged(true);
  return changed;
}
