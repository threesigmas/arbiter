import { CircleCheck, KeyRound, Plus } from 'lucide-react';
import { useState } from 'react';

import { Badge, StatusPill } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EchoLoader } from '@/components/ui/EchoLoader';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Notice } from '@/components/ui/Notice';
import { Skeleton } from '@/components/ui/Skeleton';
import { Spinner } from '@/components/ui/Spinner';

import { Grid, Group, Section, Spec, Stage } from '../Specimen';

export function FeedbackSection() {
  const [retrying, setRetrying] = useState(false);
  return (
    <Section id="s-feedback" title="Status and feedback" intro="Signal colour always travels with an icon and a word. Loading uses the spinner below 48px and the echo mark at 48px and up.">
      <Group title="Badge and StatusPill">
        <Grid min={280}>
          <Spec label="Badge tones">
            <Badge>Paper</Badge>
            <Badge tone="positive" icon={<CircleCheck aria-hidden />}>
              Active
            </Badge>
            <Badge tone="info">Syncing</Badge>
            <Badge tone="warning">Expiring</Badge>
            <Badge tone="negative">Revoked</Badge>
          </Spec>
          <Spec label="StatusPill · icon + label always">
            <StatusPill status="ok" label="Unsealed" />
            <StatusPill status="warning" label="Sealed" />
            <StatusPill status="pending" label="Pending approval" />
            <StatusPill status="info" label="Checking" />
            <StatusPill status="error" label="Disconnected" />
            <StatusPill status="inactive" label="Disabled" />
          </Spec>
        </Grid>
      </Group>

      <Group title="Notice">
        <div className="flex max-w-[720px] flex-col gap-3">
          <Notice tone="info" title="Client waiting">
            An SDK client asked to connect. Review its key fingerprint before approving.
          </Notice>
          <Notice tone="warning" title="Vault sealed" actions={<Button variant="secondary">Unseal</Button>}>
            Signing is paused until an operator unseals the vault.
          </Notice>
          <Notice tone="negative" title="Unseal failed">
            The passphrase did not decrypt the root key.
          </Notice>
          <Notice tone="positive">Grant created.</Notice>
        </div>
      </Group>

      <Grid min={280}>
        <Spec label="Spinner · 14–32px, neutral">
          <Spinner size={14} />
          <Spinner size={16} />
          <Spinner size={20} />
          <Spinner size={24} />
          <Spinner size={32} />
        </Spec>
        <Spec label="EchoLoader · 48px minimum">
          <Stage className="flex w-full justify-center">
            <EchoLoader size={48} status="Loading wallets…" />
          </Stage>
        </Spec>
        <Spec label="Skeleton">
          <div className="flex w-full flex-col gap-2">
            <Skeleton text className="w-1/3" />
            <Skeleton text className="w-2/3" />
            <Skeleton className="h-7 w-full" />
          </div>
        </Spec>
      </Grid>

      <Grid min={360}>
        <Spec label="EmptyState">
          <Stage className="w-full p-0">
            <EmptyState
              icon={<KeyRound aria-hidden />}
              title="No grants yet."
              description="A grant lets a client sign with a wallet within limits you set."
              action={
                <Button variant="primary" icon={<Plus aria-hidden />}>
                  Create grant
                </Button>
              }
            />
          </Stage>
        </Spec>
        <Spec label="ErrorState · retry">
          <Stage className="w-full p-0">
            <ErrorState
              title="Could not load wallets."
              message="The daemon did not answer within 10 seconds."
              retrying={retrying}
              onRetry={() => {
                setRetrying(true);
                window.setTimeout(() => {
                  setRetrying(false);
                }, 1500);
              }}
            />
          </Stage>
        </Spec>
        <Spec label="ErrorState · compact, no retry">
          <Stage className="w-full p-0">
            <ErrorState size="compact" title="This grant is malformed." message="Its integrity check failed. Contact an administrator." />
          </Stage>
        </Spec>
      </Grid>
    </Section>
  );
}
