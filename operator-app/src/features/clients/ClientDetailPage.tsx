import { Link } from '@tanstack/react-router';
import { CircleMinus, KeyRound, Plus, TriangleAlert, UserX, Wallet } from 'lucide-react';
import { type ReactNode, useMemo, useState } from 'react';

import type { EvmWallet, SdkClient_Serialize, SdkClientId, WalletAccessEntry } from '@/bindings';
import { Address, Fingerprint, Timestamp } from '@/components/data';
import { BackArrow, backLinkClasses, ScreenBar } from '@/components/shell/ScreenBar';
import {
  Badge,
  Button,
  Card,
  Checkbox,
  type Column,
  DataList,
  Dialog,
  DialogClose,
  DialogContent,
  EmptyState,
  ErrorState,
  Notice,
  Panel,
  Presence,
  Skeleton,
  useToast,
} from '@/components/ui';
import { useEvmGrants } from '@/features/grants/queries';
import { describeError } from '@/features/session/errors';
import { useSessionReady } from '@/features/session/queries';
import { useEvmWallets } from '@/features/wallets/queries';
import { linkClasses } from '@/features/wallets/ui';
import { cn } from '@/lib/cn';
import { formatInteger, truncateAddress } from '@/lib/format';
import { useLoadingPhase } from '@/lib/motion';

import { useGrantWalletAccess, useRevokeWalletAccess, useSdkClients, useWalletAccess } from './queries';

interface AccessRow {
  access: WalletAccessEntry;
  wallet: EvmWallet | undefined;
  grantCount: number | undefined;
}

function BackLink() {
  return (
    <Link to="/clients" aria-label="Back to apps" className={backLinkClasses}>
      <BackArrow />
    </Link>
  );
}

function Meta({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="data text-xs text-text-muted">{label}</dt>
      <dd className="m-0 min-w-0 text-sm text-text">{children}</dd>
    </div>
  );
}

function ClientHeader({ client }: { client: SdkClient_Serialize }) {
  const { info } = client;
  return (
    <Card className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="m-0 text-xl font-semibold break-words">{info.name}</h2>
          {info.description !== null && info.description !== '' && (
            <p className="m-0 max-w-[64ch] text-sm text-text-secondary">{info.description}</p>
          )}
        </div>
        <div className="flex flex-col items-end gap-2">
          <Button variant="destructive" disabled icon={<UserX aria-hidden />} aria-describedby="revoke-client-hint">
            Remove app
          </Button>
          <span id="revoke-client-hint">
            <Badge tone="warning" icon={<TriangleAlert aria-hidden />}>
              Not supported by this server yet
            </Badge>
          </span>
        </div>
      </div>
      <dl className="m-0 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Meta label="App">
          <span className="data">#{client.id}</span>
        </Meta>
        <Meta label="Version">
          {info.version === null || info.version === '' ? (
            <span className="text-text-muted">Not reported</span>
          ) : (
            <span className="data">{info.version}</span>
          )}
        </Meta>
        <Meta label="Added">
          <Timestamp value={client.registered_at} />
        </Meta>
        <div className="sm:col-span-3">
          <Meta label="Key fingerprint">
            <span className="flex items-start gap-2">
              <KeyRound aria-hidden className="mt-1 size-4 flex-none text-text-muted" />
              <Fingerprint value={client.public_key.fingerprint} full />
            </span>
          </Meta>
        </div>
      </dl>
    </Card>
  );
}

function RevokeAccessDialog({
  row,
  clientName,
  onClose,
}: {
  row: AccessRow | null;
  clientName: string;
  onClose: () => void;
}) {
  const revoke = useRevokeWalletAccess();
  const toast = useToast();
  const ready = useSessionReady();
  // The last row stays rendered while the dialog plays its exit animation.
  const [shown, setShown] = useState(row);
  if (row !== null && row !== shown) setShown(row);
  const walletText = shown?.wallet === undefined ? `wallet #${shown?.access.wallet_id ?? ''}` : truncateAddress(shown.wallet.address);

  return (
    <Dialog
      open={row !== null}
      onOpenChange={(open) => {
        if (!open && !revoke.isPending) {
          revoke.reset();
          onClose();
        }
      }}
    >
      {shown !== null && (
        <DialogContent
          tone="destructive"
          title="Stop this app using the wallet?"
          description={`${clientName} will no longer be able to use ${walletText}. Its spending rules for this wallet stop applying.`}
          dismissible={!revoke.isPending}
          hideClose={revoke.isPending}
          footer={
            <>
              <DialogClose asChild>
                <Button variant="secondary" disabled={revoke.isPending}>
                  Cancel
                </Button>
              </DialogClose>
              <Button
                variant="destructive"
                icon={<CircleMinus aria-hidden />}
                loading={revoke.isPending}
                disabled={!ready}
                onClick={() => {
                  revoke.mutate([shown.access.id], {
                    onSuccess: () => {
                      toast({ title: `${clientName} can no longer use this wallet`, description: walletText, tone: 'info' });
                      revoke.reset();
                      onClose();
                    },
                  });
                }}
              >
                Stop using it
              </Button>
            </>
          }
        >
          {revoke.isError ? (
            <Notice tone="negative" title={describeError(revoke.error).title}>
              {describeError(revoke.error).message}
            </Notice>
          ) : undefined}
        </DialogContent>
      )}
    </Dialog>
  );
}

