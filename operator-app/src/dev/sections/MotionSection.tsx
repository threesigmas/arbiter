import { ArrowLeft, ArrowRight, ArrowRightLeft, LockOpen, Minus, Plus, RotateCw, ShieldCheck } from 'lucide-react';
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import { type NavDirection, startNavTransition } from '@/app/routeTransition';
import { StatusPill } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Dialog, DialogClose, DialogContent, DialogTrigger } from '@/components/ui/Dialog';
import { EchoLoader } from '@/components/ui/EchoLoader';
import { Notice } from '@/components/ui/Notice';
import { Presence } from '@/components/ui/Presence';
import { Select } from '@/components/ui/Select';
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/Sheet';
import { StateSwap } from '@/components/ui/StateSwap';
import { useToast } from '@/components/ui/Toast';
import { Tooltip } from '@/components/ui/Tooltip';
import { cn } from '@/lib/cn';
import { useListMotion } from '@/lib/listMotion';
import { useLoadingPhase } from '@/lib/motion';

import { Grid, Group, Rule, Section, Spec, Stage } from '../Specimen';

const DURATIONS = [
  ['--motion-duration-instant', '80ms', 'Press down'],
  ['--motion-duration-fast', '120ms', 'Hovers, exits, every reduced-motion cross-fade'],
  ['--motion-duration-base', '200ms', 'Small panels, press release, scrims'],
  ['--motion-duration-moderate', '280ms', 'Dialogs, list items, state changes, content arriving'],
  ['--motion-duration-slow', '360ms', 'Screen changes, sheets'],
  ['--motion-duration-slower', '520ms', 'Ceiling for the UI'],
] as const;

const EASINGS = [
  ['--motion-easing-out', 'ease-out', 'Arriving, colour changes'],
  ['--motion-easing-in', 'ease-in', 'Exits'],
  ['--motion-easing-in-out', 'ease-in-out', 'Moving and staying (logo reveal)'],
  ['--motion-easing-fluid', 'ease-fluid', 'Screens, sheets, lists, states: no overshoot'],
  ['--motion-easing-spring', 'ease-spring', 'Dialogs, popovers, press release: 2.8% overshoot'],
] as const;

const SCREENS = ['Spending rules', 'Rules for Payments bot', 'New spending rule', 'Review'] as const;

/**
 * A miniature screen stack. Its region is the `.sg-route` only while its own
 * transition runs (the kit's rule for named panes), so it never takes part
 * in the app's real screen changes to and from this page.
 */
function ScreenDemo() {
  const [index, setIndex] = useState(0);
  const region = useRef<HTMLDivElement>(null);
  const go = (direction: NavDirection, next: number) => {
    const el = region.current;
    el?.classList.add('sg-route');
    const transition = startNavTransition(() => {
      flushSync(() => {
        setIndex(next);
      });
    }, direction);
    if (transition === undefined) el?.classList.remove('sg-route');
    else
      void transition.finished.finally(() => {
        el?.classList.remove('sg-route');
      });
  };
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2">
        <Button icon={<ArrowLeft aria-hidden />} disabled={index === 0} onClick={() => { go('back', index - 1); }}>
          Back
        </Button>
        <Button icon={<ArrowRight aria-hidden />} disabled={index === SCREENS.length - 1} onClick={() => { go('forward', index + 1); }}>
          Forward
        </Button>
        <Button icon={<ArrowRightLeft aria-hidden />} onClick={() => { go('lateral', (index + 2) % SCREENS.length); }}>
          Lateral (same screen, new state)
        </Button>
      </div>
      <div ref={region} className="overflow-hidden rounded-md">
        <Card className="flex min-h-[160px] flex-col gap-2">
          <span className="data text-xs text-text-muted">Screen {index + 1} of {SCREENS.length}</span>
          <h4 className="m-0 text-2xl font-semibold">{SCREENS[index]}</h4>
          <p className="m-0 max-w-[52ch] text-sm text-text-secondary">
            Forward slides in from the inline end through a light blur; back is mirrored; lateral only cross-fades
            through the blur. Tab changes have their own recipe (see Shell and boot). In the app every navigation
            does this, and the chrome around the content stays still.
          </p>
        </Card>
      </div>
    </div>
  );
}

let nextRow = 4;

function ListDemo() {
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState<readonly number[]>([1, 2, 3]);
  // Remounting the list replays the first-load stagger.
  const [generation, setGeneration] = useState(0);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2">
        <Button
          icon={<RotateCw aria-hidden />}
          onClick={() => {
            setGeneration((g) => g + 1);
            setLoading(true);
            window.setTimeout(() => {
              setLoading(false);
            }, 700);
          }}
        >
          Reload (stagger)
        </Button>
        <Button
          icon={<Plus aria-hidden />}
          onClick={() => {
            setRows((r) => [nextRow++, ...r]);
          }}
        >
          Add row
        </Button>
        <Button
          icon={<Minus aria-hidden />}
          disabled={rows.length === 0}
          onClick={() => {
            setRows((r) => r.filter((_, i) => i !== Math.floor(r.length / 2)));
          }}
        >
          Remove row
        </Button>
      </div>
      <DemoList key={generation} rows={loading ? undefined : rows} />
    </div>
  );
}

