import { Copy, KeyRound, Plus, RefreshCw, Settings, ShieldCheck, Trash2, Wallet } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@/components/ui/Button';
import { Card, Panel } from '@/components/ui/Card';
import { Dialog, DialogClose, DialogContent, DialogTrigger } from '@/components/ui/Dialog';
import { IconButton } from '@/components/ui/IconButton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/Tabs';
import { useToast } from '@/components/ui/Toast';
import { Tooltip } from '@/components/ui/Tooltip';
import { Address } from '@/components/data/Address';
import { StatusPill } from '@/components/ui/Badge';

import { Grid, Group, Section, Spec } from '../Specimen';

export function ActionsSection() {
  const [busy, setBusy] = useState(false);
  return (
    <Section
      id="s-actions"
      title="Actions"
      intro="One primary (green) button per view, for the action that matters. Destructive actions use --down with a plain label. Hover and focus the specimens; the forced rows show those states statically."
    >
      <Group title="Button variants">
        <div className="grid grid-cols-1 gap-4 overflow-x-auto md:grid-cols-[140px_repeat(4,minmax(0,1fr))]">
          <span className="hidden md:block" />
          {(['Default', 'Focus (forced)', 'Disabled', 'Loading'] as const).map((h) => (
            <span key={h} className="data hidden text-xs text-text-muted md:block">
              {h}
            </span>
          ))}
          {(
            [
              ['primary', 'Unseal vault'],
              ['secondary', 'Export'],
              ['destructive', 'Revoke grant'],
              ['ghost', 'Cancel'],
            ] as const
          ).map(([variant, label]) => (
            <div key={variant} className="contents">
              <span className="data self-center text-xs text-text-muted">{variant}</span>
              <div>
                <Button variant={variant}>{label}</Button>
              </div>
              <div>
                <Button variant={variant} className="shadow-focus">
                  {label}
                </Button>
              </div>
              <div>
                <Button variant={variant} disabled>
                  {label}
                </Button>
              </div>
              <div>
                <Button variant={variant} loading>
                  {label}
                </Button>
              </div>
            </div>
          ))}
        </div>
      </Group>

      <Grid min={280}>
        <Spec label="Sizes · md 40px, lg 48px">
          <Button variant="secondary">Medium</Button>
          <Button variant="secondary" size="lg">
            Large
          </Button>
        </Spec>
        <Spec label="With icon">
          <Button variant="secondary" icon={<Plus aria-hidden />}>
            Add wallet
          </Button>
          <Button variant="destructive" icon={<Trash2 aria-hidden />}>
            Delete
          </Button>
        </Spec>
        <Spec label="Loading toggles (click)">
          <Button
            variant="primary"
            icon={<ShieldCheck aria-hidden />}
            loading={busy}
            onClick={() => {
              setBusy(true);
              window.setTimeout(() => {
                setBusy(false);
              }, 1500);
            }}
          >
            Approve client
          </Button>
        </Spec>
        <Spec label="IconButton · 44px target, tooltip = label">
          <IconButton label="Settings" icon={<Settings aria-hidden />} />
          <IconButton label="Refresh" icon={<RefreshCw aria-hidden />} variant="secondary" />
          <IconButton label="Delete wallet" icon={<Trash2 aria-hidden />} variant="destructive" />
          <IconButton label="Refreshing" icon={<RefreshCw aria-hidden />} loading />
          <IconButton label="Copy" icon={<Copy aria-hidden />} disabled />
          <IconButton label="Copy (small)" icon={<Copy aria-hidden />} size="sm" />
        </Spec>
      </Grid>
    </Section>
  );
}