function AddAccess({
  clientId,
  available,
  walletsLoaded,
}: {
  clientId: SdkClientId;
  available: readonly EvmWallet[];
  walletsLoaded: boolean;
}) {
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set());
  const grant = useGrantWalletAccess();
  const toast = useToast();
  const ready = useSessionReady();
  // Drop selections for wallets that are no longer available (granted meanwhile).
  const chosen = available.filter((w) => selected.has(w.id));

  const toggle = (id: number, on: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const submit = () => {
    grant.mutate(
      chosen.map((w) => ({ wallet_id: w.id, sdk_client_id: clientId })),
      {
        onSuccess: () => {
          toast({
            title: chosen.length === 1 ? 'Wallet added' : `${chosen.length} wallets added`,
            tone: 'positive',
          });
          setSelected(new Set());
        },
      },
    );
  };

  return (
    <div className="flex flex-col gap-3 border-t border-border pt-4">
      <h3 className="m-0 text-md font-semibold">Add wallets</h3>
      {!walletsLoaded ? (
        <Skeleton text className="w-1/2" />
      ) : available.length === 0 ? (
        <p className="m-0 text-sm text-text-muted">
          This app can already use every wallet.{' '}
          <Link to="/wallets" className={linkClasses}>
            Create a wallet
          </Link>{' '}
          to add more.
        </p>
      ) : (
        <>
          <ul aria-label="Wallets this app can’t use yet" className="m-0 flex list-none flex-col p-0">
            {available.map((w) => (
              <li key={w.id} className="flex items-center justify-between gap-3 border-b border-border last:border-b-0">
                <Checkbox
                  checked={selected.has(w.id)}
                  onCheckedChange={(c) => {
                    toggle(w.id, c === true);
                  }}
                  disabled={grant.isPending}
                  aria-label={`Wallet #${w.id} ${w.address}`}
                  label={<Address value={w.address} copy={false} />}
                />
                <span className="data text-sm text-text-muted">#{w.id}</span>
              </li>
            ))}
          </ul>
          <Presence show={grant.isError}>
            {grant.isError && (
              <Notice tone="negative" title={describeError(grant.error).title}>
                {describeError(grant.error).message}
              </Notice>
            )}
          </Presence>
          <div className="flex flex-wrap items-center justify-end gap-3">
            <span className="data text-sm text-text-muted" aria-live="polite">
              {chosen.length === 0 ? 'None selected' : `${formatInteger(chosen.length)} selected`}
            </span>
            <Button
              variant="primary"
              icon={<Plus aria-hidden />}
              disabled={chosen.length === 0 || !ready}
              loading={grant.isPending}
              onClick={submit}
            >
              Add selected
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

export interface ClientDetailPageProps {
  clientId: SdkClientId;
}

export function ClientDetailPage({ clientId }: ClientDetailPageProps) {
  const clients = useSdkClients({ poll: true });
  const accesses = useWalletAccess();
  const wallets = useEvmWallets();
  const grants = useEvmGrants();
  const [revoking, setRevoking] = useState<AccessRow | null>(null);
  // Skeleton → client with the kit's loader rules.
  const { loader, arrived } = useLoadingPhase(clients.isPending);

  const client = clients.data?.find((c) => c.id === clientId);

  const rows = useMemo<AccessRow[] | undefined>(() => {
    if (accesses.data === undefined) return undefined;
    const walletById = new Map((wallets.data ?? []).map((w) => [w.id, w]));
    return accesses.data
      .filter((a) => a.sdk_client_id === clientId)
      .map((access) => ({
        access,
        wallet: walletById.get(access.wallet_id),
        grantCount: grants.data?.filter((g) => g.shared.wallet_access_id === access.id).length,
      }))
      .sort((a, b) => a.access.wallet_id - b.access.wallet_id);
  }, [accesses.data, wallets.data, grants.data, clientId]);

  const available = useMemo(() => {
    const granted = new Set(rows?.map((r) => r.access.wallet_id));
    return (wallets.data ?? []).filter((w) => !granted.has(w.id));
  }, [rows, wallets.data]);

  if (clients.isError) {
    return (
      <div className="flex flex-col gap-4">
        <ScreenBar title="App" back={<BackLink />} />
        <ErrorState
          title="Couldn’t load this app"
          message={describeError(clients.error).message}
          onRetry={() => void clients.refetch()}
          retrying={clients.isFetching}
        />
      </div>
    );
  }
  if (loader || clients.isPending) {
    return (
      <div className="flex flex-col gap-4" aria-busy>
        <ScreenBar title="App" back={<BackLink />} />
        <span className="sr-only">Loading app</span>
        <Card className="sg-loader-in flex flex-col gap-4">
          <Skeleton className="h-6 w-1/3" />
          <Skeleton text className="w-2/3" />
          <Skeleton text className="w-1/2" />
        </Card>
      </div>
    );
  }
  if (client === undefined) {
    return (
      <div className="flex flex-col gap-4">
        <ScreenBar title="App" back={<BackLink />} />
        <EmptyState
          title="App not found"
          description="No app has this number. It may have been removed, or the link is wrong."
        />
      </div>
    );
  }

  const columns: Column<AccessRow>[] = [
    {
      id: 'wallet',
      header: 'Wallet',
      primary: true,
      cell: (r) =>
        r.wallet === undefined ? (
          <span className="data text-text-muted">Wallet #{r.access.wallet_id}</span>
        ) : (
          <Address value={r.wallet.address} noun="wallet address" />
        ),
    },
    {
      id: 'grants',
      header: 'Spending rules',
      cell: (r) => (
        <Link to="/grants" search={{ walletAccessId: r.access.id }} className={linkClasses}>
          {r.grantCount === undefined
            ? 'Show rules'
            : r.grantCount === 0
              ? 'No rules yet'
              : `${formatInteger(r.grantCount)} ${r.grantCount === 1 ? 'rule' : 'rules'}`}
        </Link>
      ),
    },
    { id: 'id', header: 'Wallet', numeric: true, width: '96px', cell: (r) => `#${r.access.wallet_id}` },
  ];

  return (
    <div className={cn('flex flex-col gap-6', arrived && 'sg-content-in')}>
      <ScreenBar
        title={client.info.name}
        back={<BackLink />}
        action={
          <Button variant="secondary" asChild>
            <Link to="/grants/new" search={{ clientId }}>
              <Plus aria-hidden />
              New rule
            </Link>
          </Button>
        }
      />
      <ClientHeader client={client} />

      <Panel
        title="Wallets this app can use"
        description="It can only send what a spending rule for the wallet allows."
      >
        <div className="flex flex-col gap-5">
          <DataList
            caption={`Wallets ${client.info.name} can use`}
            columns={columns}
            rows={rows}
            getRowId={(r) => String(r.access.id)}
            loading={accesses.isPending}
            error={
              accesses.isError
                ? {
                    title: 'Couldn’t load this app’s wallets',
                    message: describeError(accesses.error).message,
                    onRetry: () => void accesses.refetch(),
                    retrying: accesses.isFetching,
                  }
                : undefined
            }
            empty={
              <EmptyState
                icon={<Wallet aria-hidden />}
                title="No wallets yet"
                description="This app can’t use any wallet. Add wallets below."
              />
            }
            actions={(r) => (
              <Button
                variant="destructive"
                icon={<CircleMinus aria-hidden />}
                aria-label={`Stop using wallet #${r.access.wallet_id}`}
                onClick={() => {
                  setRevoking(r);
                }}
              >
                Remove
              </Button>
            )}
          />
          {wallets.isError ? (
            <Notice tone="negative" title="Couldn’t load wallets">
              {describeError(wallets.error).message}
            </Notice>
          ) : (
            accesses.isSuccess && (
              <AddAccess clientId={clientId} available={available} walletsLoaded={wallets.isSuccess} />
            )
          )}
        </div>
      </Panel>

      <RevokeAccessDialog
        row={revoking}
        clientName={client.info.name}
        onClose={() => {
          setRevoking(null);
        }}
      />
    </div>
  );
}
