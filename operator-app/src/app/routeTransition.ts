/**
 * Screen changes as view transitions (`css/motion.css`): every navigation, including the guards' redirects,
 * runs inside `document.startViewTransition()` with a type that says which
 * way the operator is going:
 *
 * - `sg-forward`: deeper (a list → one item, a page → its form) or the next
 *   step of setup (onboarding → connect → vault → app);
 * - `sg-back`: the reverse (a lost session drops back to connect, Cancel);
 * - `sg-lateral`: beside (the same screen in a new state, and anything to
 *   or from the splash, whose wordmark must not travel once it has arrived);
 * - `app-tab-forward` / `app-tab-back`: another primary tab, later or earlier
 *   in the navigation. The kit's lateral recipe only cross-fades, so the app
 *   adds these (src/styles/app.css): the content slides along the nav's axis
 *   (vertical beside the desktop sidebar, horizontal above the phone's
 *   bottom bar) in the direction of travel, on the kit's screen-change
 *   tokens.
 *
 * TanStack Router (1.171) calls `startViewTransition({ update, types })`
 * itself when `defaultViewTransition` has a `types` function, but only where
 * the engine supports view-transition types. Engines with view transitions
 * but no types get the kit's other switch, `data-sg-nav` on <html>, set by
 * {@link installNavDirectionFallback} before the router starts the
 * transition. Engines without view transitions swap the screen at once.
 *
 * Only `.sg-route` (the content region of AppShell and PageFrame) travels;
 * the chrome around it stays in place (AppShell names its chrome so it is
 * captured on its own and only cross-fades where it changed, like the title).
 */
import type { AnyRouter, ParsedLocation } from '@tanstack/react-router';

export type NavDirection = 'forward' | 'back' | 'lateral' | 'tab-forward' | 'tab-back';

/** Setup steps in order; a later step is "forward". Longest prefix first. */
const FLOW: readonly (readonly [prefix: string, rank: number])[] = [
  ['/onboarding/server', 3],
  ['/onboarding/identity', 2],
  ['/onboarding', 1],
  ['/connect', 4],
  ['/vault', 5],
];
/** Rank of every app section (the step after the vault). */
const APP_RANK = 6;

function normalize(path: string): string {
  const trimmed = path.replace(/\/+$/, '');
  return trimmed === '' ? '/' : trimmed;
}

