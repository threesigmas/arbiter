import { useMutation, useQueryClient } from '@tanstack/react-query';
import { RotateCw, Unplug } from 'lucide-react';

import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/Notice';
import { Presence } from '@/components/ui/Presence';
import { allow, useBootGuard } from '@/features/session/boot';
import { describeError } from '@/features/session/errors';
import { useDisconnect } from '@/features/session/mutations';
import { vaultQuery } from '@/features/session/queries';

import { ErrorNotice, VaultFrame } from './VaultFrame';

/** `/vault/status`: the vault gate reports `Error`. */
export function VaultStatusPage() {
  useBootGuard(allow.vaultStatus, { tolerateReconnect: true });
  const queryClient = useQueryClient();
  const disconnect = useDisconnect();
  const check = useMutation({
    mutationFn: () => queryClient.query({ ...vaultQuery, staleTime: 0 }),
  });

  return (
    <VaultFrame title="Vault status" intro="The vault can't be unsealed from this screen right now.">
      <Notice tone="negative" title="The server reported a vault error">
        Check the server log, then check again.
      </Notice>
      <Presence show={check.error !== null}>
        {check.error !== null && <ErrorNotice copy={describeError(check.error)} />}
      </Presence>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="primary"
          icon={<RotateCw aria-hidden />}
          loading={check.isPending}
          onClick={() => {
            check.mutate();
          }}
        >
          Check again
        </Button>
        <Button
          variant="secondary"
          icon={<Unplug aria-hidden />}
          loading={disconnect.isPending}
          onClick={() => {
            disconnect.mutate();
          }}
        >
          Disconnect
        </Button>
      </div>
    </VaultFrame>
  );
}
