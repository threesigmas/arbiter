import { createRootRouteWithContext, Outlet } from '@tanstack/react-router';

import { SessionEventBridge } from '@/features/session/events';
import type { RouterContext } from '@/router';

/**
 * Root: the app backdrop, the one Tauri event → query cache bridge, then the
 * matched route.
 *
 * The backdrop (`.sg-backdrop`) is painted once, on a
 * fixed box that fills the window and never scrolls, behind everything: it
 * is the soft light the glass panes blur.
 */
export const Route = createRootRouteWithContext<RouterContext>()({
  component: Root,
});

function Root() {
  return (
    <>
      <div aria-hidden className="sg-backdrop pointer-events-none fixed inset-0 -z-10" />
      <SessionEventBridge />
      <Outlet />
    </>
  );
}
