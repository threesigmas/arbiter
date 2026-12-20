import { LayoutDashboard, Palette } from 'lucide-react';
import { useState } from 'react';

import { AppShell, type NavItem } from '@/components/shell/AppShell';
import { BootScreen } from '@/components/shell/BootScreen';
import { StatusPill } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Checkbox } from '@/components/ui/Checkbox';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';

import { Group, Section } from '../Specimen';

// Only routes that exist can be linked (the `to` field is type-checked).
const DEMO_NAV: readonly NavItem[] = [
  { to: '/', label: 'Overview', icon: LayoutDashboard, exact: true },
  { to: '/dev/design', label: 'Design system', icon: Palette, badge: 3 },
];

function ShellContent() {
  return (
    <div className="flex flex-col gap-5">
      <h1 className="m-0 text-2xl font-semibold">Overview</h1>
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

function BootDemo() {
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [status, setStatus] = useState('Connecting to the Arbiter daemon…');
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
                  title: 'Could not reach the Arbiter daemon.',
                  message: 'Check that the daemon is running on this machine, then try again.',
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
  const toast = useToast();
  const callout = {
    count: 2,
    label: 'Pending approvals',
    onClick: () => {
      toast({ title: '2 pending approvals', tone: 'info' });
    },
  };
  return (
    <Section
      id="s-layouts"
      title="Shell and boot"
      intro="AppShell lays out by its own width (container queries): sidebar with the static wordmark from 768px, top bar plus bottom navigation below. The chrome is pane glass floating over the backdrop, and only the content region scrolls and moves on a screen change (.sg-route; off in these previews, since a view-transition name must be unique). The active nav item is neutral (the solid hover surface, text colour, semibold, a --text bar; aria-current), never green. BootScreen hands the pulsing echo mark off to the wordmark."
    >
      <Group title="AppShell · desktop">
        <div className="overflow-hidden rounded-lg border border-border">
          <AppShell nav={DEMO_NAV} status={<StatusPill status="ok" label="Unsealed" />} callout={callout} routeRegion={false} className="h-[560px]">
            <ShellContent />
          </AppShell>
        </div>
      </Group>
      <Group title="AppShell · phone (375px)">
        <div className="w-[375px] max-w-full overflow-hidden rounded-lg border border-border">
          <AppShell
            nav={DEMO_NAV}
            status={<StatusPill status="ok" label="Unsealed" />}
            statusCompact={<StatusPill status="ok" label="Unsealed" />}
            callout={callout}
            routeRegion={false}
            className="h-[640px]"
          >
            <ShellContent />
          </AppShell>
        </div>
      </Group>
      <Group title="BootScreen" note="Toggle Ready to play the 1600ms hand-off; onRevealed fires once when it completes (immediately under reduced motion). Error replaces the mark with a message and a retry action.">
        <BootDemo />
      </Group>
    </Section>
  );
}
