import { createFileRoute } from '@tanstack/react-router';

import { allow, guardRoute } from '@/features/session/boot';
import { UnsealPage } from '@/features/vault/UnsealPage';

export const Route = createFileRoute('/vault/unseal')({
  beforeLoad: ({ context }) => guardRoute(context.queryClient, allow.unseal),
  component: UnsealPage,
});
