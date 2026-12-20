import { Bell, LayoutGrid, Palette, Plus, Settings, ShieldCheck, Wallet } from 'lucide-react';
import { type ReactNode, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import { startNavTransition } from '@/app/routeTransition';
import { AppShell, type NavItem } from '@/components/shell/AppShell';
import { BootScreen } from '@/components/shell/BootScreen';
import { BackArrow, backLinkClasses, ScreenBar } from '@/components/shell/ScreenBar';
import { type ConnectionIndicator, StatusBar, type VaultIndicator } from '@/components/shell/StatusBar';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Checkbox } from '@/components/ui/Checkbox';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { Skeleton } from '@/components/ui/Skeleton';
import { connectionIndicator, vaultIndicator } from '@/features/session/status';
import { cn } from '@/lib/cn';

import { Group, Section, Spec } from '../Specimen';

// Only routes that exist can be linked (the `to` field is type-checked).
const DEMO_NAV: readonly NavItem[] = [
  { to: '/', label: 'Overview', icon: LayoutGrid, exact: true },
  { to: '/dev/design', label: 'Design system', icon: Palette, badge: 3 },
];

const SERVER = { host: '127.0.0.1', port: 50051, ca_fingerprint: 'cd'.repeat(32) };

/** Every connection state the footer can show, from the typed connection state. */
const CONNECTION_STATES: readonly (readonly [string, ConnectionIndicator])[] = [
  ['Connected', connectionIndicator({ type: 'Connected', server: SERVER, since: '2026-12-18T09:30:00Z', phase: { type: 'Ready' } })],
  ['Connecting', connectionIndicator({ type: 'Connecting', server: SERVER, attempt: 1 })],
  ['Signing in', connectionIndicator({ type: 'Authenticating', server: SERVER, with_bootstrap_token: false })],
  [
    'Reconnecting (retry scheduled)',
    connectionIndicator({
      type: 'Error',
      server: SERVER,
      error: { type: 'Unreachable', detail: 'connection refused' },
      retry: { attempt: 2, at: '2026-12-18T09:30:08Z' },
    }),
  ],
  ['Reconnecting (attempt 3)', connectionIndicator({ type: 'Connecting', server: SERVER, attempt: 3 })],
  [
    'Offline',
    connectionIndicator({ type: 'Error', server: SERVER, error: { type: 'Unreachable', detail: 'connection refused' }, retry: null }),
  ],
  ['Disconnected', connectionIndicator({ type: 'Disconnected' })],
];

const VAULT_STATES: readonly VaultIndicator[] = [
  vaultIndicator({ type: 'Unsealed' }),
  vaultIndicator({ type: 'Sealed' }),
  vaultIndicator({ type: 'Unbootstrapped' }),
  vaultIndicator({ type: 'Error' }),
];

const CONNECTED = CONNECTION_STATES[0]?.[1] ?? connectionIndicator(undefined);

function ShellContent() {
  return (
    <div className="flex flex-col gap-4">
      <ScreenBar
        title="Overview"
        action={
          <Button variant="primary" icon={<Plus aria-hidden />}>
            New wallet
          </Button>
        }
      />
      <div className="grid grid-cols-1 gap-4 @2xl/shell:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <Card key={i} className="flex flex-col gap-3">
            <Skeleton text className="w-1/2" />
            <Skeleton className="h-6 w-2/3" />
          </Card>
        ))}
      </div>
    </div>
  );
}

const demoStatusBar = (
  <StatusBar connection={CONNECTED} vault={VAULT_STATES[0]} version="0.1.0" connectionAction="Open settings" onConnection={() => undefined} />
);

/** A frame that gives StatusBar its shell container (the address and version show from 768px). */
function BarFrame({ children, phone = false }: { children: ReactNode; phone?: boolean }) {
  return (
    <div className={cn('@container/shell overflow-hidden rounded-md border border-border', phone && 'w-[375px] max-w-full')}>
      <div className="sg-glass h-[30px] rounded-none px-3">{children}</div>
    </div>
  );
}

const TABS = [
  { label: 'Wallets', icon: Wallet, lines: ['0x5290…69EE7', '0x8617…8070D', '0xde70…2fb77'] },
  { label: 'Apps', icon: LayoutGrid, lines: ['Payments bot', 'Treasury sweeper', 'Reporting'] },
  { label: 'Rules', icon: ShieldCheck, lines: ['Payments bot may send ETH', 'Payments bot may send USDC', 'Treasury sweeper may send DAI'] },
  { label: 'Requests', icon: Bell, lines: ['Trading bot wants to connect'] },
  { label: 'Settings', icon: Settings, lines: ['Your operator key', 'Server', 'Arbiter'] },
] as const;

