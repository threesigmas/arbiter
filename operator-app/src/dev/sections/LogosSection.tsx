import { RotateCcw } from 'lucide-react';
import { useState } from 'react';

import { EchoMark, LogoReveal } from '@/brand/motion/react.js';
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
      intro="Artwork comes straight from the brand assets (src/brand/logo); it is never redrawn. The <Logo> component enforces minimum sizes and clear space (half the mark's height on every side, shown dashed)."
    >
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
