import { Link } from '@tanstack/react-router';
import { Plug } from 'lucide-react';

import type { SdkClient_Serialize } from '@/bindings';
import { Fingerprint, Timestamp } from '@/components/data';
import { type Column, DataList, EmptyState } from '@/components/ui';
import { describeError } from '@/features/session/errors';
import { linkClasses, PageHeader } from '@/features/wallets/ui';

import { useSdkClients } from './queries';

const COLUMNS: readonly Column<SdkClient_Serialize>[] = [
  {
    id: 'name',
    header: 'Name',
    primary: true,
    cell: (c) => (
      <span className="flex min-w-0 flex-col gap-1">
        <Link to="/clients/$clientId" params={{ clientId: c.id }} className={linkClasses}>
          {c.info.name}
        </Link>
        {c.info.description !== null && c.info.description !== '' && (
          <span className="text-sm text-text-muted">{c.info.description}</span>
        )}
      </span>
    ),
  },
  {
    id: 'version',
    header: 'Version',
    cell: (c) =>
      c.info.version === null || c.info.version === '' ? (
        <span className="text-text-muted">Not reported</span>
      ) : (
        <span className="data">{c.info.version}</span>
      ),
  },
  { id: 'key', header: 'Key', cell: (c) => <Fingerprint value={c.public_key.fingerprint} /> },
  { id: 'registered', header: 'Registered', cell: (c) => <Timestamp value={c.registered_at} format="date" /> },
  { id: 'id', header: 'Client', numeric: true, width: '96px', cell: (c) => `#${c.id}` },
];

export function ClientsPage() {
  const clients = useSdkClients({ poll: true });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="SDK clients"
        description="Applications that may ask Arbiter for signatures. They register themselves; you approve each one when it first connects."
      />
      <DataList
        caption="SDK clients"
        columns={COLUMNS}
        rows={clients.data}
        getRowId={(c) => String(c.id)}
        loading={clients.isPending}
        error={
          clients.isError
            ? {
                title: 'Couldn’t load SDK clients',
                message: describeError(clients.error).message,
                onRetry: () => void clients.refetch(),
                retrying: clients.isFetching,
              }
            : undefined
        }
        empty={
          <EmptyState
            icon={<Plug aria-hidden />}
            title="No SDK clients yet"
            description="When a client connects, you’ll be asked to approve it. Requests only arrive while this app is open and connected."
          />
        }
      />
    </div>
  );
}
