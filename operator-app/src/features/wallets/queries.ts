import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { commands, type EvmWallet } from '@/bindings';
import { useSessionReady } from '@/features/session/queries';
import { queryKeys, unwrap } from '@/lib/ipc';

/** EVM wallets held by the vault (`evm_wallets_list`). */
export function useEvmWallets() {
  const ready = useSessionReady();
  return useQuery({
    enabled: ready,
    queryKey: queryKeys.evmWallets,
    queryFn: () => unwrap(commands.evmWalletsList()),
  });
}

/**
 * Creates a wallet (`evm_wallet_create`). On success the new wallet is
 * appended to the cached list, then the list is refetched in the
 * background so the cache matches the server.
 */
export function useCreateEvmWallet() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(commands.evmWalletCreate()),
    onSuccess: (wallet) => {
      queryClient.setQueryData<EvmWallet[]>(queryKeys.evmWallets, (old) =>
        old === undefined ? [wallet] : [...old.filter((w) => w.id !== wallet.id), wallet],
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.evmWallets });
    },
  });
}
