import { Logo } from '@/components/brand/Logo';
import { Switch } from '@/components/ui/Checkbox';
import { setGlassOverride, setMotionOverride, useAppearanceOverrides } from '@/lib/appearance';

import { DataSection } from './sections/DataSection';
import { FeedbackSection } from './sections/FeedbackSection';
import { FormsSection } from './sections/FormsSection';
import { FoundationsSection } from './sections/FoundationsSection';
import { GlassSection } from './sections/GlassSection';
import { LayoutsSection } from './sections/LayoutsSection';
import { LogosSection } from './sections/LogosSection';
import { MotionSection } from './sections/MotionSection';
import { ActionsSection, OverlaysSection } from './sections/ActionsSection';

const TOC = [
  ['s-colour', 'Colour'],
  ['s-type', 'Type'],
  ['s-space', 'Space and shape'],
  ['s-logo', 'Logo'],
  ['s-actions', 'Actions'],
  ['s-forms', 'Forms'],
  ['s-overlays', 'Overlays and navigation'],
  ['s-feedback', 'Status and feedback'],
  ['s-data', 'Data'],
  ['s-motion', 'Motion'],
  ['s-glass', 'Glass'],
  ['s-layouts', 'Shell and boot'],
] as const;

/**
 * The kit's in-app switches (data-sg-motion / data-sg-glass on <html>), for
 * reviewing the reduced-motion and solid-glass fallbacks without changing
 * the OS settings. Dev page only; they reset on reload.
 */
function AppearanceSwitches() {
  const { motion, glass } = useAppearanceOverrides();
  return (
    <div className="flex flex-wrap gap-x-6">
      <Switch
        label="Reduced motion"
        description='data-sg-motion="reduced"'
        checked={motion === 'reduced'}
        onCheckedChange={(on) => {
          setMotionOverride(on ? 'reduced' : 'system');
        }}
      />
      <Switch
        label="Solid glass"
        description='data-sg-glass="solid"'
        checked={glass === 'solid'}
        onCheckedChange={(on) => {
          setGlassOverride(on ? 'solid' : 'system');
        }}
      />
    </div>
  );
}

/**
 * /dev/design: the review surface for the operator-app redesign. Dev builds
 * only (see src/routes/dev/design.tsx). Every token, the type scale, the logo
 * rules and each UI/data component in each of its states.
 */
export function DesignPage() {
  return (
    <div className="mx-auto flex w-full max-w-[1440px] gap-7 px-4 md:px-6">
      <aside className="sticky top-0 hidden h-dvh w-[200px] flex-none flex-col gap-5 overflow-y-auto py-6 lg:flex">
        <Logo variant="wordmark" height={32} />
        <nav aria-label="Design system sections">
          <ul className="m-0 flex list-none flex-col gap-1 p-0">
            {TOC.map(([id, label]) => (
              <li key={id}>
                <a
                  href={`#${id}`}
                  className="sg-pressable flex min-h-[32px] items-center rounded-sm px-2 text-sm text-text-secondary hover:bg-surface-hover hover:text-text focus-visible:focus-ring"
                >
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </aside>
      <main className="min-w-0 flex-1 py-6">
        <header className="flex flex-col gap-3 border-b border-border pb-7">
          <span className="data text-xs text-text-muted">Development build only</span>
          <h1 className="m-0 text-4xl font-semibold">Arbiter design system</h1>
          <p className="m-0 max-w-[70ch] text-lg text-text-secondary">
            The operator app on the 3sigmas brand: dark ink surfaces, Space Grotesk for the interface, Geologica for every
            number, and sigma green only where it is earned. Figures on this page are sample data.
          </p>
          <AppearanceSwitches />
        </header>
        <FoundationsSection />
        <LogosSection />
        <ActionsSection />
        <FormsSection />
        <OverlaysSection />
        <FeedbackSection />
        <DataSection />
        <MotionSection />
        <GlassSection />
        <LayoutsSection />
      </main>
    </div>
  );
}
