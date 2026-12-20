import type { ParsedLocation } from '@tanstack/react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  directionOf,
  installNavDirectionFallback,
  type LocationChange,
  navDirection,
  routeViewTransition,
  startNavTransition,
} from './routeTransition';

const SECTIONS = ['/wallets', '/clients', '/grants', '/callouts', '/about'] as const;

function location(pathname: string, searchStr = ''): ParsedLocation {
  // Only the fields the direction logic reads.
  const partial: Pick<ParsedLocation, 'pathname' | 'searchStr'> = { pathname, searchStr };
  return partial as ParsedLocation;
}

function change(from: string | undefined, to: string, opts: { fromSearch?: string; toSearch?: string; hrefChanged?: boolean } = {}): LocationChange {
  return {
    fromLocation: from === undefined ? undefined : location(from, opts.fromSearch),
    toLocation: location(to, opts.toSearch),
    hrefChanged: opts.hrefChanged ?? true,
  };
}

describe('navDirection', () => {
  it.each([
    // Another tab, wherever inside it: forward down the nav, back up it.
    ['/wallets', '/clients', 'tab-forward'],
    ['/clients/7', '/grants', 'tab-forward'],
    ['/wallets', '/about', 'tab-forward'],
    ['/callouts', '/wallets', 'tab-back'],
    ['/grants/new', '/clients', 'tab-back'],
    ['/about', '/callouts', 'tab-back'],
    // Inside one tab: deeper is forward, up is back.
    ['/clients', '/clients/7', 'forward'],
    ['/clients/7', '/clients', 'back'],
    ['/grants', '/grants/new', 'forward'],
    ['/clients/7', '/clients/8', 'lateral'],
    // The splash cross-fades both ways.
    ['/', '/wallets', 'lateral'],
    ['/', '/vault/unseal', 'lateral'],
    ['/connect', '/', 'lateral'],
    // Setup steps in order.
    ['/onboarding', '/onboarding/identity', 'forward'],
    ['/onboarding/identity', '/onboarding/server', 'forward'],
    ['/onboarding/server', '/connect', 'forward'],
    ['/connect', '/vault/unseal', 'forward'],
    ['/vault/unseal', '/wallets', 'forward'],
    ['/vault/bootstrap', '/vault/unseal', 'lateral'],
    // A lost session drops back.
    ['/wallets', '/connect', 'back'],
    ['/clients/7', '/vault/unseal', 'back'],
    ['/onboarding/server', '/onboarding/identity', 'back'],
    // Same path (search change), trailing slashes.
    ['/grants', '/grants/', 'lateral'],
    // Unknown paths: by depth.
    ['/nope', '/nope/deeper', 'forward'],
  ] as const)('%s → %s is %s', (from, to, expected) => {
    expect(navDirection(from, to, SECTIONS)).toBe(expected);
  });
});

describe('directionOf / routeViewTransition', () => {
  const { types } = routeViewTransition(SECTIONS);

  it('does not animate the first load', () => {
    expect(directionOf(change(undefined, '/'), SECTIONS)).toBeNull();
    expect(types(change(undefined, '/'))).toBe(false);
  });

  it('does not animate hash-only or unchanged navigations', () => {
    expect(types(change('/wallets', '/wallets', { hrefChanged: false }))).toBe(false);
    expect(types(change('/wallets', '/wallets'))).toBe(false);
  });

  it('types each navigation by its direction', () => {
    expect(types(change('/clients', '/clients/7'))).toEqual(['sg-forward']);
    expect(types(change('/clients/7', '/clients'))).toEqual(['sg-back']);
    expect(types(change('/wallets', '/grants'))).toEqual(['app-tab-forward']);
    expect(types(change('/grants', '/wallets'))).toEqual(['app-tab-back']);
  });

  it('treats a search-only change as lateral', () => {
    expect(types(change('/grants', '/grants', { toSearch: '?walletAccessId=3' }))).toEqual(['sg-lateral']);
  });
});

type Listener = (event: LocationChange) => void;

