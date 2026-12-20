import { Link, useNavigate } from '@tanstack/react-router';
import { Plus, ShieldCheck } from 'lucide-react';
import { useMemo, useState } from 'react';

import type { EvmGrant_Serialize, WalletAccessId } from '@/bindings';
import { Address } from '@/components/data';
import { Button, Card, EmptyState, ErrorState, Field, Select, type SelectOption, Skeleton, useStateChanged } from '@/components/ui';
import { useSdkClients, useWalletAccess } from '@/features/clients/queries';
import { describeError } from '@/features/session/errors';
import { useEvmWallets } from '@/features/wallets/queries';
import { linkClasses, PageHeader } from '@/features/wallets/ui';
import { cn } from '@/lib/cn';
import { truncateAddress } from '@/lib/format';
import { useListMotion } from '@/lib/listMotion';
import { useLoadingPhase } from '@/lib/motion';

import { GrantCard } from './GrantCard';
import { type ResolvedAccess, resolveAccesses } from './model';
import { useEvmGrants, useKnownTokens } from './queries';

const ALL = 'all';

export interface GrantsPageProps {
  /** Show only grants of this wallet access (typed `?walletAccessId=` search param). */
  walletAccessId?: WalletAccessId | undefined;
  /** Reference time for expiry flags (tests). Default: mount time. */
  now?: Date;
}

function accessLabel(resolved: ResolvedAccess | undefined, accessId: number): string {
  const client = resolved?.client?.info.name ?? `Client #${resolved?.access.sdk_client_id ?? '?'}`;
  const wallet = resolved?.wallet === undefined ? `wallet #${resolved?.access.wallet_id ?? '?'}` : truncateAddress(resolved.wallet.address);
  return resolved === undefined ? `Wallet access #${accessId}` : `${client} · ${wallet}`;
}

function GroupHeading({ accessId, resolved }: { accessId: number; resolved: ResolvedAccess | undefined }) {
  if (resolved === undefined) {
    return (
      <h2 className="m-0 text-md font-semibold">
        Wallet access <span className="data">#{accessId}</span>{' '}
        <span className="text-sm font-normal text-text-muted">(no longer listed)</span>
      </h2>
    );
  }
  const { access, client, wallet } = resolved;
  return (
    <h2 className="m-0 flex flex-wrap items-center gap-x-3 gap-y-1 text-md font-semibold">
      <Link to="/clients/$clientId" params={{ clientId: access.sdk_client_id }} className={linkClasses}>
        {client?.info.name ?? `Client #${access.sdk_client_id}`}
      </Link>
      <span className="inline-flex items-center gap-2 text-sm font-normal text-text-secondary">
        {wallet === undefined ? (
          <span className="data">Wallet #{access.wallet_id}</span>
        ) : (
          <Address value={wallet.address} noun="wallet address" />
        )}
      </span>
    </h2>
  );
}