/**
 * Tab changes in miniature: the region runs the app's tab recipe
 * (app-tab-forward / app-tab-back). The axis normally follows the window
 * width (the shell's breakpoint); here each demo pins it with the same
 * custom properties for the duration of its transition.
 */
function TabDemo({ axis }: { axis: 'vertical' | 'horizontal' }) {
  const [index, setIndex] = useState(0);
  const region = useRef<HTMLDivElement>(null);
  const go = (next: number) => {
    if (next === index) return;
    const root = document.documentElement;
    root.style.setProperty('--app-tab-x', axis === 'horizontal' ? '1' : '0');
    root.style.setProperty('--app-tab-y', axis === 'vertical' ? '1' : '0');
    const el = region.current;
    el?.classList.add('sg-route');
    const done = () => {
      el?.classList.remove('sg-route');
      root.style.removeProperty('--app-tab-x');
      root.style.removeProperty('--app-tab-y');
    };
    const transition = startNavTransition(
      () => {
        flushSync(() => {
          setIndex(next);
        });
      },
      next > index ? 'tab-forward' : 'tab-back',
    );
    if (transition === undefined) done();
    else void transition.finished.finally(done);
  };
  const tab = TABS[index] ?? TABS[0];
  const list = (
    <ul className={cn('m-0 flex list-none gap-1 p-0', axis === 'vertical' ? 'w-[148px] flex-none flex-col' : 'order-last')}>
      {TABS.map((t, i) => {
        const Icon = t.icon;
        return (
          <li key={t.label} className={axis === 'horizontal' ? 'flex-1' : undefined}>
            <button
              type="button"
              aria-pressed={i === index}
              onClick={() => {
                go(i);
              }}
              className={cn(
                'sg-pressable flex w-full items-center gap-2 rounded-md px-3 text-sm text-text-secondary hover:bg-surface-hover hover:text-text focus-visible:focus-ring',
                axis === 'vertical' ? 'h-touch' : 'min-h-touch flex-col justify-center gap-1 px-1 text-xs',
                i === index && 'bg-surface-hover font-semibold text-text',
              )}
            >
              <Icon aria-hidden className="size-4" />
              {t.label}
            </button>
          </li>
        );
      })}
    </ul>
  );
  return (
    <div className={cn('flex gap-3 rounded-lg border border-border p-3', axis === 'vertical' ? 'flex-row' : 'w-[375px] max-w-full flex-col')}>
      {list}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-[52px] flex-none items-center border-b border-border px-2 text-md font-semibold">{tab.label}</div>
        <div ref={region} className="min-h-[180px] overflow-hidden p-2">
          <div className="flex flex-col gap-2">
            {tab.lines.map((line) => (
              <div key={line} className="rounded-md border border-border bg-surface px-3 py-2 text-sm">
                {line}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function BootDemo() {
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [status, setStatus] = useState('Connecting to the server…');
  const [revealedCount, setRevealedCount] = useState(0);
  const [key, setKey] = useState(0);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-4">
        <Field label="Status line" className="min-w-[280px] flex-1">
          <Input
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
            }}
          />
        </Field>
        <Checkbox
          label="Ready"
          checked={ready}
          onCheckedChange={(c) => {
            setReady(c === true);
          }}
        />
        <Checkbox
          label="Error"
          checked={failed}
          onCheckedChange={(c) => {
            setFailed(c === true);
          }}
        />
        <Button
          variant="ghost"
          onClick={() => {
            setReady(false);
            setFailed(false);
            setRevealedCount(0);
            setKey((k) => k + 1);
          }}
        >
          Restart
        </Button>
        <span className="data self-center text-xs text-text-muted">onRevealed calls: {revealedCount}</span>
      </div>
      <div className="overflow-hidden rounded-lg border border-border">
        <BootScreen
          key={key}
          className="min-h-[480px]"
          status={status}
          ready={ready}
          error={
            failed
              ? {
                  title: 'Could not reach the server.',
                  message: 'Check that the server is running and reachable, then try again.',
                  onRetry: () => {
                    setFailed(false);
                  },
                }
              : undefined
          }
          onRevealed={() => {
            setRevealedCount((n) => n + 1);
          }}
        />
      </div>
    </div>
  );
}

export function LayoutsSection() {
  return (
    <Section
      id="s-layouts"
      title="Shell and boot"
      intro="AppShell lays out by its own width (container queries): a sidebar headed by the Arbiter lockup from 768px, a top bar plus bottom navigation below that. Each screen puts its title and single primary action in the fixed 52px title bar, so content starts at the same height on every screen. The footer status bar spans the window (a strip above the bottom bar on phones). The chrome stays still on a screen change; only the content region moves (.sg-route; off in these previews, since a view-transition name must be unique). The active nav item is neutral (the hover surface, text colour, semibold and a --text bar) and its highlight glides between items."
    >
      <Group title="AppShell · desktop">
        <div className="overflow-hidden rounded-lg border border-border">
          <AppShell nav={DEMO_NAV} statusBar={demoStatusBar} routeRegion={false} className="h-[560px]">
            <ShellContent />
          </AppShell>
        </div>
      </Group>
      <Group title="AppShell · phone (375px)">
        <div className="w-[375px] max-w-full overflow-hidden rounded-lg border border-border">
          <AppShell nav={DEMO_NAV} statusBar={demoStatusBar} routeRegion={false} className="h-[680px]">
            <ShellContent />
          </AppShell>
        </div>
      </Group>

      <Group
        title="Title bar"
        note="52px, outside the scrolling content. Title on the left; on sub-pages a back arrow before it; the screen's one primary action on the right. During a screen change the bar stays still and only its text cross-fades."
      >
        <div className="flex flex-col gap-3">
          <Spec label="Primary tab">
            <div className="w-full rounded-md border border-border px-4">
              <ScreenBar
                title="Wallets"
                action={
                  <Button variant="primary" icon={<Plus aria-hidden />}>
                    New wallet
                  </Button>
                }
              />
            </div>
          </Spec>
          <Spec label="Sub-page">
            <div className="w-full rounded-md border border-border px-4">
              <ScreenBar
                title="Payments bot"
                back={
                  <a href="#s-layouts" aria-label="Back to apps" className={backLinkClasses}>
                    <BackArrow />
                  </a>
                }
                action={<Button icon={<Plus aria-hidden />}>New rule</Button>}
              />
            </div>
          </Spec>
        </div>
      </Group>

      <Group
        title="Footer status bar"
        note="Left: the connection (a dot, its label and the server address; the dot pulses slowly while connected, faster while connecting or reconnecting, and is still when offline or under reduced motion), then the vault with a lock icon. Right: the version. The connected dot is --up, the brand's positive signal; reconnecting is --warning, offline --down. Colour is always paired with the words. Clicking the connection opens Settings, the connection screen, or retries."
      >
        <div className="flex flex-col gap-3">
          {CONNECTION_STATES.map(([name, connection]) => (
            <Spec key={name} label={name}>
              <div className="w-full">
                <BarFrame>
                  <StatusBar connection={connection} vault={VAULT_STATES[0]} version="0.1.0" />
                </BarFrame>
              </div>
            </Spec>
          ))}
          {VAULT_STATES.map((vault) => (
            <Spec key={vault.label} label={vault.label}>
              <div className="w-full">
                <BarFrame>
                  <StatusBar connection={CONNECTED} vault={vault} version="0.1.0" />
                </BarFrame>
              </div>
            </Spec>
          ))}
          <Spec label="Phone strip (375px): no address or version">
            <BarFrame phone>
              <StatusBar connection={CONNECTED} vault={VAULT_STATES[1]} version="0.1.0" />
            </BarFrame>
          </Spec>
        </div>
      </Group>

      <Group
        title="Tab changes"
        note="Switching primary tabs moves in the direction of travel: beside the desktop sidebar the new screen rises from below when you go down the nav and drops from above when you go up; above the phone's bottom bar it slides sideways. Enter 360ms fluid from 32px through a 4px blur, exit 200ms to 16px (the kit's screen-change tokens); a 120ms cross-fade under reduced motion. View-transition types app-tab-forward / app-tab-back, or data-sg-nav where the engine has no types."
      >
        <div className="flex flex-wrap items-start gap-5">
          <TabDemo axis="vertical" />
          <TabDemo axis="horizontal" />
        </div>
      </Group>

      <Group title="BootScreen" note="Toggle Ready to play the 1600ms hand-off; onRevealed fires once when it completes (immediately under reduced motion). Error replaces the mark with a message and a retry action.">
        <BootDemo />
      </Group>
    </Section>
  );
}
