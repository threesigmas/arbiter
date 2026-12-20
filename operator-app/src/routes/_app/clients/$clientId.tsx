import { createFileRoute } from '@tanstack/react-router';

import { ClientDetailPage } from '@/features/clients/ClientDetailPage';
import { parseId } from '@/features/grants/search';

export const Route = createFileRoute('/_app/clients/$clientId')({
  // A non-numeric id parses to -1, which matches no client: the page shows its not-found view.
  params: {
    parse: ({ clientId }) => ({ clientId: parseId(clientId) ?? -1 }),
    stringify: ({ clientId }) => ({ clientId: String(clientId) }),
  },
  component: ClientDetailRoute,
});

function ClientDetailRoute() {
  const { clientId } = Route.useParams();
  return <ClientDetailPage key={clientId} clientId={clientId} />;
}