export function OverlaysSection() {
  const toast = useToast();
  const [confirmBusy, setConfirmBusy] = useState(false);
  return (
    <Section id="s-overlays" title="Overlays and navigation" intro="Dialogs are overlay glass over the scrim; at phone width they become bottom sheets that slide up from the edge. Popovers, menus, tooltips and toasts are raised glass. Tooltips supplement, never carry, information. Their motion is reviewed in Motion below.">
      <Grid min={280}>
        <Spec label="Dialog">
          <Dialog>
            <DialogTrigger asChild>
              <Button variant="secondary">Rename wallet</Button>
            </DialogTrigger>
            <DialogContent
              title="Rename wallet"
              description="The name is only shown to operators."
              footer={
                <>
                  <DialogClose asChild>
                    <Button variant="ghost">Cancel</Button>
                  </DialogClose>
                  <DialogClose asChild>
                    <Button variant="primary">Save</Button>
                  </DialogClose>
                </>
              }
            >
              <p className="m-0 text-sm text-text-secondary">
                Wallet <Address value="0x52908400098527886E0F7030069857D2E4169EE7" />
              </p>
            </DialogContent>
          </Dialog>
        </Spec>
        <Spec label="Destructive confirm (busy blocks dismiss)">
          <Dialog>
            <DialogTrigger asChild>
              <Button variant="destructive" icon={<Trash2 aria-hidden />}>
                Revoke grant
              </Button>
            </DialogTrigger>
            <DialogContent
              tone="destructive"
              size="sm"
              title="Revoke this grant?"
              description="The client can no longer sign with this wallet. This cannot be undone."
              dismissible={!confirmBusy}
              hideClose={confirmBusy}
              footer={
                <>
                  <DialogClose asChild>
                    <Button variant="ghost" disabled={confirmBusy}>
                      Keep grant
                    </Button>
                  </DialogClose>
                  <Button
                    variant="destructive"
                    loading={confirmBusy}
                    onClick={() => {
                      setConfirmBusy(true);
                      window.setTimeout(() => {
                        setConfirmBusy(false);
                      }, 1500);
                    }}
                  >
                    Revoke grant
                  </Button>
                </>
              }
            />
          </Dialog>
        </Spec>
        <Spec label="Tooltip">
          <Tooltip content="Signs EIP-1559 transfers up to the grant limit">
            <Button variant="ghost">Hover or focus me</Button>
          </Tooltip>
        </Spec>
        <Spec label="Toasts">
          <Button
            variant="secondary"
            onClick={() => {
              toast({ title: 'Grant revoked', description: 'Client 7 can no longer use wallet 0x5290…9EE7.', tone: 'positive' });
            }}
          >
            Positive
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              toast({ title: 'Vault sealed', description: 'Unseal it to sign again.', tone: 'warning' });
            }}
          >
            Warning
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              toast({ title: 'New client waiting', tone: 'info', action: { label: 'Review', altText: 'Review the new client', onClick: () => undefined } });
            }}
          >
            Info + action
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              toast({ title: 'Signing failed', description: 'The daemon rejected the request.', tone: 'negative' });
            }}
          >
            Negative (sticky)
          </Button>
        </Spec>
      </Grid>

      <Group title="Tabs" note="Active tab: text colour, semibold, neutral underline. No green: it is earned by the primary action.">
        <Tabs defaultValue="wallets">
          <TabsList aria-label="Client detail">
            <TabsTrigger value="wallets">
              <Wallet aria-hidden /> Wallets
            </TabsTrigger>
            <TabsTrigger value="grants">
              <KeyRound aria-hidden /> Grants
            </TabsTrigger>
            <TabsTrigger value="audit">Audit log</TabsTrigger>
            <TabsTrigger value="disabled" disabled>
              Disabled
            </TabsTrigger>
          </TabsList>
          <TabsContent value="wallets">
            <p className="m-0 text-sm text-text-secondary">Two wallets are assigned to this client.</p>
          </TabsContent>
          <TabsContent value="grants">
            <p className="m-0 text-sm text-text-secondary">One active grant.</p>
          </TabsContent>
          <TabsContent value="audit">
            <p className="m-0 text-sm text-text-secondary">No signing requests yet.</p>
          </TabsContent>
        </Tabs>
      </Group>

      <Group title="Surfaces" note="Card and Panel are glass panes over the backdrop; inside another pane or a dialog they turn into plain --surface cards (no glass inside glass). See Glass below.">
        <Grid min={280}>
          <Card>
            <span className="data text-xs text-text-muted">Card · pane glass</span>
            <p className="m-0 mt-2 text-sm text-text-secondary">Default grouping surface.</p>
          </Card>
          <Card raised>
            <span className="data text-xs text-text-muted">Card raised · raised glass</span>
            <p className="m-0 mt-2 text-sm text-text-secondary">For highlighted or floating content.</p>
          </Card>
          <Panel title="Vault" description="Root key state" actions={<StatusPill status="ok" label="Unsealed" />}>
            <p className="m-0 text-sm text-text-secondary">Panel body.</p>
          </Panel>
        </Grid>
      </Group>
    </Section>
  );
}