function fakeDocument(withTransitions: boolean): { doc: Document; start: ReturnType<typeof vi.fn>; finish: () => void } {
  const root = document.createElement('html');
  let finish = (): void => undefined;
  const start = vi.fn((arg: unknown) => {
    if (typeof arg === 'function') (arg as () => void)();
    else (arg as { update: () => void }).update();
    const finished = new Promise<void>((resolve) => {
      finish = resolve;
    });
    return { finished };
  });
  const doc = { documentElement: root, ...(withTransitions ? { startViewTransition: start } : {}) };
  return {
    doc: doc as unknown as Document,
    start,
    finish: () => {
      finish();
    },
  };
}

describe('view-transition fallbacks', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('mirrors the direction into data-sg-nav where types are unsupported', () => {
    vi.stubGlobal('CSS', { supports: () => false });
    const { doc } = fakeDocument(true);
    let listener: Listener | undefined;
    const router = {
      subscribe: vi.fn((event: string, fn: Listener) => {
        expect(event).toBe('onBeforeLoad');
        listener = fn;
        return () => undefined;
      }),
    };
    installNavDirectionFallback(router as never, SECTIONS, doc);
    expect(listener).toBeDefined();
    listener?.(change('/clients', '/clients/7'));
    expect(doc.documentElement.dataset['sgNav']).toBe('forward');
    listener?.(change(undefined, '/'));
    expect(doc.documentElement.dataset['sgNav']).toBeUndefined();
  });

  it('does not subscribe where the router can type transitions itself', () => {
    vi.stubGlobal('CSS', { supports: () => true });
    const { doc } = fakeDocument(true);
    const router = { subscribe: vi.fn(() => () => undefined) };
    installNavDirectionFallback(router as never, SECTIONS, doc);
    expect(router.subscribe).not.toHaveBeenCalled();
  });

  it('startNavTransition passes types when supported', () => {
    vi.stubGlobal('CSS', { supports: () => true });
    const { doc, start } = fakeDocument(true);
    const update = vi.fn();
    startNavTransition(update, 'back', doc);
    expect(update).toHaveBeenCalledOnce();
    expect(start).toHaveBeenCalledWith({ update, types: ['sg-back'] });
  });

  it('startNavTransition sets data-sg-nav for the transition without types', async () => {
    vi.stubGlobal('CSS', { supports: () => false });
    const { doc, finish } = fakeDocument(true);
    const transition = startNavTransition(vi.fn(), 'forward', doc);
    expect(doc.documentElement.dataset['sgNav']).toBe('forward');
    finish();
    await transition?.finished;
    await Promise.resolve();
    expect(doc.documentElement.dataset['sgNav']).toBeUndefined();
  });

  it('mirrors tab directions into data-sg-nav too', () => {
    vi.stubGlobal('CSS', { supports: () => false });
    const { doc } = fakeDocument(true);
    let listener: Listener | undefined;
    const router = {
      subscribe: vi.fn((_event: string, fn: Listener) => {
        listener = fn;
        return () => undefined;
      }),
    };
    installNavDirectionFallback(router as never, SECTIONS, doc);
    listener?.(change('/wallets', '/callouts'));
    expect(doc.documentElement.dataset['sgNav']).toBe('tab-forward');
    listener?.(change('/callouts', '/clients/7'));
    expect(doc.documentElement.dataset['sgNav']).toBe('tab-back');
  });

  it('startNavTransition passes the app tab types when supported', () => {
    vi.stubGlobal('CSS', { supports: () => true });
    const { doc, start } = fakeDocument(true);
    const update = vi.fn();
    startNavTransition(update, 'tab-back', doc);
    expect(start).toHaveBeenCalledWith({ update, types: ['app-tab-back'] });
  });

  it('startNavTransition just updates without view transitions', () => {
    const { doc } = fakeDocument(false);
    const update = vi.fn();
    expect(startNavTransition(update, 'lateral', doc)).toBeUndefined();
    expect(update).toHaveBeenCalledOnce();
  });
});
