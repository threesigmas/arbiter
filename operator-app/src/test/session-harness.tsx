/**
 * Renders one screen inside a small memory router with stub pages for every
 * other path, plus the query client and toasts. Navigation can be asserted
 * through `router.state.location.pathname` or the stub's text.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';

import { ToastProvider } from '@/components/ui/Toast';

// jsdom has no scrolling; the router's scroll restoration calls it.
window.scrollTo = () => undefined;

const PATHS = [
  '/',
  '/onboarding',
  '/onboarding/identity',
  '/onboarding/server',
  '/connect',
  '/vault/unseal',
  '/vault/bootstrap',
  '/vault/status',
  '/wallets',
  '/clients',
  '/grants',
  '/callouts',
  '/about',
] as const;

export function createTestQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } },
  });
}

export interface HarnessOptions {
  /** Path the screen is mounted at (and starts on). Default `/`. */
  path?: string;
  queryClient?: QueryClient;
}

export function renderScreen(Screen: () => ReactNode, { path = '/', queryClient = createTestQueryClient() }: HarnessOptions = {}) {
  const rootRoute = createRootRoute({ component: Outlet });
  const all = PATHS.includes(path as (typeof PATHS)[number]) ? PATHS : [...PATHS, path];
  const routes = all.map((p) =>
    createRoute({
      getParentRoute: () => rootRoute,
      path: p,
      component: p === path ? Screen : () => <p data-testid="stub-route">{p}</p>,
    }),
  );
  const router = createRouter({
    routeTree: rootRoute.addChildren(routes),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  const utils = render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>,
  );
  return { ...utils, router, queryClient };
}
