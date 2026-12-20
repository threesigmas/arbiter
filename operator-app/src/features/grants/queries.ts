import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { commands, type NewEvmGrant_Deserialize } from '@/bindings';
import { useSessionReady } from '@/features/session/queries';
import { queryKeys, unwrap } from '@/lib/ipc';

/**
 * Every EVM grant (`evm_grants_list(null)`). Screens filter by wallet access
 * locally: the server ignores the filter anyway and one cache entry
 * serves the grants list and the client details.
 */
export function useEvmGrants() {
  const ready = useSessionReady();
  return useQuery({
    enabled: ready,
    queryKey: queryKeys.evmGrants(null),
    queryFn: () => unwrap(commands.evmGrantsList(null)),
  });
}

/** Arbiter's built-in ERC-20 registry, for all chains (local, no wire traffic). */
export function useKnownTokens() {
  return useQuery({
    queryKey: queryKeys.knownTokens(null),
    queryFn: () => unwrap(commands.evmKnownTokens(null)),
    // Compiled into the shell: it never changes while the app runs.
    staleTime: Infinity,
  });
}

/** `evm_grant_create`; invalidates every grants query on success. */
export function useCreateEvmGrant() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (grant: NewEvmGrant_Deserialize) => unwrap(commands.evmGrantCreate(grant)),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.evmGrantsAll });
    },
  });
}
