import { type RefObject, useCallback, useState } from 'react';

import { type CommandResult, CommandError } from '@/lib/ipc';

/**
 * Passphrase handling. The rules, enforced here and in the
 * screens that use it:
 *
 * - the input is an uncontrolled `PasswordInput`; the value is read from the
 *   DOM node once, at submit, and the node is cleared in the same tick;
 * - the value goes straight into one command call as an argument and is not
 *   kept anywhere: no React state, no form library, no query or mutation
 *   cache (this hook tracks only the phase and the outcome), no logs, no
 *   storage.
 */

/** Reads the input's value and clears the input at once. */
export function takeValue(ref: RefObject<HTMLInputElement | null>): string {
  const input = ref.current;
  if (input === null) return '';
  const value = input.value;
  input.value = '';
  return value;
}

export type VaultCommandPhase<O> =
  | { kind: 'idle' }
  | { kind: 'pending' }
  | { kind: 'outcome'; outcome: O }
  | { kind: 'error'; error: unknown };

/**
 * Runs a passphrase command and tracks its phase. `submit(passphrase)`
 * resolves to the outcome (or `undefined` on error); the passphrase is only
 * a parameter of that call.
 */
export function useVaultCommand<O>(run: (passphrase: string) => Promise<CommandResult<O>>) {
  const [phase, setPhase] = useState<VaultCommandPhase<O>>({ kind: 'idle' });

  const submit = useCallback(
    async (passphrase: string): Promise<O | undefined> => {
      setPhase({ kind: 'pending' });
      try {
        const result = await run(passphrase);
        if (result.status === 'ok') {
          setPhase({ kind: 'outcome', outcome: result.data });
          return result.data;
        }
        setPhase({ kind: 'error', error: new CommandError(result.error) });
      } catch (error) {
        setPhase({ kind: 'error', error });
      }
      return undefined;
    },
    [run],
  );

  const reset = useCallback(() => {
    setPhase({ kind: 'idle' });
  }, []);

  return { phase, submit, reset };
}
