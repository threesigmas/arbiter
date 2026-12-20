import { createFileRoute } from '@tanstack/react-router';

import { allow, guardRoute } from '@/features/session/boot';
import { VaultStatusPage } from '@/features/vault/VaultStatusPage';

export const Route = createFileRoute('/vault/status')({
  beforeLoad: ({ context }) => guardRoute(context.queryClient, allow.vaultStatus),
  component: VaultStatusPage,
});
