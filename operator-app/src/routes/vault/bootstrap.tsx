import { createFileRoute } from '@tanstack/react-router';

import { allow, guardRoute } from '@/features/session/boot';
import { BootstrapPage } from '@/features/vault/BootstrapPage';

export const Route = createFileRoute('/vault/bootstrap')({
  beforeLoad: ({ context }) => guardRoute(context.queryClient, allow.bootstrap),
  component: BootstrapPage,
});
