import type { ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { useListMotion } from '@/lib/listMotion';
import { useLoadingPhase } from '@/lib/motion';

import { EmptyState } from './EmptyState';
import { ErrorState } from './ErrorState';
import { paneSurface, useGlassDepth } from './glass';
import { Skeleton } from './Skeleton';
import { useStateChanged } from './StateSwap';

export interface Column<T> {
  id: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  /** Right-aligned, data face, tabular digits (amounts, counts). */
  numeric?: boolean;
  /** On phones, this column is the card title (use for the row's name). One per list. */
  primary?: boolean;
  /** Leave the column out of the phone cards (e.g. a secondary timestamp). */
  hideOnCard?: boolean;
  /** Fixed width hint for the desktop table, e.g. "160px". */
  width?: string;
}

export interface DataListProps<T> {
  /** Accessible name for the table (visually hidden). */
  caption: string;
  columns: readonly Column<T>[];
  rows: readonly T[] | undefined;
  getRowId: (row: T) => string;
  /** Show skeleton rows. */
  loading?: boolean;
  /** Replace the list with an ErrorState. */
  error?: { title?: string; message?: string; onRetry?: () => void; retrying?: boolean } | undefined;
  /** Shown when `rows` is empty. Default: a generic EmptyState. */
  empty?: ReactNode;
  /** Trailing per-row actions (buttons). Rendered in the last column / card footer. */
  actions?: (row: T) => ReactNode;
  /** Skeleton row count. Default 3. */
  skeletonRows?: number;
  className?: string;
}

/**
 * Responsive data list: a table when its container is ≥ 640px wide, stacked
 * cards below that (container query, so it adapts inside narrow panels too).
 * Numbers right-aligned with tabular digits; labels left.
 *
 * Data sits on solid ground (never glass); the empty
 * and error states are panes. Motion: skeletons follow the loader
 * rules (invisible for the show-after time, then up at least the
 * min-visible time); rows that replace them rise in one after another;
 * rows added later rise in alone, removed rows fade out (and, as cards,
 * close their gap). Switching between list, empty and error is an in-pane
 * state change.
 */
export function DataList<T>({
  caption,
  columns,
  rows,
  getRowId,
  loading = false,
  error,
  empty,
  actions,
  skeletonRows = 3,
  className,
}: DataListProps<T>) {
  const depth = useGlassDepth();
  const { loader } = useLoadingPhase(loading || rows === undefined);
  const settled = loader ? undefined : rows;
  const entries = useListMotion(error === undefined ? settled : undefined, getRowId);
  const mode = error !== undefined ? 'error' : settled !== undefined && settled.length === 0 ? 'empty' : 'list';
  const changed = useStateChanged(mode);
  const enter = changed ? 'sg-state-in' : undefined;

  if (error !== undefined) {
    return (
      <div className={cn(paneSurface(depth), enter, className)}>
        <ErrorState
          size="compact"
          title={error.title ?? 'Could not load this list.'}
          {...(error.message === undefined ? {} : { message: error.message })}
          {...(error.onRetry === undefined ? {} : { onRetry: error.onRetry })}
          retrying={error.retrying ?? false}
        />
      </div>
    );
  }

  if (mode === 'empty') {
    return (
      <div className={cn(paneSurface(depth), enter, className)}>
        {empty ?? <EmptyState title="Nothing here yet." />}
      </div>
    );
  }

  const primary = columns.find((c) => c.primary) ?? columns[0];
  const cardColumns = columns.filter((c) => c !== primary && c.hideOnCard !== true);
  const showSkeleton = settled === undefined;
  const last = entries.length - 1;

  return (
    <div className={cn('@container/list', enter, className)} aria-busy={showSkeleton || undefined}>
      {/* Table (wide containers) */}
      <div className="hidden overflow-x-auto rounded-md border border-border @xl/list:block">
        <table className="w-full border-collapse text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              {columns.map((col) => (
                <th
                  key={col.id}
                  scope="col"
                  style={col.width === undefined ? undefined : { width: col.width }}
                  className={cn(
                    'data border-b border-border bg-surface px-4 py-3 text-xs leading-none font-medium text-text-muted',
                    col.numeric === true ? 'text-right' : 'text-left',
                  )}
                >
                  {col.header}
                </th>
              ))}
              {actions !== undefined && (
                <th scope="col" className="border-b border-border bg-surface px-4 py-3">
                  <span className="sr-only">Actions</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody className={cn(showSkeleton && 'sg-loader-in')}>
            {showSkeleton
              ? Array.from({ length: skeletonRows }, (_, i) => (
                  <tr key={i} className="border-b border-border last:border-b-0">
                    {columns.map((col) => (
                      <td key={col.id} className="px-4 py-3">
                        <Skeleton text className={cn('w-3/4', col.numeric === true && 'ml-auto w-1/2')} />
                      </td>
                    ))}
                    {actions !== undefined && <td className="px-4 py-3" />}
                  </tr>
                ))
              : entries.map(({ item: row, id, leaving, collapsed, className: motion, style }) =>
                  // A table row cannot collapse (.sg-collapse is a grid): it fades out, then goes.
                  collapsed ? null : (
                  <tr
                    key={id}
                    inert={leaving}
                    style={style}
                    className={cn('border-b border-border transition-colors last:border-b-0 hover:bg-surface-hover', motion)}
                  >
                    {columns.map((col) => (
                      <td
                        key={col.id}
                        className={cn('px-4 py-3 align-middle text-text', col.numeric === true && 'data text-right')}
                      >
                        {col.cell(row)}
                      </td>
                    ))}
                    {actions !== undefined && (
                      <td className="px-4 py-2 text-right">
                        <div className="inline-flex items-center gap-1">{actions(row)}</div>
                      </td>
                    )}
                  </tr>
                  ),
                )}
          </tbody>
        </table>
      </div>

      {/* Cards (narrow containers) */}
      <ul aria-label={caption} className={cn('m-0 flex list-none flex-col p-0 @xl/list:hidden', showSkeleton && 'sg-loader-in gap-2')}>
        {showSkeleton
          ? Array.from({ length: skeletonRows }, (_, i) => (
              <li key={i} className="flex flex-col gap-3 rounded-md border border-border bg-surface p-4">
                <Skeleton text className="w-1/2" />
                <Skeleton text className="w-3/4" />
              </li>
            ))
          : entries.map(({ item: row, id, leaving, collapsed, className: motion, style }, index) => (
              // Spacing lives inside the collapsing wrapper, so a removed card's gap closes with it.
              <li key={id} className="sg-collapse" data-collapsed={collapsed ? '' : undefined} inert={leaving}>
                <div>
                <div className={index === last ? undefined : 'pb-2'}>
                <div style={style} className={cn('flex flex-col gap-3 rounded-md border border-border bg-surface p-4', motion)}>
                {primary !== undefined && <div className="text-base font-medium text-text">{primary.cell(row)}</div>}
                {cardColumns.length > 0 && (
                  <dl className="m-0 grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
                    {cardColumns.map((col) => (
                      <div key={col.id} className="contents">
                        <dt className="data text-xs leading-[inherit] text-text-muted">{col.header}</dt>
                        <dd className={cn('m-0 min-w-0 text-right text-text', col.numeric === true && 'data')}>
                          {col.cell(row)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}
                {actions !== undefined && (
                  <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-3">{actions(row)}</div>
                )}
                </div>
                </div>
                </div>
              </li>
            ))}
      </ul>
    </div>
  );
}
