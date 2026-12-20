import { createFileRoute } from '@tanstack/react-router';

import { GrantsPage } from '@/features/grants/GrantsPage';
import { validateGrantsSearch } from '@/features/grants/search';

export const Route = createFileRoute('/_app/grants/')({
  validateSearch: validateGrantsSearch,
  component: GrantsRoute,
});

function GrantsRoute() {
  const { walletAccessId } = Route.useSearch();
  return <GrantsPage walletAccessId={walletAccessId} />;
}
