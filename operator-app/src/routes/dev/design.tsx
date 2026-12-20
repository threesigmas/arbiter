import { createFileRoute, lazyRouteComponent, notFound } from '@tanstack/react-router';

/**
 * Dev-only design review page. In production builds `import.meta.env.DEV` is
 * the literal `false`, so the dynamic import below is dead code and the
 * design page is not in the bundle; the route itself answers 404.
 */
export const Route = createFileRoute('/dev/design')({
  beforeLoad: () => {
    // eslint-disable-next-line @typescript-eslint/only-throw-error -- TanStack Router's notFound() is meant to be thrown
    if (!import.meta.env.DEV) throw notFound();
  },
  component: import.meta.env.DEV ? lazyRouteComponent(() => import('@/dev/DesignPage'), 'DesignPage') : () => null,
});
