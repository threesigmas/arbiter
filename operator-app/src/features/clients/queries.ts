import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { commands, type WalletAccess, type WalletAccessEntry, type WalletAccessId } from '@/bindings';
import { useSessionReady } from '@/features/session/queries';
import { queryKeys, unwrap } from '@/lib/ipc';

/**
 * No server push exists for new SDK clients, so the list is
 * polled every 15 s while a clients screen is mounted, and on window focus.
 */
export const SDK_CLIENTS_REFETCH_MS = 15_000;

/** Registered SDK clients (`sdk_clients_list`). Pass `poll` on the clients screens. */
export function useSdkClients({ poll = false }: { poll?: boolean } = {}) {
  const ready = useSessionReady();
  return useQuery({
    enabled: ready,
    queryKey: queryKeys.sdkClients,
    queryFn: () => unwrap(commands.sdkClientsList()),
    ...(poll ? { refetchInterval: SDK_CLIENTS_REFETCH_MS, refetchOnWindowFocus: true } : {}),
  });
}

/** Every wallet access entry (`wallet_access_list`). */
export function useWalletAccess() {
  const ready = useSessionReady();
  return useQuery({
    enabled: ready,
    queryKey: queryKeys.walletAccess,
    queryFn: () => unwrap(commands.walletAccessList()),
  });
}

function useWalletAccessUpdate<V>(mutationFn: (variables: V) => Promise<WalletAccessEntry[]>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    // Both commands return the fresh list (fetched after a barrier request).
    onSuccess: (entries) => {
      queryClient.setQueryData(queryKeys.walletAccess, entries);
      void queryClient.invalidateQueries({ queryKey: queryKeys.evmGrantsAll });
    },
    // A failed half may still have reached the server: refetch the truth.
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.walletAccess });
    },
  });
}

/** `wallet_access_grant`: lets each `sdk_client_id` see its `wallet_id`. */
export function useGrantWalletAccess() {
  return useWalletAccessUpdate((accesses: WalletAccess[]) => unwrap(commands.walletAccessGrant(accesses)));
}

/** `wallet_access_revoke` by access id. */
export function useRevokeWalletAccess() {
  return useWalletAccessUpdate((ids: WalletAccessId[]) => unwrap(commands.walletAccessRevoke(ids)));
}
