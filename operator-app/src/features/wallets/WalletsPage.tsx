import { Link } from '@tanstack/react-router';
import { Plus, Wallet } from 'lucide-react';
import { useMemo } from 'react';

import type { EvmGrant_Serialize, EvmWallet, SdkClient_Serialize, WalletAccessEntry } from '@/bindings';
import { Address } from '@/components/data';
import { ScreenBar } from '@/components/shell/ScreenBar';
import { Button, type Column, DataList, EmptyState, useToast } from '@/components/ui';
import { useSdkClients, useWalletAccess } from '@/features/clients/queries';
import { useEvmGrants } from '@/features/grants/queries';
import { describeError } from '@/features/session/errors';
import { useSessionReady } from '@/features/session/queries';
import { formatInteger } from '@/lib/format';

import { useCreateEvmWallet, useEvmWallets } from './queries';
import { linkClasses } from './ui';

/** Apps that can use each wallet, by wallet id. */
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

/** Spending rules per wallet id (each rule belongs to one app's use of one wallet). */
function rulesByWallet(
  accesses: readonly WalletAccessEntry[] | undefined,
  grants: readonly EvmGrant_Serialize[] | undefined,
): Map<number, number> | undefined {
  if (accesses === undefined || grants === undefined) return undefined;
  const walletOfAccess = new Map(accesses.map((a) => [a.id, a.wallet_id]));
  const counts = new Map<number, number>();
  for (const grant of grants) {
    const wallet = walletOfAccess.get(grant.shared.wallet_access_id);
    if (wallet !== undefined) counts.set(wallet, (counts.get(wallet) ?? 0) + 1);
  }
  return counts;
}

export function WalletsPage() {
  const wallets = useEvmWallets();
  const accesses = useWalletAccess();
  const clients = useSdkClients();
  const grants = useEvmGrants();
  const create = useCreateEvmWallet();
  const toast = useToast();
  // Mutations pause while reconnecting (cached data stays visible).
  const ready = useSessionReady();

  const usedBy = useMemo(() => clientsByWallet(accesses.data, clients.data), [accesses.data, clients.data]);
  const rules = useMemo(() => rulesByWallet(accesses.data, grants.data), [accesses.data, grants.data]);
  // Secondary data: if it fails, the column says so instead of hiding wallets.
  const usedByUnavailable = accesses.isError || clients.isError;
  const usedByLoading = accesses.isPending || clients.isPending;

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
      id: 'apps',
      header: 'Used by',
      cell: (w) => {
        if (usedByUnavailable) return <span className="text-text-muted">Unavailable</span>;
        if (usedByLoading) return <span className="text-text-muted">…</span>;
        const list = usedBy.get(w.id) ?? [];
        if (list.length === 0) return <span className="text-text-muted">No apps yet</span>;
        return (
          <span className="inline-flex flex-wrap justify-end gap-x-3 gap-y-1 @xl/list:justify-start">
            {list.map((c) => (
              <Link key={c.id} to="/clients/$clientId" params={{ clientId: c.id }} className={linkClasses}>
                {c.info.name}
              </Link>
            ))}
          </span>
        );
      },
    },
    {
      id: 'rules',
      header: 'Spending rules',
      cell: (w) => {
        if (rules === undefined) {
          return <span className="text-text-muted">{grants.isError || accesses.isError ? 'Unavailable' : '…'}</span>;
        }
        const count = rules.get(w.id) ?? 0;
        if (count === 0) return <span className="text-text-muted">No rules yet</span>;
        return `${formatInteger(count)} ${count === 1 ? 'rule' : 'rules'}`;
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
      <ScreenBar
        title="Wallets"
        action={
          <Button variant="primary" icon={<Plus aria-hidden />} loading={create.isPending} disabled={!ready} onClick={onCreate}>
            New wallet
          </Button>
        }
      />
      <DataList
        caption="Wallets"
        columns={columns}
        rows={wallets.data}
        getRowId={(w) => String(w.id)}
        loading={wallets.isPending}
        error={error}
        empty={
          <EmptyState
            icon={<Wallet aria-hidden />}
            title="No wallets yet"
            description="A new wallet’s key is created inside the vault and never leaves it."
          />
        }
      />
    </div>
  );
}
