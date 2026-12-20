import { createFileRoute } from '@tanstack/react-router';

import { ConnectPage } from '@/features/connection/ConnectPage';
import { allow, guardRoute } from '@/features/session/boot';

export const Route = createFileRoute('/connect')({
  beforeLoad: ({ context }) => guardRoute(context.queryClient, allow.connect),
  component: ConnectPage,
});
