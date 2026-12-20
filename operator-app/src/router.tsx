import type { QueryClient } from '@tanstack/react-query';
import { createRouter } from '@tanstack/react-router';

import { NAV_SECTIONS } from '@/app/nav';
import { installNavDirectionFallback, routeViewTransition } from '@/app/routeTransition';
import { EchoLoader } from '@/components/ui/EchoLoader';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { motionMs } from '@/lib/motion';

import { routeTree } from './routeTree.gen';

/** Context available to every route's loader / beforeLoad. */
export interface RouterContext {
  queryClient: QueryClient;
}

export function createAppRouter(queryClient: QueryClient) {
  const router = createRouter({
    routeTree,
    context: { queryClient },
    defaultPreload: 'intent',
    // Let TanStack Query own caching; the router just triggers loaders.
    defaultPreloadStaleTime: 0,
    scrollRestoration: true,
    // Every navigation (links, navigate(), guard redirects) is a typed view
    // transition: forward, back or lateral (src/app/routeTransition.ts).
    defaultViewTransition: routeViewTransition(NAV_SECTIONS),
    // The kit's loader rules: no loader for work under --motion-load-show-after,
    // and once shown it stays --motion-load-min-visible.
    defaultPendingMs: motionMs('--motion-load-show-after'),
    defaultPendingMinMs: motionMs('--motion-load-min-visible'),
    defaultPendingComponent: () => (
      <div className="flex min-h-[50dvh] items-center justify-center">
        <EchoLoader />
      </div>
    ),
    defaultErrorComponent: ({ error, reset }) => (
      <ErrorState
        title="This page failed to load."
        {...(error instanceof Error ? { message: error.message } : {})}
        onRetry={reset}
      />
    ),
    defaultNotFoundComponent: () => (
      <EmptyState title="Page not found." description="The address does not match any page in Arbiter." />
    ),
  });
  installNavDirectionFallback(router, NAV_SECTIONS);
  return router;
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
