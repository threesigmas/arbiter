import { createFileRoute } from '@tanstack/react-router';

import { SplashPage } from '@/features/boot/SplashPage';

/** Boot / splash: connects when configured and routes on. */
export const Route = createFileRoute('/')({
  component: SplashPage,
});
