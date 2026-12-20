import { useQueryClient } from '@tanstack/react-query';
import { ShieldPlus } from 'lucide-react';
import { type SubmitEvent, useRef, useState } from 'react';

import { type BootstrapOutcome, commands } from '@/bindings';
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
import { queryKeys } from '@/lib/ipc';
import { useLoadingPhase } from '@/lib/motion';

import { takeValue, useVaultCommand } from './passphrase';
import { ErrorNotice, VaultFrame } from './VaultFrame';

/** UI-only rule (Rust accepts any non-empty passphrase). */
export const MIN_PASSPHRASE_CHARS = 12;

const runBootstrap = (passphrase: string) => commands.vaultBootstrap(passphrase);

interface FieldErrors {
  passphrase?: string;
  confirm?: string;
}

/** `/vault/bootstrap`: first run, create the vault passphrase. */
export function BootstrapPage() {
  useBootGuard(allow.bootstrap, { tolerateReconnect: true });
  const queryClient = useQueryClient();
  const toast = useToast();
  const connected = useConnectionState().data?.type === 'Connected';

  const passphraseRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const { phase, submit } = useVaultCommand<BootstrapOutcome>(runBootstrap);
  // Loader with the kit's show-after / min-visible rules.
  const { loader, arrived } = useLoadingPhase(phase.kind === 'pending');
  const view = loader ? 'pending' : phase.kind === 'outcome' && phase.outcome === 'Bootstrapped' ? 'created' : 'form';

  const onSubmit = async (event: SubmitEvent) => {
    event.preventDefault();
    // Both fields are read and cleared at once, whatever happens next.
    const passphrase = takeValue(passphraseRef);
    const confirm = takeValue(confirmRef);
    if (Array.from(passphrase).length < MIN_PASSPHRASE_CHARS) {
      setErrors({ passphrase: `Use at least ${String(MIN_PASSPHRASE_CHARS)} characters.` });
      passphraseRef.current?.focus();
      return;
    }
    if (passphrase !== confirm) {
      setErrors({ confirm: "The passphrases don't match. Enter both again." });
      passphraseRef.current?.focus();
      return;
    }
    setErrors({});
    const outcome = await submit(passphrase);
    if (outcome === undefined) return;
    switch (outcome) {
      case 'Bootstrapped':
        toast({ title: 'Vault created and unsealed', tone: 'info' });
        await queryClient.invalidateQueries({ queryKey: queryKeys.connection });
        break;
      case 'AlreadyBootstrapped':
        // Re-read the vault state; the guard follows it to the unseal screen.
        await queryClient.query({ ...vaultQuery, staleTime: 0 }).catch(() => undefined);
        await queryClient.invalidateQueries({ queryKey: queryKeys.connection });
        break;
      case 'InvalidKey':
        break;
    }
  };

  return (
    <VaultFrame
      title="Create the vault passphrase"
      intro="The vault has no root key yet. Choose the passphrase that encrypts it."
    >
      <StateSwap stateKey={view} enter={view === 'pending' ? null : arrived ? 'sg-content-in' : 'sg-state-in'}>
      {view === 'pending' ? (
        <EchoLoader
          size={64}
          label="Creating vault"
          status="Creating the vault. Deriving the key takes a few seconds."
          className="sg-loader-in py-5"
        />
      ) : view === 'created' ? (
        <Notice tone="info" title="Vault created and unsealed">
          Opening Arbiter.
        </Notice>
      ) : (
        <form onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-4" noValidate>
          {phase.kind === 'outcome' && <OutcomeNotice outcome={phase.outcome} />}
          {phase.kind === 'error' && <ErrorNotice copy={describeError(phase.error)} />}
          <Notice tone="warning">
            This passphrase encrypts the vault&apos;s root key. Arbiter can&apos;t recover it. Store it somewhere safe.
          </Notice>
          <Field label="Passphrase" hint={`At least ${String(MIN_PASSPHRASE_CHARS)} characters.`} error={errors.passphrase}>
            <PasswordInput ref={passphraseRef} name="passphrase" autoFocus />
          </Field>
          <Field label="Confirm passphrase" error={errors.confirm}>
            <PasswordInput ref={confirmRef} name="confirm" />
          </Field>
          <Button type="submit" variant="primary" size="lg" icon={<ShieldPlus aria-hidden />} disabled={!connected}>
            Create vault
          </Button>
        </form>
      )}
      </StateSwap>
    </VaultFrame>
  );
}

function OutcomeNotice({ outcome }: { outcome: BootstrapOutcome }) {
  switch (outcome) {
    case 'Bootstrapped':
      return null;
    case 'AlreadyBootstrapped':
      return (
        <Notice tone="info" title="This vault already has a passphrase">
          Checking the vault state.
        </Notice>
      );
    case 'InvalidKey':
      return (
        <Notice tone="negative" title="The server couldn't use this passphrase">
          Try a different passphrase.
        </Notice>
      );
  }
}
