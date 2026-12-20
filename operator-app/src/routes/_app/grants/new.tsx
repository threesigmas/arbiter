import { createFileRoute } from '@tanstack/react-router';

import { NewGrantPage } from '@/features/grants/NewGrantPage';
import { validateNewGrantSearch } from '@/features/grants/search';

export const Route = createFileRoute('/_app/grants/new')({
  validateSearch: validateNewGrantSearch,
  component: NewGrantRoute,
});

function NewGrantRoute() {
  const prefill = Route.useSearch();
  return <NewGrantPage prefill={prefill} />;
}
