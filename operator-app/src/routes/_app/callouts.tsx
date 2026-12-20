import { createFileRoute } from '@tanstack/react-router';

import { CalloutsPage } from '@/features/callouts/CalloutsPage';

export const Route = createFileRoute('/_app/callouts')({
  component: CalloutsPage,
});
