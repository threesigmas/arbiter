import { createFileRoute } from '@tanstack/react-router';

import { ServerPage } from '@/features/onboarding/ServerPage';
import { allow, guardRoute } from '@/features/session/boot';

export const Route = createFileRoute('/onboarding/server')({
  beforeLoad: ({ context }) => guardRoute(context.queryClient, allow.hasIdentity),
  component: ServerPage,
});
