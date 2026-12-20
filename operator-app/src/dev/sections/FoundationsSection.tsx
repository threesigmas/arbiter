import { useState } from 'react';

import { cn } from '@/lib/cn';

import { Grid, Group, Section, Spec, Stage } from '../Specimen';

/** Resolved value of a custom property on :root (read at runtime, so no colour literals live in source). */
function useTokenValues(names: readonly string[]): Record<string, string> {
  const [values] = useState<Record<string, string>>(() => {
    const style = getComputedStyle(document.documentElement);
    return Object.fromEntries(names.map((n) => [n, style.getPropertyValue(n).trim()]));
  });
  return values;
}

interface Swatch {
  token: string;
  role: string;
  /** Tailwind class painting the chip. */
  bg: string;
  /** Text colour class on the chip. */
  fg: string;
}

const CORE: readonly Swatch[] = [
  { token: '--bg', role: 'Page background', bg: 'bg-bg', fg: 'text-text' },
  { token: '--surface', role: 'Cards, panels', bg: 'bg-surface', fg: 'text-text' },
  { token: '--surface-raised', role: 'Menus, popovers, modals', bg: 'bg-surface-raised', fg: 'text-text' },
  { token: '--surface-hover', role: 'Hover fills', bg: 'bg-surface-hover', fg: 'text-text' },
  { token: '--border', role: 'Dividers, card outlines', bg: 'bg-border', fg: 'text-text' },
  { token: '--border-control', role: 'Input and secondary-button borders', bg: 'bg-border-control', fg: 'text-text' },
  { token: '--text', role: 'Primary text', bg: 'bg-text', fg: 'text-on-accent' },
  { token: '--text-secondary', role: 'Supporting text', bg: 'bg-text-secondary', fg: 'text-on-accent' },
  { token: '--text-muted', role: 'Labels, captions, placeholders', bg: 'bg-text-muted', fg: 'text-on-accent' },
  { token: '--accent', role: 'The one primary action per view', bg: 'bg-accent', fg: 'text-on-accent' },
  { token: '--accent-hover', role: 'Primary hover, focus ring', bg: 'bg-accent-hover', fg: 'text-on-accent' },
  { token: '--accent-pressed', role: 'Primary pressed', bg: 'bg-accent-pressed', fg: 'text-on-accent' },
];

const SIGNALS: readonly (Swatch & { tint: string; tintToken: string })[] = [
  { token: '--up', role: 'Positive / healthy. Always with an icon or sign', bg: 'bg-up', fg: 'text-on-accent', tint: 'bg-accent-tint', tintToken: '--accent-tint' },
  { token: '--down', role: 'Destructive, errors. Always with an icon or sign', bg: 'bg-down', fg: 'text-on-accent', tint: 'bg-down-tint', tintToken: '--down-tint' },
  { token: '--warning', role: 'Warnings, attention needed', bg: 'bg-warning', fg: 'text-on-accent', tint: 'bg-warning-tint', tintToken: '--warning-tint' },
  { token: '--info', role: 'Neutral information', bg: 'bg-info', fg: 'text-on-accent', tint: 'bg-info-tint', tintToken: '--info-tint' },
];

const TOKENS = [...CORE.map((s) => s.token), ...SIGNALS.flatMap((s) => [s.token, s.tintToken])];

function SwatchCard({ swatch, value }: { swatch: Swatch; value: string | undefined }) {
  return (
    <div className="flex items-center gap-3">
      <div className={cn('flex size-8 flex-none items-end rounded-md border border-border p-1 text-xs font-semibold', swatch.bg, swatch.fg)}>Aa</div>
      <div className="flex min-w-0 flex-col">
        <span className="data text-sm text-text">{swatch.token}</span>
        <span className="data text-xs text-text-muted">{value?.toUpperCase() ?? ''}</span>
        <span className="text-xs text-text-secondary">{swatch.role}</span>
      </div>
    </div>
  );
}

const TYPE_SCALE = [
  ['5xl', '96', 'text-5xl', 'Hero display. Rare in an app'],
  ['4xl', '64', 'text-4xl', 'Page title on splash / empty screens'],
  ['3xl', '44', 'text-3xl', 'Section title'],
  ['2xl', '32', 'text-2xl', 'Page title, big stat values'],
  ['xl', '24', 'text-xl', 'Card and dialog titles'],
  ['lg', '20', 'text-lg', 'Lead paragraphs'],
  ['md', '17', 'text-md', 'Large buttons, emphasised body'],
  ['base', '15', 'text-base', 'Body, inputs, buttons'],
  ['sm', '13', 'text-sm', 'Secondary text, table cells'],
  ['xs', '12', 'text-xs', 'Labels, badges. Nothing smaller'],
] as const;

const SPACE = [
  ['1', 4, 'w-1'],
  ['2', 8, 'w-2'],
  ['3', 12, 'w-3'],
  ['4', 16, 'w-4'],
  ['5', 24, 'w-5'],
  ['6', 32, 'w-6'],
  ['7', 48, 'w-7'],
  ['8', 64, 'w-8'],
  ['9', 96, 'w-9'],
] as const;

