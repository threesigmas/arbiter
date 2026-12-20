import { Link } from '@tanstack/react-router';
import { Plus, Wallet } from 'lucide-react';
import { useMemo } from 'react';

import type { EvmWallet, SdkClient_Serialize, WalletAccessEntry } from '@/bindings';
import { Address } from '@/components/data';
import { Button, type Column, DataList, EmptyState, useToast } from '@/components/ui';
import { useSdkClients, useWalletAccess } from '@/features/clients/queries';
import { describeError } from '@/features/session/errors';
import { useSessionReady } from '@/features/session/queries';

import { useCreateEvmWallet, useEvmWallets } from './queries';
import { linkClasses, PageHeader } from './ui';

/** Clients that can see each wallet, by wallet id. */
function clientsByWallet(
  accesses: readonly WalletAccessEntry[] | undefined,
  clients: readonly SdkClient_Serialize[] | undefined,
): Map<number, SdkClient_Serialize[]> {
  const byWallet = new Map<number, SdkClient_Serialize[]>();
  if (accesses === undefined || clients === undefined) return byWallet;
  const clientById = new Map(clients.map((c) => [c.id, c]));
  for (const access of accesses) {
    const client = clientById.get(access.sdk_client_id);
    if (client === undefined) continue;
    const list = byWallet.get(access.wallet_id) ?? [];
    list.push(client);
    byWallet.set(access.wallet_id, list);
  }
  return byWallet;
}

export function WalletsPage() {
  const wallets = useEvmWallets();
  const accesses = useWalletAccess();
  const clients = useSdkClients();
  const create = useCreateEvmWallet();
  const toast = useToast();
  // Mutations pause while reconnecting (cached data stays visible).
  const ready = useSessionReady();

  const access = useMemo(() => clientsByWallet(accesses.data, clients.data), [accesses.data, clients.data]);
  // Access is secondary data: if it fails, the column says so instead of hiding wallets.
  const accessUnavailable = accesses.isError || clients.isError;
  const accessLoading = accesses.isPending || clients.isPending;

  const onCreate = () => {
    create.mutate(undefined, {
      onSuccess: (wallet) => {
        toast({ title: `Wallet #${wallet.id} created`, description: wallet.address, tone: 'positive' });
      },
      onError: (error) => {
        toast({ ...describeError(error), tone: 'negative' });
      },
    });
  };

  const columns: Column<EvmWallet>[] = [
    {
      id: 'address',
      header: 'Address',
      primary: true,
      cell: (w) => (
        <>
          <Address value={w.address} className="hidden @3xl/list:inline-flex" full />
          <Address value={w.address} className="@3xl/list:hidden" />
        </>
      ),
    },
    {
      id: 'clients',
      header: 'Clients with access',
      cell: (w) => {
        if (accessUnavailable) return <span className="text-text-muted">Unavailable</span>;
        if (accessLoading) return <span className="text-text-muted">…</span>;
        const list = access.get(w.id) ?? [];
        if (list.length === 0) return <span className="text-text-muted">None</span>;
        return (
          <span className="inline-flex flex-wrap justify-end gap-x-3 gap-y-1 @xl/list:justify-start">
            {list.map((c) => (
              <Link
                key={c.id}
                to="/clients/$clientId"
                params={{ clientId: c.id }}
                className={linkClasses}
              >
                {c.info.name}
              </Link>
            ))}
          </span>
        );
      },
    },
    { id: 'id', header: 'Wallet', numeric: true, width: '96px', cell: (w) => `#${w.id}` },
  ];

  const error = wallets.isError
    ? {
        title: 'Couldn’t load wallets',
        message: describeError(wallets.error).message,
        onRetry: () => void wallets.refetch(),
        retrying: wallets.isFetching,
      }
    : undefined;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Wallets"
        description="EVM wallets held by the vault. Keys never leave it; SDK clients sign through grants."
        action={
          <Button variant="primary" icon={<Plus aria-hidden />} loading={create.isPending} disabled={!ready} onClick={onCreate}>
            New wallet
          </Button>
        }
      />
      <DataList
        caption="EVM wallets"
        columns={columns}
        rows={wallets.data}
        getRowId={(w) => String(w.id)}
        loading={wallets.isPending}
        error={error}
        empty={
          <EmptyState
            icon={<Wallet aria-hidden />}
            title="No wallets yet"
            description="A new wallet’s key is generated and kept inside the vault."
          />
        }
      />
    </div>
  );
}
