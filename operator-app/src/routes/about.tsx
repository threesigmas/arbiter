import { createFileRoute } from '@tanstack/react-router';

import { AboutPage } from '@/features/about/AboutPage';

/** No guard: About works in every state (inside the shell when the session is ready). */
export const Route = createFileRoute('/about')({
  component: AboutPage,
});
