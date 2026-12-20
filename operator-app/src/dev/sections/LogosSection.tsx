import { RotateCcw } from 'lucide-react';
import { useState } from 'react';

import { EchoMark, LogoReveal } from '@/brand/motion/react.js';
import { ArbiterLockup, ArbiterMark } from '@/components/brand/ArbiterMark';
import { Logo } from '@/components/brand/Logo';
import { Button } from '@/components/ui/Button';

import { Grid, Group, Rule, Section, Spec, Stage } from '../Specimen';

function ClearSpace({ children }: { children: React.ReactNode }) {
  // The dashed outline shows the clear-space box Logo pads itself with.
  return <div className="inline-flex outline-1 outline-offset-0 outline-border-control outline-dashed">{children}</div>;
}

export function LogosSection() {
  const [revealed, setRevealed] = useState(false);
  const [echoKey, setEchoKey] = useState(0);
  return (
    <Section
      id="s-logo"
      title="Logo"
      intro="Two logos. Arbiter's own mark (the echo A) heads the app shell and is the app icon; it is drawn in the 3sigmas mark's stroke language and coloured from tokens. The 3sigmas artwork comes straight from the brand assets (src/brand/logo) and is never redrawn: the boot splash and the design references; Settings credits “Made by 3sigmas” in words. The <Logo> component enforces the 3sigmas minimum sizes and clear space (half the mark's height on every side, shown dashed)."
    >
      <Group
        title="Arbiter"
        note="<ArbiterMark> and <ArbiterLockup> (src/components/brand/ArbiterMark.tsx). Outer chevron at full strength, inner one at half opacity; 16-unit stroke, mitred joins, square ends on a 120 x 144 artboard. Stroke is currentColor (text-accent by default), so no colour literal lives in the app. The lockup's word is lowercase Space Grotesk 600 at -0.02em. Static: neither ever animates."
      >
        <Grid min={220}>
          <Spec label="Mark · 96 / 48 / 24px">
            <Stage className="flex w-full items-end justify-center gap-5">
              <ArbiterMark height={96} title="Arbiter" />
              <ArbiterMark height={48} />
              <ArbiterMark height={24} />
            </Stage>
          </Spec>
          <Spec label="Lockup · sidebar (22px) and welcome (36px)">
            <Stage className="flex w-full flex-col items-center justify-center gap-4">
              <ArbiterLockup height={36} />
              <ArbiterLockup height={22} />
            </Stage>
          </Spec>
          <Spec label="All white (text-text)">
            <Stage className="flex w-full items-center justify-center">
              <ArbiterLockup height={28} className="[&_svg]:text-text" />
            </Stage>
          </Spec>
          <Spec label="App icon (src-tauri/icons/source/arbiter-icon.svg)">
            <Stage className="flex w-full items-center justify-center">
              <span className="inline-grid size-[96px] place-items-center rounded-[22.5%] border border-border bg-bg">
                <ArbiterMark height={46} />
              </span>
            </Stage>
          </Spec>
        </Grid>
      </Group>

      <Group title="3sigmas" note="The maker's logos, from the brand assets.">
      <Grid min={360}>
        <Spec label="Primary lockup · ≥ 160px wide · documents, about screens">
          <Stage className="flex w-full justify-center">
            <ClearSpace>
              <Logo variant="lockup" width={240} />
            </ClearSpace>
          </Stage>
        </Spec>
        <Spec label="Wordmark · sidebar and tight horizontal spaces">
          <Stage className="flex w-full justify-center">
            <ClearSpace>
              <Logo variant="wordmark" height={48} />
            </ClearSpace>
          </Stage>
        </Spec>
        <Spec label="Mark · 24px and up; favicon artwork below 24px">
          <Stage className="flex w-full items-end justify-center gap-5">
            <ClearSpace>
              <Logo variant="mark" height={64} />
            </ClearSpace>
            <ClearSpace>
              <Logo variant="mark" height={24} />
            </ClearSpace>
            <ClearSpace>
              <Logo variant="mark" height={16} />
            </ClearSpace>
          </Stage>
        </Spec>
        <Spec label="Echo mark, static · ≥ 48px tall">
          <Stage className="flex w-full items-end justify-center gap-5">
            <ClearSpace>
              <Logo variant="echo" height={96} />
            </ClearSpace>
            <ClearSpace>
              <Logo variant="echo" height={48} />
            </ClearSpace>
          </Stage>
        </Spec>
      </Grid>
      </Group>

      <Group title="Motion" note="Only the echo mark moves. The wordmark never moves once it has arrived; sidebar and header logos are always static. Under reduced motion there is no build-up, pulse or glide.">
        <Grid min={360}>
          <Spec label="<EchoMark /> · splash and in-app loading (EchoLoader)">
            <Stage className="flex w-full flex-col items-center gap-4">
              <EchoMark key={echoKey} style={{ height: 96, width: (96 * 190) / 150 }} />
              <Button
                variant="ghost"
                icon={<RotateCcw aria-hidden />}
                onClick={() => {
                  setEchoKey((k) => k + 1);
                }}
              >
                Replay build-up
              </Button>
            </Stage>
          </Spec>
          <Spec label="<LogoReveal /> · boot hand-off, 1600ms">
            <Stage className="flex w-full flex-col items-center gap-4">
              <div className="flex h-[160px] items-center">
                <LogoReveal progress={revealed ? 1 : 0} transitionMs={1600} style={{ width: 220 }} />
              </div>
              <Button
                variant="ghost"
                onClick={() => {
                  setRevealed((r) => !r);
                }}
              >
                {revealed ? 'Open the echo' : 'Close into the wordmark'}
              </Button>
            </Stage>
          </Spec>
        </Grid>
      </Group>

      <Group title="Rules">
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          <Rule ok>Green mark with white wordmark on ink, or all white. Alt text "3sigmas".</Rule>
          <Rule ok>Write the name as 3sigmas, lowercase. The product is Arbiter.</Rule>
          <Rule ok={false}>The echo mark and the signature graphic in the same view (the app does not ship the signature at all).</Rule>
          <Rule ok={false}>Animating the lockup or wordmark, or showing the echo mark under 48px.</Rule>
          <Rule ok={false}>Recolouring, stretching, outlining, shadows, glows or gradients.</Rule>
        </ul>
      </Group>
    </Section>
  );
}
