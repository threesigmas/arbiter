import { Wallet } from 'lucide-react';
import { useState } from 'react';

import { Address } from '@/components/data/Address';
import { Amount } from '@/components/data/Amount';
import { ChainId } from '@/components/data/ChainId';
import { Fingerprint, Hash } from '@/components/data/Hash';
import { Timestamp } from '@/components/data/Timestamp';
import { StatusPill } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { type Column, DataList } from '@/components/ui/DataList';
import { EmptyState } from '@/components/ui/EmptyState';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/Tabs';

import { Grid, Group, Section, Spec } from '../Specimen';

const NOW = new Date(Date.UTC(2026, 11, 18, 14, 3, 22));

interface WalletRow {
  id: string;
  name: string;
  address: string;
  chainId: number;
  balance: bigint;
  status: 'ok' | 'warning' | 'inactive';
  updated: Date;
}

const WALLETS: readonly WalletRow[] = [
  { id: '1', name: 'Treasury', address: '0x52908400098527886E0F7030069857D2E4169EE7', chainId: 1, balance: 1_234_567_891_234_567_891_234n, status: 'ok', updated: new Date(NOW.getTime() - 4 * 60_000) },
  { id: '2', name: 'Payroll', address: '0x8617E340B3D01FA5F11F306F4090FD50E238070D', chainId: 8453, balance: 25_000_000_000_000_000n, status: 'warning', updated: new Date(NOW.getTime() - 3 * 3_600_000) },
  { id: '3', name: 'Test faucet', address: '0xde709f2102306220921060314715629080e2fb77', chainId: 11155111, balance: 1n, status: 'inactive', updated: new Date(NOW.getTime() - 5 * 86_400_000) },
];

const STATUS_LABEL = { ok: 'Active', warning: 'Limit near', inactive: 'Paused' } as const;

const COLUMNS: readonly Column<WalletRow>[] = [
  { id: 'name', header: 'Wallet', primary: true, cell: (w) => w.name },
  { id: 'address', header: 'Address', cell: (w) => <Address value={w.address} /> },
  { id: 'chain', header: 'Chain', cell: (w) => <ChainId id={w.chainId} /> },
  { id: 'status', header: 'Status', cell: (w) => <StatusPill status={w.status} label={STATUS_LABEL[w.status]} /> },
  { id: 'balance', header: 'Balance', numeric: true, cell: (w) => <Amount value={w.balance} decimals={18} symbol="ETH" /> },
  { id: 'updated', header: 'Updated', hideOnCard: true, cell: (w) => <Timestamp value={w.updated} format="relative" now={NOW} /> },
];

function WalletList({ state }: { state: 'loaded' | 'loading' | 'empty' | 'error' }) {
  const [retrying, setRetrying] = useState(false);
  return (
    <DataList
      caption="Wallets"
      columns={COLUMNS}
      rows={state === 'loaded' ? WALLETS : state === 'empty' ? [] : undefined}
      getRowId={(w) => w.id}
      loading={state === 'loading'}
      error={
        state === 'error'
          ? {
              title: 'Could not load wallets.',
              message: 'The daemon closed the connection.',
              retrying,
              onRetry: () => {
                setRetrying(true);
                window.setTimeout(() => {
                  setRetrying(false);
                }, 1500);
              },
            }
          : undefined
      }
      empty={<EmptyState icon={<Wallet aria-hidden />} title="No wallets yet." description="Create a wallet to start granting clients access." />}
      actions={() => (
        <Button variant="ghost" className="h-[32px] px-3 text-sm">
          Details
        </Button>
      )}
    />
  );
}

export function DataSection() {
  return (
    <Section
      id="s-data"
      title="Data"
      intro="Data is the hero: Geologica with tabular digits for every value. Amounts are bigint base units end to end, cut (never rounded up) for display with the exact value one hover away."
    >
      <Grid min={280}>
        <Spec label="Address · truncated, tooltip, copy">
          <Address value="0x52908400098527886E0F7030069857D2E4169EE7" />
        </Spec>
        <Spec label="Address · 6 chars, no copy">
          <Address value="0x52908400098527886E0F7030069857D2E4169EE7" chars={6} copy={false} />
        </Spec>
        <Spec label="Address · full" className="col-span-full md:col-span-2">
          <Address value="0x52908400098527886E0F7030069857D2E4169EE7" full />
        </Spec>
        <Spec label="Hash">
          <Hash value="0x88df016429689c079f3b2f6ad39fa052532c56795b733da78a91ebe6a713944b" />
        </Spec>
        <Spec label="Key fingerprint">
          <Fingerprint value="9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08" />
        </Spec>
        <Spec label="Key fingerprint · full" className="col-span-full md:col-span-2">
          <Fingerprint value="9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08" full />
        </Spec>
        <Spec label="Amount · cut to 6 dp, exact in tooltip">
          <Amount value={1_234_567_891_234_567_891_234n} decimals={18} symbol="ETH" />
        </Spec>
        <Spec label="Amount · exact">
          <Amount value="2500000" decimals={6} symbol="USDC" minFractionDigits={2} />
        </Spec>
        <Spec label="Amount · dust">
          <Amount value={1n} decimals={18} symbol="ETH" />
        </Spec>
        <Spec label="Amount · signed change">
          <span className="inline-flex items-center gap-1 text-up">
            <span aria-hidden>▲</span>
            <Amount value={500_000_000_000_000_000n} decimals={18} symbol="ETH" signed />
          </span>
          <span className="inline-flex items-center gap-1 text-down">
            <span aria-hidden>▼</span>
            <Amount value={-250_000_000_000_000_000n} decimals={18} symbol="ETH" />
          </span>
        </Spec>
        <Spec label="Timestamp · datetime / date / time (UTC)">
          <Timestamp value={NOW} timeZone="UTC" />
          <Timestamp value={NOW} format="date" timeZone="UTC" />
          <Timestamp value={NOW} format="time" timeZone="UTC" />
        </Spec>
        <Spec label="Timestamp · relative, epoch seconds">
          <Timestamp value={BigInt(Math.floor(NOW.getTime() / 1000) - 300)} unit="s" format="relative" now={NOW} />
        </Spec>
        <Spec label="ChainId">
          <ChainId id={1} />
          <ChainId id={11155111n} />
          <ChainId id="424242" />
        </Spec>
      </Grid>

      <Group title="DataList" note="A table when its container is at least 640px wide, stacked cards below that. The phone frame shows the card layout regardless of window size.">
        <Tabs defaultValue="loaded">
          <TabsList aria-label="DataList state">
            <TabsTrigger value="loaded">Loaded</TabsTrigger>
            <TabsTrigger value="loading">Loading</TabsTrigger>
            <TabsTrigger value="empty">Empty</TabsTrigger>
            <TabsTrigger value="error">Error</TabsTrigger>
          </TabsList>
          {(['loaded', 'loading', 'empty', 'error'] as const).map((state) => (
            <TabsContent key={state} value={state}>
              <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
                <WalletList state={state} />
                <div className="w-full max-w-[360px] rounded-lg border border-border bg-bg p-3">
                  <span className="data mb-2 block text-xs text-text-muted">360px container</span>
                  <WalletList state={state} />
                </div>
              </div>
            </TabsContent>
          ))}
        </Tabs>
      </Group>
    </Section>
  );
}
