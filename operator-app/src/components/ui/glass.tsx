import { createContext, type ReactNode, useContext } from 'react';

/**
 * Glass layering (`css/glass.css`).
 *
 * The depth is how many glass layers are already under a point of the
 * screen: 0 on the backdrop, 1 inside a pane (sidebar, top bar, card), 2
 * inside a modal dialog (overlay glass over a page whose panes are glass).
 * The kit's rules then follow from it:
 *
 * - no glass inside glass: a card inside a pane is a plain `--surface` card;
 * - at most two overlapping glass layers: a popover, menu or tooltip at
 *   depth 2 (inside a dialog) uses the solid raised surface instead.
 *
 * Radix portals keep React context, so floating content knows where its
 * trigger lives.
 */
export type GlassDepth = 0 | 1 | 2;

const GlassDepthContext = createContext<GlassDepth>(0);

/** Glass layers under the current point. */
export function useGlassDepth(): GlassDepth {
  return useContext(GlassDepthContext);
}

/** Marks its subtree as sitting on a glass layer. */
export function GlassLayer({ depth, children }: { depth: GlassDepth; children: ReactNode }) {
  return <GlassDepthContext.Provider value={depth}>{children}</GlassDepthContext.Provider>;
}

/** The next depth inside a pane at `depth`. */
export function innerDepth(depth: GlassDepth): GlassDepth {
  return depth === 0 ? 1 : 2;
}

/**
 * Surface classes for a floating layer (popover, menu, tooltip, toast):
 * raised glass, or the solid raised surface where a third glass layer
 * would stack.
 */
export function floatingSurface(depth: GlassDepth): string {
  return depth >= 2 ? 'rounded-md border border-border bg-surface-raised shadow-raised' : 'sg-glass sg-glass--raised';
}

/** Surface classes for an in-flow pane (card, panel): pane glass on the backdrop, a plain card inside glass. */
export function paneSurface(depth: GlassDepth): string {
  return depth === 0 ? 'sg-glass' : 'rounded-md border border-border bg-surface';
}
