import { createFileRoute, Outlet } from '@tanstack/react-router';

import { SessionShell } from '@/app/SessionShell';
import { allow, guardRoute, useBootGuard } from '@/features/session/boot';

/**
 * Pathless layout for the dashboard: needs `Connected{Ready}` to enter. Once
 * inside, a reconnect the supervisor handles by itself keeps the screen (with
 * a "Reconnecting" banner); anything that needs the operator routes away.
 */
export const Route = createFileRoute('/_app')({
  beforeLoad: ({ context }) => guardRoute(context.queryClient, allow.ready, { tolerateReconnect: true }),
  component: AppLayout,
});

function AppLayout() {
  useBootGuard(allow.ready, { tolerateReconnect: true });
  return (
    <SessionShell>
      <Outlet />
    </SessionShell>
  );
}