function within(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`);
}

function depth(path: string): number {
  return path.split('/').filter((s) => s !== '').length;
}

function rank(path: string, sections: readonly string[]): number | undefined {
  if (sections.some((s) => within(path, s))) return APP_RANK;
  return FLOW.find(([prefix]) => within(path, prefix))?.[1];
}

/**
 * Direction of a navigation from `from` to `to` (pathnames). `sections` are
 * the app's top-level tabs (the primary navigation), which are siblings.
 */
export function navDirection(from: string, to: string, sections: readonly string[]): NavDirection {
  const a = normalize(from);
  const b = normalize(to);
  // Same screen, new state (a search-param filter): beside.
  if (a === b) return 'lateral';
  // The splash cross-fades both ways: its wordmark never moves once it has arrived.
  if (a === '/' || b === '/') return 'lateral';

  const sectionA = sections.find((s) => within(a, s));
  const sectionB = sections.find((s) => within(b, s));
  if (sectionA !== undefined && sectionB !== undefined) {
    // Another tab, wherever inside it you were: along the nav, in its order.
    if (sectionA !== sectionB) return sections.indexOf(sectionB) > sections.indexOf(sectionA) ? 'tab-forward' : 'tab-back';
    // The same tab: deeper or back up (a list ↔ one item, a page ↔ its form).
    const da = depth(a);
    const db = depth(b);
    if (db === da) return 'lateral';
    return db > da ? 'forward' : 'back';
  }

  const ra = rank(a, sections);
  const rb = rank(b, sections);
  if (ra !== undefined && rb !== undefined) {
    // Two states of the same step (vault unseal ↔ vault status): beside.
    if (ra === rb) return 'lateral';
    return rb > ra ? 'forward' : 'back';
  }

  // Unknown paths (not found): by depth.
  const da = depth(a);
  const db = depth(b);
  if (db === da) return 'lateral';
  return db > da ? 'forward' : 'back';
}

export type NavType = 'sg-forward' | 'sg-back' | 'sg-lateral' | 'app-tab-forward' | 'app-tab-back';

/**
 * The view-transition type for a direction: the kit's `sg-*` types
 * (`css/motion.css`), or the app's `app-tab-*` (src/styles/app.css).
 */
export function navType(direction: NavDirection): NavType {
  switch (direction) {
    case 'tab-forward':
      return 'app-tab-forward';
    case 'tab-back':
      return 'app-tab-back';
    case 'forward':
    case 'back':
    case 'lateral':
      return `sg-${direction}`;
  }
}

/** What the router tells about a navigation (a subset of router-core's location change info). */
export interface LocationChange {
  fromLocation?: ParsedLocation | undefined;
  toLocation: ParsedLocation;
  hrefChanged: boolean;
}

/**
 * The `{ types }` form of the router's `viewTransition` options, written out
 * here (router-core's ViewTransitionOptions is not re-exported by
 * @tanstack/react-router, and deriving it from NavigateOptions would make
 * the registered router's type refer to itself).
 */
export interface ViewTransitionOptions {
  types: (change: LocationChange) => string[] | false;
}

/** Direction for a router location change, or null when there is nothing to animate. */
export function directionOf(change: LocationChange, sections: readonly string[]): NavDirection | null {
  // First load (the splash owns first paint) and hash-only changes: no transition.
  if (change.fromLocation === undefined || !change.hrefChanged) return null;
  if (change.fromLocation.pathname === change.toLocation.pathname && change.fromLocation.searchStr === change.toLocation.searchStr) {
    return null;
  }
  return navDirection(change.fromLocation.pathname, change.toLocation.pathname, sections);
}

/** `defaultViewTransition` for the router: every navigation gets its typed transition. */
export function routeViewTransition(sections: readonly string[]): ViewTransitionOptions {
  return {
    types: (change) => {
      const direction = directionOf(change, sections);
      return direction === null ? false : [navType(direction)];
    },
  };
}

/** Whether this engine runs view transitions, and whether it knows their types. */
export function viewTransitionSupport(doc: Document = document): { transitions: boolean; types: boolean } {
  const transitions = typeof doc.startViewTransition === 'function';
  const types =
    transitions && typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('selector(:active-view-transition-type(a))');
  return { transitions, types };
}

/**
 * For engines with view transitions but without types: mirror the direction
 * into `data-sg-nav` on <html> (`forward`, `back`, `lateral` for the kit,
 * `tab-forward`, `tab-back` for the app's tab recipe) as each navigation
 * starts loading (before the router calls startViewTransition). The
 * attribute only styles
 * `::view-transition-*` pseudo-elements, which exist only while a transition
 * runs, and the app starts no other view transitions, so it simply stays
 * until the next navigation replaces it. Returns the unsubscribe function.
 */
export function installNavDirectionFallback(
  router: Pick<AnyRouter, 'subscribe'>,
  sections: readonly string[],
  doc: Document = document,
): () => void {
  const support = viewTransitionSupport(doc);
  if (!support.transitions || support.types) return () => undefined;
  return router.subscribe('onBeforeLoad', (event) => {
    const direction = directionOf(event, sections);
    const root = doc.documentElement;
    if (direction === null) delete root.dataset['sgNav'];
    else root.dataset['sgNav'] = direction;
  });
}

/**
 * Runs `update` (which must change the DOM synchronously, e.g. through
 * flushSync) as a screen change in `direction`, outside the router: the
 * kit's own `navigate()` recipe. Types where the engine has them, otherwise
 * `data-sg-nav` for the duration; without view transitions it just runs
 * `update`. Used by the /dev/design motion specimens.
 */
export function startNavTransition(update: () => void, direction: NavDirection, doc: Document = document): ViewTransition | undefined {
  const support = viewTransitionSupport(doc);
  if (!support.transitions) {
    update();
    return undefined;
  }
  if (support.types) return doc.startViewTransition({ update, types: [navType(direction)] });
  const root = doc.documentElement;
  root.dataset['sgNav'] = direction;
  const transition = doc.startViewTransition(update);
  void transition.finished.finally(() => {
    if (root.dataset['sgNav'] === direction) delete root.dataset['sgNav'];
  });
  return transition;
}
