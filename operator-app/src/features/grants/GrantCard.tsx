import { CalendarClock, Clock, TriangleAlert, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';

import type { EvmGrant_Serialize, KnownToken, VolumeRateLimit } from '@/bindings';
import { Address, Amount, ChainId, Timestamp } from '@/components/data';
import { Badge, Button, StatusPill } from '@/components/ui';
import { formatInteger, formatPerWindow } from '@/lib/format';

import { ETH_DECIMALS, GWEI_DECIMALS } from './grantForm';
import { findToken, grantSentence, type GrantTiming, grantTiming } from './model';


function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="data text-xs text-text-muted">{label}</dt>
      <dd className="m-0 min-w-0 text-sm text-text">{children}</dd>
    </div>
  );
}

const muted = (text: string) => <span className="text-text-muted">{text}</span>;

function WarningLabel({ children }: { children: ReactNode }) {
  return <Badge tone="warning" icon={<TriangleAlert aria-hidden />}>{children}</Badge>;
}

/** `≤ 1.5 ETH per day`, exact to the last digit. */
function Limit({ limit, decimals, symbol }: { limit: VolumeRateLimit; decimals: number; symbol: string }) {
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-1">
      <span className="data text-text-muted">≤</span>
      <Amount value={limit.max_volume} decimals={decimals} maxFractionDigits={decimals} symbol={symbol} />
      <span className="text-text-secondary">{formatPerWindow(limit.window_secs)}</span>
    </span>
  );
}

function TimingPill({ timing }: { timing: GrantTiming }) {
  switch (timing.state) {
    case 'active':
      return null;
    case 'scheduled':
      return <StatusPill status="info" label="Not yet valid" />;
    case 'expiring':
      return <StatusPill status="warning" label="Expires soon" />;
    case 'expired':
      return <StatusPill status="warning" label="Expired" />;
  }
}

function GasCap({ wei }: { wei: string | null }) {
  if (wei === null) return muted('No cap');
  return (
    <span className="inline-flex items-baseline gap-x-1">
      <span className="data text-text-muted">≤</span>
      <Amount value={wei} decimals={GWEI_DECIMALS} maxFractionDigits={GWEI_DECIMALS} symbol="gwei" />
    </span>
  );
}

function Specific({ grant, tokens }: { grant: EvmGrant_Serialize; tokens: readonly KnownToken[] | undefined }) {
  const { specific } = grant;
  switch (specific.type) {
    case 'EtherTransfer':
      return (
        <>
          <Detail label={specific.targets.length === 1 ? 'Recipient' : `Recipients (${specific.targets.length})`}>
            <ul className="m-0 flex list-none flex-col gap-1 p-0">
              {specific.targets.map((t) => (
                <li key={t}>
                  <Address value={t} noun="recipient address" />
                </li>
              ))}
            </ul>
          </Detail>
          <Detail label="Amount limit">
            <Limit limit={specific.limit} decimals={ETH_DECIMALS} symbol="ETH" />
          </Detail>
        </>
      );
    case 'TokenTransfer': {
      const token = findToken(tokens, grant.shared.chain_id, specific.token_contract);
      return (
        <>
          <Detail label="Token">
            <span className="flex flex-col items-start gap-1">
              {token === undefined ? (
                <WarningLabel>Unknown token</WarningLabel>
              ) : (
                <span>
                  <span className="data font-medium">{token.symbol}</span>{' '}
                  <span className="text-text-secondary">{token.name}</span>
                </span>
              )}
              <Address value={specific.token_contract} noun="token contract" />
            </span>
          </Detail>
          <Detail label="Recipient">
            {specific.target === null ? (
              <WarningLabel>Any recipient</WarningLabel>
            ) : (
              <Address value={specific.target} noun="recipient address" />
            )}
          </Detail>
          <Detail label={token === undefined ? 'Amount limits (base units)' : 'Amount limits'}>
            {specific.volume_limits.length === 0 ? (
              <WarningLabel>No amount limit</WarningLabel>
            ) : (
              <ul className="m-0 flex list-none flex-col gap-1 p-0">
                {specific.volume_limits.map((l, i) => (
                  <li key={i}>
                    <Limit
                      limit={l}
                      decimals={token?.decimals ?? 0}
                      symbol={token?.symbol ?? 'base units'}
                    />
                  </li>
                ))}
              </ul>
            )}
          </Detail>
        </>
      );
    }
  }
}

