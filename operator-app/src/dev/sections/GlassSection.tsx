import { ShieldCheck } from 'lucide-react';

import { StatusPill } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Select } from '@/components/ui/Select';

import { Grid, Group, Rule, Section } from '../Specimen';

const LEVELS = [
  {
    name: 'Pane',
    className: 'sg-glass',
    tokens: '--glass-pane-fill · blur 20px · saturate 140% · edge only',
    use: 'Chrome over the backdrop (sidebar, top bar, bottom nav) and a screen’s cards and panels.',
  },
  {
    name: 'Raised',
    className: 'sg-glass sg-glass--raised',
    tokens: '--glass-raised-fill · blur 28px · edge + 0 8px 24px',
    use: 'Popovers, menus, tooltips, toasts, sheets.',
  },
  {
    name: 'Overlay',
    className: 'sg-glass sg-glass--overlay',
    tokens: '--glass-overlay-fill · blur 36px · edge + 0 24px 64px',
    use: 'Modal dialogs, over the scrim.',
  },
] as const;

/** Text samples to check contrast on a level. */
function TextSamples() {
  return (
    <div className="flex flex-col gap-1 text-sm">
      <span className="text-text">--text · The vault is unlocked.</span>
      <span className="text-text-secondary">--text-secondary · 2 wallets, 1 spending rule</span>
      <span className="text-text-muted">--text-muted · Registered 12 Dec 2026</span>
    </div>
  );
}

/** Sharp content behind the specimens, so the blur and the fills are visible. */
function Behind() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 grid grid-cols-6 gap-2 p-3 opacity-60">
      {Array.from({ length: 24 }, (_, i) => (
        <span key={i} className="data truncate text-xs text-text-secondary">
          0x5290…{String(1000 + i * 37)}
        </span>
      ))}
      <span className="col-span-2 row-start-2 h-6 rounded-sm bg-text-secondary" />
      <span className="col-span-3 col-start-4 row-start-4 h-6 rounded-sm bg-border-control" />
    </div>
  );
}

export function GlassSection() {
  return (
    <Section
      id="s-glass"
      title="Glass"
      intro="Ink glass over the app’s backdrop: never tinted, a single hairline edge with light on top, modest corners. Three levels plus the scrim; with the Solid glass switch at the top of the page (or prefers-reduced-transparency, or no backdrop-filter) every level falls back to solid ink with the same layout and contrast."
    >
      <Group
        title="Levels"
        note="Over the page’s .sg-backdrop (painted once, on a fixed box behind the app) and some sharp content, to show the blur. In the app, glass only ever sits over the soft backdrop or unanimated content."
      >
        <div className="relative overflow-hidden rounded-md border border-border">
          <Behind />
          <div className="relative grid gap-5 p-5 md:grid-cols-3">
            {LEVELS.map((level) => (
              <div key={level.name} className={`${level.className} flex flex-col gap-3 p-5`}>
                <h4 className="m-0 text-lg font-semibold">{level.name}</h4>
                <span className="data text-xs text-text-muted">{level.tokens}</span>
                <p className="m-0 text-sm text-text-secondary">{level.use}</p>
                <TextSamples />
              </div>
            ))}
          </div>
        </div>
      </Group>

      <Group title="Scrim" note="Behind modal dialogs and sheets: --glass-scrim, never blurred itself (the dialog’s own blur does the work).">
        <div className="relative h-[180px] overflow-hidden rounded-md border border-border">
          <Behind />
          <div className="sg-scrim absolute inset-0" />
          <div className="sg-glass sg-glass--overlay absolute top-1/2 left-1/2 flex w-[min(320px,80%)] -translate-x-1/2 -translate-y-1/2 flex-col gap-2 p-5">
            <span className="text-md font-semibold">Revoke wallet access?</span>
            <span className="text-sm text-text-secondary">Overlay glass on the scrim.</span>
          </div>
        </div>
      </Group>

      <Group
        title="Layering"
        note="At most two glass layers overlap, and there is no glass inside glass. Card and Panel turn into plain --surface cards inside a pane; menus, tooltips and toasts turn solid inside a dialog."
      >
        <Grid min={280}>
          <Card className="flex flex-col gap-4">
            <span className="data text-xs text-text-muted">Pane glass</span>
            <Card padding="sm">
              <span className="data text-xs text-text-muted">A card inside it: solid --surface</span>
            </Card>
            <Select
              aria-label="Wallet access"
              options={[
                { value: '1', label: 'Trading bot · 0x5290…9EE7' },
                { value: '2', label: 'Payroll · 0x1F4a…03bC' },
              ]}
              placeholder="Its menu: raised glass (2 layers)"
            />
          </Card>
          <Card className="flex flex-col items-start gap-4">
            <span className="data text-xs text-text-muted">Solid on glass</span>
            <p className="m-0 text-sm text-text-secondary">
              The primary button, badges and signals stay solid on glass. Green is earned: one primary action per view, and
              never in the glass itself.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="primary" icon={<ShieldCheck aria-hidden />}>
                Approve
              </Button>
              <StatusPill status="ok" label="Unlocked" />
            </div>
          </Card>
        </Grid>
      </Group>

      <Group title="Rules">
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          <Rule ok>Use glass for chrome and anything floating, over the backdrop.</Rule>
          <Rule ok>Use the solid --surface-hover for hover and selected rows inside a glass pane.</Rule>
          <Rule ok={false}>Glass for list rows, table cells or anything that scrolls in numbers: data sits on solid ground.</Rule>
          <Rule ok={false}>Tint the fill, colour the edge, animate the highlight or the blur.</Rule>
          <Rule ok={false}>Glass over unblurred light or green fills, or a third overlapping glass layer.</Rule>
        </ul>
      </Group>
    </Section>
  );
}
