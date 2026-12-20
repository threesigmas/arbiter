import { useNavigate } from '@tanstack/react-router';
import { ArrowRight, TriangleAlert } from 'lucide-react';

import { PageFrame } from '@/app/PageFrame';
import { Fingerprint } from '@/components/data/Hash';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EchoLoader } from '@/components/ui/EchoLoader';
import { ErrorState } from '@/components/ui/ErrorState';
import { Notice } from '@/components/ui/Notice';
import { StateSwap } from '@/components/ui/StateSwap';
import { allow, useBootGuard } from '@/features/session/boot';
import { describeError, keyStoreLabel } from '@/features/session/errors';
import { useIdentity, useServerInfo } from '@/features/session/queries';
import { useLoadingPhase } from '@/lib/motion';

/** `/onboarding/identity`: the new key's fingerprint and where it is stored. */
export function IdentityPage() {
  useBootGuard(allow.hasIdentity);
  const navigate = useNavigate();
  const identity = useIdentity();
  const server = useServerInfo();
  const { loader, arrived } = useLoadingPhase(identity.isPending);

  return (
    <PageFrame topBar={false} center>
      <h1 className="m-0 text-2xl font-semibold">Operator key</h1>
      <StateSwap
        stateKey={loader ? 'loading' : identity.isError ? 'error' : 'key'}
        enter={loader ? null : arrived ? 'sg-content-in' : 'sg-state-in'}
        className="flex flex-col gap-6"
      >
      {loader || identity.isPending ? (
        <EchoLoader label="Loading key" status="Loading key" className="sg-loader-in" />
      ) : identity.isError ? (
        <ErrorState
          title="Couldn't read the operator key"
          message={describeError(identity.error).message}
          onRetry={() => void identity.refetch()}
        />
      ) : identity.data.type === 'Missing' ? null : (
        <>
          <Card className="flex flex-col gap-3">
            <p className="m-0 text-xs text-text-muted">Public key fingerprint (SHA-256)</p>
            <div className="text-lg sm:text-xl">
              <Fingerprint value={identity.data.public_key.fingerprint} full />
            </div>
            <div className="flex flex-wrap items-center gap-2 text-sm text-text-secondary">
              <span>
                ML-DSA-87 · stored in {keyStoreLabel(identity.data.store)}
              </span>
              {identity.data.store === 'DevFile' && (
                <Badge tone="warning" icon={<TriangleAlert aria-hidden />}>
                  Dev key store
                </Badge>
              )}
            </div>
          </Card>
          <Notice tone="warning">This key exists only on this device. If it is lost, another operator has to replace it.</Notice>
          <div>
            <Button
              variant="primary"
              size="lg"
              icon={<ArrowRight aria-hidden />}
              onClick={() => {
                void navigate({ to: server.data === null || server.data === undefined ? '/onboarding/server' : '/' });
              }}
            >
              Continue
            </Button>
          </div>
        </>
      )}
      </StateSwap>
    </PageFrame>
  );
}
