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
              ['primary', 'Unlock vault'],
              ['secondary', 'Export'],
              ['destructive', 'Delete rule'],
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
            Approve app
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
                Delete rule
              </Button>
            </DialogTrigger>
            <DialogContent
              tone="destructive"
              size="sm"
              title="Delete this spending rule?"
              description="The app can no longer send from this wallet. This cannot be undone."
              dismissible={!confirmBusy}
              hideClose={confirmBusy}
              footer={
                <>
                  <DialogClose asChild>
                    <Button variant="ghost" disabled={confirmBusy}>
                      Keep rule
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
                    Delete rule
                  </Button>
                </>
              }
            />
          </Dialog>
        </Spec>
        <Spec label="Tooltip">
          <Tooltip content="Sends ETH up to the rule’s limit">
            <Button variant="ghost">Hover or focus me</Button>
          </Tooltip>
        </Spec>
        <Spec label="Toasts">
          <Button
            variant="secondary"
            onClick={() => {
              toast({ title: 'Rule deleted', description: 'Payments bot can no longer send from 0x5290…9EE7.', tone: 'positive' });
            }}
          >
            Positive
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              toast({ title: 'Vault locked', description: 'Unlock it to sign again.', tone: 'warning' });
            }}
          >
            Warning
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              toast({ title: 'New app waiting', tone: 'info', action: { label: 'Review', altText: 'Review the new app', onClick: () => undefined } });
            }}
          >
            Info + action
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              toast({ title: 'Signing failed', description: 'The server refused the request.', tone: 'negative' });
            }}
          >
            Negative (sticky)
          </Button>
        </Spec>
      </Grid>

      <Group title="Tabs" note="Active tab: text colour, semibold, neutral underline. No green: it is earned by the primary action.">
        <Tabs defaultValue="wallets">
          <TabsList aria-label="App detail">
            <TabsTrigger value="wallets">
              <Wallet aria-hidden /> Wallets
            </TabsTrigger>
            <TabsTrigger value="grants">
              <KeyRound aria-hidden /> Rules
            </TabsTrigger>
            <TabsTrigger value="audit">Audit log</TabsTrigger>
            <TabsTrigger value="disabled" disabled>
              Disabled
            </TabsTrigger>
          </TabsList>
          <TabsContent value="wallets">
            <p className="m-0 text-sm text-text-secondary">This app can use two wallets.</p>
          </TabsContent>
          <TabsContent value="grants">
            <p className="m-0 text-sm text-text-secondary">One active rule.</p>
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
          <Panel title="Vault" description="Whether Arbiter can sign" actions={<StatusPill status="ok" label="Unlocked" />}>
            <p className="m-0 text-sm text-text-secondary">Panel body.</p>
          </Panel>
        </Grid>
      </Group>
    </Section>
  );
}
