import { type CSSProperties, useEffect, useState } from 'react';

import { motionMs } from './motion';

/**
 * List motion from the brand motion recipes (`css/motion.css`):
 *
 * - **First render after loading**: the rows rise in one after another
 *   (`.sg-item-in` with `--sg-index`, capped by the kit at the 9th).
 * - **First render with data already there** (a screen change onto cached
 *   data): no row animation. The screen change is that change's one movement.
 * - **Rows added later**: `.sg-item-in`, no delay.
 * - **Rows removed**: kept for `--motion-item-exit` with `.sg-item-out`, then
 *   `collapsed` (for `.sg-collapse[data-collapsed]`) for `--motion-item-enter`
 *   while the gap closes, then dropped.
 *
 * Rows are usable throughout: nothing waits for an animation to end, the
 * timers only decide when a leaving row is finally removed.
 */

export interface ListEntry<T> {
  item: T;
  id: string;
  /** The row is on its way out (already gone from the data). Render it inert. */
  leaving: boolean;
  /** Its exit has played: set `data-collapsed` on the `.sg-collapse` wrapper. */
  collapsed: boolean;
  /** `sg-item-in`, `sg-item-out` or undefined. */
  className: string | undefined;
  /** `--sg-index` for the first-load stagger. */
  style: CSSProperties | undefined;
}

interface Leaving<T> {
  item: T;
  id: string;
  index: number;
  collapsed: boolean;
}

interface FirstBatch {
  ids: ReadonlySet<string>;
  stagger: boolean;
}

export function useListMotion<T>(items: readonly T[] | undefined, getId: (item: T) => string): ListEntry<T>[] {
  // Rendered without data first (loading), so the first data render staggers.
  const [sawLoading] = useState(items === undefined);
  const [first, setFirst] = useState<FirstBatch | null>(null);
  const [prev, setPrev] = useState(items);
  const [leaving, setLeaving] = useState<readonly Leaving<T>[]>([]);

  // Derived state, updated during render (React re-renders before committing).
  if (first === null && items !== undefined) {
    setFirst({ ids: new Set(items.map(getId)), stagger: sawLoading });
  }
  if (items !== prev) {
    setPrev(items);
    if (items === undefined) {
      setLeaving([]);
    } else if (prev !== undefined) {
      const present = new Set(items.map(getId));
      const gone = prev.flatMap((item, index) => {
        const id = getId(item);
        return present.has(id) ? [] : [{ item, id, index, collapsed: false }];
      });
      setLeaving((current) => [...current.filter((l) => !present.has(l.id) && !gone.some((g) => g.id === l.id)), ...gone]);
    }
  }

  useEffect(() => {
    const exiting = leaving.filter((l) => !l.collapsed).map((l) => l.id);
    const collapsed = leaving.filter((l) => l.collapsed).map((l) => l.id);
    const timers: number[] = [];
    if (exiting.length > 0) {
      timers.push(
        window.setTimeout(() => {
          setLeaving((current) => current.map((l) => (exiting.includes(l.id) ? { ...l, collapsed: true } : l)));
        }, motionMs('--motion-item-exit')),
      );
    }
    if (collapsed.length > 0) {
      timers.push(
        window.setTimeout(() => {
          setLeaving((current) => current.filter((l) => !collapsed.includes(l.id)));
        }, motionMs('--motion-item-enter')),
      );
    }
    return () => {
      for (const timer of timers) window.clearTimeout(timer);
    };
  }, [leaving]);

  if (items === undefined) return [];

  const entries: ListEntry<T>[] = items.map((item, index) => {
    const id = getId(item);
    let className: string | undefined;
    let style: CSSProperties | undefined;
    if (first === null || !first.ids.has(id)) {
      className = 'sg-item-in';
    } else if (first.stagger) {
      className = 'sg-item-in';
      // The kit caps the delay itself (--motion-stagger-max).
      style = { '--sg-index': index } as CSSProperties;
    }
    return { item, id, leaving: false, collapsed: false, className, style };
  });
  for (const l of [...leaving].sort((a, b) => a.index - b.index)) {
    entries.splice(Math.min(l.index, entries.length), 0, {
      item: l.item,
      id: l.id,
      leaving: true,
      collapsed: l.collapsed,
      className: 'sg-item-out',
      style: undefined,
    });
  }
  return entries;
}
