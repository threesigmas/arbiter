import { useQueryClient } from '@tanstack/react-query';
import { LockOpen, RotateCw } from 'lucide-react';
import { type SubmitEvent, useEffect, useRef, useState } from 'react';

import { commands, type UnsealOutcome } from '@/bindings';
import { Button } from '@/components/ui/Button';
import { EchoLoader } from '@/components/ui/EchoLoader';
import { Field } from '@/components/ui/Field';
import { Notice } from '@/components/ui/Notice';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { StateSwap } from '@/components/ui/StateSwap';
import { useToast } from '@/components/ui/Toast';
import { allow, useBootGuard } from '@/features/session/boot';
import { describeError } from '@/features/session/errors';
import { useConnectionState, vaultQuery } from '@/features/session/queries';
import { appErrorOf, queryKeys } from '@/lib/ipc';
import { useLoadingPhase } from '@/lib/motion';

import { takeValue, useVaultCommand } from './passphrase';
import { ErrorNotice, VaultFrame } from './VaultFrame';

const runUnseal = (passphrase: string) => commands.vaultUnseal(passphrase);

/** `/vault/unseal`: passphrase → unseal. */
export function UnsealPage() {
  useBootGuard(allow.unseal, { tolerateReconnect: true });
  const queryClient = useQueryClient();
  const toast = useToast();
  const connected = useConnectionState().data?.type === 'Connected';

  const inputRef = useRef<HTMLInputElement>(null);
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [failures, setFailures] = useState(0);
  const { phase, submit, reset } = useVaultCommand<UnsealOutcome>(runUnseal);

  const onSubmit = async (event: SubmitEvent) => {
    event.preventDefault();
    const passphrase = takeValue(inputRef);
    if (passphrase === '') {
      setFieldError('Enter the vault passphrase.');
      return;
    }
    setFieldError(undefined);
    const outcome = await submit(passphrase);
    if (outcome === undefined) return;
    switch (outcome) {
      case 'Unsealed':
        toast({ title: 'Vault unlocked', tone: 'info' });
        // The shell has already emitted the new state; make sure the cache agrees.
        await queryClient.invalidateQueries({ queryKey: queryKeys.connection });
        break;
      case 'InvalidPassphrase':
        setFailures((n) => n + 1);
        setFieldError('Wrong passphrase.');
        break;
      case 'Unbootstrapped':
        // Re-read the vault state: the shell publishes it and the guard moves
        // on to the bootstrap screen.
        await queryClient.query({ ...vaultQuery, staleTime: 0 }).catch(() => undefined);
        await queryClient.invalidateQueries({ queryKey: queryKeys.connection });
        break;
      case 'LockedOut':
        // The server refuses every attempt until it restarts; the screen
        // explains this instead of offering the form.
        break;
    }
  };

  // Already unsealed (e.g. by another operator): move on.
  const alreadyUnsealed = phase.kind === 'error' && appErrorOf(phase.error)?.type === 'VaultAlreadyUnsealed';
  useEffect(() => {
    if (alreadyUnsealed) void queryClient.invalidateQueries({ queryKey: queryKeys.connection });
  }, [alreadyUnsealed, queryClient]);

  // The loader follows the kit's show-after / min-visible rules, so the
  // pane's state (and the form's return) can lag the command by a moment.
  const { loader, arrived } = useLoadingPhase(phase.kind === 'pending');
  const view = loader
    ? 'pending'
    : phase.kind === 'outcome' && (phase.outcome === 'Unsealed' || phase.outcome === 'LockedOut')
      ? phase.outcome
      : 'form';

  // Back to the field after a failed attempt.
  useEffect(() => {
    if (view === 'form') inputRef.current?.focus();
  }, [view]);

  return (
    <VaultFrame
      title="Unlock the vault"
      intro="The server restarted or the vault was locked. Enter the vault passphrase to resume signing."
    >
      <StateSwap stateKey={view} enter={view === 'pending' ? null : arrived ? 'sg-content-in' : 'sg-state-in'}>
      {view === 'pending' ? (
        <EchoLoader
          size={64}
          label="Unlocking"
          status="Unlocking. This takes a few seconds."
          className="sg-loader-in py-5"
        />
      ) : view === 'Unsealed' ? (
        <Notice tone="info" title="Vault unlocked">
          Opening Arbiter.
        </Notice>
      ) : view === 'LockedOut' ? (
        <div className="flex flex-col items-start gap-4">
          <Notice tone="warning" title="Unlocking is blocked">
            Too many wrong passphrases. The server now refuses every unlock attempt, even with the right passphrase,
            until it is restarted. Restart the Arbiter server, then try again.
          </Notice>
          <Button
            variant="secondary"
            icon={<RotateCw aria-hidden />}
            onClick={() => {
              reset();
            }}
          >
            Try again
          </Button>
        </div>
      ) : (
        <form onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-4" noValidate>
          {phase.kind === 'error' && !alreadyUnsealed && <ErrorNotice copy={describeError(phase.error)} />}
          <Field label="Vault passphrase" error={fieldError}>
            <PasswordInput ref={inputRef} name="passphrase" autoFocus />
          </Field>
          {failures > 0 && (
            <Notice tone="warning">Repeated failures block unlocking until the server restarts.</Notice>
          )}
          <Button type="submit" variant="primary" size="lg" icon={<LockOpen aria-hidden />} disabled={!connected}>
            Unlock
          </Button>
        </form>
      )}
      </StateSwap>
    </VaultFrame>
  );
}
