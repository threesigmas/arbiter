import { createFileRoute } from '@tanstack/react-router';

import { IdentityPage } from '@/features/onboarding/IdentityPage';
import { allow, guardRoute } from '@/features/session/boot';

export const Route = createFileRoute('/onboarding/identity')({
  beforeLoad: ({ context }) => guardRoute(context.queryClient, allow.hasIdentity),
  component: IdentityPage,
});