export function FoundationsSection() {
  const values = useTokenValues(TOKENS);
  return (
    <>
      <Section
        id="s-colour"
        title="Colour"
        intro="Ink does the work, green signals: roughly 85% ink surfaces, 10% text, at most 5% green. Dark only. Utilities resolve to the brand tokens (bg-surface, text-text-muted, border-border-control); raw colour literals fail pnpm lint:hex."
      >
        <Group title="Core">
          <Grid min={280}>
            {CORE.map((s) => (
              <SwatchCard key={s.token} swatch={s} value={values[s.token]} />
            ))}
          </Grid>
        </Group>
        <Group title="Signals" note="Each signal has a tint for badges and notices. Never colour alone: every signal is paired with an icon, sign or word.">
          <Grid min={280}>
            {SIGNALS.map((s) => (
              <div key={s.token} className="flex flex-col gap-3">
                <SwatchCard swatch={s} value={values[s.token]} />
                <SwatchCard swatch={{ token: s.tintToken, role: 'Tint background', bg: s.tint, fg: 'text-text' }} value={values[s.tintToken]} />
              </div>
            ))}
          </Grid>
        </Group>
        <Group title="Depth" note="Surfaces get lighter as they rise. Shadows only on floating layers.">
          <div className="rounded-lg bg-bg p-5 ring-1 ring-border">
            <span className="data text-xs text-text-muted">--bg</span>
            <div className="mt-3 rounded-md border border-border bg-surface p-5">
              <span className="data text-xs text-text-muted">--surface</span>
              <div className="mt-3 max-w-[360px] rounded-md border border-border bg-surface-raised p-5 shadow-raised">
                <span className="data text-xs text-text-muted">--surface-raised + --shadow-raised</span>
              </div>
            </div>
          </div>
        </Group>
      </Section>

      <Section
        id="s-type"
        title="Type"
        intro="Space Grotesk for the interface. Geologica with tabular digits for every number, address, hash, amount, timestamp, chain id and key fingerprint (the data utility). Both bundled from src/brand; no remote fonts."
      >
        <div className="flex flex-col">
          {TYPE_SCALE.map(([name, px, cls, use]) => (
            <div key={name} className="grid grid-cols-1 items-baseline gap-2 border-t border-border py-4 md:grid-cols-[180px_minmax(0,1fr)] md:gap-5">
              <div className="flex flex-col">
                <span className="data text-xs text-text-muted">
                  {cls} · {px}px
                </span>
                <span className="text-xs text-text-muted">{use}</span>
              </div>
              <p className={cn('m-0 min-w-0 truncate font-semibold', cls, (name === 'base' || name === 'sm' || name === 'md' || name === 'lg' || name === 'xs') && 'font-normal')}>
                Unlock the vault
              </p>
            </div>
          ))}
        </div>
        <Grid min={280}>
          <Spec label="Interface · Space Grotesk 400/500/600">
            <p className="m-0 text-base">
              <span className="font-normal">Regular</span> · <span className="font-medium">Medium</span> · <span className="font-semibold">Semibold</span>
            </p>
          </Spec>
          <Spec label="Data · Geologica, tabular digits">
            <p className="data m-0 text-base">
              1,111,111.11
              <br />
              8,888,888.88
              <br />
              0x5290…9EE7 · 11155111
            </p>
          </Spec>
          <Spec label="Negative numbers use a real minus (U+2212)">
            <p className="data m-0 text-base">−0.25 ETH</p>
          </Spec>
        </Grid>
      </Section>

      <Section id="s-space" title="Space and shape" intro="A 4px scale by name: p-5 is --space-5 (24px). Off-scale values do not exist as utilities. Controls are 40px (48px large); every tap target is at least 44×44.">
        <Group title="Spacing">
          <div className="flex flex-col gap-2">
            {SPACE.map(([name, px, w]) => (
              <div key={name} className="flex items-center gap-4">
                <span className="data w-[96px] text-xs text-text-muted">
                  --space-{name} · {px}
                </span>
                <div className={cn('h-3 rounded-sm bg-text-muted', w)} />
              </div>
            ))}
          </div>
        </Group>
        <Grid min={220}>
          <Spec label="Radius sm · 4px (inputs, badges)">
            <div className="size-8 rounded-sm border border-border-control bg-surface" />
          </Spec>
          <Spec label="Radius md · 8px (buttons, cards)">
            <div className="size-8 rounded-md border border-border-control bg-surface" />
          </Spec>
          <Spec label="Radius lg · 14px (modals)">
            <div className="size-8 rounded-lg border border-border-control bg-surface" />
          </Spec>
          <Spec label="Focus · green double ring">
            <div className="size-8 rounded-md bg-surface shadow-focus" />
          </Spec>
          <Spec label="Shadow raised (menus)">
            <Stage className="bg-surface-raised p-4 shadow-raised">
              <span className="text-xs text-text-muted">Menu</span>
            </Stage>
          </Spec>
          <Spec label="Shadow overlay (modals)">
            <Stage className="bg-surface-raised p-4 shadow-overlay">
              <span className="text-xs text-text-muted">Modal</span>
            </Stage>
          </Spec>
          <Spec label="Motion">
            <p className="data m-0 text-xs text-text-secondary">
              fast 120ms · hovers
              <br />
              base 200ms · panels
              <br />
              slow 360ms · page transitions
              <br />
              Everything stops under reduced motion.
            </p>
          </Spec>
        </Grid>
      </Section>
    </>
  );
}