export function GrantsPage({ walletAccessId, now: nowProp }: GrantsPageProps) {
  const [mountedAt] = useState(() => new Date());
  const now = nowProp ?? mountedAt;
  const navigate = useNavigate();
  const grants = useEvmGrants();
  const tokens = useKnownTokens();
  const accesses = useWalletAccess();
  const wallets = useEvmWallets();
  const clients = useSdkClients();

  const resolved = useMemo(
    () => resolveAccesses(accesses.data, wallets.data, clients.data),
    [accesses.data, wallets.data, clients.data],
  );

  const groups = useMemo(() => {
    const visible = (grants.data ?? []).filter(
      (g) => walletAccessId === undefined || g.shared.wallet_access_id === walletAccessId,
    );
    const byAccess = new Map<number, EvmGrant_Serialize[]>();
    for (const g of visible) {
      const list = byAccess.get(g.shared.wallet_access_id) ?? [];
      list.push(g);
      byAccess.set(g.shared.wallet_access_id, list);
    }
    return [...byAccess.entries()]
      .map(([accessId, list]) => ({ accessId, label: accessLabel(resolved.get(accessId), accessId), grants: list.sort((a, b) => a.id - b.id) }))
      .sort((a, b) => a.label.localeCompare(b.label) || a.accessId - b.accessId);
  }, [grants.data, walletAccessId, resolved]);

  const filterOptions: SelectOption[] = [
    { value: ALL, label: 'All wallet accesses' },
    ...[...resolved.entries()]
      .map(([id, r]) => ({ value: String(id), label: accessLabel(r, id) }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  ];
  if (walletAccessId !== undefined && !resolved.has(walletAccessId)) {
    filterOptions.push({ value: String(walletAccessId), label: `Wallet access #${walletAccessId}` });
  }

  const setFilter = (value: string) => {
    void navigate({ to: '/grants', search: value === ALL ? {} : { walletAccessId: Number(value) } });
  };

  const showAll = () => {
    setFilter(ALL);
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Grants"
        description="What each SDK client may sign with each wallet. Requests outside every grant are rejected."
        action={
          <Button variant="primary" asChild>
            <Link
              to="/grants/new"
              search={walletAccessId === undefined ? {} : { walletAccessId }}
            >
              <Plus aria-hidden />
              New grant
            </Link>
          </Button>
        }
      />
      <Field label="Wallet access" className="max-w-[420px]">
        <Select
          options={filterOptions}
          value={walletAccessId === undefined ? ALL : String(walletAccessId)}
          onValueChange={setFilter}
        />
      </Field>
      {/* Keyed on the filter: a new filter is a screen change (lateral), so its list
          arrives with the screen instead of animating row by row. */}
      <GrantsBody
        key={walletAccessId ?? ALL}
        grants={grants}
        groups={groups}
        resolved={resolved}
        tokens={tokens.data}
        now={now}
        filtered={walletAccessId !== undefined}
        onShowAll={showAll}
      />
    </div>
  );
}

interface Group {
  accessId: number;
  label: string;
  grants: EvmGrant_Serialize[];
}

interface GrantsBodyProps {
  grants: ReturnType<typeof useEvmGrants>;
  groups: readonly Group[];
  resolved: ReadonlyMap<number, ResolvedAccess>;
  tokens: Parameters<typeof GrantCard>[0]['tokens'];
  now: Date;
  filtered: boolean;
  onShowAll: () => void;
}

/**
 * Loading → grants with the kit's motion: skeletons follow the loader
 * rules, groups that replace them rise in one after another, groups added
 * later rise in alone; switching to empty or error is a state change.
 */
function GrantsBody({ grants, groups, resolved, tokens, now, filtered, onShowAll }: GrantsBodyProps) {
  const { loader, arrived } = useLoadingPhase(grants.isPending);
  const entries = useListMotion(loader || grants.isError || grants.isPending ? undefined : groups, (g) => String(g.accessId));
  const mode = grants.isError ? 'error' : loader || grants.isPending ? 'loading' : groups.length === 0 ? 'empty' : 'list';
  const changed = useStateChanged(mode);
  const enter = changed ? (arrived ? 'sg-content-in' : 'sg-state-in') : undefined;

  if (grants.isError) {
    return (
      <Card padding="none" className={enter}>
        <ErrorState
          size="compact"
          title="Couldn’t load grants"
          message={describeError(grants.error).message}
          onRetry={() => void grants.refetch()}
          retrying={grants.isFetching}
        />
      </Card>
    );
  }
  if (mode === 'loading') {
    return (
      <div aria-busy className="sg-loader-in flex flex-col gap-3">
        <span className="sr-only">Loading grants</span>
        {[0, 1].map((i) => (
          <div key={i} className="flex flex-col gap-3 rounded-md border border-border bg-surface p-4">
            <Skeleton text className="w-1/3" />
            <Skeleton text className="w-2/3" />
            <Skeleton text className="w-1/2" />
          </div>
        ))}
      </div>
    );
  }
  if (mode === 'empty') {
    return (
      <Card padding="none" className={enter}>
        {filtered ? (
          <EmptyState
            icon={<ShieldCheck aria-hidden />}
            title="No grants for this wallet access"
            description="Signing requests from this client for this wallet are rejected."
            action={
              <Button variant="secondary" onClick={onShowAll}>
                Show all grants
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={<ShieldCheck aria-hidden />}
            title="No grants yet"
            description="Without a grant, signing requests are rejected."
          />
        )}
      </Card>
    );
  }
  return (
    <div className={cn('flex flex-col gap-6', enter)}>
      {entries.map(({ item: group, id, className: motion, style }) => (
        <section key={id} aria-label={group.label} style={style} className={cn('flex flex-col gap-3', motion)}>
          <GroupHeading accessId={group.accessId} resolved={resolved.get(group.accessId)} />
          {group.grants.map((g) => (
            <GrantCard key={g.id} grant={g} tokens={tokens} now={now} />
          ))}
        </section>
      ))}
    </div>
  );
}
