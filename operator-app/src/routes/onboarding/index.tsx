import { createFileRoute } from '@tanstack/react-router';

import { WelcomePage } from '@/features/onboarding/WelcomePage';
import { allow, guardRoute } from '@/features/session/boot';

export const Route = createFileRoute('/onboarding/')({
  beforeLoad: ({ context }) => guardRoute(context.queryClient, allow.onboardingWelcome),
  component: WelcomePage,
});