function DemoList({ rows }: { rows: readonly number[] | undefined }) {
  const { loader } = useLoadingPhase(rows === undefined);
  const entries = useListMotion(loader ? undefined : rows, String);
  if (loader || rows === undefined) {
    return <EchoLoader size={48} label="Loading rows" className="sg-loader-in py-5" />;
  }
  return (
    <ul className="m-0 flex list-none flex-col p-0" aria-label="Demo rows">
      {entries.map(({ item, id, leaving, collapsed, className, style }, i) => (
        <li key={id} className="sg-collapse" data-collapsed={collapsed ? '' : undefined} inert={leaving}>
          <div>
            <div className={i === entries.length - 1 ? undefined : 'pb-2'}>
              <div style={style} className={cn('flex items-center justify-between rounded-md border border-border bg-surface px-4 py-3', className)}>
                <span className="text-sm">Spending rule</span>
                <span className="data text-sm text-text-muted">#{item}</span>
              </div>
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

function StateDemo() {
  const [sealed, setSealed] = useState(true);
  const [notice, setNotice] = useState(false);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2">
        <Button icon={<LockOpen aria-hidden />} onClick={() => { setSealed((s) => !s); }}>
          {sealed ? 'Unlock' : 'Lock'}
        </Button>
        <Button onClick={() => { setNotice((n) => !n); }}>{notice ? 'Hide' : 'Show'} notice</Button>
      </div>
      <Card className="flex flex-col gap-4">
        <StateSwap stateKey={sealed ? 'sealed' : 'unsealed'} className="flex flex-col items-start gap-3">
          <StatusPill status={sealed ? 'warning' : 'ok'} label={sealed ? 'Locked' : 'Unlocked'} />
          <p className="m-0 text-sm text-text-secondary">
            {sealed ? 'Enter the vault passphrase to resume signing.' : 'The vault is unlocked. Apps can send what their spending rules allow.'}
          </p>
        </StateSwap>
        <Presence show={notice}>
          <Notice tone="warning" title="Reconnecting… changes are paused.">
            A notice that comes and goes opens its gap and rises in, then fades and closes the gap.
          </Notice>
        </Presence>
      </Card>
    </div>
  );
}

function LoadingDemo() {
  const [loading, setLoading] = useState(false);
  const [count, setCount] = useState(0);
  const { loader, arrived } = useLoadingPhase(loading);
  const run = (ms: number) => {
    setLoading(true);
    window.setTimeout(() => {
      setLoading(false);
      setCount((c) => c + 1);
    }, ms);
  };
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => { run(120); }}>Fast (120ms)</Button>
        <Button onClick={() => { run(320); }}>Borderline (320ms)</Button>
        <Button onClick={() => { run(1500); }}>Slow (1.5s)</Button>
      </div>
      <Stage className="flex min-h-[160px] items-center justify-center">
        {loader ? (
          <EchoLoader size={48} label="Loading" status="Loading" className="sg-loader-in" />
        ) : (
          <p key={count} className={cn('m-0 text-center text-sm text-text-secondary', arrived && 'sg-content-in')}>
            {count === 0
              ? 'Pick a speed. Work under 200ms shows no loader; a loader that appeared stays at least 480ms; content that replaces it unblurs in.'
              : `Loaded ${String(count)} time${count === 1 ? '' : 's'}${arrived ? ', after a visible loader' : ', faster than the loader'}.`}
          </p>
        )}
      </Stage>
    </div>
  );
}

export function MotionSection() {
  const toast = useToast();
  return (
    <Section
      id="s-motion"
      title="Motion"
      intro="Every screen change, pane, list and state change moves, and each movement means something: deeper, back, beside, on top, new, gone or changed. Everything is plain CSS from the kit (no animation library, CSP-safe); reduced motion turns every recipe into a 120ms cross-fade. Use the Reduced motion switch at the top of the page to review it."
    >
      <Group title="Scale">
        <Grid min={360}>
          <Stage>
            <table className="w-full border-collapse text-sm">
              <caption className="sr-only">Durations</caption>
              <tbody>
                {DURATIONS.map(([token, value, use]) => (
                  <tr key={token} className="border-b border-border last:border-b-0">
                    <td className="data py-2 pr-3 text-xs text-text-muted">{token}</td>
                    <td className="data py-2 pr-3">{value}</td>
                    <td className="py-2 text-text-secondary">{use}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Stage>
          <Stage>
            <ul className="m-0 flex list-none flex-col gap-3 p-0">
              {EASINGS.map(([token, utility, use]) => (
                <li key={token} className="group flex flex-col gap-1">
                  <span className="data text-xs text-text-muted">
                    {token} · <span className="text-text-secondary">{utility}</span>
                  </span>
                  {/* Hover the track: the dot travels with this curve (transform only). */}
                  <span className="relative block h-2 rounded-full bg-surface-hover">
                    <span
                      className={cn(
                        'absolute top-0 left-0 block size-2 rounded-full bg-text transition-transform duration-slower motion-safe:group-hover:translate-x-[min(320px,60vw)]',
                        utility,
                      )}
                    />
                  </span>
                  <span className="text-xs text-text-secondary">{use}</span>
                </li>
              ))}
            </ul>
          </Stage>
        </Grid>
      </Group>

      <Group
        title="Screen changes"
        note="View Transitions with the types sg-forward, sg-back and sg-lateral (or data-sg-nav on <html>). In the app the router picks the type: forward to go deeper or to the next setup step, back to return, lateral for a new state of the same screen and to or from the splash. Primary tabs use the app's own app-tab-forward / app-tab-back (Shell and boot)."
      >
        <ScreenDemo />
      </Group>

      <Group title="Summoned on top" note="Dialogs, popovers, menus and toasts rise 8px and grow from 96% on a spring; they leave quicker, shrinking to 98.5%. Sheets slide 32px from their edge. Tooltips rise 2px.">
        <Grid min={220}>
          <Spec label="Dialog (bottom sheet on phones)">
            <Dialog>
              <DialogTrigger asChild>
                <Button>Open dialog</Button>
              </DialogTrigger>
              <DialogContent
                title="Approve this client?"
                description="Its fingerprint matches the one shown on the server."
                footer={
                  <>
                    <DialogClose asChild>
                      <Button variant="ghost">Later</Button>
                    </DialogClose>
                    <DialogClose asChild>
                      <Button variant="primary" icon={<ShieldCheck aria-hidden />}>
                        Approve
                      </Button>
                    </DialogClose>
                  </>
                }
              >
                <Select
                  aria-label="Wallet"
                  options={[
                    { value: 'a', label: 'Wallet #1' },
                    { value: 'b', label: 'Wallet #2' },
                  ]}
                  placeholder="A menu inside a dialog is solid (no third glass layer)"
                />
              </DialogContent>
            </Dialog>
          </Spec>
          <Spec label="Menu (Select)">
            <Select
              aria-label="Chain"
              options={[
                { value: '1', label: 'Ethereum', description: 'Chain 1' },
                { value: '8453', label: 'Base', description: 'Chain 8453' },
                { value: '42161', label: 'Arbitrum One', description: 'Chain 42161' },
              ]}
              placeholder="Choose a chain"
            />
          </Spec>
          <Spec label="Tooltip">
            <Tooltip content="Rises 2px, fades out on close">
              <Button variant="ghost">Hover or focus</Button>
            </Tooltip>
          </Spec>
          <Spec label="Toast">
            <Button
              onClick={() => {
                toast({ title: 'Wallet access granted', description: 'Trading bot can now use wallet #3.', tone: 'positive' });
              }}
            >
              Show toast
            </Button>
          </Spec>
          <Spec label="Sheets">
            {(['end', 'start', 'bottom'] as const).map((side) => (
              <Sheet key={side}>
                <SheetTrigger asChild>
                  <Button variant="secondary">{side}</Button>
                </SheetTrigger>
                <SheetContent title={`Sheet · ${side}`} description="A pane that belongs to a window edge." side={side}>
                  <p className="m-0 text-sm text-text-secondary">Raised glass over the scrim. Esc or the close button sends it back to its edge.</p>
                </SheetContent>
              </Sheet>
            ))}
          </Spec>
        </Grid>
      </Group>

      <Grid min={360}>
        <Group title="Lists" note="Rows that replace a loader rise in 40ms apart (capped at the 9th); rows added later rise alone; removed rows fade, then their gap closes.">
          <ListDemo />
        </Group>
        <Group title="State change in a pane" note="The new state unblurs and settles from 98.5%; a notice opens its gap and rises in.">
          <StateDemo />
        </Group>
      </Grid>

      <Grid min={360}>
        <Group title="Loading → content" note="--motion-load-show-after 200ms, --motion-load-min-visible 480ms; the waits apply under reduced motion too.">
          <LoadingDemo />
        </Group>
        <Group title="Press and hover" note="Every pressable dips to 97% on pointer down and springs back; colours follow --motion-hover.">
          <div className="flex flex-wrap gap-3">
            <Button variant="primary">Primary</Button>
            <Button>Secondary</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="destructive">Destructive</Button>
          </div>
          <ul className="m-0 flex list-none flex-col gap-1 p-0">
            <Rule ok>One movement per change: a screen change does not also stagger its list; a dialog does not animate its contents.</Rule>
            <Rule ok>Exits are about half as long as entrances and accelerate away.</Rule>
            <Rule ok={false}>Animate sizes, layout or backdrop-filter (except .sg-collapse closing a gap).</Rule>
            <Rule ok={false}>Wait for an animation before something becomes usable.</Rule>
          </ul>
        </Group>
      </Grid>
    </Section>
  );
}
