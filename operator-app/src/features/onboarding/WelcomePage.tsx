import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { KeyRound } from 'lucide-react';

import { PageFrame } from '@/app/PageFrame';
import { commands } from '@/bindings';
import { ArbiterLockup } from '@/components/brand/ArbiterMark';
import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/Notice';
import { Presence } from '@/components/ui/Presence';
import { allow, useBootGuard } from '@/features/session/boot';
import { describeError } from '@/features/session/errors';
import { appErrorOf, queryKeys, unwrap } from '@/lib/ipc';

const stay = () => true;

/** `/onboarding`: welcome + create the operator key. */
export function WelcomePage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const create = useMutation({
    mutationFn: () => unwrap(commands.identityCreate()),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.identity });
      await queryClient.invalidateQueries({ queryKey: queryKeys.connection });
      await navigate({ to: '/onboarding/identity' });
    },
    onError: async (error) => {
      // Created on another attempt already: show it.
      if (appErrorOf(error)?.type === 'Identity') {
        await queryClient.invalidateQueries({ queryKey: queryKeys.identity });
        await navigate({ to: '/onboarding/identity' });
      }
    },
  });

  // While (and after) creating, this screen routes on by itself (to the key's
  // fingerprint), so the guard must not race it to the server step.
  const routingOn = create.isPending || create.isSuccess || appErrorOf(create.error)?.type === 'Identity';
  useBootGuard(routingOn ? stay : allow.onboardingWelcome);

  const error = create.error === null ? undefined : describeError(create.error);

  return (
    <PageFrame topBar={false} center>
      <ArbiterLockup height={36} className="self-start" />
      <div className="flex flex-col gap-3">
        <h1 className="m-0 text-2xl font-semibold">Set up this device as an Arbiter operator.</h1>
        <p className="m-0 text-base text-text-secondary">
          Arbiter signs only what your spending rules allow. This device gets its own key; it never leaves the device.
        </p>
      </div>
      <Presence show={error !== undefined}>
        {error !== undefined && (
          <Notice tone="negative" title={error.title}>
            {error.message}
            {error.detail !== undefined && <span className="data mt-1 block text-xs text-text-muted">{error.detail}</span>}
          </Notice>
        )}
      </Presence>
      <div>
        <Button
          variant="primary"
          size="lg"
          icon={<KeyRound aria-hidden />}
          loading={create.isPending}
          onClick={() => {
            create.mutate();
          }}
        >
          Create operator key
        </Button>
      </div>
    </PageFrame>
  );
}