export interface GrantCardProps {
  grant: EvmGrant_Serialize;
  /** The app the rule belongs to, for the title sentence (undefined when no longer listed). */
  appName?: string | undefined;
  tokens: readonly KnownToken[] | undefined;
  now: Date;
}

/**
 * One spending rule: a sentence ("Payments bot may send ETH, up to 1 ETH per
 * day"), then chain, validity and every limit; delete shown but disabled
 * (the server does not implement it).
 */
export function GrantCard({ grant, appName, tokens, now }: GrantCardProps) {
  const { shared } = grant;
  const timing = grantTiming(shared, now);
  const sentence = grantSentence(grant, appName, tokens);
  const deleteHintId = `grant-${grant.id}-delete-hint`;
  const titleId = `grant-${grant.id}-title`;
  return (
    <article aria-labelledby={titleId} className="flex flex-col gap-4 rounded-md border border-border bg-surface p-4 @container/grant">
      <header className="flex flex-col gap-2">
        <h3 id={titleId} className="m-0 text-md font-semibold leading-snug">
          {sentence.subject} <span className="font-normal text-text-secondary">— {sentence.limit}</span>
        </h3>
        <div className="flex flex-wrap items-center gap-2">
          <ChainId id={shared.chain_id} className="text-sm" />
          <span className="data text-sm text-text-muted">Rule #{grant.id}</span>
          <TimingPill timing={timing} />
        </div>
      </header>

      <dl className="m-0 grid grid-cols-1 gap-4 @lg/grant:grid-cols-2 @3xl/grant:grid-cols-4">
        <Specific grant={grant} tokens={tokens} />
        <Detail label="Valid">
          {shared.valid_from === null && shared.valid_until === null ? (
            muted('No time limit')
          ) : (
            <span className="flex flex-col gap-1">
              <span className="inline-flex items-center gap-1">
                <Clock aria-hidden className="size-[14px] text-text-muted" />
                <span className="sr-only">From </span>
                {shared.valid_from === null ? muted('Now') : <Timestamp value={shared.valid_from} />}
              </span>
              <span className="inline-flex items-center gap-1">
                <CalendarClock aria-hidden className="size-[14px] text-text-muted" />
                <span className="sr-only">Until </span>
                {shared.valid_until === null ? muted('No end') : <Timestamp value={shared.valid_until} />}
              </span>
            </span>
          )}
        </Detail>
        <Detail label="Transactions">
          {shared.rate_limit === null ? (
            muted('No limit')
          ) : (
            <span className="inline-flex flex-wrap items-baseline gap-x-1">
              <span className="data">≤ {formatInteger(shared.rate_limit.count)} tx</span>
              <span className="text-text-secondary">{formatPerWindow(shared.rate_limit.window_secs)}</span>
            </span>
          )}
        </Detail>
        <Detail label="Max fee per gas">
          <GasCap wei={shared.max_gas_fee_per_gas} />
        </Detail>
        <Detail label="Max priority fee per gas">
          <GasCap wei={shared.max_priority_fee_per_gas} />
        </Detail>
      </dl>

      <footer className="flex flex-wrap items-center justify-end gap-3 border-t border-border pt-3">
        <span id={deleteHintId} className="inline-flex items-center gap-1 text-xs text-text-muted">
          <TriangleAlert aria-hidden className="size-[14px] text-warning" />
          Not supported by this server yet
        </span>
        <Button variant="destructive" disabled icon={<Trash2 aria-hidden />} aria-describedby={deleteHintId}>
          Delete rule
        </Button>
      </footer>
    </article>
  );
}
